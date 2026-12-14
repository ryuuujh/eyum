// 2026-12-13 최유진(feature_spec §124): 라벨 근거 자료가 바뀌었을 때 바뀐 곳 발췌를 AI에 보내 정리를 받는다(서버 전용).
// 라벨 번역과 같은 키·모델(LABELS_OPENAI_API_KEY 또는 OPENAI_API_KEY, OPENAI_MODEL)과 같은 방식(openai responses.parse + zod 응답 형식 + store:false, 자동 재시도 0회).
// 보내는 것: 공식 공개 원문 발췌, 라벨 규칙의 [확인] 제목·근거 조항, 제품 종류 설명(law_change_review.ts product_profile)뿐이다.
//  제품별 자료·기업 원본·개인정보는 보내지 않으므로 라벨 번역의 제품 승인 목록(ai_access.ts) 대상이 아니다.
// 답은 그대로 쓰지 않는다: law_watch_job.ts가 verify_law_review로 인용·[확인] id·시행일을 대조한 뒤에만 알림에 붙인다.
import 'server-only';
import OpenAI from 'openai';
import { zodTextFormat } from 'openai/helpers/zod';
import { law_review_instructions, law_review_request, law_review_schema, type LawReviewInput } from '../services/law_change_review';

const model = process.env.OPENAI_MODEL?.trim() || null;
const api_key = process.env.LABELS_OPENAI_API_KEY?.trim() || process.env.OPENAI_API_KEY?.trim() || '';

/** 키·모델이 없으면 undefined(자동 확인은 AI 정리 없이 발췌만 남긴다). */
export function law_review_asker(): ((input: LawReviewInput) => Promise<{ raw: unknown; model: string }>) | undefined {
  if (!api_key || !model) return undefined;
  const client = new OpenAI({ apiKey: api_key, timeout: 90_000, maxRetries: 0 });
  return async input => {
    const res = await client.responses.parse({
      model,
      instructions: law_review_instructions,
      input: law_review_request(input),
      text: { format: zodTextFormat(law_review_schema, 'label_law_review') },
      max_output_tokens: 6000,
      store: false,   // 보낸 내용을 OpenAI 쪽에 저장하지 않음
    });
    if (!res.output_parsed) throw new Error('AI 답을 읽지 못함');
    return { raw: res.output_parsed, model };
  };
}
