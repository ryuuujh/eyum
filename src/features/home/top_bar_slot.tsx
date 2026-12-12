"use client";

// HOME에서 공통 상단바(components/dashboard_frame.tsx의 header.top_bar) 오른쪽에 내용을 끼워 넣는다 (예: 알림 종).
// 공통 틀 파일은 고치지 않고, HOME 화면이 떠 있는 동안만 상단바의 마지막 칸(국가 선택) 앞에 자리를 만들었다가 떠날 때 지운다.
// HOME에서는 상단바의 국가 선택 칸을 숨긴다 (2026-12-09 담당자 요청. 다른 탭으로 가면 다시 보임. 주소의 ?country= 값은 그대로 쓰임).
// 모든 탭에서 종을 보이려면 공통 틀에 자리를 두어야 한다 (미정, 공통 담당과 협의).
import { useCallback, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import styles from "../../app/home.module.css";

const home_top_bar_height = "3.5rem";

export function TopBarSlot({ children }: { children: ReactNode }) {
  const [host, set_host] = useState<HTMLElement | null>(null);
  // 화면에 붙을 때 상단바에 자리를 만들고, 떠날 때 지운다 (보이지 않는 표식의 ref로 시점을 잡음)
  const attach = useCallback((marker: HTMLSpanElement | null) => {
    const bar = marker && document.querySelector("header.top_bar");
    if (!bar) return;
    const element = document.createElement("div");
    element.className = styles.top_bar_slot;
    const picker = bar.querySelector<HTMLElement>(":scope > .country_picker");
    bar.insertBefore(element, picker ?? null);
    if (picker) picker.style.display = "none";
    // HOME에서는 상단바를 낮게 (2026-12-09 담당자 요청: 맨 위 띠를 줄여 본문을 넓게). 68px → 56px, 떠날 때 되돌림.
    // home.module.css의 .dashboard 높이 계산(100dvh - 3.5rem)과 같은 값이어야 한다
    const header = bar as HTMLElement;
    header.style.minHeight = home_top_bar_height;
    set_host(element);
    return () => {
      header.style.minHeight = "";
      if (picker) picker.style.display = "";
      element.remove();
      set_host(null);
    };
  }, []);
  return (
    <>
      <span ref={attach} hidden />
      {host && createPortal(children, host)}
    </>
  );
}
