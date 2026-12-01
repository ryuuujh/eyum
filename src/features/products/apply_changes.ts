// 올린 자료의 값을 입력 모델에 넣기 (Claude). 요청 목록 · AI 추출이 같이 쓴다.
import type { Change } from './change';
import { new_comp, status_key, type CompForm, type ProductForm } from './form';
import { COMPOSITE_FIELDS } from './fields';
import { NUTRIENT_KEYS, type Nutrition } from './types';

/** 자료에서 처음 본 구성품은 key의 id 자리에 'new~이름'을 쓴다 (12/1). 이름이 같은 구성품이 있으면 그걸 쓰고, 없으면 만든다 */
export const NEW_COMP_PREFIX = 'new~';
const same_name = (a: string, b: string) => a.replace(/\s+/g, '').toLowerCase() === b.replace(/\s+/g, '').toLowerCase();
function find_or_add_comp(f: ProductForm, id: string): CompForm | undefined {
  if (!id.startsWith(NEW_COMP_PREFIX)) return f.comps.find((x) => x.id === id);
  const name = id.slice(NEW_COMP_PREFIX.length).trim();
  if (!name) return undefined;
  let comp = f.comps.find((x) => same_name(x.name, name));
  // 새 등록 화면에 처음부터 있는 빈 구성품(이름 · 양 · 원재료 모두 빈 것)이 있으면 그 자리를 쓴다
  if (!comp) { comp = f.comps.find((x) => x.isNew && !x.name.trim() && !x.amount && !x.ingredients.trim()); if (comp) comp.name = name; }
  if (!comp) { comp = { ...new_comp(), name }; f.comps.push(comp); }
  return comp;
}

const first_num = (s: string) => s.replace(/,/g, '').match(/-?\d+(\.\d+)?/)?.[0] ?? '';

/** key = entity_type:entity_id:field_key */
/** '예 · 아니오'로 읽히는 글만 값으로 받는다. '미증숙' · '증숙 여부 미확인' · 빈 말은 null(그대로 둠) */
export function steam_from_text(v: string): '예' | '아니오' | null {
  const t = v.trim();
  if (!t || /미확인|모름|모르|확인\s*(중|필요)|정하지|보류/.test(t)) return null;
  if (/미\s*증숙|비\s*증숙|증숙\s*(안|아니|않|없)|아니|않|\bno\b|안\s*쪘|안\s*찐/i.test(t)) return '아니오';
  if (/^(예|네|yes)|증숙|쪄|쪘|찐/i.test(t)) return '예';
  return null;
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
      if (NUTRIENT_KEYS.includes(k)) comp.nutrition[k] = first_num(v);
      return;
    }
    if (field === 'amount') {
      // "100 g × 2" · "6 mL" → 양 · 단위 · 개수
      const nums = v.replace(/,/g, '').match(/\d+(\.\d+)?/g) ?? [];
      if (nums[0]) comp.amount = nums[0];
      const before = comp.unit;
      if (/m[lL]/.test(v)) comp.unit = 'mL'; else if (/g/.test(v)) comp.unit = 'g';
      // 단위가 바뀌면 기존 영양값(100g당 · 100mL당)이 그대로 남지 않게 영양 자료 출처를 비워 다시 확인하게 한다
      if (comp.unit !== before && Object.values(comp.nutrition).some((x) => x !== '')) comp.nutrition_source = '';
      const q = v.match(/[×xX*]\s*(\d+)/)?.[1] ?? nums[1];
      if (q) comp.quantity = q;
      return;
    }
    if (field === 'ingredients') comp.ingredients = split_list(v).join('\n');
    else if (field === 'animal_ingredient') {
      if (/^없/.test(v)) comp.animal_ingredient = '없음';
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
      const [part, ...m] = p.split(/\s+/); return { part, material: m.join(' '), separable: '' as const };
    });
  } else if (field === 'net_content_value') {
    f.p.net_content_value = first_num(v);
    const u = v.match(/(kg|mL|ml|L|g)\b/)?.[1]; if (u) f.p.net_content_unit = u === 'ml' ? 'mL' : u;
  } else if (field === 'halal') f.p.halal = /없|no/i.test(v) ? '없음' : '있음';
  else if (field === 'unit_price') {
    f.exp.unit_price = first_num(v);
    const cur = v.match(/USD|EUR|SGD|KRW/i)?.[0]; if (cur) f.exp.currency = cur.toUpperCase();
  } else if (field in f.exp) {
    (f.exp as Record<string, string>)[field] = ['hs6'].includes(field) ? v.replace(/\D/g, '').slice(0, 6) : first_num(v) || v;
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
