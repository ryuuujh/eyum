"use client";

// 2026-12-10 담당자 요청(마지막): 휴대폰 알람 같은 휠 — '오전 | 09 : 30' 세 줄, 가운데 띠에 고른 값을 크게, 위·아래에 앞·뒤 값을 흐리게.
//   마우스 휠 한 번 = 한 칸(오전·오후 / 1시간 / 5분), 흐린 앞·뒤 값을 누르면 그 값으로, 휠 위에 마우스를 올리고 ↑↓도 그 줄 한 칸.
//   분은 5분 단위(10:07처럼 다른 분은 칸에 직접 친다 — "1007", "10:07", "오전 10시 7분"). 아래 설명의 '시·분 두 줄 목록'·'오전·오후 세 줄 목록'을 대체한다.
// 일정 시간 고르기: 칸을 누르면 시·분 두 줄 목록이 열린다(2026-12-10 담당자 요청 — 30분 단위 한 줄 목록 대신, 분까지 골라지고 깔끔하게).
// 왼쪽 시(오전 0시~오후 11시)를 누르면 값이 바뀌고 목록은 열린 채, 오른쪽 분(5분 단위)을 누르면 값이 정해지고 닫힌다.
// 직접 입력도 그대로 된다 ("14:30", "1430", "오후 3시", "3:15"). 5분 단위가 아닌 분(예: 10:07)을 치면 분 목록에 그 분이 끼어 보인다.
// ↑·↓는 5분씩 바꾸고 Enter로 닫는다. Esc는 열기 전(또는 치기 전) 값으로 되돌린다.
// 브라우저 기본 시간 선택(시·분 휠)은 고르기 어려워서 바꿨다. 값은 그대로 "HH:MM" (24시간)으로 저장한다.
// 목록은 브라우저 popover(맨 위 층)로 띄워 대화 상자 안에서도 잘리지 않는다.
// 직접 친 글자는 Enter를 누르거나 칸을 벗어날 때(Tab·다른 곳 클릭·[저장] 클릭) 같은 규칙으로 반영한다(PR #37 리뷰). Enter도 못 알아들은 글자 대신
// 목록에서 강조한 시간을 고르지 않는다(25:61 → 10:00으로 바뀌던 문제). 못 알아들으면 on_bad_input(true)로 알려 칸 아래 오류를 띄운다. 못 알아들은 글자는 칸에 남기고
// 값을 비워 저장할 때 시간 오류로 막는다(예전 값이 몰래 저장되지 않게). Esc는 친 글자를 버리고 치기 전 값으로 되돌린다.
// 2026-12-12 채채(캔버스 PopTimeRate 가안): 휠 대신 30분 단위 한 줄 목록 — 한 번 누르면 정해지고 닫힌다.
//   끝 시간 칸은 시작 시간 뒤 시각만 보인다(start_from). 30분 단위가 아닌 분은 지금처럼 칸에 직접 친다. 위 휠 설명은 지난 방식.
import { useEffect, useRef, useState } from "react";
import styles from "../../app/home.module.css";
import { place_popup } from "./popup_place";

const step_minutes = 5;
/** 목록 한 줄 높이(px), 한 번에 보이는 줄 수, 목록 간격(분) */
const list_row = 32;
const list_rows = 7;
const list_step = 30;
/** 목록 위 오전 | 오후 줄 높이(px) */
const half_row = 38;
/** 지금 열린 시간 목록을 닫는 함수 (시작·끝 두 칸 목록이 같이 열려 있지 않게, 2026-12-12 채채) */
let close_open_list: (() => void) | null = null;
/** 열린 시간 목록을 닫는다 (일정 등록에서 '종일'을 켤 때) */
export function close_time_lists() {
  close_open_list?.();
}
// 창 최소 폭 (보통은 입력 칸 폭에 맞춤, 2026-12-11)
const panel_width = 160;
const day_minutes = 24 * 60;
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
  const panel_ref = useRef<HTMLDivElement>(null);
  const [open, set_open] = useState(false);
  // 목록 위 오전 | 오후 (2026-12-12 채채: 먼저 오전·오후를 고르고 그 안에서 30분 목록). null이면 지금 값(없으면 처음 자리)이 있는 쪽
  const [half_pick, set_half_pick] = useState<"am" | "pm" | null>(null);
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
  // 열기 전 값 (Esc로 되돌린다)
  const open_value_ref = useRef(value);
  // 방금 닫은 목록이 곧바로 다시 열리지 않게 (2026-12-10, date_select.tsx와 같은 규칙): 이름표를 눌러 닫았을 때, 다른 창에 갔다 왔을 때
  const skip_label_click = useRef(false);
  const skip_refocus = useRef(false);
  // 칸을 누르기 시작할 때 목록이 이미 열려 있었는지 (열린 상태에서 다시 누르면 닫기)
  const open_at_down = useRef(false);
  const start_minutes = start_from ? to_minutes(start_from) : null;

  // 목록에 보이는 시각: 치는 중이면 알아들은 값, 아니면 저장된 값
  const draft_minutes = draft !== null ? to_minutes(parse_time_input(draft) ?? "") : null;
  const current = draft_minutes ?? to_minutes(value);
  // 종료 시간은 시작 시간보다 뒤만 (같은 날 안에서)
  const allowed = (minutes: number) => start_minutes === null || minutes > start_minutes;
  // 30분 단위 목록 (끝 칸은 시작 뒤만). 30분 단위가 아닌 지금 값(10:07 등)은 제자리에 끼워 보인다
  // 끝 칸엔 하루 마지막 23:59도 둔다 (시작 23:30~23:58이면 고를 칸이 없던 것, 2026-12-12 PR 전 점검)
  const grid = [...Array.from({ length: day_minutes / list_step }, (_, index) => index * list_step), ...(start_minutes !== null ? [day_minutes - 1] : [])];
  const slots = [...new Set([...grid, ...(current !== null ? [current] : [])])].filter(allowed).sort((a, b) => a - b);
  // 값이 없을 때 처음 보이는 자리: 끝 칸은 시작 바로 뒤, 시작 칸은 오전 9시
  const near = current !== null ? null : (slots.find((minutes) => minutes >= (start_minutes !== null ? start_minutes + 60 : 9 * 60)) ?? slots[0] ?? null);
  const half_of = (minutes: number) => (minutes < 720 ? "am" : "pm");
  const has_half = (half: "am" | "pm") => slots.some((minutes) => half_of(minutes) === half);
  const wanted = half_pick ?? half_of(current ?? near ?? 9 * 60);
  const half = has_half(wanted) ? wanted : wanted === "am" ? "pm" : "am";
  const half_slots = slots.filter((minutes) => half_of(minutes) === half);
  function place_panel() {
    const panel = panel_ref.current;
    const input = input_ref.current;
    if (!panel || !input) return;
    // 칸 아래 (화면을 넘칠 때만 위, 2026-12-11 담당자 요청 — 버튼 줄을 조금 덮더라도 아래). popup_place.ts
    const rect = input.getBoundingClientRect();
    // 폭은 입력 칸과 같게 (2026-12-11 담당자 요청 — 날짜 달력 등 다른 목록처럼). 칸이 좁으면 최소 200px
    const width = Math.max(rect.width, panel_width);
    // 고를 시간이 없으면(시작 23:59) 안내 한 줄 높이만
    const height = slots.length ? list_rows * list_row + half_row + 12 + 2 : 56;
    const spot = place_popup(input, { width, height }, rect.left, true);
    panel.style.height = `${height}px`;
    panel.style.left = `${spot.left}px`;
    panel.style.top = `${spot.top}px`;
    panel.style.width = `${width}px`;
  }

  function open_list() {
    if (open || !panel_ref.current) return;
    place_panel();
    if (close_open_list) close_open_list();
    set_half_pick(null);
    panel_ref.current.showPopover();
    open_value_ref.current = value;
    set_open(true);
    const panel = panel_ref.current;
    close_open_list = () => {
      panel.hidePopover();
      set_open(false);
      close_open_list = null;
    };
    // 고른 시간(없으면 시작 바로 뒤·오전 9시) 줄이 목록 위쪽에 보이게 (화면에 그려진 뒤 위치를 재서)
    window.setTimeout(() => {
      const row = panel.querySelector<HTMLElement>("[data-current]") ?? panel.querySelector<HTMLElement>("[data-near]");
      if (row) panel.scrollTop += row.getBoundingClientRect().top - panel.getBoundingClientRect().top - half_row - list_row - 6;
    }, 30);
  }

  function close_list() {
    if (!open) return;
    panel_ref.current?.hidePopover();
    set_open(false);
    close_open_list = null;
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

  function apply(minutes: number) {
    on_change(from_minutes(minutes));
    set_draft(null);
    on_bad_input?.(false);
  }

  /** ↑↓: 5분씩 (5분 단위가 아니면 가까운 5분으로). 값이 없으면 시작 시간 다음(종료 칸) 또는 오전 9시부터 */
  function step(direction: 1 | -1) {
    const from = current ?? (start_minutes !== null ? start_minutes : 9 * 60 - direction * step_minutes);
    const snapped = direction > 0 ? Math.floor(from / step_minutes) * step_minutes + step_minutes : Math.ceil(from / step_minutes) * step_minutes - step_minutes;
    const next = Math.min(24 * 60 - step_minutes, Math.max(0, snapped));
    if (!allowed(next)) return;
    apply(next);
  }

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
        onMouseDown={(e) => {
          open_at_down.current = open;
          // 목록이 열린 채 칸을 누르거나(닫기) 빠르게 두 번 누르면 글자가 파랗게 선택되지 않게 (2026-12-11 담당자 요청)
          if ((open || e.detail > 1) && document.activeElement === e.currentTarget) e.preventDefault();
        }}
        onClick={() => {
          // 이름표를 눌러 닫은 바로 그 클릭(이름표가 칸으로 전달한 것)만 건너뛴다
          if (skip_label_click.current) skip_label_click.current = false;
          // 열려 있을 때 칸을 다시 누르면 닫는다 (2026-12-11 담당자 요청 — 일정 유형 칸처럼). 친 글자는 반영
          else if (open_at_down.current) {
            open_at_down.current = false;
            settle();
            close_list();
            // 닫으면서 칸 선택도 풀어 파란 테두리를 끈다 (2026-12-11 담당자 요청). 다시 누르면 열림
            input_ref.current?.blur();
          } else open_list();
        }}
        onChange={(e) => {
          set_draft(e.target.value);
          open_list();
        }}
        onBlur={settle}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            open_list();
            if (draft_ref.current !== null) settle();
            step(e.key === "ArrowDown" ? 1 : -1);
          } else if (e.key === "Enter") {
            e.preventDefault();
            // 친 글자가 있으면 칸을 벗어날 때와 같이 (못 알아들으면 오류). 없으면 지금 값으로 닫는다
            if (draft_ref.current !== null) settle();
            close_list();
          } else if (e.key === "Escape" && open) {
            e.preventDefault();
            e.stopPropagation();
            // 치기 전 값, 친 글자가 없으면 목록을 열기 전 값으로
            const before = before_ref.current ?? open_value_ref.current;
            set_draft(null);
            if (before !== value) on_change(before);
            on_bad_input?.(false);
            close_list();
          } else if (e.key === "Tab") {
            settle();
            close_list();
          }
        }}
      />
      <div ref={panel_ref} id={`${id}_list`} popover="manual" role="listbox" className={`${styles.time_list} ${styles.time_pick_list}`} onMouseDown={(e) => e.preventDefault()}>
        {slots.length > 0 && (
          <div className={styles.time_half} role="group" aria-label="오전·오후">
            {(["am", "pm"] as const).map((key) => (
              <button
                key={key}
                type="button"
                tabIndex={-1}
                aria-pressed={half === key}
                disabled={!has_half(key)}
                onClick={() => {
                  set_half_pick(key);
                  if (panel_ref.current) panel_ref.current.scrollTop = 0;
                }}
              >
                {key === "am" ? "오전" : "오후"}
              </button>
            ))}
          </div>
        )}
        {/* 시작이 23:59이면 같은 날 안에서 고를 끝 시간이 없다 → 빈 목록 대신 한 줄 안내 */}
        {slots.length === 0 && <p className={styles.time_pick_empty}>시작 뒤 시간 없음 · 끝 날짜를 다음 날로</p>}
        {half_slots.map((minutes) => (
          <button
            key={minutes}
            type="button"
            role="option"
            aria-selected={minutes === current}
            tabIndex={-1}
            className={styles.time_pick_item}
            data-current={minutes === current || undefined}
            data-near={minutes === near || undefined}
            onClick={() => {
              apply(minutes);
              close_list();
            }}
          >
            {format_time_ko(from_minutes(minutes)).replace(/^오[전후] /, "")}
          </button>
        ))}
      </div>
    </>
  );
}
