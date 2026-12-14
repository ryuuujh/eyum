// 12/4 박진혁: 라벨 AI 현지어 번역 + 원재료 알레르기 후보 추출(순수 함수). 실제 호출은 server/ai_translate_server.ts만 한다.
// 원칙(feature_spec 21절):
// - 보내는 것: 제품명·원재료(구성품명·원재료명·원산지 표기·하위 구조)·상세 보관 문구·조리 방법·교차접촉 원문. 제조원·주소·사업자·수치(내용량·영양·날짜·LOT·CTN)는 보내지 않는다.
// - 연결: 구성품 ref(id 또는 같은 스냅샷 안의 순번) + 원재료 경로("1.2.1"). 이름으로 연결하지 않는다(같은 이름 구성품 대비).
// - 응답은 zod 형식 + 이 파일의 검증을 통과한 값만 쓴다. 숫자·단위·부정 의미가 바뀌거나 HTML/Markdown 기호가 있으면 '불확실'로 보류한다.
// - 강조(굵게)는 AI가 준 서식이 아니라, 검증된 알레르기 분류로 화면 코드가 위치(emphasis)를 계산해 적용한다.
// - AI 번역 성공 ≠ 법령 적합성 확인. legal_approval·print_ready는 다른 곳에서 계속 false.
import { z } from 'zod';
import type { MappedProduct } from '../adapters/product_api';
import type { Ingredient } from '../adapters/product_validator';
import type { DraftRow, LabelDraft } from './label_generator';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { component_refs, component_order } from './component_ref.ts';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { local_name, korean_name, group_name, needs_specific_name, find_term, name_variants, type AllergenGroup } from './allergen_terms.ts';
// @ts-expect-error -- Node.js 직접 실행 테스트용 확장자
import { ingredient_substitution, corrected_ingredients } from './ingredient_translation.ts';
// @ts-expect-error -- Node.js 직접 실행 테스트용 확장자
import { direct_ingredient_spans } from './allergen_statements.ts';
// @ts-expect-error -- Node.js 직접 실행 테스트용 확장자
import { review_directions } from './instruction_meaning.ts';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { allergen_groups, allergen_group_of, allergen_listed, country_group, suspect_allergens, suspect_groups_in, allergen_status_of, allergen_status_unconfirmed, allergen_status_clears, non_mandatory_allergen, parse_cross_list } from './allergen_review.ts';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { fr_elision_problems, term_problems, temperature_problems, cross_problems, origin_problems, canonical_origin, is_unknown_value, negation_added, negation_clause_problems, precaution_problems, language_guess, english_storage_text, has_source_negation, has_target_negation } from './ai_checks.ts';

// v2(12/7): 직접 입력한 주의 문구(precaution) 번역 규칙 추가. 프롬프트가 바뀌면 캐시 키가 달라져 이전 번역을 재사용하지 않는다.
// 2026-12-11: v3 — 제품명 약어·브랜드 유지(GF를 Sans Gluten으로 풀지 않음), 글루텐 프리·주정·탈산소제 번역어 지정. 버전이 바뀌면 서버 캐시의 예전 번역을 쓰지 않는다.
export const ai_prompt_version = 'labels-ai-prompt-v14';   // 2026-12-11 v4: 자동 재번역(review_findings) 지시 추가 · 2026-12-12 v5: 구성품 이름 규칙(원재료 이름으로 바꾸지 않음) · 2026-12-13 v6: 이하·이상·미만·초과 경계값 규칙 · v7: 번역문에 한글 남기지 않음(떡 = tteok), 고친 지적을 note에 옮겨 적지 않음 · v8: 고정 용어(또떡 = Totteok, 떡 = rice cake·gâteau de riz, 떡볶이 = tteokbokki) · v9: 프랑스어 떡은 coréen을 붙인 설명형 이름(gâteau de riz 단독 금지) · v10: 프랑스 라벨 구성품 이름도 프랑스어, 프랑스어 모음 앞 축약 · v11: 고정 용어를 언어별 줄로 나누고 프랑스어에 영어 rice cake 금지 · v12: 떡볶이 구성품이 있으면 그 요청의 떡은 bâtonnets de riz · v13: 괄호 표기(gâteau(x)) 없이 단수·복수를 풀어 쓰고 예문 추가 · v14: 프랑스어 떡 = gâteaux de riz coréens(A안, 떡볶이떡 = … en bâtonnets)
export const ai_schema_version = 'labels-ai-schema-v1';
export const ai_max_request_chars = 8000;

// ───── 요청 ─────
export type AiText = { id: 'product_name' | 'storage' | 'instructions' | 'precaution'; source: string; source_lang: 'ko' | 'en' };
export type AiIngredient = { path: string; name: string; origin: string | null };
export type AiComponent = { ref: string; name: string; ingredients: AiIngredient[]; cross_contact: string | null };
export type AiRequest = { country: 'fr' | 'sg'; target_lang: 'fr' | 'en'; texts: AiText[]; components: AiComponent[] };

function confirmed_text(product: MappedProduct, key: string): string | null {
  const f = product.source.fields.find(x => x.key === key);
  // 12/10: '모름'·'미확인' 같은 값은 확인된 문구가 아니다(번역 요청·라벨 문구에서 제외).
  return f?.status === 'confirmed' && f.usable && typeof f.raw === 'string' && f.raw.trim() && !is_unknown_value(f.raw) ? f.raw.trim() : null;
}
// 2026-12-12(최유진, 유정현 안내 · 담당자 결정):
// 조리방법·주의 문구의 번역 원문을 고른다(제품 관리 PR #60). value_ko = 원문이 한국어면 원문, 영어면 제품 담당자 확인 뒤 만든 한국어 번역, 번역 전이면 null.
//  - SG + 영어 원문: 번역 없이 그대로(value_ko는 한국어 뜻으로만).
//  - 한국어 원문: 그 한국어를 번역.
//  - 그 밖(FR의 영어 원문, SG에서 영어로 확신 못 하는 원문 — 조리방법·주의 문구 모두): value_ko가 있으면 value_ko를 번역, 없으면(번역 전·예전 응답) 지금처럼 원문을 영어로 보고 번역.
export type FreeTextSource = { text: string; language: 'ko' | 'en'; ko: string | null; translate: boolean; from_value_ko: boolean };
export function free_text_source(product: MappedProduct, key: 'product.cooking_en' | 'product.caution_en', country: 'fr' | 'sg'): FreeTextSource | null {
  const raw = confirmed_text(product, key);
  if (!raw) return null;
  const value_ko = product.source.fields.find(x => x.key === key)?.value_ko;
  const ko = typeof value_ko === 'string' && value_ko.trim() && !is_unknown_value(value_ko) ? value_ko.trim() : null;
  if (has_hangul(raw)) return { text: raw, language: 'ko', ko: raw, translate: true, from_value_ko: false };
  // 2026-12-13(유정현 추가 검증 "조리방법은 한글이 없으면 영어로 처리 … 조리방법도 동일하게 언어를 확인"): 예전에는 조리방법만 한글이 없으면 무조건 영어로 봐서
  // 프랑스어·일본어 조리방법이 SG 라벨에 그대로 들어가고 번역 요청에서도 빠졌다 → 주의 문구와 같은 언어 판별을 쓴다(영어로 보일 때만 원문 그대로).
  const english = language_guess(raw) === 'en';
  if (country === 'sg' && english) return { text: raw, language: 'en', ko, translate: false, from_value_ko: false };
  if (ko) return { text: ko, language: 'ko', ko, translate: true, from_value_ko: true };
  return { text: raw, language: 'en', ko: null, translate: true, from_value_ko: false };
}
function flatten(items: Ingredient[], parent: string, out: AiIngredient[]) {
  items.forEach((item, i) => {
    const path = parent ? `${parent}.${i + 1}` : String(i + 1);
    out.push({ path, name: item.name, origin: item.origin ?? null });
    flatten(item.children, path, out);
  });
}
// 국가별로 번역이 필요한 원문만 모은다(포장과 무관 — 포장별로는 쓰는 줄만 골라 적용하므로 같은 결과를 안전하게 재사용).
export function build_ai_request(product: MappedProduct, country: 'fr' | 'sg'): AiRequest {
  const texts: AiText[] = [];
  const name_en = confirmed_text(product, 'product.name_en');
  if (country === 'fr') texts.push(name_en ? { id: 'product_name', source: name_en, source_lang: 'en' } : { id: 'product_name', source: product.source.name_ko, source_lang: 'ko' });
  else if (!name_en) texts.push({ id: 'product_name', source: product.source.name_ko, source_lang: 'ko' });
  const storage = confirmed_text(product, 'product.storage_text');
  // 12/8(38): 이미 영어로 쓰인 보관 문구는 싱가포르 라벨에 그대로 쓰므로 번역 요청에 넣지 않는다(최소 전송). 프랑스 라벨은 영어 원문도 번역 대상(원문 언어를 영어로 표시).
  if (storage && !(country === 'sg' && english_storage_text(storage))) texts.push({ id: 'storage', source: storage, source_lang: has_hangul(storage) ? 'ko' : english_storage_text(storage) ? 'en' : 'ko' });
  // cooking_en: 프랑스 라벨은 번역 대상. 싱가포르는 영어 그대로 쓰지만 한글이 섞여 있으면(영어로 쓸 수 없음) 한국어 원문으로 번역 요청한다.
  // 2026-12-12: 영어 원문을 번역할 때 value_ko가 있으면 value_ko를 보낸다(free_text_source).
  const cooking = free_text_source(product, 'product.cooking_en', country);
  if (cooking?.translate) texts.push({ id: 'instructions', source: cooking.text, source_lang: cooking.language });
  // 12/7: 제품 관리 "주의 문구"(product.caution_en, 확인됨 값만). 입력 언어는 강제하지 않으므로 SG에서 이미 영어로 보이는 값은 번역 없이 쓰고 보내지 않는다(제품명 영문과 같은 최소 전송).
  // 이 필드가 응답에 없거나 확인 전이면 요청이 이전과 완전히 같아 기존 승인 해시도 그대로다. 확인된 값이 생기면 요청 내용이 달라져 해시가 달라지므로 다시 승인해야 전송된다.
  const caution = free_text_source(product, 'product.caution_en', country);
  if (caution?.translate) texts.push({ id: 'precaution', source: caution.text, source_lang: caution.language });
  const refs = component_refs(product.components);
  const components = product.components.map((c, i) => {
    const ingredients: AiIngredient[] = [];
    flatten(c.ingredients, '', ingredients);
    const cross = c.cross_contact;
    const cross_raw = cross && (cross.status === 'confirmed' || cross.status === 'not_applicable') && typeof cross.raw === 'string' && cross.raw.trim() ? cross.raw.trim() : null;
    // 12/10: '미확인'·'모름'은 번역 대상이 아니고, 알레르기 이름 목록뿐인 값은 AI 없이 현지어 문구로 만든다(parse_cross_list) → 둘 다 요청에서 뺀다.
    const cross_text = cross_raw && !is_unknown_value(cross_raw) && !parse_cross_list(cross_raw) ? cross_raw : null;
    return { ref: refs[i].ref, name: c.name, ingredients, cross_contact: cross_text };
  });
  return { country, target_lang: country === 'fr' ? 'fr' : 'en', texts, components };
}
// 12/7: 라벨 탭에서 사용자가 직접 입력한 주의 문구 번역 요청. 제품 관리 원문이 아니라 사용자가 쓴 글이라 별도 요청(별도 경로·별도 승인)으로 만든다.
// 같은 글·같은 국가면 요청 내용이 같아 서버 캐시와 승인 해시가 그대로 맞는다. 한글이 있으면 한국어, 없으면 영어로 "추정"만 하고 AI에는 대상 언어일 수도 있다고 알린다.
export const note_max_chars = 500;
export const has_hangul = (text: string): boolean => /[가-힣]/.test(text);
export const normalize_note = (text: string): string => text.normalize('NFC').replace(/\r\n?/g, '\n').trim();
export function build_note_request(country: 'fr' | 'sg', text: string): AiRequest {
  const source = normalize_note(text);
  return { country, target_lang: country === 'fr' ? 'fr' : 'en', texts: [{ id: 'precaution', source, source_lang: has_hangul(source) ? 'ko' : 'en' }], components: [] };
}
export function prepare_note_request(body: unknown): { ok: true; code: string; req: AiRequest } | { ok: false; status: 'bad_request' | 'too_large'; message: string } {
  const { code, country, text } = (body ?? {}) as { code?: unknown; country?: unknown; text?: unknown };
  if (typeof code !== 'string' || !code.trim() || code.length > 100 || (country !== 'fr' && country !== 'sg') || typeof text !== 'string') return { ok: false, status: 'bad_request', message: '제품 코드·수출국(fr·sg)·주의 문구 필요' };
  const source = normalize_note(text);
  if (!source) return { ok: false, status: 'bad_request', message: '번역할 주의 문구 없음' };
  if (source.length > note_max_chars) return { ok: false, status: 'too_large', message: `주의 문구 ${note_max_chars}자 초과 · AI 전송 안 함` };
  return { ok: true, code, req: build_note_request(country, source) };
}
export function ai_request_has_work(req: AiRequest): boolean {
  return req.texts.length > 0 || req.components.some(c => c.ingredients.length > 0 || c.cross_contact);
}
// 보낼 글 전체(민감정보 검사·길이 제한용). 필드 이름이 아닌 실제 값만 이어 붙인다.
export function ai_request_text(req: AiRequest): string {
  return [...req.texts.map(t => t.source), ...req.components.flatMap(c => [c.name, ...c.ingredients.flatMap(i => [i.name, i.origin ?? '']), c.cross_contact ?? ''])].filter(Boolean).join('\n');
}

// ───── 응답 형식(OpenAI 구조화 응답과 서버 재검증에 같이 씀) ─────
const group_enum = z.enum(allergen_groups as [string, ...string[]]);
export const ai_response_schema = z.object({
  texts: z.array(z.object({ id: z.enum(['product_name', 'storage', 'instructions', 'precaution']), text: z.string(), back_ko: z.string(), uncertain: z.boolean(), note: z.string() })),
  components: z.array(z.object({
    ref: z.string(), name_text: z.string(), name_back_ko: z.string(),
    ingredients: z.array(z.object({ path: z.string(), name_text: z.string(), origin_text: z.string().nullable(), back_ko: z.string(), allergens: z.array(z.object({ group: group_enum, basis: z.string() })), uncertain: z.boolean() })),
    cross_contact: z.object({ text: z.string(), back_ko: z.string(), kind: z.enum(['none', 'facility', 'may_contain', 'unclear']), groups: z.array(group_enum) }).nullable(),
  })),
});
export type AiResponse = z.infer<typeof ai_response_schema>;

// ───── 검증 ─────
const markup = /[<>]|\*\*|__|`|\[\/?b\]/;
const num_re = /\d+(?:[.,]\d+)?/g;
const numbers = (s: string) => (s.match(num_re) ?? []).map(x => Number(x.replace(',', '.'))).sort((a, b) => a - b);
const unit_re = /(\d+(?:[.,]\d+)?)\s*(kg|mg|g|ml|l|w)\b/gi;
const units = (s: string) => [...s.matchAll(unit_re)].map(m => `${Number(m[1].replace(',', '.'))}${m[2].toLowerCase()}`).sort();
const neg_src = /금지|않|없|말\s*것|마십시오|불가|\bnot\b|\bno\b|\bnever\b|n't|\bavoid\b|\bwithout\b/i;
const neg_fr = /\bne\b|n'|\bpas\b|\bjamais\b|\bsans\b|interdit|\baucun|éviter/i;
const neg_en = /\bnot\b|\bno\b|\bnone\b|\bnothing\b|\bnil\b|\bn\/a\b|\bnever\b|n't|\bavoid\b|\bwithout\b|\bdo not\b/i; // none·nothing: "해당 없음"의 정상 번역
// 원문과 번역문의 숫자·단위·부정 의미 보존 검사. 문제 목록이 비면 통과(정상 현지화: 소수점 쉼표, 단위 대소문자·띄어쓰기는 허용).
export function meaning_problems(original: string, translated: string, lang: 'fr' | 'en', key = ''): string[] {
  const {source, target, problems:out} = review_directions(key,original,translated);
  if (!target.trim()) out.push('빈 번역');
  if (markup.test(target)) out.push('HTML·Markdown 기호 포함');
  if (JSON.stringify(numbers(source)) !== JSON.stringify(numbers(target))) out.push('숫자 변경');
  const su = units(source);
  if (su.length && JSON.stringify(su) !== JSON.stringify(units(target))) out.push('단위 변경');
  // 12/8(발견 사항 25): 원문 부정·금지 사전을 ai_checks와 하나로 통합(하지 마세요·금물·안 됩니다 등), 번역문 쪽도 같은 사전이 인정하는 표현을 함께 본다.
  if ((neg_src.test(source) || has_source_negation(source)) && !(lang === 'fr' ? neg_fr : neg_en).test(target) && !has_target_negation(target)) out.push('부정 의미 누락');
  // 12/7(R): 반대 방향 — 원문에 없는 부정 의미가 번역문에 생기면(사용하는 시설 → 사용하지 않는 시설) 의미가 뒤집힌다.
  if (negation_added(source, target)) out.push('원문에 없는 부정 의미 추가');
  out.push(...negation_clause_problems(source, target)); // 12/7: 여러 절의 부정이 절마다 대응하는지
  // 12/4(PR #26 추가 수정 L): 영하↔영상 부호·온도 단위·이상/이하 의미(ai_checks.ts). 숫자만 같은 번역을 통과시키지 않는다.
  out.push(...temperature_problems(source, target));
  out.push(...term_problems(source, target, lang)); // 2026-12-13: 또떡 = Totteok, 떡 = rice cake·gâteaux de riz coréens
  if (lang === 'fr') out.push(...fr_elision_problems(target)); // 2026-12-13: 모음 앞 축약 누락(le absorbeur)
  return out;
}
// conflict = 원문과 코드 대조에서 충돌이 확인된 항목(온도·숫자·부정·원산지·교차접촉 등). AI가 스스로 불확실하다고 한 것(uncertain)과 구분해, 충돌 항목은 번역문을 라벨에 적용하지 않고 원문을 보존한다.
export type AiTextResult = { id: AiText['id']; source: string; source_lang: 'ko' | 'en'; text: string; back_ko: string; uncertain: boolean; conflict: boolean; note: string };
export type AiIngredientResult = { path: string; source: string; name_text: string; origin_text: string | null; back_ko: string; groups: string[]; uncertain: boolean; conflict: boolean; note: string; correction?: { source:string; issue:string } };
// name_conflict(2026-12-12): 구성품 이름 번역이 원문 이름이 아니라 그 구성품의 원재료 이름으로 바뀐 경우의 사유(예: 또떡파우더B → Tomato Powder). 있으면 원재료 줄은 원문 보존·확인 필요.
export type AiComponentResult = { ref: string; source_name: string; name_text: string; name_back_ko: string; ingredients: AiIngredientResult[]; complete: boolean; name_conflict?: string;
  cross: { source: string; text: string; back_ko: string; kind: 'none' | 'facility' | 'may_contain' | 'unclear'; groups: string[]; uncertain: boolean; conflict: boolean; note: string } | null };
export type AiResult = { country: 'fr' | 'sg'; model: string; prompt_version: string; schema_version: string; texts: AiTextResult[]; components: AiComponentResult[]; problems: string[] };

// 요청에 없는 id·ref·경로, 중복, 누락, 형식 오류를 걸러 낸다. 통과하지 못한 항목은 결과에 넣지 않거나(누락) 불확실로 표시한다.
export function validate_ai_response(req: AiRequest, raw: unknown, model: string): AiResult {
  const parsed = ai_response_schema.safeParse(raw);
  if (!parsed.success) throw new Error('AI 응답 형식 오류');
  const res = parsed.data;
  const lang = req.target_lang;
  const problems: string[] = [];
  const texts: AiTextResult[] = [];
  for (const t of req.texts) {
    const hits = res.texts.filter(x => x.id === t.id);
    if (hits.length !== 1) { problems.push(`${t.id}: 응답 ${hits.length ? '중복' : '누락'}`); continue; }
    const h = hits[0];
    const p = meaning_problems(t.source, h.text, lang, t.id);
    // 12/7: 직접 입력한 주의 문구는 알레르기 누락·추가, 직접 함유↔교차접촉, 안전 표현 누락도 따로 본다(자동 검사는 안전성 보증이 아님).
    if (t.id === 'precaution') p.push(...precaution_problems(t.source, h.text, g => allergen_ko[g] ?? g, lang, h.back_ko));
    // 2026-12-13(실제 제품 FR 조리방법 확인): "Mettez le 떡 … poudre de 또떡"처럼 한글이 남은 번역이 uncertain=false로 통과했다. 주의 문구 말고 다른 문구(조리방법·보관 방법·제품명)도 한글이 남으면 확인 필요.
    else if (has_hangul(h.text)) p.push('번역문에 한글이 남아 있음');
    if (p.length) problems.push(`${t.id}: ${p.join(', ')}`);
    texts.push({ id: t.id, source: t.source, source_lang: t.source_lang, text: h.text.trim(), back_ko: h.back_ko.trim(), uncertain: h.uncertain || p.length > 0, conflict: p.length > 0, note: [h.note.trim(), ...p].filter(Boolean).join(' · ') });
  }
  const unknown_texts = res.texts.filter(x => !req.texts.some(t => t.id === x.id));
  if (unknown_texts.length) problems.push(`요청하지 않은 문구 ${unknown_texts.length}개 무시`);
  const components: AiComponentResult[] = [];
  for (const c of req.components) {
    const hits = res.components.filter(x => x.ref === c.ref);
    if (hits.length !== 1) { problems.push(`구성품 ${c.name}: 응답 ${hits.length ? '중복' : '누락'}`); continue; }
    const h = hits[0];
    const ingredients: AiIngredientResult[] = [];
    let complete = true;
    for (const i of c.ingredients) {
      const ih = h.ingredients.filter(x => x.path === i.path);
      if (ih.length !== 1) { complete = false; problems.push(`구성품 ${c.name} 원재료 ${i.path}: 응답 ${ih.length ? '중복' : '누락'}`); continue; }
      const r = ih[0];
      const src = i.origin ? `${i.name}(${i.origin})` : i.name;
      const tgt = r.origin_text ? `${r.name_text} (${r.origin_text})` : r.name_text;
      // 12/4(N): 원재료별 등록 원산지를 구성품 ref·경로 기준으로 대조(누락·임의 추가·다른 국가·원재료 간 교환).
      const op = origin_problems(i.name, i.origin, r);
      const p = [...meaning_problems(src, tgt, lang), ...op];
      const changed = ingredient_substitution(i.name, r.name_text, req.country, r.back_ko);
      if (changed) p.push(changed);
      // 12/9 규칙: 등록 원산지가 국산(한국산)이고 AI가 같은 나라로 썼으면 라벨에는 나라 이름(Korea/Corée)으로 통일한다.
      const fixed_origin = !op.length && r.origin_text ? canonical_origin(i.origin, req.country) : null;
      if (!r.name_text.trim()) complete = false;
      const issue = `구성품 ${c.name} (${components.length+1}) 원재료 ${i.path} ${i.name}: ${p.join(', ')}`;
      if (p.length) problems.push(issue);
      // 잘못 번역된 원료에서 AI가 추정한 분류를 알레르기 줄에 합치지 않는다. 제품 관리 등록값은 그대로 보존한다.
      ingredients.push({ path: i.path, source: src, name_text: r.name_text.trim(), origin_text: fixed_origin ?? (r.origin_text?.trim() || null), back_ko: r.back_ko.trim(), groups: changed ? [] : [...new Set(r.allergens.map(a => a.group))], uncertain: r.uncertain || p.length > 0, conflict: p.length > 0, note: p.join(', '),
        ...(changed && p.length===1 && !r.uncertain ? {correction:{source:i.name,issue}} : {}) });
    }
    if (h.ingredients.some(x => !c.ingredients.some(i => i.path === x.path))) { complete = false; problems.push(`구성품 ${c.name}: 요청하지 않은 원재료 경로 포함(추가 의심)`); }
    let cross: AiComponentResult['cross'] = null;
    if (c.cross_contact) {
      if (!h.cross_contact) problems.push(`구성품 ${c.name}: 교차접촉 응답 누락`);
      else {
        // 12/4(M): 직접 함유와 교차접촉을 따로 검사(시설 사용 문구 누락·해당 없음으로 변경·알레르기 임의 추가).
        const cp = cross_problems(c.cross_contact, h.cross_contact, g => allergen_ko[g] ?? g);
        const p = [...meaning_problems(c.cross_contact, h.cross_contact.text, lang), ...cp];
        cross = { source: c.cross_contact, text: h.cross_contact.text.trim(), back_ko: h.cross_contact.back_ko.trim(), kind: h.cross_contact.kind, groups: [...new Set(h.cross_contact.groups)], uncertain: p.length > 0 || h.cross_contact.kind === 'unclear', conflict: cp.length > 0, note: cp.join(', ') };
        if (p.length) problems.push(`구성품 ${c.name} 교차접촉: ${p.join(', ')}`);
      }
    }
    if (!h.name_text.trim() || markup.test(h.name_text)) { complete = false; problems.push(`구성품 ${c.name}: 이름 번역 문제`); }
    const name_conflict = component_name_problem(c.name, h.name_text, c.ingredients.map(i => ({ source: i.name, text: ingredients.find(x => x.path === i.path)?.name_text ?? '' }))) ?? (term_problems(c.name, h.name_text, lang)[0] || undefined);
    if (name_conflict) problems.push(`구성품 ${c.name}: ${name_conflict}`);
    components.push({ ref: c.ref, source_name: c.name, name_text: h.name_text.trim(), name_back_ko: h.name_back_ko.trim(), ingredients, complete, cross, ...(name_conflict ? { name_conflict } : {}) });
  }
  const unknown_refs = res.components.filter(x => !req.components.some(c => c.ref === x.ref));
  if (unknown_refs.length) problems.push(`요청하지 않은 구성품 ${unknown_refs.length}개 무시`);
  return { country: req.country, model, prompt_version: ai_prompt_version, schema_version: ai_schema_version, texts, components, problems };
}

// ───── 알레르기 종합(등록값 + AI 후보 + 교차접촉) ─────
// 2026-12-10(최유진): 분류 이름은 allergen_terms.ts의 group_name(부속서 II 이름)을 쓴다. 라벨에는 등록값의 구체 이름(blé·noix 등)을 우선한다.
const allergen_names: Record<'fr' | 'sg', Record<string, string>> = group_name;
export const allergen_ko: Record<string, string> = { gluten: '글루텐 함유 곡류(밀 등)', crustacean: '갑각류', egg: '알류', fish: '어류', peanut: '땅콩', soy: '대두', milk: '우유', tree_nut: '견과류', celery: '셀러리', mustard: '겨자', sesame: '참깨', sulphite: '아황산류', lupin: '루핀', mollusc: '연체동물' };
// 12/10(실제 팀 제품 검증): 직접 함유(Contains/Contient)와 교차접촉(May contain/Peut contenir)에 같은 알레르기가 함께 있는 경우의 그룹 목록(참고용).
// SFA 가이드: "Contains"는 의도적으로 들어간 알레르기, PAL("May contain")은 의도치 않은 혼입에 "필요한 경우에만" 사용하고 원재료 선언과 모순되면 안 된다. 중복이 법 위반이라는 근거는 확인되지 않았으므로
// 같은 분류라는 사실만 알려 주는 함수다. 실제 중복 제거는 아래에서 등록한 물질별로 처리한다.
export function duplicate_cross_groups(summary: Pick<AllergenSummary, 'direct' | 'cross'>): string[] {
  const direct = new Set(summary.direct.map(d => d.group));
  return [...new Set(summary.cross.flatMap(c => c.groups))].filter(g => direct.has(g));
}
export type AllergenSource = { ref: string; component: string; path: string; ingredient: string; via: 'registered' | 'ai'; confirmed: boolean; uncertain: boolean; raw?: string };
export type AllergenSummary = {
  direct: { group: string; listed: boolean; sources: AllergenSource[] }[];
  // items = 확인된 목록에서 라벨에 남긴 항목. source와 groups는 중복을 빼기 전 원문·분류다.
  cross: { ref: string; component: string; kind: 'none' | 'facility' | 'may_contain' | 'unclear' | 'registered'; groups: string[]; text: string | null; source: string; conflict?: boolean; items?: { group: string; name: string; ko: string }[] }[];
  issues: string[];
  // 12/8(36): 원재료명 기반 누락 의심 후보 문구. 확정 정보가 아니라 issues(알레르기 줄 보류 판단)와 따로 둔다 — 의심만으로 알레르기 줄을 "보류"로 바꾸지 않고, 화면에서는 알레르기 확인 필요로만 보인다.
  suspicions: string[];
  // 12/9(49): 등록 알레르기로 해결되지 않은 원재료명 기반 의심(최종 저장 차단 대상).
  unresolved: string[];
  // 12/10: 한국 표시 대상이지만 이 나라(FR·SG) 의무 표시 대상이 아닌 등록 알레르기(예: 토마토). 경고가 아니라 참고 — 라벨 알레르기 줄에 넣지 않는다.
  non_mandatory: string[];
  // 12/10: 확인된 자유 문장 교차접촉이 있어 AI 번역 없이는 알레르기 줄을 만들 수 없다. 모든 원재료의 알레르기 상태가 확인 완료(confirmed·not_applicable)인지도 함께 돌려준다.
  needs_ai: boolean;
  status_cleared: boolean;
};
// 12/10: 곡류는 이름이 구체적으로 적힌 경우(밀·호밀·보리·귀리) 그 이름을 쓴다(그룹 이름 "글루텐 함유 곡류"만 쓰면 어떤 곡류인지 사라짐).
const specific_cereal: Record<string, { fr: string; sg: string }> = { '밀': { fr: 'blé', sg: 'wheat' }, '호밀': { fr: 'seigle', sg: 'rye' }, '보리': { fr: 'orge', sg: 'barley' }, '귀리': { fr: 'avoine', sg: 'oats' }, '스펠트밀': { fr: 'blé (épeautre)', sg: 'wheat (spelt)' } };
function all_ingredients(items: Ingredient[]): Ingredient[] { return items.flatMap(i => [i, ...all_ingredients(i.children)]); }
// 12/10(8): 모든 구성품의 모든 원재료(하위 포함)가 알레르기 상태 확인 완료(confirmed·not_applicable)인지.
export function ingredient_status_cleared(product: MappedProduct): boolean { return product.components.length > 0 && product.components.every(c => c.ingredients.length > 0 && all_ingredients(c.ingredients).every(allergen_status_clears)); }
// 직접 함유: 제품 관리 등록값(item.allergens) + AI 후보를 원재료 경로로 모은다. 국가 목록으로 다시 분류하고, AI 미발견은 "없음"이 아니다.
export function allergen_summary(product: MappedProduct, country: 'fr' | 'sg', ai: AiResult | null): AllergenSummary {
  const refs = component_refs(product.components);
  const map = new Map<string, AllergenSummary['direct'][number]>();
  // 2026-12-13: SG는 연체동물을 원문 (iv)처럼 어류로 묶는다(country_group).
  const add = (found: string, src: AllergenSource) => { const group = country_group(found, country); const g = map.get(group) ?? { group, listed: allergen_listed(group, country), sources: [] }; g.sources.push(src); map.set(group, g); };
  const issues: string[] = [];
  const cross: AllergenSummary['cross'] = [];
  let registered_any = false;
  const non_mandatory: string[] = [];
  let needs_ai = false;
  product.components.forEach((c, i) => {
    const ref = refs[i];
    const confirmed = c.ingredients_confirmed && c.ingredients.length > 0;
    const walk = (items: Ingredient[], parent: string) => items.forEach((item, k) => {
      const path = parent ? `${parent}.${k + 1}` : String(k + 1);
      for (const raw of item.allergens) { registered_any = true; const g = allergen_group_of(raw); if (g) { add(g, { ref: ref.ref, component: ref.label, path, ingredient: item.name, via: 'registered', confirmed, uncertain: false, raw });
        // 2026-12-10: 글루텐 곡류·견과류를 분류 이름("글루텐"·"견과류")으로만 등록하면 어떤 곡류·견과인지 라벨에 쓸 수 없다(부속서 II).
        if (allergen_listed(g, country) && needs_specific_name(g) && !local_name(raw, country)) issues.push(`${ref.label} · ${item.name}: 등록 알레르기 "${raw}"는 분류 이름 · 구체 이름(밀·보리·호두·아몬드 등)으로 제품 관리에 등록 필요`); } else if (non_mandatory_allergen(raw)) non_mandatory.push(`${ref.label} · ${item.name}: "${raw}" — 한국 표시 대상이나 ${country === 'fr' ? '프랑스' : '싱가포르'} 의무 표시 대상 아님 · 라벨 알레르기 줄 제외(참고)`); else issues.push(`${ref.label} · ${item.name}: 등록 알레르기 "${raw}" 분류 미확인`); }
      { const st = allergen_status_of(item); if (item.allergens.length > 0 && st === 'not_applicable') issues.push(`${ref.label} · ${item.name}: 등록 알레르기 있음 · 원재료 알레르기 상태 '해당 없음'으로 불일치 · 제품 관리 확인 필요`); else if (item.allergens.length > 0 && allergen_status_unconfirmed(item)) issues.push(`${ref.label} · ${item.name}: 원재료 알레르기 상태 확인 필요(${st === 'unsupported' ? '알 수 없는 값' : st}) · 등록 알레르기 확정 불가`); }
      walk(item.children, path);
    });
    walk(c.ingredients, '');
    const ac = ai?.components.find(x => x.ref === ref.ref);
    if (ac) for (const ing of ac.ingredients) for (const g of ing.groups) add(g, { ref: ref.ref, component: ref.label, path: ing.path, ingredient: ing.source, via: 'ai', confirmed, uncertain: ing.uncertain });
    if (!confirmed && (ac?.ingredients.some(x => x.groups.length) || c.ingredients.some(x => x.allergens.length))) issues.push(`원재료 미확인: ${ref.label} · 알레르기 후보 확인 필요`);
    const field = c.cross_contact;
    const text = typeof field?.raw === 'string' ? field.raw.trim() : null;
    // 12/10(최종 개발 마무리 3·4): 교차접촉 칸 값 처리 순서 — ① '모름'·'미확인'은 번역·표시 대상이 아닌 미확인 상태(확인 경고 유지) ② 확인된 알레르기 이름 목록(대두·밀 등)은 AI 없이 현지어 문구로 변환 ③ 그 밖의 자유 문장은 AI 번역.
    const field_ok = (field?.status === 'confirmed' || field?.status === 'not_applicable') && field.usable === true;
    const unknown = Boolean(text) && is_unknown_value(text);
    const listed = text && field_ok && !unknown ? parse_cross_list(text) : null;
    if (text && field_ok && !unknown && !listed) needs_ai = true;
    if (unknown) { issues.push(`교차접촉 미확인: ${ref.label} · 원문 "${text}"`); }
    else if (listed) {
      const names = allergen_names[country];
      const label_of = (t: { raw: string; group: string }) => local_name(t.raw, country) ?? specific_cereal[t.raw]?.[country] ?? names[t.group] ?? t.group;
      const items = listed.tokens.filter(t => allergen_listed(t.group, country)).map(t => ({ group: country_group(t.group, country), name: label_of(t), ko: korean_name(t.raw) }));
      const hidden = listed.tokens.filter(t => !allergen_listed(t.group, country)).map(t => allergen_ko[t.group] ?? t.group);
      for (const o of listed.other) non_mandatory.push(`${ref.label} · 교차접촉 "${o}": 한국 표시 대상이나 ${country === 'fr' ? '프랑스' : '싱가포르'} 의무 표시 대상 아님 · 라벨 알레르기 줄 제외(참고)`);
      for (const h of [...new Set(hidden)]) non_mandatory.push(`${ref.label} · 교차접촉 "${h}": ${country === 'fr' ? '프랑스' : '싱가포르'} 표시 목록 밖 분류 · 라벨 알레르기 줄 제외(참고)`);
      cross.push({ ref: ref.ref, component: ref.label, kind: 'may_contain', groups: [...new Set(listed.groups.map(g => country_group(g, country)))], text: null, source: text as string, items });
    }
    else if (ac?.cross) {
      // 12/4(M): 원문과 충돌한 교차접촉은 AI 문구·분류를 쓰지 않고 원문을 보존(등록 원문 그대로)하며 확인 필요로 남긴다.
      if (ac.cross.conflict) { cross.push({ ref: ref.ref, component: ref.label, kind: 'registered', groups: [], text: null, source: ac.cross.source, conflict: true }); issues.push(`${ref.label}: 교차접촉 번역 불일치 · 원문 유지 · ${ac.cross.note} · 원문 "${ac.cross.source}"`); }
      else {
        cross.push({ ref: ref.ref, component: ref.label, kind: ac.cross.kind, groups: [...new Set(ac.cross.groups.map(g => country_group(g, country)))], text: ac.cross.text, source: ac.cross.source });
        if (ac.cross.uncertain) issues.push(`교차접촉 판정 불확실: ${ref.label} · 원문 "${ac.cross.source}"`);
      }
    } else if (text && !field_ok) {
      issues.push(`교차접촉 미확인: ${ref.label} · 원문 "${text}"`);
    } else if (text) {
      // 12/4(M): AI 결과가 있는데 이 구성품의 교차접촉 응답이 없으면(구성품 누락·null 포함) 직접 함유만 남겨 정상 처리하지 않고 원문을 보존해 확인 필요로 둔다.
      const asked = Boolean(ai) && (field?.status === 'confirmed' || field?.status === 'not_applicable');
      cross.push({ ref: ref.ref, component: ref.label, kind: 'registered', groups: [], text: null, source: text, ...(asked ? { conflict: true } : {}) });
      if (asked) issues.push(`교차접촉 번역 누락: ${ref.label} · 원문 "${text}"`);
    }
    else if (!(field?.status === 'not_applicable' && field.usable)) issues.push(`교차접촉 미확인: ${ref.label}`);
  });
  // 같은 분류 안에도 서로 다른 위험이 있다(새우/게, SG의 고등어/오징어).
  // 확인된 등록값과 같은 표시 이름만 뺀다. AI 분류 후보와 자유 문장으로는 목록을 지우지 않는다.
  const declared = new Set([...map.values()].filter(g => g.listed).flatMap(g =>
    g.sources.flatMap(s => s.via === 'registered' && s.confirmed && s.raw ? [local_name(s.raw, country)] : [])));
  for (const c of cross) if (c.items) {
    const unique = new Set<string>();
    c.items = c.items.filter(i => {
      if (declared.has(i.name) || unique.has(i.name)) return false;
      unique.add(i.name);
      return true;
    });
    c.text = may_contain_text(country, [...unique]);
  }
  for (const g of map.values()) if (g.sources.some(s => s.via === 'ai' && s.uncertain)) issues.push(`${allergen_ko[g.group] ?? g.group}: AI 알레르기 판단 불확실`);
  // 2026-12-10(최유진): AI만 찾고 제품 관리에 등록되지 않은 알레르기는 라벨 근거가 될 수 없다. 같은 원재료(경로)에 같은 분류가 등록돼야 풀린다.
  for (const g of map.values()) {
    if (!g.listed) continue;
    for (const s of g.sources.filter(x => x.via === 'ai')) {
      if (g.sources.some(r => r.via === 'registered' && r.ref === s.ref && r.path === s.path)) continue;
      issues.push(`${s.component} · ${s.ingredient}: AI가 찾은 ${allergen_ko[g.group] ?? g.group} 알레르기가 제품 관리에 미등록 · 제품 관리에서 등록 또는 해당 없음 확인 필요`);
    }
  }
  // 12/8(36): 원재료명(한글·영문, 하위 원재료 포함)에 알레르기 분류 단서가 있는데 등록·AI 후보에 그 분류가 없으면 "누락 의심"으로만 알린다. 확정이 아니며 라벨 알레르기 문구는 바꾸지 않는다. 이미 후보에 오른 분류는 중복 경고하지 않는다.
  // 12/9 변경: 예전에는 이미 라벨에 오르는 분류(확인된 등록·AI 후보)를 덮었지만, 채주현 합의로 원재료별 allergen_status(confirmed·not_applicable)만 의심을 푼다.
  const suspicions: string[] = [];
  // 12/9 합의(채주현): 원재료명 의심은 그 원재료의 allergen_status가 confirmed·not_applicable일 때만 풀린다(suspect_allergens가 제외). 등록 allergens·AI 후보·교차접촉·라벨 문구는 의심을 풀지 않는다.
  const lines_of = (suspects: ReturnType<typeof suspect_allergens>): string[] => {
    const by_ingredient = new Map<string, typeof suspects>();
    for (const s of suspects) by_ingredient.set(`${s.ref}|${s.path}`, [...(by_ingredient.get(`${s.ref}|${s.path}`) ?? []), s]);
    return [...by_ingredient.values()].map(list => `${list[0].component} · ${list[0].ingredient}: 원재료명에 "${list.map(s => s.term).join('", "')}" 포함 · ${list.map(s => allergen_ko[s.group] ?? s.group).join('·')} 알레르기 표시 필요 여부 확인(원자료·공급자 정보 대조) · 함유 단정 불가 · 등록 알레르기 없음`);
  };
  // 화면 의심(suspicions)과 최종 저장 차단(unresolved)은 같은 원재료·분류 목록에서 만든다(항상 일치).
  const blocking = suspect_allergens(product, country, () => false);
  const unresolved = lines_of(blocking);
  suspicions.push(...unresolved);
  // 12/10(8): 모든 원재료의 알레르기 상태가 확인 완료(confirmed·not_applicable)이면 "등록 없음·후보 미검출"은 확인된 사실이라 불필요한 의심 경고를 내지 않는다.
  const status_cleared = ingredient_status_cleared(product);
  if (!registered_any && !ai && !status_cleared) issues.push('원재료별 알레르기 정보 없음(제품 관리 미등록) · 원재료명 기준 확인 필요');
  if (ai && map.size === 0 && !registered_any && !status_cleared) issues.push('AI 직접 함유 알레르기 후보 미검출 · 없음 확정 불가');
  return { direct: [...map.values()], cross, issues: [...new Set(issues)], suspicions: [...new Set(suspicions)], unresolved: [...new Set(unresolved)], non_mandatory: [...new Set(non_mandatory)], needs_ai, status_cleared };
}

// ───── 초안에 적용 ─────
export type Emphasis = { start: number; end: number };
// 편집하면 예전 글자 위치를 쓸 수 없다. 문구는 그대로 두고 현재 제품에 확인 등록된 직접 함유 이름만 다시 찾는다.
// 미등록 AI 후보와 교차접촉은 제외한다. 이름 자체가 빠졌다면 최종 저장 검사에서 계속 차단한다.
export function with_edited_emphasis(product: MappedProduct, draft: LabelDraft): LabelDraft {
  if (draft.country !== 'fr') return draft;
  const row = draft.rows.find(r=>r.key==='ingredients' && r.status==='edited');
  if (!row) return draft;
  const names = new Set<string>();
  for (const component of product.components) {
    if (!component.ingredients_confirmed) continue;
    for (const item of all_ingredients(component.ingredients)) {
      if (allergen_status_unconfirmed(item) || allergen_status_of(item)==='not_applicable') continue;
      for (const raw of item.allergens) {
        const name = local_name(raw,'fr');
        if (name) names.add(name);
      }
    }
  }
  const emphasis: Emphasis[] = [...names].flatMap(name=>direct_ingredient_spans(row.text,name));
  emphasis.sort((a,b)=>a.start-b.start || b.end-a.end);
  if (JSON.stringify(row.emphasis??[])===JSON.stringify(emphasis)) return draft;
  return {...draft, rows:draft.rows.map(r=>r===row?{...r,emphasis}:r)};
}
type Built = { text: string; emphasis: Emphasis[] };
// 원재료 문구: "구성품: 원재료 (원산지), 원재료 [하위, 하위] / 구성품: …". 프랑스는 목록 안 알레르기 원재료 이름을 굵게(위치만 계산).
// 12/8(발견 사항 37): 제품 관리에 등록된 영문 원재료명(ingredients[].name_en)을 SG 라벨의 원재료 이름으로 쓴다(원재료가 확인된 구성품에서만).
// 영어로 쓰인 짧은 이름만 인정한다: 한글·영어 이외 문자·프랑스어로 보이면 쓰지 않고 AI 번역 결과를 그대로 쓴다. 영문명이 있다고 법정 표시명이 검증된 것은 아니다(라벨 검토 사유에 남김).
// 구성품명·원산지·영문명이 없는 원재료는 계속 AI 번역이 필요하므로 목록 전체가 영어로 완성됐다고 보지 않는다. FR은 바꾸지 않는다.
export function registered_english_name(item: Ingredient, country: 'fr' | 'sg'): string | null {
  const en = typeof item.name_en === 'string' ? item.name_en.normalize('NFC').trim() : '';
  if (country !== 'sg' || !en || /[가-힣ㄱ-ㆎ]/.test(en) || /[^A-Za-z0-9 ,.'&%/()+\-]/.test(en) || (en.match(/[A-Za-z]/g) ?? []).length < 2 || language_guess(en) === 'fr') return null;
  return en;
}
// 등록 영문명과 한글 원재료명이 서로 다른 알레르기 단서를 가리키면(예: 한글 "쌀가루"인데 영문 "Wheat flour") 영문명을 쓰지 않고 확인 필요로 남긴다.
function english_name_conflict(item: Ingredient, country: 'fr' | 'sg'): string | null {
  const changed = ingredient_substitution(item.name, item.name_en ?? '', country);
  if (changed) return changed;
  const ko = suspect_groups_in(item.name, null, country).map(s => s.group).sort().join(','), en = suspect_groups_in('', item.name_en, country).map(s => s.group).sort().join(',');
  return ko === en ? null : `${item.name}: 등록 영문명 "${item.name_en}"과 한글명이 서로 다른 알레르기 단서를 가리켜요`;
}
// 12/8(번역 2차): parts = 구성품명·원재료명·원산지 조각별 한국어 뜻(줄 문구의 글자 위치 기준). 한국어 뜻은 원문(등록 한국어)과 AI 역번역을 구분해 적고, 등록 영문명을 쓴 원재료는 한국어 등록명과의 일치가 확인되지 않았다고 밝힌다.
function build_ingredients(product: MappedProduct, ai: AiResult, summary: AllergenSummary): (Built & { registered_en: number; substitutions: string[]; parts: { start: number; end: number; ko: string }[] }) | null {
  const refs = component_refs(product.components);
  // 2026-12-10(최유진): FR은 원재료 이름 전체가 아니라 알레르기 물질 이름(blé·soja 등)을 굵게 한다. 원재료 이름에 그 낱말이 없으면 "(blé, soja)"를 덧붙여 굵게 한다
  // (EU 1169/2011 제21조 제1항: 원재료 목록에 부속서 II 물질 이름을 밝히고 강조). 같은 경로의 등록값 이름 우선, AI 후보는 분류 이름(어차피 미등록으로 최종 저장 차단).
  const terms_by_path = new Map<string, string[]>();
  for (const g of summary.direct.filter(x => x.listed)) for (const s of g.sources) {
    // 같은 원재료에 구체 이름이 있으면 AI가 제시한 상위 분류를 중복해서 붙이지 않는다.
    if (s.via === 'ai' && g.sources.some(r => r.via === 'registered' && r.confirmed && r.ref === s.ref && r.path === s.path && r.raw && local_name(r.raw, ai.country))) continue;
    const name = (s.raw ? local_name(s.raw, ai.country) : null) ?? allergen_names[ai.country][g.group as AllergenGroup] ?? g.group;
    const key = `${s.ref}|${s.path}`, list = terms_by_path.get(key) ?? [];
    if (!list.includes(name)) terms_by_path.set(key, [...list, name]);
  }
  let text = '';
  let registered_en = 0;
  const substitutions: string[] = [];
  const parts: { start: number; end: number; ko: string }[] = [];
  const emphasis: Emphasis[] = [];
  // 2026-12-13: 구성품은 무게 많은 순서(component_order, 부속서 VII Part E·SG 5(4)(b)). AI 결과는 ref로 찾으므로 순서와 무관.
  for (const [n, i] of component_order(product.components).entries()) {
    const c = product.components[i];
    const ac = ai.components.find(x => x.ref === refs[i].ref);
    if (!ac || !ac.complete) return null;
    if (n) text += ' / ';
    { const s0 = text.length; text += ac.name_text; parts.push({ start: s0, end: text.length, ko: ac.name_back_ko?.trim() || c.name }); text += ': '; }
    const render = (items: Ingredient[], parent: string) => items.forEach((item, k) => {
      const path = parent ? `${parent}.${k + 1}` : String(k + 1);
      const r = ac.ingredients.find(x => x.path === path);
      if (!r) throw new Error('누락');
      if (k) text += ', ';
      const start = text.length;
      const registered = registered_english_name(item, ai.country);
      if (registered) registered_en++;
      // 기존 번역 결과는 새 응답 검사를 거치지 않았을 수 있으므로 적용 시에도 대조한다.
      if (!registered && !r.conflict) {
        const changed = ingredient_substitution(item.name, r.name_text, ai.country, r.back_ko);
        if (changed) substitutions.push(changed);
      }
      text += registered ?? r.name_text;   // 등록 영문명이 있으면 AI가 다른 성분명으로 바꾸지 못한다(AI 응답 검증·불확실 판정은 그대로 유지)
      parts.push({ start, end: text.length, ko: registered ? `${item.name}
(제품 관리 등록 한국어명)` : (r.back_ko?.trim() || item.name) });
      // 2026-12-10(최유진, 2단계): SG도 원재료 이름에 등록 알레르기 이름이 없으면 "(wheat, soybean)"을 덧붙인다 — 싱가포르 식품규정 5(4)(b)(vii)(2026-01-30부터):
      // 원재료에서 넘어온 과민반응 성분은 원재료 목록에 구체 이름으로 적어야 한다.
      // 강조(굵게·밑줄)는 FR만 만든다 — EU 1169/2011 제21조. SG는 별도 "Contains:" 줄로 밝힌다(2026-12-13 담당자 결정: SG는 예전처럼 따로).
      const fr = ai.country === 'fr', terms = terms_by_path.get(`${refs[i].ref}|${path}`) ?? [];
      const missing: string[] = [];
      for (const name of terms) { const hit = (fr ? [name] : name_variants(name)).map(n => find_term(text.slice(start), n)).find(Boolean) ?? null; if (hit) { if (fr) emphasis.push({ start: start + hit[0], end: start + hit[1] }); } else missing.push(name); }
      if (missing.length) { text += ' ('; missing.forEach((name, n) => { if (n) text += ', '; const a = text.length; text += name; if (fr) emphasis.push({ start: a, end: text.length }); }); text += ')'; }
      if (r.origin_text) { text += ' ('; const o0 = text.length; text += r.origin_text; parts.push({ start: o0, end: text.length, ko: item.origin ?? '원산지' }); text += ')'; }
      if (item.children.length) { text += ' ['; render(item.children, path); text += ']'; }
    });
    try { render(c.ingredients, ''); } catch { return null; }
  }
  return { text, emphasis, registered_en, parts, substitutions };
}
// 알레르기 줄: 직접 함유 요약(SG "Contains:" 시연용 형식, FR "Contient :") + 교차접촉 문장(직접 함유와 분리).
// 2026-12-10(최유진): FR은 "Contient :" 줄을 쓰지 않는다 — 원재료 목록이 있으면 알레르기는 목록 안 강조로만 밝히고 "contains" 문구는 목록이 없을 때만 쓴다(EU 1169/2011 제21조, 집행위 알레르기 고시).
// 알레르기 줄에는 자발적 혼입 가능 문구(Peut contenir, 제36조)만 남는다. SG는 SFA가 "Contains" 문구를 허용하므로 구체 이름으로 유지한다.
export function direct_allergen_names(country: 'fr' | 'sg', summary: AllergenSummary): string[] {
  const names = allergen_names[country];
  return [...new Set(summary.direct.filter(g => g.listed && g.sources.some(s => s.confirmed)).flatMap(g => {
    const specific = [...new Set(g.sources.filter(s => s.confirmed && s.raw).map(s => local_name(s.raw as string, country)).filter((x): x is string => Boolean(x)))];
    return specific.length ? specific : [names[g.group] ?? g.group];
  }))];
}
const may_contain_text = (country: 'fr' | 'sg', names: string[]): string | null => names.length ? (country === 'fr' ? `Peut contenir : ${names.join(', ')}.` : `May contain: ${names.join(', ')}.`) : null;

// 완제품에는 정형 목록만 첫 등장 순으로 합친다. 분류가 같아도 표시 이름이 다른 성분은 각각 남긴다.
// 구성품별 원문·누락 검사 근거는 summary.cross에 유지하고, 시설·자유 문장과 번역 충돌은 원래대로 둔다.
function cross_for_display(country: 'fr' | 'sg', summary: AllergenSummary) {
  const names = new Map<string, string>();
  const lines: { text: string; ko: string }[] = [];
  let list_at = -1;
  for (const c of summary.cross) {
    if (c.kind === 'none' || (!c.text && !c.conflict)) continue;
    if (!c.items) {
      lines.push({ text: c.text ?? c.source, ko: c.source });
      continue;
    }
    if (list_at < 0) list_at = lines.length;
    for (const item of c.items) if (!names.has(item.name)) names.set(item.name, item.ko);
  }
  const text = may_contain_text(country, [...names.keys()]);
  if (text) lines.splice(list_at, 0, { text, ko: `혼입 가능: ${[...names.values()].join(', ')}` });
  return lines;
}

// 2026-12-12: 알레르기 줄의 한국어 뜻은 라벨에 실제로 나오는 내용만 적는다(표시 목록 밖 토마토 등·직접 함유와 겹친 혼입 가능은 뺌 — 검토 결과 참고에 남음).
// 2026-12-12: 편집 창 "한국어 원문 (제품 관리)"에 이미 번역된 라벨 문구("Contains: soybean.")가 나오던 문제 — 제품 관리 등록값(직접 함유 등록 알레르기·교차접촉 원문)으로 만든다.
export function allergen_source_ko(summary: AllergenSummary): string {
  const direct = [...new Set(summary.direct.flatMap(g => g.sources.filter(s => s.via === 'registered' && s.raw).map(s => s.raw as string)))];
  const cross = [...new Set(summary.cross.map(c => c.source).filter(Boolean))];
  return [direct.length ? `함유: ${direct.join(', ')}` : '', cross.length ? `교차접촉: ${cross.join(' / ')}` : ''].filter(Boolean).join(' / ');
}
export function allergen_meaning_ko(country: 'fr' | 'sg', summary: AllergenSummary): string {
  const direct = country === 'fr' ? [] : [...new Set(summary.direct.filter(g => g.listed && g.sources.some(s => s.confirmed)).flatMap(g => {
    const names = g.sources.flatMap(s => s.confirmed && s.raw ? [korean_name(s.raw)] : []);
    return names.length ? names : [allergen_ko[g.group] ?? g.group];
  }))];
  const cross = cross_for_display(country, summary).map(c => c.ko);
  return [direct.length ? `함유: ${direct.join(', ')}` : '', ...new Set(cross)].filter(Boolean).join(' / ');
}
// 2026-12-12(담당자 지적): AI가 구성품 이름(또떡파우더B 같은 고유·내부 이름)을 그 구성품의 원재료 이름(Tomato Powder)으로 바꾸면 잡는다.
// 원문 구성품 이름과 원재료 원문 이름이 같은 경우(구성품이 곧 그 원재료)는 정상으로 본다. 대소문자·공백만 다른 경우도 같은 이름으로 본다.
export function component_name_problem(source: string, name_text: string, ingredients: { source: string; text: string }[]): string | null {
  const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
  const hit = ingredients.find(i => i.text.trim() && norm(i.text) === norm(name_text) && norm(i.source) !== norm(source));
  return hit ? `구성품 이름이 원재료 이름(${hit.text})으로 바뀜 · 원문 구성품 이름(${source})을 번역·로마자 표기해야 함` : null;
}
// 2026-12-13(담당자 결정): FR은 직접 함유를 원재료 줄 안 굵게·밑줄로만 밝히고(EU 1169/2011 제21조 제1항), 알레르기 줄에는 혼입 가능 문구만 남는다
//  (미리보기에서는 원재료 문단 끝에 이어 붙음, label_sheet). SG는 예전처럼 별도 "Contains:" 줄 + 혼입 가능 문구.
export function build_allergen_line(country: 'fr' | 'sg', summary: AllergenSummary): string {
  const direct = country === 'fr' ? [] : direct_allergen_names(country, summary);
  const cross_texts = [...new Set(cross_for_display(country, summary).map(c => c.text))];
  const lines: string[] = [];
  if (direct.length) lines.push(`Contains: ${direct.join(', ')}.`);
  lines.push(...cross_texts);
  return lines.join('\n');
}
// 2026-12-10(최유진): FR에서 직접 함유 알레르기만 있고 혼입 가능 문구가 없으면 알레르기 줄은 비운다(원재료 목록 강조로 표시). 확인 문제가 있으면 보류.
export const fr_direct_in_ingredients = (country: 'fr' | 'sg', summary: AllergenSummary): boolean => country === 'fr' && summary.direct.some(g => g.listed);
function fr_direct_row(row: DraftRow, summary: AllergenSummary, blocked: boolean): DraftRow {
  return { ...row, text: '', emphasis: undefined, meaning: null, status: blocked ? 'pending' : 'candidate', source_fill: undefined, ai: undefined,
    reason: blocked ? `알레르기 확인 필요 · ${summary.issues[0] ?? '원재료 미확인'}` : '직접 함유 알레르기는 원재료 목록 안에 굵게·밑줄로 표시(EU 1169/2011 제21조) · 별도 "Contient" 줄 없음' };
}
// 12/10(최종 개발 마무리 3·8): AI 없이도 만들 수 있는 알레르기 줄 — 직접 함유 등록값 + 알레르기 이름 목록 교차접촉(예: "대두, 밀")을 현지어 문구로 바꾼다.
// 확인된 자유 문장 교차접촉이 있으면(AI 번역 필요) null을 돌려 기존 흐름(원문 + 번역 필요)을 따른다. 모든 원재료의 알레르기 상태가 확인 완료이고 알레르기 문구가 필요 없으면(함유·교차접촉 없음) 줄을 비운 채 확인된 줄로 둔다.
export function deterministic_allergen_row(product: MappedProduct, country: 'fr' | 'sg', row: DraftRow): DraftRow | null {
  const summary = allergen_summary(product, country, null);
  if (summary.needs_ai) return null;
  const all_confirmed = product.components.length > 0 && product.components.every(c => c.ingredients_confirmed && c.ingredients.length > 0);
  const text = build_allergen_line(country, summary);
  const blocked = summary.issues.length > 0 || !all_confirmed;
  if (!text && fr_direct_in_ingredients(country, summary)) return fr_direct_row(row, summary, blocked);
  if (!text) return summary.status_cleared && !blocked
    ? { ...row, text: '', emphasis: undefined, meaning: null, status: 'candidate', reason: '원재료별 알레르기 상태 확인 완료(알레르기 해당 없음) · 라벨 알레르기 줄 생략', source_fill: undefined, ai: undefined }
    : null;
  return { ...row, text, emphasis: undefined, meaning: null, status: blocked ? 'pending' : 'candidate',
    reason: blocked ? `알레르기 확인 필요 · ${summary.issues[0] ?? '원재료 미확인'}` : '제품 관리 등록값 · 알레르기는 국가 목록 잠정 분류(AI 번역 없음) · 법령 적합성 미확인',
    source_fill: { field: 'components.allergens·cross_contact', language: 'ko', translate: false }, ai: undefined };
}
// AI 결과를 초안의 "직접 수정하지 않은" 줄에만 적용한다. 수치·생산분·제조원·원산지 줄은 건드리지 않는다.
export function apply_ai_result(product: MappedProduct, draft: LabelDraft, ai: AiResult | null): LabelDraft {
  if (!ai || ai.country !== draft.country) return draft;
  const summary = allergen_summary(product, draft.country, ai);
  const unit = draft.pack === 'unit';
  const all_confirmed = product.components.length > 0 && product.components.every(c => c.ingredients_confirmed && c.ingredients.length > 0);
  const base_reason = `AI 번역(${ai.model}) · 한국어 역번역 확인 · 법령 적합성 미확인`;
  const rows = draft.rows.map((row): DraftRow => {
    if (row.status === 'edited') return row;
    const from_text = (id: AiText['id']): DraftRow => {
      const t = ai.texts.find(x => x.id === id);
      if (!t) return row;
      // 12/4(L·M·N): 원문과 충돌한 번역은 라벨 문구로 쓰지 않는다. 원문(또는 빈칸)을 그대로 두고 확인 필요로 남기며, AI 후보는 사유에만 적는다.
      // AI가 uncertain으로 돌려준 번역도 확정 문구로 쓰지 않는다(원문 보존·확인 필요).
      if (t.conflict || t.uncertain) return { ...row, status: 'pending', reason: `AI 번역 확인 필요(원문 보존) · ${t.note || 'AI가 불확실로 응답'}`, source_fill: { field: row.source_fill?.field ?? `ai.${id}`, language: t.source_lang, translate: true },
        ai: { source_text: t.source, source_lang: t.source_lang, back_ko: t.back_ko, model: ai.model, uncertain: true, note: `${t.note || 'AI가 불확실로 응답'} · AI 후보(미적용): ${t.text}` }, emphasis: undefined };
      return { ...row, text: t.text, meaning: t.source_lang === 'ko' ? t.source : null, status: t.uncertain ? 'pending' : 'candidate', reason: t.uncertain ? `AI 번역 불확실 · ${t.note || '확인 필요'}` : base_reason,
        source_fill: { field: row.source_fill?.field ?? `ai.${id}`, language: t.source_lang, translate: t.uncertain }, ai: { source_text: t.source, source_lang: t.source_lang, back_ko: t.back_ko, model: ai.model, uncertain: t.uncertain, note: t.note }, emphasis: undefined };
    };
    if (row.key === 'product_name' && (row.source_fill?.translate || !row.text.trim())) return from_text('product_name');
    if (row.key === 'storage' && unit && (row.source_fill?.translate || !row.text.trim())) return from_text('storage');
    // 2026-12-12: 외박스도 개별포장과 같은 조리 방법을 채우므로(source_fill) 번역도 같이 적용한다. 보관은 그대로 개별포장만.
    if (row.key === 'instructions' && row.source_fill?.translate) return from_text('instructions');
    // 12/7: 제품 관리 주의 문구(번역 필요로 채워진 줄)만. 라벨 탭에서 직접 입력·수정한 줄(edited)은 위에서 이미 건드리지 않고 돌려준다.
    if (row.key === 'precaution' && row.source_fill?.field === 'product.caution_en' && row.source_fill.translate) return from_text('precaution');
    if (row.key === 'ingredients' && all_confirmed) {
      const built = build_ingredients(product, ai, summary);
      if (!built) return row;
      const uncertain = ai.components.some(c => c.ingredients.some(i => i.uncertain));
      const source = component_order(product.components).map(i => product.components[i].name).join(' / ');
      // 12/4(O): 한국어 원문은 처음 채운 원문(row.ai.source_text)을 계속 쓴다. 이미 AI 문구가 들어간 줄을 다시 적용할 때 row.text(프랑스어)를 원문으로 착각하지 않는다.
      const korean = row.ai?.source_text ?? (row.text || source);
      const bad = [...ai.components.filter(c => c.name_conflict).map(c => `${c.source_name}: ${c.name_conflict}`), ...ai.components.flatMap(c => c.ingredients.filter(i => i.conflict || i.uncertain).map(i => `${i.source}: ${i.note || 'AI가 불확실로 응답'}`))];
      bad.push(...built.substitutions);
      const flat = (items: Ingredient[]): Ingredient[] => items.flatMap(i => [i, ...flat(i.children)]);
      const en_conflicts = ai.country === 'sg' ? product.components.flatMap(c => flat(c.ingredients)).filter(i => registered_english_name(i, 'sg')).map(i => english_name_conflict(i, 'sg')).filter((x): x is string => x !== null) : [];
      if (en_conflicts.length && !bad.length) return { ...row, emphasis: undefined, status: 'pending', reason: `등록 영문 원재료명 확인 필요(원문 보존) · ${en_conflicts[0]}${en_conflicts.length > 1 ? ` 외 ${en_conflicts.length - 1}건` : ''}`,
        source_fill: { field: 'components.ingredients', language: 'ko', translate: true }, ai: { source_text: korean, source_lang: 'ko', back_ko: '', model: ai.model, uncertain: true, note: en_conflicts.join(' · ') } };
      if (bad.length) return { ...row, emphasis: undefined, status: 'pending', reason: `AI 원재료 번역이 원문과 달라 원문 보존 · ${bad[0]}${bad.length > 1 ? ` 외 ${bad.length - 1}건` : ''}`,
        source_fill: { field: 'components.ingredients', language: 'ko', translate: true }, ai: { source_text: korean, source_lang: 'ko', back_ko: '', model: ai.model, uncertain: true, note: bad.join(' · ') } };
      return { ...row, text: built.text, emphasis: built.emphasis, parts: built.parts, parts_for: built.text, back: undefined, meaning: row.ai || row.source_fill?.language === 'ko' ? korean : null, status: uncertain ? 'pending' : 'candidate',
        reason: uncertain ? 'AI 원재료 번역 일부 불확실 · 확인 필요' : `${base_reason}${draft.country === 'fr' ? ' · 알레르기 원재료 굵게(AI 후보 포함)' : ''}${built.registered_en ? ` · 등록 영문 원재료명 ${built.registered_en}개 사용(법정 표시명 확인 필요)` : ''}`,
        source_fill: { field: 'components.ingredients', language: 'ko', translate: uncertain }, ai: { source_text: korean, source_lang: 'ko', back_ko: component_order(product.components).map(i => ai.components.find(x => x.ref === component_refs(product.components)[i].ref)).filter((c): c is NonNullable<typeof c> => Boolean(c)).map(c => `${c.name_back_ko}: ${c.ingredients.map(i => i.back_ko).join(', ')}`).join(' / '), model: ai.model, uncertain, note: '', checks: 4 } };
    }
    if (row.key === 'allergens') {
      const text = build_allergen_line(draft.country, summary);
      const blocked = summary.issues.length > 0 || !all_confirmed;
      // 12/8(번역 1차 개선): 등록 알레르기가 있는데 이 나라 표시 목록 밖 분류뿐이면 라벨 문구를 만들지 않는다. 등록값(한국어 원문)은 지우지 않고 보류로 남기며(미번역 표시), 표시 필요 여부는 확인이 필요하다고 알린다.
      if (!text && fr_direct_in_ingredients(draft.country, summary)) return fr_direct_row(row, summary, blocked);
      if (!text && summary.status_cleared && !blocked) return { ...row, text: '', emphasis: undefined, meaning: null, status: 'candidate', reason: '원재료별 알레르기 상태 확인 완료(알레르기 해당 없음) · 라벨 알레르기 줄 생략', source_fill: undefined, ai: undefined };
      if (!text) { const unlisted = summary.direct.length > 0 && !summary.direct.some(g => g.listed); return { ...row, status: 'pending', reason: [unlisted ? '등록 알레르기가 이 나라 표시 목록 밖 분류뿐 · 라벨 문구 미생성 · 등록값 한국어 원문 보존 · 표시 필요 여부 확인 필요' : null, summary.issues[0] ?? (unlisted ? null : '직접 함유 후보 없음 · 없음 확정 불가 · 확인 필요')].filter(Boolean).join(' · ') }; }
      return { ...row, text, emphasis: undefined, meaning: null, status: blocked ? 'pending' : 'candidate',
        reason: blocked ? `알레르기 확인 필요 · ${summary.issues[0] ?? '원재료 미확인'}` : `${base_reason} · 알레르기는 등록값·AI 후보 · 국가 목록 잠정 분류`,
        source_fill: { field: 'components.allergens·cross_contact', language: 'ko', translate: false },
        ai: { source_text: allergen_source_ko(summary), source_lang: 'ko', back_ko: allergen_meaning_ko(draft.country, summary), model: ai.model, uncertain: blocked, note: summary.issues.join(' · '), checks: 2 } };
    }
    return row;
  });
  return { ...draft, rows };
}
// 화면이 저장한 AI 상태에서 지금 적용할 결과를 고른다. 요청할 때의 원문(asked)과 서버가 번역한 원문(got)이 지금 원문과 모두 같을 때만.
// 제품·국가·원문이 바뀐 뒤 늦게 온 응답, 다른 원문으로 번역된 응답은 쓰지 않는다.
export type AiEntry = { status: string; message?: string; result?: AiResult; asked: string; got: string | null };
export function ai_result_for(entry: AiEntry | undefined, request_json: string, country: 'fr' | 'sg' | undefined): AiResult | null {
  return entry?.status === 'ok' && entry.result && entry.asked === request_json && entry.got === request_json && entry.result.country === country ? entry.result : null;
}
// 12/4: 화면 저장소 키 = 제품·수출국 + 요청 원문. 원문이 바뀐 뒤 늦게 온 이전 원문 응답은 다른 키에 저장돼 최신 결과를 덮지 않는다.
export function ai_entry_key(ai_key: string, request_json: string): string { return `${ai_key}
${request_json}`; }
// 자동 요청 여부: 번역할 원문이 있고, 꺼짐이 아니고, 불러온(고정) 초안이 아니고, 같은 원문으로 요청한 기록·진행 중 요청이 없을 때만.
export function ai_should_request(o: { has_work: boolean; disabled: boolean; pinned: boolean; entry: AiEntry | undefined; inflight: boolean }): boolean {
  return o.has_work && !o.disabled && !o.pinned && !o.entry && !o.inflight;
}
// 실패·불확실을 화면 조치 필요로 넘길 문장.
// 12/10(6): 교차접촉 번역 문제는 알레르기 확인 필요(allergen_summary 이슈)가 같은 원인으로 이미 보여 주므로 AI 번역 확인 필요에서는 뺀다(같은 문제를 두 번 세지 않음). 저장 차단은 알레르기 줄 보류로 그대로 유지된다.
export function ai_issues(ai: AiResult | null, draft?: LabelDraft, product?: MappedProduct|null): string[] {
  if (!ai) return [];
  const edited = draft && draft.country===ai.country && draft.rows.find(r=>r.key==='ingredients' && r.status==='edited');
  const resolved = edited ? corrected_ingredients(ai,edited.text,product) : new Set<string>();
  // 조리·보관 줄은 수정 시 AI 메타데이터가 사라진다. 같은 등록 원문과 재대조에 성공한
  // 문구만 이전 AI 오류를 해제한다. 그룹·응답 형식 등 다른 검증 사유는 그대로 둔다.
  if (draft && draft.country === ai.country && product && ai.problems.length) {
    for (const row of draft.rows) {
      if (row.status !== 'edited' || (row.key !== 'instructions' && row.key !== 'storage')) continue;
      const prior = ai.texts.find(t => t.id === row.key && t.conflict);
      const field = row.key === 'storage' ? 'product.storage_text' : 'product.cooking_en';
      const f = (product.source?.fields ?? product.fields ?? []).find(x => x.key === field);
      if (!prior || !f?.usable || f.status !== 'confirmed' || typeof f.raw !== 'string' || f.raw.trim() !== prior.source.trim()) continue;
      const lang = ai.country === 'fr' ? 'fr' : 'en';
      if (has_hangul(row.text) || meaning_problems(prior.source,row.text,lang,row.key).length) continue;
      const previous = meaning_problems(prior.source,prior.text,lang,row.key);
      if (previous.length) resolved.add(row.key + ': ' + previous.join(', '));
    }
  }
  return ai.problems.filter(p=>!/교차접촉/.test(p) && !resolved.has(p));
}

// 12/4(PR #26 추가 수정): 불러온 저장본에 남은 AI 결과는 저장 당시 검증 기준이다. 저장본은 지우거나 바꾸지 않고, 지금 기준으로 다시 확인할 수 없거나 실패하는 항목을 확인 필요로 알린다.
// 문구 줄(제품명·보관·조리)은 저장된 원문·번역문으로 다시 대조하고, 원재료·알레르기 줄은 원산지·교차접촉 대조에 필요한 구조가 저장되지 않아 검증 표시(checks)가 없으면 재확인 필요로 둔다.
export function saved_ai_issues(draft: LabelDraft): string[] {
  const out: string[] = [];
  for (const row of draft.rows) {
    // 12/7: 직접 입력한 주의 문구는 status가 edited지만 번역 결과(ai)를 갖고 있으면 저장 당시 번역을 지금 기준으로 다시 대조한다.
    if (row.key === 'precaution' && row.ai && !row.ai.uncertain && row.text.trim() !== row.ai.source_text.trim()) {
      const p = [...meaning_problems(row.ai.source_text, row.text, draft.country === 'fr' ? 'fr' : 'en'), ...precaution_problems(row.ai.source_text, row.text, g => allergen_ko[g] ?? g, draft.country === 'fr' ? 'fr' : 'en', row.ai.back_ko)];
      if (p.length) out.push(`${row.label_ko}: 저장본 AI 번역이 현재 검증을 통과하지 못함 · ${p.join(', ')}`);
      continue;
    }
    if (!row.ai || row.status === 'edited') continue;
    if (row.key === 'product_name' || row.key === 'storage' || row.key === 'instructions') {
      if (row.text.trim() === row.ai.source_text.trim()) continue; // 원문 보존 줄
      const p = meaning_problems(row.ai.source_text, row.text, draft.country === 'fr' ? 'fr' : 'en', row.key);
      if (p.length) out.push(`${row.label_ko}: 저장본 AI 번역이 현재 검증을 통과하지 못함 · ${p.join(', ')}`);
    } else if ((row.key === 'ingredients' || row.key === 'allergens') && !row.ai.checks && row.text.trim() !== row.ai.source_text.trim()) {
      out.push(`${row.label_ko}: 저장본 AI 결과는 원산지·교차접촉 대조 도입 전 기준 · 원문과 대조해 확인 필요`);
    // 3판은 표시명을 현 기준으로 대조하고 역번역은 국가별 확인란에서 직접 대조한다.
    } else if (row.key === 'ingredients' && row.ai.checks !== 3 && row.ai.checks !== 4 && row.text.trim() !== row.ai.source_text.trim()) {
      out.push(`${row.label_ko}: 복합 원료명과 역번역 확인 도입 전 저장본 · 원자료와 대조해 직접 수정하거나 새 값으로 다시 채우세요.`);
    }
  }
  return out;
}
