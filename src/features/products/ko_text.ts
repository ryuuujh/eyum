import 'server-only';
// 12/11 채채: 조리방법 · 주의 문구 한국어 값을 DB(products.ko_texts)에 저장. 라벨 탭은 이 한국어에서 바로 외국어로 번역한다.
// 원문이 한국어면 그대로, 영어면 AI 번역. from(번역한 원문)이 지금 값과 다르면 옛 번역이라 쓰지 않는다.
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
  if (has_hangul(src)) return { from: src, text: src, ai: false };
  const saved = p.ko_texts?.[key];
  return saved && saved.from === src && saved.text ? saved : null;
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

type Writer = { from: (t: 'products') => { update: (v: { ko_texts: KoTexts }) => { eq: (c: 'id', v: string) => PromiseLike<{ error: { code?: string; message?: string } | null }> } } };

/** 번역을 채워 저장. DB에 칸이 없거나(마이그레이션 전) 실패해도 저장을 막지 않음 → false */
export async function save_ko_texts(client: unknown, product: Pick<Product, 'id' | 'cooking_en' | 'caution_en'> & { ko_texts?: KoTexts | null }, names: string[] = []): Promise<boolean> {
  const next = await build_ko_texts(product, names);
  if (JSON.stringify(next) === JSON.stringify(product.ko_texts ?? {})) return true;
  if (!client) { (product as { ko_texts?: KoTexts }).ko_texts = next; return true; }
  try {
    const { error } = await (client as Writer).from('products').update({ ko_texts: next }).eq('id', product.id);
    return !error;
  } catch { return false; }
}
