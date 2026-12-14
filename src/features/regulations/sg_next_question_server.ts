// [규제] 싱가포르 ‘다음 질문’ 선택의 서버 측 OpenAI 호출. 키(OPENAI_API_KEY)·모델(OPENAI_MODEL)은 서버 환경변수에서만 읽는다.
// 다른 기능과 같은 방식(openai SDK responses.parse + zod 형식). 보내는 내용은 sg_rule_engine.ts의 pick_input뿐이다:
// 규칙 요약·예외·출처 절 이름, 열린 사실(익명 대상 c1…), 이미 확인된 사실 값. 제품명·구성품 이름·원재료·거래처·배합표는 보내지 않는다.
// 결과는 사실표마다 다르므로 서버에서 문구를 보관해 다른 제품에 다시 쓰지 않는다(예전 공통 문구 캐시와 다름).
// 격리 확인에서는 OPENAI_BASE_URL로 로컬 모의 응답 서버를 가리켜 같은 호출 경로를 그대로 쓴다(SDK 표준 환경변수).
import "server-only";
import OpenAI from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import { z } from "zod";
import type { FactSheet, PickResult } from "./sg_rule_engine";
import { resolve_pick } from "./sg_next_question";

const pick_format = zodTextFormat(z.object({
  rule_id: z.string(), source_id: z.string(), fact_id: z.string(), target: z.string(), question: z.string(),
}), "sg_next_question");

export async function sg_next_question(sheet: FactSheet): Promise<PickResult> {
  return resolve_pick(sheet, { key: process.env.OPENAI_API_KEY, model: process.env.OPENAI_MODEL }, async ({ instructions, input }, signal) => {
    const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY, maxRetries: 0 });
    const response = await client.responses.parse({
      model: process.env.OPENAI_MODEL!.trim(), store: false, max_output_tokens: 1000,
      instructions, input, text: { format: pick_format },
    }, { signal });
    return response.output_parsed;
  });
}
