// 사람이 고친 곳 찾기 (Claude, 12/8 채채: 원본에서 수정한 부분을 다른 색으로)
// 처음 글(before)과 지금 글(after)을 낱말 단위로 비교해, 지금 글에서 새로 쓰거나 바꾼 낱말의 [시작, 끝) 자리를 돌려준다.
// 지운 글은 지금 글에 자리가 없어 표시하지 않는다. 줄바꿈 \r\n ↔ \n 차이는 고친 것으로 보지 않는다.

const TOKEN = /\s+|[\p{L}\p{N}]+|[^\s\p{L}\p{N}]/gu;
/** 비교가 너무 커지면(낱말 수 곱이 이보다 크면) 앞뒤 같은 부분을 뺀 가운데를 통째로 고친 곳으로 본다 */
const MAX_CELLS = 4_000_000;

type Tok = { text: string; at: number; key: string };
const tokens = (s: string): Tok[] => [...s.matchAll(TOKEN)].map((m) => ({ text: m[0], at: m.index ?? 0, key: /^\s+$/.test(m[0]) ? m[0].replace(/\r/g, '') : m[0] }));

export function edited_ranges(before: string, after: string): [number, number][] {
  if (before === after) return [];
  const a = tokens(before), b = tokens(after);
  let start = 0;
  while (start < a.length && start < b.length && a[start].key === b[start].key) start++;
  let end_a = a.length, end_b = b.length;
  while (end_a > start && end_b > start && a[end_a - 1].key === b[end_b - 1].key) { end_a--; end_b--; }
  const n = end_a - start, m = end_b - start;
  const changed = new Array<boolean>(m).fill(true);
  if (n > 0 && m > 0 && n * m <= MAX_CELLS) {
    // 가장 긴 공통 낱말 줄(LCS): 뒤에서부터 길이를 채우고 앞에서부터 따라가며 같은 낱말을 표시
    const w = m + 1; const len = new Uint32Array((n + 1) * w);
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
      len[i * w + j] = a[start + i].key === b[start + j].key ? len[(i + 1) * w + j + 1] + 1 : Math.max(len[(i + 1) * w + j], len[i * w + j + 1]);
    }
    for (let i = 0, j = 0; i < n && j < m;) {
      if (a[start + i].key === b[start + j].key) { changed[j] = false; i++; j++; }
      else if (len[(i + 1) * w + j] >= len[i * w + j + 1]) i++;
      else j++;
    }
  }
  const out: [number, number][] = [];
  for (let j = 0; j < m; j++) {
    const t = b[start + j];
    if (!changed[j] || /^\s+$/.test(t.text)) continue;
    const last = out.at(-1);
    // 사이에 띄어쓰기만 있으면 한 덩어리로 묶는다
    if (last && /^\s*$/.test(after.slice(last[1], t.at))) last[1] = t.at + t.text.length;
    else out.push([t.at, t.at + t.text.length]);
  }
  return out;
}
