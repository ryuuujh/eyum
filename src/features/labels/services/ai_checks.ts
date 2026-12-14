// 12/4 박진혁(PR #26 추가 수정 L~N): AI 번역 결과를 원문과 코드로 대조하는 검사(순수 함수, 추가 AI 호출 없음).
// - L: 온도 부호(영하·영상)·단위·이상/이하 의미.
// - M: 교차접촉(시설 사용·혼입 가능)과 직접 함유를 따로 검사. 알레르기 누락·임의 추가·해당 없음으로 변경.
// - N: 원재료별 등록 원산지 대조(누락·임의 추가·다른 국가·교환). 한국어·프랑스어·영어 국가명과 정상 동의 표현은 같은 나라로 본다.
// 문제 목록이 비면 통과. 문제가 있어도 문구를 고쳐 쓰지 않는다(호출한 쪽이 원문을 보존하고 확인 필요로 둔다).
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { allergen_alias_list } from './allergen_review.ts';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { local_names_by_group } from './allergen_terms.ts';

// ───── L: 온도 ─────
const temp_marker = /℃|℉|°|\d\s*도(?![가-힣])|degrees?|degrés?|celsius|fahrenheit|영하|영상|마이너스|below zero|sous zéro/i;
const below_zero = /^\s*(?:°\s*[CF]?|℃|degrees?|degrés?)?\s*(?:C\s*)?(?:below zero|en dessous de zéro|au-dessous de zéro|sous zéro)/i;
// 영하·마이너스·"-" 부호가 붙은 숫자(절댓값, 오름차순). 범위 표기(1-2, 0 – 4)의 하이픈은 부호로 보지 않는다.
function negative_numbers(text: string): number[] {
  const out: number[] = [];
  for (const m of text.matchAll(/\d+(?:[.,]\d+)?/g)) {
    const i = m.index ?? 0, before = text.slice(0, i), after = text.slice(i + m[0].length);
    const word = /(?:영하|마이너스|\bminus|\bnegative|\bnégatif|\bmoins)\s*$/i.test(before);
    const sign = /(?:^|[^0-9A-Za-z])[-−–‑]$/.test(before);
    const after_zero = below_zero.test(after);
    if (word || sign || after_zero) out.push(Number(m[0].replace(',', '.')));
  }
  return out.sort((a, b) => a - b);
}
const is_fahrenheit = (s: string) => /℉|°\s*F\b|fahrenheit/i.test(s);
// 이상/이하 방향. 원문은 한국어, 번역문은 프랑스어·영어 표현을 본다(영하의 "below zero"는 방향이 아니라 부호라 먼저 뺀다).
function source_direction(s: string): 'down' | 'up' | null {
  const down = /이하|미만/.test(s), up = /이상|초과/.test(s);
  return down && !up ? 'down' : up && !down ? 'up' : null;
}
function target_direction(s: string): 'down' | 'up' | null {
  const t = s.replace(/(?:below zero|en dessous de zéro|au-dessous de zéro|sous zéro)/gi, ' ')
    .replace(/\b(?:no|not) (?:more|higher|warmer) than\b|\bnot above\b|<=?|=</gi,' at most ')
    .replace(/\b(?:no|not) (?:less|lower|colder) than\b|\bnot below\b|>=?/gi,' at least ')
    .replace(/\b(?:less|lower|colder) than\b|moins de /gi,' below ')
    .replace(/\b(?:more|higher|warmer) than\b|plus de /gi,' above ');
  const down = /\b(?:or below|or less|or lower|and below|below|under|at most|maximum|max\.|not (?:more|higher|warmer) than|not (?:exceed|above))\b|ou moins|ou inférieure?|inférieure?|au plus|maximum|max\.|en dessous|au-dessous|≤/i.test(t);
  const up = /\b(?:or above|or higher|or more|and above|above|over|at least|minimum|not (?:less|lower|colder) than)\b|ou plus|ou supérieure?|supérieure?|au moins|minimum|au-dessus|≥/i.test(t);
  return down && !up ? 'down' : up && !down ? 'up' : null;
}
// 2026-12-13(담당자): 방향이 같아도 경계값 포함 여부가 바뀌면 뜻이 달라진다 — 실제 OpenAI가 "-18℃ 이하"를 "below -18℃"(-18℃ 제외, 미만)로 옮긴 사례.
// 원문: 이하·이상 = 경계값 포함, 미만·초과 = 경계값 제외. 번역문: or below·or less·at most·≤·ou moins·au plus·inférieure ou égale 등 = 포함,
// below·under·less than·above·over·more than·<·>·en dessous de·au-dessous de·inférieure à·moins de 등 = 제외.
// 원문이 모두 포함(또는 모두 제외)인데 번역문에 반대 쪽 표현이 있으면 확인 필요로 둔다. 원문에 두 종류가 섞여 있으면 판정하지 않는다.
const inclusive_target = /\b(?:or below|or less|or lower|and below|or above|or more|or higher|and above|at most|at least|no (?:more|less|higher|lower|warmer|colder) than|not (?:more|less|higher|lower|warmer|colder) than|not (?:exceeding|exceed|above|below))\b|\bmaximum\b|\bminimum\b|\bmax\.?(?=\s|$)|\bmin\.?(?=\s|$)|≤|≥|=<|<=|>=|ou moins|ou plus|ou inférieure?s?|ou supérieure?s?|au plus|au moins|au maximum|au minimum|inférieure?s? ou égale?s?|supérieure?s? ou égale?s?|ne dépassant pas|sans dépasser/gi;
const exclusive_target = /\b(?:below|under|less than|lower than|colder than|above|over|more than|higher than|warmer than)\b|[<>]|en dessous de|au-dessous de|au-dessus de|inférieure?s? à|supérieure?s? à|moins de|plus de/gi;
export function boundary_problems(source: string, target: string): string[] {
  const original=source.replace(/(?:below zero|en dessous de zéro|au-dessous de zéro|sous zéro)/gi,' ');
  const si = (source.match(/이하|이상/g) ?? []).length + (original.match(inclusive_target)??[]).length;
  const se = (source.match(/미만|초과/g) ?? []).length + (original.replace(inclusive_target,' ').match(exclusive_target)??[]).length;
  if (!si === !se) return [];
  // 영하를 뜻하는 below zero 등은 경계가 아니라 부호다. 포함 표현을 먼저 지워야 "inférieure ou égale"의 "inférieure"가 제외로 세지지 않는다.
  const t = target.replace(/(?:below zero|en dessous de zéro|au-dessous de zéro|sous zéro)/gi, ' ');
  const ti = (t.match(inclusive_target) ?? []).length, te = (t.replace(inclusive_target, ' ').match(exclusive_target) ?? []).length;
  if (si && te) return ['이하·이상(경계값 포함)이 미만·초과(경계값 제외)처럼 번역됨 — 예: "-18℃ 이하"는 "at or below -18℃"·"à -18 °C ou moins"'];
  if (se && ti) return ['미만·초과(경계값 제외)가 이하·이상(경계값 포함)처럼 번역됨'];
  return [];
}
export function temperature_problems(source: string, target: string): string[] {
  const out: string[] = [];
  if (temp_marker.test(source) || temp_marker.test(target)) {
    if (JSON.stringify(negative_numbers(source)) !== JSON.stringify(negative_numbers(target))) out.push('온도 부호 변경(영하·영상)');
    if (is_fahrenheit(source) !== is_fahrenheit(target)) out.push('온도 단위 변경');
    const sd = source_direction(source) ?? target_direction(source), td = target_direction(target);
    if (sd !== td) out.push(sd && td ? '이상·이하 의미 변경' : sd ? '이상·이하 의미 누락' : '원문에 없는 이상·이하 추가');
    else if (sd) out.push(...boundary_problems(source, target));
  }
  // 12/7(S): 숫자·부호 집합이 같아도 "냉장 2°C·냉동 −18°C"가 서로 바뀌면 의미가 달라진다. 보관 조건 낱말과 온도의 짝을 따로 대조한다.
  out.push(...storage_condition_problems(source, target));
  return out;
}

// ───── S: 보관 조건(냉동·냉장·실온)과 온도의 대응 ─────
type Condition = 'frozen' | 'chilled' | 'ambient';
export const condition_source: [Condition, RegExp][] = [['frozen', /냉동/g], ['chilled', /냉장/g], ['ambient', /실온|상온/g]];
export const condition_target: [Condition, RegExp][] = [
  ['frozen', /frozen|freez|congel|congél|surgel|surgélat/gi],
  ['chilled', /refrigerat|réfrigér|chilled|fridge|frigo/gi],
  ['ambient', /room temperature|ambient|température ambiante|temperature ambiante/gi],
];
// 온도 표현: [영하·마이너스·- 부호] 숫자 [~ [부호] 숫자] + 단위(°C·℃·℉·도·degrees·degrés). 범위(0~5℃)는 한 덩어리로 본다.
const sign_word = '(?:영하|마이너스|minus|moins|[-−–‑])';
const temperature_token = new RegExp(`(${sign_word}\\s*)?(\\d+(?:[.,]\\d+)?)(?:\\s*[~∼–-]\\s*(${sign_word}\\s*)?(\\d+(?:[.,]\\d+)?))?\\s*(?:°\\s*[CcFf]?|℃|℉|도(?![가-힣])|degrees?|degrés?)`, 'giu');
function conditions_of(text: string, table: [Condition, RegExp][]): { cond: Condition; pos: number; end: number }[] {
  return table.flatMap(([cond, re]) => [...text.matchAll(re)].map(m => ({ cond, pos: m.index ?? 0, end: (m.index ?? 0) + m[0].length }))).sort((a, b) => a.pos - b.pos);
}
export function temperature_values(text: string): { value: string; pos: number; end: number }[] {
  return [...text.matchAll(temperature_token)].map(m => {
    const num = (n: string, signed: boolean) => `${signed ? '-' : ''}${Number(n.replace(',', '.'))}`;
    const first = num(m[2], Boolean(m[1]?.trim()));
    return { value: m[4] ? `${first}~${num(m[4], Boolean(m[3]?.trim()))}` : first, pos: m.index ?? 0, end: (m.index ?? 0) + m[0].length };
  });
}
// 각 온도를 보관 조건 낱말에 붙인다. 쉼표·세미콜론·슬래시·가운뎃점·마침표(소수점 제외)로 나눈 같은 절 안의 낱말을 먼저 쓰고,
// 같은 절에 없으면 가장 가까운 낱말(낱말 끝~온도 시작, 또는 온도 끝~낱말 시작 사이 글자 수, 같으면 앞 낱말)을 쓴다.
// 짝 목록은 "조건:온도:방향"을 정렬한 값이다. 방향(이하 le·이상 ge·그 밖 eq)은 온도 바로 뒤(번역문은 앞 14자도)의 표현에서 읽는다.
const clause_break = /[,;/·\n]|\.(?!\d)/g;
const source_le = /이하|미만/, source_ge = /이상|초과/;
const target_le = /or below|or less|or lower|and below|\bbelow\b|\bunder\b|at most|maximum|\bmax\b|up to|not (?:more|higher|warmer) than|ou moins|ou inférieure?|inférieure?|au plus|en dessous|au-dessous|≤/i;
const target_ge = /or above|or higher|or more|and above|\babove\b|\bover\b|at least|minimum|not (?:less|lower|colder) than|ou plus|ou supérieure?|supérieure?|au moins|au-dessus|≥/i;
function token_direction(text: string, t: { pos: number; end: number }, tokens: { pos: number }[], is_source: boolean): 'le' | 'ge' | 'eq' {
  const next = Math.min(t.end + 24, ...tokens.filter(o => o.pos >= t.end).map(o => o.pos), ...[...text.slice(t.end).matchAll(clause_break)].slice(0, 1).map(m => t.end + (m.index ?? 0)));
  const after = text.slice(t.end, next), before = is_source ? '' : text.slice(Math.max(0, t.pos - 14), t.pos);
  const [le, ge] = is_source ? [source_le.test(after), source_ge.test(after)] : [target_le.test(before + ' ' + after), target_ge.test(before + ' ' + after)];
  return le && !ge ? 'le' : ge && !le ? 'ge' : 'eq';
}
export function condition_pairs(text: string, table: [Condition, RegExp][]): string[] {
  const conds = conditions_of(text, table);
  const breaks = [...text.matchAll(clause_break)].map(m => m.index ?? 0);
  const clause = (pos: number) => breaks.filter(b => b < pos).length;
  const tokens = temperature_values(text);
  const is_source = table === condition_source;
  return tokens.map(t => {
    const gap = (c: { pos: number; end: number }) => c.end <= t.pos ? t.pos - c.end : c.pos >= t.end ? c.pos - t.end : 0;
    const nearest = (list: typeof conds) => list.reduce((best, c) => gap(c) < gap(best) ? c : best);
    const same = conds.filter(c => clause(c.pos) === clause(t.pos));
    const near = same.length ? nearest(same) : conds.length ? nearest(conds) : null;
    return `${near?.cond ?? 'none'}:${t.value}:${token_direction(text, t, tokens, is_source)}`;
  }).sort();
}
// 조건 낱말이 번역문에서 빠져도 되는 경우는 "원문 조건이 하나뿐이고, 그 조건에 어울리는 온도 값이 그대로일 때"뿐이다(냉장 0~4℃ → entre 0 et 4 °C).
// 조건이 둘 이상이거나 온도가 조건과 어울리지 않으면(냉동 2°C 등) 낱말 누락을 허용하지 않는다. 어울리는 범위는 자체 기준(냉장 0~10℃·냉동 −5℃ 이하·실온 10~30℃)이며 법령 기준이 아니다.
const plausible_range: Record<Condition, (n: number) => boolean> = { chilled: n => n >= 0 && n <= 10, frozen: n => n <= -5, ambient: n => n >= 10 && n <= 30 };
// 글 속 숫자 전체(부호 제외). "0~4℃" ↔ "entre 0 et 4 °C"처럼 범위 표기가 달라도 같은 값으로 본다. 부호는 temperature_problems의 부호 검사가 따로 본다.
function plain_numbers(text: string): number[] {
  return (text.match(/\d+(?:[.,]\d+)?/g) ?? []).map(n => Number(n.replace(',', '.')));
}
function numbers_of(text: string): number[] {
  return temperature_values(text).flatMap(v => v.value.split('~').map(Number));
}
// 번역문에 원문에 없던 보관 조건이 생기면 항상 문제. 조건 낱말이 있으면 낱말-온도-이상·이하 짝이 원문과 같은지 대조한다(냉장 2°C·냉동 −18°C가 바뀐 경우, 이하↔이상이 바뀐 경우).
export function storage_condition_problems(source: string, target: string): string[] {
  const table = /[가-힣]/.test(source) ? condition_source : condition_target;
  const src = new Set(conditions_of(source, table).map(c => c.cond));
  if (!src.size) return [];
  const tgt = new Set(conditions_of(target, condition_target).map(c => c.cond));
  const extra = [...tgt].filter(c => !src.has(c)), missing = [...src].filter(c => !tgt.has(c));
  const same_numbers = (a: number[], b: number[]) => a.length > 0 && a.slice().sort((x, y) => x - y).join('|') === b.slice().sort((x, y) => x - y).join('|');
  if (extra.length) return ['보관 조건(냉동·냉장·실온) 표기가 원문과 다름'];
  if (missing.length) {
    const nums = numbers_of(source), only = [...src][0];
    const tolerated = src.size === 1 && tgt.size === 0 && nums.length > 0 && nums.every(plausible_range[only]) && same_numbers(plain_numbers(source), plain_numbers(target));
    if (!tolerated) return ['보관 조건(냉동·냉장·실온) 낱말이 번역문에서 빠졌거나 바뀜(조건이 둘 이상이거나 온도만으로 조건을 알 수 없음)'];
  }
  if (!tgt.size) return [];
  return condition_pairs(source, table).join('|') === condition_pairs(target, condition_target).join('|') ? [] : ['냉장·냉동 등 보관 조건과 온도(이상·이하 포함)의 대응이 원문과 다름'];
}

// ───── R: 원문에 없는 부정 의미 추가 ─────
// 2026-12-11(최유진, 담당자): "글루텐 프리·글루텐프리"(…프리, 뒤에 한글이 붙는 프리미엄·프리믹스 제외)·무글루텐·논알코올·"gluten free"도 원문의 '없음' 표현으로 본다.
//  이전에는 이를 몰라 정상 번역 "Sans gluten"을 "원문에 없는 부정 의미 추가"로 막았다. 번역문 쪽도 "gluten free"(붙임표 없음)를 '없음'으로 본다.
//  연결형 금지(먹지 마시고·먹지 말고·먹지 마라)도 부정으로 본다(이전에는 문장 끝 '마세요·마십시오'만 알아 "Ne pas manger"를 막았음).
// 부정 표현이 "없던" 원문에 번역문이 부정을 넣으면(예: 밀을 사용하는 시설 → 밀을 사용하지 않는 시설) 의미가 정반대가 된다.
const negation_in_source = /금지|않|없|미(?:확인|등록|사용|정|표시|함유|포함|첨가|지정|승인|인증|제공|검증|완)|말\s*것|마십시오|마세요|마시오|하지\s*마|아니|불가|못\s|무첨가|무가당|\bnot\b|\bno\b|\bnever\b|n['’]t\b|\bavoid\b|\bwithout\b|\bfree\s+(?:of|from)\b|\w-free\b|금물|삼가|안\s*(?:됩|돼)|불허|금하|불포함|비함유|\bprohibit(?:ed|s)?\b|\bforbidden\b|\bcannot\b|프리(?![가-힣])|무(?:글루텐|설탕|색소|보존료|방부제|알코올)|논\s*(?:알코올|GMO)|\b\w+\s+free\b|지\s*마시|지\s*말(?:고|아|것|며)|지\s*마(?:라|요)?(?![가-힣])/i;
const negation_in_target = new RegExp([
  "(?<![\\p{L}])(?:ne|pas|jamais|sans|aucun(?:e|s)?|interdit(?:e|s)?|éviter|évitez|ni|non|inconnu(?:e|s)?)(?![\\p{L}])", "(?<![\\p{L}])n['’](?=\\p{L})",
  "\\b(?:not|no|none|never|nothing|without|avoid|cannot|prohibited|forbidden)\\b", "\\bun(?:confirmed|verified|known|registered|checked|specified|available|declared)\\b", "n['’]t\\b", "\\b\\w+-free\\b", "\\b\\w+\\s+free\\b", "\\bfree\\s+(?:of|from)\\b",
].join('|'), 'iu');
export function has_source_negation(source: string): boolean { return negation_in_source.test(source); }
// 12/10: 프랑스어 "ne … que"(…뿐·…만, 예: "elle n’est due qu’à")는 부정이 아니라 한정이다 → 부정 검사에서 뺀다. 사이에 pas·jamais·plus·aucun이 있으면 진짜 부정이라 그대로 둔다.
const restrictive_fr = /(?<![\p{L}])n(?:e|[’'])\s*(?:[\p{L}’'-]+\s+){0,4}?qu(?:e|[’'])\s*/giu;
const target_negative = (t: string): boolean => negation_in_target.test(t.replace(restrictive_fr, m => /(?<![\p{L}])(?:pas|jamais|plus|aucun(?:e|s)?)(?![\p{L}])/iu.test(m) ? m : ' '));
export function has_target_negation(target: string): boolean { return target_negative(target); }
// 부정이 여러 절에 있을 때 절마다 부정 여부가 같은 순서로 대응하는지 본다(절 수가 같을 때만 비교 — 번역이 절을 합치거나 나누면 비교하지 않는다).
// 예: "열지 마세요. 가열하세요." → "Ouvrir. Ne pas chauffer."처럼 부정이 다른 절로 옮겨 간 경우를 잡는다. 전체에 부정이 있는지는 meaning_problems가 따로 본다.
const clause_split = /[.;!?\n。]+|,|(?<=(?:마시고|말고|마시며))\s+/;
// 2026-12-11: 한국어 "먹지 마시고 빼 주세요"처럼 부정 명령 뒤 연결(마시고·말고·마시며)은 절 경계로 본다. 번역은 보통 "Ne pas manger … ; retirez-le"처럼 두 절로 나누므로
// 한 절로 두면 금지 동작(먹다)과 지시 동작(빼다)이 섞여 정상 번역을 "금지 동작이 바뀜"으로 막았다.
const sub_split = /[;,]|(?<=(?:마시고|말고|마시며))\s+/;
// 12/10(검토 1): 부정된 "동작"을 비교하기 위한 동작 사전(한국어·영어·프랑스어 어간). 같은 동작 묶음끼리만 같은 동작으로 본다. 사전에 없는 동작이면 비교할 수 없어 차단 쪽으로 처리한다.
const action_groups: [string, RegExp][] = [
  ['eat', /먹|섭취|드시|\b(?:eat|eats|eating|consume|consuming|ingest|swallow)\b|\bmang|consomm|ing[ée]r|avale/i],
  ['remove', /빼|제거|꺼내|버리|\b(?:remove|removing|take out|discard|throw)\b|retir|enlev|jet(?:er|ez)|supprim/i],
  ['open', /열(?:지|어|면|기)|개봉|\b(?:open|opening)\b|ouvr/i],
  ['heat', /가열|데우|끓|전자레인지|\b(?:heat|heating|microwave|boil)\b|chauff|r[ée]chauff|bouill|micro-?ondes/i],
  ['use', /사용|재사용|\b(?:use|using|reuse)\b|utilis/i],
  ['drink', /(?<!지\s*)마시|\b(?:drink|drinking)\b|\bboi[rs]\b|buv/i], // "먹지 마시고"의 보조동사는 음용 지시가 아니다.
  ['store', /보관|\b(?:store|storing|keep)\b|conserv|gard(?:er|ez)/i],
  ['freeze', /냉동|얼리|\bfreez|cong[ée]l/i],
  ['wash', /씻|세척|\bwash|\blav(?:er|ez)/i],
];
// 2026-12-13(실제 제품 FR 주의 문구 확인): 번역이 "먹지 말고 / 제거하십시오"를 "Ne mangez pas … et retirez-le"처럼 접속사로 이은 한 절로 쓰면,
// 절 전체에서 동작을 찾아 금지되지 않은 동작(retirez = 제거)까지 금지 동작으로 셌다. 번역문의 부정 절은 et·puis·and·then에서 나눠 부정이 있는 조각만 동작 비교에 쓴다.
const target_conj = /\s+(?:et|puis|and|then)\s+/iu;
function negated_part(clause: string): string[] {
  const parts = clause.split(target_conj).map(x => x.trim()).filter(Boolean), neg = parts.filter(p => target_negative(p));
  return neg.length ? neg : [clause];
}
function negated_actions(clauses: string[]): Set<string> {
  return new Set(clauses.flatMap(c => action_groups.filter(([, re]) => re.test(c)).map(([g]) => g)));
}
export function negation_clause_problems(source: string, target: string): string[] {
  const bad = ['절별 부정 의미가 원문과 다름(어느 절의 부정이 바뀌었거나 다른 절로 옮겨짐)'];
  // 12/10(FR 주의 문구 과잉 차단 수정): 문장(마침표·느낌표·물음표·줄바꿈) 단위로 먼저 비교한다. 같은 문장 안에서 ";"·","로 이어진 절의 순서가 바뀐 것("remove it; do not eat" ↔ "ne pas le manger ; le retirer")은
  // 부정이 문장 안에 같은 개수로 남아 있으면 정상 번역으로 본다. 문장 수가 다르면(번역이 문장을 합치거나 나눔) 문장 비교는 하지 않고 아래 절 비교만 한다.
  const sentence_split = /[.!?\n。]+/;
  const ss = source.split(sentence_split).map(x => x.trim()).filter(Boolean), gs = target.split(sentence_split).map(x => x.trim()).filter(Boolean);
  if (ss.length >= 2 && ss.length === gs.length) {
    const sub = (t: string) => t.split(sub_split).map(x => x.trim()).filter(Boolean);
    for (let i = 0; i < ss.length; i++) {
      const sc = sub(ss[i]), tc = sub(gs[i]);
      const sneg = sc.filter(c => negation_in_source.test(c)), tneg = tc.filter(c => target_negative(c));
      if (sneg.length !== tneg.length) return bad;
      if (!sneg.length) continue;
      // 부정이 같은 절 위치에 그대로 있으면 통과. 절 순서가 바뀌어 위치가 달라졌으면 "금지된 동작"이 같은 동작인지(먹다·제거하다·열다·가열하다 등)를 확인하고,
      // 동작을 특정할 수 없거나 다르면 차단한다(부정 표현 개수가 같다는 것만으로 통과시키지 않음 — "Do not eat; remove it" ↔ "Mangez ; ne le retirez pas"는 금지 동작이 뒤바뀐 것).
      if (sc.length === tc.length && sc.every((c, k) => negation_in_source.test(c) === target_negative(tc[k]))) continue;
      const as = negated_actions(sneg), at = negated_actions(tneg.flatMap(negated_part));
      if (!as.size || !at.size || [...as].some(x => !at.has(x)) || [...at].some(x => !as.has(x))) return bad;
    }
    return [];
  }
  const s = source.split(clause_split).map(x => x.trim()).filter(Boolean), g = target.split(clause_split).map(x => x.trim()).filter(Boolean);
  if (s.length < 2 || s.length !== g.length) return [];
  const sf = s.map(c => negation_in_source.test(c)), tf = g.map(c => target_negative(c));
  return sf.some((v, i) => v !== tf[i]) ? bad : [];
}

// ───── 대상 언어 추정(주의 문구) ─────
// 한글이 없다고 대상 언어는 아니다. 자주 쓰는 낱말·프랑스어 악센트로 프랑스어/영어를 "추정"만 하며 확신이 없으면 unknown(→ 확인 필요)이다.
const english_words = new Set('the and or of to in with without not do does is are be on at an when if after before use keep store avoid may contains contain from for this that your it by as can must should never only until'.split(' '));
// 2026-12-13(유정현 추가 검증 → 조리방법도 이 추정을 쓰게 되면서): 짧은 영어 조리 문구("Add hot water.")가 unknown이 되지 않게 조리 낱말을 더한다("Hot" 한 단어처럼 뜻이 불확실한 형용사 hot은 넣지 않음).
// 프랑스어와 철자가 같은 낱말(minutes·sauce·place·pour 등)은 넣지 않는다 — 번역문 언어 확인(target_language_problems)이 프랑스어 문장을 영어로 오인하지 않게.
const english_cooking_words = 'add water heat reheat boil boiling cook cooking stir microwave oven pan serve mix remove open cover drain fry bake warm cold cool thaw defrost seconds into over then well'.split(' ');
for (const w of english_cooking_words) english_words.add(w);
const french_words = new Set('le la les un une des du de et ou au aux avec sans pas ne pour après avant dans sur en ce cette est sont peut être lors très ne plus par se sa son ses leur'.split(' '));
export function language_guess(text: string): 'fr' | 'en' | 'unknown' {
  const lower = text.toLowerCase(), words = lower.match(/\p{L}+/gu) ?? [];
  const en = words.filter(w => english_words.has(w)).length;
  const fr = words.filter(w => french_words.has(w)).length + (lower.match(/[àâçéèêëîïôùûœ]/g) ?? []).length;
  return fr > en ? 'fr' : en > fr ? 'en' : 'unknown';
}
const lang_name = { fr: '프랑스어', en: '영어' } as const;
const same_text = (a: string, b: string) => a.normalize('NFC').replace(/\s+/g, ' ').trim() === b.normalize('NFC').replace(/\s+/g, ' ').trim();
// 번역문이 대상 언어인지 확인한다. 한글이 남았거나 다른 언어로 보이거나, 원문과 같은데 대상 언어라는 확신이 없으면 확인 필요.
export function target_language_problems(source: string, target: string, lang: 'fr' | 'en'): string[] {
  if (/[가-힣]/.test(target)) return ['번역문에 한글이 남아 있음'];
  const guess = language_guess(target);
  if (guess !== 'unknown' && guess !== lang) return [`번역문이 ${lang_name[lang]}가 아니라 ${lang_name[guess]}로 보임(번역되지 않았을 수 있음)`];
  if (same_text(source, target) && guess !== lang) return [`번역문이 원문과 같고 ${lang_name[lang]}인지 확실하지 않음 · 확인 필요`];
  return [];
}
// 2026-12-13(담당자 결정):
//  - 또떡(브랜드, 또떡파우더B 같은 이름 안도 포함) → 모든 언어에서 Totteok.
//  - 떡(일반 명사) → 영어 rice cake(s). "tteok"으로 쓰지 않는다.
//  - 떡볶이는 요리 이름이라 tteokbokki 그대로(떡볶이떡 = tteokbokki rice cake).
// 2026-12-13 프랑스어 보완(담당자 결정, A안):
//  - 검토 의견: 프랑스에서 "gâteau de riz"만 쓰면 쌀푸딩 디저트로 읽혀 오인 표시가 될 수 있다(EU 1169/2011 제7조, 제17조 설명형 명칭).
//    근거는 담당자가 받은 검토 의견이며, 조항 원문 대조는 담당자 확인 전이다.
//  - 프랑스 판매처 표기 조사(대형마트 법정 판매명 "Gâteaux de riz avec une sauce pimentée", "Gâteaux de riz en bâtonnets" 등)에서
//    중심 낱말은 gâteaux de riz였고 "bâtonnets de riz" 단독은 드물었다 → 담당자가 A안으로 결정.
//  - A안: 떡 = gâteaux de riz coréens(단수 gâteau de riz coréen). 한 문구에서 처음 나올 때 coréen을 붙이고, 같은 문구에서 반복될 때는 gâteaux de riz로 줄여 쓸 수 있다.
//    떡볶이떡 = gâteaux de riz coréens en bâtonnets, 떡국떡 = gâteaux de riz coréens en tranches.
//  - 검사(FR): 첫 gâteau de riz에 coréen이 없거나, bâtonnets de riz·영어 rice cake·tteok 단독이 있으면 확인 필요.
const generic_tteok = /(?<!또)떡(?!볶이)/u;
const tteok_word = /(?<![\p{L}])tteoks?(?![\p{L}])/iu;
const fr_gateau = /g[âa]teaux? de riz((?: gluant)? cor[ée]en)?/iu;   // 첫 번째 gâteau de riz와 그 뒤 coréen 여부
const fr_wrong_name = /b[âa]tonnets? de riz|rice[\s-]?cakes?/iu;   // A안이 아닌 이름(bâtonnets de riz 단독, 영어)
export function term_problems(source: string, target: string, lang: 'fr' | 'en'): string[] {
  const out: string[] = [];
  if (source.includes('또떡') && !/(?<![\p{L}])totteok/iu.test(target)) out.push('또떡은 Totteok으로 번역(브랜드 이름)');
  if (!generic_tteok.test(source)) return out;
  if (lang === 'en') {
    if (tteok_word.test(target) || !/rice[\s-]?cakes?/i.test(target)) out.push('떡은 rice cake로 번역(tteok으로 쓰지 않음)');
    return out;
  }
  const first = fr_gateau.exec(target);
  if (!first || !first[1] || fr_wrong_name.test(target) || tteok_word.test(target))
    out.push('떡은 gâteaux de riz coréens로 번역(처음 나올 때 coréens, 반복은 gâteaux de riz · 떡볶이떡은 gâteaux de riz coréens en bâtonnets · bâtonnets de riz·rice cake·tteok 금지)');
  return out;
}
// 2026-12-13(실제 FR 번역 확인): "le absorbeur"처럼 모음 앞 축약(l'·d'·n'·qu' 등)이 빠진 번역이 확인 필요 없이 통과했다.
// 모음으로 시작하는 낱말 앞의 le·la·de·ne·que·je·me·te·se·ce를 찾는다. h(유음·무음 구분 불가)와 y, 축약하지 않는 낱말(oui·onze·ouate·ouistiti),
// 명령형 뒤 대명사(retirez-le avant)는 보지 않는다.
const fr_no_elision = /(?<![\p{L}'’-])(le|la|de|ne|que|je|me|te|se|ce)\s+(?!(?:oui|onz|ouat|ouistiti))([aeiouàâäéèêëîïôöùûü]\p{L}*)/giu;
export function fr_elision_problems(target: string): string[] {
  const hits = [...target.matchAll(fr_no_elision)].map(m => `${m[1]} ${m[2]}`);
  return hits.length ? [`프랑스어 모음 앞 축약 누락(${[...new Set(hits)].slice(0, 3).join(', ')} → l'·d'·n'·qu' 등으로 축약)`] : [];
}
export function negation_added(source: string, target: string): boolean { return !negation_in_source.test(source) && target_negative(target); }


// ───── M: 교차접촉 ─────
const none_text = /^(해당\s*없음|없음)[.。]?$/u;
// 원문에서 알레르기 이름 찾기. 한 글자 이름은 "밀"(정밀·밀봉·메밀 제외)과 "콩"만 쓰고, 영어 이름은 단어 단위로만 본다.
export function allergen_groups_in(text: string): string[] {
  const found = new Set<string>();
  for (const [name, group] of allergen_alias_list) {
    if (/[가-힣]/.test(name)) {
      if (name.length === 1) { if ((name === '밀' && /(?<![가-힣])밀(?![봉폐도접착])/.test(text)) || (name === '콩' && /(?<![가-힣])콩/.test(text))) found.add(group); }
      else if (text.includes(name)) found.add(group);
    } else if (new RegExp(`(?<![a-z])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z])`, 'i').test(text)) found.add(group);
  }
  return [...found].sort();
}
// 번역문(프랑스어·영어)에서 알레르기 그룹을 가리키는 말.
// 단어 경계(\b)는 é·è 같은 글자 뒤에서 동작하지 않아, 글자(\p{L}) 기준 경계를 직접 쓴다. stem=true면 단어 앞 경계만 본다.
const word = (words: string, stem = false) => new RegExp(`(?<![\\p{L}])(?:${words})${stem ? '' : '(?![\\p{L}])'}`, 'iu');
const base_target_words: Record<string, RegExp> = {
  gluten: word('blé|gluten|céréales?|cereals?|seigle|orge|avoine|épeautre|wheat|rye|barley|oats?|spelt|kamut'),
  crustacean: word('crustac|crevettes?|crabes?|shrimps?|prawns?|crabs?', true),
  egg: word('œufs?|oeufs?|eggs?'),
  fish: word('poissons?|fish'),
  peanut: word('arachides?|cacahu[eè]tes?|peanuts?|groundnuts?'),
  soy: word('soja|soy|soya|soybeans?'),
  milk: word('lait|milk|dairy|lactose'),
  tree_nut: word('fruits? à coque|noix|amandes?|noisettes?|nuts?|almonds?|hazelnuts?|cashews?|tree nuts?'),
  celery: word('céleri|celery'),
  mustard: word('moutarde|mustard'),
  sesame: word('sésame|sesame'),
  sulphite: word('sulfites?|sulphites?|dioxyde de soufre|sulphur dioxide|sulfur dioxide'),
  lupin: word('lupin'),
  mollusc: word('mollusques?|molluscs?|mollusks?'),
};
// 2026-12-13: 라벨 생성기가 등록값의 구체 이름(mackerel·squid·calmar·huître 등)으로 문구를 만들므로, 그 이름도 같은 분류로 알아본다.
// 예전에는 "Contains: squid."·"Contains: mackerel."이 어느 분류로도 잡히지 않아 직접 함유 누락으로 잘못 막혔다.
const esc_name = (w: string) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const target_words: Record<string, RegExp> = Object.fromEntries(Object.entries(base_target_words).map(([g, re]) => {
  const names = (local_names_by_group[g] ?? []).map(n => esc_name(n.normalize('NFC')));
  return [g, names.length ? new RegExp(`${re.source}|(?<![\\p{L}])(?:${names.join('|')})s?(?![\\p{L}])`, 'iu') : re];
}));
// 글루텐 함유 곡류는 같은 그룹이라도 곡물이 다르면 다른 문구다(밀 ≠ 보리·호밀 등). 원문이 특정 곡물이면 번역문의 곡물이 같아야 하고, 총칭(글루텐·곡류)이면 아무 곡물 표기도 허용한다.
const cereal_src: Record<string, RegExp> = { wheat: /(?<![가-힣])밀(?![봉폐도접착])|소맥|wheat/i, rye: /호밀|rye/i, barley: /보리|barley/i, oats: /귀리|oats?/i, spelt: /스펠트/, kamut: /카무트|kamut/i };
const cereal_tgt: Record<string, RegExp> = { wheat: word('blé|froment|wheat'), rye: word('seigle|rye'), barley: word('orge|barley'), oats: word('avoine|oats?'), spelt: word('épeautre|spelt'), kamut: word('kamut') };
const cereal_ko: Record<string, string> = { wheat: '밀', rye: '호밀', barley: '보리', oats: '귀리', spelt: '스펠트밀', kamut: '카무트' };
const cereals = (text: string, table: Record<string, RegExp>) => Object.keys(table).filter(k => table[k].test(text));
function cereal_problem(source: string, target: string): string | null {
  const want = cereals(source, cereal_src);
  if (!want.length) return null;
  const got = cereals(target, cereal_tgt);
  return want.join() === got.join() ? null : `글루텐 곡물 표기가 원문(${want.map(k => cereal_ko[k]).join('·')})과 다름(번역문 ${got.map(k => cereal_ko[k]).join('·') || '곡물명 없음'})`;
}
// 번역문(프랑스어·영어)에 나타난 알레르기 그룹 목록(주의 문구 검증에도 쓴다).
export function target_allergen_groups(text: string): string[] { return Object.keys(target_words).filter(g => target_words[g].test(text)); }
export type CrossResult = { text: string; kind: 'none' | 'facility' | 'may_contain' | 'unclear'; groups: string[] };
// label: 그룹 키 → 한국어 이름(사유 문장용).
export function cross_problems(source: string, res: CrossResult, label: (group: string) => string): string[] {
  const out: string[] = [];
  const src = source.trim();
  const mentioned = Object.keys(target_words).filter(g => target_words[g].test(res.text));
  if (none_text.test(src)) {
    if (res.kind === 'facility' || res.kind === 'may_contain' || res.groups.length || mentioned.length) out.push('"해당 없음"을 교차접촉 있음으로 변경');
    return out;
  }
  const src_groups = allergen_groups_in(src);
  if (negation_added(src, res.text)) out.push('원문에 없는 부정 의미 추가');
  if (res.kind === 'none') out.push('교차접촉 정보를 "해당 없음"으로 변경');
  const missing = src_groups.filter(g => !res.groups.includes(g));
  if (missing.length) out.push(`교차접촉 알레르기 누락(${missing.map(label).join(', ')})`);
  const unwritten = src_groups.filter(g => g !== 'gluten' && !target_words[g]?.test(res.text));
  if (unwritten.length) out.push(`번역문에 교차접촉 알레르기 표기 없음(${unwritten.map(label).join(', ')})`);
  if (src_groups.includes('gluten')) { const c = cereal_problem(src, res.text); if (c) out.push(c); }
  const extra = [...new Set([...res.groups, ...mentioned])].filter(g => !src_groups.includes(g));
  if (extra.length) out.push(src_groups.length ? `원문에 없는 교차접촉 알레르기 추가(${extra.map(label).join(', ')})` : `원문에서 확인되지 않는 알레르기 추가(${extra.map(label).join(', ')})`);
  // 시설·혼입 가능을 "함유"로 바꾸면 직접 함유와 구분되지 않는다.
  const says_direct = /\b(?:contient|contains?)\b/i.test(res.text) && !/\b(?:peut|peuvent|traces?|may|facilit|atelier|installation|usine|site|fabriqu|produit|manufactur|produced|processed|process|utilis)/i.test(res.text);
  if (says_direct && res.kind !== 'none') out.push('교차접촉을 직접 함유 표현으로 변경');
  return out;
}

// ───── N: 원재료 원산지 ─────
const country_table: [string, string[], string[]][] = [
  ['KR', ['국산', '국내산', '한국', '대한민국'], ['korea', 'south korea', 'republic of korea', 'coree', 'coree du sud']],
  ['US', ['미국'], ['united states', 'united states of america', 'usa', 'us', 'etats unis', 'etats unis d amerique', 'america']],
  ['CN', ['중국'], ['china', 'chine']], ['JP', ['일본'], ['japan', 'japon']], ['VN', ['베트남'], ['vietnam', 'viet nam']],
  ['TH', ['태국'], ['thailand', 'thailande']], ['AU', ['호주', '오스트레일리아'], ['australia', 'australie']], ['NZ', ['뉴질랜드'], ['new zealand', 'nouvelle zelande']],
  ['CA', ['캐나다'], ['canada']], ['BR', ['브라질'], ['brazil', 'bresil']], ['AR', ['아르헨티나'], ['argentina', 'argentine']], ['CL', ['칠레'], ['chile', 'chili']],
  ['PE', ['페루'], ['peru', 'perou']], ['MX', ['멕시코'], ['mexico', 'mexique']], ['CO', ['콜롬비아'], ['colombia', 'colombie']],
  ['FR', ['프랑스'], ['france']], ['DE', ['독일'], ['germany', 'allemagne']], ['IT', ['이탈리아'], ['italy', 'italie']], ['ES', ['스페인'], ['spain', 'espagne']],
  ['GB', ['영국'], ['united kingdom', 'uk', 'royaume uni', 'great britain', 'england', 'angleterre']], ['NL', ['네덜란드'], ['netherlands', 'pays bas', 'holland']],
  ['BE', ['벨기에'], ['belgium', 'belgique']], ['DK', ['덴마크'], ['denmark', 'danemark']], ['NO', ['노르웨이'], ['norway', 'norvege']], ['SE', ['스웨덴'], ['sweden', 'suede']],
  ['FI', ['핀란드'], ['finland', 'finlande']], ['PL', ['폴란드'], ['poland', 'pologne']], ['UA', ['우크라이나'], ['ukraine']], ['RU', ['러시아'], ['russia', 'russie']],
  ['TR', ['튀르키예', '터키'], ['turkey', 'turkiye', 'turquie']], ['IN', ['인도'], ['india', 'inde']], ['ID', ['인도네시아'], ['indonesia', 'indonesie']],
  ['PH', ['필리핀'], ['philippines']], ['MY', ['말레이시아'], ['malaysia', 'malaisie']], ['SG', ['싱가포르'], ['singapore', 'singapour']], ['TW', ['대만'], ['taiwan']],
  ['CH', ['스위스'], ['switzerland', 'suisse']], ['AT', ['오스트리아'], ['austria', 'autriche']], ['ZA', ['남아프리카공화국', '남아공'], ['south africa', 'afrique du sud']],
  ['EG', ['이집트'], ['egypt', 'egypte']], ['MA', ['모로코'], ['morocco', 'maroc']], ['IL', ['이스라엘'], ['israel']], ['PK', ['파키스탄'], ['pakistan']],
  ['BD', ['방글라데시'], ['bangladesh']], ['LK', ['스리랑카'], ['sri lanka']], ['KH', ['캄보디아'], ['cambodia', 'cambodge']], ['MM', ['미얀마'], ['myanmar', 'birmanie']],
  ['IMPORT', ['수입산', '수입'], ['imported', 'importe', 'import']],
];
const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').normalize('NFC').replace(/[-'’.]/g, ' ').replace(/\s+/g, ' ').trim();
const country_aliases = country_table.flatMap(([code, ko, latin]) => [...ko, ...latin].map(name => ({ code, name: fold(name), korean: /[가-힣]/.test(name) }))).sort((a, b) => b.name.length - a.name.length);
// 12/9: AI가 원산지 칸에 나라 이름 대신 형용사형("Korean"·"French")을 쓰는 경우가 있어(국산 → Korean) 원산지 칸을 읽을 때만 형용사형도 같은 나라로 본다.
// 원재료명(name_text)에는 쓰지 않는다 — "French fries"·"Chinese cabbage" 같은 이름을 원산지 삽입으로 오탐하지 않게.
const demonym_table: [string, string[]][] = [
  ['KR', ['korean', 'coreen', 'coreenne']], ['US', ['american', 'americain', 'americaine']], ['CN', ['chinese', 'chinois', 'chinoise']], ['JP', ['japanese', 'japonais', 'japonaise']],
  ['VN', ['vietnamese', 'vietnamien']], ['TH', ['thai', 'thailandais']], ['AU', ['australian', 'australien']], ['IT', ['italian', 'italien', 'italienne']],
  ['FR', ['french', 'francais', 'francaise']], ['DE', ['german', 'allemand']], ['ES', ['spanish', 'espagnol']], ['IN', ['indian', 'indien']],
  ['BR', ['brazilian', 'bresilien']], ['CA', ['canadian', 'canadien']], ['MX', ['mexican', 'mexicain']], ['GB', ['british', 'britannique']],
  // 국산·국내산의 영어·프랑스어 표현("Domestic")도 한국으로 본다(원산지 칸을 읽을 때만).
  ['KR', ['domestic', 'domestique', 'product of korea']],
];
const demonym_aliases = demonym_table.flatMap(([code, names]) => names.map(name => ({ code, name: fold(name), korean: false })));
export function countries_in(text: string, demonyms = false): Set<string> {
  let rest = ` ${fold(text)} `;
  const found = new Set<string>();
  for (const a of demonyms ? [...country_aliases, ...demonym_aliases] : country_aliases) {
    const esc = a.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(a.korean ? `(?<![가-힣])${esc}` : `(?<![a-z])${esc}(?![a-z])`, 'g');
    if (re.test(rest)) { found.add(a.code); rest = rest.replace(re, ' '); }
  }
  return found;
}
// 12/9 규칙(박진혁): 이 대시보드의 사용자는 한국인이므로 원재료 원산지 "(국산)"은 한국산이다. 등록 원산지가 국산·국내산·한국산·한국·대한민국이면
// 라벨에는 나라 이름 Korea(FR: Corée)로 쓴다(AI 표현이 "Korean"·"Domestic"이어도 같다). 그 밖의 원산지는 바꾸지 않는다(null).
export function canonical_origin(origin: string | null | undefined, country: 'fr' | 'sg'): string | null {
  const o = origin?.trim();
  return o && ['국산', '국내산', '한국산', '한국', '대한민국'].includes(o) ? (country === 'fr' ? 'Corée' : 'Korea') : null;
}
export type OriginResult = { name_text: string; origin_text: string | null };
// source_name: 요청한 원재료명, source_origin: 제품 관리 등록 원산지(없으면 null). 완제품 제조국·법적 원산지와는 비교하지 않는다.
export function origin_problems(source_name: string, source_origin: string | null, res: OriginResult): string[] {
  const out: string[] = [];
  // 프랑스어 국가명 Chili와 영어 고춧가루(chili powder)는 다르다. 원산지 칸은 그대로 검사한다.
  const name = /고춧가루|고추/.test(source_name) ? res.name_text.replace(/\bchili(?=\s+(?:powder|pepper)\b)/gi,'') : res.name_text;
  const registered = source_origin?.trim() || null;
  const written = res.origin_text?.trim() || null;
  if (!registered) {
    if (written) out.push(`등록되지 않은 원산지 추가(${written})`);
    else if ([...countries_in(name)].some(c => !countries_in(source_name).has(c))) out.push('원재료명에 등록되지 않은 원산지 추가');
    return out;
  }
  const want = countries_in(registered), got = written ? countries_in(written, true) : new Set<string>();
  // 원재료명 안에 등록과 다른 나라를 끼워 넣은 경우(원산지 칸과 별개로 검사)
  if (want.size && [...countries_in(name)].some(c => !want.has(c) && !countries_in(source_name).has(c))) out.push('원재료명에 등록과 다른 원산지 삽입');
  if (!written) { out.push(`등록 원산지 누락(${registered})`); return out; }
  if (!want.size) { if (fold(registered) !== fold(written)) out.push(`등록 원산지(${registered})를 확인할 수 없어 번역 일치 여부 확인 필요`); return out; }
  if (!got.size) { out.push(`원산지 표기(${written})를 등록 원산지(${registered})와 대조할 수 없음`); return out; }
  if ([...want].sort().join() !== [...got].sort().join()) out.push(`원산지 변경(등록 ${registered} → ${written})`);
  return out;
}

// ───── 주의 문구(직접 입력) 전용 검증 ─────
// 알레르기 이름 누락·추가, 직접 함유 ↔ 교차접촉(시설·혼입 가능) 변경, 주요 안전 표현(화상·질식·어린이) 누락. 부정·온도·수치·단위는 meaning_problems가 따로 본다.
// 자동 검사는 안전성과 번역 정확성을 보증하지 않는다(규칙에 걸리지 않은 오역은 사람이 확인).
const safety_words: [RegExp, RegExp, string][] = [
  [/끓(?:는|인)\s*물/, /\b(?:boiling|freshly boiled|just[- ]boiled) water\b|eau (?:bouillante|portée à ébullition|fraîchement bouillie)/i, '끓는 물 취급 주의'],
  [/넘치|넘칠|넘침/, /overflow|spill over|boil over|débord/i, '넘침 주의'],
  [/화상|데일|뜨거|뜨겁/, /burn|scald|\bhot\b|brûl|chaud|échaud/i, '화상·뜨거움 주의 표현'],
  [/질식|목에\s*걸/, /chok|suffoc|étouff/i, '질식 주의 표현'],
  [/어린이|영유아|유아|아기/, /child|infant|baby|enfant|bébé|nourrisson/i, '어린이 관련 표현'],
];

// 주의 문구를 통째로 지우거나 문장을 합치면 절 개수로 부정 표현을 대조할 수 없다.
// 탈산소제는 명칭, 섭취 금지, 제거 지시, 조리 전이라는 시점을 서로 독립적으로 확인한다.
const absorber = /탈\s*산소제|산소\s*(?:흡수|제거)제|oxygen[- ]?(?:absorber|scavenger|absorbing (?:packet|sachet))|(?:absorbeur|sachet|capteur)\s+d['’]oxyg[eè]ne/iu;
const eating = /먹|섭취|드시|삼키|삼킬|\b(?:eat|eating|consume|ingest|swallow)\b|mang(?:er|ez)|consomm(?:er|ez)|ing[ée]r(?:er|ez)|aval(?:er|ez)/iu;
const removal = /제거(?!제)|빼|꺼내|버리|\b(?:remove|take out|discard|throw away)\b|(?:retir|enlev|ôt|jet)(?:er|ez)/iu;
const before_cooking = /(?:조리|가열|데우기)\s*전|(?:제거|뺀|버린|꺼낸)\s*후\s*(?:에\s*)?(?:조리|가열)|\b(?:before|prior to)\s+(?:cook|heat|microwav|prepar)|\bavant\s+(?:(?:la|le|de|faire|passage au)\s+)*(?:cuisson|pr[ée]par|chauff|r[ée]chauff|micro-ondes)/iu;

function absorber_instructions(text: string) {
  const parts = text.split(/[.!?;\n。]+|\s+(?:and|then|et|puis)\s+|(?<=마시고|말고|마시며)\s*/iu).map(s=>s.trim()).filter(Boolean);
  // "Remove it." / "Ne pas le manger."처럼 바로 다음 절에서 대명사로 받거나 목적어를 생략할 수도 있다.
  const refers_back = /^(?:조리|가열|반드시|제거|빼|꺼내|먹지|섭취)|\bit\b|\ble\s+(?:mang|consomm|retir)|\bl['’](?:aval|ing[ée]r|enlev)|-le\b/iu;
  const implicit_object = /\b(?:remove|discard|retirer|retirez|eat|ingest|manger|avaler)(?:$|\s+(?:before|after|avant|apr[eè]s)\b)/iu;
  const related = parts.filter((part,i) => absorber.test(part) || (i > 0 && absorber.test(parts[i-1]) &&
    (refers_back.test(part) || implicit_object.test(part) || /(?:조리|가열)\s*전/.test(part))));
  const negative = (s: string) => has_source_negation(s) || has_target_negation(s);
  const eat = related.filter(s=>eating.test(s));
  const remove = related.filter(s=>removal.test(s));
  return {
    forbidden: eat.some(negative),
    affirmative: eat.some(s=>!negative(s)),
    remove: remove.some(s=>!negative(s)),
    keep: remove.some(negative),
    before: remove.some(s=>before_cooking.test(s)),
  };
}

export function safety_word_problems(source: string, target: string, warning=true): string[] {
  const out: string[] = [];
  // 조리법의 "뜨거운 물"은 화상 주의 문구와 구별한다.
  if (warning) for (const [ko, translated, name] of safety_words) {
    if ((ko.test(source) || translated.test(source)) && !translated.test(target)) out.push(name+' 누락');
  }
  if (!absorber.test(source)) return out;
  if (!absorber.test(target)) return [...out, '탈산소제 주의 문구 누락'];
  const original = absorber_instructions(source), displayed = absorber_instructions(target);
  if (original.forbidden && (!displayed.forbidden || displayed.affirmative)) out.push('탈산소제 섭취 금지 문구 누락 또는 의미 변경');
  if (original.remove && (!displayed.remove || displayed.keep)) out.push('탈산소제 제거 지시 누락 또는 의미 변경');
  else if (original.before && !displayed.before) out.push('탈산소제 제거 시점(조리 전) 확인 필요');
  return out;
}
// ───── 12/8(발견 사항 25·26): 성분별 함유·혼입 가능·시설·비함유 의미 비교, 조건부 금지의 조건 보존 ─────
// 한국어·영어·프랑스어 표지를 한 번에 본다(원문이 영어일 수 있고 AI 역번역은 한국어다). 원문과 번역문을 직접 비교하는 것이 기준이고 역번역은 보조 확인에만 쓴다.
// 알레르기 이름이 나온 부분(절)마다 종류를 정한다: none(비함유) > facility/facility_may(시설) > may(혼입·가능성; "may contain"의 contain은 함유가 아님) > direct(함유) > unknown.
// "traces" 단어만으로 혼입 가능으로 보지 않는다(Contains traces = 실제 존재, May contain traces = 가능성). 키워드 기반이라 모든 의미 변조를 찾는다고 보증하지 않는다.
type Claim = 'none' | 'facility' | 'facility_may' | 'may' | 'direct' | 'unknown';
const claim_none = new RegExp([
  '불포함', '(?:함유|포함|사용|첨가|들어\\s*있|들어가)\\s*(?:되)?지\\s*않', '무첨가', '(?:함유|포함)\\s*안\\s*함', '프리(?![가-힣])', '무글루텐', '\\b\\w+\\s+free\\b',   // 2026-12-11: 글루텐 프리·gluten free = 비함유
  "\\b(?:contains?|containing)\\s+no\\b", "\\bdo(?:es)?(?:\\s+not|n['’]t)\\s+(?:contain|include|use|process)", '\\bnot\\s+(?:contain|include|made\\s+with|processed)',
  '\\bfree\\s+(?:of|from)\\b', '\\b\\w+-free\\b', '\\bwithout\\b', '\\bno\\s+(?:added\\s+)?\\w+',
  "ne\\s+contien(?:t|nent)\\s+(?:pas|aucun)", "n['’]utilis\\w*\\s+pas", '(?<![\\p{L}])sans(?![\\p{L}])', 'exempt\\w*\\s+de',
].join('|'), 'iu');
const claim_facility = /시설|설비|같은\s*(?:공장|라인|설비)|라인에서|공장에서|\b(?:facility|facilities|factory|plant|premises|production\s+line|same\s+(?:line|equipment)|shared\s+(?:line|equipment|facility)|manufactured\s+in|produced\s+in|processes|processed\s+in|handles)\b|établissement|atelier|installation|usine|ligne\s+de\s+production|fabriqué\s+dans|produit\s+dans/iu;
const claim_may = /혼입|가능성|(?:있을|들어\s*있을|포함될|함유될)\s*수|수\s*있|혼재|교차|우려|가능|\b(?:may|might|could|possibl[ey]|potential(?:ly)?|cross[- ]contact|cross[- ]contamination)\b|(?<![\p{L}])(?:peut|peuvent|pourrait|pourraient|éventuel(?:le)?s?|risque|possible|susceptible|contamination\s+croisée)(?![\p{L}])/iu;
const claim_direct = /함유|포함|들어\s*있|들어간|사용|첨가|\b(?:contains?|containing|includes?|made\s+with)\b|(?<![\p{L}])(?:contient|contiennent|renferme|avec)(?![\p{L}])/iu;
const claim_split = /[,，]|\bbut\b|\band\b|\bwhile\b|(?<![\p{L}])(?:et|mais|ainsi\s+que)(?![\p{L}])|\s및\s|그리고|이며|이고|하며/iu;
function claim_kind(part: string): Claim {
  if (claim_none.test(part)) return 'none';
  const fac = claim_facility.test(part), may = claim_may.test(part);
  if (fac) return may ? 'facility_may' : 'facility';
  if (may) return 'may';
  return claim_direct.test(part) ? 'direct' : 'unknown';
}
const claim_groups = (part: string): string[] => [...new Set([...allergen_groups_in(part), ...target_allergen_groups(part)])];
// 성분 그룹 → 이 글에서 그 성분에 붙은 종류들.
export function allergen_claims(text: string): Map<string, Set<Claim>> {
  const out = new Map<string, Set<Claim>>();
  for (const sentence of text.split(/[.;!?。\n]+/).map(x => x.trim()).filter(Boolean)) {
    const parts = sentence.split(claim_split).map(x => x.trim()).filter(Boolean);
    const kinds = parts.map(claim_kind);
    // 표지가 없는 조각(성분 나열)은 앞 조각의 종류를, 앞이 없으면 뒤 조각의 종류를 따른다.
    const resolved = kinds.map((k, i) => {
      if (k !== 'unknown') return k;
      for (let j = i - 1; j >= 0; j--) if (kinds[j] !== 'unknown') return kinds[j];
      for (let j = i + 1; j < kinds.length; j++) if (kinds[j] !== 'unknown') return kinds[j];
      return 'unknown' as Claim;
    });
    parts.forEach((part, i) => { for (const g of claim_groups(part)) { const set = out.get(g) ?? new Set<Claim>(); set.add(resolved[i]); out.set(g, set); } });
  }
  return out;
}
const claim_cross = new Set<Claim>(['may', 'facility', 'facility_may']);
const claim_compatible = (a: Claim, b: Claim): boolean =>
  a === b || (a === 'facility_may' && claim_cross.has(b)) || (b === 'facility_may' && claim_cross.has(a)) || (a === 'unknown' && b === 'direct') || (a === 'direct' && b === 'unknown');
// 한 성분의 원문 종류와 번역문 종류가 서로 맞는지(한쪽에만 있는 성분의 누락·추가는 호출한 쪽이 따로 본다).
export function claim_problems(source: string, target: string, label: (group: string) => string): string[] {
  const s = allergen_claims(source), t = allergen_claims(target), out: string[] = [];
  for (const [g, sk] of s) {
    const tk = t.get(g);
    if (!tk) continue;
    const bad = [...sk].some(a => ![...tk].some(b => claim_compatible(a, b))) || [...tk].some(b => ![...sk].some(a => claim_compatible(a, b)));
    if (!bad) continue;
    const a = [...sk][0], b = [...tk][0], name = label(g);
    if (claim_cross.has(a) && !claim_cross.has(b) && b === 'direct') out.push(`교차접촉(시설·혼입 가능)을 직접 함유 표현으로 변경(${name})`);
    else if (a === 'direct' && claim_cross.has(b)) out.push(`직접 함유를 교차접촉(혼입 가능) 표현으로 변경(${name})`);
    else if (a === 'none' || b === 'none') out.push(`비함유 표현과 함유·혼입 가능 표현이 서로 바뀜(${name})`);
    else if (claim_cross.has(a) && claim_cross.has(b)) out.push(`혼입 가능 표현과 시설 기반 표현이 서로 바뀜 · 구체적 시설 정보 확인 필요(${name})`);
    else out.push(`원문 표현으로는 함유 여부를 판별할 수 없는 성분(${name})의 함유·혼입 가능 의미가 번역에서 달라짐 · 확인 필요`);
  }
  return out;
}
// 조건부 금지: 원문에 금지와 조건(경우·시점)이 함께 있으면 번역에도 조건 표현이 있어야 한다(조건 삭제·무조건 금지로 바뀌는 것을 거른다). 조건의 내용이 바뀐 것까지는 찾지 못한다.
const cond_source = /경우|(?:할|한|인|될|된|있을|없을)\s*때|(?:하|되|이)면(?!\s*안)|동안|(?:^|\s)(?:후|전)(?=\s|$|에|엔|는|부터|까지)|\b(?:if|when|whenever|unless|once|after|before|until|while|in case)\b|(?<![\p{L}])(?:si|lorsque|quand|après|avant|sauf|pendant)(?![\p{L}])/iu;
const cond_target = /\b(?:if|when|whenever|unless|once|after|before|until|while|in case|should)\b|(?<![\p{L}])(?:si|s['’]il|s['’]ils|lorsque|lorsqu['’]|quand|dès|après|avant|sauf|jusqu['’]?|tant que|pendant|en cas|au cas où)(?![\p{L}])/iu;
export function condition_problems(source: string, target: string): string[] {
  return has_source_negation(source) && cond_source.test(source) && !cond_target.test(target) ? ['조건부 금지의 조건(경우·시점) 표현이 번역에 없음 · 확인 필요'] : [];
}
// 영어로 확실한 문구인가(SG 라벨에서 번역이 필요 없는 원문). 한글·악센트·영어가 아닌 로마자 언어의 흔한 낱말이 하나라도 있거나, 영어 낱말이 충분히 많지 않으면 아니다(짧은 문구는 보수적으로 false).
const english_clear_words = new Set('the and of to with without not do does is are be if when after before use keep store avoid may contains contain from for this that your it can must should never only until package damaged consume refrigerated frozen thaw heat opening opened within days storage product suitable children'.split(' '));
const other_latin_words = new Set(("le la les un une des du de et ou au aux avec sans pas ne pour dans sur est sont cette ce se son ses leur par plus " + 'el los las una por con del que para si es está der die das und nicht ist mit von dem den ein eine il gli per non della uma os nao da em um se').split(' '));
export function clearly_english(text: string): boolean {
  if (/[가-힣]/.test(text) || /[^\x00-\x7f]/.test(text)) return false;
  const words = text.toLowerCase().match(/[a-z]+(?:'[a-z]+)?/g) ?? [];
  if (words.length < 4 || words.some(w => other_latin_words.has(w))) return false;
  const hits = words.filter(w => english_clear_words.has(w)).length;
  return hits >= 3 && hits / words.length >= 0.4;
}
export function precaution_problems(source: string, target: string, label: (group: string) => string, lang: 'fr' | 'en', back_ko?: string): string[] {
  const out: string[] = [...target_language_problems(source, target, lang)];
  const src = allergen_groups_in(source), tgt = target_allergen_groups(target);
  const missing = src.filter(g => !tgt.includes(g)), extra = tgt.filter(g => !src.includes(g));
  if (missing.length) out.push(`알레르기 표기 누락(${missing.map(label).join(', ')})`);
  if (extra.length) out.push(`원문에 없는 알레르기 표기 추가(${extra.map(label).join(', ')})`);
  if (src.includes('gluten')) { const c = cereal_problem(source, target); if (c) out.push(c); }
  out.push(...claim_problems(source, target, label));
  out.push(...condition_problems(source, target));
  // 역번역은 AI가 만든 값이라 독립 검증이 아니다. 원문과 번역문의 직접 비교가 기준이고, 역번역은 어긋날 때 보조로 알리기만 한다.
  if (back_ko?.trim()) out.push(...claim_problems(source, back_ko, label).map(m => `역번역 보조 확인: ${m}`));
  out.push(...safety_word_problems(source, target));
  return out;
}

// 12/8(발견 사항 38): 제품 관리의 확인된 보관 방법이 "이미 영어로 쓰인 짧은 문구"인지 판별한다(예: Keep refrigerated. / Store below 25°C.).
// clearly_english는 4단어 이상이어야 해서 짧은 보관 문구를 놓치므로, 보관 문구 전용으로 따로 둔다(공통 판별 함수는 바꾸지 않는다).
// 한글이 섞였거나(혼합 문구), 영어 이외 문자·프랑스어·기타 라틴어로 보이거나, 보관 관련 영어 낱말이 하나도 없으면 영어로 보지 않는다(번역 필요로 둔다).
const storage_english_words = new Set('keep store stored storage refrigerate refrigerated refrigeration freeze frozen freezer chill chilled cool cold dry place below above under room temperature ambient avoid direct sunlight heat humidity moisture away from after opening open consume within days hours once thaw thawed do not refreeze tightly sealed sealed container airtight use by best before in a at of and or to the'.split(' '));
const storage_english_core = new Set('keep store stored storage refrigerate refrigerated refrigeration freeze frozen freezer chill chilled cool cold dry temperature ambient sunlight thaw thawed'.split(' '));
export function english_storage_text(text: string): boolean {
  const t = text.normalize('NFC').trim();
  if (!t || /[가-힣ㄱ-ㆎ]/.test(t)) return false;
  if (/[^\x00-\x7f°±·–—’]/.test(t)) return false;
  const words = t.toLowerCase().match(/[a-z]+/g) ?? [];
  if (!words.length || language_guess(t) === 'fr') return false;
  if (words.some(w => other_latin_words.has(w))) return false;
  return words.some(w => storage_english_core.has(w)) && words.every(w => storage_english_words.has(w) || w.length <= 2);
}

// 12/10(최종 개발 마무리 4): '모름'·'미확인'처럼 값이 아니라 "아직 모른다"는 표시. 번역 대상도 소비자용 표시 문구도 아니다 — 미확인 상태로 처리한다(번역 요청·라벨 문구에서 제외, 확인 경고와 저장 차단은 그대로).
// 짧은 문구(30자 이하)에 미확인·모름·확인 중·불명·미정·알 수 없음이 들어 있거나 영어 unknown·unconfirmed·tbd·n/a만 있는 값. 긴 문장 속에 우연히 들어간 낱말은 건드리지 않는다.
export function is_unknown_value(text: string | null | undefined): boolean {
  const t = (text ?? '').trim();
  if (!t) return false;
  if (/^(?:unknown|unconfirmed|unverified|tbd|n\/a|not (?:confirmed|verified))\.?$/i.test(t)) return true;
  // 12/10(검토 2): "단독 상태값"만 거른다. 앞뒤에 공급사·제조사 같은 주체 말이나 상태·입니다 같은 말만 붙은 것은 상태값이고,
  // "알레르기 성분이 미확인된 경우 섭취하지 마세요."처럼 실제 지시 문장은 남겨 번역한다(문장 속에 미확인이 들어 있다고 문장을 지우지 않음).
  return /^(?:(?:공급(?:사|처|업체)|제조(?:사|원)|원료(?:사)?|거래처|협력사|업체)\s*)?(?:모름|미확인|확인\s*중|확인중|불명|미정|알\s*수\s*없(?:음|습니다)?)(?:\s*(?:임|입니다|상태))?\s*[.。]?$/.test(t);
}

// 12/10(검토 3): 나라 이름 "전체"가 표의 이름과 정확히 같을 때만 그 나라로 본다("North Korea"를 Korea로, "French Polynesia"를 France로 잘못 읽지 않게).
// 앞의 "the"와 대소문자·악센트·하이픈 차이는 허용한다. 일치하는 나라가 하나가 아니면 null(원문 보존·확인 요청).
export function country_code_exact(text: string): string | null {
  const f = fold(text.trim()).replace(/^the /, '');
  if (!f) return null;
  const codes = new Set(country_aliases.filter(a => a.name === f).map(a => a.code));
  return codes.size === 1 ? [...codes][0] : null;
}

// 원재료 줄의 괄호에 나라 이름과 추가 성분이 함께 쓰이면 원산지 주석으로 통째로 지우지 않는다.
export function ingredient_origin_note(text:string): boolean {
  return text.replace(/^(?:country of origin|origine?|produit de|product of)\b\s*:?\s*/i,'')
    .split(/\s*(?:[,/;]|\band\b|\bet\b)\s*/i)
    .every(part=>country_code_exact(part)!==null || demonym_aliases.some(a=>a.name===fold(part)));
}
