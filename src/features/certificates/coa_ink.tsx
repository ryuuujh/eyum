"use client";

// 번역본 위에 펜으로 직접 그리기 (2026-12-08 담당자 요청 — 그려서 붙여 넣는 것 말고 번역문 어디든 펜으로).
// 번역본 [✎ 펜]을 켜면 번역문 전체 위에 투명한 판이 깔려 글·표·여백 어디든 그린다(끄면 다시 글을 고친다).
// 한 획은 그 획이 시작된 칸(없으면 가장 가까운 칸)에 붙여 그 칸 왼쪽 위에서 잰 자리로 저장해, 앞 글이 늘어 칸이 밀려도 따라간다.
// 표 안에서 시작한 획은 그 표 칸(행·열)에 붙인다 — 화면과 인쇄·Word의 행 높이가 달라도 같은 칸에 남게 (PR #44 리뷰).
// 단위는 번역본 본문 글자 크기(=1)라 확대·축소에 글과 같이 커진다. 내보낸 Word·PDF에도 같은 칸 같은 자리에 겹쳐 들어간다.
import { useEffect, useLayoutEffect, useRef, type PointerEvent as ReactPointerEvent } from "react";
import { ink_cell_of, ink_path, type InkStroke } from "./coa_document";
import styles from "./coa.module.css";

export type PenTool = "pen" | "eraser";
export type PenState = { tool: PenTool; color: string; width: number };
export const pen_colors = [
  { value: "#111827", label: "검정" },
  { value: "#1d3f8f", label: "파랑" },
  { value: "#c0262d", label: "빨강" },
];
export const pen_widths = [
  { value: 0.1, label: "가늘게" },
  { value: 0.16, label: "보통" },
  { value: 0.28, label: "굵게" },
];
/** 되돌리기 기록: 그린 획 / 지운 획 (그린 획도 그 획을 적어 두어, 마지막 획이 그 획일 때만 뺀다) */
export type InkUndo = { kind: "add"; id: string; stroke: InkStroke } | { kind: "erase"; id: string; index: number; stroke: InkStroke };

/** 칸에 그린 획 보이기 (칸 왼쪽 위 기준, 글자 크기 단위 — 칸 안에 겹쳐 놓고 마우스는 통과) */
export function InkLayer({ strokes }: { strokes: InkStroke[] }) {
  if (!strokes.length) return null;
  return (
    <svg className={styles.ink_layer} viewBox="0 0 1 1" aria-hidden="true">
      {strokes.map((stroke, index) => (
        <path key={index} d={ink_path(stroke.points)} stroke={stroke.color} strokeWidth={stroke.width} />
      ))}
    </svg>
  );
}

const round = (value: number) => Math.round(value * 1000) / 1000;

/** 점 p에서 선분 a-b까지 거리 */
function segment_distance(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax;
  const dy = by - ay;
  const length = dx * dx + dy * dy;
  const t = length ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / length)) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** 지우개가 닿은 획인지 (글자 크기 단위) */
function hits(stroke: InkStroke, x: number, y: number) {
  const reach = stroke.width / 2 + 0.35;
  const p = stroke.points;
  if (p.length === 2) return Math.hypot(x - p[0], y - p[1]) <= reach;
  for (let i = 0; i < p.length - 2; i += 2) if (segment_distance(x, y, p[i], p[i + 1], p[i + 2], p[i + 3]) <= reach) return true;
  return false;
}

/** 칸 요소가 가리키는 표 칸 ('행:열', 표 칸이 아니면 "") */
const cell_of = (element: HTMLElement) => element.dataset.inkCell ?? "";
const parse_cell = (value: string): [number, number] | undefined => {
  const match = /^(\d+):(\d+)$/.exec(value);
  return match ? [Number(match[1]), Number(match[2])] : undefined;
};

/**
 * 번역본 전체를 덮는 그리기 판. doc = 번역본 문서 요소(글자 크기 단위를 여기서 잰다), 칸은 [data-ink] 요소
 * (표 칸은 data-ink = 표 id, data-ink-cell = '행:열').
 * ink_of(id) = 그 칸의 지금 획, on_ink(id, strokes, undo) = 칸의 획을 바꾼다
 */
export function PenOverlay({ pen, ink_of, on_ink }: { pen: PenState; ink_of: (id: string) => InkStroke[]; on_ink: (id: string, strokes: InkStroke[], undo: InkUndo) => void }) {
  const layer = useRef<HTMLDivElement>(null);
  const live = useRef<SVGPathElement>(null);
  // 그리는 중에 바뀐 칸 획을 바로 쓰려고 최신 함수를 둔다
  const latest = useRef({ ink_of, on_ink });
  useEffect(() => {
    latest.current = { ink_of, on_ink };
  });

  // 획 단위(px): 칸에 획을 그리는 단위(--ink_unit, InkLayer)를 그대로 잰다 (2026-12-11 담당자 지적 — 전에는 문서 글자 크기로 재어,
  // 편집 화면의 단위(글자 크기 × 1.105)와 달라 손을 떼면 획이 칸 왼쪽 위에서 먼 만큼 오른쪽 아래로 밀렸다. 확대하면 더 크게)
  const probe = useRef<HTMLSpanElement>(null);
  const unit = () => {
    const measured = probe.current?.getBoundingClientRect().width ?? 0;
    if (measured > 0) return measured;
    const doc = layer.current?.parentElement;
    return doc ? parseFloat(getComputedStyle(doc).fontSize) || 13 : 13;
  };
  const block_elements = () => [...(layer.current?.parentElement?.querySelectorAll<HTMLElement>("[data-ink]") ?? [])];

  /** 화면 점이 속한 칸 (안에 있으면 그 칸, 아니면 세로로 가장 가까운 칸). 표 칸은 표 안에 있으므로 같은 거리면 더 작은 칸 */
  const block_at = (x: number, y: number) => {
    // 표 안에서 시작하면 그 점이 든 표 칸(td·th 전체 — 칸 여백·원문 줄·한국어 뜻 줄 포함, PR #44 2차 리뷰: 표 안쪽 여백에서 그린 체크가
    // 표 기준으로 저장돼 출력에서 다른 행으로 갔음), 표 칸 사이 선 위면 가장 가까운 표 칸의 번역 글 상자에 붙인다
    const cells = block_elements().filter((element) => element.dataset.inkCell);
    let nearest: { element: HTMLElement; distance: number } | null = null;
    for (const element of cells) {
      const cell = element.closest("td, th")?.getBoundingClientRect();
      const table = element.closest("table")?.getBoundingClientRect();
      if (!cell || !table || x < table.left || x > table.right || y < table.top || y > table.bottom) continue;
      const dx = x < cell.left ? cell.left - x : x > cell.right ? x - cell.right : 0;
      const dy = y < cell.top ? cell.top - y : y > cell.bottom ? y - cell.bottom : 0;
      const distance = Math.hypot(dx, dy);
      if (!nearest || distance < nearest.distance) nearest = { element, distance };
    }
    if (nearest) {
      const rect = nearest.element.getBoundingClientRect();
      return { element: nearest.element, rect, distance: 0, area: rect.width * rect.height };
    }
    let best: { element: HTMLElement; rect: DOMRect; distance: number; area: number } | null = null;
    for (const element of block_elements()) {
      const rect = element.getBoundingClientRect();
      if (!rect.height) continue;
      const dy = y < rect.top ? rect.top - y : y > rect.bottom ? y - rect.bottom : 0;
      const dx = x < rect.left ? rect.left - x : x > rect.right ? x - rect.right : 0;
      const distance = dy * 1000 + dx;
      const area = rect.width * rect.height;
      if (!best || distance < best.distance || (distance === best.distance && area < best.area)) best = { element, rect, distance, area };
    }
    return best;
  };

  const erase_at = (x: number, y: number) => {
    const size = unit();
    for (const element of block_elements()) {
      const id = element.dataset.ink;
      if (!id) continue;
      const rect = element.getBoundingClientRect();
      const strokes = latest.current.ink_of(id);
      if (!strokes.length) continue;
      const ex = (x - rect.left) / size;
      const ey = (y - rect.top) / size;
      // 이 요소(표면 표 칸)에 붙은 획만 이 요소 기준 자리로 본다
      const at = cell_of(element);
      const index = strokes.findIndex((stroke) => ink_cell_of(stroke) === at && hits(stroke, ex, ey));
      if (index < 0) continue;
      latest.current.on_ink(
        id,
        strokes.filter((_, i) => i !== index),
        { kind: "erase", id, index, stroke: strokes[index] },
      );
      return;
    }
  };

  const start = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    event.preventDefault();
    const target = event.currentTarget;
    target.setPointerCapture(event.pointerId);
    const box = () => target.getBoundingClientRect();
    if (pen.tool === "eraser") {
      erase_at(event.clientX, event.clientY);
      // 빠르게 문질러 점 사이가 벌어져도 지나간 길 전체를 3px마다 확인
      let last_x = event.clientX;
      let last_y = event.clientY;
      const move = (e: PointerEvent) => {
        const steps = Math.max(1, Math.ceil(Math.hypot(e.clientX - last_x, e.clientY - last_y) / 3));
        for (let i = 1; i <= steps; i += 1) erase_at(last_x + ((e.clientX - last_x) * i) / steps, last_y + ((e.clientY - last_y) * i) / steps);
        last_x = e.clientX;
        last_y = e.clientY;
      };
      const up = () => {
        target.removeEventListener("pointermove", move);
        target.removeEventListener("pointerup", up);
        target.removeEventListener("pointercancel", up);
      };
      target.addEventListener("pointermove", move);
      target.addEventListener("pointerup", up);
      target.addEventListener("pointercancel", up);
      return;
    }
    const size = unit();
    const points: number[] = [event.clientX, event.clientY];
    const draw = () => {
      const rect = box();
      const local = points.map((value, i) => (i % 2 ? value - rect.top : value - rect.left));
      live.current?.setAttribute("d", ink_path(local));
    };
    live.current?.setAttribute("stroke", pen.color);
    live.current?.setAttribute("stroke-width", String(pen.width * size));
    draw();
    const move = (e: PointerEvent) => {
      const list = typeof e.getCoalescedEvents === "function" ? e.getCoalescedEvents() : [];
      for (const item of list.length ? list : [e]) {
        const last_x = points[points.length - 2];
        const last_y = points[points.length - 1];
        if (Math.hypot(item.clientX - last_x, item.clientY - last_y) < 0.6) continue;
        points.push(item.clientX, item.clientY);
      }
      draw();
    };
    const up = (e: PointerEvent) => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", up);
      target.removeEventListener("pointercancel", up);
      live.current?.setAttribute("d", "");
      if (e.type === "pointercancel") return;
      const found = block_at(points[0], points[1]);
      const id = found?.element.dataset.ink;
      if (!found || !id) return;
      const cell = parse_cell(cell_of(found.element));
      // 표 칸: 번역 글 상자 위(원문 줄)·아래(한국어 뜻·경고 줄)에서 시작한 획은 인쇄·Word에 그 줄이 없어 다른 행으로 밀리므로,
      // 시작점이 번역 글 높이 안에 오도록 획 전체를 위아래로 옮겨 붙인다 (모양은 그대로)
      let shift = 0;
      if (cell) {
        if (points[1] < found.rect.top) shift = found.rect.top - points[1];
        else if (points[1] > found.rect.bottom) shift = found.rect.bottom - points[1];
      }
      const local: number[] = [];
      for (let i = 0; i < points.length; i += 2) local.push(round((points[i] - found.rect.left) / size), round((points[i + 1] + shift - found.rect.top) / size));
      const stroke: InkStroke = cell ? { color: pen.color, width: pen.width, points: local, cell } : { color: pen.color, width: pen.width, points: local };
      latest.current.on_ink(id, [...latest.current.ink_of(id), stroke], { kind: "add", id, stroke });
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
    target.addEventListener("pointercancel", up);
  };

  return (
    <div ref={layer} className={styles.pen_overlay} data-tool={pen.tool} onPointerDown={start} aria-label="번역본 위에 펜으로 그리기">
      <span ref={probe} className={styles.pen_unit} aria-hidden="true" />
      <svg className={styles.pen_live} aria-hidden="true">
        <path ref={live} d="" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </div>
  );
}

/** 펜 도구 줄: 펜·지우개, 색, 굵기, 되돌리기, 모두 지우기, 펜 끄기 */
export function PenBar({ pen, on_pen, can_undo, on_undo, has_ink, on_clear, on_close }: { pen: PenState; on_pen: (pen: PenState) => void; can_undo: boolean; on_undo: () => void; has_ink: boolean; on_clear: () => void; on_close: () => void }) {
  // 도구 줄은 번역본 위쪽(대조 줄 아래)에 끼어들어 붙는다 (2026-12-10). 끼어든 높이만큼 문서가 밀리므로,
  // 이미 아래로 스크롤해 보던 중이면 그만큼 스크롤을 내려 보던 자리가 그대로 보이게 (끌 때는 되돌림)
  const bar_ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const bar = bar_ref.current;
    let scroller = bar?.parentElement ?? null;
    while (scroller && !(["auto", "scroll"].includes(getComputedStyle(scroller).overflowY) && scroller.scrollHeight > scroller.clientHeight)) scroller = scroller.parentElement;
    if (!bar || !scroller || scroller.scrollTop <= 0) return;
    const style = getComputedStyle(bar);
    const shift = bar.getBoundingClientRect().height + parseFloat(style.marginTop) + parseFloat(style.marginBottom);
    const box = scroller;
    box.scrollTop += shift;
    return () => {
      box.scrollTop = Math.max(0, box.scrollTop - shift);
    };
  }, []);
  return (
    <div ref={bar_ref} className={styles.pen_bar} role="toolbar" aria-label="펜 도구">
      <span className={styles.pen_bar_group}>
        <button type="button" className={styles.button_ghost} aria-pressed={pen.tool === "pen"} onClick={() => on_pen({ ...pen, tool: "pen" })}>
          ✎ 펜
        </button>
        <button type="button" className={styles.button_ghost} aria-pressed={pen.tool === "eraser"} onClick={() => on_pen({ ...pen, tool: "eraser" })} title="지울 획 위를 누르거나 문지르기">
          지우개
        </button>
      </span>
      <span className={styles.pen_bar_group}>
        {pen_colors.map((item) => (
          <button key={item.value} type="button" className={`${styles.button_ghost} ${styles.pen_color}`} aria-pressed={pen.tool === "pen" && pen.color === item.value} onClick={() => on_pen({ ...pen, tool: "pen", color: item.value })} title={item.label} aria-label={item.label}>
            <span className={styles.pen_swatch} style={{ background: item.value }} />
          </button>
        ))}
      </span>
      <span className={styles.pen_bar_group}>
        {pen_widths.map((item) => (
          <button key={item.value} type="button" className={styles.button_ghost} aria-pressed={pen.tool === "pen" && pen.width === item.value} onClick={() => on_pen({ ...pen, tool: "pen", width: item.value })}>
            {item.label}
          </button>
        ))}
      </span>
      <span className={styles.pen_bar_group}>
        <button type="button" className={styles.button_ghost} disabled={!can_undo} onClick={on_undo}>
          되돌리기
        </button>
        <button type="button" className={styles.button_ghost} disabled={!has_ink} onClick={on_clear}>
          모두 지우기
        </button>
      </span>
      {/* 그리기를 끝내는 단추는 다른 동작과 떼어 줄 오른쪽 끝에 */}
      <span className={`${styles.pen_bar_group} ${styles.pen_bar_close}`}>
        <button type="button" className={styles.button_ghost} onClick={on_close} title="Esc">
          펜 끄기
        </button>
      </span>
    </div>
  );
}
