// [규제] SFA 구성품별 질문 제목 문구의 서버 측 OpenAI 호출. 키(OPENAI_API_KEY)와 모델(OPENAI_MODEL)은 서버 환경변수에서만 읽는다.
// 다른 기능과 같은 방식(openai SDK의 responses.parse + zod 형식)을 쓴다. 보내는 내용은 sfa_wording.ts의 고정 문장과 선택지뿐이다.
import "server-only";
import OpenAI from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import { z } from "zod";
import { resolve_wording, type WordingResult } from "./sfa_wording";

const wording_format = zodTextFormat(z.object({ question: z.string() }), "sfa_question_wording");
// 입력이 제품과 무관한 고정 문장이라, 검사를 통과한 문구는 서버 프로세스 안에서 1시간 다시 쓴다(질문마다 다시 부르지 않음).
const cache_ms = 60 * 60 * 1000;
let cached: { wording: string; at: number } | null = null;
let pending: Promise<WordingResult> | null = null;

export async function sfa_question_wording(): Promise<WordingResult> {
  if (cached && Date.now() - cached.at < cache_ms) return { status: "ok", wording: cached.wording };
  pending ??= resolve_wording(
    { key: process.env.OPENAI_API_KEY, model: process.env.OPENAI_MODEL },
    async ({ instructions, input }, signal) => {
      const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY, maxRetries: 0 });
      const response = await client.responses.parse({
        model: process.env.OPENAI_MODEL!.trim(), store: false, max_output_tokens: 1000,
        instructions, input, text: { format: wording_format },
      }, { signal });
      return response.output_parsed?.question;
    },
  ).then((result) => {
    if (result.status === "ok") cached = { wording: result.wording, at: Date.now() };
    return result;
  }).finally(() => { pending = null; });
  return pending;
}
