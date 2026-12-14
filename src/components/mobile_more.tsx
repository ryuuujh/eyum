"use client";

// 좁은 화면(800px 이하)에서 덜 쓰는 단추(내려받기·내보내기·임시저장 등)를 [⋯] 하나에 접어 넣는다 (12/14 채채, 반응형).
// 넓은 화면에서는 [⋯]를 숨기고 안의 단추를 원래 자리에 그대로 보인다 (globals.css 끝 '좁은 화면 [⋯] 더 보기').
import { useEffect, useRef, useState, type ReactNode } from "react";

export function MobileMore({ children, label = "더 보기" }: { children: ReactNode; label?: string }) {
  const [open, set_open] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const on_down = (event: PointerEvent) => {
      if (box.current && event.target instanceof Node && !box.current.contains(event.target)) set_open(false);
    };
    const on_key = (event: KeyboardEvent) => {
      if (event.key === "Escape") set_open(false);
    };
    document.addEventListener("pointerdown", on_down);
    window.addEventListener("keydown", on_key);
    return () => {
      document.removeEventListener("pointerdown", on_down);
      window.removeEventListener("keydown", on_key);
    };
  }, [open]);

  return (
    <div ref={box} className="m_more" data-open={open ? "" : undefined}>
      <button type="button" className="m_more_btn" aria-label={label} title={label} aria-expanded={open} onClick={() => set_open((value) => !value)}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">
          <circle cx="5" cy="12" r="1.8" />
          <circle cx="12" cy="12" r="1.8" />
          <circle cx="19" cy="12" r="1.8" />
        </svg>
      </button>
      <div
        className="m_more_panel"
        onClick={(event) => {
          // 바로 실행되는 것(링크, 메뉴 항목, 목록에 바로 놓인 단추)을 누르면 닫는다.
          // 안쪽 메뉴를 여는 단추(내려받기 ⌄ 등)와 그 메뉴 안의 고르기 단추는 그대로 둔다
          const target = event.target instanceof Element ? event.target.closest("button, a, [role='menuitem']") : null;
          if (!target) return;
          const opens_menu = target.hasAttribute("aria-haspopup") || target.hasAttribute("aria-expanded");
          const direct = target.parentElement === event.currentTarget || target.parentElement?.parentElement === event.currentTarget;
          if (!opens_menu && (target.tagName === "A" || target.getAttribute("role") === "menuitem" || direct)) set_open(false);
        }}
      >
        {children}
      </div>
    </div>
  );
}
