// 12/4 박진혁: 라벨 AI 번역 서버 연결. OPENAI_API_KEY·OPENAI_MODEL은 서버에서만 읽고 브라우저·로그로 보내지 않는다.
// 12/4: SDK 자동 재시도 0회(앱 재시도도 없음, 실패는 core가 2분 기억). 팀 공통 방식(제품 관리 extract.ts, CoA coa_ai_server.ts)과 같이 openai 패키지 responses.parse + zod 응답 형식 + store:false.
import 'server-only';
import OpenAI from 'openai';
import { zodTextFormat } from 'openai/helpers/zod';
import { find_leftovers } from '@/lib/sanitize';
import { ai_prompt_version, ai_response_schema, ai_schema_version, type AiRequest } from '../services/ai_translation';
import { create_translate_core, default_limits } from './ai_translate_core';

const instructions = `You translate food label source texts into the target label language and classify allergens. Return only the JSON format.
Rules:
- Translate faithfully. Keep the meaning, order and structure. Never add, drop, merge or reorder ingredients. Keep every number and unit exactly (localized decimal separator is allowed). Keep negations ("do not", "금지", "않") as negations.
- Do not invent facts, brand names, manufacturers, addresses, origins, quantities, dates or claims. Translate origin words (e.g. 국산, 태국산) only as the origin of that ingredient.
- Use plain text only. No HTML, no Markdown, no bold markers.
- In French, always use elision before a word starting with a vowel or a mute h: l'absorbeur, d'eau, n'est, qu'il (never "le absorbeur" or "de eau").
- Never leave Korean (Hangul) characters in any translated text. Translate Korean food words, or romanize them when there is no established term; romanize Korean brand words.
- Fixed terms (they apply to every text and every component name):
  - 또떡 is a brand (also inside names such as 또떡파우더B) = "Totteok" in every language.
  - 떡 (generic) in English = "rice cake(s)"; never write "tteok" in English.
  - 떡 (generic) in French = a descriptive French name with "coréen", never copied with brackets: "bâtonnets de riz coréens" (singular "bâtonnet de riz coréen") for tteokbokki sticks; if any component name in the input contains 떡볶이, every 떡 in that input means tteokbokki sticks, and a repeated mention may be shortened to "bâtonnets de riz". Use "tranches de riz coréennes" for sliced soup rice cakes (떡국떡), otherwise "gâteaux de riz coréens" (singular "gâteau de riz coréen"). Example: 컵에 떡을 넣고 → "Mettez les bâtonnets de riz coréens dans le gobelet". In French never write the English words "rice cake", never write "gâteau de riz" alone (it reads as rice pudding), and never write "tteok" alone; a name may start with "Tteok – " before the descriptive name.
  - 떡볶이 is a dish name = "tteokbokki". 떡볶이떡 = "tteokbokki rice cake" in English, "Tteok – bâtonnets de riz coréens" in French.
- Component names (name_text of each component) are often brand or internal names (for example 또떡파우더B, 떡볶이떡 s). Translate only the words that are in the component name itself and romanize Korean brand words; keep letters and codes such as B or s. Never replace a component name with one of its ingredients or describe it by its contents (for example never turn 또떡파우더B into "Tomato Powder"). Component names are written in the target language like every other text (French on a French label, never English there), and the fixed terms above apply to them too.
- For each ingredient path, translate the ingredient name (name_text) and its origin text (origin_text, or null). Write origin_text as the plain country name of the registered origin (for example Korea or Italy; French: Corée or Italie), never as an adjective, a phrase such as Domestic, or Origine …; translate 국산 or 국내산 as the country name Korea (Corée in French). Give a short Korean back-translation (back_ko).
- For each ingredient, list allergen groups it directly contains using only the given group keys (gluten, crustacean, egg, fish, peanut, soy, milk, tree_nut, celery, mustard, sesame, sulphite, lupin, mollusc). If unsure, mark uncertain=true. An empty list does not mean the ingredient is allergen-free.
- For cross_contact text: translate it, set kind (none = the text says there is none, facility = processed in a facility that also handles X, may_contain = may contain X, unclear) and list the groups mentioned.
- Mark uncertain=true and explain in note when the source is ambiguous or you are not sure of the translation.
- Product name (text id "product_name"): keep brand names, abbreviations and codes exactly as written (for example keep GF and EZ as GF and EZ; romanize Korean brand words). Never expand an abbreviation or add explanations, glosses, claims or words in parentheses that are not in the source (for example never turn "GF" into "Sans Gluten" or "Gluten Free"). If the source itself contains the generic description, translate it.
- Use the established label wording for these Korean terms: 글루텐 프리 / 글루텐프리 / 무글루텐 = "sans gluten" (French) or "gluten-free" (English); 주정 (food-grade ethyl alcohol used as an ingredient or processing aid) = "alcool éthylique" (French) or "ethyl alcohol" (English); 탈산소제 = "absorbeur d'oxygène" (French) or "oxygen absorber" (English). These are not uncertain translations.
- Keep boundaries exact (temperatures and other limits): 이하 = "or below" / "or less" (French "ou moins" or "inférieure ou égale à"), 이상 = "or above" / "or more" (French "ou plus" or "supérieure ou égale à"), 미만 = "below" / "less than" (French "inférieure à"), 초과 = "above" / "more than" (French "supérieure à"). Never translate 이하 as a plain "below" or 이상 as a plain "above" (for example "-18℃ 이하" = "at or below -18℃", never "below -18℃").
- Text id "precaution" is a caution text written by a person (any language). Translate it into the target language. If it is already in the target language, return it unchanged and say so in note. Never soften, drop or add warnings, negations, allergens, numbers, units, temperatures or storage conditions (keep each storage condition paired with its own temperature). Do not add any facts or advice.
- If the input has review_findings, they are problems an automatic checker found in your previous answer for the same input (written in Korean or English). Fix each one in this answer while following every rule above. If a finding cannot be fixed faithfully, keep uncertain=true and explain why in note. Never add content to satisfy a finding. Do not copy findings you have fixed into note; note only what is still uncertain in this answer.`;

export const ai_model = process.env.OPENAI_MODEL?.trim() || null;
// 12/4: 라벨 전용 키 변수(선택). 시연 서버는 공용 OPENAI_API_KEY를 빈 값으로 띄워 다른 기능(제품 자료 읽기·CoA 등)의 AI 호출을 막고,
// 라벨에만 실행 시 이 변수로 키를 넘긴다(환경 파일 변경 없음). 없으면 공용 키를 쓴다.
const api_key = process.env.LABELS_OPENAI_API_KEY?.trim() || process.env.OPENAI_API_KEY?.trim() || '';
const enabled = Boolean(api_key && ai_model);
const client = enabled ? new OpenAI({ apiKey: api_key, timeout: default_limits.timeout_ms, maxRetries: 0 }) : null;

async function call_model(req: AiRequest, model: string, signal: AbortSignal, findings?: string[]): Promise<unknown> {
  if (!client) throw new Error('AI 번역이 꺼져 있어요.');
  const res = await client.responses.parse({
    model,
    instructions,
    // 2026-12-11: 자동 재번역이면 이전 응답의 확인 필요 사항(review_findings)을 함께 보낸다. 원문 외 새 정보는 없다(검사 결과 문장뿐).
    input: JSON.stringify({ target_language: req.target_lang === 'fr' ? 'French (France)' : 'English (Singapore)', texts: req.texts, components: req.components, ...(findings?.length ? { review_findings: findings } : {}) }),
    text: { format: zodTextFormat(ai_response_schema, 'label_translation') },
    max_output_tokens: 6000,
    store: false,                         // 보낸 원문을 OpenAI 쪽에 저장하지 않음
  }, { signal });
  if (!res.output_parsed) throw new Error('AI 답을 읽지 못했어요.');
  return res.output_parsed;
}

// 서버 한 대 안의 메모리 캐시·제한(개발 서버 재시작 시 초기화).
// 2026-12-13: 개발 서버는 코드를 고쳐도 globalThis에 고정한 예전 엔진(예전 지시문·검사 함수)을 계속 썼다(실제 확인에서 v7 코드인데 응답이 prompt v2).
// 지시문·응답 형식 버전이 바뀌면 엔진을 새로 만든다. 같은 버전 안에서는 고정해 HMR로 호출 제한·캐시가 초기화되지 않게 한다.
const core_version = `${ai_prompt_version}|${ai_schema_version}`;
const G = globalThis as unknown as { __labels_ai_core_v?: { version: string; core: ReturnType<typeof create_translate_core> } };
if (G.__labels_ai_core_v?.version !== core_version) G.__labels_ai_core_v = { version: core_version, core: create_translate_core({
  model: enabled ? ai_model : null,
  call_model,
  check_safe: (text) => find_leftovers(text, { allowPercent: true }).map(l => l.name),
}) };
export const translate_core = G.__labels_ai_core_v.core;
