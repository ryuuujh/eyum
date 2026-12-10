// 자료에 '새 구성품'으로 나온 이름을 이미 있는 구성품으로 옮기기 (12/8 채채: 영어 자료의 Rice Cakes가 떡볶이떡-S 옆에 새로 생김)
import type { Change } from './change';
import { NEW_COMP_PREFIX } from './apply_changes';

const NEW_KEY = new RegExp(`^component:${NEW_COMP_PREFIX.replace(/[~]/g, '\\$&')}(.+):([^:]+)$`);

/** 변경 목록 속 새 구성품 이름들 (나온 순서대로) */
export function new_component_names(cs: Change[]): string[] {
  return [...new Set(cs.flatMap((c) => { const m = NEW_KEY.exec(c.key); return m ? [m[1]] : []; }))];
}

/** 새 구성품 이름(from)의 칸을 이미 있는 구성품(to) 칸으로 옮긴다. 이미 같은 칸이 있으면 먼저 읽은 값을 남긴다 */
export function move_new_component<T extends { result?: { changes: Change[] }; picked: string[]; hold: Record<string, string> }>(
  it: T, from: string, to: { id: string; name: string; current: (field: string) => string | null },
): T {
  if (!it.result) return it;
  const rename = new Map<string, string>();
  const seen = new Set(it.result.changes.map((c) => c.key));
  const changes: Change[] = [];
  for (const c of it.result.changes) {
    const m = NEW_KEY.exec(c.key);
    if (!m || m[1] !== from) { changes.push(c); continue; }
    const key = `component:${to.id}:${m[2]}`;
    if (seen.has(key)) continue;   // 같은 구성품 칸을 한국어로도 이미 읽었으면 그 값을 쓴다
    seen.add(key); rename.set(c.key, key);
    changes.push({ ...c, key, scope: to.name, current: to.current(m[2]) });
  }
  const moved = (k: string) => rename.get(k) ?? k;
  const kept = new Set(changes.map((c) => c.key));
  return {
    ...it,
    result: { ...it.result, changes },
    picked: it.picked.map(moved).filter((k) => kept.has(k)),
    hold: Object.fromEntries(Object.entries(it.hold).map(([k, v]) => [moved(k), v] as const).filter(([k]) => kept.has(k))),
  };
}
