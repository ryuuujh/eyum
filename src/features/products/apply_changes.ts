// 올린 자료의 값을 입력 모델에 넣기 (Claude). 요청 목록 · AI 추출이 같이 쓴다.
import type { Change } from './change';
import { change_component_unit, component_nutrient_amount, component_nutrient_block, empty_label_nut, new_comp, normalize_ingredients_text, storage_condition_of, nutrition_basis_units, nutrition_value_issues, parse_label_nutrition, start_new_nutrition, status_key, type CompForm, type ProductForm } from './form';
import { COMPOSITE_FIELDS } from './fields';
import { NUTRIENT_KEYS, type Nutrition } from './types';
import { extra_nutrient_valid, nutrient_label, set_extra_nutrient } from './extra_nutrition';
import { COND_HOLD } from './holds';
import { normalize_hs6 } from './hs_format';
import { pallet_carton_count, weight_value } from './packaging_values';

/** 자료에서 처음 본 구성품은 key의 id 자리에 'new~이름'을 쓴다 (12/1). 이름이 같은 구성품이 있으면 그걸 쓰고, 없으면 만든다 */
export const NEW_COMP_PREFIX = 'new~';
const same_name = (a: string, b: string) => a.replace(/\s+/g, '').toLowerCase() === b.replace(/\s+/g, '').toLowerCase();
function find_or_add_comp(f: ProductForm, id: string): CompForm | undefined {
  if (!id.startsWith(NEW_COMP_PREFIX)) return f.comps.find((x) => x.id === id);
  const name = id.slice(NEW_COMP_PREFIX.length).trim();
  // 사진에서 못 읽은 글자가 섞인 이름으로는 구성품을 만들지 않는다 (12/8 PR #42 2차 리뷰)
  if (!name || /판독\s*불가/.test(name)) return undefined;
  let comp = f.comps.find((x) => same_name(x.name, name));
  // 새 등록 화면에 처음부터 있는 빈 구성품(이름 · 양 · 원재료 모두 빈 것)이 있으면 그 자리를 쓴다
  if (!comp) { comp = f.comps.find((x) => x.isNew && !x.name.trim() && !x.amount && !x.ingredients.trim()); if (comp) comp.name = name; }
  if (!comp) { comp = { ...new_comp(), name }; f.comps.push(comp); }
  return comp;
}

const first_num = (s: string) => s.replace(/,/g, '').match(/-?\d+(\.\d+)?/)?.[0] ?? '';
const trim_num = (n: number) => String(Math.round(n * 1000) / 1000);

/** 영양 칸 하나의 값. 자료의 단위가 칸 단위와 다르면 바꿔 준다 (예: 나트륨 1.2 g → 1200 mg, 열량 1,046 kJ → 250 kcal).
 *  "100g당 57kcal" · "나트륨(mg/100g) 173.21"처럼 기준 양이 같이 있어도 기준 양은 값으로 쓰지 않는다 (form.ts component_nutrient_amount) */
export function nutrient_value(key: keyof Nutrition, raw: string): string {
  return component_nutrient_amount(key, raw);
}

/** "110 g × 2" · "6 mL" · "1 kg" · "0.5 L" · "2봉 × 100g" → 양 · 단위(g | mL) · 개수. kg · L는 g · mL로 바꾼다 */
export function amount_from_text(v: string): { amount: string; unit: 'g' | 'mL' | null; quantity: string | null } {
  const t = v.replace(/,/g, '');
  const m = t.match(/(\d+(?:\.\d+)?)\s*(kg|㎏|g|㎖|ml|mL|ℓ|L)(?![a-zA-Z])/);
  let amount = '', unit: 'g' | 'mL' | null = null;
  if (m) {
    const u = m[2]; const n = Number(m[1]);
    if (/^kg|㎏$/i.test(u)) { amount = trim_num(n * 1000); unit = 'g'; }
    else if (/^g$/i.test(u)) { amount = m[1]; unit = 'g'; }
    else if (/^(ℓ|l)$/i.test(u) && u !== 'mL') { amount = trim_num(n * 1000); unit = 'mL'; }
    else { amount = m[1]; unit = 'mL'; }
  }
  const nums = t.match(/\d+(\.\d+)?/g) ?? [];
  if (!m && nums[0]) amount = nums[0];
  const q = t.match(/[×xX*]\s*(\d+)(?![\d.]|\s*(?:kg|㎏|g|㎖|ml|ℓ|L)(?![a-zA-Z]))/)?.[1] ?? t.match(/(\d+)\s*(?:봉|개|팩|포|ea|EA)/)?.[1] ?? (m ? null : nums[1]) ?? null;
  return { amount, unit, quantity: q };
}

/** key = entity_type:entity_id:field_key */
/** '예 · 아니오'로 읽히는 글만 값으로 받는다. '미증숙' · '증숙 여부 미확인' · 빈 말은 null(그대로 둠) */
export function steam_from_text(v: string): '예' | '아니오' | null {
  const t = v.trim();
  if (!t || /미확인|모름|모르|확인\s*(중|필요)|정하지|보류|예정|계획|추후|나중/.test(t)) return null;
  if (/미\s*증숙|비\s*증숙|증숙\s*(안|아니|않|없)|아니|않|\bno\b|안\s*쪘|안\s*찐/i.test(t)) return '아니오';
  if (/^(예|네|yes)|증숙|쪄|쪘|찐/i.test(t)) return '예';
  return null;
}

/** 구성품 양(단위 포함)을 먼저 적용해야 영양 기준 비교가 맞다 */
/** 구성품의 양을 먼저 반영하고 한 자료의 영양값·출처를 함께 적용한다. */
export function apply_all(f: ProductForm, cs: Change[], note?: (c: Change) => string | undefined) {
  const nutrition = new Map<CompForm, Map<string | number, Change[]>>();
  const blocked = new Map<Change, string>();
  const pending_components = new Map<string, CompForm>();
  for (const c of amount_first(cs)) {
    if (c.extra_nutrient) continue;
    const [entity, id, field] = c.key.split(':');
    if (entity !== 'component' || c.value === null || (field !== 'nutrition_source' && !field.startsWith('nutrition.'))) {
      apply_change(f, c, note?.(c));
      continue;
    }
    // 시험성적서에는 구성품 양이 없는 경우가 많다 (12/8 떡볶이떡-s 성적서). 양이 비어 있어도 자료에 100g당 · 100mL당 기준이
    // 하나로 적혀 있으면 구성품 단위를 그 기준에 맞추고 영양값을 받는다. 양은 등록 화면에서 따로 채운다 (빈 양은 할 일에 남음)
    // 12/8 3차 리뷰: '미만' 조건 · mg/kg 단위 · 1회 제공량 기준으로 적힌 값은 100g당 수치로 넣지 않는다
    const why = field.startsWith('nutrition.') ? nutrient_block_reason(field.slice('nutrition.'.length) as keyof Nutrition, c.value, c.evidence ?? '') : undefined;
    if (why) { blocked.set(c, why); continue; }
    const basis_unit = c.material_nutrition_bases?.length === 1 ? c.material_nutrition_bases[0] : undefined;
    const name = id.startsWith(NEW_COMP_PREFIX) ? id.slice(NEW_COMP_PREFIX.length).trim() : '';
    let comp = name ? f.comps.find((item) => same_name(item.name, name)) : f.comps.find((item) => item.id === id);
    if (!comp && basis_unit && name && !/판독\s*불가/.test(name)) {
      const normalized = name.replace(/\s+/g, '').toLowerCase();
      comp = pending_components.get(normalized) ?? { ...new_comp(), name };
      pending_components.set(normalized, comp);
    }
    const no_amount = !!comp && !(Number(comp.amount.replace(/,/g, '')) > 0);
    if (!comp || (no_amount && !basis_unit)) {
      blocked.set(c, '구성품 목록에서 양과 단위(g 또는 mL) 먼저 지정');
      continue;
    }
    const groups = nutrition.get(comp) ?? new Map<string | number, Change[]>();
    const file = c.material_group ?? c.material_source ?? '';
    groups.set(file, [...(groups.get(file) ?? []), c]);
    nutrition.set(comp, groups);
  }
  for (const [comp, groups] of nutrition) {
    const accepted: { changes: Change[]; values: Change[]; unit: CompForm['unit']; source?: Change }[] = [];
    for (const changes of groups.values()) {
      const source = changes.find((c) => c.key.endsWith(':nutrition_source'));
      const declared = changes.flatMap((c) => c.material_nutrition_bases ?? []);
      const bases = nutrition_basis_units(changes.map((c) => `${c.value ?? ''} ${c.evidence ?? ''}`).join('\n'));
      for (const basis of declared) bases.add(basis);
      const unknown_basis = changes.some((c) => c.material_nutrition_bases?.length === 0);
      const unit = !comp.amount.trim() && bases.size === 1 ? [...bases][0] : comp.unit;
      const incompatible = bases.size > 1 || (bases.size === 1 && !bases.has(unit));
      const replacing_basis = unit !== comp.unit || (!comp.nutrition_replaced && comp.stored_nutrition_basis !== undefined && comp.stored_nutrition_basis !== `100${unit}`);
      const needs_source = replacing_basis || (comp.nutrition_replaced && !comp.nutrition_source.trim());
      const values = changes.filter((c) => {
        const key = c.key.split(':')[2].slice('nutrition.'.length) as keyof Nutrition;
        return !incompatible && c.key.includes(':nutrition.') && read_nutrient(key, c.value!) !== null;
      });
      if (incompatible || unknown_basis || !values.length || (needs_source && (!source || bases.size !== 1))) {
        const reason = bases.size > 1 ? '자료에 100g당과 100mL당 기준이 섞여 수치 적용 불가.'
          : unknown_basis ? '자료 원문에서 100g당 · 100mL당 기준 확인 불가.'
          : incompatible ? `자료의 100${[...bases][0]}당 기준이 구성품의 100${comp.unit}당 기준과 다름.`
          : needs_source ? `새 기준을 적용하려면 출처와 100${comp.unit}당 영양값을 함께 선택`
          : '적용할 영양 수치가 없어 자료 출처 유지.';
        changes.forEach((c) => blocked.set(c, reason));
      } else accepted.push({ changes, values, unit, source });
    }
    if (accepted.length > 1) {
      for (const { changes } of accepted) changes.forEach((c) => blocked.set(c, '한 구성품의 영양값은 같은 자료에서 선택'));
      continue;
    }
    for (const { changes, values, unit, source } of accepted) {
      const next = source && (unit !== comp.unit || source.value?.trim() !== comp.nutrition_source.trim() || (!comp.nutrition_replaced && comp.stored_nutrition_basis && comp.stored_nutrition_basis !== `100${unit}`))
        ? start_new_nutrition({ ...comp, unit }) : { ...comp, unit, nutrition: { ...comp.nutrition } };
      const fields = new Set<keyof Nutrition>();
      for (const change of values) {
        const key = change.key.split(':')[2].slice('nutrition.'.length) as keyof Nutrition;
        next.nutrition[key] = read_nutrient(key, change.value!)!;
        fields.add(key);
      }
      const issues = nutrition_value_issues(next);
      const problems = [
        fields.has('sugar_g') || fields.has('carb_g') ? issues.sugar_g : undefined,
        fields.has('sat_fat_g') || fields.has('fat_g') ? issues.sat_fat_g : undefined,
      ].filter(Boolean);
      if (problems.length) {
        changes.forEach((change) => blocked.set(change, `이 자료의 영양값 미적용. ${problems.join(' ')}`));
        continue;
      }
      const target = f.comps.includes(comp) ? comp : find_or_add_comp(f, `${NEW_COMP_PREFIX}${comp.name}`);
      if (!target) continue;
      Object.assign(target, next, { id: target.id });
      for (const c of values) apply_change(f, c, note?.(c));
      if (source) apply_change(f, source, note?.(source));
      for (const c of changes) if (c !== source && !values.includes(c)) blocked.set(c, '정확한 영양 수치로 읽을 수 없음.');
    }
  }
  for (const change of cs) {
    const row = change.extra_nutrient;
    if (!row) continue;
    const id = change.key.split(':')[1];
    const matches = f.comps.filter((comp) => id?.startsWith(NEW_COMP_PREFIX)
      ? same_name(comp.name, id.slice(NEW_COMP_PREFIX.length)) : comp.id === id);
    if (matches.length !== 1 || !extra_nutrient_valid(row)) {
      blocked.set(change, '추가 영양성분의 구성품, 수치, 단위, 기준 또는 출처를 확인 필요.');
      continue;
    }
    matches[0].extra_nutrition = set_extra_nutrient(matches[0].extra_nutrition ?? [], { ...row, name: nutrient_label(row.name) });   // 12/13: 아는 영어 성분명은 한국어로 저장
  }
  return blocked;
}

export const amount_first = (cs: Change[]) => [...cs].sort((a, b) => Number(/:amount$/.test(b.key)) - Number(/:amount$/.test(a.key)));

const BLOCK_REASON = {
  cond: COND_HOLD,
  unit: 'kg · L당(mg/kg · ppm 등) · 범위(10~20) · 오차(10 ± 2) · 소수 쉼표(0,5)로 적힌 값이라 100g당 수치로 넣지 않음. 확인한 값을 영양성분 탭에서 직접 입력',
  basis: '1회 제공량처럼 100g당 · 100mL당이 아닌 기준의 값이라 넣지 않음. 100g당 값을 영양성분 탭에서 직접 입력',
};
export function nutrient_block_reason(key: keyof Nutrition, raw: string, evidence = ''): string | undefined {
  if (!NUTRIENT_KEYS.includes(key)) return undefined;
  const kind = component_nutrient_block(key, raw, evidence);
  return kind ? BLOCK_REASON[kind] : undefined;
}

function read_nutrient(key: keyof Nutrition, raw: string) {
  if (!NUTRIENT_KEYS.includes(key) || /미만|이하|초과|이상|[<>≤≥]|less than|under|below|over/i.test(raw)) return null;
  const value = nutrient_value(key, raw);
  return value && Number.isFinite(Number(value)) && Number(value) >= 0 ? value : null;
}

export function apply_change(f: ProductForm, c: Change, ai_note?: string) {
  const [entity, raw_id, field] = c.key.split(':') as ['product' | 'component', string, string];
  // 새 구성품이면 먼저 만들고, 상태 · 메모는 만든 구성품 id에 붙인다
  const comp = entity === 'component' ? find_or_add_comp(f, raw_id) : undefined;
  if (entity === 'component' && !comp) return;
  const id = comp?.id ?? raw_id;
  // 영양성분 숫자 · 구성품 양은 상태 칸이 따로 없어서 영양성분 자료 칸에 메모를 붙인다
  const sk = status_key(entity, id, field.startsWith('nutrition.') ? 'nutrition_source' : field);
  if (c.value == null) { if (field !== 'amount' && !field.startsWith('nutrition.')) f.answers[sk] = c.answer; return; }
  const v = c.value.trim();
  if (ai_note && field !== 'amount') (f.aiNotes ??= {})[sk] = ai_note;

  if (comp) {
    if (field.startsWith('nutrition.')) {
      const k = field.slice('nutrition.'.length) as keyof Nutrition;
      // 자료에 "100mL당"처럼 기준이 적혀 있고 구성품 단위(g · mL)와 다르면 넣지 않는다 (12/2 리뷰: 25g 구성품에 100mL당 57kcal이 들어가던 문제)
      const bases = nutrition_basis_units(`${v} ${c.evidence ?? ''}`);
      if (bases.size > 1 || (bases.size && !bases.has(comp.unit))) return;
      if (nutrient_block_reason(k, v, c.evidence ?? '')) return;
      const value = read_nutrient(k, v);
      if (value === null) return;
      comp.nutrition[k] = value;
      return comp.id;
    }
    if (field === 'amount') {
      // "100 g × 2" · "6 mL" → 양 · 단위 · 개수
      const a = amount_from_text(v);
      if (a.unit) Object.assign(comp, change_component_unit(comp, a.unit));
      if (a.amount) comp.amount = a.amount;
      if (a.quantity) comp.quantity = a.quantity;
      return;
    }
    if (field === 'ingredients') comp.ingredients = normalize_ingredients_text(split_list(v).join('\n'));
    else if (field === 'animal_ingredient') {
      if (/미확인|모름|모르|확인\s*(중|필요)|보류|추후/.test(v)) comp.animal_ingredient = '미확인';
      else if (/^없/.test(v)) comp.animal_ingredient = '없음';
      else { comp.animal_ingredient = '있음'; comp.animal_ingredient_detail = v.replace(/^있음\s*[:(]?\s*/, '').replace(/\)$/, '') || comp.animal_ingredient_detail; }
    } else if (field === 'steamed') {
      comp.steamed = steam_from_text(v) ?? comp.steamed;
    } else if (field === 'unit_weight_g') comp.unit_weight_g = first_num(v);
    else (comp as unknown as Record<string, string>)[field] = v;
    return;
  }
  if (field in COMPOSITE_FIELDS) {
    // "150 × 90 × 60" · "150x90x60mm" → 숫자 차례대로
    const nums = v.replace(/,/g, '').match(/\d+(\.\d+)?/g) ?? [];
    const target = (field === 'ctn_size' ? f.exp : f.p) as Record<string, string>;
    COMPOSITE_FIELDS[field].cols.forEach((k, i) => { if (nums[i] != null) target[k] = nums[i]; });
  } else if (field === 'date_type') {
    f.p.date_type = /품질/.test(v) ? '품질유지기한' : /소비/.test(v) ? '소비기한' : f.p.date_type;
  } else if (field === 'currency') {
    f.exp.currency = v.match(/USD|EUR|SGD|KRW/i)?.[0]?.toUpperCase() ?? f.exp.currency;
  } else if (field === 'packaging') {
    // "외포장: 폴리프로필렌(PP)" 처럼 ':'가 있으면 ':' 앞이 부위 (12/1), 없으면 첫 낱말이 부위
    f.packaging = split_list(v).map((p) => {
      const at = p.search(/[:：]/);
      if (at > 0) return { part: p.slice(0, at).trim(), material: p.slice(at + 1).trim(), separable: (/분리\s*불가/.test(p) ? '붙어 있음' : '') as '' | '붙어 있음' };
      // 12/9 채채: '뚜껑-PP'가 부위 '뚜껑-PP' · 재질 빈 칸으로 들어감 → 한글 부위 뒤 '-'(대시)로 이어 쓴 재질은 나눈다
      const dash = p.match(/^([가-힣]+(?:\s[가-힣]+)?)\s*[-–—]\s*(\S.*)$/);
      if (dash) return { part: dash[1], material: dash[2].trim(), separable: '' as const };
      const [part, ...m] = p.split(/\s+/); return { part, material: m.join(' '), separable: '' as const };
    });
  } else if (field === 'label_nutrition') {
    // 완제품 표시 영양정보 (12/7): 읽은 항목만 바꾸고 기준은 새로 읽혔을 때만 바꾼다.
    // 기준이 바뀌면(100g당 → 1컵당) 이전 기준의 값은 다른 양의 값이라 모두 비우고 새로 읽은 값만 넣는다 (12/8 PR #42 리뷰)
    const read = parse_label_nutrition(v);
    const norm = (b: string) => b.replace(/\s+/g, '').toLowerCase();
    // 기준을 읽지 못했으면(12/8 2차 리뷰: 기준 없이 들어온 값이 이전 기준 값과 섞임) 이전 값을 남기지 않고, 기준 칸을 비워 사람이 적게 한다 (저장 전 검사가 기준을 요구)
    const has_values = NUTRIENT_KEYS.some((k) => read.values[k]);
    if (f.label_nut.basis.trim() && ((read.basis && norm(read.basis) !== norm(f.label_nut.basis)) || (!read.basis && has_values))) f.label_nut = empty_label_nut();
    for (const k of NUTRIENT_KEYS) if (read.values[k]) f.label_nut.values[k] = read.values[k];
    if (read.basis) f.label_nut.basis = read.basis;
  } else if (field === 'net_content_value') {
    f.p.net_content_value = first_num(v);
    const u = v.match(/(kg|mL|ml|L|g)\b/)?.[1]; if (u) f.p.net_content_unit = u === 'ml' ? 'mL' : u;
  } else if (field === 'halal') {
    if (/미확인|모름|모르|확인\s*(중|필요)|보류|예정|추후/.test(v)) f.p.halal = '미확인';
    else if (/미\s*인증|인증\s*(안|없|전|아님)|없|\bno\b|아니/i.test(v)) f.p.halal = '없음';
    else if (/인증|있|보유|\byes\b/i.test(v)) f.p.halal = '있음';
  }
  else if (field === 'unit_price') {
    f.exp.unit_price = first_num(v);
    const cur = v.match(/USD|EUR|SGD|KRW/i)?.[0]; if (cur) f.exp.currency = cur.toUpperCase();
  } else if (field === 'storage_condition') {
    const value = storage_condition_of(v); if (value) f.p.storage_condition = value;
  } else if (field === 'ctn_net_kg' || field === 'ctn_gross_kg' || field === 'unit_gross_g') {
    const value = weight_value(v, field === 'unit_gross_g' ? 'g' : 'kg'); if (value !== null) f.exp[field] = value;
  } else if (field === 'hs6') {
    const normalized = normalize_hs6(v);
    if (normalized !== null) f.exp.hs6 = normalized;
  } else if (field === 'pallet_ctn_count') {
    const count = pallet_carton_count(v);
    if (count !== null) f.exp.pallet_ctn_count = String(count);
  } else if (field in f.exp) {
    (f.exp as Record<string, string>)[field] = field === 'hsk10' ? v : first_num(v) || v;
  } else if (field in f.p) (f.p as Record<string, string>)[field] = v;
}

/** "쌀가루(태국산), 기장가루(프랑스산)" → 줄 목록 (괄호 안 쉼표는 나누지 않음) */
export function split_list(v: string): string[] {
  if (v.includes('\n')) return v.split('\n').map((x) => x.trimEnd()).filter((x) => x.trim());
  const out: string[] = []; let depth = 0; let cur = '';
  for (const ch of v) {
    if ('([{'.includes(ch)) depth++;
    if (')]}'.includes(ch)) depth--;
    if ((ch === ',' || ch === '，') && depth === 0) { out.push(cur.trim()); cur = ''; } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}
