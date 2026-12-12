import { apply_all } from './apply_changes';
import type { Change } from './change';
import { NUMBER_RANGE, NUTRIENT_CONDITION, OTHER_DENOMINATOR, component_nutrient_block, export_issues, parse_label_nutrition, storage_condition_of, strip_thousands, type ProductForm } from './form';
import type { Nutrition } from '@/features/products/types';
import { UNITS_PER_CTN_SUFFIX, comparable_change_value } from './holds';
import { normalize_hs6 } from './hs_format';
import { pallet_carton_count, weight_value } from './packaging_values';

const field_of = (change: Change) => change.key.split(':')[2];
/** 못 읽은 자리 표시. 우리 판독기는 [판독 불가]만 쓰지만, 붙여 넣은 글 · 다른 도구의 표시도 값이 되지 않게 막는다 (12/12 PR #60 점검) */
export const UNREADABLE = /판독\s*(?:불가|불능|안\s*됨)|읽을\s*수\s*없|unreadable|illegible|\[\s*\?+\s*\]|[■□▯]{2,}|\?{3,}/i;
const ENGLISH_FIELDS = new Set(['name_en']);   // 12/11 채채: 주의 문구 · 조리방법은 한국어로도 받음 (칸 이름만 옛 이름 _en). 영문 제품명만 영문 칸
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
const ROW_HOLD = new RegExp(`${TOLERANCE.source}|[~∼～〜]|범위|\\brange\\b`, 'i');
export const TOLERANCE_HOLD = '오차(±)가 붙은 값이라 넣지 않음. 확인한 값을 직접 입력';
const first_number = (t: string) => strip_thousands(t).match(/\d+(?:\.\d+)?/)?.[0];
const NUM = '\\d+(?:\\.\\d+)?';
/** 어림 · 미정 · 변동을 뜻하는 말 (12/9 스스로 점검): '28 CTN쯤' · '28여 CTN' · '28 CTN 가량 · 전후 · 남짓 · 수준', 'roughly · circa · ca. · est.', '(예상) · (추정) · (잠정) · (예정) · (미확정) · (TBD)',
 *  '변동 가능 · 달라질 수 있음 · may vary · subject to change', '2 CTN 가감 · 증감 · plus or minus · give or take · 플러스 마이너스 · 위아래', '확인 필요', 숫자 뒤 물음표('28 CTN?'), 괄호 안 +2 · -2 */
const UNSURE = [
  '\\d\\s*[a-zA-Z%㎏가-힣]{0,6}\\s*(?:쯤|가량|전후|남짓|수준)', '\\d\\s*여(?![가-힣])', '\\d\\s*[a-zA-Z%㎏가-힣]{0,6}\\s*[?？]', '[(（]\\s*[+＋−－-]\\s*\\d',
  '예상|추정|잠정|예정|미확정|미정|변동|달라질|바뀔\\s*수|가감|증감|위아래|플러스\\s*마이너스|확인\\s*(?:필요|요망|중|바람)',
  '\\b(?:roughly|circa|ca\\.|est\\.?|estimated|tentative|provisional|tbd|tbc|may\\s+vary|varies|variable|subject\\s+to\\s+change|plus\\s+or\\s+minus|give\\s+or\\s+take|to\\s+be\\s+(?:confirmed|determined))(?![a-z])',
].join('|');
/** 숫자 칸에서 '정해진 값 하나가 아님'을 뜻하는 표시 (11차): 오차 · 범위(~) + 조건('30 CTN 이하') · 어림('약 30', '30 내외') · 숫자 사이 '-' · 'to' · '부터'('26-30', '26 to 30').
 *  날짜(2026-12-01) 때문에 '-'는 줄 전체가 아니라 값의 숫자에 바로 붙었을 때만 본다 (range_pair) */
const VALUE_HOLD = new RegExp(`${ROW_HOLD.source}|\\d\\s*[a-zA-Z%㎏가-힣]{0,6}\\s*(?:이상|이하|미만|초과|내외|안팎|정도)|(?<![가-힣])(?:약|대략)\\s*\\d|[<>≤≥＜＞]|\\b(?:approx(?:\\.|imately)?|about|around|between|at\\s+least|at\\s+most|(?:less|more|greater|fewer)\\s+than)\\b|${UNSURE}`, 'i');
const RANGE_PAIR = new RegExp(`(?<![\\d.])(${NUM})\\s*[a-zA-Z%㎏가-힣]{0,6}\\s*(?:[-–—→⇒↔]|\\bto\\b|\\bor\\b|\\bthr(?:u|ough)\\b|부터|에서|또는|혹은|내지|아니면)\\s*(${NUM})(?![\\d.])`, 'gi');
/** 쉼표 · 쌍반점 · 세로줄 · 탭으로 나눈 마디 (숫자 사이 쉼표는 나누지 않는다) */
const clauses_of = (line: string) => line.split(/(?<!\d),|,(?!\d)|[;|\t]/);
/** 숫자 칸(무게 · 크기 · 수량)의 근거에 그 값의 오차 · 범위가 적혔는가.
 *  12/9 PR #46 9차: '28 ± 2'에서 오차 2를 값으로 고름. 10차: 가운데 값 28만 골라도, 오차가 쉼표 · 괄호 뒤에 있어도 원문을 확인하기 전에는 넣지 않는다.
 *  11차: 10차 규칙은 '값의 숫자 뒤쪽'만 봐서 '28 CTN, 허용오차 2 CTN'의 2(오차라는 말이 앞에 있음)와 '26~30 CTN'의 30(범위 기호가 앞에 있음)이 값이 됐다.
 *  이제 값의 숫자가 든 마디(쉼표 · 세로줄로 나눈 조각)를 본다:
 *  ① 그 마디 안에 오차 · 범위 표시가 있으면(숫자 앞이든 뒤든) ② 같은 줄의 뒤쪽 마디에 있으면('28 CTN, 허용오차 2 CTN'의 28)
 *  ③ 값의 숫자가 '26-30' · '26 to 30'처럼 다른 숫자와 이어져 있으면 ④ 표시는 있는데 값의 숫자를 근거에서 못 찾으면(단위를 바꾼 값 등) 넣지 않는다.
 *  앞쪽 마디에만 있는 표시('G/W 3.58 ± 0.1 kg, N/W 1.76 kg'의 1.76)는 다른 값의 오차로 본다 */
/** 값의 숫자가 든 마디마다 hit을 묻는다. 값의 숫자를 근거에서 못 찾으면 undefined */
function on_value_clause(v: string, text: string, hit: (parts: string[], n: number) => boolean): boolean | undefined {
  let seen = false;
  for (const line of text.split(/\r?\n/)) {
    const parts = clauses_of(line);
    for (let n = 0; n < parts.length; n++) {
      if (![...parts[n].matchAll(/(?<![\d.])\d+(?:\.\d+)?(?![\d.])/g)].some((m) => Number(m[0]) === Number(v))) continue;
      seen = true;
      if (hit(parts, n)) return true;
    }
  }
  return seen ? false : undefined;
}
function tolerance_on_value(value: string, evidence: string): boolean {
  const text = strip_thousands(evidence);
  const paired = [...text.matchAll(RANGE_PAIR)];
  if (!VALUE_HOLD.test(text) && !paired.length) return false;
  const v = first_number(value);
  if (!v) return true;
  if (paired.some((m) => Number(m[1]) === Number(v) || Number(m[2]) === Number(v))) return true;
  return on_value_clause(v, text, (parts, n) => parts.slice(n).some((part) => VALUE_HOLD.test(part))) ?? VALUE_HOLD.test(text);
}
/** 한쪽 끝만 정한 값 (12/9 채채 결정, 11차 뒤): '최대 30 CTN' · 'max 30' · 'up to 30' · '30 CTN까지' · '30 CTN 이내' · '한도 30'.
 *  실제 값이 아니라 넘지 말아야 할 선이라서, 원문을 확인하기 전에는 넣지 않는다 ('3 min'의 min은 분이라 숫자 뒤에 붙은 min · max는 빼고 본다) */
const LIMIT_HOLD = /최대(?!한)|최소(?!한)|최고(?!급)|최저|상한|하한|한도|\d\s*[a-zA-Z%㎏가-힣]{0,6}\s*(?:까지|이내)|\b(?:maximum|minimum|up\s+to|limit(?:ed)?|not?\s+(?:more|less|fewer|greater)\s+than|not\s+(?:to\s+)?exceed(?:ing)?|or\s+(?:less|more|fewer))\b|\bmax\b|(?<!\d\s{0,2})\bmin\b/i;
export const PERIOD_HOLD = '범위(12~18개월)나 어림(약 12개월)으로 적힌 기한이라 넣지 않음. 확인한 기한을 직접 입력';
export const LIMIT_HOLD_REASON = '최대 · 최소 · 한도로 적힌 값이라 넣지 않음. 실제 값을 확인해 직접 입력';
const HEADER_LIMIT_NOTE = '표 머리에 최대 · 최소 칸';
/** 숫자 칸의 근거에서 그 값이 최대 · 최소 · 한도로 적혔는가.
 *  오차와 달리 값의 숫자가 든 마디와, 거기에 바로 붙은 숫자 없는 마디(칸 이름 · 비고)만 본다:
 *  '최대 적재 | 30 CTN'과 '30 CTN | 최대'는 보류, 'N/W 1.76 kg, 최대 4단'의 1.76과 '28 CTN, 최대 30 CTN'의 28은 그대로 */
function limit_on_value(value: string, evidence: string): boolean {
  const text = strip_thousands(evidence);
  if (text.includes(HEADER_LIMIT_NOTE)) return true;
  if (!LIMIT_HOLD.test(text)) return false;
  const v = first_number(value);
  if (!v) return true;
  return on_value_clause(v, text, (parts, n) => {
    let from = n; let to = n;
    while (from > 0 && !/\d/.test(parts[from - 1])) from--;
    while (to < parts.length - 1 && !/\d/.test(parts[to + 1])) to++;
    return LIMIT_HOLD.test(parts.slice(from, to + 1).join(' '));
  }) ?? true;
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

/** 값 줄 바로 다음 줄이 오차로 시작하는가 ('Cartons per pallet: 28 CTN' 다음 줄 '허용오차: 2 CTN') */
const NEXT_LINE_TOLERANCE = new RegExp(`^[(（\\[]?\\s*(?:(?:허용\\s*)?(?:오차|편차|공차)|tolerance|deviation|allowance|${SIGN})`, 'i');
/** 표 머리 줄에 오차 · 범위 칸이 있는가 ('항목 | 값 | 허용오차', '항목 | 최소 | 최대') */
const header_hold = (line: string) => /오차|편차|공차|tolerance|deviation|범위|\brange\b|[±∓]/i.test(line)
  || [[/최소|하한/, /최대|상한/], [/\bmin(?:imum)?\b/i, /\bmax(?:imum)?\b/i], [/\blower\b/i, /\bupper\b/i]].some(([lo, hi]) => lo.test(line) && hi.test(line));

/** 표 머리 줄에 최대 · 최소 칸이 하나만 있는가 ('항목 | 기준 | 최대'). 숫자가 든 줄은 값 줄이므로 머리로 보지 않는다 */
const limit_header = (line: string) => !/\d/.test(line) && LIMIT_HOLD.test(line);
const cells_of = (line: string) => line.split(/[|\t]/);
/** 최대 · 최소 칸이 있는 표에서 그 값이 그 칸에 적혔는가. 칸 수가 머리와 다르면 어느 칸인지 알 수 없으므로 그렇다고 본다 */
function under_limit_column(value: string, row: string, header: string): boolean {
  const v = first_number(value);
  const cells = cells_of(strip_thousands(row)); const heads = cells_of(header);
  if (!v || cells.length !== heads.length) return true;
  return cells.some((cell, n) => LIMIT_HOLD.test(heads[n]) && [...cell.matchAll(/(?<![\d.])\d+(?:\.\d+)?(?![\d.])/g)].some((m) => Number(m[0]) === Number(v)));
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
  const docs = materials.map((m) => m.split(/\r?\n/).map((l) => l.trim()).filter(Boolean));
  const seen_rows = new Set<string>();
  // 줄 + 그 줄의 앞뒤 사정 (11차): 바로 다음 줄이 '허용오차: 2 CTN'처럼 오차로 시작하거나, 표의 머리 줄에 오차 · 범위 칸이 있으면 줄에 붙여서 본다
  const rows = docs.flatMap((doc) => doc.map((text, at) => {
    const next = doc[at + 1] && NEXT_LINE_TOLERANCE.test(doc[at + 1]) ? doc[at + 1] : '';
    let header = ''; let limits = '';
    if (/[|\t]/.test(text)) for (let k = at - 1; k >= 0 && /[|\t]/.test(doc[k]); k--) { if (header_hold(doc[k])) header = doc[k]; else if (limit_header(doc[k])) limits = doc[k]; }
    return { text, limits, full: `${text}${next ? `, ${next}` : ''}${header ? ` (표 머리에 오차 · 범위 칸: ${header})` : ''}` };
  })).filter((r) => !seen_rows.has(`${r.full}\n${r.limits}`) && !!seen_rows.add(`${r.full}\n${r.limits}`));
  return changes.map((change) => {
    const ev = change.evidence?.trim() ?? '';
    const key = /^component:[^:]+:nutrition\.([a-z_]+)$/.exec(change.key)?.[1] as keyof Nutrition | undefined;
    const period = !key && !change.extra_nutrient && field_of(change) === 'date_period';
    const numeric = !key && !change.extra_nutrient && NUMERIC_FIELDS.has(field_of(change));
    if (change.value == null || (!key && !change.extra_nutrient && !numeric && !period)) return change;
    if (period) {
      // 근거를 잘라 적었으면('18개월') 그 글이 든 자료 줄에서 범위 · 어림을 찾는다
      if (ev && period_unsure(change.value, ev)) return change;
      const line = rows.find((r) => (ev ? r.text.includes(ev) || covers(r.text, ev) : r.text.includes(change.value!)) && period_unsure(change.value!, r.text));
      return line ? { ...change, evidence: line.text.slice(0, 300) } : change;
    }
    const held = (text: string) => change.extra_nutrient ? extra_nutrient_hold(change.extra_nutrient.name, text)
      : key ? ['cond', 'unit'].includes(component_nutrient_block(key, change.value!, text) ?? '')
      : tolerance_on_value(change.value!, text) || limit_on_value(change.value!, text);
    if (ev && held(ev)) return change;
    // 근거가 글자 그대로 든 줄이 있으면 그 줄만 본다. 없으면 낱말 · 숫자가 같은 순서로 든 줄. 그 가운데 하나라도 보류할 줄이면 보류한다.
    // 11차: 숫자 칸의 근거가 숫자뿐이거나('30') 비었으면, 그 숫자가 따로 떨어진 숫자로 든 줄을 모두 본다
    // (전에는 글자가 든 줄을 모두 모아 '전부 보류일 때만' 보류해서, '2026-12-01'처럼 같은 숫자가 든 다른 줄이 하나만 있어도 오차 값이 통과했다).
    // 어느 줄의 값인지 알 수 없으면 넣지 않는 쪽으로 둔다 ('두께 16 ± 1 mm'와 '입수: 16'이 같이 있고 근거가 '16'뿐이면 보류 → 직접 입력)
    const bare = numeric && !/[a-zA-Z가-힣]/.test(ev);
    const number = bare ? first_number(ev || change.value!) : undefined;
    const token = number ? new RegExp(`(?<![\\d.])${number.replace('.', '\\.')}(?![\\d.])`) : undefined;
    const exact = !bare && ev ? rows.filter((r) => r.text.includes(ev)) : [];
    const near = bare ? (token ? rows.filter((r) => token.test(strip_thousands(r.text))) : [])
      : !ev ? [] : exact.length ? exact : rows.filter((r) => covers(r.text, ev));
    const row = near.find((r) => held(r.full));
    // 아주 긴 줄은 앞 300자만 근거로 남긴다. 다만 잘린 글로는 보류 검사에 안 걸리면(오차 표시가 뒤쪽에 있음) 줄 전체를 남긴다
    if (row) return { ...change, evidence: held(row.full.slice(0, 300)) ? row.full.slice(0, 300) : row.full };
    // 표 머리에 최대 · 최소 칸이 있고 값이 그 칸에 적혔으면 보류 (같은 줄의 '기준' 칸 값은 그대로 쓴다)
    const limited = numeric ? near.find((r) => r.limits && under_limit_column(change.value!, r.text, r.limits)) : undefined;
    return limited ? { ...change, evidence: `${limited.text} (${HEADER_LIMIT_NOTE}: ${limited.limits})` } : change;
  });
}

/** 소비기한(기간 글)에서 그 숫자가 범위의 한쪽 끝이거나 어림인가 (12/9 스스로 점검: '소비기한: 12~18개월'의 18개월, '약 12개월'의 12개월이 확정 값으로 들어감).
 *  '-18℃ 이하 보관 시 12개월'처럼 다른 숫자에 붙은 조건이 흔해서, 숫자 칸과 달리 그 숫자에 바로 붙은 표시만 본다. 날짜(2027-12-01)는 범위로 보지 않는다 */
function period_unsure(value: string, evidence: string): boolean {
  const text = strip_thousands(evidence).replace(/\d{2,4}\s*[-./년]\s*\d{1,2}\s*[-./월]\s*\d{1,2}\s*일?/g, ' ');
  const numbers = [...strip_thousands(value).replace(/\d{2,4}\s*[-./년]\s*\d{1,2}\s*[-./월]\s*\d{1,2}\s*일?/g, ' ').matchAll(/\d+(?:\.\d+)?/g)].map((m) => m[0]);
  if (/\d\s*[a-zA-Z가-힣]{0,4}\s*[~∼～〜]\s*\d/.test(value)) return true;
  return numbers.some((v) => {
    const n = v.replace('.', '\\.');
    const unit = '\\s*[a-zA-Z가-힣]{0,6}\\s*';
    return new RegExp(`(?<![\\d.])${n}${unit}(?:[~∼～〜→]|[-–—]|\\bto\\b|\\bor\\b|부터|에서|또는|혹은|내지)\\s*\\d|\\d${unit}(?:[~∼～〜→]|[-–—]|\\bto\\b|\\bor\\b|부터|에서|또는|혹은|내지)\\s*${n}(?![\\d.])`, 'i').test(text)
      || new RegExp(`(?:(?<![가-힣])(?:약|대략)|\\b(?:approx(?:\\.|imately)?|about|around|roughly|circa))\\s*${n}(?![\\d.])|(?<![\\d.])${n}${unit}(?:내외|안팎|정도|쯤|가량|전후|남짓|[?？]|\\s*[(（]\\s*(?:예상|추정|잠정|예정|미확정|미정|tbd))`, 'i').test(text);
  });
}

/** 따로 적힌 오차 · 범위 줄: 표시 앞에 숫자가 없는 줄 ('허용오차: 2 CTN', '※ 수량은 ±2 CTN 오차가 있을 수 있음', 표 머리 '항목 | 허용오차').
 *  '28 CTN ± 2'처럼 숫자 뒤에 붙은 오차는 그 숫자의 것이므로 여기서 보지 않는다 (그 값은 위 검사가 보류한다) */
const FAR_WORD = new RegExp(`${SIGN}|오차|편차|공차|tolerance|deviation|allowance`, 'i');
const FAR_RANGE = /범위|\brange\b/i;
const LIST_HEAD = /^\s*(?:[(（\[]?\d{1,2}[.)）\]](?!\d)|[①-⑳※*·•▶■□○●-])+\s*/;
const KIND_UNIT = {
  count: /\d\s*(?:CTN|cartons?|상자|박스|box(?:es)?|EA\b|개(?!월)|팩|pcs|packs?)/i,
  amount: /\d\s*(?:kg|㎏|mg|g\b|ml|l\b|그램|킬로)/i,
  length: /\d\s*(?:mm|cm|㎜|㎝|m\b|밀리|센티)/i,
};
const FIELD_KIND: Record<string, keyof typeof KIND_UNIT> = {
  pallet_ctn_count: 'count', units_per_ctn: 'count',
  ctn_net_kg: 'amount', ctn_gross_kg: 'amount', unit_gross_g: 'amount', unit_weight_g: 'amount', net_content_value: 'amount', amount: 'amount',
  pack_size: 'length', label_size: 'length', outer_label_size: 'length', ctn_size: 'length',
};
/** 그 줄의 오차가 어떤 종류의 값에 대한 것인가. 단위가 적혀 있으면 그 종류만('2 CTN' → 수량), %나 단위가 없으면 모두, 온도 · 기간처럼 숫자 칸과 상관없는 단위뿐이면 없음 */
function far_kinds(line: string): Set<string> | 'all' | null {
  const body = line.replace(LIST_HEAD, '');
  const word = FAR_WORD.exec(body); const range = FAR_RANGE.exec(body);
  const table_head = /[|\t]/.test(body) && !/\d/.test(body);
  // '적용 범위: 전 제품'처럼 숫자 없는 '범위'는 오차가 아니다 (표 머리의 범위 칸은 본다)
  const mark = word ?? (range && (table_head || /\d/.test(body.slice(range.index))) ? range : null);
  if (!mark || /\d/.test(body.slice(0, mark.index))) return null;
  const rest = body.slice(mark.index);
  if (/^\S*\s*[:：]?\s*(?:없음|해당\s*없음|none|n\/a|not\s+applicable)/i.test(rest)) return null;
  const kinds = new Set(Object.entries(KIND_UNIT).filter(([, unit]) => unit.test(rest)).map(([kind]) => kind));
  if (/\d\s*%/.test(rest) || !/\d/.test(rest)) return 'all';
  if (kinds.size) return kinds;
  return /\d\s*(?:℃|°|도(?![가-힣])|개월|일(?![가-힣])|시간|분(?![가-힣])|년|months?|days?|hours?|years?)/i.test(rest) ? null : 'all';
}
/** 값의 줄 · 다음 줄 · 표 머리가 아닌 곳에 따로 적힌 오차 · 범위가 있을 때의 안내 (12/9 채채 결정, 11차 뒤).
 *  두 줄 넘게 떨어졌거나 다른 표에 있는 오차는 어느 값의 것인지 코드로 알 수 없다. 그래서 값을 막지는 않고,
 *  보류되지 않은 숫자 칸 값(수량 · 무게 · 크기) 가운데 그 오차의 단위와 종류가 맞는 값을 짚어 원문 확인을 부탁한다.
 *  이미 보류된 값의 근거에 든 오차 줄(바로 다음 줄에 적혀 그 값에 붙은 것)은 다시 알리지 않는다 */
export function far_tolerance_warning(changes: Change[], materials: string[]): string | undefined {
  const numeric = changes.filter((c) => c.value != null && !c.extra_nutrient && c.key.split(':').length === 3 && NUMERIC_FIELDS.has(field_of(c)));
  const open = numeric.filter((c) => !import_value_issue(c));
  if (!open.length) return;
  const claimed = numeric.filter((c) => import_value_issue(c)).map((c) => c.evidence ?? '');
  const lines = [...new Set(materials.flatMap((m) => m.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)))];
  const far = lines.flatMap((line) => {
    const kinds = far_kinds(line);
    return kinds && !claimed.some((ev) => ev.includes(line)) ? [{ line, kinds }] : [];
  });
  const hit = open.filter((c) => far.some((f) => f.kinds === 'all' || f.kinds.has(FIELD_KIND[field_of(c)] ?? '')));
  if (!hit.length) return;
  const quote = far.filter((f) => hit.some((c) => f.kinds === 'all' || f.kinds.has(FIELD_KIND[field_of(c)] ?? ''))).slice(0, 2).map((f) => `"${f.line.length > 60 ? `${f.line.slice(0, 60)}…` : f.line}"`).join(', ');
  return `자료에 오차 · 범위가 따로 적혀 있음: ${quote}. ${[...new Set(hit.map((c) => `${c.label} ${c.value}`))].join(', ')} 값에 해당하는지 원문 확인.`;
}

export function import_value_issue(change: Change): string | undefined {
  // 사진에서 못 읽은 글자 표시가 값에 들어가면 그 값은 쓸 수 없다 (12/8 PR #42 리뷰: '[판독 불가]'가 제조원으로 선택됨)
  if (change.value != null && UNREADABLE.test(change.value)) return '사진에서 읽지 못한 글자 포함. 원본 확인 후 직접 입력.';
  // 12/8 2차 리뷰: '토핑 [판독 불가]'가 새 구성품 이름으로 만들어짐 → 이름(칸 키 · 묶음 이름)에 있어도 막는다
  if (/판독\s*불가/.test(change.key) || /판독\s*불가/.test(change.scope)) return '구성품 이름에 사진에서 읽지 못한 글자 포함. 원본 확인 후 구성품 탭에서 직접 입력.';
  if (change.material_nutrition_bases?.length === 0) return '자료 원문에서 100g당 · 100mL당 기준 확인 불가.';
  if ((change.material_nutrition_bases?.length ?? 0) > 1) return '자료에 100g당과 100mL당 기준이 섞여 수치 적용 불가.';
  if (change.extra_nutrient && extra_nutrient_hold(change.extra_nutrient.name, change.evidence ?? '')) return EXTRA_HOLD;
  // 9차: 숫자 칸(무게 · 크기 · 수량)도 오차가 붙은 값은 넣지 않는다 ('28 ± 2 CTN'에서 2가 상자 수로 읽힘). 10차: 가운데 값 28만 골라도 근거에 오차가 있으면 같다
  if (change.value != null && NUMERIC_FIELDS.has(field_of(change)) && (TOLERANCE.test(change.value) || tolerance_on_value(change.value, change.evidence ?? ''))) return TOLERANCE_HOLD;
  if (change.value != null && field_of(change) === 'date_period' && period_unsure(change.value, change.evidence ?? '')) return PERIOD_HOLD;
  // 12/9 채채 결정: '최대 30 CTN'처럼 한쪽 끝만 적힌 값도 넣지 않는다
  if (change.value != null && NUMERIC_FIELDS.has(field_of(change)) && (LIMIT_HOLD.test(change.value) || limit_on_value(change.value, change.evidence ?? ''))) return LIMIT_HOLD_REASON;
  if (change.value === null || !change.key.startsWith('product:')) return;
  const field = field_of(change);
  // 12/8 채채: 영문 주의 문구 칸에 한글 주의 문구가 들어감 → 영문 칸(영문 제품명 · 조리방법 · 주의 문구)에 한글이 섞이면 넣지 않는다
  if (ENGLISH_FIELDS.has(field) && /[가-힣]/.test(change.value)) return '영문 칸인데 한글 문구. 영문 라벨 자료에서 읽거나 직접 입력';
  if (field === 'label_nutrition' && !Object.values(parse_label_nutrition(change.value).values).some(Boolean)) {
    return '표시 영양 수치를 읽을 수 없거나 기준이 섞여 있음. 기준 하나의 영양표를 선택 필요. (미만 · 범위 · 소수 쉼표로 적힌 값은 직접 입력)';
  }
  // CTN 크기 뒤에 붙은 골 종류 같은 괄호 설명(예: "(AB골)")은 치수 검사에서 뺀다
  const raw = field === 'ctn_size' ? change.value.trim().replace(/\s*\([^)]*\)\s*$/, '') : change.value.trim();
  if (field === 'ctn_size' && !dimension.test(raw)) return '외박스 가로·세로·높이 세 값 모두 확인 필요.';
  if (field === 'ctn_size' && raw.split(/[×xX*]/).some((part) => Number.parseFloat(part.replace(/,/g, '')) <= 0)) return '외박스 세 치수는 모두 0보다 커야 함.';
  if (field === 'hs6' && !normalize_hs6(raw)) return 'HS는 숫자 6자리로 입력 필요. 예: 190230 또는 1902.30';
  if (field === 'pallet_ctn_count' && pallet_carton_count(raw) === null) return '팔레트에 적재하는 상자 수를 확인 필요. 예: 40 CTN';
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
