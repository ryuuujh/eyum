'use client';

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type Ref } from 'react';
import { find_leftovers } from '@/lib/sanitize';
import { find_suspect_words } from '@/features/products/word_check';
import { heavy_unclear_pieces, skipped_pieces } from '@/features/products/read_compare';
import { edited_ranges } from '@/features/products/text_diff';

const NO_NAMES: string[] = [];
/** 나눈 조각마다 원문 몇째 글자에서 시작하는지 */
function split_with_at(text: string, re: RegExp) {
  const out: { part: string; at: number }[] = [];
  let at = 0;
  for (const part of text.split(re)) { out.push({ part, at }); at += part.length; }
  return out;
}
/** [판독 불가] 한 자리 + 뒤에 붙은 (보이는 글자: …) (괄호 한 번 겹침까지) */
const UNCLEAR_SPAN = /\[판독 불가\](?:\(보이는 글자:[^()\n]*(?:\([^()\n]*\)[^()\n]*)*\))?/g;
import { cx, ui } from '@/components/ui';
import styles from './material_review_text.module.css';

/** 사진 · 스캔본 원본 미리보기 (12/7): 받아 적은 글과 원본을 나란히 대조. 파일은 브라우저 안에서만 보여 주고 서버에 저장하지 않는다.
 *  확대 · 축소 버튼(또는 Ctrl+휠), 끌어서 이동, 전체 화면 보기 (채채: 전개도처럼 넓은 사진은 작게 보여 대조가 어려움) */
const ZOOMS = [1, 1.5, 2, 3, 4, 6];
function SourceView({ file }: { file: File }) {
  const [url, setUrl] = useState<string | null>(null);
  const [step, setStep] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  useEffect(() => {
    const next = URL.createObjectURL(file);
    setUrl(next); // eslint-disable-line react-hooks/set-state-in-effect
    return () => URL.revokeObjectURL(next);
  }, [file]);
  // 확대해도 보던 가운데가 그대로 있게 스크롤을 맞춘다
  const zoom_to = (next: number) => {
    const el = box.current; const to = Math.max(0, Math.min(ZOOMS.length - 1, next));
    if (!el || to === step) return;
    const ratio = ZOOMS[to] / ZOOMS[step];
    const cx_ = el.scrollLeft + el.clientWidth / 2, cy_ = el.scrollTop + el.clientHeight / 2;
    setStep(to);
    requestAnimationFrame(() => { el.scrollLeft = cx_ * ratio - el.clientWidth / 2; el.scrollTop = cy_ * ratio - el.clientHeight / 2; });
  };
  const full = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void wrap.current?.requestFullscreen?.();
  };
  if (!url) return <div className={`${styles.text} ${styles.original}`} />;
  if (/\.pdf$/i.test(file.name)) return <iframe src={url} title={`${file.name} 원본`} className={styles.source_pdf} />;
  return <div ref={wrap} className={styles.source_wrap}>
    <div className={styles.source_tools}>
      <button type="button" onClick={() => zoom_to(step - 1)} disabled={step === 0} aria-label="축소">−</button>
      <span>{Math.round(ZOOMS[step] * 100)}%</span>
      <button type="button" onClick={() => zoom_to(step + 1)} disabled={step === ZOOMS.length - 1} aria-label="확대">+</button>
      <button type="button" onClick={() => zoom_to(0)} disabled={step === 0}>맞춤</button>
      <button type="button" onClick={full}>전체 화면</button>
      <span className={styles.source_hint}>끌어서 이동 · Ctrl+휠로 확대</span>
    </div>
    <div ref={box} className={styles.source} style={{ cursor: step ? 'grab' : 'default' }}
      onWheel={(e) => { if (e.ctrlKey) { e.preventDefault(); zoom_to(step + (e.deltaY < 0 ? 1 : -1)); } }}
      onPointerDown={(e) => { const el = box.current; if (!el || !step) return; el.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop }; }}
      onPointerMove={(e) => { const el = box.current; const d = drag.current; if (!el || !d) return; el.scrollLeft = d.left - (e.clientX - d.x); el.scrollTop = d.top - (e.clientY - d.y); }}
      onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt={`${file.name} 원본`} draggable={false} style={{ width: `${ZOOMS[step] * 100}%`, maxWidth: 'none' }} />
    </div>
  </div>;
}

/** [판독 불가] 한 자리를 보이는 글자 힌트까지 지운다. 줄에 기호만 남으면 그 줄을 통째로 지운다 */
function drop_unclear_at(text: string, at: number): string {
  let end = at + '[판독 불가]'.length;
  if (text.startsWith('(보이는 글자:', end)) {
    for (let depth = 0; end < text.length; end++) {
      if (text[end] === '(') depth++;
      else if (text[end] === ')' && --depth === 0) { end++; break; }
      else if (text[end] === '\n') break;
    }
  }
  const line_start = text.lastIndexOf('\n', at - 1) + 1;
  const nl = text.indexOf('\n', end), line_end = nl < 0 ? text.length : nl;
  const rest = text.slice(line_start, at) + text.slice(end, line_end);
  const next = /^[\s|,，:：·•●◎※\-–—①-⑳()]*$/.test(rest)
    ? text.slice(0, line_start) + text.slice(nl < 0 ? line_end : line_end + 1)
    : text.slice(0, at).replace(/[ \t]+$/, '') + (/^[\s,，.)]/.test(text.slice(end)) || at === line_start ? '' : ' ') + text.slice(end).replace(/^[ \t]+/, '');
  return next;
}

/** 조각별 대조 (12/7 채채 B안): 왼쪽 조각 사진, 오른쪽은 그 조각에서 받아 적은 글.
 *  12/9 채채: ◀ ▶ · − + 맞춤 단추가 많고 조각 단추가 줄바꿈됨 → 조각 단추만 한 줄로. 확대는 사진을 누르면 그 자리가 커지고, 다시 누르면 맞춤으로 */
type Blurry = { piece: number; count: number; skipped: boolean };
const PIECE_ZOOM = 2.5;
/** 12/9 채채: 흐린 조각 안내가 위에 여러 줄 쌓이고 사라지지 않아 거슬림 → 조각 단추에 주황 표시만 하고, 그 조각을 볼 때만 사진 위 한 줄로 알린다 */
function PieceViewer({ pieces, index, onIndex, blurry = [], onClearPiece }: { pieces: { url: string; text: string }[]; index: number; onIndex: (i: number) => void; blurry?: Blurry[]; onClearPiece?: (piece: number) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [big, setBig] = useState(false);
  const drag = useRef<{ x: number; y: number; left: number; top: number; moved: boolean } | null>(null);
  const p = pieces[index];
  const cur = blurry.find((x) => x.piece === index + 1);
  // 누른 곳이 확대 뒤에도 같은 자리에 오게 스크롤을 맞춘다
  const zoom_in = (clientX: number, clientY: number) => {
    const el = box.current; const img = el?.querySelector('img');
    if (!el || !img) return;
    const r = img.getBoundingClientRect(), b = el.getBoundingClientRect();
    const fx = Math.min(1, Math.max(0, (clientX - r.left) / r.width)), fy = Math.min(1, Math.max(0, (clientY - r.top) / r.height));
    const w = r.width * PIECE_ZOOM, h = r.height * PIECE_ZOOM, px = clientX - b.left, py = clientY - b.top;
    setBig(true);
    requestAnimationFrame(() => { el.scrollLeft = fx * w - px; el.scrollTop = fy * h - py; });
  };
  return <div className={styles.left_col}>
    <div className={`${styles.piece_nav} ${styles.left_tools}`}>
      {pieces.map((_, i) => { const b = blurry.find((x) => x.piece === i + 1);
        return <button key={i} type="button" aria-pressed={i === index} onClick={() => { setBig(false); onIndex(i); }} className={`${styles.piece_pill} ${b ? styles.piece_blurry : ''}`}
          title={b ? `흐린 글자가 많아(판독 불가 ${b.count}곳) 이 조각 값은 읽지 않음` : undefined}>조각 {i + 1}{b && <span className={styles.piece_dot} aria-hidden="true" />}</button>; })}
    </div>
    {cur && <div className={styles.piece_note}>
      {cur.skipped ? `흐려서 받아 적지 않은 조각 (판독 불가 ${cur.count}곳). 필요한 값은 등록 화면에 직접 입력 필요.`
        : `판독 불가가 ${cur.count}곳이라 이 조각은 칸에 넣지 않음.`}
      {!cur.skipped && onClearPiece && <button type="button" onClick={() => onClearPiece(cur.piece)} title="이 조각의 판독 불가를 보이는 글자까지 모두 지움. 남은 글은 칸 뽑기에 보냄">판독 불가 모두 지우기</button>}
    </div>}
    <div ref={box} className={`${styles.piece_image} ${styles.left_box} ${big ? styles.piece_big : ''}`}
      title={big ? '끌어서 이동 · 누르면 원래 크기' : '누르면 그 자리를 확대함'} style={{ cursor: big ? 'zoom-out' : 'zoom-in' }}
      onPointerDown={(e) => { const el = box.current; if (!el) return; drag.current = { x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop, moved: false }; if (big) el.setPointerCapture(e.pointerId); }}
      onPointerMove={(e) => { const el = box.current; const d = drag.current; if (!el || !d || !big) return; if (Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) > 3) { d.moved = true; el.style.cursor = 'grabbing'; } el.scrollLeft = d.left - (e.clientX - d.x); el.scrollTop = d.top - (e.clientY - d.y); }}
      onPointerUp={(e) => {
        const el = box.current; const d = drag.current; drag.current = null;
        if (el) el.style.cursor = '';
        if (!d || d.moved) return;
        if (big) setBig(false); else zoom_in(e.clientX, e.clientY);
      }}
      onPointerCancel={() => { drag.current = null; }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {p && <img src={p.url} alt={`조각 ${index + 1}`} draggable={false} style={big ? { width: `${PIECE_ZOOM * 100}%` } : undefined} />}
    </div>
  </div>;
}

export function MaterialReviewText({ original, clean, area, onEdit, onMask, source_file, source_pieces = [], check_leftovers = true, known_names = NO_NAMES }: {
  original: string; clean: string; area: Ref<HTMLTextAreaElement>;
  onEdit: (value: string) => void; onMask: () => void;
  /** 사진 · 스캔본이면 원본 파일. 있으면 왼쪽에서 원본과 받아 적은 글을 바꿔 볼 수 있다 */
  source_file?: File | null;
  /** 자른 조각이 있으면 왼쪽 '원본'을 조각별 대조로 보여 준다 */
  source_pieces?: { url: string; text: string }[];
  /** false면 가리지 못한 내용을 찾지 않는다 (사진에서 받아 적은 공개 자료) */
  check_leftovers?: boolean;
  /** 이 제품에 이미 등록된 이름(제품명 · 구성품 · 제조원 · 인증). 사진에서 받아 적은 글이 이와 비슷하지만 다르면 '확인할 낱말'로 띄운다 */
  known_names?: string[];
}) {
  // 가리지 못한 내용(흔적 검사)과 [판독 불가]는 강조하고 눌러서 바로 찾아가게 한다 (12/7 채채)
  const leftovers = useMemo(() => !check_leftovers ? [] : [...new Map(find_leftovers(clean, { allowPercent: true })
    .filter((l) => l.sample.trim() && clean.includes(l.sample)).map((l) => [l.sample, l])).values()], [clean, check_leftovers]);
  const unclear_count = clean.split('[판독 불가]').length - 1;
  // 12/7: AI가 흐린 글자를 그럴듯한 말로 바꿔 적은 곳 의심(등록값과 비슷하지만 다름 · 목록에 없는 알레르기 · 원산지 · 인증). 사진 자료만
  // 12/9 채채: 고쳐 쓰는 중에 낱말마다 '확인할 낱말'이 생겼다 없어지며 화면이 흔들렸다 → 입력을 멈추고 0.6초 뒤에 다시 찾는다
  const [settled, setSettled] = useState(clean);
  useEffect(() => { const t = setTimeout(() => setSettled(clean), 600); return () => clearTimeout(t); }, [clean]);
  const suspects = useMemo(() => check_leftovers ? [] : [...new Map(find_suspect_words(settled, { names: known_names })
    .filter((w) => w.found.trim() && clean.includes(w.found)).map((w) => [w.found, w])).values()], [settled, clean, check_leftovers, known_names]);
  // -1: 아직 찾아가지 않음 (12/8: 0에서 시작하면 '다음'을 눌러도 첫째 자리에만 머물렀다)
  const [unclear_at, setUnclearAt] = useState(-1);
  const escape = (v: string) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // (보이는 글자: …)는 사람이 고칠 때 참고만 하는 글이라 흐리게 보여 주고, 칸을 채울 때는 코드가 지운다 (12/8 채채)
  const has_hint = clean.includes('(보이는 글자:');
  const token = new RegExp(`(\\(보이는 글자:[^()\\n]*(?:\\([^()\\n]*\\)[^()\\n]*)*\\)|\\[(?:이메일|전화|주소|사업자번호|금액|직접 가림)\\d{1,3}\\]|\\[조각 \\d+\\]|\\[판독 불가\\]${leftovers.map((l) => `|${escape(l.sample)}`).join('')}${suspects.map((w) => `|${escape(w.found)}`).join('')})`, 'g');
  const [left, setLeft] = useState<'source' | 'text'>('source');
  // 조각별 대조 (12/7 채채): 왼쪽에 고른 조각 사진, 오른쪽 글은 그 조각의 [조각 N] 위치로 옮긴다
  const [piece, setPiece] = useState(0);
  const edit_box = useRef<HTMLDivElement>(null);
  const has_pieces = source_pieces.length > 0;
  // 강조 표시(mark)로 찾아간다. 높이 고정 상자면 글 상자를 스크롤하고(onScroll이 뒤 강조 글도 맞춤), 아니면 화면을 스크롤한다.
  // pick이 있으면 그 글자를 선택해 두어 [선택한 글 가리기]를 바로 누를 수 있게 한다
  const jump = (selector: string, nth = 0, pick?: string) => {
    const box = edit_box.current; const input = box?.querySelector('textarea'); const pre = box?.querySelector('pre');
    const mark = pre?.querySelectorAll<HTMLElement>(selector)[nth];
    if (!input || !pre || !mark) return;
    if (has_pieces) input.scrollTo({ top: Math.max(0, mark.offsetTop - pre.offsetTop - 40), behavior: 'smooth' });
    else mark.scrollIntoView({ block: 'center', behavior: 'smooth' });
    if (pick) {
      // 위치는 글 상자 값으로 센다: 글 상자는 줄바꿈 \r\n을 \n으로 바꿔 보여 줘서 clean과 위치가 어긋난다 (12/8)
      let at = -1; for (let k = 0; k <= nth; k++) at = input.value.indexOf(pick, at + 1);
      if (at >= 0) { input.focus({ preventScroll: true }); input.setSelectionRange(at, at + pick.length); }
    }
  };
  const show_piece = (i: number) => { setPiece(i); jump(`[data-piece="${i + 1}"]`); };
  // 글의 at 자리가 몇째 조각인지 (앞에 나온 마지막 [조각 N]). 조각이 없으면 0
  const piece_at = (at: number) => {
    let n = 0;
    for (const m of clean.slice(0, Math.max(0, at)).matchAll(/\[조각 (\d+)\]/g)) n = Number(m[1]);
    return n;
  };
  // 12/8 채채: 확인할 낱말 · [판독 불가]를 누르면 왼쪽 사진도 그 낱말이 있는 조각으로 넘긴다
  const show_piece_of = (at: number) => {
    const n = piece_at(at);
    if (!has_pieces || !n) return;
    setLeft('source'); setPiece(Math.min(source_pieces.length, n) - 1);
  };
  const nth_index = (needle: string, nth: number) => { let at = -1; for (let k = 0; k <= nth; k++) at = clean.indexOf(needle, at + 1); return at; };
  const next_unclear = (by: number) => {
    const i = unclear_at < 0 ? (by < 0 ? unclear_count - 1 : 0) : (((unclear_at + by) % unclear_count) + unclear_count) % unclear_count; setUnclearAt(i);
    show_piece_of(nth_index('[판독 불가]', i));
    jump('[data-unclear]', i, '[판독 불가]');
    // 찾아간 [판독 불가]도 보이는 글자까지 통째로 선택해 둔다 (바로 고쳐 쓰기)
    const input = edit_box.current?.querySelector('textarea');
    if (input) select_unclear(input);
  };
  const show_source = Boolean(source_file) && left === 'source';
  const inside_known = (at: number, len: number) => known_names.some((name) => {
    if (!name || name.length <= len) return false;
    for (let i = clean.indexOf(name); i >= 0; i = clean.indexOf(name, i + 1)) if (i <= at && at + len <= i + name.length) return true;
    return false;
  });
  // 12/8 채채: [판독 불가] 고치기가 어려움 → 노란 칸 안을 누르면 '[판독 불가](보이는 글자: …)'를 통째로 선택해 바로 고쳐 쓰게 한다
  const select_unclear = (input: HTMLTextAreaElement) => {
    const a = input.selectionStart, b = input.selectionEnd, text = input.value;
    // 사람이 직접 일부를 끌어 선택한 경우는 그대로 둔다 (커서만 두었거나 [판독 불가]만 선택된 경우만 넓힌다)
    if (a !== b && text.slice(a, b) !== '[판독 불가]') return;
    for (const m of text.matchAll(UNCLEAR_SPAN)) {
      const from = m.index ?? 0, to = from + m[0].length;
      if (a >= from && b <= to) { input.setSelectionRange(from, to); return; }
    }
  };
  // 12/8 채채: 흐린 조각 하나에 [판독 불가]가 몰리면 글자를 하나씩 고치기보다 그 조각만 다시 찍어 올리는 게 빠르다 → 조각별로 세어 알려 준다
  // 12/9 채채 결정: [판독 불가]가 몰린 조각(10곳 이상 · 줄 30% 이상)은 칸 뽑기에 보내지 않는다 (save.ts read_material과 같은 기준)
  // 받아 적을 때 이미 비운 조각('읽지 않은 조각' 줄) + 사람이 고친 뒤에도 몰려 있는 조각
  const blurry = useMemo(() => (has_pieces && !check_leftovers ? [...skipped_pieces(clean).map((x) => ({ ...x, skipped: true })), ...heavy_unclear_pieces(clean).map((x) => ({ ...x, skipped: false }))] : []), [clean, has_pieces, check_leftovers]);
  // 12/9 채채: 필요 없는 [판독 불가]는 지울 수 있게 — 지금 찾아간 자리(없으면 첫 자리)를 보이는 글자까지 지우고, 남는 게 기호뿐이면 그 줄을 통째로 지운다
  const remove_unclear = () => {
    if (!unclear_count) return;
    const i = Math.max(0, Math.min(unclear_at, unclear_count - 1));
    const at = nth_index('[판독 불가]', i);
    if (at < 0) return;
    remove_unclear_at(at);
    setUnclearAt(Math.min(i, unclear_count - 2));
  };
  const remove_unclear_at = (at: number) => onEdit(drop_unclear_at(clean, at));
  // 12/9 채채: 몰린 조각은 조각 단추 옆에서 그 조각의 판독 불가를 한 번에 지운다
  const clear_piece_unclear = (n: number) => {
    let text = clean;
    for (let guard = 0; guard < 500; guard++) {
      const start = text.indexOf(`[조각 ${n}]`);
      if (start < 0) break;
      const next = text.indexOf('[조각 ', start + 1), end = next < 0 ? text.length : next;
      const at = text.indexOf('[판독 불가]', start);
      if (at < 0 || at >= end) break;
      text = drop_unclear_at(text, at);
    }
    if (text !== clean) onEdit(text);
  };
  // 찾기 줄은 한 번 생기면 끝까지 자리를 지킨다 (마지막 판독 불가를 고치는 순간 줄이 사라지며 글 상자가 위로 튀던 것 막기)
  const find_now = leftovers.length > 0 || unclear_count > 0 || suspects.length > 0;
  const [had_find, setHadFind] = useState(find_now);
  if (find_now && !had_find) setHadFind(true);
  const has_find = had_find || has_pieces;
  // 12/9 채채: 고쳐 쓰는 중 커서가 엉뚱한 곳에 보였다 — 뒤 강조 글(pre)의 스크롤이 글 상자와 어긋남 → 글이 바뀔 때마다 맞춘다
  useLayoutEffect(() => {
    const input = edit_box.current?.querySelector('textarea'); const pre = edit_box.current?.querySelector('pre');
    if (input && pre && pre.scrollTop !== input.scrollTop) pre.scrollTop = input.scrollTop;
  }, [clean]);
  // 12/8 채채: 아래쪽 글을 가리려면 위의 [선택한 글 가리기]까지 다시 올라가야 했음 → 글을 끌어 선택하면 그 자리 옆에 가리기 단추를 띄운다
  // 12/9 채채: [판독 불가]를 지우려고 위의 단추까지 올라가야 했음 → 노란 칸을 누르면 그 옆에 [지우기]를 띄운다
  const [float_at, setFloatAt] = useState<{ x: number; y: number; kind: 'mask' | 'unclear'; at?: number } | null>(null);
  // 12/8 채채: 처음 글(사진이면 처음 받아 적은 글)에서 사람이 고친 낱말은 보라색으로 칠한다
  const edited = useMemo(() => edited_ranges(original, clean), [original, clean]);
  const paint = (part: string, at: number, index: number) => {
    const hits = edited.filter(([a, b]) => a < at + part.length && b > at);
    if (!hits.length) return part;
    const out: ReactNode[] = []; let pos = at;
    for (const [a, b] of hits) {
      const from = Math.max(a, at), to = Math.min(b, at + part.length);
      if (from > pos) out.push(part.slice(pos - at, from - at));
      out.push(<mark key={`${index}-${from}`} className={styles.edited_mark}>{part.slice(from - at, to - at)}</mark>);
      pos = to;
    }
    if (pos < at + part.length) out.push(part.slice(pos - at));
    return out;
  };
  return <div className={`${styles.layout} ${has_find ? styles.has_find : ''}`}>
    {source_file ? <div className={styles.original_heading} title="원본은 저장하지 않고 이 화면에서만 보여 줌">
      <span className={styles.heading_name}>원본</span>
      <span className={styles.segment}>
        <button type="button" aria-pressed={left === 'source'} onClick={() => setLeft('source')}>{source_pieces.length ? '조각 사진' : '사진'}</button>
        <button type="button" aria-pressed={left === 'text'} onClick={() => setLeft('text')}>처음 받아 적은 글</button>
      </span>
    </div> : <div className={styles.original_heading} title="원래 글은 저장하지 않고 이 화면에서만 보여 줌"><span className={styles.heading_name}>원래 글</span></div>}
    {show_source && has_pieces ? <PieceViewer pieces={source_pieces} index={piece} onIndex={show_piece} blurry={blurry} onClearPiece={clear_piece_unclear} />
      : show_source ? <div className={styles.original_box}><SourceView file={source_file!} /></div>
      : <pre className={`${styles.text} ${styles.original}`}>{original}</pre>}
    <div className={styles.edit_heading}>
      <span className={styles.heading_name}>AI로 보낼 글</span>
      <span className={styles.heading_note} title={`${has_hint ? '고친 그대로 보냄. (보이는 글자: …)는 참고용이라 보내지 않음' : '고친 그대로 보냄'}${edited.length > 0 ? ' · 보라색은 원본과 다른 곳' : ''}`}>{has_hint ? '고친 그대로 보냄. (보이는 글자: …)는 참고용이라 보내지 않음' : '고친 그대로 보냄'}{edited.length > 0 && <> · <mark className={styles.edited_mark}>보라색</mark>은 원본과 다른 곳</>}</span>
      {/* 사진에서 받아 적은 글은 공개 포장 정보라 가리지 않는다 (12/7 채채 결정) → 가리기 단추는 글 · 파일 자료에만 */}
      {check_leftovers && <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={onMask} className={cx(ui.btnSmallSecondary)}>선택한 글 가리기</button>}
    </div>
    {has_find && <div className={`${styles.find_bar} ${styles.find_keep}`}>
      {leftovers.length > 0 && <div><b className={styles.find_left}>가리지 못한 내용 {leftovers.length}</b>
        {leftovers.map((l, i) => <button key={l.sample} type="button" className={styles.find_chip} onClick={() => jump(`[data-left="${i}"]`, 0, l.sample)} title="눌러서 찾아간 뒤 선택하고 [선택한 글 가리기]로 가리기">{l.name} &quot;{l.sample}&quot;</button>)}
      </div>}
      {suspects.length > 0 && <div><b className={styles.find_suspect} title="AI가 흐린 글자를 비슷한 말로 바꿔 적었을 수 있음. 원본과 대조 필요">확인할 낱말 {suspects.length}</b>
        {suspects.map((w, i) => <button key={w.found} type="button" className={styles.find_chip} onClick={() => { show_piece_of(clean.indexOf(w.found)); jump(`[data-suspect="${i}"]`, 0, w.found); }}
          title={w.expected ? (w.reason === 'similar_known' ? `등록된 값: ${w.expected}` : w.reason === 'bad_barcode' ? '13자리 바코드의 끝자리 검증 숫자가 맞지 않음' : w.expected) : w.reason === 'unknown_cert' ? '등록된 인증이나 흔한 인증 이름에 없음' : w.reason === 'unknown_allergen' ? '알레르기 표시 대상 목록에 없음' : '원산지 목록에 없음'}>
          {has_pieces && piece_at(clean.indexOf(w.found)) > 0 && <span className={styles.chip_piece}>조각 {piece_at(clean.indexOf(w.found))}</span>}
          {w.found}{w.expected ? ` ≈ ${w.expected}` : ''}</button>)}
      </div>}
      {unclear_count > 0 && <div><b className={styles.find_unclear} title="노란 칸을 누르면 보이는 글자까지 통째로 선택됨. 원본을 보고 바로 고쳐 쓰기">[판독 불가] {unclear_count}곳</b>
        <button type="button" className={styles.find_chip} onClick={() => next_unclear(-1)} aria-label="이전 판독 불가">◀</button>
        <button type="button" className={styles.find_chip} onClick={() => next_unclear(1)}>{unclear_count > 1 ? (unclear_at < 0 ? `찾아가기 (${unclear_count}곳)` : `다음 (${Math.min(unclear_at, unclear_count - 1) + 1}/${unclear_count})`) : '찾아가기'}</button>
        <button type="button" className={styles.find_chip} onClick={remove_unclear} title="필요 없는 판독 불가를 보이는 글자까지 지움. 남는 글이 없으면 그 줄을 지움">{unclear_at < 0 ? '첫 자리 지우기' : '이 자리 지우기'}</button>
        <span className={styles.heading_note}>노란 칸을 누르면 통째로 선택되어 바로 고쳐 쓰기 가능</span>
      </div>}
    </div>}
    <div ref={edit_box} className={`${styles.edit} ${has_pieces ? styles.edit_fixed : ''} ${has_find ? '' : styles.edit_full}`}>
      <pre aria-hidden="true" className={`${styles.text} ${styles.highlight}`}>
        {split_with_at(clean, token).map(({ part, at }, index) => {
          if (!(index % 2)) return paint(part, at, index);
          const n = /^\[조각 (\d+)\]$/.exec(part)?.[1];
          if (n) return <mark key={index} data-piece={n} className={styles.piece_mark}>{part}</mark>;
          if (part.startsWith('(보이는 글자:')) return <mark key={index} className={styles.hint_mark}>{part}</mark>;
          if (part === '[판독 불가]') return <mark key={index} data-unclear="" className={styles.unclear_mark}>{part}</mark>;
          const left_index = leftovers.findIndex((l) => l.sample === part);
          if (left_index >= 0) return <mark key={index} data-left={left_index} className={styles.left_mark}>{part}</mark>;
          const suspect_index = suspects.findIndex((w) => w.found === part);
          // 12/8 채채: 고친 뒤 등록 이름('떡볶이떡-S') 안에 든 같은 글자는 칠하지 않는다
          if (suspect_index >= 0 && inside_known(at, part.length)) return part;
          if (suspect_index >= 0) return <mark key={index} data-suspect={suspect_index} className={styles.suspect_mark}>{part}</mark>;
          return <mark key={index}>{part}</mark>;
        })}{'\n'}
      </pre>
      <textarea ref={area} spellCheck={false} className={`${styles.text} ${styles.input}`} aria-label="AI로 보낼 글" value={clean}
        onChange={(event) => { setFloatAt(null); onEdit(event.target.value); }} onClick={(event) => {
          const el = event.currentTarget; select_unclear(el);
          const box = edit_box.current?.getBoundingClientRect();
          const picked = el.value.slice(el.selectionStart, el.selectionEnd);
          if (!box || !picked.startsWith('[판독 불가]')) return;
          const above = event.clientY - box.top - 40;
          setFloatAt({ x: Math.min(Math.max(event.clientX - box.left, 8), box.width - 90), y: above >= 4 ? above : event.clientY - box.top + 14, kind: 'unclear', at: el.selectionStart });
        }}
        onMouseUp={(event) => {
          const el = event.currentTarget; const box = edit_box.current?.getBoundingClientRect();
          if (!check_leftovers || !box || el.selectionStart === el.selectionEnd) { setFloatAt(null); return; }
          // 선택한 줄 바로 위에 띄우고, 맨 위 줄이면 아래에 (맨 아래 줄에서 상자 밖으로 잘리지 않게)
          const above = event.clientY - box.top - 40;
          setFloatAt({ x: Math.min(Math.max(event.clientX - box.left, 8), box.width - 140), y: above >= 4 ? above : event.clientY - box.top + 14, kind: 'mask' });
        }}
        onSelect={(event) => { if (event.currentTarget.selectionStart === event.currentTarget.selectionEnd) setFloatAt(null); }}
        onBlur={() => setFloatAt(null)} onScroll={(event) => {
          setFloatAt(null);
          const highlight = event.currentTarget.previousElementSibling;
          if (highlight) highlight.scrollTop = event.currentTarget.scrollTop;
        }} />
      {float_at?.kind === 'mask' && <button type="button" className={styles.float_mask} style={{ left: float_at.x, top: float_at.y }}
        onMouseDown={(event) => event.preventDefault()} onClick={() => { onMask(); setFloatAt(null); }}>선택한 글 가리기</button>}
      {float_at?.kind === 'unclear' && <button type="button" className={styles.float_mask} style={{ left: float_at.x, top: float_at.y }}
        title="필요 없는 판독 불가를 보이는 글자까지 지움 (Delete 키도 됨)"
        onMouseDown={(event) => event.preventDefault()} onClick={() => { remove_unclear_at(float_at.at ?? 0); setFloatAt(null); }}>지우기</button>}
    </div>
  </div>;
}
