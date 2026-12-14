"use client";
// 수출신고서 탭 나눠 보기 (Claude, 12/09). 왼쪽은 작성 안내, 오른쪽은 실제 UNI-PASS 화면을 대시보드 안에 띄운다.
// UNI-PASS는 다른 사이트라 브라우저가 화면 안쪽을 읽거나 채우는 것을 막는다 → 자동 입력 없음, 왼쪽에서 복사해 오른쪽에 붙여 넣는다.
// 인증서 로그인이 안에서 안 되거나 화면이 막히면 [새 창으로 열기]로 쓴다.
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import s from "../declaration.module.css";

export const UNIPASS_URL = "https://unipass.customs.go.kr/csp/index.do";
const SPLIT_KEY = "eyum_export_declaration_split_v1";
const MIN_PCT = 30;
const MAX_PCT = 75;
const WIDE_PX = 1100;   // 이보다 좁은 화면은 처음 열 때 UNI-PASS를 접어 둔다 (CSS도 같은 폭에서 오른쪽을 숨김)

type Split = { open: boolean; left_pct: number };

const clamp_pct = (v: number) => Math.min(MAX_PCT, Math.max(MIN_PCT, Math.round(v)));

function load_split(): Split {
  const base: Split = { open: window.innerWidth >= WIDE_PX, left_pct: 50 };
  try {
    const v = JSON.parse(window.localStorage.getItem(SPLIT_KEY) ?? "null") as Partial<Split> | null;
    if (!v) return base;
    return {
      open: typeof v.open === "boolean" ? v.open : base.open,
      left_pct: typeof v.left_pct === "number" && Number.isFinite(v.left_pct) ? clamp_pct(v.left_pct) : base.left_pct,
    };
  } catch {
    return base;
  }
}

export function UnipassSplit({ children }: { children: ReactNode }) {
  const [split, set_split] = useState<Split | null>(null);
  const [dragging, set_dragging] = useState(false);
  const [frame_key, set_frame_key] = useState(0);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => { queueMicrotask(() => set_split(load_split())); }, []);
  useEffect(() => {
    if (!split || dragging) return;   // 끄는 중에는 놓을 때 한 번만 저장
    try { window.localStorage.setItem(SPLIT_KEY, JSON.stringify(split)); } catch { /* 저장 못 해도 화면은 그대로 */ }
  }, [split, dragging]);

  const open = split?.open ?? false;
  const left_pct = split?.left_pct ?? 50;
  const set_pct = (v: number) => set_split((x) => (x ? { ...x, left_pct: clamp_pct(v) } : x));

  const on_move = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragging || !box.current) return;
    const r = box.current.getBoundingClientRect();
    if (r.width > 0) set_pct(((e.clientX - r.left) / r.width) * 100);
  };
  const on_down = (e: PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    set_dragging(true);
  };
  const on_up = (e: PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    set_dragging(false);
  };
  const on_key = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 10 : 2;
    if (e.key === "ArrowLeft") { e.preventDefault(); set_pct(left_pct - step); }
    else if (e.key === "ArrowRight") { e.preventDefault(); set_pct(left_pct + step); }
    else if (e.key === "Home") { e.preventDefault(); set_pct(MIN_PCT); }
    else if (e.key === "End") { e.preventDefault(); set_pct(MAX_PCT); }
  };

  return (
    <div className={`${s.split_wrap} ${open ? s.split_open : ""}`}>
      <div className={s.split_bar}>
        <b>UNI-PASS</b>
        {/* 12/13 20차: 접은 화면에서는 오른쪽 UNI-PASS가 없으므로 안내 문구를 바꾼다 */}
        <span className={s.desc}>{open ? "왼쪽 값 클릭 → 오른쪽 UNI-PASS 칸에 붙여넣기 (Ctrl/⌘+V)" : "값 클릭 → 복사 · [UNI-PASS 띄우기] 또는 [새 창으로 열기] 후 붙여넣기 (Ctrl/⌘+V)"}</span>
        <div className={s.spacer} />
        {split && (
          <button type="button" className={`${s.btn} ${s.split_toggle}`} aria-expanded={open} onClick={() => set_split((x) => (x ? { ...x, open: !x.open } : x))}>
            {open ? "UNI-PASS 접기" : "UNI-PASS 띄우기"}
          </button>
        )}
        {open && <button type="button" className={`${s.btn} ${s.split_toggle}`} onClick={() => set_frame_key((k) => k + 1)}>UNI-PASS 첫 화면으로</button>}
        <a className={s.btn} href={UNIPASS_URL} target="_blank" rel="noopener noreferrer">새 창으로 열기</a>
      </div>

      <div ref={box} className={`${s.split} ${dragging ? s.split_drag : ""}`} style={open ? { gridTemplateColumns: `minmax(0, ${left_pct}fr) 10px minmax(0, ${100 - left_pct}fr)` } : undefined}>
        <div className={s.split_left}>{children}</div>
        {open && (
          <>
            <div
              className={s.split_div}
              role="separator"
              aria-orientation="vertical"
              aria-label="안내·UNI-PASS 폭 조절"
              aria-valuemin={MIN_PCT}
              aria-valuemax={MAX_PCT}
              aria-valuenow={left_pct}
              tabIndex={0}
              title="끌어서 폭 조절 (더블클릭: 반반)"
              onPointerDown={on_down}
              onPointerMove={on_move}
              onPointerUp={on_up}
              onPointerCancel={on_up}
              onDoubleClick={() => set_pct(50)}
              onKeyDown={on_key}
            />
            <section className={s.split_right} aria-label="UNI-PASS 화면">
              <iframe key={frame_key} className={s.split_frame} src={UNIPASS_URL} title="UNI-PASS" allow="clipboard-read; clipboard-write" />
              <p className={s.split_hint}>로그인이 안 되거나 화면이 안 나오면 위 [새 창으로 열기]</p>
            </section>
          </>
        )}
      </div>
    </div>
  );
}
