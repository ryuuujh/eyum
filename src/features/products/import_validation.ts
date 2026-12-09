import { apply_all } from './apply_changes';
import type { Change } from './change';
import { NUMBER_RANGE, NUTRIENT_CONDITION, OTHER_DENOMINATOR, component_nutrient_block, export_issues, parse_label_nutrition, storage_condition_of, strip_thousands, type ProductForm } from './form';
import type { Nutrition } from '@/features/products/types';
import { UNITS_PER_CTN_SUFFIX, comparable_change_value } from './holds';
import { normalize_hs6 } from './hs_format';
import { pallet_carton_count, weight_value } from './packaging_values';

const field_of = (change: Change) => change.key.split(':')[2];
const ENGLISH_FIELDS = new Set(['name_en', 'cooking_en', 'caution_en']);
export type ImportExclusion = { key: string; reason: string };
/** 같은 칸에 다른 값이 둘 다 체크된 경우. 이때만 체크를 남겨 둬서 사람이 하나를 풀 수 있게 한다 */
export const PICK_ONE = '서로 다른 값이 함께 선택됨. 적용할 자료 하나만 선택';

export function import_exclusions(changes: Change[], blocked: ReadonlyMap<Change, string>) {
  return changes.flatMap((change) => {
    const reason = blocked.get(change) ?? import_value_issue(change);
    return reason ? [{ key: change.key, reason }] : [];
  });
}
const decimal = '[+-]?(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d+)?';
const dimension = new RegExp(`^${decimal}\\s*[×xX*]\\s*${decimal}\\s*[×xX*]\\s*${decimal}(?:\\s*cm)?$`, 'i');
const numeric_units: Record<string, string> = {
  // 12/8 채채: '16팩 / CTN'처럼 낱개 단위가 개가 아니어도 입수로 읽는다 (적용할 때는 앞 숫자만 씀)
  units_per_ctn: UNITS_PER_CTN_SUFFIX,
  unit_price: '(?:USD|EUR|SGD|KRW)?',
};

const NUMERIC_FIELDS = new Set(['net_content_value', 'pack_size', 'label_size', 'outer_label_size', 'units_per_ctn', 'ctn_net_kg', 'ctn_gross_kg', 'ctn_size', 'unit_gross_g', 'pallet_ctn_count', 'unit_price', 'unit_weight_g', 'amount']);
const SIGN = '(?:[±∓]|[+＋]\\s*[\\/／]\\s*[-−－]|[+＋][-−－])';
/** 오차 표시: ± · +/- 기호, '+2/-2'처럼 위아래로 적은 것, 오차 · 편차 · 공차 · tolerance 같은 말 */
const TOLERANCE = new RegExp(`${SIGN}|[+＋]\\s*\\d+(?:\\.\\d+)?\\s*%?\\s*[\\/／,]?\\s*[-−－]\\s*\\d|오차|편차|공차|tolerance|deviation`, 'i');
/** 줄 단위로 볼 때: 오차 표시 + 뒤에 따로 적은 범위('100 mg, 범위 90~110'). 날짜(2026-12-01) 때문에 '-' 범위는 줄 단위로는 보지 않는다 */
const ROW_HOLD = new RegExp(`${TOLERANCE.source}|[~∼～〜]|범위|range`, 'i');
export const TOLERANCE_HOLD = '오차(±)가 붙은 값이라 넣지 않음. 확인한 값을 직접 입력';
const first_number = (t: string) => strip_thousands(t).match(/\d+(?:\.\d+)?/)?.[0];
/** 숫자 칸(무게 · 크기 · 수량)의 근거에 그 값의 오차가 적혔는가.
 *  12/9 PR #46 9차: '28 ± 2'에서 오차 2를 값으로 고름. 10차: 가운데 값 28만 골라도, 오차가 쉼표 · 괄호 뒤에 있어도 원문을 확인하기 전에는 넣지 않는다.
 *  ① 값의 숫자가 오차 기호 바로 앞이나 뒤 ② 근거에서 값의 숫자 뒤쪽에 오차 표시 ③ 오차 표시는 있는데 값의 숫자를 근거에서 못 찾음(단위를 바꾼 값 등) */
function tolerance_on_value(value: string, evidence: string): boolean {
  const text = strip_thousands(evidence);
  if (!ROW_HOLD.test(text)) return false;
  const v = first_number(value);
  if (!v) return true;
  const same = (n: string) => Number(n) === Number(v);
  if ([...text.matchAll(new RegExp(`(\\d+(?:\\.\\d+)?)\\s*[a-zA-Z%㎏가-힣]*\\s*[(（]?\\s*${SIGN}\\s*(\\d+(?:\\.\\d+)?)`, 'g'))].some((m) => same(m[1]) || same(m[2]))) return true;
  const at = [...text.matchAll(/(?<![\d.])\d+(?:\.\d+)?(?![\d.])/g)].find((m) => same(m[0]));
  return !at || ROW_HOLD.test(text.slice(at.index));
}
export const EXTRA_HOLD = '오차(10 ± 2) · 범위(10~20) · 조건(미만 등) · kg당으로 적힌 값이라 수치로 넣지 않음. 확인한 값을 영양성분 탭에서 직접 입력';
/** 추가 영양성분(칼슘 등) 근거에서 그 항목에 오차 · 범위 · 조건이 붙었는가 (12/9 PR #46 9차: '칼슘 100 ± 5 mg'의 5가 값이 됨).
 *  10차: ① 표 모양('칼슘 | 100 ± 5 mg')은 이름 칸에 숫자가 없으므로 숫자가 나오는 칸까지 본다
 *        ② 오차 표시는 그 항목부터 줄 끝까지 본다 ('칼슘 100 mg, 허용오차 ± 5%'처럼 쉼표 · 칸 뒤에 적힌 오차) */
export function extra_nutrient_hold(name: string, evidence: string): boolean {
  const text = strip_thousands(evidence);
  const at = text.toLowerCase().indexOf(name.trim().toLowerCase());
  const row = (at >= 0 ? text.slice(at) : text).split(/\r?\n/)[0];
  const cells = row.split(/[,;|\t]/);
  let own = cells[0];
  for (let n = 1; n < cells.length && !/\d/.test(at >= 0 ? own.slice(name.trim().length) : own); n++) own += ` ${cells[n]}`;
  return NUTRIENT_CONDITION.test(own) || OTHER_DENOMINATOR.test(own) || NUMBER_RANGE.test(own) || ROW_HOLD.test(row);
}

const words = (t: string) => strip_thousands(t).normalize('NFKC').toLowerCase().match(/\d+(?:\.\d+)?|[a-z가-힣]+/g) ?? [];
/** 줄에 근거의 낱말 · 숫자가 같은 순서로 다 들어 있는가 ('칼슘 100 mg' ⊂ '칼슘 100 ± 5 mg': AI가 사이의 오차를 빼고 적은 근거) */
function covers(line: string, evidence: string): boolean {
  const need = words(evidence);
  let k = 0;
  for (const w of words(line)) if (k < need.length && w === need[k]) k++;
  return need.length > 0 && k === need.length;
}
/** AI가 근거를 값 앞부분만 잘라 적으면('나트륨 10 mg ± 2'에서 '나트륨 10 mg') 오차 · 조건 표시가 검사에서 빠진다.
 *  자료에서 그 근거가 든 줄을 찾아, 줄 전체로 보면 보류해야 하는 값이면 근거를 줄 전체로 바꾼다 (보류 검사는 근거를 본다).
 *  10차: 숫자 칸(팔레트 상자 수 · 무게 · 크기)도 같이 본다 ('28 ± 2 CTN'에서 근거를 '2 CTN'으로 잘라 적음).
 *        근거가 줄에 글자 그대로 없어도 낱말 · 숫자가 같은 순서로 있으면 그 줄로 본다. 근거가 비었으면 값의 숫자에 오차 기호가 붙은 줄을 찾는다 */
export function widen_nutrition_evidence(changes: Change[], materials: string[]): Change[] {
  const lines = [...new Set(materials.flatMap((m) => m.split(/\r?\n/)).map((l) => l.trim()).filter(Boolean))];
  return changes.map((change) => {
    const ev = change.evidence?.trim() ?? '';
    const key = /^component:[^:]+:nutrition\.([a-z_]+)$/.exec(change.key)?.[1] as keyof Nutrition | undefined;
    const numeric = !key && !change.extra_nutrient && NUMERIC_FIELDS.has(field_of(change));
    if (change.value == null || (!key && !change.extra_nutrient && !numeric)) return change;
    const held = (text: string) => change.extra_nutrient ? extra_nutrient_hold(change.extra_nutrient.name, text)
      : key ? ['cond', 'unit'].includes(component_nutrient_block(key, change.value!, text) ?? '')
      : tolerance_on_value(change.value!, text);
    if (ev && held(ev)) return change;
    // 근거가 글자 그대로 든 줄이 있으면 그 줄만 본다. 없으면 낱말 · 숫자가 같은 순서로 든 줄.
    // 영양성분 근거에는 성분 이름이 들어 있어 그 줄 가운데 하나라도 보류할 줄이면 보류한다. 숫자 칸 근거는 숫자뿐일 수 있어('16')
    // 우연히 같은 숫자가 든 다른 줄('두께 16 ± 1 mm') 때문에 막지 않게, 근거가 든 줄이 모두 보류할 줄일 때만 보류한다
    const exact = ev ? lines.filter((l) => l.includes(ev)) : [];
    const near = !ev ? [] : exact.length ? exact : lines.filter((l) => covers(l, ev));
    const number = numeric && !ev ? first_number(change.value!) : undefined;
    const line = ev ? (numeric ? (near.length > 0 && near.every(held) ? near[0] : undefined) : near.find(held))
      : number ? lines.find((l) => new RegExp(`(?<![\\d.])${number.replace('.', '\\.')}(?![\\d.])`).test(strip_thousands(l)) && held(l)) : undefined;
    return line ? { ...change, evidence: line.slice(0, 200) } : change;
  });
}

export function import_value_issue(change: Change): string | undefined {
  // 사진에서 못 읽은 글자 표시가 값에 들어가면 그 값은 쓸 수 없다 (12/8 PR #42 리뷰: '[판독 불가]'가 제조원으로 선택됨)
  if (change.value != null && /판독\s*불가/.test(change.value)) return '사진에서 읽지 못한 글자 포함. 원본 확인 후 직접 입력.';
  // 12/8 2차 리뷰: '토핑 [판독 불가]'가 새 구성품 이름으로 만들어짐 → 이름(칸 키 · 묶음 이름)에 있어도 막는다
  if (/판독\s*불가/.test(change.key) || /판독\s*불가/.test(change.scope)) return '구성품 이름에 사진에서 읽지 못한 글자 포함. 원본 확인 후 구성품 탭에서 직접 입력.';
  if (change.material_nutrition_bases?.length === 0) return '자료 원문에서 100g당 · 100mL당 기준 확인 불가.';
  if ((change.material_nutrition_bases?.length ?? 0) > 1) return '자료에 100g당과 100mL당 기준이 섞여 수치 적용 불가.';
  if (change.extra_nutrient && extra_nutrient_hold(change.extra_nutrient.name, change.evidence ?? '')) return EXTRA_HOLD;
  // 9차: 숫자 칸(무게 · 크기 · 수량)도 오차가 붙은 값은 넣지 않는다 ('28 ± 2 CTN'에서 2가 상자 수로 읽힘). 10차: 가운데 값 28만 골라도 근거에 오차가 있으면 같다
  if (change.value != null && NUMERIC_FIELDS.has(field_of(change)) && (TOLERANCE.test(change.value) || tolerance_on_value(change.value, change.evidence ?? ''))) return TOLERANCE_HOLD;
  if (change.value === null || !change.key.startsWith('product:')) return;
  const field = field_of(change);
  // 12/8 채채: 영문 주의 문구 칸에 한글 주의 문구가 들어감 → 영문 칸(영문 제품명 · 조리방법 · 주의 문구)에 한글이 섞이면 넣지 않는다
  if (ENGLISH_FIELDS.has(field) && /[가-힣]/.test(change.value)) return '영문 칸인데 한글 문구. 영문 라벨 자료에서 읽거나 직접 입력';
  if (field === 'label_nutrition' && !Object.values(parse_label_nutrition(change.value).values).some(Boolean)) {
    return '표시 영양 수치를 읽을 수 없거나 기준이 섞여 있습니다. 기준 하나의 영양표를 선택해 주세요. (미만 · 범위 · 소수 쉼표로 적힌 값은 직접 입력)';
  }
  // CTN 크기 뒤에 붙은 골 종류 같은 괄호 설명(예: "(AB골)")은 치수 검사에서 뺀다
  const raw = field === 'ctn_size' ? change.value.trim().replace(/\s*\([^)]*\)\s*$/, '') : change.value.trim();
  if (field === 'ctn_size' && !dimension.test(raw)) return '외박스 가로·세로·높이 세 값 모두 확인 필요.';
  if (field === 'ctn_size' && raw.split(/[×xX*]/).some((part) => Number.parseFloat(part.replace(/,/g, '')) <= 0)) return '외박스 세 치수는 모두 0보다 커야 함.';
  if (field === 'hs6' && !normalize_hs6(raw)) return 'HS는 숫자 6자리로 입력해 주세요. 예: 190230 또는 1902.30';
  if (field === 'pallet_ctn_count' && pallet_carton_count(raw) === null) return '팔레트에 적재하는 상자 수를 확인해 주세요. 예: 40 CTN';
  if (field === 'hsk10' && (!/^\d+(?:[.-]\d+)*$/.test(raw) || raw.replace(/\D/g, '').length !== 10)) return 'HSK는 숫자 10자리';
  // 12/8 채채: '1,760 g'처럼 천 단위 쉼표 · g 단위도 읽고 kg으로 바꾼다
  if ((field === 'ctn_net_kg' || field === 'ctn_gross_kg' || field === 'unit_gross_g') && weight_value(raw, field === 'unit_gross_g' ? 'g' : 'kg') === null) {
    return '무게를 읽을 수 없음. 숫자 하나와 kg · g 단위로 입력 (예: 1.76 kg, 1,760 g)';
  }
  // 12/8 채채: '실온 보관'이 보관 조건으로 들어가 저장이 DB 검사에서 실패함 → 상온 · 냉장 · 냉동으로 바꿀 수 없으면 넣지 않음
  if (field === 'storage_condition' && !storage_condition_of(raw)) return '보관 조건은 상온 · 냉장 · 냉동 중 하나. 자료 문구는 보관 방법 칸에';
  const currency_prefix = field === 'unit_price' ? '(?:(?:USD|EUR|SGD|KRW)\\s+)?' : '';
  if (Object.hasOwn(numeric_units, field) && !new RegExp(`^${currency_prefix}${decimal}\\s*${numeric_units[field]}$`, 'i').test(raw)) {
    return '숫자로 읽을 수 없음. 소수점은 점(.) 사용';
  }
}

/** 검사할 때만 복사본에 채워 선택한 값 사이의 관계와 현재 값과의 관계를 함께 확인한다. */
export function validate_import_selection(form: ProductForm, groups: Change[][]) {
  const blocked = new Map<Change, string>();
  for (const change of groups.flat()) {
    const issue = import_value_issue(change);
    if (issue) blocked.set(change, issue);
  }
  const selected_by_key = new Map<string, Change[]>();
  for (const group of groups) {
    for (const change of group) {
      if (blocked.has(change)) continue;
      const same_field = selected_by_key.get(change.key) ?? [];
      same_field.push(change);
      selected_by_key.set(change.key, same_field);
    }
  }
  for (const changes of selected_by_key.values()) {
    if (new Set(changes.map(comparable_change_value)).size <= 1) continue;
    for (const change of changes) blocked.set(change, PICK_ONE);
  }
  let accepted = groups.map((group) => group.filter((change) => !blocked.has(change)));
  // 한 값을 제외하면 기존 값으로 돌아가므로 남은 값도 다시 검사한다.
  while (true) {
    const draft = structuredClone(form);
    const nutrition_issues = apply_all(draft, accepted.flat());
    const issues = export_issues(draft.exp);
    const candidates = accepted.flat().filter((change) => change.value !== null && change.key.startsWith('product:'));
    let removed = nutrition_issues.size > 0;
    for (const [change, issue] of nutrition_issues) blocked.set(change, issue);
    for (const change of candidates) {
      const field = field_of(change);
      const issue = issues[field]
        ?? (field === 'ctn_size' ? issues.ctn_l_cm ?? issues.ctn_w_cm ?? issues.ctn_h_cm : undefined)
        ?? (field === 'ctn_net_kg' && !candidates.some((item) => field_of(item) === 'ctn_gross_kg')
          && draft.exp.ctn_gross_kg === form.exp.ctn_gross_kg && !export_issues({ ...draft.exp, ctn_net_kg: '' }).ctn_gross_kg
          ? issues.ctn_gross_kg : undefined)
        ?? (field === 'hs6' && !candidates.some((item) => field_of(item) === 'hsk10') && !issues.hs6 && !export_issues(form.exp).hsk10 ? issues.hsk10 : undefined);
      if (issue) { blocked.set(change, issue); removed = true; }
    }
    if (!removed) return { accepted, blocked };
    accepted = accepted.map((group) => group.filter((change) => !blocked.has(change)));
  }
}
