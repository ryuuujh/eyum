// 자료에 '새 구성품'으로 나온 이름을 이미 있는 구성품으로 옮기기 (12/8 채채: 영어 자료의 Rice Cakes가 떡볶이떡-S 옆에 새로 생김)
// 12/9 채채: 새 제품이면 고를 구성품이 없어 영어 · 한국어 구성품이 계속 따로 생김 → 영어 이름 구성품은 뜻이 맞는 한국어 구성품에 자동으로 합친다
import type { Change } from './change';
import { NEW_COMP_PREFIX } from './apply_changes';

const NEW_KEY = new RegExp(`^component:${NEW_COMP_PREFIX.replace(/[~]/g, '\\$&')}(.+):([^:]+)$`);

/** 변경 목록 속 새 구성품 이름들 (나온 순서대로) */
export function new_component_names(cs: Change[]): string[] {
  return [...new Set(cs.flatMap((c) => { const m = NEW_KEY.exec(c.key); return m ? [m[1]] : []; }))];
}

export type CompTarget = { id: string; name: string; scope?: string; current: (field: string) => string | null };

/** 한 파일의 변경 목록에서 새 구성품(from) 칸을 다른 구성품(to) 칸으로 바꾼다. 같은 파일에 그 칸이 이미 있으면 먼저 읽은 값을 남긴다 */
// auto: 이름만 보고 자동으로 합친 경우. 합친 구성품에 이미 다른 값이 있는 칸은 미리 체크하지 않는다 (12/10 PR #50 리뷰: 새 'Peanut Sauce'의 원재료가
//  기존 '사과 고추 소스'의 원재료를 덮음). 빈 칸을 채우는 값 · 같은 값은 그대로 체크한다. 사람이 합칠 곳을 직접 고른 경우(auto 아님)는 막지 않는다
export const AUTO_MERGE_HOLD = (from: string, to: string) => `자동으로 합친 구성품(${from} → ${to})의 지금 값과 다름. 같은 구성품이 맞는지 확인하고 체크`;
const NEW_COMPONENT_HOLD_HEAD = '영어 이름 새 구성품(';
export const NEW_COMPONENT_HOLD = (name: string) => `${NEW_COMPONENT_HOLD_HEAD}${name})이 이미 있는 구성품과 같은지 알 수 없음. 같은 구성품이면 합칠 곳을 고르고, 새 구성품이 맞으면 확인하고 체크`;
/** 12/10 PR #50 4차(정현님): 메일 · 메모 한 건으로 읽는 화면은 구성품 합치기를 거치지 않아, 영어 이름 새 구성품이 기본 선택으로 바로 추가됐다.
 *  → 자료를 읽은 직후(서버)에 붙인다: 한국어 구성품이 이미 있는 제품에서 영어 이름 새 구성품의 값은 미리 체크하지 않는다. 여러 파일 화면은 합치기 · 사람의 선택 뒤에 다시 계산한다 */
export function hold_unsure_new_components(changes: Change[], known_names: string[], decided: Set<string> = new Set()): Change[] {
  const cleared = changes.map((c) => (c.hold?.startsWith(NEW_COMPONENT_HOLD_HEAD) ? { ...c, hold: undefined } : c));
  if (!known_names.some((n) => HANGUL.test(n))) return cleared;
  return cleared.map((c) => {
    const name = NEW_KEY.exec(c.key)?.[1];
    return name && !HANGUL.test(name) && /[A-Za-z]/.test(name) && !decided.has(name) && !c.hold ? { ...c, hold: NEW_COMPONENT_HOLD(name) } : c;
  });
}
const squeeze = (v: unknown) => String(v ?? '').replace(/\s+/g, '');
export function rename_component(changes: Change[], from: string, to: CompTarget, auto = false): { changes: Change[]; rename: Map<string, string> } {
  const rename = new Map<string, string>();
  const seen = new Set(changes.map((c) => c.key));
  const out: Change[] = [];
  for (const c of changes) {
    const m = NEW_KEY.exec(c.key);
    if (!m || m[1] !== from) { out.push(c); continue; }
    const key = `component:${to.id}:${m[2]}`;
    if (seen.has(key)) continue;   // 같은 구성품 칸을 한국어로도 이미 읽었으면 그 값을 쓴다
    seen.add(key); rename.set(c.key, key);
    const current = to.current(m[2]);
    const differs = auto && !c.hold && !!squeeze(current) && squeeze(current) !== squeeze(c.value ?? c.answer);
    out.push({ ...c, key, scope: to.scope ?? to.name, current, ...(differs ? { hold: AUTO_MERGE_HOLD(from, to.name) } : {}) });
  }
  return { changes: out, rename };
}

/** 새 구성품 이름(from)의 칸을 이미 있는 구성품(to) 칸으로 옮긴다. 이미 같은 칸이 있으면 먼저 읽은 값을 남긴다 */
export function move_new_component<T extends { result?: { changes: Change[] }; picked: string[]; hold: Record<string, string> }>(
  it: T, from: string, to: CompTarget,
): T {
  if (!it.result) return it;
  const { changes, rename } = rename_component(it.result.changes, from, to);
  const moved = (k: string) => rename.get(k) ?? k;
  const kept = new Set(changes.map((c) => c.key));
  return {
    ...it,
    result: { ...it.result, changes },
    picked: it.picked.map(moved).filter((k) => kept.has(k)),
    hold: Object.fromEntries(Object.entries(it.hold).map(([k, v]) => [moved(k), v] as const).filter(([k]) => kept.has(k))),
  };
}

// ── 영어 이름 ↔ 한국어 이름 맞추기 ──
const HANGUL = /[가-힣]/;
export const has_hangul = (name: string) => HANGUL.test(name);
// 한국어 낱말 → 영어 낱말 (낱말 하나라도 겹치면 같은 뜻으로 봄). MODIFIER는 제품(요리) 이름이라 영어 구성품 이름에 없어도 된다 (떡볶이떡-S ⇄ Rice Cakes)
// 12/10 PR #50 재검토: 고추장 · 짜장 · 카레 · 로제 · 참기름은 맛 · 원료를 가르는 말이라 뺐다 (한쪽에만 있으면 자동으로 합치지 않음)
const MODIFIER = new Set(['떡볶이']);
// 원료 · 맛을 가르지 않는 것으로 아는 한국어 말 (떡 모양 · 동봉 표시). 이 말만 영어 이름에 없어도 된다
const SHAPE = ['조랭이', '가래', '동봉', '별첨', '전용'];
const WORDS: [string, string[]][] = [
  ['떡볶이', ['tteokbokki', 'topokki', 'topokki']], ['떡', ['rice cake', 'ricecake', 'tteok', 'toppoki']],
  ['파우더', ['powder']], ['분말', ['powder']], ['가루', ['powder']], ['소스', ['sauce']], ['간장', ['soy sauce', 'soysauce']],
  ['양념', ['seasoning', 'sauce']], ['시즈닝', ['seasoning']], ['스프', ['soup', 'seasoning']], ['면', ['noodle']], ['국수', ['noodle']],
  ['치즈', ['cheese']], ['어묵', ['fish cake', 'fishcake']], ['건더기', ['flake', 'garnish', 'topping']], ['후레이크', ['flake']],
  ['고추장', ['gochujang', 'chili paste', 'pepper paste']], ['짜장', ['jjajang', 'black bean']], ['카레', ['curry']], ['로제', ['rose']],
  ['참기름', ['sesame oil']], ['기름', ['oil']], ['설탕', ['sugar']], ['소금', ['salt']], ['물엿', ['syrup']], ['시럽', ['syrup']],
  ['믹스', ['mix']], ['페이스트', ['paste']], ['토핑', ['topping']], ['필링', ['filling']], ['오일', ['oil']], ['젤리', ['jelly']], ['크림', ['cream']], ['칩', ['chip']],
  // 12/10 PR #50 리뷰: 이름을 가르는 원료 · 맛 낱말. 한국어 이름에만 있고 영어 이름에 없으면(사과 고추 소스 ⇄ Sauce) 종류만 같은 것이라 자동으로 합치지 않는다
  ['사과', ['apple']], ['고추', ['chili', 'chilli', 'red pepper', 'pepper']], ['마늘', ['garlic']], ['양파', ['onion']], ['토마토', ['tomato']], ['땅콩', ['peanut']], ['참깨', ['sesame']],
  ['매운', ['spicy', 'hot']], ['매콤', ['spicy', 'hot']], ['순한', ['mild']], ['달콤', ['sweet']], ['불고기', ['bulgogi']], ['김치', ['kimchi']], ['버터', ['butter']], ['된장', ['doenjang', 'soybean paste']],
  ['현미', ['brown rice']], ['쌀', ['rice']], ['옥수수', ['corn']], ['고구마', ['sweet potato']], ['감자', ['potato']], ['새우', ['shrimp', 'prawn']], ['해물', ['seafood']],
  ['쇠고기', ['beef']], ['소고기', ['beef']], ['닭', ['chicken']], ['돼지', ['pork']], ['야채', ['vegetable']], ['채소', ['vegetable']], ['대파', ['green onion', 'scallion', 'leek']], ['고명', ['garnish', 'topping']],
  ['꿀', ['honey']], ['허니', ['honey']], ['갈릭', ['garlic']], ['어니언', ['onion']], ['망고', ['mango']], ['레몬', ['lemon']], ['유자', ['yuja', 'yuzu', 'citron']], ['깨', ['sesame']], ['파', ['green onion', 'scallion']], ['무', ['radish']], ['김', ['seaweed', 'laver']], ['배', ['pear']], ['밤', ['chestnut']], ['잣', ['pine nut']], ['콩', ['bean', 'soybean']], ['밀', ['wheat']], ['차', ['tea']], ['술', ['liquor', 'wine']], ['맛', ['flavor', 'flavour', 'taste']],
];
const INITIAL = ['g', 'kk', 'n', 'd', 'tt', 'r', 'm', 'b', 'pp', 's', 'ss', '', 'j', 'jj', 'ch', 'k', 't', 'p', 'h'];
const MEDIAL = ['a', 'ae', 'ya', 'yae', 'eo', 'e', 'yeo', 'ye', 'o', 'wa', 'wae', 'oe', 'yo', 'u', 'wo', 'we', 'wi', 'yu', 'eu', 'ui', 'i'];
const FINAL = ['', 'k', 'k', 'k', 'n', 'n', 'n', 't', 'l', 'k', 'm', 'l', 'l', 'l', 'p', 'l', 'm', 'p', 'p', 't', 't', 'ng', 't', 't', 'k', 't', 'p', 't'];
/** 한글을 로마자로 (표기마다 다른 g/k · d/t · b/p · 겹자음은 비교할 때 하나로 본다) */
export function romanize(ko: string): string {
  return [...ko].map((ch) => {
    const n = ch.charCodeAt(0) - 0xac00;
    if (n < 0 || n > 11171) return ch;
    return INITIAL[Math.floor(n / 588)] + MEDIAL[Math.floor((n % 588) / 28)] + FINAL[n % 28];
  }).join('');
}
const sound = (x: string) => x.toLowerCase().replace(/[^a-z]/g, '').replace(/g/g, 'k').replace(/d/g, 't').replace(/b/g, 'p').replace(/r/g, 'l').replace(/(.)\1+/g, '$1');
/** 이름 끝의 기호 글자 (또떡파우더B → B, 떡볶이떡-S → S, Powder B → B) */
const code_of = (x: string) => /(?:^|[^A-Za-z])([A-Z0-9]{1,2})\s*\)?$/.exec(x.trim())?.[1] ?? null;
// 이름을 가르지 않는 영어 낱말 (있어도 없어도 같은 구성품)
const EN_FILLER = new Set(['of', 'the', 'and', 'with', 'for', 'in', 'a', 'an', 'to', 'by', 'type', 'style', 'pack', 'packet', 'sachet', 'pouch', 'bag', 'component', 'part', 'item']);
const en_words = (x: string) => x.toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean).map((w) => (w.length > 3 ? w.replace(/(?<!s)s$/, '') : w));

// 12/10 PR #50 재검토(정현님): 'Peanut Apple Chili Sauce'가 '사과 고추 소스'에 자동으로 합쳐져 교차접촉 값이 기존 소스의 빈 칸에 들어갔다
//  (apple · chili · sauce 세 낱말이 맞아 점수가 높았고, 남은 peanut은 1점만 깎았다).
//  → 점수로 봐주지 않는다. 원료 · 맛 · 종류를 가르는 낱말이 한쪽에만 있으면 자동으로 합치지 않고(-Infinity) 사람이 고르게 둔다:
//   · 영어 이름의 낱말은 모두 한국어 이름과 이어져야 한다 (사전 뜻 · 소리 · 영문 그대로). 사전에 있는 낱말이 남아도 마찬가지
//   · 한국어 이름의 사전 낱말은 모두 영어 이름에 있어야 한다 (제품 이름 '떡볶이'만 예외)
//   · 한국어 이름에 남은 글자에 원료 낱말(알레르기 낱말 · 흔한 원재료 이름)이 있으면 영어 이름에 소리로라도 이어져야 한다 (복숭아 소스 ⇄ Sauce는 합치지 않음)
//  상표 · 모양 말(조랭이 · 또떡)처럼 원료가 아닌 한국어 글자는 영어에 없어도 된다 (조랭이떡 ⇄ Rice Cakes)
/** 영어 이름과 한국어 이름이 같은 구성품일 점수. 기호 글자가 서로 다르거나 한쪽에만 있는 원료 · 맛 · 종류 낱말이 있으면 -Infinity */
export function name_match_score(en: string, ko: string): number {
  const ce = code_of(en); const ck = code_of(ko);
  if (ce && ck && ce !== ck) return -Infinity;
  // 기호가 영어 이름에만 있으면('Sauce 2' · 'Powder B' ⇄ 기호 없는 구성품) 어느 것을 가리키는지 알 수 없다. 한국어 이름에만 있는 것(떡볶이떡-S ⇄ Rice Cakes)은 후보가 하나일 때 합친다
  if (ce && !ck) return -Infinity;
  // 12/10 5차 뒤 스스로 점검: 한국어 이름 끝의 숫자('고명 2' · '소스 12')는 다른 구성품을 가르는 번호일 수 있다 → 영어 이름에 없으면 합치지 않는다 (글자 기호 '떡볶이떡-S'만 예외로 둔다)
  if (ck && !ce && /\d/.test(ck)) return -Infinity;
  const words = en_words(ce ? en.trim().replace(new RegExp(`${ce}\\s*\\)?$`), '') : en);
  const joined = words.join(' ');
  const hangul = ko.replace(/[^가-힣]/g, '');
  let score = ce && ck ? 2 : 0;
  const used = new Set<string>();
  const missing: string[] = [];
  let rest = hangul;
  for (const [k, ens] of WORDS) {
    if (!rest.includes(k)) continue;
    rest = rest.replace(k, ' ');
    const hit = ens.find((e) => (e.includes(' ') ? joined.includes(e) : words.includes(e)));
    if (hit) { score += 2; hit.split(' ').forEach((w) => used.add(w)); } else if (!MODIFIER.has(k)) missing.push(k);   // 한국어엔 '파우더' · '땅콩'이 있는데 영어엔 없음 (아래에서 소리로 이어지는지 본다)
  }
  // 사전에 없는 영어 낱말(Totteok 등)은 한국어 소리와 맞는지 본다
  const ko_sound = sound(romanize(hangul));
  const ko_latin = ko.toLowerCase().replace(/[^a-z0-9]/g, '');
  // 12/10 PR #50 4차(정현님): 'BBQ 사과 고추 소스' ⇄ 'Apple Chili Sauce'가 합쳐졌다 — 한국어 이름에 든 영문 · 숫자(BBQ)는 견주지 않았다.
  //  → 한국어 이름에만 있는 영문 낱말(두 글자 이상) · 숫자가 있으면 합치지 않는다 (끝의 기호 글자는 위에서 따로 견줬다)
  const ko_plain = (ck ? ko.trim().replace(new RegExp(`${ck}\\s*\\)?$`), '') : ko).toLowerCase();
  const en_plain = en.toLowerCase().replace(/[^a-z0-9]/g, '');
  for (const w of ko_plain.match(/[a-z]{2,}/g) ?? []) if (!en_plain.includes(w)) return -Infinity;
  // 12/10 PR #50 5차(정현님): '사과 2% 고추 소스' ⇄ 'Apple 12% Chili Sauce'가 합쳐졌다 — 숫자 '2'가 '12' 안에 들어 있다고 봤다.
  //  → 두 이름에 적힌 숫자는 통째로, 개수까지 서로 같아야 한다 (끝의 기호 글자는 위에서 따로 견줬다)
  // 12/10 PR #50 6차(정현님): '사과 2% 고추 5% 소스' ⇄ 'Apple 5% Chili 2% Sauce'가 합쳐졌다 (숫자 묶음만 같음) → 숫자는 적힌 순서까지 같아야 한다
  const digits = (v: string) => (v.normalize('NFKC').match(/\d+(?:\.\d+)?/g) ?? []).map(Number).join('|');
  const en_body = ce ? en.trim().replace(new RegExp(`${ce}\\s*\\)?$`), '') : en;
  if (digits(ko_plain) !== digits(en_body)) return -Infinity;
  const heard: string[] = [];
  for (const w of words) {
    if (used.has(w) || EN_FILLER.has(w)) continue;
    if (WORDS.some(([, ens]) => ens.some((e) => e.split(' ').includes(w)))) return -Infinity;   // 영어엔 powder · peanut이 있는데 한국어엔 없음
    if (w.length >= 4 && ko_sound.includes(sound(w))) { score += 3; heard.push(sound(w)); continue; }
    if (w.length >= 2 && ko_latin.includes(w)) continue;   // 한국어 이름에 영문 그대로 든 낱말 (또떡EZ ⇄ EZ)
    // 12/10 PR #50 리뷰: 한국어 이름 어디에도 이어지지 않는 영어 낱말이 남으면(Peanut Sauce ⇄ 사과 고추 소스) 종류만 같은 다른 구성품일 수 있다 → 자동으로 합치지 않는다
    return -Infinity;
  }
  // 영어에 뜻이 없는 한국어 사전 낱말과 한국어 이름에 남은 글자는 영어 낱말의 소리와 이어져야 한다
  //  (또떡파우더B ⇄ Totteok Powder B의 '또' · '떡', 망고 소스 ⇄ Mango Sauce의 '망고'). 아니면 한쪽에만 있는 낱말 → 자동으로 합치지 않는다.
  // 12/10 PR #50 3차(정현님): '꿀 사과 고추 소스' ⇄ 'Apple Chili Sauce'가 합쳐졌다 — 남은 글자 중 '아는 원료 낱말(두 글자 이상)'만 봐서 한 글자 원료(꿀)를 놓쳤다.
  //  → 뒤집는다: 남은 글자는 무엇이든 한쪽에만 있는 이름으로 본다. 원료가 아닌 것으로 아는 모양 · 동봉 말(SHAPE)만 영어에 없어도 된다 (조랭이떡 ⇄ Rice Cakes)
  const left = rest.split(/\s+/).map((part) => SHAPE.reduce((t, w) => t.replaceAll(w, ''), part)).filter(Boolean);
  for (const w of [...missing, ...left]) {
    const s = sound(romanize(w));
    if (!s || !heard.some((h) => h.includes(s))) return -Infinity;
  }
  return score;
}

/**
 * 영어 이름 새 구성품마다 같은 구성품인 한국어 구성품(이미 있는 구성품 또는 다른 자료의 새 구성품)을 고른다.
 * 점수가 2 이상이고, 그 영어 이름에 두 번째로 좋은 후보보다 확실히 높을 때만 합친다. 한 한국어 구성품엔 영어 이름 하나만.
 */
export function match_english_components(english: string[], korean: { id: string; name: string }[]): { from: string; to: { id: string; name: string } }[] {
  const en = english.filter((n) => !HANGUL.test(n) && /[A-Za-z]/.test(n));
  const ko = korean.filter((k) => HANGUL.test(k.name));
  const pairs = en.flatMap((e) => ko.map((k) => ({ e, k, s: name_match_score(e, k.name) }))).filter((p) => p.s >= 2).sort((a, b) => b.s - a.s);
  const out: { from: string; to: { id: string; name: string } }[] = [];
  const done_e = new Set<string>(); const done_k = new Set<string>();
  for (const p of pairs) {
    if (done_e.has(p.e) || done_k.has(p.k.id)) continue;
    const rival = pairs.find((q) => q.e === p.e && q.k.id !== p.k.id && !done_k.has(q.k.id));
    if (rival && rival.s >= p.s) continue;   // 비슷한 후보가 둘이면 자동으로 합치지 않는다 (사람이 고름)
    done_e.add(p.e); done_k.add(p.k.id);
    out.push({ from: p.e, to: p.k });
  }
  return out;
}

/** 여러 파일의 변경 목록에서 영어 이름 새 구성품을 한국어 구성품으로 합친다. skip에 있는 영어 이름은 따로 둔다 */
export function merge_english_components(files: Change[][], known: CompTarget[], skip: Set<string> = new Set()): { files: Change[][]; merged: { from: string; to: string }[] } {
  const names = new_component_names(files.flat());
  const korean = [...known.map((k) => ({ id: k.id, name: k.name })), ...names.map((n) => ({ id: `${NEW_COMP_PREFIX}${n}`, name: n }))];
  const matches = match_english_components(names.filter((n) => !skip.has(n)), korean);
  let out = files;
  for (const m of matches) {
    const target: CompTarget = known.find((k) => k.id === m.to.id)
      ?? { id: m.to.id, name: m.to.name, scope: `${m.to.name} (새 구성품)`, current: () => null };
    out = out.map((cs) => rename_component(cs, m.from, target, true).changes);
  }
  return { files: out, merged: matches.map((m) => ({ from: m.from, to: m.to.name })) };
}

/**
 * 사람이 고른 처리(choice: 새 구성품 이름 → '' 따로 · 새로 만들기 | 합칠 구성품 id)를 먼저 따르고, 고르지 않은 영어 이름은 자동으로 합친다 (12/9 채채)
 * 합칠 구성품 id는 이미 있는 구성품 id 또는 'new~이름'(다른 자료의 새 구성품)
 */
export function apply_component_choices(files: Change[][], known: CompTarget[], choice: Record<string, string>): { files: Change[][]; merged: { from: string; to: string; auto: boolean }[] } {
  const auto = merge_english_components(files.map((cs) => hold_unsure_new_components(cs, [])), known, new Set(Object.keys(choice)));
  let out = auto.files;
  const manual: { from: string; to: string; auto: boolean }[] = [];
  for (const [from, id] of Object.entries(choice)) {
    if (!id) continue;
    const name = id.startsWith(NEW_COMP_PREFIX) ? id.slice(NEW_COMP_PREFIX.length) : null;
    const target: CompTarget | undefined = known.find((k) => k.id === id) ?? (name ? { id, name, scope: `${name} (새 구성품)`, current: () => null } : undefined);
    if (!target || name === from) continue;
    out = out.map((cs) => rename_component(cs, from, target).changes);
    manual.push({ from, to: target.name, auto: false });
  }
  // 12/10 PR #50 3차: 이미 한국어 구성품이 있는 제품에 영어 이름 새 구성품이 합쳐지지 않고 남으면(Apple Chili Sauce ⇄ 꿀 사과 고추 소스),
  //  이미 있는 구성품을 가리키는지 정말 새 구성품인지 이름만으로 알 수 없다 → 사람이 처리를 고르기 전에는 미리 체크하지 않는다
  out = out.map((cs) => hold_unsure_new_components(cs, known.map((k) => k.name), new Set(Object.keys(choice))));
  return { files: out, merged: [...auto.merged.map((m) => ({ ...m, auto: true })), ...manual] };
}
