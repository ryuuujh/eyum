"use client";

// 일정 날짜 고르기: 브라우저 기본 달력(모양을 바꿀 수 없음) 대신 HOME 화면과 같은 모양의 작은 달력.
// 칸에는 '2026년 12월 7일 (월)'로 보이고, 누르면 아래에 달력이 열린다. 직접 입력도 된다 ("2026-12-07", "20261207", "12/7", "12월 7일").
// 오늘은 초록 테두리, 고른 날은 초록 동그라미, 일요일은 주황·토요일은 파랑(업무 캘린더와 같은 색).
// 종료 날짜 칸은 시작 날짜(min)보다 앞날을 고를 수 없고, 시작 ~ 고른 날을 옅게 이어 보여 준다.
// 키보드: ←→↑↓ 하루·한 주, PageUp/PageDown 한 달, Enter 고르기, Esc 닫기(친 글자 버리고 치기 전 값으로). 값은 그대로 "YYYY-MM-DD"로 저장한다.
// 직접 친 글자는 Enter를 누르거나 칸을 벗어날 때(Tab·다른 곳 클릭·[저장] 클릭) 같은 규칙으로 반영한다(PR #37 리뷰). Enter도 못 알아들은 글자 대신
// 달력에서 강조한 날을 고르지 않는다(2027-02-30 → 2월 3일로 바뀌던 문제). 못 알아들으면 on_bad_input(true)로 알려 칸 아래 오류를 띄운다. 못 알아들은 글자는 칸에 남기고
// 값을 비워 저장할 때 날짜 오류로 막는다(예전 값이 몰래 저장되지 않게). 종료일이 시작일보다 앞이면 그대로 넘겨 저장 때 안내한다.
import { useEffect, useMemo, useRef, useState } from "react";
import styles from "../../app/home.module.css";
import { place_popup } from "./popup_place";
import { add_days, build_month_grid, diff_days, format_date_ko, parse_date_key, shift_month, to_date_key, today_key, type MonthRef } from "./home_time";

const panel_height = 330;
const weekday_names = ["일", "월", "화", "수", "목", "금", "토"];
const date_re = /^\d{4}-\d{2}-\d{2}$/;

/** 있는 날짜인지 (2월 30일 등은 아님) */
function real_date(y: number, m: number, d: number) {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const key = to_date_key(y, m, d);
  return parse_date_key(key).d === d ? key : null;
}

/** 직접 입력한 글자 → "YYYY-MM-DD". 연도가 없으면 기준 날짜(base)에서 가장 가까운 해 (12월에 '1/15' → 다음 해 1월). 못 알아들으면 null */
export function parse_date_input(raw: string, base: string): string | null {
  const text = raw.replace(/\s+/g, "").replace(/\([^)]*\)$/, "");
  if (!text) return null;
  const full = /^(\d{4})[-./년](\d{1,2})[-./월](\d{1,2})일?\.?$/.exec(text) ?? /^(\d{4})(\d{2})(\d{2})$/.exec(text);
  if (full) return real_date(Number(full[1]), Number(full[2]), Number(full[3]));
  const short = /^(\d{1,2})[-./월](\d{1,2})일?\.?$/.exec(text);
  if (short) {
    const year = parse_date_key(base).y;
    const options = [year - 1, year, year + 1].map((y) => real_date(y, Number(short[1]), Number(short[2]))).filter((key): key is string => key !== null);
    return options.sort((a, b) => Math.abs(diff_days(base, a)) - Math.abs(diff_days(base, b)))[0] ?? null;
  }
  return null;
}

const month_of_key = (key: string): MonthRef => {
  const { y, m } = parse_date_key(key);
  return { year: y, month: m };
};

export function DateSelect({
  id,
  value,
  on_change,
  min,
  invalid,
  on_bad_input,
}: {
  id: string;
  /** "YYYY-MM-DD" 또는 빈 값 */
  value: string;
  on_change: (value: string) => void;
  /** 이 날보다 앞날은 고를 수 없음 (종료 날짜 칸: 시작 날짜). 시작 ~ 고른 날을 옅게 이어 보여 준다 */
  min?: string;
  invalid?: boolean;
  /** 친 글자를 날짜로 알아듣지 못했으면 true, 그 뒤 올바른 값(또는 빈 칸)이 되면 false */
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
  // 키보드로 옮겨 다니는 날 (열 때 고른 날, 없으면 오늘)
  const [active, set_active] = useState("");
  const [month, set_month] = useState<MonthRef>(() => month_of_key(date_re.test(value) ? value : today_key()));
  const today = today_key();
  // 늘 6주를 보여 준다 (달마다 줄 수가 달라 달력 크기가 바뀌지 않게, 브라우저 기본 달력과 같음)
  const days = useMemo(() => {
    const first = build_month_grid(month)[0][0];
    return Array.from({ length: 42 }, (_, index) => add_days(first, index));
  }, [month]);
  const valid_min = min && date_re.test(min) ? min : null;
  // 연도 없이 친 날짜('12/7')를 어느 해로 볼지 정하는 기준 날짜
  const base = date_re.test(value) ? value : today;
  const blocked = (day: string) => Boolean(valid_min && day < valid_min);

  function place_panel() {
    const panel = panel_ref.current;
    const input = input_ref.current;
    if (!panel || !input) return;
    // 칸 아래(넘치면 위). 창 안이면 [저장] 등 버튼 줄을 덮지 않는 자리 (popup_place.ts)
    const rect = input.getBoundingClientRect();
    const spot = place_popup(input, { width: 264, height: Math.max(panel_height, panel.offsetHeight) }, Math.min(rect.left, window.innerWidth - 272));
    panel.style.left = `${spot.left}px`;
    panel.style.top = `${spot.top}px`;
  }

  function open_list() {
    if (open || !panel_ref.current) return;
    const start = date_re.test(value) ? value : valid_min ?? today;
    set_active(start);
    set_month(month_of_key(start));
    place_panel();
    panel_ref.current.showPopover();
    set_open(true);
  }

  function close_list() {
    if (!open) return;
    panel_ref.current?.hidePopover();
    set_open(false);
  }

  /** 친 글자를 값으로 반영한다 (Enter 없이 칸을 벗어날 때). 알아들으면 그 날짜, 비우면 빈 값, 못 알아들으면 글자는 남기고 빈 값 */
  function settle() {
    const text = draft_ref.current;
    if (text === null) return;
    const parsed = parse_date_input(text, base);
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

  function commit(day: string) {
    if (blocked(day)) return;
    on_change(day);
    set_draft(null);
    on_bad_input?.(false);
    close_list();
  }

  /** 키보드로 날을 옮기면 그 달을 보여 준다 */
  function move(day: string) {
    set_active(day);
    set_month(month_of_key(day));
  }

  // 달력 바깥을 누르면 닫는다
  useEffect(() => {
    if (!open) return;
    const on_down = (event: MouseEvent) => {
      const target = event.target as Node;
      // 바깥을 누르면(예: [저장]) 친 글자를 버리지 않고 반영한 뒤 닫는다
      if (!panel_ref.current?.contains(target) && !input_ref.current?.contains(target)) {
        settle();
        close_list();
      }
    };
    document.addEventListener("mousedown", on_down);
    return () => document.removeEventListener("mousedown", on_down);
  });

  const shown = draft ?? (date_re.test(value) ? format_date_ko(value, true) : "");
  // 종료 날짜 칸: 시작 ~ 고른 날(또는 키보드로 가리킨 날)을 옅게 잇는다
  const range_end = valid_min ? (date_re.test(value) && value >= valid_min ? value : null) : null;

  return (
    <div className={styles.date_field}>
      <input
        ref={input_ref}
        id={id}
        type="text"
        autoComplete="off"
        role="combobox"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={`${id}_calendar`}
        aria-invalid={invalid || undefined}
        className={`${styles.input} ${styles.date_input}`}
        value={shown}
        placeholder="예: 2026-12-07"
        onFocus={open_list}
        onClick={open_list}
        onChange={(e) => {
          set_draft(e.target.value);
          open_list();
          // 알아들은 날짜가 있으면 달력도 그 달로
          const parsed = parse_date_input(e.target.value, base);
          if (parsed) move(parsed);
        }}
        onBlur={settle}
        onKeyDown={(e) => {
          const step: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
          // 글자를 치는 중에는 ←→로 커서를 움직이게 둔다
          if (e.key in step && !(draft !== null && (e.key === "ArrowLeft" || e.key === "ArrowRight"))) {
            e.preventDefault();
            if (!open) return open_list();
            move(add_days(active || today, step[e.key]));
          } else if (e.key === "PageUp" || e.key === "PageDown") {
            e.preventDefault();
            const { y, m, d } = parse_date_key(active || today);
            const next = shift_month({ year: y, month: m }, e.key === "PageUp" ? -1 : 1);
            const last = parse_date_key(add_days(to_date_key(next.year, next.month + 1, 1), -1)).d;
            move(to_date_key(next.year, next.month, Math.min(d, last)));
          } else if (e.key === "Enter") {
            e.preventDefault();
            // 친 글자가 있으면 칸을 벗어날 때와 같이 (못 알아들으면 강조한 날로 바꾸지 않고 오류)
            if (draft_ref.current !== null) {
              settle();
              close_list();
            } else if (open && active) commit(active);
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
      <svg className={styles.date_icon} viewBox="0 0 16 16" aria-hidden="true">
        <rect x="2" y="3" width="12" height="11" rx="2" fill="none" stroke="currentColor" strokeWidth="1.4" />
        <path d="M2 6.5h12M5.5 1.75v2.5M10.5 1.75v2.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
      {/* 달력은 브라우저 popover(맨 위 층)로 띄워 대화 상자 안에서도 잘리지 않는다. 누르는 동안 칸의 커서를 유지한다 */}
      <div ref={panel_ref} id={`${id}_calendar`} popover="manual" role="dialog" aria-label="날짜 선택" className={styles.date_panel} onMouseDown={(e) => e.preventDefault()}>
        <div className={styles.date_head}>
          <button type="button" className={styles.date_nav} aria-label="이전 달" onClick={() => set_month((current) => shift_month(current, -1))}>‹</button>
          <strong aria-live="polite">{month.year}년 {month.month}월</strong>
          <button type="button" className={styles.date_nav} aria-label="다음 달" onClick={() => set_month((current) => shift_month(current, 1))}>›</button>
        </div>
        <div className={styles.date_grid} role="grid">
          {weekday_names.map((name, index) => (
            <span key={name} className={styles.date_weekday} data-weekday={index} role="columnheader">{name}</span>
          ))}
          {days.map((day, index) => {
            const { m, d } = parse_date_key(day);
            const in_range = Boolean(valid_min && range_end && day >= valid_min && day <= range_end && valid_min !== range_end);
            return (
              <button
                key={day}
                type="button"
                role="gridcell"
                tabIndex={-1}
                className={styles.date_day}
                data-weekday={index % 7}
                data-outside={m !== month.month || undefined}
                data-today={day === today || undefined}
                data-active={day === active || undefined}
                data-range={in_range || undefined}
                data-range-start={(in_range && day === valid_min) || undefined}
                data-range-end={(in_range && day === range_end) || undefined}
                aria-selected={day === value}
                aria-label={`${format_date_ko(day, true)}${day === today ? " 오늘" : ""}`}
                disabled={blocked(day)}
                onMouseEnter={() => set_active(day)}
                onClick={() => commit(day)}
              >
                {d}
              </button>
            );
          })}
        </div>
        <div className={styles.date_foot}>
          <button type="button" className={styles.date_today} disabled={blocked(today)} onClick={() => commit(today)}>
            오늘 · {format_date_ko(today)}
          </button>
        </div>
      </div>
    </div>
  );
}
