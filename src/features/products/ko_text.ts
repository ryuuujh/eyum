import 'server-only';
// 12/11 채채: 조리방법 · 주의 문구 한국어 값을 DB(products.ko_texts)에 저장. 라벨 탭은 이 한국어에서 바로 외국어로 번역한다.
// 원문이 한국어면 그대로, 영어면 AI 번역. from(번역한 원문)이 지금 값과 다르면 옛 번역이라 쓰지 않는다.
// 12/13 채채: 제품 관리 안에서는 한국어만 보이게. 번역이 되면 본래 칸(cooking_en · caution_en)에도 한국어를 넣고,
// 영어 원문은 ko_texts.from에 남긴다 (본래 칸이 한국어이고 ko_texts.text와 같으면 from = 영어 원문).
import OpenAI from 'openai';
import { mask_for_ai, restore_masks } from '@/lib/sanitize';
import type { Product } from './types';

// full: 원문을 끝까지 번역한 값 (12/13 PR #67 검토: 전에는 앞 2,000자만 번역해 긴 글의 뒷부분이 빠졌다)
export type KoText = { from: string; text: string; ai: boolean; full?: boolean };
export type KoTexts = { cooking?: KoText | null; caution?: KoText | null };
export const KO_TEXT_FIELDS = { cooking: 'cooking_en', caution: 'caution_en' } as const;
type KoKey = keyof typeof KO_TEXT_FIELDS;

const INSTRUCTIONS = `너는 식품 라벨 문구를 한국어로 옮긴다. 아래 영어 문구의 뜻을 자연스러운 한국어로 옮겨 답만 적는다.
- 줄 나눔은 원문과 같게 한다. 설명 · 따옴표 · 머리말을 붙이지 않는다.
- [주소1] 같은 표시는 그대로 둔다. 숫자 · 단위는 바꾸지 않는다.
- 제품 · 구성품 이름은 뜻으로 옮기지 않는다. '이름표'에 있는 이름을 로마자로 적은 말이면(예: Tteokbokki → 떡볶이) 이름표의 한국어 이름을 그대로 쓴다. 이름표에 없는 고유 이름은 소리 나는 대로 적는다.`;

const has_hangul = (t: string) => /[가-힣]/.test(t);
const MASK_MARK = /\[[^\]\n]{1,12}\]/g;   // [주소1] · [전화 제거됨] 같은 가림 표시 (한글이 들어 있어 번역 여부를 볼 때는 뺀다)
const clean = (t: string | null | undefined) => String(t ?? '').trim();

function name_list(names: string[] = []) {
  const list = [...new Set(names.map((n) => String(n ?? '').replace(/\s+/g, ' ').trim()).filter((n) => n && n.length <= 60))].slice(0, 20);
  return list.length ? `\n\n이름표:\n${list.map((n) => `- ${n}`).join('\n')}` : '';
}

export type TranslateCore = { ok: true; text: string } | { ok: false; error: string };

const ONE_CALL = 2000, PIECE = 1800, LONGEST = 12000;

/** 긴 글을 문장 끝에서 나눈 조각 (조각마다 PIECE자 이하). 끝의 빈칸 · 줄 나눔은 조각에 붙여 둔다.
 *  한 문장이 PIECE자를 넘으면 빈칸에서만 나눈다 (-18°C 같은 숫자 · 단위 · 낱말 한가운데를 끊지 않음). 빈칸이 없어 못 나누면 null */
export function text_pieces(t: string): string[] | null {
  const out: string[] = [];
  let cur = '';
  for (let part of t.split(/(?<=[.!?。]\s|\n)/)) {
    while (part.length > PIECE) {
      const cut = part.slice(0, PIECE).search(/\s\S*$/);   // PIECE자 안의 마지막 빈칸
      if (cut < 0) return null;
      if (cur) { out.push(cur); cur = ''; }
      const end = cut + part.slice(cut).match(/^\s+/)![0].length;   // 빈칸은 앞 조각 끝에 붙인다
      out.push(part.slice(0, end));
      part = part.slice(end);
    }
    if (cur.length + part.length > PIECE) { out.push(cur); cur = ''; }
    cur += part;
  }
  if (cur) out.push(cur);
  return out;
}

/** 가린 글 한 덩이를 번역 (가림 · 되돌림은 translate_core가 글 전체에 한 번만 한다) */
async function translate_once(masked: string, names: string[]): Promise<TranslateCore> {
  try {
    const res = await new OpenAI().responses.create({ model: process.env.OPENAI_MODEL!, instructions: INSTRUCTIONS + mask_for_ai(name_list(names)).text, input: masked, store: false });
    // 끝까지 쓰지 못한 응답(출력 한도 등)은 일부 글이 있어도 실패로 본다 (부분 번역을 완료본으로 저장하지 않게)
    if ((res.status && res.status !== 'completed') || res.incomplete_details) return { ok: false, error: '해석이 끝나지 않음. 다시 시도' };
    const out = res.output_text.trim();
    // 한글이 하나도 없는 답(영어를 그대로 돌려준 것)은 번역이 아니다 → 실패로 두고 다음에 다시 (12/13 자체 검토)
    return out && has_hangul(out.replace(MASK_MARK, '')) ? { ok: true, text: out } : { ok: false, error: '해석 실패. 다시 시도' };
  } catch (e) {
    return { ok: false, error: e instanceof OpenAI.RateLimitError ? 'AI 사용량 한도 도달. 잠시 후 다시 시도' : '해석 실패. 다시 시도' };
  }
}

/** 영어 → 한국어 (권한 확인은 부르는 쪽이 함). 주소 · 전화는 가려서 보냄.
 *  긴 글은 문장 끝에서 나눠 조각마다 번역하고, 한 조각이라도 실패하면 전체 실패 (앞부분만 번역한 값을 내지 않음).
 *  가림은 나누기 전에 글 전체에 한다: 조각마다 가리면 조각 경계에 걸친 전화 · 주소가 반씩 나뉘어 안 가려진 채 나갔다 (12/13 자체 검토) */
export async function translate_core(text: string, names: string[] = []): Promise<TranslateCore> {
  const t = clean(text);
  if (!/[A-Za-z]/.test(t)) return { ok: false, error: '해석할 영어 문구 없음' };
  if (!process.env.OPENAI_API_KEY || !process.env.OPENAI_MODEL) return { ok: false, error: 'AI 키가 없어 해석을 보여 줄 수 없음' };
  if (t.length > LONGEST) return { ok: false, error: '문구가 너무 길어 해석하지 않음. 원문 확인' };
  const m = mask_for_ai(t);
  const back = (r: TranslateCore): TranslateCore => r.ok ? { ok: true, text: restore_masks(r.text, m.masks).text } : r;
  if (t.length <= ONE_CALL) return back(await translate_once(m.text, names));
  const pieces = text_pieces(m.text);
  if (!pieces) return { ok: false, error: '문구를 나눌 수 없어 해석하지 않음. 원문 확인' };
  let out = '';
  for (const piece of pieces) {
    const body = piece.trim();
    const gap = /\n\s*$/.test(piece) ? piece.match(/\n[\s]*$/)![0].replace(/[^\n]/g, '') : /\s$/.test(piece) ? ' ' : '';
    if (!body) { out += gap; continue; }
    if (!/[A-Za-z]/.test(body)) { out += body + gap; continue; }
    const r = await translate_once(body, names);
    if (!r.ok) return r;
    out += r.text + gap;
  }
  return out.trim() ? back({ ok: true, text: out.trim() }) : { ok: false, error: '해석 실패. 다시 시도' };
}

/** 앞부분만 번역했을 수 있는 옛 값 (긴 원문인데 끝까지 번역했다는 표시가 없음) → 쓰지 않고 다시 번역 */
const maybe_partial = (s: KoText) => s.ai && clean(s.from).length > ONE_CALL && !s.full;

/** 지금 원문에 맞는 한국어 값. 원문이 한국어면 그대로, 번역이 옛 원문 것이면 null */
export function ko_text_of(p: Pick<Product, 'cooking_en' | 'caution_en'> & { ko_texts?: KoTexts | null }, key: KoKey): KoText | null {
  const src = clean(p[KO_TEXT_FIELDS[key]]);
  if (!src) return null;
  const saved = p.ko_texts?.[key];
  // 본래 칸이 이미 번역한 한국어면 저장된 줄(from = 영어 원문)을 그대로 둔다
  if (has_hangul(src)) return saved && saved.text === src ? saved : { from: src, text: src, ai: false };
  return saved && saved.from === src && saved.text && !maybe_partial(saved) ? saved : null;
}

/** 본래 칸에 넣을 한국어: 본래 칸이 영어이고 맞는 번역이 있을 때만 (없으면 null = 그대로 둠) */
export function ko_swap_of(p: Pick<Product, 'cooking_en' | 'caution_en'> & { ko_texts?: KoTexts | null }, key: KoKey): string | null {
  const src = clean(p[KO_TEXT_FIELDS[key]]);
  if (!src || has_hangul(src)) return null;
  const have = ko_text_of(p, key);
  return have && has_hangul(have.text) ? have.text : null;
}

/** 번역은 있는데 본래 칸이 아직 영어인 칸이 있나 (AI 없이 바꿀 수 있음) */
export function needs_ko_swap(p: Pick<Product, 'cooking_en' | 'caution_en'> & { ko_texts?: KoTexts | null }) {
  return (Object.keys(KO_TEXT_FIELDS) as KoKey[]).some((k) => ko_swap_of(p, k) != null);
}

/** 다른 탭에 줄 원문: 본래 칸이 번역한 한국어면 남겨 둔 영어 원문, 아니면 본래 칸 그대로 (통로의 value는 12/13 전과 같게) */
export function ko_original_of(p: Pick<Product, 'cooking_en' | 'caution_en'> & { ko_texts?: KoTexts | null }, key: KoKey): string | null {
  const src = clean(p[KO_TEXT_FIELDS[key]]);
  if (!src) return null;
  const saved = p.ko_texts?.[key];
  return saved && saved.ai && saved.text === src && saved.from && !has_hangul(saved.from) ? saved.from : src;
}

/** 화면 · 엑셀에 보일 한국어 값. 번역이 없으면 원문 그대로 */
export function ko_shown(p: Pick<Product, 'cooking_en' | 'caution_en'> & { ko_texts?: KoTexts | null }, key: KoKey): string | null {
  return ko_text_of(p, key)?.text ?? (clean(p[KO_TEXT_FIELDS[key]]) || null);
}

/** 번역이 필요한 칸이 있나 (영어 원문인데 맞는 번역이 없음) */
export function needs_ko_fill(p: Pick<Product, 'cooking_en' | 'caution_en'> & { ko_texts?: KoTexts | null }) {
  return (Object.keys(KO_TEXT_FIELDS) as KoKey[]).some((k) => { const src = clean(p[KO_TEXT_FIELDS[k]]); return !!src && !has_hangul(src) && !ko_text_of(p, k); });
}

/** 빠진 번역을 채운 ko_texts. 번역 실패한 칸은 비워 둠 (다음에 다시) */
export async function build_ko_texts(p: Pick<Product, 'cooking_en' | 'caution_en'> & { ko_texts?: KoTexts | null }, names: string[] = []): Promise<KoTexts> {
  const out: KoTexts = {};
  for (const k of Object.keys(KO_TEXT_FIELDS) as KoKey[]) {
    const src = clean(p[KO_TEXT_FIELDS[k]]);
    if (!src) { out[k] = null; continue; }
    const have = ko_text_of(p, k);
    if (have) { out[k] = have; continue; }
    const r = await translate_core(src, names);
    out[k] = r.ok ? { from: src, text: r.text, ai: true, full: true } : null;
  }
  return out;
}

/** 되돌린 글에 맞는 번역 줄을 고른다: 앞에 준 것(그때 기록)부터 보고, 글과 맞는 줄이 없으면 비운다.
 *  지금 제품의 번역 줄을 그대로 넘기면 되돌린 한국어 글이 '원문'으로 적혀 영어 원문을 잃는다 (PR #67 검토 ②) */
export function ko_texts_matching(p: Pick<Product, 'cooking_en' | 'caution_en'>, ...candidates: (KoTexts | null | undefined)[]): KoTexts {
  const out: KoTexts = {};
  for (const k of Object.keys(KO_TEXT_FIELDS) as KoKey[]) {
    out[k] = candidates.map((c) => c?.[k]).find((s) => !!s && ko_text_of({ ...p, ko_texts: { [k]: s } }, k) === s) ?? null;
  }
  return out;
}

type Failed = { code?: string; message?: string } | null;
type Query = { eq: (c: string, v: string) => Query; is: (c: string, v: null) => Query; select: (c: 'id') => PromiseLike<{ data: unknown[] | null; error: Failed }> };
type Writer = { from: (t: 'products') => { update: (v: { ko_texts: KoTexts; cooking_en?: string; caution_en?: string }) => Query } };

/** 번역을 채워 저장하고, 번역된 칸은 본래 칸도 한국어로 바꾼다. DB에 칸이 없거나(마이그레이션 전) 실패해도 저장을 막지 않음 → false.
 *  번역 줄과 본래 칸은 한 번에, 두 본래 칸이 번역을 시작할 때 값 그대로일 때만 쓴다. 그 사이 누가 고쳤으면 아무것도 안 쓰고 false
 *  (다음에 목록을 열 때 새 글로 다시 채움). 전에는 번역 줄을 먼저 덮어 새 글의 영어 원문 기록이 옛 원문으로 돌아갔다 (PR #67 검토 ①) */
export async function save_ko_texts(client: unknown, product: Pick<Product, 'id' | 'cooking_en' | 'caution_en'> & { ko_texts?: KoTexts | null }, names: string[] = [],
  stored: KoTexts | null | undefined = product.ko_texts,   // stored: 지금 DB의 번역 줄 (product.ko_texts와 다를 때만 넘김. 되돌리기)
  read_at?: string | null): Promise<boolean> {   // read_at: 읽은 줄의 updated_at. 주면 그 뒤 어떤 저장이라도 있었을 때 쓰지 않는다 (글은 같고 영어 원문만 바뀐 저장도 덮지 않게)
  const next = await build_ko_texts(product, names);
  const swap: { cooking_en?: string; caution_en?: string } = {};
  for (const k of Object.keys(KO_TEXT_FIELDS) as KoKey[]) {
    const ko = ko_swap_of({ ...product, ko_texts: next }, k);
    if (ko) swap[KO_TEXT_FIELDS[k]] = ko;
  }
  if (!Object.keys(swap).length && JSON.stringify(next) === JSON.stringify(stored ?? {})) return true;
  if (!client) { Object.assign(product as { ko_texts?: KoTexts }, { ko_texts: next }, swap); return true; }
  try {
    let q = (client as Writer).from('products').update({ ko_texts: next, ...swap }).eq('id', product.id);
    for (const col of Object.values(KO_TEXT_FIELDS)) {
      const was = product[col];
      q = was == null ? q.is(col, null) : q.eq(col, was);
    }
    if (read_at) q = q.eq('updated_at', read_at);
    const { data, error } = await q.select('id');
    return !error && (data?.length ?? 0) > 0;
  } catch { return false; }
}
