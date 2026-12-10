"use client";

// 특이사항 메모 '전체 보기'의 관련 업무 필터 (상자 하나).
// 메모 카드의 초록 칩 자리에는 HOME에서 쓴 메모면 관련 업무(바이어 요청 등), 탭에서 쓴 메모면 탭 이름(CI/PL 등)이 보이므로
// 필터도 둘을 한 상자에서 고른다. 펼치면 한 열: 모든 업무 → HOME에서 쓴 메모의 업무들(제목 없음, 2026-12-07) → [탭 메모 ›].
// [탭 메모 ›]를 누르면(→ 키도) 오른쪽에 탭 목록(탭 메모 전체·제품 관리…)이 열린다(← 키로 닫힘). 2026-12-07 간결하게 정리:
// 2열·열 제목 누르기('HOME 메모 전체')·[✎ 목록 편집]은 뺐다(업무 목록 편집은 메모 작성 창의 관련 업무 칸에서).
// 창은 브라우저 popover(맨 위 층)로 띄워 전체 보기 창 안에서도 잘리지 않고, Esc는 이 창만 닫는다.
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import styles from "../../app/home.module.css";
import { place_panel, visible_items } from "./editable_list_select";
import { useNoteCategoryList } from "./event_type_select";
import { note_category_label } from "./home_constants";
import { useHomePrefs } from "./home_store";
import { note_tabs } from "./note_tabs";
import type { StoredNote } from "./notes_store";

/** '' 모든 업무 / 'home' HOME에서 쓴 메모 전체 / 'tabs' 탭에서 쓴 메모 전체 / 'cat:<업무>' / 'tab:<탭>' */
export type NoteScope = "" | "home" | "tabs" | `cat:${string}` | `tab:${string}`;

export function note_in_scope(note: StoredNote, scope: NoteScope) {
  if (!scope) return true;
  if (scope === "home") return !note.source_tab;
  if (scope === "tabs") return !!note.source_tab;
  if (scope.startsWith("tab:")) return note.source_tab === scope.slice(4);
  return !note.source_tab && note.work_category === scope.slice(4);
}

const panel_height = 240;

export function NoteScopeFilter({ value, on_change }: { value: NoteScope; on_change: (value: NoteScope) => void }) {
  const prefs = useHomePrefs().value;
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  const sub = useRef<HTMLDivElement>(null);
  const category_list = useNoteCategoryList();
  const [open, set_open] = useState(false);
  // 오른쪽 탭 목록이 열렸는지. 창을 열 때 지금 탭 하나로 거르고 있으면 열어 둔다
  const [tabs_open, set_tabs_open] = useState(false);
  const tab_picked = value === "tabs" || value.startsWith("tab:");
  const id = useId();

  // 업무 목록: 목록에서 뺀 기본 업무 제외, 직접 만든 업무, '기타'는 맨 끝 (메모 작성 칸과 같은 순서)
  const categories = visible_items(category_list.builtins, category_list.other_key, category_list.list);
  const label_of = (scope: NoteScope) => {
    if (!scope) return "모든 업무";
    if (scope === "home") return "HOME 메모 전체";
    if (scope === "tabs") return "탭 메모 전체";
    if (scope.startsWith("tab:")) return note_tabs[scope.slice(4)] ?? "모든 업무";
    return note_category_label(scope.slice(4), prefs.custom_note_categories);
  };

  useEffect(() => {
    const element = panel.current;
    if (!element) return;
    const on_toggle = (event: Event) => {
      const now_open = (event as ToggleEvent).newState === "open";
      set_open(now_open);
      // 고른 줄(탭을 골랐으면 [탭 메모 ›])에 초점
      if (now_open) (element.querySelector<HTMLButtonElement>("[aria-pressed='true']") ?? element.querySelector<HTMLButtonElement>("[data-picked]"))?.focus();
    };
    element.addEventListener("toggle", on_toggle);
    return () => element.removeEventListener("toggle", on_toggle);
  }, []);

  // 탭 목록을 열고 닫으면 창 폭이 바뀌므로 화면 안에 다시 맞춘다
  useEffect(() => {
    const element = panel.current;
    const anchor = button.current;
    if (!open || !element || !anchor) return;
    const rect = anchor.getBoundingClientRect();
    const width = element.getBoundingClientRect().width;
    element.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - width - 8))}px`;
  }, [open, tabs_open]);

  function toggle() {
    const element = panel.current;
    const anchor = button.current;
    if (!element || !anchor) return;
    if (open) return element.hidePopover();
    // 폭은 내용에 맞춘다 (연 뒤에 재서 화면 안으로)
    set_tabs_open(tab_picked);
    const rect = anchor.getBoundingClientRect();
    element.style.left = `${Math.max(8, rect.left)}px`;
    place_panel(element, rect, panel_height);
    element.showPopover();
    const width = element.getBoundingClientRect().width;
    element.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - width - 8))}px`;
  }

  function pick(next: NoteScope) {
    on_change(next);
    panel.current?.hidePopover();
    button.current?.focus();
  }

  const option = (scope: NoteScope, label: string) => (
    <button key={scope || "all"} type="button" className={styles.scope_option} aria-pressed={value === scope} onClick={() => pick(scope)}>
      {label}
    </button>
  );

  return (
    <>
      <button
        ref={button}
        type="button"
        className={`${styles.select_small} ${styles.scope_button}`}
        aria-label={`메모 관련 업무 필터: ${label_of(value)}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={id}
        onClick={toggle}
      >
        <span>{label_of(value)}</span>
        {/* 옆의 국가 선택 칸과 같은 꺾쇠 화살표 (채운 세모 ▾ 대신, 2026-12-10 창 점검) */}
        <svg className={styles.scope_caret} viewBox="0 0 12 12" aria-hidden="true">
          <path d="m2.5 4.5 3.5 3.5 3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      <div ref={panel} id={id} popover="auto" className={styles.scope_panel} role="dialog" aria-label="관련 업무로 거르기">
        <div className={styles.scope_main}>
          {option("", "모든 업무")}
          {categories.map((key) => option(`cat:${key}`, note_category_label(key, prefs.custom_note_categories)))}
          <button
            ref={more}
            type="button"
            className={`${styles.scope_option} ${styles.scope_more}`}
            aria-expanded={tabs_open}
            aria-controls={`${id}_tabs`}
            data-picked={tab_picked || undefined}
            onClick={() => set_tabs_open((current) => !current)}
            onKeyDown={(event) => {
              if (event.key !== "ArrowRight") return;
              event.preventDefault();
              set_tabs_open(true);
              // 열린 뒤 첫 줄로
              window.requestAnimationFrame(() => sub.current?.querySelector<HTMLButtonElement>("button")?.focus());
            }}
          >
            <span>탭 메모{value.startsWith("tab:") ? ` · ${note_tabs[value.slice(4)] ?? ""}` : value === "tabs" ? " · 전체" : ""}</span>
            <span aria-hidden="true">›</span>
          </button>
        </div>
        {tabs_open && (
          <div
            ref={sub}
            id={`${id}_tabs`}
            className={styles.scope_sub}
            role="group"
            aria-label="각 탭에서 쓴 메모"
            onKeyDown={(event: KeyboardEvent<HTMLDivElement>) => {
              if (event.key !== "ArrowLeft") return;
              event.preventDefault();
              set_tabs_open(false);
              more.current?.focus();
            }}
          >
            {option("tabs", "탭 메모 전체")}
            {Object.entries(note_tabs).map(([key, name]) => option(`tab:${key}`, name))}
          </div>
        )}
      </div>
    </>
  );
}
