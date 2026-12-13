// 읽은 값 중 "미리 체크하지 않을" 것 고르기 (Claude, 12/1 리뷰 반영). 여러 파일을 같이 올릴 때도 쓴다.
// ① 자료에 다른 제품이 나온 파일 → 그 파일의 값을 모두 체크하지 않음 ② 구성품 단위(g ↔ mL)가 이번에 바뀌면 그 구성품의 영양값은 기준을 확인할 수 없어 체크하지 않음
// ③ 같은 칸이 앞 파일에도 있으면 뒤 파일 값은 체크하지 않음
import type { Change } from './change';
import { normalize_hs6 } from './hs_format';
import { pallet_carton_count, weight_value } from './packaging_values';
import { storage_condition_of } from './form';
import { piece_bodies } from './read_compare';
import { strip_unclear } from './word_check';

const unit_of = (s?: string | null) => s?.match(/(g|mL)\b/)?.[1] ?? null;
export const UNIT_HOLD = '구성품 단위가 변경되어 영양 기준(100g당 · 100mL당) 확인 불가';
export const COND_HOLD = '‘미만·이하’ 조건이 붙은 값이라 정확한 값으로 넣지 않음. 필요 시 영양성분 탭에서 직접 입력';
export const has_condition = (v: unknown) => typeof v === 'string' && /미만|이하|초과|이상|[<>≤≥]|less than|under|below|over/i.test(v);
export const SRC_HOLD = '단위가 변경됨: 위의 영양값 기준을 고르면 함께 체크';
const comp_id = (key: string) => key.split(':')[1] ?? '';

/** 파일마다 { 칸 키: 체크하지 않는 이유 }를 돌려준다 */
export function find_holds(files: { changes: Change[]; others: string[] }[]): Record<string, string>[] {
  const unit_changed = new Set<string>();
  for (const f of files) for (const c of f.changes) {
    if (!/^component:[^:]+:amount$/.test(c.key) || typeof c.value !== 'string') continue;
    const now = unit_of(c.value);
    if (now && now !== unit_of(c.current)) unit_changed.add(comp_id(c.key));
  }
  const seen = new Set<string>();
  return files.map((f) => {
    const hold: Record<string, string> = {};
    for (const c of f.changes) {
      if (c.hold) { hold[c.key] = c.hold; continue; }
      if (/^component:[^:]+:nutrition\.[a-z_]+$/.test(c.key) && has_condition(c.value)) { hold[c.key] = COND_HOLD; continue; }
      if (!f.others.length && /^component:[^:]+:nutrition_source$/.test(c.key) && unit_changed.has(comp_id(c.key))) { hold[c.key] = SRC_HOLD; continue; }
      // 이미 있는 구성품의 영양값(component:<id>:nutrition.*)은 그 구성품 자체의 값이라 다른 제품이 같이 적힌 표여도 보류하지 않는다
      if (f.others.length && /^component:(?!new)[^:]+:nutrition\./.test(c.key)) { if (unit_changed.has(comp_id(c.key))) hold[c.key] = UNIT_HOLD; else if (seen.has(c.key)) hold[c.key] = '같은 칸이 앞 파일에도 있음'; }
      else if (f.others.length) hold[c.key] = `다른 제품(${f.others.join(', ')}) 자료일 가능성`;
      else if (/^component:[^:]+:nutrition\./.test(c.key) && unit_changed.has(comp_id(c.key))) hold[c.key] = UNIT_HOLD;
      else if (seen.has(c.key)) hold[c.key] = '같은 칸이 앞 파일에도 있음';
    }
    for (const c of f.changes) if (!hold[c.key]) seen.add(c.key);
    return hold;
  });
}

export const CONFLICT_HOLD = '다른 파일과 값이 다름: 위에서 값 선택';
export const PENDING_HOLD = '위에서 제품 먼저 선택';
export const FLAVOR_HOLD = '현재 제품의 구성품과 연결되지 않음. 구성품 이름과 적용 제품 확인 필요';
export const NAME_HOLD = '선택한 제품명과 다름: 다른 제품 자료';
/** 담당자가 '이 제품 자료가 맞아요'로 푼 자료의 값: 미리 체크하지 않고 지금 값 · 새 값 중 사람이 고른다 (12/8 채채) */
export const TRUST_HOLD = '제품명이 다른 자료. 지금 값과 새 값을 비교하고 체크하면 새 값 적용';
/** [주의 줄도 선택]으로 한 번에 고를 수 있는 줄인지 (12/12 채채: 주의 줄이 많은 자료는 하나하나 눌러야 했다).
 *  12/13 올리기 전 점검: '막을 것 목록'이던 것을 '아는 것만 통과'로 바꿈. 자료에서 근거를 못 찾았거나 흐린 사진에서 읽어 "보고 맞으면 체크"라고 안내하는 줄만 넣는다.
 *  다른 구성품 · 다른 제품 자리의 값, 직접 입력 · 고친 뒤 체크 · 위에서 먼저 골라야 하는 줄, 처음 보는 주의 문구는 넣지 않는다 (하나씩 사람이 본다) */
const BULK_OK = [
  /^자료에서 이 값의 근거를 찾지 못함\. 자료를 보고 맞으면 체크$/,
  /^값의 숫자 [-−]?[\d.,]+이\(가\) 근거 문장에 없음\. 자료를 보고 맞으면 체크$/,
  /^'[^'\n]*'이\(가\) 자료에 없는 글자\. 자료를 보고 맞으면 체크$/,
  /^근거 문장이 이 값을 뜻하는지 알 수 없음\. 자료를 보고 맞으면 체크$/,
  /^흐린 글자가 \d+곳인 (?:조각\(조각 \d+\)|사진)에서 읽은 값\. 사진을 보고 맞으면 체크$/,
];
export const bulk_caution = (hold?: string) => typeof hold === 'string' && BULK_OK.some((r) => r.test(hold));
const compact = (v: unknown) => String(v ?? '').replace(/\s+/g, '');

/** 입수 값 뒤에 붙는 낱개 단위 (개 · 팩 · 봉 · 컵 · 입 · EA · pcs …)와 '/ CTN' · '/박스'. 띄어쓰기는 있어도 없어도 됨 (12/8 채채: '16팩 / CTN'이 적용 제외됨) */
export const UNITS_PER_CTN_SUFFIX = '(?:\\s*(?:개|팩|봉|컵|입|병|캔|포|ea|pcs?|units?|bags?|packs?|cups?))?(?:\\s*/\\s*(?:ctn|carton|박스|상자|box))?';

export function comparable_change_value(c: Change): string {
  const field = c.key.split(':').at(-1);
  const raw = compact(field === 'ctn_size' ? String(c.value ?? c.answer ?? '').replace(/\s*\([^)]*\)\s*$/, '') : (c.value ?? c.answer));
  if (field === 'hs6') return normalize_hs6(c.value ?? '') ?? raw;
  if (field === 'pallet_ctn_count') return String(pallet_carton_count(c.value ?? '') ?? raw);
  if (field === 'ctn_size' && /^\d+(?:\.\d+)?(?:[×xX*]\d+(?:\.\d+)?){2}(?:cm)?$/i.test(raw)) {
    return raw.replace(/cm$/i, '').split(/[×xX*]/).map(Number).join('×');
  }
  if (field === 'ctn_net_kg' || field === 'ctn_gross_kg') return weight_value(String(c.value ?? ''), 'kg') ?? raw;
  if (field === 'unit_gross_g') return weight_value(String(c.value ?? ''), 'g') ?? raw;
  if (field === 'storage_condition') return storage_condition_of(String(c.value ?? '')) ?? raw;   // '실온 보관' = '상온'
  const suffix = field === 'units_per_ctn' ? UNITS_PER_CTN_SUFFIX : null;
  const value = suffix && raw.match(new RegExp(`^(\\d+(?:\\.\\d+)?)${suffix}$`, 'i'))?.[1];
  return value ? String(Number(value)) : raw;
}

/** 읽은 값이 빈 칸을 새로 채우는지, 이미 있는 값과 같은지, 다른 값으로 바꾸는지 (12/8 채채: 같은 자료를 또 올리면 빈 칸이 안 줄어드는 걸 알려 주기) */
export function fill_kind(c: Change): 'new' | 'same' | 'changed' {
  if (!String(c.current ?? '').trim()) return 'new';
  const now = comparable_change_value({ ...c, value: c.current, answer: '' });
  return now === comparable_change_value(c) ? 'same' : 'changed';
}

/** 파일 하나가 빈 칸을 몇 개 새로 채우는지 등 한 줄 요약 */
export function fill_summary(cs: Change[]): { new: number; same: number; changed: number } {
  const n = { new: 0, same: 0, changed: 0 };
  for (const c of cs) n[fill_kind(c)] += 1;
  return n;
}

/** 체크한 제품명과 다른 제품명이 적힌 파일의 값은 모두 체크를 풀고 이유를 적는다. 제품명을 고를 때마다 다시 계산한다 */
const flavors = (s: string) => [...s.matchAll(/([가-힣]{1,6})맛/g)].map((m) => m[0]);
const same_flavor = (a: string[], b: string[]) => a.some((x) => b.some((y) => x.endsWith(y) || y.endsWith(x)));

// trusted: 담당자가 '이 제품 자료가 맞아요'로 푼 파일 (12/8 채채). 제품명 · 맛 검사로 다시 막지 않고, 값이 다르면 충돌로 보여 사람이 고르게 한다
/** 12/10 PR #50 머지 전(정현님): 자료를 다시 정리할 때(구성품 연결 등) 담당자가 체크를 푼 칸은 같은 파일 · 같은 값이면 계속 풀어 둔다 */
export function keep_unpicks<T extends { name?: string; result?: { changes: Change[] }; picked: string[]; unpicked?: string[] }>(prev: T[] | undefined, next: T[]): T[] {
  if (!prev?.length) return next;
  return next.map((it) => {
    const old = prev.find((p) => p.name === it.name && p.result);
    if (!old?.unpicked?.length || !it.result) return it;
    const same = (k: string) => { const a = old.result!.changes.find((c) => c.key === k), b = it.result!.changes.find((c) => c.key === k); return !!a && !!b && comparable_change_value(a) === comparable_change_value(b); };
    const unpicked = old.unpicked.filter(same);
    return unpicked.length ? { ...it, unpicked, picked: it.picked.filter((k) => !unpicked.includes(k)) } : it;
  });
}

export function enforce_product_name<T extends { name?: string; result?: { changes: Change[] }; picked: string[]; hold: Record<string, string>; trusted?: boolean; unpicked?: string[] }>(xs: T[]): T[] {
  const pick = xs.flatMap((it) => it.result?.changes.filter((c) => /:name_ko$/.test(c.key) && it.picked.includes(c.key)) ?? [])[0];
  const chosen = pick ? compact(pick.value) : null;
  const declared_components = new Set(xs.flatMap((it) => {
    const changes = it.result?.changes ?? [];
    if (!chosen || !changes.some((c) => /:name_ko$/.test(c.key) && compact(c.value) === chosen)) return [];
    return changes.filter((c) => /^component:[^:]+:amount$/.test(c.key)).map((c) => comp_id(c.key));
  }));
  const step1 = xs.map((it) => {
    if (!it.result) return { it, named_out: false, released: false };
    const was_out = Object.values(it.hold).some((v) => v === NAME_HOLD || v === PENDING_HOLD || v === FLAVOR_HOLD);
    // 제품을 아직 고르지 않았으면(chosen === null) 'PENDING' 보류는 그대로 둔다
    const hold = Object.fromEntries(Object.entries(it.hold).filter(([, v]) => v !== NAME_HOLD && v !== FLAVOR_HOLD && (chosen === null || v !== PENDING_HOLD)));
    for (const c of it.result.changes) if (c.hold) hold[c.key] ??= c.hold;   // 자료를 읽을 때 붙은 보류(근거 없음 등)는 어떤 선택으로도 풀리지 않는다
    const nm = it.result.changes.find((c) => /:name_ko$/.test(c.key));
    // 제품명이 없는 구성품 자료: 파일 이름·구성품 이름의 '○○맛'이 고른 제품의 맛과 다르면 다른 제품 구성품일 수 있어 체크하지 않는다
    if (it.trusted) return { it: { ...it, hold, picked: it.picked.filter((k) => !/:name_ko$/.test(k)) }, named_out: false, released: was_out };
    if (chosen !== null && !nm && pick && it.result.changes.length > 0 && it.result.changes.every((c) => c.key.startsWith('component:'))) {
      const mine = flavors(`${it.name ?? ''} ${it.result.changes.map((c) => c.scope).join(' ')}`); const prod = flavors(String(pick.value ?? ''));
      // 12/9 채채: 새 등록에서 구성 표가 있는 자료가 없으면 모든 구성품이 새 구성품이라 막지 않는다 (구성을 아는 경우에만 그 밖의 새 구성품을 의심)
      const unrelated_new_component = declared_components.size > 0 && it.result.changes.some((c) => comp_id(c.key).startsWith('new~') && !declared_components.has(comp_id(c.key)));
      if (unrelated_new_component || (mine.length && prod.length && !same_flavor(mine, prod))) {
        for (const c of it.result.changes) hold[c.key] ??= FLAVOR_HOLD;
        return { it: { ...it, hold, picked: [] as string[] }, named_out: true, released: false };
      }
    }
    if (chosen === null || !nm || compact(nm.value) === chosen) return { it: { ...it, hold }, named_out: false, released: was_out };
    // 12/10 PR #50 6차(정현님): 두 파일에서 제품을 고르면 처음에 근거가 없어 보류됐던 입수 77팩이 다시 체크됐다 — 제품명 보류가 칸의 원래 보류 이유를 덮어썼다가 풀리면서 사라졌다.
    //  → 제품명 · 맛 · 제품 선택 대기 보류는 원래 보류가 없는 칸에만 붙인다 (풀려도 원래 보류는 남는다)
    for (const c of it.result.changes) hold[c.key] ??= NAME_HOLD;
    return { it: { ...it, hold, picked: [] as string[] }, named_out: true, released: false };
  });
  // 제품명이 달라 빠진 파일 때문에 생겼던 '값 충돌'은 사라진다: 남은 파일이 그 칸 하나뿐이면 충돌 표시를 지우고 미리 체크한다
  const left = step1.filter((s) => !s.named_out && s.it.result);
  return step1.map(({ it, named_out, released }) => {
    if (named_out || !it.result) return it;
    const hold = { ...it.hold }; const picked = [...it.picked];
    // 제품명이 다시 맞아 돌아온 파일: 다른 파일과 값이 다른 칸은 충돌로 표시하고 나머지는 미리 체크한다
    if (released) for (const c of it.result.changes) {
      if (hold[c.key]) continue;
      const clash = left.some((o) => o.it !== it && o.it.result?.changes.some((x) => x.key === c.key && comparable_change_value(x) !== comparable_change_value(c)));
      const first = left.find((o) => o.it.result?.changes.some((x) => x.key === c.key));
      if (clash && !/:name_ko$/.test(c.key)) hold[c.key] = CONFLICT_HOLD;
      else if (it.trusted) hold[c.key] = TRUST_HOLD;
      else if (first?.it === it && !picked.includes(c.key)) picked.push(c.key);
    }
    for (const c of it.result.changes) {
      if (hold[c.key] !== CONFLICT_HOLD) continue;
      const sources = left.filter((o) => o.it.result?.changes.some((x) => x.key === c.key));
      const values = new Set(sources.flatMap((o) => o.it.result!.changes.filter((x) => x.key === c.key).map(comparable_change_value)));
      if (values.size <= 1) {
        // 12/10 PR #50 머지 전(정현님): 충돌이 사라져도 읽을 때 붙은 보류(근거에 없는 77팩 등)는 남긴다
        if (c.hold) { hold[c.key] = c.hold; continue; }
        delete hold[c.key];
        if (sources[0]?.it === it && !picked.includes(c.key)) picked.push(c.key);
      }
    }
    // 담당자가 직접 푼 칸은 어떤 계산으로도 다시 체크하지 않는다
    return { ...it, hold, picked: picked.filter((k) => !(it.unpicked ?? []).includes(k)) };
  });
}

/** 12/10 채채(Open Food Facts 측정): 원재료 목록에 [판독 불가]가 한두 곳만 있어도 칸 전체가 빠져 원재료 칸이 거의 늘 비었다.
 *  원재료 칸만 읽은 원료와 [판독 불가] 자리를 함께 받아 미리 체크하지 않고 보류한다(빈 자리를 사진을 보고 채운 뒤 체크). 다른 칸은 전처럼 버린다 */
export const UNCLEAR_INGREDIENTS_HOLD = '원재료 일부가 [판독 불가]. 사진을 보고 [판독 불가] 자리를 고친 뒤 체크';
export function hold_unclear_ingredients(changes: Change[]): Change[] {
  return changes.flatMap((c) => !c.value?.includes('[판독 불가]') ? [c]
    : /^component:[^:]+:ingredients$/.test(c.key) ? [{ ...c, hold: c.hold ?? UNCLEAR_INGREDIENTS_HOLD }] : []);
}

/** 12/10 채채(Open Food Facts 측정): 조각 비우기를 항목 기준으로 바꿔 [판독 불가]가 3곳 이상인 조각도 칸 뽑기에 쓰게 되었다.
 *  그런 흐린 조각은 또렷하게 적힌 글자도 틀릴 수 있어(홈런볼 품목보고번호에 0이 하나 더 붙음) 그 조각에서만 나온 값은 미리 체크하지 않는다 */
export const BLURRY_PIECE_MIN = 3;
export function hold_blurry_piece_values(changes: Change[], text: string): Change[] {
  const k = (v: string) => strip_unclear(v, ' ').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  // 조각으로 자르지 않은 통사진(조각 머리 없음)은 사진 전체를 조각 하나로 본다 (자른 사진만 보류하면 같은 흐린 사진을 통째로 올렸을 때 새어 나감)
  const bodies = piece_bodies(text);
  const pieces = (bodies.length ? bodies : [{ piece: 1, count: text.split('[판독 불가]').length - 1, body: text }]).map((p) => ({ ...p, key: k(p.body) }));
  const blurry = pieces.filter((p) => p.count >= BLURRY_PIECE_MIN);
  if (!blurry.length) return changes;
  return changes.map((c) => {
    if (c.hold) return c;
    const ev = k(c.evidence ?? '');
    if (ev.length < 4) return c;
    const from = blurry.filter((p) => p.key.includes(ev));
    if (!from.length || pieces.some((p) => p.count < BLURRY_PIECE_MIN && p.key.includes(ev))) return c;
    return { ...c, hold: bodies.length ? `흐린 글자가 ${from[0].count}곳인 조각(조각 ${from[0].piece})에서 읽은 값. 사진을 보고 맞으면 체크` : `흐린 글자가 ${from[0].count}곳인 사진에서 읽은 값. 사진을 보고 맞으면 체크` };
  });
}
