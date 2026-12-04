"use client";

// HOME에서 목록을 직접 고칠 수 있는 선택 칸 (일정 유형, 메모의 관련 업무가 같이 쓴다).
// 맨 아래 [✎ 목록 편집]을 고르면 편집 창이 열린다:
// - 항목마다 ✕(목록에서 뺌), 새 항목 추가(Enter 또는 [추가]). '기타'는 늘 남아 고칠 수 없으므로 편집 창에는 보이지 않는다
// - 뺀 항목은 아래에 [↺ 이름](되돌리기)와 [×](삭제: 편집 창에서도 사라짐, 같은 이름으로 다시 추가하면 되살아남)
// 목록은 HOME 화면 설정(브라우저 저장)에 남고, 빼거나 삭제해도 그 항목으로 저장된 예전 일정·메모의 이름은 그대로 보인다.
// 창은 브라우저 popover(맨 위 층)로 띄워 등록 창 안에서도 잘리지 않는다. 등록 창의 form 안에 있으므로 form을 겹쳐 쓰지 않는다.
import { useEffect, useRef, useState, type RefObject } from "react";
import styles from "../../app/home.module.css";
import { custom_label_max, custom_type_max, type CustomListItem, type CustomTypeId } from "./home_constants";
import { HomeStoreError } from "./home_store";

/** hidden: 목록에서 뺀 기본 항목 / deleted: 그중 삭제한 것 / custom: 직접 만든 항목 */
export type EditableList = { hidden: string[]; deleted: string[]; custom: CustomListItem[] };

const edit_value = "__edit_list__";

/** 직접 만든 항목의 값 (custom:<시각><임의 글자>) */
const new_custom_id = () => `custom:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}` as CustomTypeId;
const panel_min_width = 180; // 편집 창 최소 폭 (선택 칸이 더 넓으면 칸 폭)
const panel_height = 300;

/** 창을 선택 칸 바로 아래에 붙이고, 아래 자리가 모자라면 칸 바로 위에 붙인다.
 *  위로 열 때는 창 아래 끝을 칸 위에 맞춰서 창 높이가 짧거나 바뀌어도 칸과 떨어지지 않는다. */
export function place_panel(panel: HTMLElement, rect: DOMRect, needed_height: number) {
  const space_below = window.innerHeight - rect.bottom - 12;
  const space_above = rect.top - 12;
  const open_up = space_below < needed_height && space_above > space_below;
  if (open_up) {
    panel.style.top = "auto";
    panel.style.bottom = `${window.innerHeight - rect.top + 4}px`;
  } else {
    panel.style.bottom = "auto";
    panel.style.top = `${rect.bottom + 4}px`;
  }
  panel.style.maxHeight = `${Math.max(120, open_up ? space_above : space_below)}px`;
}

type EditorProps = {
  value: string;
  on_change: (value: string) => void;
  /** 기본 항목 (보이는 순서대로, 기타 포함) */
  builtins: { key: string; label: string }[];
  /** 늘 남는 항목 ('기타') */
  other_key: string;
  list: EditableList;
  /** 바뀐 부분만 저장한다 (저장하지 못하면 오류를 던진다) */
  save_list: (patch: Partial<EditableList>) => void;
  /** 편집 창 제목 (예: 일정 유형 편집) */
  title: string; // 화면 읽기 프로그램용 창 이름. 화면에 보이는 제목은 메뉴와 같은 '목록 편집'
  /** 안내에 쓰는 이름 (예: 유형, 업무) */
  noun: string;
  placeholder: string;
  /** 필터로 쓸 때 맨 위 '전체' 선택지 이름 (예: 모든 업무). 값은 '' */
  empty_label?: string;
};

/** 보이는 순서: 기본 항목(뺀 것 제외, 기타 빼고) → 직접 만든 항목 → 기타(늘 맨 끝) */
export function visible_items(builtins: { key: string }[], other_key: string, list: EditableList): string[] {
  return [
    ...builtins.map((item) => item.key).filter((key) => key !== other_key && !list.hidden.includes(key)),
    ...list.custom.filter((item) => !item.hidden).map((item) => item.id as string),
    other_key,
  ];
}

/**
 * 선택 칸에서 '✎ 목록 편집'·'+ 국가 추가'를 고른 뒤 창을 연다.
 * 고르는 순간(change)에 바로 열면, 일부 브라우저는 드롭다운을 닫는 그 클릭을 '창 바깥 클릭'으로 보고 방금 연 창을 곧바로 닫는다
 * (오류 없이 아무 창도 안 뜨고 선택 칸만 원래 값으로 돌아감). 클릭 처리가 끝난 다음 화면을 그릴 때 연다
 */
export function open_after_pick(open: () => void) {
  window.setTimeout(() => window.requestAnimationFrame(open), 0);
}

/** 편집 창을 anchor(선택 칸·버튼) 아래에 같은 폭으로 띄운다 (좁으면 최소 폭) */
export function open_list_editor(panel: HTMLElement | null, anchor: HTMLElement | null) {
  if (!panel || !anchor) return;
  const rect = anchor.getBoundingClientRect();
  const width = Math.max(rect.width, panel_min_width);
  const left = Math.min(Math.max(8, rect.left), window.innerWidth - width - 8);
  panel.style.width = `${width}px`;
  panel.style.left = `${left}px`;
  place_panel(panel, rect, panel_height);
  panel.showPopover();
}

/** 목록 편집 창 (popover). 여는 것은 open_list_editor(panel_ref.current, 기준 요소) */
export function EditableListEditor({ panel_ref, value, on_change, builtins, other_key, list, save_list, title, noun, placeholder, empty_label }: EditorProps & { panel_ref: RefObject<HTMLDivElement | null> }) {
  const input_ref = useRef<HTMLInputElement>(null);
  const [open, set_open] = useState(false);
  const [draft, set_draft] = useState("");
  const [error, set_error] = useState("");

  const builtin_keys = builtins.map((item) => item.key);
  const is_builtin = (key: string) => builtin_keys.includes(key);
  const label_of = (key: string) => builtins.find((item) => item.key === key)?.label ?? list.custom.find((item) => item.id === key)?.label ?? builtins.find((item) => item.key === other_key)?.label ?? key;
  const visible = visible_items(builtins, other_key, list);
  // 뺀 항목(되돌리기·삭제 가능). 삭제한 항목은 보이지 않는다
  const hidden_rows = [
    ...list.hidden.filter((key) => !list.deleted.includes(key)).map((key) => ({ id: key, label: label_of(key) })),
    ...list.custom.filter((item) => item.hidden && !item.deleted).map((item) => ({ id: item.id as string, label: item.label })),
  ];

  useEffect(() => {
    const panel = panel_ref.current;
    if (!panel) return;
    const on_toggle = (event: Event) => {
      const now_open = (event as ToggleEvent).newState === "open";
      set_open(now_open);
      if (now_open) {
        set_draft("");
        set_error("");
      }
    };
    panel.addEventListener("toggle", on_toggle);
    return () => panel.removeEventListener("toggle", on_toggle);
  }, [panel_ref]);

  useEffect(() => {
    if (open) input_ref.current?.focus();
  }, [open]);

  function save(patch: Partial<EditableList>) {
    try {
      save_list(patch);
      set_error("");
      return true;
    } catch (caught) {
      set_error(caught instanceof HomeStoreError ? caught.message : `${noun} 목록을 저장하지 못했습니다.`);
      return false;
    }
  }

  /** ✕: 목록에서 뺀다. 지금 고른 항목이면 '기타'로 바꾼다 */
  function hide(key: string) {
    const ok = is_builtin(key) ? save({ hidden: [...list.hidden, key] }) : save({ custom: list.custom.map((item) => (item.id === key ? { ...item, hidden: true } : item)) });
    if (ok && key === value) on_change(empty_label !== undefined ? "" : other_key);
  }

  /** 되돌리기(삭제한 항목을 같은 이름으로 다시 추가할 때도): 목록에 다시 넣는다 */
  function restore(key: string) {
    if (is_builtin(key)) save({ hidden: list.hidden.filter((item) => item !== key), deleted: list.deleted.filter((item) => item !== key) });
    else save({ custom: list.custom.map((item) => (item.id === key ? { ...item, hidden: false, deleted: false } : item)) });
  }

  /** 삭제: 뺀 항목을 편집 창에서도 없앤다 */
  function remove(key: string) {
    if (is_builtin(key)) save({ deleted: [...list.deleted, key] });
    else save({ custom: list.custom.map((item) => (item.id === key ? { ...item, hidden: true, deleted: true } : item)) });
  }

  /** 새 항목 추가: 같은 이름이 있으면 그 항목을 되살려 고르고, 없으면 새로 만든다 */
  function add() {
    const label = draft.trim().slice(0, custom_label_max);
    if (!label) return set_error(`${noun} 이름을 입력해 주세요.`);
    const same = (text: string) => text.replace(/\s+/g, "").toLowerCase() === label.replace(/\s+/g, "").toLowerCase();
    const builtin = builtins.find((item) => same(item.label));
    if (builtin) {
      if (list.hidden.includes(builtin.key)) restore(builtin.key);
      on_change(builtin.key);
      set_draft("");
      return;
    }
    const existing = list.custom.find((item) => same(item.label));
    if (existing) {
      if (existing.hidden || existing.deleted) restore(existing.id);
      on_change(existing.id);
      set_draft("");
      return;
    }
    if (list.custom.length >= custom_type_max) return set_error(`직접 만든 ${noun}은 ${custom_type_max}개까지 저장할 수 있습니다.`);
    const new_id = new_custom_id();
    if (save({ custom: [...list.custom, { id: new_id, label, hidden: false, deleted: false }] })) {
      on_change(new_id);
      set_draft("");
    }
  }

  return (
    <div ref={panel_ref} popover="auto" className={styles.type_panel} role="dialog" aria-label={title}>
      {open && (
        <>
          <p className={styles.type_panel_title}>목록 편집</p>
          <ul className={styles.type_rows}>
            {visible.filter((key) => key !== other_key).map((key) => (
              <li key={key} className={styles.type_row} data-current={key === value || undefined}>
                <span>{label_of(key)}</span>
                <button type="button" className={styles.type_remove} onClick={() => hide(key)} aria-label={`${label_of(key)} 목록에서 빼기`} title="목록에서 빼기">
                  ✕
                </button>
              </li>
            ))}
          </ul>
          <div className={styles.type_add}>
            <input
              ref={input_ref}
              className={styles.type_input}
              value={draft}
              maxLength={custom_label_max}
              onChange={(e) => set_draft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  add();
                }
              }}
              placeholder={placeholder}
              aria-label={`새 ${noun} 이름`}
            />
            <button type="button" className={styles.type_add_button} onClick={add}>추가</button>
          </div>
          {error && <p className={styles.field_error} role="alert">{error}</p>}
          {hidden_rows.length > 0 && (
            <div className={styles.type_hidden} aria-label={`목록에서 뺀 ${noun}`}>
              {hidden_rows.map((row) => (
                <span key={row.id} className={styles.type_chip_group}>
                  <button type="button" className={styles.type_restore} onClick={() => restore(row.id)} title="목록에 다시 넣기">
                    ↺ {row.label}
                  </button>
                  <button type="button" className={styles.type_delete} onClick={() => remove(row.id)} aria-label={`${row.label} 삭제`} title="삭제 (같은 이름으로 다시 추가하면 되살아납니다)">
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

export function EditableListSelect({ id, className, aria_label, ...editor }: EditorProps & { id?: string; className?: string; aria_label?: string }) {
  const select_ref = useRef<HTMLSelectElement>(null);
  const panel_ref = useRef<HTMLDivElement>(null);
  const { value, on_change, builtins, other_key, list, empty_label } = editor;
  const label_of = (key: string) => builtins.find((item) => item.key === key)?.label ?? list.custom.find((item) => item.id === key)?.label ?? builtins.find((item) => item.key === other_key)?.label ?? key;
  const visible = visible_items(builtins, other_key, list);
  // 지금 고른 항목이 빠져 있으면(예전에 저장된 일정·메모를 고칠 때) 그 항목도 목록에 남긴다
  const options = value === "" || visible.includes(value) ? visible : [value, ...visible];
  return (
    <>
      <select
        ref={select_ref}
        id={id}
        className={className}
        value={value}
        aria-label={aria_label}
        onChange={(e) => {
          if (e.target.value === edit_value) open_after_pick(() => open_list_editor(panel_ref.current, select_ref.current));
          else on_change(e.target.value);
        }}
      >
        {empty_label !== undefined && <option value="">{empty_label}</option>}
        {options.map((key) => (
          <option key={key} value={key}>{label_of(key)}</option>
        ))}
        <option value={edit_value}>✎ 목록 편집</option>
      </select>
      <EditableListEditor panel_ref={panel_ref} {...editor} />
    </>
  );
}
