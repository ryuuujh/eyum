// 12/4 박진혁(PR #26 추가 수정 L~N): AI 번역 결과를 원문과 코드로 대조하는 검사(순수 함수, 추가 AI 호출 없음).
// - L: 온도 부호(영하·영상)·단위·이상/이하 의미.
// - M: 교차접촉(시설 사용·혼입 가능)과 직접 함유를 따로 검사. 알레르기 누락·임의 추가·해당 없음으로 변경.
// - N: 원재료별 등록 원산지 대조(누락·임의 추가·다른 국가·교환). 한국어·프랑스어·영어 국가명과 정상 동의 표현은 같은 나라로 본다.
// 문제 목록이 비면 통과. 문제가 있어도 문구를 고쳐 쓰지 않는다(호출한 쪽이 원문을 보존하고 확인 필요로 둔다).
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시 (pdf_review_document.ts와 같은 방식)
import { allergen_alias_list } from './allergen_review.ts';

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
  const t = s.replace(/(?:below zero|en dessous de zéro|au-dessous de zéro|sous zéro)/gi, ' ');
  const down = /\b(?:or below|or less|or lower|and below|below|under|at most|maximum|max\.|not (?:more|higher|warmer) than|not (?:exceed|above))\b|ou moins|ou inférieure?|inférieure?|au plus|maximum|max\.|en dessous|au-dessous|≤/i.test(t);
  const up = /\b(?:or above|or higher|or more|and above|above|over|at least|minimum|not (?:less|lower|colder) than)\b|ou plus|ou supérieure?|supérieure?|au moins|minimum|au-dessus|≥/i.test(t);
  return down && !up ? 'down' : up && !down ? 'up' : null;
}
export function temperature_problems(source: string, target: string): string[] {
  if (!temp_marker.test(source) && !temp_marker.test(target)) return [];
  const out: string[] = [];
  if (JSON.stringify(negative_numbers(source)) !== JSON.stringify(negative_numbers(target))) out.push('온도 부호 변경(영하·영상)');
  if (is_fahrenheit(source) !== is_fahrenheit(target)) out.push('온도 단위 변경');
  const sd = source_direction(source), td = target_direction(target);
  if (sd !== td) out.push(sd && td ? '이상·이하 의미 변경' : sd ? '이상·이하 의미 누락' : '원문에 없는 이상·이하 추가');
  return out;
}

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
const target_words: Record<string, RegExp> = {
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
export function countries_in(text: string): Set<string> {
  let rest = ` ${fold(text)} `;
  const found = new Set<string>();
  for (const a of country_aliases) {
    const esc = a.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(a.korean ? `(?<![가-힣])${esc}` : `(?<![a-z])${esc}(?![a-z])`, 'g');
    if (re.test(rest)) { found.add(a.code); rest = rest.replace(re, ' '); }
  }
  return found;
}
export type OriginResult = { name_text: string; origin_text: string | null };
// source_name: 요청한 원재료명, source_origin: 제품 관리 등록 원산지(없으면 null). 완제품 제조국·법적 원산지와는 비교하지 않는다.
export function origin_problems(source_name: string, source_origin: string | null, res: OriginResult): string[] {
  const out: string[] = [];
  const registered = source_origin?.trim() || null;
  const written = res.origin_text?.trim() || null;
  if (!registered) {
    if (written) out.push(`등록되지 않은 원산지 추가(${written})`);
    else if ([...countries_in(res.name_text)].some(c => !countries_in(source_name).has(c))) out.push('원재료명에 등록되지 않은 원산지 추가');
    return out;
  }
  const want = countries_in(registered), got = written ? countries_in(written) : new Set<string>();
  // 원재료명 안에 등록과 다른 나라를 끼워 넣은 경우(원산지 칸과 별개로 검사)
  if (want.size && [...countries_in(res.name_text)].some(c => !want.has(c) && !countries_in(source_name).has(c))) out.push('원재료명에 등록과 다른 원산지 삽입');
  if (!written) { out.push(`등록 원산지 누락(${registered})`); return out; }
  if (!want.size) { if (fold(registered) !== fold(written)) out.push(`등록 원산지(${registered})를 확인할 수 없어 번역 일치 여부 확인 필요`); return out; }
  if (!got.size) { out.push(`원산지 표기(${written})를 등록 원산지(${registered})와 대조할 수 없음`); return out; }
  if ([...want].sort().join() !== [...got].sort().join()) out.push(`원산지 변경(등록 ${registered} → ${written})`);
  return out;
}
