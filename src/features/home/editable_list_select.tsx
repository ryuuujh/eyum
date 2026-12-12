"use client";

// HOME에서 목록을 직접 고칠 수 있는 선택 칸 (일정 유형, 메모의 관련 업무가 같이 쓴다).
// 2026-12-11 담당자 요청으로 관련 국가 칸과 같은 방식으로 바꿈:
// - 목록 줄에 마우스를 올리면 오른쪽 끝에 ×, 누르면 목록에서 뺀다('기타'와 지금 고른 줄에는 없음). 목록은 열린 채로 둔다.
//   ×는 꾸밀 수 있는 선택 칸(appearance: base-select)을 지원하는 브라우저에서만 보인다. 아니면 추가 창 아래 [목록에서 빼기]로 뺀다.
// - 맨 아래 [+ 유형 추가](관련 업무 칸은 [+ 업무 추가])를 고르면 작은 추가 창: 맨 위 이름 칸(Enter 또는 [추가]),
//   빼 둔 항목은 같은 이름을 쳐서 추가하면 되살아난다 (친 글자와 맞는 빼 둔 항목을 보여 주던 [다시 넣기] 줄은 같은 날 담당자 요청으로 뺌).
// - 일정 유형 색은 고르지 않는다(2026-12-11 담당자 요청으로 색 고르기를 뺌): 새로 넣거나 다시 넣은 유형의 색이 목록의 다른 유형과 겹치면
//   안 쓰는 색을 자동으로 주고 저장한다. 이미 겹쳐 있는 목록은 선택 칸이 뜰 때 한 번 정리한다(위쪽 유형은 그대로, 뒤쪽만).
// - 같은 이름으로 다시 추가하면 빼 둔 항목이 되살아나고, 새로 넣거나 다시 넣은 항목은 맨 뒤(기타 앞)로 간다(일정 유형).
// 목록은 HOME 화면 설정(브라우저 저장)에 남고, 빼거나 삭제해도 그 항목으로 저장된 예전 일정·메모의 이름은 그대로 보인다.
// 팀 DB 연결 시(team 속성, 2026-12-10): 직접 만든 항목은 팀 공용 목록이라 추가·×가 팀원 모두에게 반영된다(저장이 끝난 뒤 목록이 바뀜).
// 창은 브라우저 popover(맨 위 층)로 띄워 등록 창 안에서도 잘리지 않는다. 등록 창의 form 안에 있으므로 form을 겹쳐 쓰지 않는다.
import { useEffect, useRef, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import styles from "../../app/home.module.css";
import { custom_label_max, custom_type_max, dedupe_type_colors, free_type_color, type_color_vars, type CustomListItem, type CustomTypeId, type TypeColor } from "./home_constants";
import { HomeStoreError } from "./home_store";

/**
 * 항목 색 (일정 유형만, 2026-12-11): of = 항목의 지금 색, set = 색 저장(팀 DB 연결 시 팀 공용), can_pick = false면 저장하지 않는다(팀 DB 변경 적용 전).
 * 주면 선택 목록 줄 앞에 색 점이 생기고, 넣은 유형·겹친 유형에 안 쓰는 색을 자동으로 준다 (화면에서 고르는 곳은 없음)
 * keep: 목록에서 빠졌어도 색을 새 유형에 넘기지 않을 항목 (일정 유형: 아직 안 끝난 일정이 남아 있는 유형, 2026-12-11 담당자 요청)
 */
export type ListColors = { of: (key: string) => TypeColor; set: (key: string, color: TypeColor) => Promise<void>; can_pick: boolean; why: string; keep?: readonly string[] };

/** hidden: 목록에서 뺀 기본 항목 / deleted: 그중 삭제한 것 / custom: 직접 만든 항목 / order: 정한 순서(앞부터, 기타 제외. 일정 유형만, 2026-12-11) */
export type EditableList = { hidden: string[]; deleted: string[]; custom: CustomListItem[]; order?: string[] };

/**
 * 목록 순서 (일정 유형만, 2026-12-11 담당자 요청 — 유형을 자주 빼고 다시 넣으므로):
 * 주면 빼 둔 항목을 다시 넣거나 새로 만든 항목이 맨 뒤(기타 앞)로 간다. 순서를 손으로 바꾸는 단추(▲▼)는 같은 날 담당자 요청으로 뺌.
 * save = 순서 저장(앞부터, 기타 제외. 팀 DB 연결 시 팀 공용), can = false면 저장하지 않는다(팀 DB 변경 적용 전)
 */
export type ListReorder = { save: (keys: string[]) => Promise<void>; can: boolean; why: string };

const add_value = "__add_item__";
const no_subscribe = () => () => {};

/** 직접 만든 항목의 값 (custom:<시각><임의 글자>) */
const new_custom_id = () => `custom:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}` as CustomTypeId;
const panel_min_width = 140; // 창은 선택 칸 폭에 맞춘다. 칸이 이보다 좁을 때만 이 폭 (2026-12-07, 180 → 140)
const panel_height = 300;
const panel_max_height = 320; // 창 높이 상한. 더 길면 목록만 스크롤
/** 이름 비교: 띄어쓰기·대소문자 무시 */
const name_key = (text: string) => text.replace(/\s+/g, "").toLowerCase();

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
  /** 창 이름 (화면 읽기 프로그램용, 예: 일정 유형 편집) */
  title: string;
  /** 안내에 쓰는 이름 (예: 유형, 업무) */
  noun: string;
  placeholder: string;
  /** 필터로 쓸 때 맨 위 '전체' 선택지 이름 (예: 모든 업무). 값은 '' */
  empty_label?: string;
  /** 팀 DB 연결 시: 직접 만든 항목은 save_list 대신 이 함수들로 저장한다 (실패하면 HomeStoreError) */
  team?: {
    /** 고를 ID를 돌려준다 (같은 이름이 있으면 그 ID, 지운 이름이면 복구한 ID) */
    add: (label: string, new_id: CustomTypeId) => Promise<CustomTypeId>;
    set_deleted: (id: string, deleted: boolean) => Promise<void>;
    /** 기본 항목 빼기·되살리기도 팀 공용으로 (일정 유형, 2026-12-11 — 기본·직접 만든 항목을 구분하지 않음). 없으면 각자 브라우저 설정 */
    set_builtin_hidden?: (key: string, hidden: boolean) => Promise<void>;
  };
  colors?: ListColors;
  reorder?: ListReorder;
};

/**
 * 보이는 순서: 정한 순서(list.order)에 있는 항목 → 나머지는 기본 항목(뺀 것 제외, 기타 빼고) → 직접 만든 항목 순 → 기타(늘 맨 끝).
 * 새로 만든 항목은 정한 순서에 없으므로 맨 뒤(기타 앞)에 붙는다
 */
export function visible_items(builtins: { key: string }[], other_key: string, list: EditableList): string[] {
  const shown = [
    ...builtins.map((item) => item.key).filter((key) => key !== other_key && !list.hidden.includes(key)),
    ...list.custom.filter((item) => !item.hidden).map((item) => item.id as string),
  ];
  const order = (list.order ?? []).filter((key) => shown.includes(key));
  return [...order, ...shown.filter((key) => !order.includes(key)), other_key];
}

/**
 * 선택 칸에서 '+ 유형 추가'·'+ 국가 추가'를 고른 뒤 창을 연다.
 * 고르는 순간(change)에 바로 열면, 일부 브라우저는 드롭다운을 닫는 그 클릭을 '창 바깥 클릭'으로 보고 방금 연 창을 곧바로 닫는다
 * (오류 없이 아무 창도 안 뜨고 선택 칸만 원래 값으로 돌아감). 클릭 처리가 끝난 다음 화면을 그릴 때 연다
 */
export function open_after_pick(open: () => void) {
  window.setTimeout(() => window.requestAnimationFrame(open), 0);
}

/** 창을 anchor(선택 칸) 아래에 같은 폭으로 띄운다 (좁으면 최소 폭) */
function open_list_panel(panel: HTMLElement | null, anchor: HTMLElement | null) {
  if (!panel || !anchor) return;
  const rect = anchor.getBoundingClientRect();
  const width = Math.max(rect.width, panel_min_width);
  const left = Math.min(Math.max(8, rect.left), window.innerWidth - width - 8);
  panel.style.width = `${width}px`;
  panel.style.left = `${left}px`;
  // 등록·작성 창(일정·메모) 안에서는 아래 자리가 200px 이상이면 칸 아래로 연다(넘치는 줄은 창 안에서 스크롤, 2026-12-07)
  const space_below = window.innerHeight - rect.bottom - 12;
  const prefer_below = anchor.closest("dialog") && space_below >= 200;
  place_panel(panel, rect, prefer_below ? Math.min(panel_height, space_below) : panel_height);
  // 줄이 많아도 창이 화면 아래로 길게 늘어지지 않게 높이 상한 (넘치는 줄은 목록 안에서 스크롤, 2026-12-11 담당자 요청)
  panel.style.maxHeight = `${Math.min(parseFloat(panel.style.maxHeight) || panel_max_height, panel_max_height)}px`;
  panel.showPopover();
}

/** 목록 빼기·추가·색 저장 (선택 칸의 ×와 추가 창이 같이 쓴다) */
function useListOps(props: EditorProps) {
  const { value, on_change, builtins, other_key, list, save_list, noun, empty_label, team, colors, reorder } = props;
  const [error, set_error] = useState("");
  // 팀 DB에 저장하는 동안 (두 번 눌러 두 번 저장되지 않게 잠근다)
  const [busy, set_busy] = useState(false);
  const builtin_keys = builtins.map((item) => item.key);
  const is_builtin = (key: string) => builtin_keys.includes(key);
  const label_of = (key: string) => builtins.find((item) => item.key === key)?.label ?? list.custom.find((item) => item.id === key)?.label ?? builtins.find((item) => item.key === other_key)?.label ?? key;
  const visible = visible_items(builtins, other_key, list);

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

  /** 팀 DB에 저장: 끝날 때까지 잠그고, 실패하면 안내를 띄운다. 성공하면 true */
  async function save_team(action: () => Promise<unknown>) {
    if (busy) return false;
    set_busy(true);
    try {
      await action();
      set_error("");
      return true;
    } catch (caught) {
      set_error(caught instanceof HomeStoreError ? caught.message : `${noun} 목록을 저장하지 못했습니다.`);
      return false;
    } finally {
      set_busy(false);
    }
  }

  async function pick_color(key: string, color: TypeColor) {
    if (!colors) return false;
    return save_team(() => colors.set(key, color));
  }

  /** 새로 넣거나 다시 넣은 항목은 맨 뒤(기타 앞)로 (2026-12-11 담당자: 유형을 자주 빼고 다시 넣음) */
  async function send_to_end(key: string) {
    if (!reorder?.can) return;
    await save_team(() => reorder.save([...visible.filter((item) => item !== other_key && item !== key), key]));
  }

  /** ×: 목록에서 뺀다(같은 이름으로 다시 추가하면 되살아남). 지금 고른 항목이면 '기타'(필터는 '전체')로 바꾼다 */
  async function hide(key: string) {
    if (key === other_key) return;
    const ok = is_builtin(key)
      ? team?.set_builtin_hidden
        ? await save_team(() => team.set_builtin_hidden!(key, true))
        : save({ hidden: [...new Set([...list.hidden, key])], deleted: [...new Set([...list.deleted, key])] })
      : team
        ? await save_team(() => team.set_deleted(key, true))
        : save({ custom: list.custom.map((item) => (item.id === key ? { ...item, hidden: true, deleted: true } : item)) });
    if (ok && key === value) on_change(empty_label !== undefined ? "" : other_key);
  }

  /** 삭제한 항목을 같은 이름으로 다시 추가할 때: 목록에 다시 넣는다 */
  async function restore(key: string) {
    if (is_builtin(key) && team?.set_builtin_hidden) return save_team(() => team.set_builtin_hidden!(key, false));
    if (is_builtin(key)) return save({ hidden: list.hidden.filter((item) => item !== key), deleted: list.deleted.filter((item) => item !== key) });
    return save({ custom: list.custom.map((item) => (item.id === key ? { ...item, hidden: false, deleted: false } : item)) });
  }

  /**
   * 새로 넣거나 다시 넣은 항목을 고른다. 일정 유형은 그 색이 지금 목록의 다른 유형과 겹치면 안 쓰는 색을 준다
   * (2026-12-11 담당자 요청 — 색 고르기를 빼고 자동으로. 한 번 받은 색은 저장되어 다른 유형을 빼고 넣어도 그대로)
   * 목록에서 뺀 유형이라도 아직 안 끝난 일정이 남아 있으면 그 색은 쓰는 색으로 센다 (colors.keep, 같은 날 담당자 요청:
   * 뺀 유형의 남은 일정과 새 유형의 일정이 캘린더에서 같은 색으로 보이지 않게)
   */
  async function finish(key: string, was_listed: boolean) {
    if (!was_listed && colors?.can_pick) {
      const used = [...new Set([...visible, ...(colors.keep ?? [])])].filter((item) => item !== key).map((item) => colors.of(item));
      if (used.includes(colors.of(key))) await pick_color(key, free_type_color(used));
    }
    on_change(key);
    return true;
  }

  /** 새 항목 추가: 같은 이름이 있으면 그 항목을 되살려 고르고, 없으면 새로 만든다. 성공하면 true */
  async function add(raw: string): Promise<boolean> {
    const label = raw.trim().slice(0, custom_label_max);
    if (!label) {
      set_error(`${noun} 이름을 입력해 주세요.`);
      return false;
    }
    const same = (text: string) => name_key(text) === name_key(label);
    const builtin = builtins.find((item) => same(item.label));
    if (builtin) {
      if (list.hidden.includes(builtin.key)) {
        if (!(await restore(builtin.key))) return false;
        await send_to_end(builtin.key);
      }
      return finish(builtin.key, !list.hidden.includes(builtin.key) && visible.includes(builtin.key));
    }
    if (team) {
      // 팀 공용 목록: 같은 이름·지운 이름 처리와 30개 제한은 DB 함수가 한다 (다른 팀원이 방금 추가·삭제했어도 맞게)
      const live = list.custom.find((item) => same(item.label) && !item.deleted);
      if (!live && list.custom.filter((item) => !item.deleted).length >= custom_type_max) {
        set_error(`직접 만든 ${noun}은 ${custom_type_max}개까지 저장할 수 있습니다.`);
        return false;
      }
      let picked: string | undefined = live?.id;
      if (!picked && !(await save_team(async () => { picked = await team.add(label, new_custom_id()); }))) return false;
      if (!picked) return false;
      if (!live) await send_to_end(picked);
      return finish(picked, Boolean(live));
    }
    const existing = list.custom.find((item) => same(item.label));
    if (existing) {
      if (existing.hidden || existing.deleted) {
        if (!(await restore(existing.id))) return false;
        await send_to_end(existing.id);
      }
      return finish(existing.id, !existing.hidden && !existing.deleted);
    }
    if (list.custom.length >= custom_type_max) {
      set_error(`직접 만든 ${noun}은 ${custom_type_max}개까지 저장할 수 있습니다.`);
      return false;
    }
    const new_id = new_custom_id();
    if (!save({ custom: [...list.custom, { id: new_id, label, hidden: false, deleted: false }] })) return false;
    await send_to_end(new_id);
    return finish(new_id, false);
  }

  return { error, set_error, busy, label_of, visible, hide, add, pick_color };
}

type ListOps = ReturnType<typeof useListOps>;

/** [+ 유형 추가] 창 (popover): 이름 칸, (줄의 ×가 없는 브라우저만) [목록에서 빼기] */
function ListAddPanel({
  panel_ref,
  select_ref,
  props,
  ops,
  can_remove,
  on_open_change,
}: {
  panel_ref: RefObject<HTMLDivElement | null>;
  select_ref: RefObject<HTMLSelectElement | null>;
  props: EditorProps;
  ops: ListOps;
  can_remove: boolean;
  on_open_change: (open: boolean) => void;
}) {
  const { value, other_key, title, noun, placeholder, colors } = props;
  const input_ref = useRef<HTMLInputElement>(null);
  const [open, set_open] = useState(false);
  const [draft, set_draft] = useState("");
  // [목록에서 빼기]로 펼친 목록 (줄의 ×를 그릴 수 없는 브라우저만)
  const [managing, set_managing] = useState(false);
  const on_open_ref = useRef(on_open_change);
  const set_error_ref = useRef(ops.set_error);
  useEffect(() => {
    on_open_ref.current = on_open_change;
    set_error_ref.current = ops.set_error;
  });

  useEffect(() => {
    const panel = panel_ref.current;
    if (!panel) return;
    const on_toggle = (event: Event) => {
      const now_open = (event as ToggleEvent).newState === "open";
      set_open(now_open);
      on_open_ref.current(now_open);
      if (now_open) {
        set_draft("");
        set_error_ref.current("");
      }
      set_managing(false);
    };
    panel.addEventListener("toggle", on_toggle);
    return () => panel.removeEventListener("toggle", on_toggle);
  }, [panel_ref]);

  useEffect(() => {
    if (open) input_ref.current?.focus();
  }, [open]);

  async function submit(label: string) {
    if (await ops.add(label)) {
      panel_ref.current?.hidePopover();
      select_ref.current?.focus();
    }
  }

  return (
    <div ref={panel_ref} popover="auto" className={styles.type_panel} data-add-panel role="dialog" aria-label={title}>
      {open && (
        <>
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
                  void submit(draft);
                }
              }}
              placeholder={placeholder}
              aria-label={`새 ${noun} 이름`}
            />
            <button type="button" className={styles.type_add_button} onClick={() => void submit(draft)} disabled={ops.busy}>추가</button>
          </div>
          {ops.error && <p className={styles.field_error} role="alert">{ops.error}</p>}
          {!can_remove && (
            <button type="button" className={styles.type_manage_toggle} aria-expanded={managing} onClick={() => set_managing((now) => !now)}>
              목록에서 빼기
              <span aria-hidden="true">{managing ? "▴" : "▾"}</span>
            </button>
          )}
          {managing && (
            <ul className={styles.type_rows}>
              {ops.visible
                .filter((key) => key !== other_key)
                .map((key) => (
                  <li key={key} className={styles.type_row} data-current={key === value || undefined}>
                    {colors && <span className={styles.type_dot} style={type_color_vars(colors.of(key))} aria-hidden="true" />}
                    <span className={styles.type_row_label}>{ops.label_of(key)}</span>
                    <button type="button" className={styles.type_remove} onClick={() => void ops.hide(key)} disabled={ops.busy} aria-label={`${ops.label_of(key)} 목록에서 빼기`} title="목록에서 빼기">
                      ✕
                    </button>
                  </li>
                ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

/** 고칠 수 없는 둘째 묶음 (메모 관련 업무의 '탭', 2026-12-12 채채). 있으면 목록을 '일'·'탭' 두 묶음(optgroup)으로 나눈다 */
type ExtraGroup = { main_label: string; label: string; items: { key: string; label: string }[] };

export function EditableListSelect({ id, className, aria_label, extra, ...editor }: EditorProps & { id?: string; className?: string; aria_label?: string; extra?: ExtraGroup }) {
  const select_ref = useRef<HTMLSelectElement>(null);
  const panel_ref = useRef<HTMLDivElement>(null);
  const { value, on_change, other_key, empty_label, colors, noun } = editor;
  const ops = useListOps(editor);
  const [panel_open, set_panel_open] = useState(false);
  // 줄의 ×를 보일 수 있는 브라우저인지 (꾸밀 수 있는 선택 칸). 서버 그림에는 없음(false)으로 그리고 브라우저에서 확인한다
  const can_remove = useSyncExternalStore(no_subscribe, () => CSS.supports("appearance", "base-select"), () => false);
  // 지금 고른 항목이 빠져 있으면(예전에 저장된 일정·메모를 고칠 때) 그 항목도 목록에 남긴다
  const extra_keys = new Set(extra?.items.map((item) => item.key) ?? []);
  const options = value === "" || ops.visible.includes(value) || extra_keys.has(value) ? ops.visible : [value, ...ops.visible];

  // 색이 겹치는 유형이 있으면 한 번 정리한다 (위쪽 유형은 그대로, 뒤쪽 유형에 안 쓰는 색). 같은 목록·색으로는 다시 하지 않는다
  const color_sign = colors ? ops.visible.map((key) => `${key}=${colors.of(key)}`).join(",") : "";
  const deduped_ref = useRef("");
  useEffect(() => {
    if (!colors?.can_pick || !color_sign || deduped_ref.current === color_sign) return;
    deduped_ref.current = color_sign;
    const changes = dedupe_type_colors(ops.visible, colors.of);
    void (async () => {
      for (const [key, color] of changes) await colors.set(key, color).catch(() => undefined);
    })();
  }, [color_sign, colors, ops.visible]);

  // 목록 줄의 ×: 누르면 그 줄을 고르지 않고(선택 칸의 기본 동작을 막음) 목록에서만 뺀다. 목록은 열린 채로 둔다 (관련 국가 칸과 같음)
  const hide_ref = useRef(ops.hide);
  useEffect(() => {
    hide_ref.current = ops.hide;
  });
  useEffect(() => {
    const select = select_ref.current;
    if (!select || !can_remove) return;
    const on_event = (event: Event) => {
      const x = (event.target as Element | null)?.closest?.("[data-hide]");
      if (!(x instanceof HTMLElement)) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.type !== "click") return;
      const key = x.dataset.hide;
      if (key) void hide_ref.current(key);
    };
    const types = ["pointerdown", "mousedown", "pointerup", "mouseup", "click"];
    for (const type of types) select.addEventListener(type, on_event, true);
    return () => {
      for (const type of types) select.removeEventListener(type, on_event, true);
    };
  }, [can_remove]);

  const main_options = options.map((key) => (
      <option key={key} value={key}>
        {/* 일정 유형은 이름 앞에 색 점 (캘린더 막대 색, 2026-12-11). label을 붙이면 Chrome이 줄 안 내용 대신 label만 그리므로 두지 않는다 */}
        {colors && <span className={styles.type_dot} style={type_color_vars(colors.of(key))} aria-hidden="true" />}
        {ops.label_of(key)}
        {/* 고른 줄·기타에는 ×가 없어 선택 칸 글에 ×가 섞이지 않는다 */}
        {can_remove && key !== value && key !== other_key && ops.visible.includes(key) && (
          <span className={styles.option_remove} data-hide={key} title="목록에서 빼기 (저장된 일정·메모는 그대로)" aria-hidden="true">
            ×
          </span>
        )}
      </option>
  ));

  return (
    <>
      <select
        ref={select_ref}
        id={id}
        className={className}
        value={value}
        aria-label={aria_label}
        onChange={(e) => {
          if (e.target.value === add_value) open_after_pick(() => open_list_panel(panel_ref.current, select_ref.current));
          else on_change(e.target.value);
        }}
      >
        {empty_label !== undefined && <option value="">{empty_label}</option>}
        {extra ? (
          <>
            <optgroup label={extra.main_label}>
              {main_options}
              <option value={add_value}>{`+ ${noun} 추가`}</option>
            </optgroup>
            <optgroup label={extra.label}>
              {extra.items.map((item) => (
                <option key={item.key} value={item.key}>
                  {item.label}
                </option>
              ))}
            </optgroup>
          </>
        ) : (
          <>
            {main_options}
            <option value={add_value}>{`+ ${noun} 추가`}</option>
          </>
        )}
      </select>
      {/* 줄의 ×로 빼다가 저장하지 못했으면 칸 아래에 안내 (추가 창이 열려 있으면 창 안에 보인다) */}
      {ops.error && !panel_open && <p className={styles.field_error} role="alert">{ops.error}</p>}
      <ListAddPanel panel_ref={panel_ref} select_ref={select_ref} props={editor} ops={ops} can_remove={can_remove} on_open_change={set_panel_open} />
    </>
  );
}

/**
 * 일정 등록 창 '업무 유형' 줄 오른쪽 ⋯ 단추와 그 편집 목록 (2026-12-12 채채 시안 PopEventNew).
 * 목록 = 모든 유형(기타 제외): 쓰는 유형은 [빼기], 뺀 유형은 흐리게 [다시 넣기], 직접 만든 유형 중 뺀 것은 [삭제]
 * (브라우저 저장 모드는 목록에서 지움, 팀 DB는 팀 목록에서 완전히 지움 — 20261212000900 적용 전이면 [내 목록에서 지우기]로 이 브라우저에서만 숨김).
 * 손잡이(⋮⋮)를 끌어 순서를 바꾼다(순서 저장이 되는 때만). 맨 아래 [+ 유형 추가] 이름 칸.
 * 빼기·다시 넣기·추가는 선택 칸의 ×·추가 창과 같은 함수(useListOps)를 쓴다.
 */
export function ListEditButton({
  label,
  removed = [],
  on_remove,
  local_only = false,
  ...editor
}: EditorProps & {
  label: string;
  /** 이 브라우저에서만 숨긴 직접 만든 유형 (팀 DB에 완전 삭제가 없던 때) */
  removed?: string[];
  /** 팀 DB의 [삭제] (완전히 지우기, 또는 적용 전이면 이 브라우저에서만 숨기기). 오류는 던진다 */
  on_remove?: (id: string) => void | Promise<void>;
  /** true면 [삭제]가 이 브라우저에서만 숨김이라 글자를 '내 목록에서 지우기'로 */
  local_only?: boolean;
}) {
  const { other_key, builtins, list, colors, reorder, noun, placeholder, team, save_list } = editor;
  // 다시 넣기는 목록에만 넣고 등록 창에서 고른 유형은 바꾸지 않는다 (추가·빼기는 선택 칸과 같이 바꿈)
  const quiet_ref = useRef(false);
  const ops = useListOps({ ...editor, on_change: (value) => { if (!quiet_ref.current) editor.on_change(value); } });
  const button_ref = useRef<HTMLButtonElement>(null);
  const panel_ref = useRef<HTMLDivElement>(null);
  const list_ref = useRef<HTMLUListElement>(null);
  const [open, set_open] = useState(false);
  const [adding, set_adding] = useState(false);
  const [draft, set_draft] = useState("");
  const [drag_order, set_drag_order] = useState<string[] | null>(null);
  const [dragging, set_dragging] = useState<string | null>(null);

  const listed = ops.visible.filter((key) => key !== other_key);
  const order = drag_order ?? listed;
  const hidden_rows = [
    ...builtins.map((item) => item.key).filter((key) => key !== other_key && list.hidden.includes(key)),
    // 직접 만든 유형 중 뺀 것: [삭제]한 것과, 기본·쓰는 유형과 이름이 같은 옛 항목(같은 이름이 두 줄로 보이지 않게)은 빼고
    ...list.custom
      .filter((item) => (item.hidden || item.deleted) && !item.purged && !removed.includes(item.id))
      .filter((item) => !builtins.some((builtin) => name_key(builtin.label) === name_key(item.label)) && !listed.some((key) => name_key(ops.label_of(key)) === name_key(item.label)))
      .map((item) => item.id as string),
  ];
  const can_order = Boolean(reorder?.can);

  useEffect(() => {
    const panel = panel_ref.current;
    if (!panel) return;
    const on_toggle = (event: Event) => {
      const now_open = (event as ToggleEvent).newState === "open";
      set_open(now_open);
      if (!now_open) {
        set_adding(false);
        set_draft("");
        ops.set_error("");
      }
    };
    panel.addEventListener("toggle", on_toggle);
    return () => panel.removeEventListener("toggle", on_toggle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function toggle_panel() {
    const panel = panel_ref.current;
    const button = button_ref.current;
    if (!panel || !button) return;
    if (open) return panel.hidePopover();
    const rect = button.getBoundingClientRect();
    const dialog = button.closest("dialog")?.getBoundingClientRect();
    const width = 240;
    // 등록 창 오른쪽에 자리가 있으면 창 옆(⋯ 높이), 없으면 ⋯ 아래
    if (dialog && dialog.right + 12 + width <= window.innerWidth - 8) {
      panel.style.left = `${dialog.right + 12}px`;
      panel.style.top = `${Math.max(8, Math.min(rect.top - 8, window.innerHeight - 420))}px`;
    } else {
      panel.style.left = `${Math.max(8, rect.right - width)}px`;
      panel.style.top = `${rect.bottom + 6}px`;
    }
    panel.style.width = `${width}px`;
    panel.showPopover();
  }

  async function submit() {
    if (await ops.add(draft)) {
      set_draft("");
      set_adding(false);
    }
  }

  async function remove_forever(key: string) {
    // 팀 DB: 팀 목록에서 완전히 지운다(20261212000900). 그 전이면 이 브라우저 목록에서만 뺀다. 같은 이름으로 추가하면 되살아남
    try {
      if (team) return await on_remove?.(key);
      save_list({ custom: list.custom.filter((item) => item.id !== key) });
    } catch (caught) {
      ops.set_error(caught instanceof HomeStoreError ? caught.message : `${noun} 목록을 저장하지 못했습니다.`);
    }
  }

  function drag_start(event: ReactPointerEvent<HTMLElement>, key: string) {
    if (!can_order || event.button !== 0) return;
    event.preventDefault();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // 포인터를 잡지 못해도 줄 위에서 움직이면 옮겨진다
    }
    set_dragging(key);
    set_drag_order(listed);
  }

  function drag_move(event: ReactPointerEvent<HTMLElement>) {
    if (!dragging || !drag_order || !list_ref.current) return;
    const items = [...list_ref.current.querySelectorAll<HTMLElement>("[data-listed]")];
    const from = drag_order.indexOf(dragging);
    let to = items.findIndex((item) => {
      const box = item.getBoundingClientRect();
      return event.clientY < box.top + box.height / 2;
    });
    if (to === -1) to = items.length - 1;
    else if (to > from) to -= 1;
    if (to === from || from === -1) return;
    const next = [...drag_order];
    next.splice(from, 1);
    next.splice(to, 0, dragging);
    set_drag_order(next);
  }

  async function drag_end() {
    const next = drag_order;
    set_dragging(null);
    if (next && reorder?.can && next.join() !== listed.join()) {
      try {
        await reorder.save(next);
      } catch (caught) {
        ops.set_error(caught instanceof HomeStoreError ? caught.message : "순서를 저장하지 못했습니다.");
      }
    }
    set_drag_order(null);
  }

  const dot = (key: string) => (colors ? <span className={styles.list_edit_dot} style={type_color_vars(colors.of(key))} aria-hidden="true" /> : null);

  return (
    <>
      <button ref={button_ref} type="button" className={styles.list_edit_button} aria-label={label} title={label} aria-expanded={open} onClick={toggle_panel}>
        ⋯
      </button>
      <div ref={panel_ref} popover="auto" className={styles.list_edit_panel} role="dialog" aria-label={label}>
        {open && (
          <>
            <ul className={styles.list_edit_rows} ref={list_ref}>
              {order.map((key) => (
                <li key={key} className={styles.list_edit_row} data-listed="" data-dragging={dragging === key || undefined}>
                  <span
                    className={styles.list_edit_handle}
                    data-off={!can_order || undefined}
                    title={can_order ? "끌어서 순서 변경" : reorder?.why || undefined}
                    onPointerDown={(event) => drag_start(event, key)}
                    onPointerMove={drag_move}
                    onPointerUp={() => void drag_end()}
                    onPointerCancel={() => void drag_end()}
                    aria-hidden="true"
                  >
                    ⋮⋮
                  </span>
                  {dot(key)}
                  <span className={styles.list_edit_label}>{ops.label_of(key)}</span>
                  <button type="button" className={styles.list_edit_action} onClick={() => void ops.hide(key)} disabled={ops.busy}>
                    빼기
                  </button>
                </li>
              ))}
              {hidden_rows.map((key) => {
                const custom = !builtins.some((item) => item.key === key);
                return (
                  <li key={key} className={styles.list_edit_row} data-hidden="">
                    <span className={styles.list_edit_handle} data-off="" aria-hidden="true" />
                    {dot(key)}
                    <span className={styles.list_edit_label}>{ops.label_of(key)}</span>
                    <button type="button" className={styles.list_edit_action} onClick={async () => {
                        quiet_ref.current = true;
                        try {
                          await ops.add(ops.label_of(key));
                        } finally {
                          quiet_ref.current = false;
                        }
                      }}
                      disabled={ops.busy}
                    >
                      다시 넣기
                    </button>
                    {custom && (!team || on_remove) && (
                      <button
                        type="button"
                        className={styles.list_edit_delete}
                        title={local_only ? "이 브라우저 목록에서만 지움 · 팀원 목록은 그대로" : team ? "팀 목록에서 지움 · 이미 쓴 일정·메모 이름은 그대로" : undefined}
                        onClick={() => void remove_forever(key)}
                        disabled={ops.busy}
                      >
                        {/* 팀 DB에 완전 삭제가 없으면(20261212000900 적용 전) 이 브라우저에서만 숨긴다 → 글자도 '삭제' 대신 */}
                        {local_only ? "내 목록에서 지우기" : "삭제"}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
            {adding ? (
              <div className={styles.list_edit_add_row}>
                <input
                  className={styles.list_edit_input}
                  value={draft}
                  maxLength={custom_label_max}
                  autoFocus
                  placeholder={placeholder}
                  aria-label={`새 ${noun} 이름`}
                  onChange={(e) => set_draft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void submit();
                    }
                    if (e.key === "Escape") {
                      e.stopPropagation();
                      set_adding(false);
                    }
                  }}
                />
                <button type="button" className={styles.list_edit_add_ok} onClick={() => void submit()} disabled={ops.busy}>
                  추가
                </button>
              </div>
            ) : (
              <button type="button" className={styles.list_edit_add} onClick={() => set_adding(true)}>
                + {noun} 추가
              </button>
            )}
            {ops.error && <p className={styles.field_error} role="alert">{ops.error}</p>}
          </>
        )}
      </div>
    </>
  );
}
