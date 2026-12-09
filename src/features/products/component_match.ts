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
export function rename_component(changes: Change[], from: string, to: CompTarget): { changes: Change[]; rename: Map<string, string> } {
  const rename = new Map<string, string>();
  const seen = new Set(changes.map((c) => c.key));
  const out: Change[] = [];
  for (const c of changes) {
    const m = NEW_KEY.exec(c.key);
    if (!m || m[1] !== from) { out.push(c); continue; }
    const key = `component:${to.id}:${m[2]}`;
    if (seen.has(key)) continue;   // 같은 구성품 칸을 한국어로도 이미 읽었으면 그 값을 쓴다
    seen.add(key); rename.set(c.key, key);
    out.push({ ...c, key, scope: to.scope ?? to.name, current: to.current(m[2]) });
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
// 한국어 낱말 → 영어 낱말 (낱말 하나라도 겹치면 같은 뜻으로 봄). MODIFIER는 맛 · 요리 이름이라 영어에 없어도 감점하지 않는다
const MODIFIER = new Set(['떡볶이', '고추장', '짜장', '카레', '로제', '참기름']);
const WORDS: [string, string[]][] = [
  ['떡볶이', ['tteokbokki', 'topokki', 'topokki']], ['떡', ['rice cake', 'ricecake', 'tteok', 'toppoki']],
  ['파우더', ['powder']], ['분말', ['powder']], ['가루', ['powder']], ['소스', ['sauce']], ['간장', ['soy sauce', 'soysauce']],
  ['양념', ['seasoning', 'sauce']], ['시즈닝', ['seasoning']], ['스프', ['soup', 'seasoning']], ['면', ['noodle']], ['국수', ['noodle']],
  ['치즈', ['cheese']], ['어묵', ['fish cake', 'fishcake']], ['건더기', ['flake', 'garnish', 'topping']], ['후레이크', ['flake']],
  ['고추장', ['gochujang', 'chili paste', 'pepper paste']], ['짜장', ['jjajang', 'black bean']], ['카레', ['curry']], ['로제', ['rose']],
  ['참기름', ['sesame oil']], ['기름', ['oil']], ['설탕', ['sugar']], ['소금', ['salt']], ['물엿', ['syrup']], ['시럽', ['syrup']],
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
const en_words = (x: string) => x.toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean).map((w) => (w.length > 3 ? w.replace(/(?<!s)s$/, '') : w));

/** 영어 이름과 한국어 이름이 같은 구성품일 점수. 기호 글자가 서로 다르면 -Infinity */
export function name_match_score(en: string, ko: string): number {
  const ce = code_of(en); const ck = code_of(ko);
  if (ce && ck && ce !== ck) return -Infinity;
  const words = en_words(ce ? en.trim().replace(new RegExp(`${ce}\\s*\\)?$`), '') : en);
  const joined = words.join(' ');
  const hangul = ko.replace(/[^가-힣]/g, '');
  let score = ce && ck ? 2 : 0;
  const used = new Set<string>();
  let rest = hangul;
  for (const [k, ens] of WORDS) {
    if (!rest.includes(k)) continue;
    rest = rest.replace(k, ' ');
    const hit = ens.find((e) => (e.includes(' ') ? joined.includes(e) : words.includes(e)));
    if (hit) { score += 2; hit.split(' ').forEach((w) => used.add(w)); } else if (!MODIFIER.has(k)) score -= 2;   // 한국어엔 '파우더'가 있는데 영어엔 powder가 없으면 다른 구성품일 가능성
  }
  // 사전에 없는 영어 낱말(Totteok 등)은 한국어 소리와 맞는지 본다
  const ko_sound = sound(romanize(hangul));
  for (const w of words) {
    if (used.has(w) || w.length < 4) continue;
    if (WORDS.some(([, ens]) => ens.some((e) => e.split(' ').includes(w)))) { score -= 1; continue; }   // 영어엔 powder가 있는데 한국어엔 없음
    if (ko_sound.includes(sound(w))) score += 3;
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
    out = out.map((cs) => rename_component(cs, m.from, target).changes);
  }
  return { files: out, merged: matches.map((m) => ({ from: m.from, to: m.to.name })) };
}

/**
 * 사람이 고른 처리(choice: 새 구성품 이름 → '' 따로 · 새로 만들기 | 합칠 구성품 id)를 먼저 따르고, 고르지 않은 영어 이름은 자동으로 합친다 (12/9 채채)
 * 합칠 구성품 id는 이미 있는 구성품 id 또는 'new~이름'(다른 자료의 새 구성품)
 */
export function apply_component_choices(files: Change[][], known: CompTarget[], choice: Record<string, string>): { files: Change[][]; merged: { from: string; to: string; auto: boolean }[] } {
  const auto = merge_english_components(files, known, new Set(Object.keys(choice)));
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
  return { files: out, merged: [...auto.merged.map((m) => ({ ...m, auto: true })), ...manual] };
}
