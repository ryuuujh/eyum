// 12/8 박진혁(번역 2차): 한국어 역번역 실제 모델 호출(서버 전용). translate 서버와 같은 환경변수(OPENAI_API_KEY·OPENAI_MODEL, 라벨 전용 LABELS_OPENAI_API_KEY)를 서버에서만 읽고 키·모델이 없으면 꺼짐.
// 이번 작업에서는 이 파일로 실제 호출을 하지 않았다(route는 승인된 가상 시연 제품·정확한 요청 해시·승인 호출 횟수가 있어야만 여기까지 온다).
import 'server-only';
import OpenAI from 'openai';
import { zodTextFormat } from 'openai/helpers/zod';
import { find_leftovers } from '@/lib/sanitize';
import { meaning_prompt_version, meaning_response_schema, type MeaningRequest } from '../services/meaning_request';
import { create_meaning_core, meaning_limits } from './meaning_core';

// 2026-12-13 meaning-2: 독립 재번역. 한국어 원문을 보내지 않고 라벨 문구만 보낸다. 다듬으면 다시 원문처럼 보여 차이가 가려지므로 직역시킨다.
const instructions = `You make a literal Korean back-translation of food label texts that are already written in the label language (English or French). A Korean reviewer compares your Korean with the original Korean text, which you are not shown. Return only the JSON format.
Rules:
- For each item id, translate the given text into Korean as literally as Korean grammar allows (ko): keep the sentence order, translate each word by its own meaning, and do not smooth, summarize, correct or improve anything. Never replace a description with the Korean food name it probably refers to (for example translate "gâteaux de riz coréens en bâtonnets" as "막대 모양의 한국식 쌀 케이크", never as "떡"). Keep brand names and codes in Latin letters (for example Totteok, B).
- Do NOT change the given text and do not translate any other text.
- Keep every number and unit exactly. Keep negation, prohibition and condition words (not, no, without, free, may contain, sans, peut contenir, ne ... pas) with the same meaning in Korean. Never turn "may contain X" into "contains X" or the reverse.
- Do not add facts, allergens, origins, dates or claims that are not in the text. Do not output allergens that the text does not mention.
- If the given text has a grammar or spelling error (for example a missing elision such as "le absorbeur"), words in another language, or wording that is unclear or unusual for a food label, set uncertain=true and name it briefly in note, in Korean.
- Use plain text only. No HTML, no Markdown.
- Set uncertain=true and explain briefly in note when the text is ambiguous or you are not sure.`;
const api_key = process.env.LABELS_OPENAI_API_KEY?.trim() || process.env.OPENAI_API_KEY?.trim() || '';
const model_name = process.env.OPENAI_MODEL?.trim() || null;
const enabled = Boolean(api_key && model_name);
const client = enabled ? new OpenAI({ apiKey: api_key, timeout: meaning_limits.timeout_ms, maxRetries: 0 }) : null;

async function call_model(req: MeaningRequest, model: string, signal: AbortSignal): Promise<unknown> {
  if (!client) throw new Error('AI가 꺼져 있어요.');
  const res = await client.responses.parse({
    model, instructions,
    input: JSON.stringify({ language: req.country === 'fr' ? 'French (France)' : 'English (Singapore)', items: req.items.map(i => ({ id: i.id, text: i.text })) }),
    text: { format: zodTextFormat(meaning_response_schema, 'label_meaning') },
    max_output_tokens: 6000,
    store: false,
  }, { signal });
  if (!res.output_parsed) throw new Error('AI 답을 읽지 못했어요.');
  return res.output_parsed;
}
// 개발 서버가 모듈을 다시 읽어도 호출량 제한·캐시를 유지하려고 globalThis에 둔다.
// 지시문이나 모델이 바뀌면 새로 만든다(바꾸기 전 지시문으로 계속 응답하지 않도록, 번역 엔진과 같은 방식).
const meaning_core_version = `${meaning_prompt_version}|${model_name ?? ''}|${instructions}`;
const G = globalThis as unknown as { __labels_meaning_core_v?: { version: string; core: ReturnType<typeof create_meaning_core> } };
if (G.__labels_meaning_core_v?.version !== meaning_core_version) G.__labels_meaning_core_v = { version: meaning_core_version, core: create_meaning_core({ model: enabled ? model_name : null, call_model, check_safe: text => find_leftovers(text, { allowPercent: true }).map(l => l.name) }) };
export const meaning_core = G.__labels_meaning_core_v.core;
