// 등록한 값과 자료에서 읽은 부분을 낱말 단위로 맞대어 다른 부분을 표시 (12/9 채채: "원본과 다른 부분은 색을 다르게").
// 글자 · 숫자 덩어리만 비교하고 괄호 · 쉼표 · 띄어쓰기 같은 기호 차이는 무시한다. 화면 표시용이라 저장 · AI 호출 없음.
export type Piece = { text: string; diff: boolean };

// 12/10 PR #50 후속 6(정현님): '-18 °C' ⇄ '18 °C', '<5' ⇄ '>5'가 같은 값으로 보였다 → 숫자 앞의 부호 · 부등호는 숫자와 한 덩어리로 견준다 ('10-18'의 '-'는 범위, '- 16팩'의 '-'는 머리 기호라 붙이지 않는다)
const WORD = /(?<![\p{L}\p{N}])(?:[-−]|[<>≤≥]\s?)\p{N}(?:[.,]?\p{N})*|\p{N}(?:[.,]?\p{N})*|\p{L}+/gu;   // 숫자 덩어리와 글자 덩어리를 따로 (250kcal → 250 · kcal)
const key = (w: string) => w.normalize('NFKC').toLowerCase().replace(/[,\s]/g, '').replace(/−/g, '-');

function split(text: string) {
  const parts: { text: string; word: boolean }[] = [];
  let at = 0;
  for (const m of text.matchAll(WORD)) {
    if (m.index! > at) parts.push({ text: text.slice(at, m.index), word: false });
    parts.push({ text: m[0], word: true });
    at = m.index! + m[0].length;
  }
  if (at < text.length) parts.push({ text: text.slice(at), word: false });
  return parts;
}

/** LCS로 양쪽에서 짝이 맞은 낱말 위치 */
function matched(a: string[], b: string[]) {
  const n = a.length, m = b.length;
  const t = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) t[i][j] = a[i] === b[j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1]);
  const ia = new Set<number>(), ib = new Set<number>();
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { ia.add(i); ib.add(j); i++; j++; }
    else if (t[i + 1][j] >= t[i][j + 1]) i++;
    else j++;
  }
  return { ia, ib };
}

/**
 * value: 등록한 값, evidence: 자료에서 읽은 부분, skip: 다르다고 보지 않을 이름(구성품 이름 · 칸 이름 등).
 * 12/9 채채: 노란 표시는 한 열(등록한 값)에만. 자료에만 있는 낱말은 only_in_evidence로 따로 돌려준다.
 * 한쪽이 다른 쪽의 일부만 옮긴 경우는 짝이 맞은 첫 낱말 ~ 끝 낱말 사이에서만 다르다고 본다.
 * 자료 쪽 '이름표 | 값'의 이름표는 비교하지 않는다.
 */
export function mark_differences(value: string, evidence: string, skip: string[] = []): { value: Piece[]; only_in_evidence: string[]; count: number } {
  const plain = (t: string): Piece[] => (t ? [{ text: t, diff: false }] : []);
  if (!value.trim() || !evidence.trim()) return { value: plain(value), only_in_evidence: [], count: 0 };
  const skip_keys = new Set(skip.flatMap((s) => split(s).filter((p) => p.word).map((p) => key(p.text))));
  const bar = evidence.indexOf('|');
  const label_end = bar >= 0 && bar < 30 ? bar : -1;   // '포장재질 | …' 같은 앞 이름표
  const vp = split(value), ep = split(evidence);
  const vw = vp.flatMap((p, i) => (p.word ? [i] : [])), ew = ep.flatMap((p, i) => (p.word ? [i] : []));
  let pos = 0;
  const e_start = ep.map((p) => { const s = pos; pos += p.text.length; return s; });
  const e_ignored = (i: number) => (label_end >= 0 && e_start[i] < label_end) || skip_keys.has(key(ep[i].text));
  const e_use = ew.filter((i) => !e_ignored(i));
  const { ia, ib } = matched(vw.map((i) => key(vp[i].text)), e_use.map((i) => key(ep[i].text)));
  // 한쪽이 다른 쪽의 일부만 옮긴 경우(끝이 '…'로 잘림 · 낱말 수가 절반도 안 됨): 짝이 맞은 범위 안에서만 다르다고 본다
  const v_partial = /(…|\.\.\.)\s*$/.test(evidence) || e_use.length * 2 < vw.length;
  const e_partial = vw.length * 2 < e_use.length;
  const in_span = (n: number, set: Set<number>, partial: boolean) => !partial || (set.size > 0 && n > Math.min(...set) && n < Math.max(...set));
  const v_diff = new Set(vw.filter((i, n) => !ia.has(n) && !skip_keys.has(key(vp[i].text)) && in_span(n, ia, v_partial)));
  // 자료에만 있는 낱말은 붙어 있는 것끼리 원문 그대로 묶는다 (예: '뚜껑-PP')
  const only_in_evidence: string[] = [];
  let run: number[] = [];
  const flush = () => { if (run.length) only_in_evidence.push(evidence.slice(e_start[run[0]], e_start[run[run.length - 1]] + ep[run[run.length - 1]].text.length)); run = []; };
  e_use.forEach((i, n) => {
    if (!ib.has(n) && in_span(n, ib, e_partial)) { if (run.length && e_use[n - 1] !== run[run.length - 1]) flush(); run.push(i); } else flush();
  });
  flush();
  const out: Piece[] = [];
  vp.forEach((p, i) => {
    const d = v_diff.has(i);
    const last = out[out.length - 1];
    if (last && last.diff === d) last.text += p.text; else out.push({ text: p.text, diff: d });
  });
  // 두 다른 낱말 사이의 기호만 있는 조각은 같이 칠한다 (예: '뚜껑-PP'를 한 덩어리로)
  for (let i = 1; i < out.length - 1; i++) if (!out[i].diff && !/[\p{L}\p{N}]/u.test(out[i].text) && out[i - 1].diff && out[i + 1].diff && out[i].text.length <= 2 && !/[,;]/.test(out[i].text)) out[i].diff = true;
  const pieces = out.reduce<Piece[]>((acc, p) => { const l = acc[acc.length - 1]; if (l && l.diff === p.diff) l.text += p.text; else acc.push({ ...p }); return acc; }, []);
  const only = [...new Set(only_in_evidence)];
  return { value: pieces, only_in_evidence: only, count: v_diff.size + only.length };
}
