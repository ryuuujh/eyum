"use client";

// 일정 시간 고르기: 칸을 누르면 30분 단위 시간 목록이 열리고(고른 시간이 가운데) 한 번에 고른다. 직접 입력도 된다 ("14:30", "1430", "오후 3시", "3:15").
// 브라우저 기본 시간 선택(시·분 휠)은 고르기 어려워서 바꿨다. 값은 그대로 "HH:MM" (24시간)으로 저장한다.
// 목록은 브라우저 popover(맨 위 층)로 띄워 대화 상자 안에서도 잘리지 않는다.
// 직접 친 글자는 Enter를 누르거나 칸을 벗어날 때(Tab·다른 곳 클릭·[저장] 클릭) 같은 규칙으로 반영한다(PR #37 리뷰). Enter도 못 알아들은 글자 대신
// 목록에서 강조한 시간을 고르지 않는다(25:61 → 10:00으로 바뀌던 문제). 못 알아들으면 on_bad_input(true)로 알려 칸 아래 오류를 띄운다. 못 알아들은 글자는 칸에 남기고
// 값을 비워 저장할 때 시간 오류로 막는다(예전 값이 몰래 저장되지 않게). Esc는 친 글자를 버리고 치기 전 값으로 되돌린다.
import { useEffect, useMemo, useRef, useState } from "react";
import styles from "../../app/home.module.css";
import { place_popup } from "./popup_place";

const step_minutes = 30;
// 목록 높이: 약 5칸 (2026-12-10 담당자 요청 — 240px은 길고, 칸 위로 펼쳐지는 일이 잦았음)
const list_height = 184;
/** 칸 아래 자리가 이만큼(약 4칸)은 있으면 목록을 줄여서라도 아래로 연다 */
const min_below = 148;

const to_minutes = (value: string) => {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
};
const from_minutes = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/** "14:30" → "오후 2:30", "12:00" → "오후 12:00". 헷갈리기 쉬운 자정은 "오전 0:00(자정)" */
export function format_time_ko(value: string) {
  const minutes = to_minutes(value);
  if (minutes === null) return value;
  const hour = Math.floor(minutes / 60);
  const minute = String(minutes % 60).padStart(2, "0");
  if (minutes === 0) return "오전 0:00(자정)";
  if (hour < 12) return `오전 ${hour}:${minute}`;
  return `오후 ${hour === 12 ? 12 : hour - 12}:${minute}`;
}

/** 직접 입력한 글자 → "HH:MM". 못 알아들으면 null */
export function parse_time_input(raw: string): string | null {
  const text = raw.replace(/\s+/g, "").toLowerCase().replace(/\(자정\)/, "");
  if (!text) return null;
  if (text === "자정") return "00:00";
  if (text === "정오") return "12:00";
  // 직접 칠 때 '낮 12:30', '낮 1시'도 오후로 알아듣는다
  const pm = /오후|낮|pm|p\.m\./.test(text);
  const am = /오전|am|a\.m\./.test(text);
  const body = text.replace(/오전|오후|낮|am|pm|a\.m\.|p\.m\./g, "").replace(/시반$/, ":30").replace(/시/, ":").replace(/분$/, "");
  let hour: number;
  let minute = 0;
  const colon = /^(\d{1,2}):(\d{0,2})$/.exec(body);
  const digits = /^(\d{1,4})$/.exec(body);
  if (colon) {
    hour = Number(colon[1]);
    minute = colon[2] ? Number(colon[2]) : 0;
  } else if (digits) {
    const value = digits[1];
    if (value.length <= 2) hour = Number(value);
    else {
      hour = Number(value.slice(0, -2));
      minute = Number(value.slice(-2));
    }
  } else return null;
  if (pm && hour < 12) hour += 12;
  if (am && hour === 12) hour = 0;
  if (hour > 23 || minute > 59) return null;
  return from_minutes(hour * 60 + minute);
}

export function TimeSelect({
  id,
  value,
  on_change,
  start_from,
  invalid,
  on_bad_input,
}: {
  id: string;
  /** "HH:MM" 또는 빈 값 */
  value: string;
  on_change: (value: string) => void;
  /** 종료 시간 칸: 시작 시간. 목록을 시작 이후 시간부터 보여 준다 */
  start_from?: string | null;
  invalid?: boolean;
  /** 친 글자를 시간으로 알아듣지 못했으면 true, 그 뒤 올바른 값(또는 빈 칸)이 되면 false */
  on_bad_input?: (bad: boolean) => void;
}) {
  const input_ref = useRef<HTMLInputElement>(null);
  const panel_ref = useRef<HTMLUListElement>(null);
  const [open, set_open] = useState(false);
  const [draft, set_draft_state] = useState<string | null>(null);
  // 칸 밖을 누를 때 처리가 화면 갱신보다 먼저 올 수 있어, 친 글자는 ref로도 들고 있는다
  const draft_ref = useRef<string | null>(null);
  // 치기 시작하기 전 값 (Esc로 친 글자를 버리면 이 값으로 되돌린다. 못 알아들은 글자로 값이 비워진 뒤에도)
  const before_ref = useRef<string | null>(null);
  const set_draft = (next: string | null) => {
    if (next !== null && draft_ref.current === null) before_ref.current = value;
    if (next === null) before_ref.current = null;
    draft_ref.current = next;
    set_draft_state(next);
  };
  const [active, set_active] = useState(-1);
  // 다음 스크롤 때 강조한 칸을 목록 가운데로 둘지 (열 때·직접 입력할 때). 화살표·마우스는 보이는 만큼만 움직인다
  const center_ref = useRef(false);
  // 방금 닫은 목록이 곧바로 다시 열리지 않게 (2026-12-10, date_select.tsx와 같은 규칙): 이름표를 눌러 닫았을 때, 다른 창에 갔다 왔을 때
  const skip_label_click = useRef(false);
  const skip_refocus = useRef(false);
  const start_minutes = start_from ? to_minutes(start_from) : null;

  const options = useMemo(() => {
    const all = Array.from({ length: (24 * 60) / step_minutes }, (_, index) => index * step_minutes);
    // 종료 시간은 시작 시간 다음 칸부터 (같은 날 안에서)
    const list = start_minutes !== null ? all.filter((minutes) => minutes > start_minutes) : all;
    return list.map((minutes) => ({
      value: from_minutes(minutes),
      label: format_time_ko(from_minutes(minutes)),
    }));
  }, [start_minutes]);

  function place_panel() {
    const panel = panel_ref.current;
    const input = input_ref.current;
    if (!panel || !input) return;
    // 칸 아래(넘치면 위). 창 안이면 [저장] 등 버튼 줄을 덮지 않는 자리 (popup_place.ts)
    const rect = input.getBoundingClientRect();
    const width = Math.max(rect.width, 176);
    // 아래 자리가 조금 모자라면 위로 뒤집지 않고 목록을 줄여 아래로 (2026-12-10 담당자 요청: 아래로 내려오게)
    const room_below = window.innerHeight - rect.bottom - 12;
    const height = room_below >= min_below ? Math.min(list_height, room_below) : list_height;
    const spot = place_popup(input, { width, height }, rect.left);
    panel.style.maxHeight = `${height}px`;
    panel.style.left = `${spot.left}px`;
    panel.style.top = `${spot.top}px`;
    panel.style.width = `${width}px`;
  }

  function open_list() {
    if (open || !panel_ref.current) return;
    place_panel();
    panel_ref.current.showPopover();
    set_open(true);
    // 지금 값(없으면 가장 가까운 칸)을 강조하고 목록 가운데로
    set_active(index_near(value));
    center_ref.current = true;
  }

  /** "HH:MM"과 같거나 바로 다음인 칸 번호 (값이 없으면 0, 하루 끝을 넘으면 마지막 칸) */
  function index_near(time: string) {
    const current = to_minutes(time);
    if (current === null) return 0;
    const index = options.findIndex((option) => (to_minutes(option.value) ?? 0) >= current);
    return index < 0 ? options.length - 1 : index;
  }

  function close_list() {
    if (!open) return;
    panel_ref.current?.hidePopover();
    set_open(false);
  }

  /** 친 글자를 값으로 반영한다 (Enter 없이 칸을 벗어날 때). 알아들으면 그 시간, 비우면 빈 값, 못 알아들으면 글자는 남기고 빈 값 */
  function settle() {
    const text = draft_ref.current;
    if (text === null) return;
    const parsed = parse_time_input(text);
    if (parsed) {
      on_change(parsed);
      set_draft(null);
      on_bad_input?.(false);
    } else if (!text.trim()) {
      on_change("");
      set_draft(null);
      on_bad_input?.(false);
    } else {
      on_change("");
      on_bad_input?.(true);
    }
  }

  function commit(next: string) {
    on_change(next);
    set_draft(null);
    on_bad_input?.(false);
    close_list();
  }

  // 강조한 칸이 보이게 스크롤 (목록 안에서만 움직여 창은 그대로 둔다)
  useEffect(() => {
    const panel = panel_ref.current;
    const item = panel?.children[active] as HTMLElement | undefined;
    if (!open || !panel || !item) return;
    const panel_rect = panel.getBoundingClientRect();
    const item_rect = item.getBoundingClientRect();
    const top = item_rect.top - panel_rect.top - panel.clientTop;
    if (center_ref.current) {
      center_ref.current = false;
      panel.scrollTop += top - (panel.clientHeight - item_rect.height) / 2;
    } else if (top < 0) panel.scrollTop += top;
    else if (top + item_rect.height > panel.clientHeight) panel.scrollTop += top + item_rect.height - panel.clientHeight;
  }, [open, active]);

  // 목록 바깥을 누르면 닫는다
  useEffect(() => {
    if (!open) return;
    const on_down = (event: MouseEvent) => {
      const target = event.target as Node;
      // 바깥을 누르면(예: [저장]) 친 글자를 버리지 않고 반영한 뒤 닫는다
      if (!panel_ref.current?.contains(target) && !input_ref.current?.contains(target)) {
        if (target instanceof Element && target.closest("label")?.htmlFor === id) {
          skip_label_click.current = true;
          window.setTimeout(() => {
            skip_label_click.current = false;
          }, 600);
        }
        settle();
        close_list();
      }
    };
    // 브라우저 밖(다른 창·다른 프로그램)을 누르면 닫는다. 돌아왔을 때 목록이 도로 열리지 않게 한다
    const on_window_blur = () => {
      skip_refocus.current = document.activeElement === input_ref.current;
      close_list();
    };
    document.addEventListener("mousedown", on_down);
    window.addEventListener("blur", on_window_blur);
    return () => {
      document.removeEventListener("mousedown", on_down);
      window.removeEventListener("blur", on_window_blur);
    };
  });

  useEffect(() => {
    const on_window_focus = () => {
      window.setTimeout(() => {
        skip_refocus.current = false;
      }, 0);
    };
    window.addEventListener("focus", on_window_focus);
    return () => window.removeEventListener("focus", on_window_focus);
  }, []);

  const shown = draft ?? (value ? format_time_ko(value) : "");

  return (
    <>
      <input
        ref={input_ref}
        id={id}
        type="text"
        inputMode="text"
        autoComplete="off"
        role="combobox"
        aria-expanded={open}
        aria-controls={`${id}_list`}
        aria-invalid={invalid || undefined}
        className={`${styles.input} ${styles.time_input}`}
        value={shown}
        placeholder="예: 오후 2:30"
        onFocus={() => {
          if (skip_refocus.current) skip_refocus.current = false;
          else if (!skip_label_click.current) open_list();
        }}
        onClick={() => {
          // 이름표를 눌러 닫은 바로 그 클릭(이름표가 칸으로 전달한 것)만 건너뛴다
          if (skip_label_click.current) skip_label_click.current = false;
          else open_list();
        }}
        onChange={(e) => {
          set_draft(e.target.value);
          open_list();
          // 친 시간을 알아들으면 목록에서 그 근처를 가운데로 보여 준다 ('10' → 오전 10:00)
          const parsed = parse_time_input(e.target.value);
          if (parsed) {
            set_active(index_near(parsed));
            center_ref.current = true;
          }
        }}
        onBlur={settle}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            open_list();
            set_active((index) => Math.min(options.length - 1, Math.max(0, index + (e.key === "ArrowDown" ? 1 : -1))));
          } else if (e.key === "Enter") {
            e.preventDefault();
            // 친 글자가 있으면 칸을 벗어날 때와 같이 (못 알아들으면 강조한 시간으로 바꾸지 않고 오류)
            if (draft_ref.current !== null) {
              settle();
              close_list();
            } else if (open && options[active]) commit(options[active].value);
          } else if (e.key === "Escape" && open) {
            e.preventDefault();
            e.stopPropagation();
            const before = before_ref.current;
            set_draft(null);
            if (before !== null && before !== value) on_change(before);
            on_bad_input?.(false);
            close_list();
          } else if (e.key === "Tab") {
            settle();
            close_list();
          }
        }}
      />
      <ul ref={panel_ref} id={`${id}_list`} popover="manual" role="listbox" className={styles.time_list} aria-label="시간 선택">
        {options.map((option, index) => (
          <li
            key={option.value}
            role="option"
            aria-selected={option.value === value}
            data-active={index === active || undefined}
            onMouseDown={(e) => e.preventDefault()}
            onMouseEnter={() => set_active(index)}
            onClick={() => commit(option.value)}
          >
            <span>{option.label}</span>
          </li>
        ))}
      </ul>
    </>
  );
}
