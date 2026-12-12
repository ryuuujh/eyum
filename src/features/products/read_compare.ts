// 사진을 두 번 받아 적어 서로 다른 곳 표시 (Claude, 12/9 채채 결정 1번)
// 실제 컵또떡 전개도에서 같은 사진을 두 번 읽었더니 지방을 한 번은 6g, 한 번은 0.5g으로 적었다(정답 0.85g).
// AI가 자신 있게 틀린 곳은 읽을 때마다 달라지는 일이 많으므로, 두 결과를 낱말 단위로 맞춰 보고
// 서로 다른 짧은 조각은 "[판독 불가](보이는 글자: 첫째 또는 둘째)"로 바꾼다. 이미 있는 [판독 불가] 강조 · 찾아가기 ·
// 칸 값에서 빼기(strip_unclear)를 그대로 쓴다. 한쪽에만 있는 줄(다른 쪽이 빠뜨린 것)은 표시하지 않는다.
// AI를 부르지 않는다.

import { ALLERGENS, CERTS, ORIGINS, bundle_counts, bundle_texts, ean13_ok, flavors_in, has_variant_mark, name_base, other_variant_name, same_name_base, spec_only, strip_unclear, size_marks } from './word_check';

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

/** 한 번에 맞춰 볼 수 있는 크기 (낱말 수의 곱). 이보다 큰 구간은 아래 순서로 나눠서 맞춘다 */
const ALIGN_LIMIT = 4_000_000;
/** 두 낱말 줄의 짝을 맞춘다. 반환: a 번호 → b 번호.
 *  12/9 PR #46 10차: 전에는 낱말 수의 곱이 400만을 넘으면(180행 검사표) 아무것도 맞춰 보지 않아, 둘째 판독의 [판독 불가] 표시가 통째로 사라졌다.
 *  이제 길이와 상관없이 끝까지 맞춘다: ① 앞뒤 같은 부분을 먼저 잇고 ② 남은 구간이 작으면 가장 긴 공통 부분(LCS)
 *  ③ 크면 양쪽에 한 번씩만 나오는 낱말을 기준점으로 잡아 그 사이를 다시 맞추고
 *  ④ 기준점도 없으면(같은 줄이 되풀이되는 긴 표) 앞에서부터 따라가며, 어긋나면 가까운 곳에서 다시 세 낱말이 이어 맞는 자리를 찾아 잇는다 */
function align(a: Token[], b: Token[]): Int32Array {
  const match = new Int32Array(a.length).fill(-1);
  const lcs = (a0: number, a1: number, b0: number, b1: number) => {
    const n = a1 - a0, m = b1 - b0;
    const dp = new Uint16Array((n + 1) * (m + 1));
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        dp[i * (m + 1) + j] = a[a0 + i].norm === b[b0 + j].norm ? dp[(i + 1) * (m + 1) + j + 1] + 1 : Math.max(dp[(i + 1) * (m + 1) + j], dp[i * (m + 1) + j + 1]);
      }
    }
    let i = 0, j = 0;
    while (i < n && j < m) {
      if (a[a0 + i].norm === b[b0 + j].norm) { match[a0 + i] = b0 + j; i++; j++; }
      else if (dp[(i + 1) * (m + 1) + j] >= dp[i * (m + 1) + j + 1]) i++;
      else j++;
    }
  };
  /** 양쪽 구간에 한 번씩만 나오는 낱말 가운데 순서가 서로 어긋나지 않는 가장 긴 묶음 (a 번호, b 번호) */
  const anchors = (a0: number, a1: number, b0: number, b1: number): [number, number][] => {
    const seen = new Map<string, { a: number; b: number; na: number; nb: number }>();
    const usable = (t: Token) => !t.unclear && !SEP.has(t.norm) && !NO_TEXT.test(t.norm);
    for (let i = a0; i < a1; i++) if (usable(a[i])) { const e = seen.get(a[i].norm) ?? { a: -1, b: -1, na: 0, nb: 0 }; e.a = i; e.na++; seen.set(a[i].norm, e); }
    for (let j = b0; j < b1; j++) if (usable(b[j])) { const e = seen.get(b[j].norm); if (e) { e.b = j; e.nb++; } }
    const pairs = [...seen.values()].filter((e) => e.na === 1 && e.nb === 1).map((e) => [e.a, e.b] as [number, number]).sort((x, y) => x[0] - y[0]);
    // b 번호가 늘어나기만 하는 가장 긴 묶음
    const tails: number[] = []; const back = new Int32Array(pairs.length).fill(-1);
    pairs.forEach(([, j], k) => {
      let lo = 0, hi = tails.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (pairs[tails[mid]][1] < j) lo = mid + 1; else hi = mid; }
      if (lo > 0) back[k] = tails[lo - 1];
      tails[lo] = k;
    });
    const out: [number, number][] = [];
    for (let k = tails.length ? tails[tails.length - 1] : -1; k >= 0; k = back[k]) out.push(pairs[k]);
    return out.reverse();
  };
  const follow = (a0: number, a1: number, b0: number, b1: number) => {
    const WINDOW = 64, RUN = 3;
    const resync = (x: number, y: number) => { let k = 0; while (k < RUN && x + k < a1 && y + k < b1 && a[x + k].norm === b[y + k].norm) k++; return k === RUN || (k > 0 && (x + k === a1 || y + k === b1)); };
    let i = a0, j = b0;
    while (i < a1 && j < b1) {
      if (a[i].norm === b[j].norm) { match[i] = j; i++; j++; continue; }
      let moved = false;
      for (let d = 1; d <= WINDOW && !moved; d++) for (let di = 0; di <= d; di++) if (resync(i + di, j + d - di)) { i += di; j += d - di; moved = true; break; }
      if (!moved) { i++; j++; }
    }
  };
  const region = (a0: number, a1: number, b0: number, b1: number) => {
    while (a0 < a1 && b0 < b1 && a[a0].norm === b[b0].norm) { match[a0] = b0; a0++; b0++; }
    while (a1 > a0 && b1 > b0 && a[a1 - 1].norm === b[b1 - 1].norm) { a1--; b1--; match[a1] = b1; }
    if (a0 === a1 || b0 === b1) return;
    if ((a1 - a0) * (b1 - b0) <= ALIGN_LIMIT) { lcs(a0, a1, b0, b1); return; }
    const fixed = anchors(a0, a1, b0, b1);
    if (fixed.length) {
      let pa = a0, pb = b0;
      for (const [i, j] of fixed) { region(pa, i, pb, j); match[i] = j; pa = i + 1; pb = j + 1; }
      region(pa, a1, pb, b1);
      return;
    }
    follow(a0, a1, b0, b1);
  };
  region(0, a.length, 0, b.length);
  return match;
}
export type ReadDiff = { first: string; second: string };

// 12/9 채채 화면: 조리법 · 주의 문구 같은 긴 문장은 두 번 읽을 때마다 조사 · 어미가 조금씩 달라 [판독 불가]가 26곳씩 생김.
// 등록 칸과 상관있는 차이만 표시한다: 숫자가 있거나, 칸 이름이 있는 줄이거나, 영문 대문자 코드(CUP-TOTTEOK)인 것
const FIELD_LINE = /제품명|식품\s*유형|내용량|원재료|원산지|함유|알레르기|알러지|보관|소비\s*기한|유통\s*기한|품목|보고\s*번호|제조원|제조사|판매원|수입원|포장\s*재질|재질|영양|열량|나트륨|탄수화물|당류|지방|단백질|콜레스테롤|식이섬유|바코드|인증|ingredient|nutrition|allergen|contains|net\s*w|manufactur|product\s*name|best\s*before|expir|제조\s*국|원산국|생산국|국가|수입자|수출자|유형|중량|용량|구성|성분|첨가|품명|규격|인분|HS|origin|country|made\s*in|product\s*of|weight|volume|storage|import|export/i;
// 12/9 PR #46 9차: 칸 이름을 하나씩 늘어놓는 방식은 빠진 이름(제조국)이 생긴다 ('제조국: [판독 불가: 베트남]'이 '제조국: 베트남'으로 풀려 값이 됨).
// '이름표: 값' 모양의 줄은 이름표가 무엇이든 칸으로 본다. 조리법 · 주의 문구 이름표만 문장으로 본다
const PROSE_LABEL = /조리|만드는|드시는|먹는|섭취|주의|경고|안내|참고|tip|cook|direction|how\s*to|caution|warning|note/i;
const LABEL_LINE = /^\s*(?:[-•·*]\s*)?([^:：|]{1,24})[:：]/;
export function is_field_line(line: string): boolean {
  const plain = line.replace(/\[판독 불가\](?:\(보이는 글자:[^)]*\))?/g, ' ');
  if (FIELD_LINE.test(plain) || plain.includes('|')) return true;
  const label = LABEL_LINE.exec(plain)?.[1];
  return !!label && !PROSE_LABEL.test(label) && !/^\s*\d+\s*$/.test(label);
}
// 원산지 · 알레르기 · 인증 낱말은 문장 안에 있어도 값이 된다 ('[판독 불가: 베트남]산 쌀') → 표시를 풀지 않는다
const VALUE_WORD = new RegExp([...ORIGINS, ...ALLERGENS, ...CERTS].map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'i');
function matters(line: string, one: string, two: string): boolean {
  return /\d/.test(one + two) || is_field_line(line) || /[A-Z]{2,}/.test(one + two) || VALUE_WORD.test(one + two);
}

/** 다른 조각이 이 낱말 수보다 길면 줄 순서 차이 · 빠뜨림으로 보고 표시하지 않는다 */
const MAX_RUN = 6;

/** 첫째 받아 적기를 기준으로, 둘째와 다른 짧은 조각을 [판독 불가](보이는 글자: 첫째 또는 둘째)로 바꾼다 */
export function merge_reads(first: string, second: string): { text: string; diffs: ReadDiff[] } {
  const a = tokenize(first), b = tokenize(second);
  const match = align(a, b);
  const diffs: ReadDiff[] = [];
  const edits: { start: number; end: number; text: string }[] = [];
  const plain = (s2: string) => s2.split(MARK).join('').replace(/\(보이는 글자:\s*/g, '').replace(/\)$/, '').trim();
  // 7차: 미만 · 이상 기호(<, ≤, >, ±, ~)는 글자가 없어도 뜻을 바꾼다 ('10 mg' ⇄ '< 10 mg')
  const SIGN = /[<>≤≥≦≧＜＞±~∼]/;
  const minor = (ts: Token[], src: string) => ts.every((t) => !t.unclear && !SIGN.test(t.norm) && (SEP.has(t.norm) || NO_TEXT.test(t.norm) || PARTICLE.test(src.slice(t.start, t.end))));
  const one_line = (src: string, from: number, to: number) => !src.slice(from, to).includes('\n');
  const anchored = new Set<number>();
  // 12/9 PR #46 6차: 한쪽에만 낱말이 더 있는 경우('냉동' ⇄ '냉동 금지')도 표시한다. 같은 줄에서 바로 옆 낱말이 서로 맞을 때만
  // (줄 전체를 한쪽이 빠뜨린 것은 전처럼 표시하지 않는다). 뜻을 뒤집는 낱말(금지 · 불가 · 무)이 한 번만 읽혀도 값으로 쓰지 않게
  const extra_in_second = (rb: Token[], ap: number, an: number) => {
    if (!rb.length || rb.length > MAX_RUN || minor(rb, second)) return;
    const from = rb[0].start, to = rb[rb.length - 1].end;
    if (!one_line(second, from, to)) return;
    const extra = second.slice(from, to).trim();
    // 11차: 둘째가 옆에 [판독 불가]를 더 적었으면(못 읽은 글자가 더 있음) 옆 낱말을 '보이는 글자'만 남기고 표시한다
    const unsure = rb.some((t) => t.unclear);
    const put = (at: number, text: (word: string) => string) => {
      if (anchored.has(at) || a[at].unclear) return false;
      anchored.add(at);
      const word = first.slice(a[at].start, a[at].end);
      diffs.push({ first: word, second: unsure ? MARK : text(word) });
      edits.push({ start: a[at].start, end: a[at].end, text: unsure ? `${MARK}(보이는 글자: ${word})` : `${MARK}(보이는 글자: ${word} 또는 ${text(word)})` });
      return true;
    };
    if (ap >= 0 && one_line(second, b[match[ap]].end, from) && put(ap, (w) => `${w} ${extra}`)) return;
    if (an >= 0 && one_line(second, to, b[match[an]].start)) put(an, (w) => `${extra} ${w}`);
  };
  /** 줄바꿈을 기준으로 나눈 낱말 묶음 */
  const lines_of = (ts: Token[], src: string) => {
    const out: Token[][] = [];
    ts.forEach((t, k) => { if (k === 0 || !one_line(src, ts[k - 1].end, t.start)) out.push([]); out[out.length - 1].push(t); });
    return out;
  };
  /** 서로 다른 조각 한 쌍(첫째의 한 줄 안)을 견줘 표시한다 */
  const compare = (ra: Token[], rb: Token[]) => {
    if (ra.length > MAX_RUN || rb.length > MAX_RUN) return;                        // 너무 긴 차이
    if (ra.every((t) => t.unclear || SEP.has(t.norm))) return;                     // 첫째가 이미 [판독 불가]
    if (ra.every((t) => SEP.has(t.norm)) && rb.every((t) => SEP.has(t.norm))) return; // 기호만 다름
    const start = ra[0].start, end = ra[ra.length - 1].end;
    const one = first.slice(start, end);
    if (one.includes('\n')) return;                                               // 줄을 넘는 차이는 줄 나눔 차이
    const two = second.slice(rb[0].start, rb[rb.length - 1].end).replace(/\s*\n\s*/g, ' ');
    const p1 = plain(one), p2 = plain(two);
    const q1 = p1.replace(/\s/g, ''), q2 = p2.replace(/\s/g, '');
    // 9차: 둘째 판독이 같은 글자를 [판독 불가: 베트남]으로 적었으면(읽긴 했지만 자신 없음) 첫째가 또렷이 적었어도 표시를 남긴다.
    // (전에는 보이는 글자가 같다고 표시를 버려 '제조국: 베트남'이 값이 됐다. 조리법 같은 문장의 표시는 relax_unclear가 다시 푼다)
    if (q1 && q1 === q2 && rb.some((t) => t.unclear)) {
      diffs.push({ first: p1, second: MARK });
      edits.push({ start, end, text: `${MARK}(보이는 글자: ${p1})` });
      return;
    }
    if (q1 === q2 || (NO_TEXT.test(q1) && NO_TEXT.test(q2))) return;
    if ((q1.startsWith(q2) && PARTICLE.test(q1.slice(q2.length))) || (q2.startsWith(q1) && PARTICLE.test(q2.slice(q1.length)))) return;
    const line_start = first.lastIndexOf('\n', start - 1) + 1, line_end = first.indexOf('\n', end);
    if (!matters(first.slice(line_start, line_end < 0 ? first.length : line_end), p1, p2)) return;
    diffs.push({ first: p1, second: p2 || '?' });
    edits.push({ start, end, text: `${MARK}(보이는 글자: ${p1} 또는 ${p2 || '?'})` });
  };
  let i = 0, prev_b = -1, last_a = -1;
  while (i < a.length) {
    if (match[i] >= 0) {
      if (last_a === i - 1) extra_in_second(b.slice(prev_b + 1, match[i]), last_a, i);
      prev_b = match[i]; last_a = i; i++; continue;
    }
    const s = i;
    while (i < a.length && match[i] < 0) i++;
    const next_b = i < a.length ? match[i] : b.length;
    const ra = a.slice(s, i), rb = b.slice(prev_b + 1, next_b);
    if (!rb.length) {
      // 첫째에만 낱말이 더 있음 ('냉동 금지' ⇄ '냉동'): 같은 줄 옆 낱말이 맞을 때만 표시
      const start = ra[0].start, end = ra[ra.length - 1].end;
      const beside = (s > 0 && match[s - 1] >= 0 && one_line(first, a[s - 1].end, start)) || (i < a.length && one_line(first, end, a[i].start));
      if (ra.length <= MAX_RUN && beside && one_line(first, start, end) && !minor(ra, first) && !ra.every((t) => t.unclear || SEP.has(t.norm))) {
        const word = plain(first.slice(start, end));
        diffs.push({ first: word, second: '(없음)' });
        edits.push({ start, end, text: `${MARK}(보이는 글자: ${word} 또는 없음)` });
      }
      continue;
    }
    // 11차: 다른 곳이 두 줄 이상에 걸치면('제조국: 베트남 / 검사일' ⇄ '제조국: [판독 불가] / 검수일') 전에는 '줄 나눔 차이'로 보고 통째로 넘어가
    // 둘째 판독의 [판독 불가]도, 서로 다르게 읽은 값(베트남 ⇄ 태국)도 사라졌다. 줄 단위로 나눠 같은 자리 줄끼리 견준다.
    // 줄 수가 서로 다르면 자리를 맞출 수 없으므로, 맞은 낱말에 이어지는 첫 줄 · 끝 줄만 견준다 (나머지 [판독 불가]는 아래 guard가 챙긴다)
    const la = lines_of(ra, first), lb = lines_of(rb, second);
    if (la.length === 1) compare(ra, rb);
    else if (la.length === lb.length) la.forEach((seg, k) => compare(seg, lb[k]));
    else {
      const head = s > 0 && match[s - 1] >= 0 && one_line(first, a[s - 1].end, ra[0].start) && one_line(second, b[prev_b].end, rb[0].start);
      const tail = i < a.length && one_line(first, ra[ra.length - 1].end, a[i].start) && one_line(second, rb[rb.length - 1].end, b[next_b].start);
      if (head) compare(la[0], lb[0]);
      if (tail && lb.length > (head ? 1 : 0)) compare(la[la.length - 1], lb[lb.length - 1]);
    }
  }
  if (last_a === a.length - 1 && a.length) extra_in_second(b.slice(prev_b + 1), last_a, -1);
  // 11차 불변식: 둘째 판독이 [판독 불가]로 적은 자리는, 첫째가 또렷이 적었더라도 표시 없이 사라지면 안 된다.
  // 위에서 표시하지 못한 것(차이가 길거나, 줄 수가 달라 자리를 못 맞춘 것)을 여기서 챙긴다:
  // 둘째의 같은 줄에서 앞(없으면 뒤)의 맞은 낱말을 기준으로 첫째의 그 줄 나머지를 표시하고, 기준이 없으면 그 사이의 첫째 글 전체를 줄마다 표시한다
  const back = new Int32Array(b.length).fill(-1);
  match.forEach((j, k) => { if (j >= 0) back[j] = k; });
  const covered = (from: number, to: number) => edits.some((e) => e.start < to && from < e.end);
  for (let j = 0; j < b.length; j++) {
    if (!b[j].unclear || back[j] >= 0) continue;
    let pb = j - 1; while (pb >= 0 && back[pb] < 0) pb--;
    let nb = j + 1; while (nb < b.length && back[nb] < 0) nb++;
    const run = a.slice(pb >= 0 ? back[pb] + 1 : 0, nb < b.length ? back[nb] : a.length);
    // 둘째의 같은 줄에 맞은 낱말이 있으면 그 낱말이 기준: 첫째의 그 줄에서 기준 바로 뒤(앞)의 낱말들 —
    // 둘째의 그 줄에 짝이 있는 낱말이 나오기 전까지 (짝이 없는 낱말 + 짝이 둘째의 다른 줄에 잡힌 낱말: '인증: 대한민국' ⇄ '인증: [판독 불가] / 검수자: 대한민국').
    // 그런 낱말이 없으면 기준 낱말 자체('제조국: 베트남' ⇄ '제조국: 베트남 [판독 불가]': 못 읽은 글자가 더 있다),
    // 기준이 기호뿐이면(첫째가 값을 다음 줄에 적음) 그 사이의 첫째 글 전체
    const prev_same = pb >= 0 && one_line(second, b[pb].end, b[j].start);
    const next_same = !prev_same && nb < b.length && one_line(second, b[j].end, b[nb].start);
    const on_line = (k: number) => match[k] >= 0 && one_line(second, Math.min(b[j].start, b[match[k]].start), Math.max(b[j].end, b[match[k]].end));
    const beside: Token[] = [];
    if (prev_same) for (let k = back[pb] + 1; k < a.length && one_line(first, a[back[pb]].end, a[k].start) && !on_line(k); k++) beside.push(a[k]);
    if (next_same) for (let k = back[nb] - 1; k >= 0 && one_line(first, a[k].end, a[back[nb]].start) && !on_line(k); k--) beside.unshift(a[k]);
    const anchor = prev_same ? a[back[pb]] : next_same ? a[back[nb]] : undefined;
    const range = beside.length ? beside : anchor && !anchor.unclear && !SEP.has(anchor.norm) ? [anchor] : run;
    if (!range.length) continue;
    if (covered(range[0].start, range[range.length - 1].end)) continue;
    for (const seg of lines_of(range, first)) {
      const start = seg[0].start, end = seg[seg.length - 1].end;
      if (seg.every((t) => t.unclear || SEP.has(t.norm)) || covered(start, end)) continue;
      const word = plain(first.slice(start, end));
      diffs.push({ first: word, second: MARK });
      edits.push({ start, end, text: `${MARK}(보이는 글자: ${word})` });
    }
  }
  edits.sort((x, y) => x.start - y.start);
  let text = first;
  for (const e of edits.reverse()) text = text.slice(0, e.start) + e.text + text.slice(e.end);
  return { text, diffs };
}

/** 등록 칸과 상관없는 문장(조리법 · 주의 문구)의 [판독 불가](보이는 글자: …)는 보이는 글자로 되돌린다 (12/9 채채 화면: 조각 4에 26곳).
 *  숫자가 있거나, 칸 이름이 있는 줄이거나, 대문자 코드이거나, 안 보이는 글자(?)가 있으면 그대로 둔다 */
// 12/9 스스로 점검: '칸 이름이 없는 줄은 문장'으로 보던 규칙이 이름표 없는 값 줄의 표시까지 풀었다
// ('본 제품은 [판독 불가: 가상식품]에서 만들었습니다' → 제조원, '[판독 불가: 캐슈넛] 사용 제품과 같은 시설' → 교차접촉, 'Distributed by …', 이름표 없는 원재료 · 제품명 줄).
// 이제 거꾸로 본다: 조리법 · 주의 문구라고 확인되는 줄만 푼다. 확인되지 않으면 표시를 그대로 둔다.
//  ① 조리법 · 주의 이름표가 붙은 줄, 그 제목 아래로 이어지는 줄(칸 줄 · 빈 줄 · 조각 머리 전까지) 가운데 조리 동작 · 문장 끝이 보이는 줄, 높임말로 끝나는 문장
//  ② 그 가운데서도 값이 될 수 있는 말(제조 · 판매 · 원산지 · 시설 · 함유 · 보관 · 기한 · 인증 · 원료 · 중량 …)이 있는 줄은 풀지 않는다
const PROSE_HEAD = /^\s*(?:[-•·*■□▶◆◇※]\s*)?(?:조리\s*(?:방법|법|예)|만드는\s*(?:방법|법)|드시는\s*(?:방법|법)|먹는\s*(?:방법|법)|섭취\s*방법|(?:취급\s*(?:상\s*)?)?주의(?:\s*사항)?|경고|how\s*to\s*(?:cook|prepare|use)|cooking\s*(?:instructions?|directions?)|directions?|preparation|cautions?|warnings?)\s*[:：]?\s*$/i;
const POLITE_END = /(?:니다|세요|시오|어요|아요|해요)[\s.!。)]*$/;
const COOK_WORD = /니다|세요|시오|넣고|넣어|넣은|붓고|부어|부은|끓여|끓인|끓는|끓이|저어|섞어|익혀|데워|데우|뜯어|기다리|\b(?:add|stir|boil|pour|heat|mix|serve|cook|simmer|microwave|drain|open|remove|wait|enjoy)\b/i;
const VALUE_CUE = /제조|생산|가공|만들|만든|판매|유통|수입|수출|원산|국산|⟦⟧\s*산(?![가-힣])|시설|함유|포함|사용|인증|유기|보관|냉동|냉장|상온|실온|기한|원료|원재료|알레르기|알러지|무게|중량|용량|내용량|made|product\s+of|origin|manufactur|produc|distribut|import|export|packed|sold|contain|certif|halal|kosher|organic|keep|store|storage|frozen|refrigerat|expir|best\s*before|use\s*by|ingredient|allerg|weight|\bnet\b/i;
export function relax_unclear(text: string): { text: string; relaxed: number } {
  let relaxed = 0;
  let in_prose = false;
  const out = text.split('\n').map((line) => {
    const plain = line.replace(/\[판독 불가\](?:\(보이는 글자:[^)\n]*\))?/g, '⟦⟧');
    const label = LABEL_LINE.exec(plain)?.[1];
    const prose_label = !!label && PROSE_LABEL.test(label) && !FIELD_LINE.test(label);
    if (PROSE_HEAD.test(plain) || prose_label) in_prose = true;
    else if (!plain.trim() || /^\s*\[조각 \d+\]\s*$/.test(plain) || is_field_line(line)) in_prose = false;
    if (is_field_line(line)) return line;
    if (VALUE_CUE.test(plain)) return line;
    if (!(prose_label || POLITE_END.test(plain) || (in_prose && COOK_WORD.test(plain)))) return line;
    const tokens = tokenize(line);
    // 9차: 또렷한 낱말이 하나뿐이거나 없는 짧은 줄(이름표 없이 값만 적힌 줄: 제품명 · 식품유형 · 나라 이름)은 문장이 아니다 → 표시를 풀지 않는다
    if (tokens.filter((t) => !t.unclear && !SEP.has(t.norm) && !NO_TEXT.test(t.norm)).length < 2) return line;
    let next = line;
    for (const t of [...tokens].reverse()) {
      if (!t.unclear) continue;
      const raw = line.slice(t.start, t.end);
      const m = /^\[판독 불가\]\(보이는 글자:\s*([\s\S]*)\)$/.exec(raw);
      if (!m) continue;
      const seen = m[1].trim();
      if (!seen || /[?？…]|\d|[A-Z]{2,}/.test(seen) || VALUE_WORD.test(seen) || /^(?:실제로\s*)?(?:보이는|읽힌)\s*글자$/.test(seen)) continue;
      next = next.slice(0, t.start) + seen + next.slice(t.end);
      relaxed++;
    }
    return next;
  });
  return { text: out.join('\n'), relaxed };
}

/** [판독 불가]가 몰린 조각 기준 (12/9 채채 결정): 10곳 이상이거나, 그 조각 항목(12/10부터 줄이 아니라 쉼표 · 칸으로 나눈 항목)의 30% 이상에 [판독 불가]가 있으면
 *  그 조각은 칸 뽑기 AI로 보내지 않고 "직접 입력" 안내만 띄운다. 한두 곳만 있는 조각은 그 자리만 [판독 불가]로 둔다 */
export const HEAVY_UNCLEAR = { count: 10, ratio: 0.3 };

type PieceSection = { piece: number; start: number; end: number; count: number; items: number; unclear_items: number };

function piece_sections(text: string): PieceSection[] {
  const heads = [...text.matchAll(/^\[조각 (\d+)\][ \t]*$/gm)];
  return heads.map((m, i) => {
    const start = m.index!, end = heads[i + 1]?.index ?? text.length;
    const body = text.slice(start + m[0].length, end);
    // 12/10 채채(Open Food Facts 측정): 원재료처럼 한 줄에 수십 개를 이어 적은 글은 [판독 불가] 서너 곳만 있어도 '줄의 30%'가 넘어 조각째 비워졌다
    // (된장 원재료 줄 4개 중 2줄 → 0/35). 줄 대신 쉼표 · 칸(|) · 줄로 나눈 항목으로 센다. '(보이는 글자: …)' 후보는 항목으로 세지 않는다
    const items = body.replace(/\(보이는 글자:[^)\r\n]*\)/g, '').split(/[,，|\r\n]/).filter((l) => l.trim());
    return { piece: Number(m[1]), start, end, count: body.split(MARK).length - 1, items: items.length, unclear_items: items.filter((l) => l.includes(MARK)).length };
  });
}

/** 조각마다 본문과 [판독 불가] 수 (흐린 조각에서 읽은 값을 보류할 때 씀) */
export function piece_bodies(text: string): { piece: number; count: number; body: string }[] {
  return piece_sections(text).map((s) => ({ piece: s.piece, count: s.count, body: text.slice(s.start, s.end) }));
}

/** [판독 불가]가 몰린 조각들 (사람이 고쳐 쓰면 줄어들어 다시 쓰인다) */
export function heavy_unclear_pieces(text: string): { piece: number; count: number }[] {
  // 줄이 몇 개 안 되는 조각에서 한두 곳으로 30%가 넘는 것은 빼지 않도록 3곳 이상일 때만 비율을 본다
  return piece_sections(text).filter((s) => s.count >= HEAVY_UNCLEAR.count
    || (s.items > 0 && s.count >= 3 && s.unclear_items / s.items >= HEAVY_UNCLEAR.ratio)).map(({ piece, count }) => ({ piece, count }));
}

/** 12/9 채채: 조각을 비워도 끝자리 검증이 맞는 13자리 바코드 줄은 남긴다 (컵또떡 조각 4: 바코드는 또렷한데 조각째 빠져 매번 직접 입력).
 *  이름표가 없으면 칸 뽑기가 알아보게 '바코드: 8809990915316'으로 적는다 */
// 12/9 밤 채채: 줄 앞에 '[[판독 불가](보이는 글자: 바코드 또는 마크)]'가 붙어도 숫자가 또렷하면 남긴다 (표시를 뺀 뒤 끝자리 검증). 늘 '바코드: 숫자'로 적는다
function barcode_line(line: string): string | null {
  const m = strip_unclear(line, ' ').match(/(?<!\d)\d(?:[ -]?\d){12}(?!\d)/);
  const digits = m?.[0].replace(/\D/g, '') ?? '';
  if (!m || !ean13_ok(digits)) return null;
  return `바코드: ${digits}`;
}
// 12/10 PR #50 리뷰: 사진을 받아 적는 단계(prepare_material)는 어느 제품 자료인지 아직 모른다(mine 없음). 그때 이름표 없는 제목 줄
//  '가상 떡볶이 100g 3팩'을 조각째 비우면, 나중에 읽을 때 다른 규격 자료인지 알 길이 없어 남은 조각의 소비기한이 2팩 제품에 들어갔다.
//  → 제품 이름을 모를 때는 '제목처럼 보이는 줄'(또렷하고 짧고, 값 줄 · 표 줄이 아니고, 규격이나 맛이 적힌 줄)을 모두 남긴다.
//  남긴 줄은 읽을 때 variant_title이 등록된 이름과 견준다. 값 줄(내용량: 300g · 나트륨 500mg)은 남기지 않는다 — 비운 조각의 값은 쓰지 않기로 했다
// 12/10 PR #50 재검토: 제목 '단백질바 100g 3팩'이 영양소 이름 '단백질'로 시작한다고 값 줄로 보고 지웠다 (값 줄인지를 줄 머리 낱말만으로 판단).
//  → 값 줄은 '이름표가 낱말로 끝나고 바로 숫자가 오는 줄'만이다 ('단백질 3 g' · '내용량 300g' · 'Net Wt. 300 g').
//    이름표 글자가 더 긴 낱말의 앞부분이거나(단백질바 · 에너지바) 이름표와 숫자 사이에 다른 낱말이 있으면(단백질 쉐이크 250ml 6입 · Fat Free Milk 1L) 제목이다
const VALUE_LABEL = '(?:총\\s*내용량|내용량|순\\s*중량|중량|용량|1\\s*회\\s*제공량|제공량|열량|에너지|나트륨|탄수화물|당류|포화\\s*지방|트랜스\\s*지방|지방|콜레스테롤|단백질|식이\\s*섬유|칼슘'
  + '|net\\s*(?:wt\\.?|weight)|weight|volume|serving(?:\\s*size)?|energy|calories|sodium|(?:total\\s*|saturated\\s*|trans\\s*)?fat|protein|carbohydrates?|carbs?|(?:total\\s*)?sugars?|cholesterol|calcium)';
const VALUE_ROW = new RegExp(`^\\s*(?:[-•·*]\\s*)?${VALUE_LABEL}(?![가-힣A-Za-z])\\s*[(（]?\\s*(?:약\\s*|about\\s*)?\\d`, 'i');
const plain_line = (l: string) => l.trim().length > 0 && l.length <= 80 && !l.includes(MARK) && !/[:：|\t]/.test(l) && !VALUE_ROW.test(l) && !/[.。]\s*$/.test(l);
const title_like = (l: string) => plain_line(l) && has_variant_mark(l);
// 12/10 PR #50 3차(정현님): '단백질바 100g' / '3팩', '제품명: 단백질바' / '100g 3팩'을 한 제목으로 잇지 못했다 — 윗줄에 규격이 조금이라도 있거나 이름표가 붙으면 이름 줄로 보지 않았다.
//  → 이름 줄의 조건을 '이름 몸통이 있는 짧은 줄'로 넓힌다 (규격 · 맛이 일부 적혀 있어도, 제품명 이름표가 붙어 있어도 된다). 아래로 이어지는 규격 · 맛만 적힌 줄은 모두 잇는다
const name_line = (l: string | undefined) => !!l && l.trim().length <= 60 && !l.includes(MARK) && !/^\s*\[조각 \d+\]\s*$/.test(l)
  && (PRODUCT_NAME_LINE.test(l) ? !/[|\t]/.test(l) : plain_line(l)) && !!name_base(l.replace(PRODUCT_NAME_LINE, ''));
const spec_line = (l: string | undefined) => !!l && plain_line(l) && spec_only(l);
/** 이름 줄과 그 위아래에 붙은 규격 · 맛만 적힌 줄들을 이어 읽은 제목들 ('가상 떡볶이' / '100g 3팩', '단백질바 100g' / '3팩', '3팩' / '단백질바 100g').
 *  빈 줄은 건너뛴다. start~end 줄이 한 제목 */
function split_titles(lines: string[]): { start: number; end: number; text: string; parts: string[] }[] {
  const at = lines.flatMap((l, i) => (l.trim() ? [i] : []));   // 글이 있는 줄의 자리
  const out: { start: number; end: number; text: string; parts: string[] }[] = [];
  let free = 0;   // 앞 제목이 쓰지 않은 첫 자리
  for (let k = 0; k < at.length; k += 1) {
    if (k < free || !name_line(lines[at[k]]) || spec_line(lines[at[k]])) continue;
    let last = k;
    while (last + 1 < at.length && last - k < 3 && spec_line(lines[at[last + 1]])) last += 1;
    let first = k;
    while (first - 1 >= free && k - first < 2 && spec_line(lines[at[first - 1]])) first -= 1;
    if (first === last) continue;
    const parts = [k, ...range(first, k), ...range(k + 1, last + 1)].map((j) => lines[at[j]].trim());
    out.push({ start: at[first], end: at[last], parts, text: parts.join(' ') });
    free = last + 1; k = last;
  }
  return out;
}
const range = (from: number, to: number) => Array.from({ length: Math.max(0, to - from) }, (_, n) => from + n);
// 12/10 스스로 점검: 제목 줄의 모양을 하나씩 늘려도 '단백질바 | 100g 3팩'(표 칸) · '수량: 3팩' · '총 3팩' · '3팩입' · 이름과 규격 사이에 다른 줄이 낀 제목이 계속 샜다.
//  → 줄 모양을 맞추는 대신, 사진에 '규격만 따로 적힌 자리'의 묶음 수 · 맛을 모두 모아 등록된 이름의 것과 견준다 (variant_title의 사진 검사).
//    비우는 조각에서도 그 표기만은 남긴다 (값 줄 전체가 아니라 '3팩' 같은 표기만 — 비운 조각의 값은 쓰지 않는다)
const SPEC_FILLER = /총|new|입(?![가-힣])|[^\s\w가-힣×✕✖⨯*+\-()[\].,/]/gi;
// 12/10 PR #50 4차(정현님): '1회 제공량: 2개'의 2개를 묶음 수로 세어, 3팩 사진이 2팩 제품과 같은 표기가 있는 것으로 통과했다.
//  → 이름표가 붙은 칸은 규격을 적는 이름표(수량 · 구성 · 포장 · 규격 · 내용량 · 맛 · 제품명)일 때만 센다. 모르는 이름표(1회 제공량 · 섭취량 · 입수 · 적재 …)의 숫자는 세지 않는다
const SPEC_LABEL = /^\s*(?:[-•·*]\s*)?(?:총\s*)?(?:수량|구성|세트\s*구성|묶음|포장|포장\s*단위|규격|내용량|중량|용량|맛|종류|제\s*품\s*명|품\s*명|상품\s*명|quantity|qty|pack(?:age)?|size|contents?|flavou?r|product(?:\s*name)?)\s*$/i;
/** 한 줄에서 '규격만 적힌 칸'들 (칸 구분: | · 탭 · 쌍점). 이름표가 붙은 칸은 규격을 적는 이름표일 때만 */
function spec_cells(line: string, names?: string[]): { value: string; label: string | null }[] {
  if (line.includes(MARK) || line.length > 80 || /^\s*\[조각 \d+\]\s*$/.test(line)) return [];
  // 쌍점 앞은 이름표다. 표 칸(| · 탭)은 앞 칸이 글자뿐이면 이름표로 본다
  return line.split(/[|\t]/).flatMap((cell, i, cells) => {
    const parts = cell.split(/[:：]/);
    const label = parts.length > 1 ? parts[0] : i > 0 && !/\d/.test(cells[i - 1]) && /[가-힣A-Za-z]/.test(cells[i - 1]) ? cells[i - 1].split(/[:：]/).pop()!
      : i > 1 && !/\d/.test(cells[0]) && /[가-힣A-Za-z]/.test(cells[0]) ? cells[0].split(/[:：]/).pop()! : null;   // 한 줄의 뒤 칸들도 첫 칸(이름 칸 · 이름표)의 것이다 ('단백질바 | 3팩 | 200g')
    const value = parts.length > 1 ? parts.slice(1).join(' ') : cell;
    if (!value.trim() || !spec_only(value.replace(SPEC_FILLER, ' '))) return [];
    // 이름표가 없으면 그대로, 있으면 규격 이름표 · 이름 칸(제목이 표 칸으로 적힌 것)일 때만
    // 이름 칸은, 등록된 이름을 알 때는 그 이름과 몸통이 같은 칸만 ('유통: 2 box'의 '유통'은 이름 칸이 아니다)
    if (label !== null && !SPEC_LABEL.test(label) && !(names ? names.some((n) => same_name_base(label, n)) : title_cell(label))) return [];
    return [{ value, label: label?.trim() ?? null }];
  });
}
/** 표 칸으로 적힌 제목의 이름 칸인가 ('단백질바 | 100g 3팩'의 '단백질바'): 값 이름표(쌍점 · 숫자 · 영양소 · 날짜 말)가 아닌 짧은 글 */
const NOT_TITLE_WORD = /제공량|섭취|분량|입수|박스|상자|카톤|ctn|carton|case|팔레트|pallet|적재|outer|inner|기한|일자|보관|조리|serving|per|daily|store|cook/i;
const VALUE_NAME = new RegExp(`^\\s*${VALUE_LABEL}(?![가-힣A-Za-z])`, 'i');
const title_cell = (label: string) => label.trim().length <= 30 && !NOT_TITLE_WORD.test(label) && !VALUE_NAME.test(label) && !!name_base(label);
/** 비우는 조각에 남길 규격 표기 (묶음 수 · 맛만) */
// 이름표 · 표 칸에 적혀 있던 규격은 이름표와 함께 남긴다 ('수량: 3팩' · '단백질바: 200g 3팩' — 읽을 때 등록된 이름을 알고 다시 가린다). 이름표 없이 적힌 규격은 그대로.
// 12/10 PR #50 5차(정현님): 묶음 수 · 맛만 남겨서 '단백질바 | 200g 3팩'의 200g이 사라졌다 → 용량까지 남긴다 (용량 이름표는 값 칸으로 읽히지 않게 '규격'으로 적는다)
const CONTENT_LABEL = /내용량|중량|용량|size|contents?/i;
const spec_crumb = (line: string) => spec_cells(line).map((c) => {
  // 12/10 PR #50 6차: '200그램'처럼 한글 단위로 적은 용량도 남긴다 (용량은 g · mL로 맞춘 표기)
  //  '총 300g'처럼 총량이라고 적은 표시는 '총'을 같이 남긴다 (1개 용량과 구분)
  const sizes = [...c.value.normalize('NFKC').matchAll(/((?:총|합계|total)\s*(?:내용량|중량|용량)?\s*[:：]?\s*)?(\d+(?:\.\d+)?\s*(?:kg|g|ml|l|킬로\s*그램|그램|밀리\s*리터|리터)(?![a-z]))/gi)]
    .flatMap((m) => size_marks(m[2]).map((x) => `${m[1] ? '총 ' : ''}${x.replace(/ml$/, 'mL')}`));
  const crumb = [...sizes, ...bundle_texts(c.value), ...flavors_in(c.value)].join(' ');
  return crumb && c.label ? `${CONTENT_LABEL.test(c.label) ? '규격' : c.label}: ${crumb}` : crumb;
}).filter(Boolean).join(' | ');

/** 비우는 조각에서 남길 줄: 또렷한 제품명 줄과 바코드 줄 */
function keep_lines(body: string[], mine: string[]): string[] {
  const keep = new Set<number>();
  const code = new Map<number, string>();
  body.forEach((l, i) => {
    if (l.includes(MARK)) { const c = barcode_line(l); if (c) code.set(i, c); return; }
    if (PRODUCT_NAME_LINE.test(l)) keep.add(i);
    else if (mine.length ? mine.some((n) => l.length <= 80 && other_variant_name(l, n)) : title_like(l)) keep.add(i);
    else { const c = barcode_line(l); if (c) code.set(i, c); }
  });
  // 이름과 규격이 여러 줄로 나뉜 제목: 이름을 알면 규격 · 맛이 어긋날 때, 모르면 늘 모든 줄을 남긴다
  for (const t of split_titles(body)) {
    if (mine.length && !mine.some((n) => other_variant_name(t.text.replace(PRODUCT_NAME_LINE, ''), n))) continue;
    for (let i = t.start; i <= t.end; i += 1) { keep.add(i); code.delete(i); }
  }
  return body.flatMap((l, i) => { if (keep.has(i)) return [l]; if (code.has(i)) return [code.get(i)!]; const crumb = spec_crumb(l); return crumb ? [crumb] : []; });
}

/** 12/9 채채: 두 번 읽어 '[판독 불가](보이는 글자: A 또는 B)'로 남은 자리에서 후보 하나가 등록된 이름(제품 · 구성품)이면 그 후보로 바꾼다.
 *  '또떡파우더B-202403737283 또는 떡떡파우더B-202403737283'처럼 이름 뒤 꼬리가 모든 후보에서 같을 때도 바꾼다. 아니면 그대로 둔다 */
export function resolve_known_unclear(text: string, names: (string | null | undefined)[]): string {
  const sq = (v: string) => v.replace(/\s+/g, '');
  const mine = [...new Set(names.filter((n): n is string => !!n && sq(n).length >= 2 && n !== '새 제품').map(sq))];
  if (!mine.length) return text;
  const hint = '(보이는 글자:';
  let out = ''; let i = 0;
  while (i < text.length) {
    if (!text.startsWith(MARK, i) || !text.startsWith(hint, i + MARK.length)) { out += text[i++]; continue; }
    const start = i; let j = i + MARK.length; let depth = 0; let closed = false;
    for (; j < text.length; j++) {
      if (text[j] === '(') depth++;
      else if (text[j] === ')' && --depth === 0) { j++; closed = true; break; }
      else if (text[j] === '\n') break;
    }
    const span = text.slice(start, j);
    i = j;
    if (!closed) { out += span; continue; }
    const cands = span.slice(MARK.length + hint.length, -1).split(/\s+또는\s+/).map((c) => c.trim().replace(/\s*[?？…]+$/, '').trim()).filter(Boolean);
    const pick = cands.find((c) => mine.some((n) => {
      const k = sq(c);
      if (k === n) return true;
      if (!k.startsWith(n) || k.length === n.length) return false;
      const tail = k.slice(n.length);
      return cands.every((o) => sq(o).endsWith(tail));
    }));
    out += pick ?? span;
  }
  return out;
}

// 9차: 칸 뽑기(extract.ts)가 제품 이름으로 읽는 이름표와 맞춘다 — 품목명 · 적용 제품 · 시료명, 그리고 쌍점 없이 띄어 쓴 '제품명 가상 떡볶이'
export const PRODUCT_NAME_LINE = /^\s*(?:[-•·*]\s*)?(?:(?:적용\s*제품(?:\s*명)?|완제품\s*명|제품\s*명|품목\s*명|품\s*명|상품\s*명|시료\s*명|검체\s*명)(?:\s*[:：]\s*|\s+)|(?:product(?:\s*name)?|name\s*of\s*(?:the\s*)?product|item(?:\s*name)?)\s*[:：]\s*)(?=\S)/i;
/** 칸 뽑기 전에 [판독 불가]가 몰린 조각을 글에서 뺀다 */
export function drop_heavy_pieces(text: string, names: (string | null | undefined)[] = []): { text: string; dropped: { piece: number; count: number }[] } {
  const heavy = heavy_unclear_pieces(text);
  if (!heavy.length) return { text, dropped: [] };
  const skip = new Set(heavy.map((h) => h.piece));
  const mine = names.filter((n): n is string => !!n?.trim());
  let out = text;
  // 12/9 PR #46 8차: 빼는 조각에서도 또렷이 읽힌 제품명 줄은 남긴다. 다른 제품 자료인지 판단하는 데 써야 한다
  // (제품명이 '100g × 3'으로 읽혔는데 조각째 빠져서, 남은 조각의 값이 '100g × 2' 제품에 들어가던 것)
  for (const s of piece_sections(text).reverse()) {
    if (!skip.has(s.piece)) continue;
    const [head, ...body] = text.slice(s.start, s.end).split(/\r?\n/);
    // 이름표('제품명:')가 없어도, 등록된 제품과 이름은 같고 규격 · 맛만 다른 줄이면 남긴다
    const kept = keep_lines(body, mine);
    // (이름표 줄은 칸 뽑기의 제품명 검사가, 이름표 없는 제목 줄은 read_material의 variant_title이 다른 제품인지 본다)
    out = out.slice(0, s.start) + (kept.length ? `${head}\n${kept.join('\n')}\n\n` : '') + out.slice(s.end);
  }
  return { text: out.trim(), dropped: heavy };
}

// 칸 뽑기(extract.ts extract_single_material)가 스스로 제품 이름으로 읽어 검사하는 이름표
const EXTRACT_NAME_LINE = /^[ \t]*(?:적용[ \t]*제품(?:명)?|완제품명|제품명|품목명|시료명)(?:[ \t]*[:：][ \t]*|[ \t]+)/;
/** 자료에 '등록된 제품과 이름은 같고 규격 · 맛만 어긋나는' 제목 줄이 있고, 등록된 이름 그대로인 줄은 없으면 그 줄을 돌려준다 (9차).
 *  이름표 없는 제목('가상 떡볶이 100g × 3')이나 칸 뽑기가 모르는 이름표('상품명:')는 코드로 본다. 칸 뽑기가 아는 이름표 줄은 그쪽 검사에 맡긴다 */
export function variant_title(text: string, names: (string | null | undefined)[], opts: { photo?: boolean } = {}): string | null {
  const mine = names.filter((n): n is string => !!n?.trim() && n.trim() !== '새 제품');
  if (!mine.length) return null;
  // 12/10 PR #50 재검토: 이름 줄 바로 아래에 규격 · 맛만 따로 적힌 제목('가상 떡볶이' / '100g 3팩')은 두 줄을 이어 한 제목으로 본다
  // 12/10 PR #50 3차: 윗줄에 규격이 일부 있거나('단백질바 100g' / '3팩') 제품명 이름표가 붙어도('제품명: 단백질바' / '100g 3팩') 잇는다.
  //  이은 제목은 칸 뽑기가 한 줄로 읽지 못하므로 이름표가 있어도 여기서 견준다
  const lines = text.split(/\r?\n/);
  const runs = split_titles(lines);
  const in_run = new Set(runs.flatMap((t) => Array.from({ length: t.end - t.start + 1 }, (_, k) => t.start + k)));
  const strip = (l: string) => l.replace(PRODUCT_NAME_LINE, '').replace(/^[\s|]+/, '').replace(/^\s*[^:：|]{1,12}[:：]\s*/, '').replace(/[|\t]/g, ' ').trim();
  const titles = [
    // 12/10 PR #50 4차: 제목에 묶음 수가 이미 적혔으면 그 뒤 줄의 묶음 수는 잇지 않는다 ('단백질바 100g 3팩' 아래 '2개', '단백질바 100g' / '3팩' / '1박스 2팩' — 뒤의 것은 제목의 규격이 아니다)
    ...runs.map((t) => strip(t.parts.reduce((acc, part) => (acc && bundle_counts(acc).length && bundle_counts(part).length ? acc : `${acc} ${part}`.trim()), ''))),
    // 사진에서는 칸 뽑기가 아는 이름표 줄도 같이 견준다 ('제품명 | 단백질바 100g 3팩'처럼 표 칸으로 적힌 줄은 칸 뽑기 검사가 놓친다)
    ...lines.filter((l, i) => !in_run.has(i) && l.trim() && l.length <= 80 && !l.includes(MARK) && !/^\s*\[조각 \d+\]\s*$/.test(l) && (opts.photo || !EXTRACT_NAME_LINE.test(l))).map(strip),
  ].filter(Boolean);
  if (opts.photo) {
    // 사진: 제목 줄로 잇지 못한 규격 표기(표 칸 · 이름표 붙은 줄 · 떨어진 줄)도 등록된 이름의 묶음 수 · 맛과 견준다.
    //  등록된 것과 같은 표기가 하나도 없고 다른 표기만 있으면 다른 규격 자료로 본다 (같은 표기가 하나라도 있으면 포장 단위를 같이 적은 것일 수 있어 막지 않는다).
    //  이름이 같은 제목 줄에 적힌 표기도 같이 센다 ('단백질바 100g 2팩' 아래 '1팩 100g'은 막지 않는다)
    // 12/10 PR #50 4차 스스로 점검: '단백질바 100g 3팩' 아래 이름표 없는 '2개' · '1박스 2팩'이 있으면 같은 표기가 있다고 통과했다.
    //  → 제목(이름이 같은 줄)과 규격 이름표가 붙은 칸('수량: 3팩')에 적힌 표기를 먼저 본다. 거기에 표기가 있으면 그것만으로 정하고,
    //    이름표 없이 떨어진 표기는 제목 쪽에 표기가 없을 때만 쓴다 (한 제목 안에 두 표기가 같이 있으면 포장 단위를 같이 적은 것일 수 있어 막지 않는다: '100g × 2 × 16팩')
    // 12/10 PR #50 5차(정현님): ① '단백질바 100g 3팩 (2박스)'의 외박스 수 2 ② '규격: 3팩' 옆 '수량: 2개' ③ 표 칸 제목의 다른 용량(200g)이 통과했다.
    //  → 상자 수(박스 · CTN)는 묶음 수가 아니다. 표기는 가까운 자리부터 본다: 제목(이름 칸 포함) → 규격 이름표(규격 · 구성 · 포장) → 수량 이름표 → 이름표 없는 줄.
    //    앞 자리에 표기가 있으면 그것만으로 정한다. 용량도 같은 방법으로 견준다 (제목 · 규격 이름표 자리만. 총 내용량 = 용량 × 묶음 수도 같은 것으로 본다)
    const CARTON = /[(（]?\s*\d+\s*(?:박스|상자|카톤|box(?:es)?|ctns?|cartons?|cases?)(?![a-z가-힣])\s*[)）]?/gi;
    const boxed = mine.some((n) => n.match(CARTON));
    const uncarton = (v: string) => (boxed ? v : v.replace(CARTON, ' '));
    // 한 자리에 묶음 수가 둘 이상 적혔으면 먼저 적힌 것이 안쪽 포장 수다 ('100g × 2 × 16팩'의 2, '3팩 × 2'의 3)
    const first_count = (text: string) => bundle_counts(bundle_texts(uncarton(text))[0] ?? '').slice(0, 1);
    // 12/10 PR #50 6차(정현님): '단백질바 | 300g × 3팩'이 '100g × 3팩 = 총 300g'으로 통과했고, '100mL'은 단위를 빼고 100으로 견줘 '100g'과 같게 봤다.
    //  → 용량은 단위(g · mL)까지 견준다. 묶음 수와 같이 적힌 용량은 1개 용량이라 등록된 1개 용량과만 견주고, 총 내용량(용량 × 묶음 수)과 견주는 것은 묶음 수 없이 용량만 적혔을 때나 '총 · total'이 붙었을 때만
    const item = (line: string, text: string) => { const counts = first_count(text); return { line, counts, flavors: flavors_in(text), sizes: size_marks(text), per_pack: counts.length > 0 && !/총|합계|total/i.test(text) }; };
    const cells = lines.flatMap((l) => spec_cells(l, mine).map((c) => ({ l, c: c.value, label: c.label })));
    const QTY_LABEL = /수량|quantity|qty/i;
    const named = (x: typeof cells[number]) => x.label !== null && !SPEC_LABEL.test(x.label);
    const tiers = [
      [...titles.filter((l) => mine.some((n) => same_name_base(uncarton(l), n))).map((l) => item(l, l)), ...cells.filter(named).map((x) => item(x.l.trim(), x.c))],
      cells.filter((x) => x.label !== null && !named(x) && !QTY_LABEL.test(x.label)).map((x) => item(x.l.trim(), x.c)),
      cells.filter((x) => x.label !== null && !named(x) && QTY_LABEL.test(x.label)).map((x) => item(x.l.trim(), x.c)),
      cells.filter((x) => x.label === null).map((x) => item(x.l.trim(), x.c)),
    ];
    type Item = typeof tiers[number][number];
    const pack_sizes = new Set(mine.flatMap((n) => size_marks(n)));
    const my_sizes = new Set(mine.flatMap((n) => { const ct = bundle_counts(n).map((x) => Number(x.slice(1))); return size_marks(n).flatMap((m) => { const unit = m.replace(/^[\d.]+/, ''); const a = parseFloat(m); return [m, ...ct.map((b) => `${Number((a * b).toFixed(4))}${unit}`)]; }); }));
    for (const [want, pick, upto] of [[new Set(mine.flatMap((n) => bundle_counts(n))), (f: Item) => f.counts, 4], [new Set(mine.flatMap((n) => flavors_in(n))), (f: Item) => f.flavors, 4], [my_sizes, (f: Item) => f.sizes, 2]] as const) {
      if (!want.size) continue;
      for (const group of tiers.slice(0, upto)) {
        const seen = group.filter((f) => pick(f).length);
        if (!seen.length) continue;
        const allowed = (f: Item) => (want === my_sizes && f.per_pack ? pack_sizes : want);
        if (!seen.some((f) => pick(f).some((x) => allowed(f).has(x)))) return seen[0].line;
        break;
      }
    }
  }
  // 등록된 이름 그대로인 줄도 있으면(두 규격을 같이 적은 자료) 여기서 막지 않는다
  if (titles.some((l) => mine.some((n) => same_name_base(l, n) && !other_variant_name(l, n)))) return null;
  return titles.find((l) => mine.some((n) => other_variant_name(l, n))) ?? null;
}

/** 받아 적은 직후 [판독 불가]가 몰린 조각의 본문을 이 표시 한 줄로 바꾼다 (12/9 채채: 화면에 남으면 사람이 다 지워야 함) */
export const SKIPPED_PIECE = /^\[읽지 않은 조각 · 판독 불가 (\d+)곳\][ \t]*$/gm;
export function blank_heavy_pieces(text: string, names: (string | null | undefined)[] = []): string {
  const heavy = heavy_unclear_pieces(text);
  if (!heavy.length) return text;
  const count = new Map(heavy.map((h) => [h.piece, h.count]));
  const mine = names.filter((n): n is string => !!n?.trim());
  let out = text;
  for (const s of piece_sections(text).reverse()) {
    if (!count.has(s.piece)) continue;
    const [head, ...body] = text.slice(s.start, s.end).split(/\r?\n/);
    // 다른 제품 자료인지 보는 데 쓰는 또렷한 제품명 줄은 drop_heavy_pieces와 같게 남긴다
    const kept = keep_lines(body, mine);
    out = out.slice(0, s.start) + `${head}\n[읽지 않은 조각 · 판독 불가 ${count.get(s.piece)}곳]\n${kept.length ? `${kept.join('\n')}\n` : ''}\n` + out.slice(s.end);
  }
  return out.trim();
}

/** 받아 적을 때 읽지 않은 조각들 */
export function skipped_pieces(text: string): { piece: number; count: number }[] {
  const out: { piece: number; count: number }[] = [];
  for (const s of piece_sections(text)) {
    const m = new RegExp(SKIPPED_PIECE.source, 'm').exec(text.slice(s.start, s.end));
    if (m) out.push({ piece: s.piece, count: Number(m[1]) });
  }
  return out;
}
