// 읽은 값 중 "미리 체크하지 않을" 것 고르기 (Claude, 12/1 리뷰 반영). 여러 파일을 같이 올릴 때도 쓴다.
// ① 자료에 다른 제품이 나온 파일 → 그 파일의 값을 모두 체크하지 않음 ② 구성품 단위(g ↔ mL)가 이번에 바뀌면 그 구성품의 영양값은 기준을 확인할 수 없어 체크하지 않음
// ③ 같은 칸이 앞 파일에도 있으면 뒤 파일 값은 체크하지 않음
import type { Change } from './change';
import { normalize_hs6 } from './hs_format';
import { pallet_carton_count } from './packaging_values';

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
export const FLAVOR_HOLD = '현재 제품의 구성품과 연결되지 않음. 구성품 이름 · 적용 제품 확인 필요';
export const NAME_HOLD = '선택한 제품명과 다름: 다른 제품 자료';
const compact = (v: unknown) => String(v ?? '').replace(/\s+/g, '');

export function comparable_change_value(c: Change): string {
  const field = c.key.split(':').at(-1);
  const raw = compact(field === 'ctn_size' ? String(c.value ?? c.answer ?? '').replace(/\s*\([^)]*\)\s*$/, '') : (c.value ?? c.answer));
  if (field === 'hs6') return normalize_hs6(c.value ?? '') ?? raw;
  if (field === 'pallet_ctn_count') return String(pallet_carton_count(c.value ?? '') ?? raw);
  if (field === 'ctn_size' && /^\d+(?:\.\d+)?(?:[×xX*]\d+(?:\.\d+)?){2}(?:cm)?$/i.test(raw)) {
    return raw.replace(/cm$/i, '').split(/[×xX*]/).map(Number).join('×');
  }
  const suffix = field === 'units_per_ctn' ? '(?:개(?:/CTN)?)?'
    : field === 'ctn_net_kg' || field === 'ctn_gross_kg' ? '(?:kg)?' : field === 'unit_gross_g' ? 'g?' : null;
  const value = suffix && raw.match(new RegExp(`^(\\d+(?:\\.\\d+)?)${suffix}$`, 'i'))?.[1];
  return value ? String(Number(value)) : raw;
}

/** 체크한 제품명과 다른 제품명이 적힌 파일의 값은 모두 체크를 풀고 이유를 적는다. 제품명을 고를 때마다 다시 계산한다 */
const flavors = (s: string) => [...s.matchAll(/([가-힣]{1,6})맛/g)].map((m) => m[0]);
const same_flavor = (a: string[], b: string[]) => a.some((x) => b.some((y) => x.endsWith(y) || y.endsWith(x)));

export function enforce_product_name<T extends { name?: string; result?: { changes: Change[] }; picked: string[]; hold: Record<string, string> }>(xs: T[]): T[] {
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
    const nm = it.result.changes.find((c) => /:name_ko$/.test(c.key));
    // 제품명이 없는 구성품 자료: 파일 이름·구성품 이름의 '○○맛'이 고른 제품의 맛과 다르면 다른 제품 구성품일 수 있어 체크하지 않는다
    if (chosen !== null && !nm && pick && it.result.changes.length > 0 && it.result.changes.every((c) => c.key.startsWith('component:'))) {
      const mine = flavors(`${it.name ?? ''} ${it.result.changes.map((c) => c.scope).join(' ')}`); const prod = flavors(String(pick.value ?? ''));
      const unrelated_new_component = it.result.changes.some((c) => comp_id(c.key).startsWith('new~') && !declared_components.has(comp_id(c.key)));
      if (unrelated_new_component || (mine.length && prod.length && !same_flavor(mine, prod))) {
        for (const c of it.result.changes) hold[c.key] = FLAVOR_HOLD;
        return { it: { ...it, hold, picked: [] as string[] }, named_out: true, released: false };
      }
    }
    if (chosen === null || !nm || compact(nm.value) === chosen) return { it: { ...it, hold }, named_out: false, released: was_out };
    for (const c of it.result.changes) hold[c.key] = NAME_HOLD;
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
      else if (first?.it === it && !picked.includes(c.key)) picked.push(c.key);
    }
    for (const c of it.result.changes) {
      if (hold[c.key] !== CONFLICT_HOLD) continue;
      const sources = left.filter((o) => o.it.result?.changes.some((x) => x.key === c.key));
      const values = new Set(sources.flatMap((o) => o.it.result!.changes.filter((x) => x.key === c.key).map(comparable_change_value)));
      if (values.size <= 1) {
        delete hold[c.key];
        if (sources[0]?.it === it && !picked.includes(c.key)) picked.push(c.key);
      }
    }
    return { ...it, hold, picked };
  });
}
