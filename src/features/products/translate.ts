'use server';
// 영문 라벨 문구(주의 문구 · 조리방법) 한국어 해석 보기 (12/8 채채). 화면에만 보여 주고 저장하지 않는다.
import OpenAI from 'openai';
import { mask_for_ai, restore_masks } from '@/lib/sanitize';
import { product_write_access } from './save';

export type TranslateResult = { ok: true; text: string } | { ok: false; error: string };

const INSTRUCTIONS = `너는 식품 라벨 문구를 한국어로 옮긴다. 아래 영어 문구의 뜻을 자연스러운 한국어로 옮겨 답만 적는다.
- 줄 나눔은 원문과 같게 한다. 설명 · 따옴표 · 머리말을 붙이지 않는다.
- [주소1] 같은 표시는 그대로 둔다. 숫자 · 단위는 바꾸지 않는다.
- 제품 · 구성품 이름은 뜻으로 옮기지 않는다. '이름표'에 있는 이름을 로마자로 적은 말이면(예: Tteokbokki → 떡볶이) 이름표의 한국어 이름을 그대로 쓴다. 이름표에 없는 고유 이름은 소리 나는 대로 적는다.`;

/** 12/9 채채: 'Totteok powder'를 '토떡 분말'로 옮긴 것 → 등록한 제품 · 구성품 이름을 이름표로 같이 보낸다 (라벨에 나오는 공개 이름만) */
function name_list(names: string[] = []) {
  const clean = [...new Set(names.map((n) => String(n ?? '').replace(/\s+/g, ' ').trim()).filter((n) => n && n.length <= 60))].slice(0, 20);
  return clean.length ? `\n\n이름표:\n${clean.map((n) => `- ${n}`).join('\n')}` : '';
}

export async function translate_to_korean(text: string, token?: string, names: string[] = []): Promise<TranslateResult> {
  // 유료 AI라 제품을 고칠 수 있는 사람만 (팀 DB에서는 로그인 팀원)
  const blocked = await product_write_access(token);
  if (blocked) return { ok: false, error: blocked };
  const t = String(text ?? '').trim().slice(0, 2000);
  if (!/[A-Za-z]/.test(t)) return { ok: false, error: '해석할 영어 문구 없음' };
  if (!process.env.OPENAI_API_KEY || !process.env.OPENAI_MODEL) return { ok: false, error: 'AI 키가 없어 해석을 보여 줄 수 없음' };
  // 라벨 문구라도 주소 · 전화가 섞여 있으면 가려서 보낸다
  const m = mask_for_ai(t);
  try {
    const res = await new OpenAI().responses.create({ model: process.env.OPENAI_MODEL, instructions: INSTRUCTIONS + mask_for_ai(name_list(names)).text, input: m.text, store: false });
    const out = res.output_text.trim();
    return out ? { ok: true, text: restore_masks(out, m.masks).text } : { ok: false, error: '해석 실패. 다시 시도' };
  } catch (e) {
    return { ok: false, error: e instanceof OpenAI.RateLimitError ? 'AI 사용량 한도 도달. 잠시 후 다시 시도' : '해석 실패. 다시 시도' };
  }
}
