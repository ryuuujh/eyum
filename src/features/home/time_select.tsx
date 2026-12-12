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
import { Fragment, useEffect, useRef, useState } from "react";
import styles from "../../app/home.module.css";
import { place_popup } from "./popup_place";

const step_minutes = 5;
/** 휠 한 줄 높이(px) — 앞 · 고른 값 · 뒤 세 줄이 보인다 */
const wheel_row = 34;
const panel_height = wheel_row * 3 + 12 + 2; // 위·아래 여백 6px씩 + 테두리 1px씩
// 창 최소 폭 (보통은 입력 칸 폭에 맞춤, 2026-12-11)
const panel_width = 200;
const day_minutes = 24 * 60;
type WheelColumn = "half" | "hour" | "minute";
const pad2 = (value: number) => String(value).padStart(2, "0");
/** 휠의 시 글자: 오전 0시(자정)는 00, 오후 12시(정오)는 12, 그 밖은 1~11 */
const hour_label = (minutes: number) => {
  const hour = Math.floor(minutes / 60);
  return pad2(hour === 0 || hour === 12 ? hour : hour % 12);
};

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
  // 마우스를 올려 둔 휠 줄 (그동안 ↑↓는 그 줄 한 칸씩)
  const hovered_ref = useRef<WheelColumn | null>(null);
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
  /** 휠 가운데 값: 고른 시간, 없으면 시작 1시간 뒤(종료 칸) 또는 오전 9:00 — 흐리게 보이고 돌리거나 누르면 정해진다 */
  const wheel_at = current ?? (start_minutes !== null ? Math.min(day_minutes - step_minutes, Math.ceil((start_minutes + 60) / step_minutes) * step_minutes) : 9 * 60);
  /** 줄마다 앞(위)·뒤(아래) 값 (분 단위 시각, 없으면 null) */
  const neighbors = (column: WheelColumn, at: number): [number | null, number | null] => {
    // 시·분은 끝없이 돈다 (2026-12-11 담당자 요청 — 오후 11시 아래가 비어 있었음).
    // 오전·오후는 두 값뿐인 휠(오전이면 아래에 오후, 오후면 위에 오전). 시를 굴려도 고른 오전·오후는 그대로(2026-12-11 담당자 요청 '독립적'):
    // 시는 같은 오전·오후 안에서만 돈다(오후 11 → 12 → 1, 오전 11 → 00)
    if (column === "half") return [at >= 720 ? at - 720 : null, at < 720 ? at + 720 : null];
    if (column === "hour") {
      const half_start = at >= 720 ? 720 : 0;
      const in_half = at - half_start;
      return [half_start + ((in_half + 660) % 720), half_start + ((in_half + 60) % 720)];
    }
    // 분: 같은 시 안에서 5분씩 돌아간다(55 → 00). 5분 단위가 아니면(10:07) 가까운 5분으로.
    // 2026-12-11 담당자: 1분 휠을 써 본 뒤 5분으로 되돌림(자주 쓰는 :00·:30에 빨리 닿게). 1분 단위는 칸에 직접 친다
    const minute = at % 60;
    const hour_start = at - minute;
    const prev = minute % step_minutes ? Math.floor(minute / step_minutes) * step_minutes : (minute - step_minutes + 60) % 60;
    const next = minute % step_minutes ? (Math.ceil(minute / step_minutes) * step_minutes) % 60 : (minute + step_minutes) % 60;
    return [hour_start + prev, hour_start + next];
  };

  function place_panel() {
    const panel = panel_ref.current;
    const input = input_ref.current;
    if (!panel || !input) return;
    // 칸 아래 (화면을 넘칠 때만 위, 2026-12-11 담당자 요청 — 버튼 줄을 조금 덮더라도 아래). popup_place.ts
    const rect = input.getBoundingClientRect();
    // 폭은 입력 칸과 같게 (2026-12-11 담당자 요청 — 날짜 달력 등 다른 목록처럼). 칸이 좁으면 최소 200px
    const width = Math.max(rect.width, panel_width);
    const height = panel_height;
    const spot = place_popup(input, { width, height }, rect.left, true);
    panel.style.height = `${height}px`;
    panel.style.left = `${spot.left}px`;
    panel.style.top = `${spot.top}px`;
    panel.style.width = `${width}px`;
  }

  function open_list() {
    if (open || !panel_ref.current) return;
    place_panel();
    panel_ref.current.showPopover();
    open_value_ref.current = value;
    set_open(true);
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

  function apply(minutes: number) {
    on_change(from_minutes(minutes));
    set_draft(null);
    on_bad_input?.(false);
  }

  /** 휠 값으로 바꾼다 (고를 수 없는 값 — 종료 칸에서 시작보다 앞 — 이면 그대로). 창은 열어 둔다 */
  function go(minutes: number | null) {
    if (minutes === null || !allowed(minutes)) return;
    if (draft_ref.current !== null) set_draft(null);
    apply(minutes);
  }

  /** 가운데 띠 누름: 보이는 시간으로 정하고 닫는다 (값이 없어 흐리게 보이던 기본 시간도 이때 정해진다) */
  function choose_current() {
    if (!allowed(wheel_at)) return;
    apply(wheel_at);
    close_list();
  }
  /** 한 줄을 한 칸: 위(-1)는 앞 값, 아래(+1)는 뒤 값 */
  function turn(column: WheelColumn, direction: 1 | -1) {
    const [prev, next] = neighbors(column, wheel_at);
    go(direction < 0 ? prev : next);
  }

  /** ↑↓: 5분씩 (5분 단위가 아니면 가까운 5분으로). 값이 없으면 시작 시간 다음(종료 칸) 또는 오전 9시부터 */
  function step(direction: 1 | -1) {
    const from = current ?? (start_minutes !== null ? start_minutes : 9 * 60 - direction * step_minutes);
    const snapped = direction > 0 ? Math.floor(from / step_minutes) * step_minutes + step_minutes : Math.ceil(from / step_minutes) * step_minutes - step_minutes;
    const next = Math.min(24 * 60 - step_minutes, Math.max(0, snapped));
    if (!allowed(next)) return;
    apply(next);
  }

  // 마우스 휠: 한 번 굴리면 한 칸 (터치패드처럼 잘게 오는 값은 모아서 한 칸). 뒤 화면(창)이 같이 스크롤되지 않게 막는다
  const turn_ref = useRef(turn);
  useEffect(() => {
    turn_ref.current = turn;
  });
  useEffect(() => {
    const panel = panel_ref.current;
    if (!panel) return;
    let sum = 0;
    let last = 0;
    const on_wheel = (event: WheelEvent) => {
      const column = (event.target as Element).closest<HTMLElement>("[data-wheel]")?.dataset.wheel as WheelColumn | undefined;
      event.preventDefault();
      if (!column) return;
      if (event.timeStamp - last > 250) sum = 0;
      last = event.timeStamp;
      sum += event.deltaMode === 1 ? event.deltaY * 40 : event.deltaY;
      // 화면 배율이 크면 브라우저가 휠 값을 배율로 나눠 준다(300%면 한 번에 약 33) → 25 이상이면 한 칸
      if (Math.abs(sum) < 25) return;
      turn_ref.current(column, sum > 0 ? 1 : -1);
      sum = 0;
    };
    panel.addEventListener("wheel", on_wheel, { passive: false });
    return () => panel.removeEventListener("wheel", on_wheel);
  }, []);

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
            // 휠 줄 위에 마우스가 있으면 그 줄 한 칸, 아니면 5분씩
            if (hovered_ref.current) turn(hovered_ref.current, e.key === "ArrowDown" ? 1 : -1);
            else step(e.key === "ArrowDown" ? 1 : -1);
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
      <div ref={panel_ref} id={`${id}_list`} popover="manual" className={`${styles.time_list} ${styles.time_wheel}`} onMouseDown={(e) => e.preventDefault()}>
        {/* 가운데 띠 (고른 값 줄) */}
        <span className={styles.wheel_band} aria-hidden="true" />
        {(["half", "hour", "minute"] as const).map((column) => {
          const [prev, next] = neighbors(column, wheel_at);
          const label = (minutes: number) => (column === "half" ? (minutes < 720 ? "오전" : "오후") : column === "hour" ? hour_label(minutes) : pad2(minutes % 60));
          const name = column === "half" ? "오전·오후" : column === "hour" ? "시" : "분";
          return (
            <Fragment key={column}>
              {column === "minute" && <span className={styles.wheel_colon} aria-hidden="true">:</span>}
              <div
                className={styles.wheel_column}
                data-wheel={column}
                role="spinbutton"
                aria-label={name}
                aria-valuetext={label(wheel_at)}
                onMouseEnter={() => (hovered_ref.current = column)}
                onMouseLeave={() => (hovered_ref.current = null)}
              >
                {[prev, wheel_at, next].map((minutes, index) =>
                  minutes === null ? (
                    <span key={index} className={styles.wheel_item} aria-hidden="true" />
                  ) : (
                    <span
                      key={index}
                      className={styles.wheel_item}
                      data-current={index === 1 || undefined}
                      data-empty={(index === 1 && current === null) || undefined}
                      aria-disabled={!allowed(minutes) || undefined}
                      // 가운데 초록 띠(지금 값)를 누르면 그 시간으로 정하고 닫는다 (2026-12-11 담당자 요청). 앞·뒤 흐린 값은 그 값으로 바꾸고 열어 둔다
                      onClick={() => (index === 1 ? choose_current() : go(minutes))}
                    >
                      {label(minutes)}
                    </span>
                  ),
                )}
              </div>
            </Fragment>
          );
        })}
      </div>
    </>
  );
}
