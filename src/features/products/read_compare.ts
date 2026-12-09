// 사진을 두 번 받아 적어 서로 다른 곳 표시 (Claude, 12/9 채채 결정 1번)
// 실제 컵또떡 전개도에서 같은 사진을 두 번 읽었더니 지방을 한 번은 6g, 한 번은 0.5g으로 적었다(정답 0.85g).
// AI가 자신 있게 틀린 곳은 읽을 때마다 달라지는 일이 많으므로, 두 결과를 낱말 단위로 맞춰 보고
// 서로 다른 짧은 조각은 "[판독 불가](보이는 글자: 첫째 또는 둘째)"로 바꾼다. 이미 있는 [판독 불가] 강조 · 찾아가기 ·
// 칸 값에서 빼기(strip_unclear)를 그대로 쓴다. 한쪽에만 있는 줄(다른 쪽이 빠뜨린 것)은 표시하지 않는다.
// AI를 부르지 않는다.

const MARK = '[판독 불가]';
const HINT = '(보이는 글자:';
const SEP = new Set(['|', ',', '，', ':', '：', ';', '(', ')', '[', ']', '/', '·']);
// 글머리 기호(● ◎ ※ ①)처럼 글자 · 숫자가 없는 조각은 받아 적을 때마다 달라져도 칸 값과 상관없다
const NO_TEXT = /^[^\p{L}\p{N}]*$/u;
// 조사 하나만 다른 것(원료 ⇄ 원료를)은 칸 값과 상관없다
const PARTICLE = /^(?:을|를|은|는|이|가|의|와|과|도|에|로)$/;

type Token = { norm: string; start: number; end: number; unclear: boolean };

/** 낱말 · 구분 기호 단위로 자른다. [판독 불가](보이는 글자: …)는 통째로 한 낱말 */
export function tokenize(text: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (text.startsWith(MARK, i)) {
      const start = i; i += MARK.length;
      if (text.startsWith(HINT, i)) {
        let depth = 0;
        for (; i < text.length; i++) {
          if (text[i] === '(') depth++;
          else if (text[i] === ')' && --depth === 0) { i++; break; }
          else if (text[i] === '\n') break;
        }
      }
      out.push({ norm: '\u0000', start, end: i, unclear: true });
      continue;
    }
    if (SEP.has(ch)) { out.push({ norm: ch === '，' ? ',' : ch === '：' ? ':' : ch, start: i, end: i + 1, unclear: false }); i++; continue; }
    const start = i;
    while (i < text.length && !/\s/.test(text[i]) && !SEP.has(text[i]) && !text.startsWith(MARK, i)) i++;
    out.push({ norm: text.slice(start, i).toLowerCase(), start, end: i, unclear: false });
  }
  return out;
}

/** 두 낱말 줄의 가장 긴 공통 부분(LCS)으로 짝을 맞춘다. 반환: a 번호 → b 번호 */
function align(a: Token[], b: Token[]): Int32Array {
  const n = a.length, m = b.length;
  const match = new Int32Array(n).fill(-1);
  if (!n || !m || n * m > 4_000_000) return match; // 너무 길면 맞춰 보지 않음
  const dp = new Uint16Array((n + 1) * (m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i * (m + 1) + j] = a[i].norm === b[j].norm ? dp[(i + 1) * (m + 1) + j + 1] + 1 : Math.max(dp[(i + 1) * (m + 1) + j], dp[i * (m + 1) + j + 1]);
    }
  }
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[i].norm === b[j].norm) { match[i] = j; i++; j++; }
    else if (dp[(i + 1) * (m + 1) + j] >= dp[i * (m + 1) + j + 1]) i++;
    else j++;
  }
  return match;
}

export type ReadDiff = { first: string; second: string };

/** 다른 조각이 이 낱말 수보다 길면 줄 순서 차이 · 빠뜨림으로 보고 표시하지 않는다 */
const MAX_RUN = 6;

/** 첫째 받아 적기를 기준으로, 둘째와 다른 짧은 조각을 [판독 불가](보이는 글자: 첫째 또는 둘째)로 바꾼다 */
export function merge_reads(first: string, second: string): { text: string; diffs: ReadDiff[] } {
  const a = tokenize(first), b = tokenize(second);
  const match = align(a, b);
  const diffs: ReadDiff[] = [];
  const edits: { start: number; end: number; text: string }[] = [];
  let i = 0, prev_b = -1;
  while (i < a.length) {
    if (match[i] >= 0) { prev_b = match[i]; i++; continue; }
    const s = i;
    while (i < a.length && match[i] < 0) i++;
    const next_b = i < a.length ? match[i] : b.length;
    const ra = a.slice(s, i), rb = b.slice(prev_b + 1, next_b);
    if (!rb.length || ra.length > MAX_RUN || rb.length > MAX_RUN) continue;       // 한쪽만 있음 · 너무 긴 차이
    if (ra.every((t) => t.unclear || SEP.has(t.norm))) continue;                   // 첫째가 이미 [판독 불가]
    if (ra.every((t) => SEP.has(t.norm)) && rb.every((t) => SEP.has(t.norm))) continue; // 기호만 다름
    const start = ra[0].start, end = ra[ra.length - 1].end;
    const one = first.slice(start, end);
    if (one.includes('\n')) continue;                                             // 줄을 넘는 차이는 줄 나눔 차이
    const two = second.slice(rb[0].start, rb[rb.length - 1].end).replace(/\s*\n\s*/g, ' ');
    const plain = (s2: string) => s2.split(MARK).join('').replace(/\(보이는 글자:\s*/g, '').replace(/\)$/, '').trim();
    const p1 = plain(one), p2 = plain(two);
    const q1 = p1.replace(/\s/g, ''), q2 = p2.replace(/\s/g, '');
    if (q1 === q2 || (NO_TEXT.test(q1) && NO_TEXT.test(q2))) continue;
    if ((q1.startsWith(q2) && PARTICLE.test(q1.slice(q2.length))) || (q2.startsWith(q1) && PARTICLE.test(q2.slice(q1.length)))) continue;
    diffs.push({ first: p1, second: p2 || '?' });
    edits.push({ start, end, text: `${MARK}(보이는 글자: ${p1} 또는 ${p2 || '?'})` });
  }
  let text = first;
  for (const e of edits.reverse()) text = text.slice(0, e.start) + e.text + text.slice(e.end);
  return { text, diffs };
}
