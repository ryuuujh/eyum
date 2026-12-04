"use client";

// 특이사항 메모 '전체 보기'의 관련 업무 필터 (상자 하나).
// 메모 카드의 초록 칩 자리에는 HOME에서 쓴 메모면 관련 업무(바이어 요청 등), 탭에서 쓴 메모면 탭 이름(CI/PL 등)이 보이므로
// 필터도 둘을 한 상자에서 고른다. 펼치면 2열: 왼쪽 HOME에서 쓴 메모의 업무, 오른쪽 각 탭에서 쓴 메모.
// 창은 브라우저 popover(맨 위 층)로 띄워 전체 보기 창 안에서도 잘리지 않고, Esc는 이 창만 닫는다.
// 왼쪽 열 맨 아래 [✎ 목록 편집]은 메모 작성 칸과 같은 관련 업무 편집 창을 연다.
import { useEffect, useId, useRef, useState } from "react";
import styles from "../../app/home.module.css";
import { EditableListEditor, open_list_editor, place_panel, visible_items } from "./editable_list_select";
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
  const editor = useRef<HTMLDivElement>(null);
  const category_list = useNoteCategoryList();
  const [open, set_open] = useState(false);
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
      if (now_open) element.querySelector<HTMLButtonElement>("[aria-pressed='true']")?.focus();
    };
    element.addEventListener("toggle", on_toggle);
    return () => element.removeEventListener("toggle", on_toggle);
  }, []);

  function toggle() {
    const element = panel.current;
    const anchor = button.current;
    if (!element || !anchor) return;
    if (open) return element.hidePopover();
    // 폭은 내용에 맞춘다 (연 뒤에 재서 화면 안으로)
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

  const option = (scope: NoteScope, label: string, className = styles.scope_option, title?: string) => (
    <button key={scope || "all"} type="button" className={className} aria-pressed={value === scope} onClick={() => pick(scope)} title={title}>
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
        <span aria-hidden="true">▾</span>
      </button>
      <div ref={panel} id={id} popover="auto" className={styles.scope_panel} role="dialog" aria-label="관련 업무로 거르기">
        {option("", "모든 업무")}
        <div className={styles.scope_columns}>
          <div className={styles.scope_column} role="group" aria-label="HOME에서 쓴 메모">
            {/* 열 제목을 누르면 그 열 전체 (HOME 메모 전체) */}
            {option("home", "HOME 메모", styles.scope_head, "HOME에서 쓴 메모 전체 보기")}
            {categories.map((key) => option(`cat:${key}`, note_category_label(key, prefs.custom_note_categories)))}
            <button
              type="button"
              className={`${styles.scope_option} ${styles.scope_edit}`}
              onClick={() => {
                panel.current?.hidePopover();
                open_list_editor(editor.current, button.current);
              }}
            >
              ✎ 목록 편집
            </button>
          </div>
          <div className={styles.scope_column} role="group" aria-label="각 탭에서 쓴 메모">
            {option("tabs", "탭 메모", styles.scope_head, "각 탭에서 쓴 메모 전체 보기")}
            {Object.entries(note_tabs).map(([key, name]) => option(`tab:${key}`, name))}
          </div>
        </div>
      </div>
      {/* 편집 창에서 업무를 빼면(지금 거른 업무면 '모든 업무'로), 새로 추가하면 그 업무로 거른다 */}
      <EditableListEditor
        panel_ref={editor}
        {...category_list}
        value={value.startsWith("cat:") ? value.slice(4) : ""}
        on_change={(key) => on_change(key ? `cat:${key}` : "")}
        empty_label="모든 업무"
      />
    </>
  );
}
