"use client";

// 번역문의 한국어 뜻 (2026-12-08 담당자 요청 — 번역 언어를 몰라도 검수할 수 있게, 번역본 [한국어 뜻 표시]).
// - 번역 언어 + 번역문 글을 키로 이 브라우저(localStorage eyum_coa:gloss)에 담아 둔다. 같은 언어의 같은 글이면 다시 AI를 부르지 않고,
//   담당자가 칸을 고치면 글이 달라져 그 칸만 '한국어 뜻 없음'이 된다.
//   언어를 키에 넣는 까닭(PR #44 리뷰): 글자가 같아도 언어마다 뜻이 다르다 (프랑스어 pain = 빵, 영어 pain = 통증).
//   전에는 글만 키라 다른 언어 번역본의 같은 낱말에 앞서 만든 뜻이 떴다. 언어 없이 저장된 예전 뜻은 읽을 때 버린다.
// - 번역본(저장·검수 완료)·내보낸 Word·PDF에는 넣지 않는다. 다른 기기·팀원과는 공유되지 않는다.
// - AI 결과라 참고용이다. 숫자·결과 확인은 원본 대조(빨강·주황)와 원본 파일로 한다.

const gloss_key = "eyum_coa:gloss";
const max_entries = 4000;

export type GlossMap = Record<string, string>;

const key_mark = "␟";
/** 저장 키: 번역 언어 + 글 */
export const gloss_key_of = (lang: string, text: string) => `${lang}${key_mark}${text.trim()}`;

/** 한국어 뜻이 필요한 글: 낱말 글자가 있는 번역문 (숫자·코드뿐인 칸은 뜻이 같으므로 뺀다) */
export const needs_gloss = (text: string) => /\p{L}/u.test(text) && !/^[\p{Script=Hangul}\p{N}\p{P}\p{S}\s]+$/u.test(text);

export function load_gloss(): GlossMap {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(gloss_key) ?? "{}");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: GlossMap = {};
    for (const [key, value] of Object.entries(parsed)) if (typeof value === "string" && key.includes(key_mark)) out[key] = value;
    return out;
  } catch {
    return {};
  }
}

/** 새 뜻을 더해 저장한다. 많아지면 오래 넣은 것부터 지운다 (객체는 넣은 순서를 지킨다) */
export function save_gloss(current: GlossMap, added: GlossMap): GlossMap {
  const merged: GlossMap = { ...current };
  for (const [key, value] of Object.entries(added)) {
    delete merged[key];
    merged[key] = value;
  }
  const keys = Object.keys(merged);
  const kept: GlossMap = {};
  for (const key of keys.slice(Math.max(0, keys.length - max_entries))) kept[key] = merged[key];
  try {
    window.localStorage.setItem(gloss_key, JSON.stringify(kept));
  } catch {
    // 저장 공간이 차면 이번 화면에서만 쓴다
  }
  return kept;
}

/** 서버(AI)에 한국어 뜻을 묻는다 (lang = 번역문의 언어). 순서대로 돌려준다 */
export async function fetch_gloss(texts: string[], lang: string, signal?: AbortSignal): Promise<string[]> {
  const form = new FormData();
  form.append("action", "gloss");
  form.append("lang", lang);
  form.append("texts", JSON.stringify(texts));
  const response = await fetch("/certificates/api/ai", { method: "POST", body: form, signal });
  const body = (await response.json().catch(() => null)) as { korean?: unknown; error?: string } | null;
  if (!response.ok || !Array.isArray(body?.korean)) throw new Error(body?.error ?? "한국어 뜻을 받지 못했습니다.");
  return body.korean.map((item) => (typeof item === "string" ? item : ""));
}
