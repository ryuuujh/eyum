// 읽은 값 중 "미리 체크하지 않을" 것 고르기 (Claude, 12/1 리뷰 반영). 여러 파일을 같이 올릴 때도 쓴다.
// ① 자료에 다른 제품이 나온 파일 → 그 파일의 값을 모두 체크하지 않음 ② 구성품 단위(g ↔ mL)가 이번에 바뀌면 그 구성품의 영양값은 기준을 확인할 수 없어 체크하지 않음
// ③ 같은 칸이 앞 파일에도 있으면 뒤 파일 값은 체크하지 않음
import type { Change } from './change';

const unit_of = (s?: string | null) => s?.match(/(g|mL)\b/)?.[1] ?? null;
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
      if (f.others.length) hold[c.key] = `다른 제품(${f.others.join(', ')}) 자료일 수 있어요`;
      else if (/^component:[^:]+:nutrition\./.test(c.key) && unit_changed.has(comp_id(c.key))) hold[c.key] = '구성품 단위가 이번에 바뀌어 영양 기준(100g당 · 100mL당)을 확인할 수 없어요';
      else if (seen.has(c.key)) hold[c.key] = '같은 칸이 앞 파일에도 있어요';
    }
    for (const c of f.changes) if (!hold[c.key]) seen.add(c.key);
    return hold;
  });
}
