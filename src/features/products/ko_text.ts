import 'server-only';
// 12/11 채채: 조리방법 · 주의 문구 한국어 값을 DB(products.ko_texts)에 저장. 라벨 탭은 이 한국어에서 바로 외국어로 번역한다.
// 원문이 한국어면 그대로, 영어면 AI 번역. from(번역한 원문)이 지금 값과 다르면 옛 번역이라 쓰지 않는다.
// 12/13 채채: 제품 관리 안에서는 한국어만 보이게. 번역이 되면 본래 칸(cooking_en · caution_en)에도 한국어를 넣고,
// 영어 원문은 ko_texts.from에 남긴다 (본래 칸이 한국어이고 ko_texts.text와 같으면 from = 영어 원문).
import OpenAI from 'openai';
import { mask_for_ai, restore_masks } from '@/lib/sanitize';
import type { Product } from './types';

export type KoText = { from: string; text: string; ai: boolean };
export type KoTexts = { cooking?: KoText | null; caution?: KoText | null };
export const KO_TEXT_FIELDS = { cooking: 'cooking_en', caution: 'caution_en' } as const;
type KoKey = keyof typeof KO_TEXT_FIELDS;

const INSTRUCTIONS = `너는 식품 라벨 문구를 한국어로 옮긴다. 아래 영어 문구의 뜻을 자연스러운 한국어로 옮겨 답만 적는다.
- 줄 나눔은 원문과 같게 한다. 설명 · 따옴표 · 머리말을 붙이지 않는다.
- [주소1] 같은 표시는 그대로 둔다. 숫자 · 단위는 바꾸지 않는다.
- 제품 · 구성품 이름은 뜻으로 옮기지 않는다. '이름표'에 있는 이름을 로마자로 적은 말이면(예: Tteokbokki → 떡볶이) 이름표의 한국어 이름을 그대로 쓴다. 이름표에 없는 고유 이름은 소리 나는 대로 적는다.`;

const has_hangul = (t: string) => /[가-힣]/.test(t);
const clean = (t: string | null | undefined) => String(t ?? '').trim();

function name_list(names: string[] = []) {
  const list = [...new Set(names.map((n) => String(n ?? '').replace(/\s+/g, ' ').trim()).filter((n) => n && n.length <= 60))].slice(0, 20);
  return list.length ? `\n\n이름표:\n${list.map((n) => `- ${n}`).join('\n')}` : '';
}

export type TranslateCore = { ok: true; text: string } | { ok: false; error: string };

/** 영어 → 한국어 (권한 확인은 부르는 쪽이 함). 주소 · 전화는 가려서 보냄 */
export async function translate_core(text: string, names: string[] = []): Promise<TranslateCore> {
  const t = clean(text).slice(0, 2000);
  if (!/[A-Za-z]/.test(t)) return { ok: false, error: '해석할 영어 문구 없음' };
  if (!process.env.OPENAI_API_KEY || !process.env.OPENAI_MODEL) return { ok: false, error: 'AI 키가 없어 해석을 보여 줄 수 없음' };
  const m = mask_for_ai(t);
  try {
    const res = await new OpenAI().responses.create({ model: process.env.OPENAI_MODEL, instructions: INSTRUCTIONS + mask_for_ai(name_list(names)).text, input: m.text, store: false });
    const out = res.output_text.trim();
    return out ? { ok: true, text: restore_masks(out, m.masks).text } : { ok: false, error: '해석 실패. 다시 시도' };
  } catch (e) {
    return { ok: false, error: e instanceof OpenAI.RateLimitError ? 'AI 사용량 한도 도달. 잠시 후 다시 시도' : '해석 실패. 다시 시도' };
  }
}

/** 지금 원문에 맞는 한국어 값. 원문이 한국어면 그대로, 번역이 옛 원문 것이면 null */
export function ko_text_of(p: Pick<Product, 'cooking_en' | 'caution_en'> & { ko_texts?: KoTexts | null }, key: KoKey): KoText | null {
  const src = clean(p[KO_TEXT_FIELDS[key]]);
  if (!src) return null;
  const saved = p.ko_texts?.[key];
  // 본래 칸이 이미 번역한 한국어면 저장된 줄(from = 영어 원문)을 그대로 둔다
  if (has_hangul(src)) return saved && saved.text === src ? saved : { from: src, text: src, ai: false };
  return saved && saved.from === src && saved.text ? saved : null;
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
    out[k] = r.ok ? { from: src, text: r.text, ai: true } : null;
  }
  return out;
}

type Done = PromiseLike<{ error: { code?: string; message?: string } | null }>;
type Writer = { from: (t: 'products') => { update: (v: { ko_texts?: KoTexts; cooking_en?: string; caution_en?: string }) => { eq: (c: 'id', v: string) => Done & { eq: (c: 'cooking_en' | 'caution_en', v: string) => Done } } } };

/** 번역을 채워 저장하고, 번역된 칸은 본래 칸도 한국어로 바꾼다. DB에 칸이 없거나(마이그레이션 전) 실패해도 저장을 막지 않음 → false */
export async function save_ko_texts(client: unknown, product: Pick<Product, 'id' | 'cooking_en' | 'caution_en'> & { ko_texts?: KoTexts | null }, names: string[] = []): Promise<boolean> {
  const next = await build_ko_texts(product, names);
  const swap: { cooking_en?: string; caution_en?: string } = {};
  for (const k of Object.keys(KO_TEXT_FIELDS) as KoKey[]) {
    const ko = ko_swap_of({ ...product, ko_texts: next }, k);
    if (ko) swap[KO_TEXT_FIELDS[k]] = ko;
  }
  if (!Object.keys(swap).length && JSON.stringify(next) === JSON.stringify(product.ko_texts ?? {})) return true;
  if (!client) { Object.assign(product as { ko_texts?: KoTexts }, { ko_texts: next }, swap); return true; }
  try {
    const { error } = await (client as Writer).from('products').update({ ko_texts: next }).eq('id', product.id);
    if (error) return false;
    // 본래 칸은 번역한 원문이 그대로일 때만 바꾼다 (번역하는 사이 다른 사람이 고친 글을 옛 번역으로 덮지 않게)
    let ok = true;
    for (const k of Object.keys(KO_TEXT_FIELDS) as KoKey[]) {
      const col = KO_TEXT_FIELDS[k];
      const ko = swap[col];
      const src = product[col];
      if (!ko || !src) continue;
      const r = await (client as Writer).from('products').update({ [col]: ko }).eq('id', product.id).eq(col, src);
      if (r.error) ok = false;
    }
    return ok;
  } catch { return false; }
}
