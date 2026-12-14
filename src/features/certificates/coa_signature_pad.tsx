"use client";

// 펜으로 서명 그리기 (2026-12-08 담당자 요청). 마우스·터치패드·태블릿 펜·손가락으로 그린다(Pointer Events, 펜은 누르는 힘에 따라 굵기).
// 색(검정·파랑)·굵기(가늘게·보통·굵게)를 고르고 [한 획 지우기]·[모두 지우기], [넣기]를 누르면 그린 곳만 잘라 투명 배경 PNG로 넣는다.
import { useEffect, useRef, useState } from "react";
import { image_from_drawing, SealError } from "./coa_seal";
import type { SignatureImage } from "./coa_document";
import styles from "./coa.module.css";

type Point = { x: number; y: number; p: number };
type Stroke = { color: string; width: number; points: Point[] };
const colors = [
  { value: "#111827", label: "검정" },
  { value: "#1d3f8f", label: "파랑" },
];
const widths = [
  { value: 1.6, label: "가늘게" },
  { value: 2.6, label: "보통" },
  { value: 4, label: "굵게" },
];
const pad_height = 200;

export function SignaturePad({ busy, on_done, on_cancel }: { busy: boolean; on_done: (image: SignatureImage) => void; on_cancel: () => void }) {
  const canvas_ref = useRef<HTMLCanvasElement>(null);
  const [strokes, set_strokes] = useState<Stroke[]>([]);
  const drawing = useRef<Stroke | null>(null);
  const [color, set_color] = useState(colors[0].value);
  const [width, set_width] = useState(widths[1].value);
  const [error, set_error] = useState("");

  // 화면 폭에 맞추고 선명하게(기기 픽셀 비율) 다시 그린다
  const redraw = (list: Stroke[]) => {
    const canvas = canvas_ref.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    const ratio = window.devicePixelRatio || 1;
    const css_width = canvas.clientWidth;
    if (canvas.width !== Math.round(css_width * ratio) || canvas.height !== Math.round(pad_height * ratio)) {
      canvas.width = Math.round(css_width * ratio);
      canvas.height = Math.round(pad_height * ratio);
    }
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, css_width, pad_height);
    context.lineCap = "round";
    context.lineJoin = "round";
    for (const stroke of list) draw_stroke(context, stroke);
  };

  useEffect(() => {
    redraw(strokes);
    const canvas = canvas_ref.current;
    if (!canvas) return;
    const observer = new ResizeObserver(() => redraw(strokes));
    observer.observe(canvas);
    return () => observer.disconnect();
  });

  const point_of = (event: React.PointerEvent<HTMLCanvasElement>): Point => {
    const rect = event.currentTarget.getBoundingClientRect();
    // 펜은 누르는 힘(0~1), 마우스·손가락은 0.5로
    const p = event.pointerType === "pen" && event.pressure > 0 ? event.pressure : 0.5;
    return { x: event.clientX - rect.left, y: event.clientY - rect.top, p };
  };

  return (
    <div className={styles.sign_pad}>
      <div className={styles.sign_pad_tools}>
        <span>색</span>
        {colors.map((item) => (
          <button key={item.value} type="button" className={styles.button_ghost} aria-pressed={color === item.value} onClick={() => set_color(item.value)}>
            <span className={styles.sign_pad_swatch} style={{ background: item.value }} aria-hidden />
            {item.label}
          </button>
        ))}
        <span>굵기</span>
        {widths.map((item) => (
          <button key={item.value} type="button" className={styles.button_ghost} aria-pressed={width === item.value} onClick={() => set_width(item.value)}>
            {item.label}
          </button>
        ))}
      </div>
      <canvas
        ref={canvas_ref}
        className={styles.sign_pad_canvas}
        style={{ height: pad_height }}
        aria-label="서명을 그리는 칸 (마우스·펜·손가락으로 그리기)"
        onPointerDown={(event) => {
          if (event.button !== 0 && event.pointerType === "mouse") return;
          event.currentTarget.setPointerCapture(event.pointerId);
          drawing.current = { color, width, points: [point_of(event)] };
          set_error("");
          redraw([...strokes, drawing.current]);
        }}
        onPointerMove={(event) => {
          if (!drawing.current) return;
          // 빠르게 움직일 때 놓친 점까지 (부드러운 선)
          const events = typeof event.nativeEvent.getCoalescedEvents === "function" ? event.nativeEvent.getCoalescedEvents() : [];
          const rect = event.currentTarget.getBoundingClientRect();
          if (events.length) for (const one of events) drawing.current.points.push({ x: one.clientX - rect.left, y: one.clientY - rect.top, p: one.pointerType === "pen" && one.pressure > 0 ? one.pressure : 0.5 });
          else drawing.current.points.push(point_of(event));
          redraw([...strokes, drawing.current]);
        }}
        onPointerUp={() => {
          if (!drawing.current) return;
          const done = drawing.current;
          drawing.current = null;
          set_strokes((list) => [...list, done]);
        }}
        onPointerCancel={() => {
          drawing.current = null;
          redraw(strokes);
        }}
      />
      <p className={styles.hint}>칸 안에 서명을 그려 주세요. 그린 부분만 잘라 투명 배경으로 넣습니다(넣은 뒤 크기·자리를 바꿀 수 있음).</p>
      <div className={styles.sign_pad_actions}>
        <button type="button" className={styles.button_ghost} disabled={!strokes.length || busy} onClick={() => set_strokes((list) => list.slice(0, -1))}>
          한 획 지우기
        </button>
        <button type="button" className={styles.button_ghost} disabled={!strokes.length || busy} onClick={() => set_strokes([])}>
          모두 지우기
        </button>
        <span className={styles.sign_pad_spacer} />
        <button type="button" className={styles.button_ghost} onClick={on_cancel} disabled={busy}>
          취소
        </button>
        <button
          type="button"
          className={styles.button_primary}
          disabled={!strokes.length || busy}
          onClick={() => {
            const canvas = canvas_ref.current;
            if (!canvas) return;
            try {
              const image = image_from_drawing(canvas);
              if (!image) set_error("그린 서명이 없습니다.");
              else on_done(image);
            } catch (failure) {
              set_error(failure instanceof SealError ? failure.message : "서명을 넣지 못했습니다.");
            }
          }}
        >
          넣기
        </button>
      </div>
      {error && (
        <p className={styles.alert} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/** 한 획 그리기: 점 사이를 중간점 곡선으로 이어 부드럽게, 펜 힘에 따라 굵기 */
function draw_stroke(context: CanvasRenderingContext2D, stroke: Stroke) {
  const { points } = stroke;
  context.strokeStyle = stroke.color;
  context.fillStyle = stroke.color;
  if (points.length === 1) {
    context.beginPath();
    context.arc(points[0].x, points[0].y, (stroke.width * (0.5 + points[0].p)) / 2, 0, Math.PI * 2);
    context.fill();
    return;
  }
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    const before = points[i - 2] ?? a;
    context.lineWidth = stroke.width * (0.5 + (a.p + b.p) / 2);
    context.beginPath();
    context.moveTo((before.x + a.x) / 2, (before.y + a.y) / 2);
    context.quadraticCurveTo(a.x, a.y, (a.x + b.x) / 2, (a.y + b.y) / 2);
    context.stroke();
  }
  const last = points[points.length - 1];
  const prev = points[points.length - 2];
  context.beginPath();
  context.moveTo((prev.x + last.x) / 2, (prev.y + last.y) / 2);
  context.lineTo(last.x, last.y);
  context.stroke();
}
