"use client";

import { createContext, useContext, useEffect, useState, useSyncExternalStore } from "react";
import type { Dispatch, ReactNode, SetStateAction } from "react";

const sidebar_context = createContext<[boolean | null, Dispatch<SetStateAction<boolean | null>>] | null>(null);
// 1100px 이하(태블릿 · 작은 노트북)는 처음에 사이드바를 접어 둔다 (본문 폭 확보, 12/14 반응형).
// 800px 이하는 globals.css가 위 메뉴로 바꾸고, 801~1100px은 아이콘만 남는 접힌 사이드바로 시작한다. 직접 펴면 그대로 유지.
const narrow_query = "(max-width: 1100px)";
// 800px 이하는 메뉴가 왼쪽에서 밀려 나오는 세로 서랍(globals.css 끝 '왼쪽 서랍 메뉴'). 다른 화면으로 가거나 Esc를 누르면 닫는다 (12/14 채채)
const drawer_query = "(max-width: 800px)";

function subscribe_to_width(on_change: () => void) {
  const media = window.matchMedia(narrow_query);
  media.addEventListener("change", on_change);
  return () => media.removeEventListener("change", on_change);
}

function is_desktop() {
  return !window.matchMedia(narrow_query).matches;
}

export function SidebarProvider({ children }: { children: ReactNode }) {
  const state = useState<boolean | null>(null);
  const [, set_preference] = state;

  // 서랍 메뉴(800px 이하): 메뉴 안 링크를 누르거나 Esc를 누르면 닫는다. 넓은 화면의 접기·펴기 선택은 그대로 둔다
  useEffect(() => {
    const narrow = () => window.matchMedia(drawer_query).matches;
    const on_click = (event: MouseEvent) => {
      if (narrow() && event.target instanceof Element && event.target.closest("#sidebar_menu a")) set_preference(null);
    };
    const on_key = (event: KeyboardEvent) => {
      if (event.key === "Escape" && narrow()) set_preference(null);
    };
    document.addEventListener("click", on_click);
    window.addEventListener("keydown", on_key);
    return () => {
      document.removeEventListener("click", on_click);
      window.removeEventListener("keydown", on_key);
    };
  }, [set_preference]);

  return <sidebar_context.Provider value={state}>{children}</sidebar_context.Provider>;
}

/** 서랍 메뉴(800px 이하)의 닫기 단추와 뒤 배경. 넓은 화면에서는 CSS가 숨긴다 */
export function SidebarDrawerClose() {
  const state = useContext(sidebar_context);
  if (!state) throw new Error("SidebarDrawerClose requires SidebarProvider");
  const [, set_preference] = state;
  return (
    <button type="button" className="drawer_close" aria-label="메뉴 닫기" title="메뉴 닫기" onClick={() => set_preference(null)}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true" focusable="false">
        <path d="M6 6l12 12M18 6 6 18" />
      </svg>
    </button>
  );
}

export function SidebarBackdrop() {
  const state = useContext(sidebar_context);
  if (!state) throw new Error("SidebarBackdrop requires SidebarProvider");
  const [preference, set_preference] = state;
  if (!preference) return null;
  return <div className="drawer_backdrop" aria-hidden="true" onClick={() => set_preference(null)} />;
}

export function SidebarToggle() {
  const state = useContext(sidebar_context);
  const wide = useSyncExternalStore(subscribe_to_width, is_desktop, () => true);
  if (!state) throw new Error("SidebarToggle requires SidebarProvider");
  const [preference, set_preference] = state;
  const expanded = preference ?? wide;
  const label = expanded ? "사이드바 접기" : "사이드바 펼치기";

  return (
    <button
      type="button"
      className="sidebar_toggle"
      aria-expanded={expanded}
      data-auto={preference === null ? "" : undefined}
      aria-controls="sidebar_menu"
      aria-label={label}
      title={label}
      onClick={() => set_preference(!expanded)}
    >
      <svg
        width="16" height="16" viewBox="0 0 16 16" fill="none"
        stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"
        aria-hidden="true" focusable="false"
      >
        <path d="M8 4 4 8l4 4M13 4 9 8l4 4" />
      </svg>
      {/* 800px 이하(서랍 메뉴)에서만 보이는 세 줄 아이콘 */}
      <svg
        className="drawer_icon" width="20" height="20" viewBox="0 0 24 24" fill="none"
        stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"
        aria-hidden="true" focusable="false"
      >
        <path d="M4 7h16M4 12h16M4 17h16" />
      </svg>
    </button>
  );
}
