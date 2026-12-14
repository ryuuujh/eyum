'use server';
// 영문 라벨 문구(주의 문구 · 조리방법) 한국어 해석 보기 (12/8 채채). 저장되는 한국어 값은 ko_text.ts (12/11).
import { translate_core } from './ko_text';
import { product_write_access } from './save';

export type TranslateResult = { ok: true; text: string } | { ok: false; error: string };

export async function translate_to_korean(text: string, token?: string, names: string[] = []): Promise<TranslateResult> {
  // 유료 AI라 제품을 고칠 수 있는 사람만 (팀 DB에서는 로그인 팀원)
  const blocked = await product_write_access(token);
  if (blocked) return { ok: false, error: blocked };
  return translate_core(text, names);
}
