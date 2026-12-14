import type { Ingredient } from './types';

// 제품에 표시한 함량만 다룬다. 구성품 중량으로 원료 함량을 추정하지 않는다.
export type PercentageInput = { label: string; value: string; basis: '' | NonNullable<Ingredient['pct_basis']> };
export type PercentageInputs = Record<string, PercentageInput>;

const identity = (i: Ingredient) => [i.name, i.origin || '', i.name_en || '', i.ins_no || '', i.additive_function || ''];
const title = (i: Ingredient) => i.name + (i.origin ? ' (' + i.origin + ')' : '') + (i.name_en ? ' / ' + i.name_en : '');

// 완전히 같은 상위 원료 아래의 서로 다른 배합은 화면 줄번호로 구별할 수 없다.
// 상위·하위 모두 같은 묶음에 연결한다. 이전 위치 기반 키는 중복 원료에 추정하여 옮기지 않는다.
export function compound_paths(list: Ingredient[]) {
  const roots = new Map<string, Ingredient[]>();
  const children = new Map<string, Ingredient[]>();
  for (const item of list) {
    const groups = item.parent_id ? children : roots;
    const key = item.parent_id || JSON.stringify(identity(item));
    const group = groups.get(key) ?? [];
    group.push(item);
    groups.set(key, group);
  }
  const paths = new Map<string, {key:string; label:string}>();
  for (const group of roots.values()) {
    if (group.length < 2 || !group.some(i => children.has(i.id))) continue;
    for (const root of group) {
      const kids = (children.get(root.id) ?? []).sort((a,b) => a.seq - b.seq);
      const path = {key: JSON.stringify([identity(root), kids.map(identity)]),
        label: title(root) + (kids.length ? ' [' + kids.map(title).join(', ') + ']' : '')};
      paths.set(root.id, path);
      for (const kid of kids) paths.set(kid.id, path);
    }
  }
  return paths;
}

// 입력 중 원재료를 다시 해석하면 임시 ID가 바뀐다. 상위 원료와 원산지·영문명까지 일치할 때만 잇는다.
// 동일한 줄의 개수가 달라지면 이전 값의 대상이 모호해진다. 담당자가 지우기 전까지 별도 표시한다.
export function percentage_rows(list: Ingredient[]) {
  const compounds = compound_paths(list);
  const ordered = list.filter(i => !i.parent_id).sort((a,b) => a.seq - b.seq)
    .flatMap(parent => [parent, ...list.filter(i => i.parent_id === parent.id).sort((a,b) => a.seq - b.seq)]);
  const by_id = new Map(list.map(i => [i.id, i]));
  const totals = new Map<string, number>();
  const rows = ordered.map(item => {
    const parent = item.parent_id && by_id.get(item.parent_id);
    const compound = compounds.get(item.id);
    const path = JSON.stringify([parent ? identity(parent) : null, identity(item), ...(compound ? [compound.key] : [])]);
    const nth = (totals.get(path) ?? 0) + 1;
    totals.set(path, nth);
    const name = parent ? (compound?.label ?? title(parent)) + ' › ' + title(item) : compound?.label ?? title(item);
    return { item, path, name, nth };
  });
  return rows.map(({item, path, name, nth}) => {
    const count = totals.get(path)!;
    return { item, key: JSON.stringify([path, count, nth]), label: name + (count > 1 ? ' (' + nth + '번째)' : '') };
  });
}

export function stored_percentages(list: Ingredient[]): PercentageInputs {
  const entries: PercentageInputs = {};
  for (const { item, key, label } of percentage_rows(list)) {
    if (item.labeled_pct != null || item.pct_basis != null)
      entries[key] = { label, value: String(item.labeled_pct ?? ''), basis: item.pct_basis ?? '' };
  }
  return entries;
}

export function valid_percentage(entry: PercentageInput) {
  return entry && typeof entry.value === 'string' && /^(?:\d+\.?\d*|\.\d+)$/.test(entry.value.trim())
    && Number(entry.value) > 0 && Number(entry.value) <= 100
    && (entry.basis === '구성품 기준' || entry.basis === '완제품 기준');
}

export function percentage_problems(list: Ingredient[], entries: PercentageInputs) {
  const names = new Map(percentage_rows(list).map(({key, label}) => [key, label]));
  return Object.entries(entries).flatMap(([key, entry]) => {
    if (!names.has(key)) return [(entry?.label || '기존 원료') + '의 함량을 새 원료에 다시 입력하거나 이전 값을 지워 주세요.'];
    return valid_percentage(entry) ? [] : [names.get(key) + '의 표시 함량(0% 초과 100% 이하)과 기준을 함께 입력하세요.'];
  });
}

export function with_percentages(list: Ingredient[], entries: PercentageInputs): Ingredient[] {
  const keys = new Map(percentage_rows(list).map(({item, key}) => [item.id, key]));
  return list.map(item => {
    const key = keys.get(item.id);
    if (key === undefined) return item;
    const entry = entries[key];
    if (!valid_percentage(entry)) return { ...item, labeled_pct: null, pct_basis: null };
    return { ...item, labeled_pct: Number(entry.value), pct_basis: entry.basis || null };
  });
}

export function percentage_summary(list: Ingredient[]) {
  return Object.values(stored_percentages(list)).map(x => x.label + ' ' + x.value + '% (' + x.basis + ')').join(', ');
}
