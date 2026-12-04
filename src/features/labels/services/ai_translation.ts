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
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시 (pdf_review_document.ts와 같은 방식)
import { component_refs } from './component_ref.ts';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { allergen_groups, allergen_group_of, allergen_listed } from './allergen_review.ts';

export const ai_prompt_version = 'labels-ai-prompt-v1';
export const ai_schema_version = 'labels-ai-schema-v1';
export const ai_max_request_chars = 8000;

// ───── 요청 ─────
export type AiText = { id: 'product_name' | 'storage' | 'instructions'; source: string; source_lang: 'ko' | 'en' };
export type AiIngredient = { path: string; name: string; origin: string | null };
export type AiComponent = { ref: string; name: string; ingredients: AiIngredient[]; cross_contact: string | null };
export type AiRequest = { country: 'fr' | 'sg'; target_lang: 'fr' | 'en'; texts: AiText[]; components: AiComponent[] };

function confirmed_text(product: MappedProduct, key: string): string | null {
  const f = product.source.fields.find(x => x.key === key);
  return f?.status === 'confirmed' && f.usable && typeof f.raw === 'string' && f.raw.trim() ? f.raw.trim() : null;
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
  if (storage) texts.push({ id: 'storage', source: storage, source_lang: 'ko' });
  const cooking = confirmed_text(product, 'product.cooking_en');
  if (cooking && country === 'fr') texts.push({ id: 'instructions', source: cooking, source_lang: 'en' });
  const refs = component_refs(product.components);
  const components = product.components.map((c, i) => {
    const ingredients: AiIngredient[] = [];
    flatten(c.ingredients, '', ingredients);
    const cross = c.cross_contact;
    const cross_text = cross && (cross.status === 'confirmed' || cross.status === 'not_applicable') && typeof cross.raw === 'string' && cross.raw.trim() ? cross.raw.trim() : null;
    return { ref: refs[i].ref, name: c.name, ingredients, cross_contact: cross_text };
  });
  return { country, target_lang: country === 'fr' ? 'fr' : 'en', texts, components };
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
  texts: z.array(z.object({ id: z.enum(['product_name', 'storage', 'instructions']), text: z.string(), back_ko: z.string(), uncertain: z.boolean(), note: z.string() })),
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
const neg_en = /\bnot\b|\bno\b|\bnever\b|n't|\bavoid\b|\bwithout\b|\bdo not\b/i;
// 원문과 번역문의 숫자·단위·부정 의미 보존 검사. 문제 목록이 비면 통과(정상 현지화: 소수점 쉼표, 단위 대소문자·띄어쓰기는 허용).
export function meaning_problems(source: string, target: string, lang: 'fr' | 'en'): string[] {
  const out: string[] = [];
  if (!target.trim()) out.push('빈 번역');
  if (markup.test(target)) out.push('HTML·Markdown 기호 포함');
  if (JSON.stringify(numbers(source)) !== JSON.stringify(numbers(target))) out.push('숫자 변경');
  const su = units(source);
  if (su.length && JSON.stringify(su) !== JSON.stringify(units(target))) out.push('단위 변경');
  if (neg_src.test(source) && !(lang === 'fr' ? neg_fr : neg_en).test(target)) out.push('부정 의미 누락');
  return out;
}
export type AiTextResult = { id: AiText['id']; source: string; source_lang: 'ko' | 'en'; text: string; back_ko: string; uncertain: boolean; note: string };
export type AiIngredientResult = { path: string; source: string; name_text: string; origin_text: string | null; back_ko: string; groups: string[]; uncertain: boolean; note: string };
export type AiComponentResult = { ref: string; source_name: string; name_text: string; name_back_ko: string; ingredients: AiIngredientResult[]; complete: boolean;
  cross: { source: string; text: string; back_ko: string; kind: 'none' | 'facility' | 'may_contain' | 'unclear'; groups: string[]; uncertain: boolean } | null };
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
    const p = meaning_problems(t.source, h.text, lang);
    if (p.length) problems.push(`${t.id}: ${p.join(', ')}`);
    texts.push({ id: t.id, source: t.source, source_lang: t.source_lang, text: h.text.trim(), back_ko: h.back_ko.trim(), uncertain: h.uncertain || p.length > 0, note: [h.note.trim(), ...p].filter(Boolean).join(' · ') });
  }
  const unknown_texts = res.texts.filter(x => !req.texts.some(t => t.id === x.id));
  if (unknown_texts.length) problems.push(`요청하지 않은 문구 ${unknown_texts.length}개 무시`);
  const components: AiComponentResult[] = [];
  for (const c of req.components) {
    const hits = res.components.filter(x => x.ref === c.ref);
    if (hits.length !== 1) { problems.push(`구성품 ${c.ref}: 응답 ${hits.length ? '중복' : '누락'}`); continue; }
    const h = hits[0];
    const ingredients: AiIngredientResult[] = [];
    let complete = true;
    for (const i of c.ingredients) {
      const ih = h.ingredients.filter(x => x.path === i.path);
      if (ih.length !== 1) { complete = false; problems.push(`구성품 ${c.ref} 원재료 ${i.path}: 응답 ${ih.length ? '중복' : '누락'}`); continue; }
      const r = ih[0];
      const src = i.origin ? `${i.name}(${i.origin})` : i.name;
      const tgt = r.origin_text ? `${r.name_text} (${r.origin_text})` : r.name_text;
      const p = meaning_problems(src, tgt, lang);
      if (!r.name_text.trim()) complete = false;
      if (p.length) problems.push(`원재료 ${i.path} ${i.name}: ${p.join(', ')}`);
      ingredients.push({ path: i.path, source: src, name_text: r.name_text.trim(), origin_text: r.origin_text?.trim() || null, back_ko: r.back_ko.trim(), groups: [...new Set(r.allergens.map(a => a.group))], uncertain: r.uncertain || p.length > 0, note: p.join(', ') });
    }
    if (h.ingredients.some(x => !c.ingredients.some(i => i.path === x.path))) { complete = false; problems.push(`구성품 ${c.ref}: 요청하지 않은 원재료 경로 포함(추가 의심)`); }
    let cross: AiComponentResult['cross'] = null;
    if (c.cross_contact) {
      if (!h.cross_contact) problems.push(`구성품 ${c.ref}: 교차접촉 응답 누락`);
      else {
        const p = meaning_problems(c.cross_contact, h.cross_contact.text, lang);
        cross = { source: c.cross_contact, text: h.cross_contact.text.trim(), back_ko: h.cross_contact.back_ko.trim(), kind: h.cross_contact.kind, groups: [...new Set(h.cross_contact.groups)], uncertain: p.length > 0 || h.cross_contact.kind === 'unclear' };
        if (p.length) problems.push(`구성품 ${c.ref} 교차접촉: ${p.join(', ')}`);
      }
    }
    if (!h.name_text.trim() || markup.test(h.name_text)) { complete = false; problems.push(`구성품 ${c.ref}: 이름 번역 문제`); }
    components.push({ ref: c.ref, source_name: c.name, name_text: h.name_text.trim(), name_back_ko: h.name_back_ko.trim(), ingredients, complete, cross });
  }
  const unknown_refs = res.components.filter(x => !req.components.some(c => c.ref === x.ref));
  if (unknown_refs.length) problems.push(`요청하지 않은 구성품 ${unknown_refs.length}개 무시`);
  return { country: req.country, model, prompt_version: ai_prompt_version, schema_version: ai_schema_version, texts, components, problems };
}

// ───── 알레르기 종합(등록값 + AI 후보 + 교차접촉) ─────
const allergen_names: Record<'fr' | 'sg', Record<string, string>> = {
  fr: { gluten: 'céréales contenant du gluten', crustacean: 'crustacés', egg: 'œufs', fish: 'poisson', peanut: 'arachides', soy: 'soja', milk: 'lait', tree_nut: 'fruits à coque', celery: 'céleri', mustard: 'moutarde', sesame: 'sésame', sulphite: 'sulfites', lupin: 'lupin', mollusc: 'mollusques' },
  sg: { gluten: 'cereals containing gluten', crustacean: 'crustacean', egg: 'egg', fish: 'fish', peanut: 'peanuts', soy: 'soybean', milk: 'milk', tree_nut: 'tree nuts', celery: 'celery', mustard: 'mustard', sesame: 'sesame', sulphite: 'sulphite', lupin: 'lupin', mollusc: 'molluscs' },
};
export const allergen_ko: Record<string, string> = { gluten: '글루텐 함유 곡류(밀 등)', crustacean: '갑각류', egg: '알류', fish: '어류', peanut: '땅콩', soy: '대두', milk: '우유', tree_nut: '견과류', celery: '셀러리', mustard: '겨자', sesame: '참깨', sulphite: '아황산류', lupin: '루핀', mollusc: '연체동물' };
export type AllergenSource = { ref: string; component: string; path: string; ingredient: string; via: 'registered' | 'ai'; confirmed: boolean; uncertain: boolean };
export type AllergenSummary = {
  direct: { group: string; listed: boolean; sources: AllergenSource[] }[];
  cross: { ref: string; component: string; kind: 'none' | 'facility' | 'may_contain' | 'unclear' | 'registered'; groups: string[]; text: string | null; source: string }[];
  issues: string[];
};
// 직접 함유: 제품 관리 등록값(item.allergens) + AI 후보를 원재료 경로로 모은다. 국가 목록으로 다시 분류하고, AI 미발견은 "없음"이 아니다.
export function allergen_summary(product: MappedProduct, country: 'fr' | 'sg', ai: AiResult | null): AllergenSummary {
  const refs = component_refs(product.components);
  const map = new Map<string, AllergenSummary['direct'][number]>();
  const add = (group: string, src: AllergenSource) => { const g = map.get(group) ?? { group, listed: allergen_listed(group, country), sources: [] }; g.sources.push(src); map.set(group, g); };
  const issues: string[] = [];
  const cross: AllergenSummary['cross'] = [];
  let registered_any = false;
  product.components.forEach((c, i) => {
    const ref = refs[i];
    const confirmed = c.ingredients_confirmed && c.ingredients.length > 0;
    const walk = (items: Ingredient[], parent: string) => items.forEach((item, k) => {
      const path = parent ? `${parent}.${k + 1}` : String(k + 1);
      for (const raw of item.allergens) { registered_any = true; const g = allergen_group_of(raw); if (g) add(g, { ref: ref.ref, component: ref.label, path, ingredient: item.name, via: 'registered', confirmed, uncertain: false }); else issues.push(`${ref.label} · ${item.name}: 등록 알레르기 "${raw}" 분류 미확인`); }
      walk(item.children, path);
    });
    walk(c.ingredients, '');
    const ac = ai?.components.find(x => x.ref === ref.ref);
    if (ac) for (const ing of ac.ingredients) for (const g of ing.groups) add(g, { ref: ref.ref, component: ref.label, path: ing.path, ingredient: ing.source, via: 'ai', confirmed, uncertain: ing.uncertain });
    if (!confirmed && (ac?.ingredients.some(x => x.groups.length) || c.ingredients.some(x => x.allergens.length))) issues.push(`${ref.label}: 원재료 미확인 · 알레르기 후보 확인 필요`);
    const field = c.cross_contact;
    const text = typeof field?.raw === 'string' ? field.raw.trim() : null;
    if (ac?.cross) {
      cross.push({ ref: ref.ref, component: ref.label, kind: ac.cross.kind, groups: ac.cross.groups, text: ac.cross.text, source: ac.cross.source });
      if (ac.cross.uncertain) issues.push(`${ref.label}: 교차접촉 문구 판단 불확실 "${ac.cross.source}"`);
    } else if (text) cross.push({ ref: ref.ref, component: ref.label, kind: 'registered', groups: [], text: null, source: text });
    else if (!(field?.status === 'not_applicable' && field.usable)) issues.push(`${ref.label}: 교차접촉 미확인`);
  });
  for (const g of map.values()) if (g.sources.some(s => s.via === 'ai' && s.uncertain)) issues.push(`${allergen_ko[g.group] ?? g.group}: AI 알레르기 판단 불확실`);
  if (!registered_any && !ai) issues.push('원재료별 알레르기 정보 없음(제품 관리 미등록) · 원재료명 기반 확인 필요');
  if (ai && map.size === 0 && !registered_any) issues.push('AI가 직접 함유 알레르기 후보를 찾지 못함 · 없음으로 확정하지 않음');
  return { direct: [...map.values()], cross, issues: [...new Set(issues)] };
}

// ───── 초안에 적용 ─────
export type Emphasis = { start: number; end: number };
type Built = { text: string; emphasis: Emphasis[] };
// 원재료 문구: "구성품: 원재료 (원산지), 원재료 [하위, 하위] / 구성품: …". 프랑스는 목록 안 알레르기 원재료 이름을 굵게(위치만 계산).
function build_ingredients(product: MappedProduct, ai: AiResult, summary: AllergenSummary): Built | null {
  const refs = component_refs(product.components);
  const bold_paths = new Set(summary.direct.filter(g => g.listed).flatMap(g => g.sources.map(s => `${s.ref}|${s.path}`)));
  let text = '';
  const emphasis: Emphasis[] = [];
  for (const [i, c] of product.components.entries()) {
    const ac = ai.components.find(x => x.ref === refs[i].ref);
    if (!ac || !ac.complete) return null;
    if (i) text += ' / ';
    text += `${ac.name_text}: `;
    const render = (items: Ingredient[], parent: string) => items.forEach((item, k) => {
      const path = parent ? `${parent}.${k + 1}` : String(k + 1);
      const r = ac.ingredients.find(x => x.path === path);
      if (!r) throw new Error('누락');
      if (k) text += ', ';
      const start = text.length;
      text += r.name_text;
      if (ai.country === 'fr' && bold_paths.has(`${refs[i].ref}|${path}`)) emphasis.push({ start, end: text.length });
      if (r.origin_text) text += ` (${r.origin_text})`;
      if (item.children.length) { text += ' ['; render(item.children, path); text += ']'; }
    });
    try { render(c.ingredients, ''); } catch { return null; }
  }
  return { text, emphasis };
}
// 알레르기 줄: 직접 함유 요약(SG "Contains:" 시연용 형식, FR "Contient :") + 교차접촉 문장(직접 함유와 분리).
function build_allergen_line(country: 'fr' | 'sg', summary: AllergenSummary): string {
  const names = allergen_names[country];
  const direct = summary.direct.filter(g => g.listed && g.sources.some(s => s.confirmed)).map(g => names[g.group] ?? g.group);
  const cross_texts = [...new Set(summary.cross.filter(c => c.kind !== 'none' && c.text).map(c => c.text as string))];
  const lines: string[] = [];
  if (direct.length) lines.push(country === 'fr' ? `Contient : ${direct.join(', ')}.` : `Contains: ${direct.join(', ')}.`);
  lines.push(...cross_texts);
  return lines.join('\n');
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
      return { ...row, text: t.text, meaning: t.source_lang === 'ko' ? t.source : null, status: t.uncertain ? 'pending' : 'candidate', reason: t.uncertain ? `AI 번역 불확실 · ${t.note || '확인 필요'}` : base_reason,
        source_fill: { field: row.source_fill?.field ?? `ai.${id}`, language: t.source_lang, translate: t.uncertain }, ai: { source_text: t.source, source_lang: t.source_lang, back_ko: t.back_ko, model: ai.model, uncertain: t.uncertain, note: t.note }, emphasis: undefined };
    };
    if (row.key === 'product_name' && row.source_fill?.translate) return from_text('product_name');
    if (row.key === 'storage' && unit && (row.source_fill?.translate || !row.text.trim())) return from_text('storage');
    if (row.key === 'instructions' && unit && row.source_fill?.translate) return from_text('instructions');
    if (row.key === 'ingredients' && all_confirmed) {
      const built = build_ingredients(product, ai, summary);
      if (!built) return row;
      const uncertain = ai.components.some(c => c.ingredients.some(i => i.uncertain));
      const source = product.components.map(c => c.name).join(' / ');
      return { ...row, text: built.text, emphasis: built.emphasis, meaning: row.source_fill?.language === 'ko' ? row.text : null, status: uncertain ? 'pending' : 'candidate',
        reason: uncertain ? 'AI 원재료 번역 일부 불확실 · 확인 필요' : `${base_reason}${draft.country === 'fr' ? ' · 알레르기 원재료 굵게(AI 후보 포함)' : ''}`,
        source_fill: { field: 'components.ingredients', language: 'ko', translate: uncertain }, ai: { source_text: row.text || source, source_lang: 'ko', back_ko: ai.components.map(c => `${c.name_back_ko}: ${c.ingredients.map(i => i.back_ko).join(', ')}`).join(' / '), model: ai.model, uncertain, note: '' } };
    }
    if (row.key === 'allergens') {
      const text = build_allergen_line(draft.country, summary);
      const blocked = summary.issues.length > 0 || !all_confirmed;
      if (!text) return { ...row, status: 'pending', reason: summary.issues[0] ?? '직접 함유 후보 없음 · 없음으로 확정하지 않음 · 확인 필요' };
      return { ...row, text, emphasis: undefined, meaning: null, status: blocked ? 'pending' : 'candidate',
        reason: blocked ? `알레르기 확인 필요 · ${summary.issues[0] ?? '원재료 미확인'}` : `${base_reason} · 알레르기는 등록값·AI 후보 · 국가 목록 잠정 분류`,
        source_fill: { field: 'components.allergens·cross_contact', language: 'ko', translate: false },
        ai: { source_text: row.text || summary.cross.map(c => c.source).join(' / '), source_lang: 'ko', back_ko: summary.direct.map(g => allergen_ko[g.group] ?? g.group).join(', ') + (summary.cross.length ? ` / 교차접촉: ${summary.cross.map(c => c.source).join(' / ')}` : ''), model: ai.model, uncertain: blocked, note: summary.issues.join(' · ') } };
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
export function ai_issues(ai: AiResult | null): string[] { return ai ? ai.problems : []; }
