"use client";

// 일정 등록·수정, 일정 상세(수정·삭제), 날짜별 일정 목록. cursor_test의 EventFormModal·EventDetailModal 흐름을 따른다.
import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { delete_shared_text } from "./delete_confirm";
import styles from "../../app/home.module.css";
import { EmptyState } from "./empty_state";
import { DateSelect } from "./date_select";
import { close_time_lists, format_time_ko, TimeSelect } from "./time_select";
import { city_of, country_name, event_type_keys, event_type_label, hq_timezone, type_color_vars, type EventTypeId } from "./home_constants";
import { EventTypeEditButton } from "./event_type_select";
import { CountryChips } from "./country_chips";
import { visible_items } from "./editable_list_select";
import { HomeDialog } from "./home_dialog";
import { RegionPicker } from "./region_picker";
import { LocalNow } from "./local_now";
import { single_zone_of, zone_place } from "./zone_regions";
import { create_event, delete_event, update_event, useEventTypeColors, useHomePrefs, type StoredEvent } from "./home_store";
import {
  events_on,
  format_clock,
  today_key,
  format_date_ko,
  is_daily_time,
  time_range_text,
  diff_days,
  format_range,
  to_korea_view,
  validate_event,
  type EventErrors,
  type EventInput,
} from "./home_time";


function initial_input(event: StoredEvent | null, date: string, country_code: string | null, default_type: EventTypeId): EventInput {
  if (event) {
    return {
      title: event.title,
      event_type: event.event_type,
      start_date: event.start_date,
      end_date: event.end_date,
      all_day: event.all_day,
      start_time: event.start_time,
      end_time: event.end_time,
      timezone: event.timezone,
      timezone_place: event.timezone_place ?? null,
      country_code: event.country_code,
      memo: event.memo,
    };
  }
  return {
    title: "",
    event_type: default_type,
    start_date: date,
    end_date: date,
    // 새 일정은 유형과 상관없이 종일 일정으로 시작한다 (바이어 미팅만 꺼져 있던 것을 통일, 2026-12-07)
    all_day: true,
    start_time: "10:00",
    end_time: "11:00",
    timezone: hq_timezone,
    timezone_place: null,
    country_code,
    memo: "",
  };
}

/** 현지 시간으로 넣을 수 있는 관련 국가 (한국·공통(고르지 않음)이면 null) */
/** 직접 친 글자를 알아듣지 못할 수 있는 칸과 그때 보이는 안내 */
const bad_fields = ["start_date", "end_date", "start_time", "end_time"] as const;
type BadField = (typeof bad_fields)[number];
const bad_input_message: Record<BadField, string> = {
  start_date: "없는 날짜입니다. 예: 2026-12-07",
  end_date: "없는 날짜입니다. 예: 2026-12-07",
  start_time: "알 수 없는 시간입니다. 예: 오후 2:30",
  end_time: "알 수 없는 시간입니다. 예: 오후 2:30",
};

const local_country_of = (code: string | null) => (code && code !== "KR" ? code : null);

/** '싱가포르' / '미국(텍사스)' — 일정의 현지 시간 이름 */
function local_place_label(event: Pick<EventInput, "timezone" | "timezone_place" | "country_code">) {
  if (event.country_code && event.timezone_place) return `${country_name(event.country_code)}(${event.timezone_place})`;
  const preset = city_of(event.timezone);
  if (preset) return preset.label;
  if (event.country_code) return country_name(event.country_code);
  return zone_place(event.timezone);
}


/**
 * 현지 시간으로 넣은 시간 일정의 상세 시간: 한국 · 현지 두 줄을 같은 모양으로 (한국이 먼저, 캘린더와 같은 기준).
 * 날짜는 위 '날짜' 줄(한국 날짜)과 다를 때만 (예: 미국(텍사스) 12월 13일 (일) 20:00 ~ 21:00). 해당 없으면 null
 */
function zone_rows(event: StoredEvent, shown: StoredEvent) {
  if (event.timezone === hq_timezone || event.all_day || !event.start_time || !event.end_time || !shown.start_time || !shown.end_time) return null;
  // 날마다 같은 시간인지는 입력한(현지) 시간으로 정한다 (시차로 바뀐 한국 시간이 아니라 담당자가 넣은 시간)
  const daily = is_daily_time(event);
  return [
    { label: "한국", text: time_range_text(shown.start_date, shown.start_time, shown.end_date, shown.end_time, shown.start_date, daily) },
    { label: local_place_label(event), text: time_range_text(event.start_date, event.start_time, event.end_date, event.end_time, shown.start_date, daily) },
  ];
}

export function Field({ label, html_for, error, hint, required, children }: { label: string; html_for: string; error?: string; hint?: string; required?: boolean; children: ReactNode }) {
  return (
    <div className={styles.field}>
      <label htmlFor={html_for}>
        {label}
        {required && <span className={styles.required}> *</span>}
      </label>
      {children}
      {error ? (
        <p className={styles.field_error} role="alert">{error}</p>
      ) : hint ? (
        <p className={styles.field_hint}>{hint}</p>
      ) : null}
    </div>
  );
}

export function EventFormDialog({
  event,
  default_date,
  default_country,
  author,
  on_close,
  on_saved,
}: {
  event: StoredEvent | null;
  default_date: string;
  /** 새 일정의 기본 관련 국가 (상단 수출국) */
  default_country: string | null;
  author: string;
  on_close: () => void;
  on_saved: (saved: StoredEvent) => void;
}) {
  const prefs = useHomePrefs().value;
  // 새 일정의 기본 유형: 목록에 보이는 첫 유형 (전시회·상담회를 숨겼으면 그다음 유형)
  const default_type: EventTypeId = event_type_keys.find((key) => !prefs.hidden_event_types.includes(key)) ?? "other";
  const [form, set_form] = useState<EventInput>(() => initial_input(event, default_date, default_country, default_type));
  const type_colors = useEventTypeColors();
  const type_keys = visible_items(
    event_type_keys.map((key) => ({ key })),
    "other",
    { hidden: prefs.hidden_event_types, deleted: prefs.deleted_event_types, custom: prefs.custom_event_types, order: prefs.event_type_order },
  );
  const [errors, set_errors] = useState<EventErrors>({});
  // 시간 기준: 한국 시간 / 관련 국가 현지 시간. 이용자가 직접 고른다 (자동으로 바꾸지 않음)
  const [basis, set_basis] = useState<"kr" | "local">(() => (event && event.timezone !== hq_timezone ? "local" : "kr"));
  const local_country = local_country_of(form.country_code);
  const local_single = local_country ? single_zone_of(local_country) : null;
  const [submit_error, set_submit_error] = useState("");
  // 팀 DB에 저장하는 동안 (두 번 눌러 두 건이 생기지 않게 [저장]을 잠근다)
  const [saving, set_saving] = useState(false);
  // 직접 친 날짜·시간을 알아듣지 못한 칸 (Enter를 눌러도 강조한 값으로 바꾸지 않고, 고칠 때까지 오류를 띄우고 저장을 막는다)
  const [bad_inputs, set_bad_inputs] = useState<Partial<Record<BadField, boolean>>>({});

  // 마지막으로 올바르던 시작 시간. 시작 시간을 잘못 쳐서 값이 잠시 비어도, 다시 고칠 때 원래 걸리는 시간으로 종료 시간을 맞춘다
  // (10:00~12:30에서 25:61 → 10:00으로 고치면 종료 12:30 그대로, PR #37 3차 리뷰)
  const last_start_ref = useRef<string | null>(null);
  // 마지막으로 올바르던 종료 시간 (종일 일정을 켰다 끄면 잘못 친 종료 칸을 이 값으로 되돌린다)
  const last_end_ref = useRef<string | null>(null);
  // 종료 시간 칸에 못 알아들은 글자가 남아 있으면 시작 시간을 바꿔도 종료 시간을 몰래 바꾸지 않는다
  const bad_end_ref = useRef(false);

  function mark_bad(field: BadField, bad: boolean) {
    if (field === "end_time") bad_end_ref.current = bad;
    set_bad_inputs((current) => (Boolean(current[field]) === bad ? current : { ...current, [field]: bad }));
    set_errors((current) => {
      if (bad) return { ...current, [field]: bad_input_message[field] };
      // 올바른 값이 되면 이 오류만 지운다 (다른 오류는 저장할 때 다시 확인)
      return current[field] === bad_input_message[field] ? { ...current, [field]: undefined } : current;
    });
  }

  function set<K extends keyof EventInput>(key: K, value: EventInput[K]) {
    set_form((current) => {
      const next = { ...current, [key]: value };
      if (key === "start_date" && typeof value === "string" && next.end_date < value) next.end_date = value;
      return next;
    });
  }

  /** 종료 시간을 바꾼다. 바꾸기 전 값이 올바르면 기억해 둔다 */
  function change_end_time(value: string) {
    set_form((current) => {
      if (current.end_time && /^\d{2}:\d{2}$/.test(current.end_time)) last_end_ref.current = current.end_time;
      return { ...current, end_time: value };
    });
  }

  /**
   * 종일 일정 켜고 끄기. 시간 칸은 종일이면 화면에서 빠졌다가 끄면 새로 생기므로(친 글자는 사라짐),
   * 잘못 친 시간 칸은 Esc처럼 마지막으로 올바르던 값으로 되돌리고 그 안내를 지운다 (빈 칸에 '알 수 없는 시간' 안내가 남지 않게)
   */
  function change_all_day(all_day: boolean) {
    // 종일을 켜면 열려 있던 시간 목록은 닫는다 (흐린 칸 위에 목록만 남던 것, 2026-12-12 채채)
    if (all_day) close_time_lists();
    const restore: Partial<Pick<EventInput, "start_time" | "end_time">> = {};
    if (bad_inputs.start_time && last_start_ref.current) restore.start_time = last_start_ref.current;
    if (bad_inputs.end_time && last_end_ref.current) restore.end_time = last_end_ref.current;
    set_form((current) => ({ ...current, all_day, ...restore }));
    mark_bad("start_time", false);
    mark_bad("end_time", false);
  }

  /** 시작 시간을 정하면 종료 시간은 늘 시작 + 1시간 (2026-12-11 담당자 요청 — 원래 걸리던 시간과 상관없이).
   *  같은 날 일정만, 자정을 넘기지 않는 범위(23:59까지). 종료 칸에 잘못된 글자가 있는 동안에는 종료를 건드리지 않음 */
  function change_start_time(value: string) {
    set_form((current) => {
      if (current.start_time && /^\d{2}:\d{2}$/.test(current.start_time)) last_start_ref.current = current.start_time;
      const next = { ...current, start_time: value };
      if (current.start_date === current.end_date && /^\d{2}:\d{2}$/.test(value) && !bad_end_ref.current) {
        const start = Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
        const end = Math.min(start + 60, 23 * 60 + 59);
        if (end > start) next.end_time = `${String(Math.floor(end / 60)).padStart(2, "0")}:${String(end % 60).padStart(2, "0")}`;
      }
      return next;
    });
  }

  /** 시간 기준 버튼: 현지면 관련 국가 시간대로 맞춘다. 지역마다 시각이 다른 나라는 지역을 고를 때까지 비워 둔다 */
  function choose_basis(next: "kr" | "local") {
    set_basis(next);
    set_errors((current) => ({ ...current, timezone: undefined }));
    set_form((current) => {
      const code = local_country_of(current.country_code);
      if (next === "kr" || !code) return { ...current, timezone: hq_timezone, timezone_place: null };
      const single = single_zone_of(code);
      if (single) return { ...current, timezone: single, timezone_place: null };
      // 이미 그 나라 지역을 골라 둔 일정(수정)이면 그대로
      return current.timezone !== hq_timezone ? current : { ...current, timezone: "", timezone_place: null };
    });
  }

  /** 관련 국가를 바꾸면: 현지 기준일 때 새 나라 시간대로 (한국·공통(고르지 않음)이면 한국 시간으로 돌아감) */
  function change_country(code: string | null) {
    const local = local_country_of(code);
    if (basis === "local" && !local) set_basis("kr");
    set_errors((current) => ({ ...current, timezone: undefined }));
    set_form((current) => {
      if (basis !== "local" || !local) return { ...current, country_code: code, ...(basis === "local" ? { timezone: hq_timezone, timezone_place: null } : {}) };
      return { ...current, country_code: code, timezone: single_zone_of(local) ?? "", timezone_place: null };
    });
  }

  function change_type(type: EventTypeId) {
    // 유형을 바꿔도 종일 일정 체크는 그대로 둔다 (이용자가 고른 값을 바꾸지 않음)
    set_form((current) => ({ ...current, event_type: type }));
  }

  async function submit(submit_event: FormEvent) {
    submit_event.preventDefault();
    if (saving) return;
    const found = validate_event(form);
    // 못 알아들은 날짜·시간은 '입력해 주세요' 대신 그 칸의 안내 (시간은 종일이 아닐 때만)
    for (const field of bad_fields) {
      if (bad_inputs[field] && (field.endsWith("_date") || !form.all_day)) found[field] = bad_input_message[field];
    }
    if (basis === "local" && !form.timezone) found.timezone = `${country_name(form.country_code)} 안에서도 지역마다 시각 다름 · 일정 장소의 지역 선택 필요`;
    set_errors(found);
    if (Object.keys(found).length) return;
    set_submit_error("");
    set_saving(true);
    try {
      on_saved(await (event ? update_event(event.id, form, event.updated_at) : create_event(form, author)));
    } catch (error) {
      // 저장 실패: 성공 표시를 하지 않고 입력을 그대로 둔다
      set_submit_error(error instanceof Error ? error.message : "저장하지 못했습니다. 다시 시도해 주세요.");
    } finally {
      set_saving(false);
    }
  }

  // 현지 시간이면 그곳 지금 시각과 서울과의 시차만 짧게 보여 준다 (국가 추가 창과 같은 모양)
  const local_ready = basis === "local" && Boolean(form.timezone);
  const local_name = local_country ? (form.timezone_place ? `${country_name(local_country)}(${form.timezone_place})` : country_name(local_country)) : "";
  // 체크 바로 아래 안내 한 줄(local_now.tsx): '싱가포르 현재 12월 9일 (수) 09:58 · 한국보다 1시간 느림'
  const local_place = local_ready && local_name ? local_name : "";
  // 현지 시간으로 시작·종료 시간을 넣으면 시간 칸 아래에 한국 시간으로 바꾼 값 (캘린더에 들어갈 시간을 미리 보여 줌)
  const korea_time = (() => {
    if (!local_ready || form.all_day || form.timezone === hq_timezone || !form.start_time || !form.end_time) return null;
    const korea = to_korea_view(form);
    if (korea.timezone !== hq_timezone || !korea.start_time || !korea.end_time) return null;
    // 날짜는 입력한 날짜와 다를 때만 (예: 미국 12/13 20:00 → 한국 12월 14일 (월) 오전 11:00)
    const start = `${korea.start_date !== form.start_date ? `${format_date_ko(korea.start_date)} ` : ""}${format_time_ko(korea.start_time)}`;
    const end = `${korea.end_date !== korea.start_date ? `${format_date_ko(korea.end_date)} ` : ""}${format_time_ko(korea.end_time)}`;
    return `${start} ~ ${end}`;
  })();
  const span_days = /^\d{4}-\d{2}-\d{2}$/.test(form.start_date) && /^\d{4}-\d{2}-\d{2}$/.test(form.end_date) && form.end_date >= form.start_date ? days_between(form.start_date, form.end_date) + 1 : 0;

  return (
    <HomeDialog
      title={event ? "일정 수정" : "일정 등록"}
      on_close={on_close}
      footer={
        <>
          {span_days > 1 && <span className={styles.foot_hint}>캘린더에 {span_days}일 막대로 표시</span>}
          <button type="button" className={styles.button_secondary} onClick={on_close}>취소</button>
          <button type="submit" form="home_event_form" className={styles.button_primary} disabled={saving}>{saving ? "저장 중…" : "저장"}</button>
        </>
      }
    >
      <form id="home_event_form" className={styles.form_grid} onSubmit={submit} noValidate>
        <Field label="일정 제목" html_for="event_title" required error={errors.title}>
          <input id="event_title" className={styles.input} value={form.title} maxLength={200} placeholder="예: 싱가포르 식품 박람회" onChange={(e) => set("title", e.target.value)} data-autofocus />
        </Field>
        {/* 2026-12-12 채채 시안(PopEventNew): 업무 유형은 3칸씩 나열한 선택 상자(색 네모 = 캘린더 색).
            오른쪽 ⋯는 지금의 유형 목록 칸 그대로(빼기·다시 넣기·순서·추가·색), 모양만 작은 버튼 */}
        <div className={styles.field}>
          <div className={styles.type_head}>
            <span className={styles.type_head_label} id="event_type_label">업무 유형</span>
            <EventTypeEditButton value={form.event_type} on_change={change_type} />
          </div>
          <div className={styles.type_grid} role="radiogroup" aria-labelledby="event_type_label">
            {(type_keys.includes(form.event_type) ? type_keys : [form.event_type, ...type_keys]).map((key) => (
              <button
                key={key}
                type="button"
                role="radio"
                aria-checked={form.event_type === key}
                className={styles.type_pick}
                data-on={form.event_type === key || undefined}
                onClick={() => change_type(key as EventTypeId)}
              >
                <span className={styles.type_square} style={type_color_vars(type_colors.color_of(key as EventTypeId))} aria-hidden="true" />
                <span className={styles.type_pick_text}>{event_type_label(key as EventTypeId, prefs.custom_event_types)}</span>
              </button>
            ))}
          </div>
          {errors.event_type && <p className={styles.field_error} role="alert">{errors.event_type}</p>}
        </div>
        <div className={styles.field}>
          <span className={styles.type_head_label}>국가</span>
          <CountryChips value={form.country_code ?? ""} on_change={(code) => change_country(code || null)} />
        </div>
        {/* 날짜는 한 줄: 시작 → 끝 · N일 (여러 날 일정이 바로 보이게) */}
        <div className={styles.field}>
          <label htmlFor="event_start">
            날짜<span className={styles.required}> *</span>
          </label>
          <div className={styles.date_line}>
            <DateSelect short id="event_start" value={form.start_date} on_change={(value) => set("start_date", value)} invalid={Boolean(errors.start_date)} on_bad_input={(bad) => mark_bad("start_date", bad)} />
            <span className={styles.date_arrow} aria-hidden="true">→</span>
            <DateSelect short id="event_end" value={form.end_date} min={form.start_date} on_change={(value) => set("end_date", value)} invalid={Boolean(errors.end_date)} on_bad_input={(bad) => mark_bad("end_date", bad)} />
            <span className={styles.date_days}>{span_days > 0 ? `${span_days}일` : ""}</span>
          </div>
          {(errors.start_date || errors.end_date) && <p className={styles.field_error} role="alert">{errors.start_date || errors.end_date}</p>}
        </div>
        {/* 시간 (2026-12-12 채채 시안): 머리 줄 오른쪽에 '종일', 아래 한 줄에 시작 ~ 끝 + 오른쪽 '한국 | 현지 FR' 기준 (관련 국가를 골랐을 때만).
            종일이면 시간 칸은 흐리게 두고 누를 수 없다. 현지 기준이면 아래에 그곳 지금 시각·한국 시간으로 바꾼 값 */}
        <div className={styles.field}>
          <div className={styles.time_head}>
            <span className={styles.type_head_label}>시간</span>
            <label className={styles.check_label}>
              <input type="checkbox" checked={form.all_day} onChange={(e) => change_all_day(e.target.checked)} />
              종일
            </label>
          </div>
          {/* 종일일 때 흐린 시간 칸을 누르면 종일을 끄고 시작 칸을 연다 */}
          <div
            className={styles.time_line}
            data-off={form.all_day || undefined}
            onClick={(e) => {
              if (!form.all_day || (e.target as Element).closest("[role=radiogroup]")) return;
              change_all_day(false);
              window.setTimeout(() => document.getElementById("event_start_time")?.focus(), 0);
            }}
          >
            <div className={styles.time_cell}>
              <TimeSelect id="event_start_time" value={form.all_day ? "" : (form.start_time ?? "")} on_change={change_start_time} invalid={!form.all_day && Boolean(errors.start_time)} on_bad_input={(bad) => mark_bad("start_time", bad)} />
            </div>
            <span className={styles.time_tilde} aria-hidden="true">~</span>
            <div className={styles.time_cell}>
              <TimeSelect
                id="event_end_time"
                value={form.all_day ? "" : (form.end_time ?? "")}
                on_change={change_end_time}
                start_from={form.start_date === form.end_date ? form.start_time : null}
                invalid={!form.all_day && Boolean(errors.end_time)}
                on_bad_input={(bad) => mark_bad("end_time", bad)}
              />
            </div>
            {local_country && (
              <div className={styles.basis_seg} role="radiogroup" aria-label="시간 기준">
                <button type="button" role="radio" aria-checked={basis === "kr"} data-on={basis === "kr" || undefined} onClick={() => choose_basis("kr")}>
                  한국
                </button>
                <button type="button" role="radio" aria-checked={basis === "local"} data-on={basis === "local" || undefined} onClick={() => choose_basis("local")} title={`${country_name(local_country)} 현지 시간으로 입력`}>
                  현지 {local_country}
                </button>
              </div>
            )}
          </div>
          {!form.all_day && (errors.start_time || errors.end_time) && <p className={styles.field_error} role="alert">{errors.start_time || errors.end_time}</p>}
          {local_place && <LocalNow zone={form.timezone} place={local_place} />}
          {korea_time && (
            <p className={styles.korea_time}>
              <span>한국 시간(캘린더 표시)</span>
              <strong>{korea_time}</strong>
            </p>
          )}
        </div>
        {basis === "local" && local_country && !local_single && (
          <Field label={`${country_name(local_country)} 지역`} html_for="event_region" required error={errors.timezone}>
            <RegionPicker
              key={local_country}
              id="event_region"
              country={local_country}
              initial_name={form.timezone_place ?? ""}
              invalid={Boolean(errors.timezone)}
              on_change={(zone, name) => {
                set_form((current) => ({ ...current, timezone: zone, timezone_place: name || null }));
                if (zone) set_errors((current) => ({ ...current, timezone: undefined }));
              }}
            />
            {!form.timezone && !errors.timezone && <p className={styles.field_hint}>{country_name(local_country)} 안에서도 지역마다 시각 다름 · 일정 장소의 지역·도시·주 선택</p>}
          </Field>
        )}
        <Field label="메모" html_for="event_memo" error={errors.memo}>
          <textarea id="event_memo" rows={1} className={`${styles.input} ${styles.auto_grow}`} value={form.memo} maxLength={5000} placeholder="부스 번호, 담당 바이어, 준비물 등" onChange={(e) => set("memo", e.target.value)} />
        </Field>
        {submit_error && <p className={styles.alert_error} role="alert">{submit_error}</p>}
      </form>
    </HomeDialog>
  );
}

export function event_time_text(event: StoredEvent) {
  const local = event.timezone !== hq_timezone;
  // 현지 시간 일정은 등록할 때 체크한 말('프랑스 현지 시간') 그대로 '… · 프랑스 현지 시간 기준'
  const basis = local ? ` · ${local_place_label(event)} 현지 시간 기준` : "";
  if (event.all_day || !event.start_time || !event.end_time) return `종일${basis}`;
  // 여러 날 이어지는 일정(끝 시간이 시작보다 이름)은 끝 앞에 끝나는 날짜 (PR #51 3차 검토)
  return `${time_range_text(event.start_date, event.start_time, event.end_date, event.end_time, event.start_date, is_daily_time(event))}${basis || " (한국 시간)"}`;
}

export function EventDetailDialog({
  event,
  on_close,
  on_edit,
  on_deleted,
}: {
  event: StoredEvent;
  on_close: () => void;
  on_edit: (event: StoredEvent) => void;
  on_deleted: () => void;
}) {
  const [confirming, set_confirming] = useState(false);
  const [error, set_error] = useState("");
  const [deleting, set_deleting] = useState(false);
  const custom_types = useHomePrefs().value.custom_event_types;
  const color_of = useEventTypeColors().color_of;
  // 날짜·시간은 캘린더와 같은 한국 시간 기준(현지 시간 일정은 바꾼 값), 현지 시간은 아래 작은 줄로
  const shown = to_korea_view(event);
  const rows = zone_rows(event, shown);

  async function remove() {
    if (deleting) return;
    set_deleting(true);
    try {
      await delete_event(event.id);
      on_deleted();
    } catch (failure) {
      set_error(failure instanceof Error ? failure.message : "삭제하지 못했습니다.");
      set_confirming(false);
    } finally {
      set_deleting(false);
    }
  }

  return (
    <HomeDialog
      title="일정 상세"
      on_close={on_close}
      class_name={styles.detail_b_dialog}
      footer={
        confirming ? (
          <>
            <span className={styles.confirm_text}>{delete_shared_text}</span>
            <button type="button" className={styles.button_secondary} onClick={() => set_confirming(false)}>취소</button>
            <button type="button" className={styles.button_danger} onClick={remove} disabled={deleting}>{deleting ? "삭제 중…" : "삭제"}</button>
          </>
        ) : (
          <>
            {/* 등록한 사람·날짜는 아래 줄 왼쪽에 작은 글자로 (2026-12-12 채채 B안) */}
            {(event.created_by || event.created_at) && (
              <span className={styles.detail_b_meta}>{[event.created_by, event.created_at ? `${format_md(event.created_at)} 등록` : ""].filter(Boolean).join(" · ")}</span>
            )}
            <button type="button" className={styles.detail_b_delete} onClick={() => set_confirming(true)}>삭제</button>
            <button type="button" className={styles.button_primary} onClick={() => on_edit(event)}>수정</button>
          </>
        )
      }
    >
      {/* 2026-12-12 채채 B안(캔버스 PopDetailMemo): 제목 왼쪽에 캘린더 막대와 같은 유형 색 선, 제목 아래 '유형 · 국가' 한 줄,
          칸 이름(날짜·시간) 대신 아이콘 줄, 메모는 회색 상자. '일정 상세' 제목 글자는 읽기 도구용으로만 */}
      <div className={styles.detail_b_head} style={type_color_vars(color_of(event.event_type))}>
        <span className={styles.detail_b_bar} aria-hidden="true" />
        <div className={styles.detail_b_heading}>
          <h3 className={styles.detail_b_title}>{event.title}</h3>
          <p className={styles.detail_b_sub}>
            {event_type_label(event.event_type, custom_types)}
            <span aria-hidden="true"> · </span>
            <span className={styles.sr_only}>관련 국가 </span>
            {event.country_code ? `${event.country_code} ${country_name(event.country_code)}` : "공통"}
          </p>
        </div>
      </div>
      <div className={styles.detail_b_rows}>
        <div className={styles.detail_b_row}>
          <svg viewBox="0 0 16 16" aria-hidden="true"><rect x="2.5" y="3.5" width="11" height="10" rx="2" /><path d="M2.5 6.5h11M5.5 2v3M10.5 2v3" /></svg>
          <span className={styles.sr_only}>날짜 </span>
          <span>
            {format_range(shown.start_date, shown.end_date)}
            {shown.end_date && shown.end_date !== shown.start_date && <span className={styles.detail_b_days}> · {diff_days(shown.start_date, shown.end_date) + 1}일</span>}
          </span>
        </div>
        <div className={styles.detail_b_row}>
          <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="5.75" /><path d="M8 5v3.2l2 1.3" /></svg>
          <span className={styles.sr_only}>시간 </span>
          <span>
            {rows ? `${rows[0].label} ${rows[0].text}` : event_time_text(shown)}
            {rows && <span className={styles.detail_b_note}>{rows[1].label} {rows[1].text}</span>}
            {event.all_day && event.timezone !== hq_timezone && <span className={styles.detail_b_note}><LocalNow zone={event.timezone} /></span>}
          </span>
        </div>
        {event.memo && <p className={styles.detail_b_memo}><span className={styles.sr_only}>메모 </span>{event.memo}</p>}
      </div>
      {error && <p className={styles.alert_error} role="alert">{error}</p>}
    </HomeDialog>
  );
}

/** 날짜를 누르면 그 날짜에 걸친 일정 전체 (+N건 포함).
 *  2026-12-12 채채 시안(PopDay): 여러 날·종일 일정이 맨 위 '종일' 줄(기간·몇째 날), 그다음 한국 시각 순 한 줄씩
 *  (시각 · 유형 색 점 · 제목 · 현지 시각). 이미 끝난 일정은 흐리게. 창 아래 '+ 이 날 일정 등록' */
export function DayDialog({
  day,
  events,
  originals,
  on_close,
  on_open,
  on_create,
}: {
  day: string;
  events: StoredEvent[];
  // 현지 시각을 보여 주려고 한국 시간으로 바꾸기 전 일정 (같은 id)
  originals?: StoredEvent[];
  on_close: () => void;
  on_open: (event: StoredEvent) => void;
  on_create?: (day: string) => void;
}) {
  const list = events_on(events, day);
  const color_of = useEventTypeColors().color_of;
  const by_id = new Map((originals ?? []).map((event) => [event.id, event]));
  const now_day = today_key();
  const now_time = format_clock(new Date(), hq_timezone);
  const whole = (event: StoredEvent) => event.all_day || !event.start_time || event.start_date !== event.end_date;
  const rows = [...list.filter(whole), ...list.filter((event) => !whole(event)).sort((x, y) => ((x.start_time ?? "") < (y.start_time ?? "") ? -1 : 1))];
  const is_past = (event: StoredEvent) => {
    if (event.end_date < now_day) return true;
    if (event.end_date > now_day) return false;
    if (event.all_day || !event.end_time) return false;
    return event.end_time <= now_time;
  };
  const past_count = rows.filter(is_past).length;
  const span_text = (event: StoredEvent) => {
    if (event.start_date === event.end_date) return "";
    const short = (key: string) => key.slice(5).replace(/^0/, "").replace("-0", "/").replace("-", "/");
    const total = days_between(event.start_date, event.end_date) + 1;
    const nth = days_between(event.start_date, day) + 1;
    const which = nth === 1 ? "첫날" : nth === total ? "마지막 날" : `${nth}일째`;
    return `${short(event.start_date)}~${short(event.end_date)} · ${which}`;
  };
  const local_text = (event: StoredEvent) => {
    const original = by_id.get(event.id);
    if (!original || original.timezone === hq_timezone || original.all_day || !original.start_time) return "";
    return `${original.country_code ?? local_place_label(original)} ${original.start_time}`;
  };
  return (
    <HomeDialog
      title={format_date_ko(day)}
      on_close={on_close}
      footer={
        <>
          {on_create && (
            <button type="button" className={styles.day_add_link} onClick={() => on_create(day)}>+ 이 날 일정 등록</button>
          )}
          <button type="button" className={styles.button_secondary} onClick={on_close}>닫기</button>
        </>
      }
    >
      {rows.length === 0 ? (
        <EmptyState title="등록된 일정 없음" />
      ) : (
        <>
          <p className={styles.day_count}>
            <strong>일정 {rows.length}개</strong>
            {past_count > 0 && ` · ${past_count}개 지남`}
          </p>
          <ul className={styles.day_rows}>
            {rows.map((event) => {
              const all = whole(event);
              return (
                <li key={event.id}>
                  <button type="button" className={styles.day_row} data-past={is_past(event) || undefined} onClick={() => on_open(event)}>
                    <span className={styles.day_time}>{all ? "종일" : event.start_time}</span>
                    <span className={all ? styles.day_bar : styles.day_dot} style={type_color_vars(color_of(event.event_type))} aria-hidden="true" />
                    <span className={styles.day_title}>{event.title}</span>
                    <span className={styles.day_side}>{all ? span_text(event) : local_text(event)}</span>
                    <span className={styles.day_chev} aria-hidden="true">›</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </HomeDialog>
  );
}

function days_between(from: string, to: string) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);
}

// 등록한 날: '12/05' (한국 시간)
function format_md(iso: string) {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  const parts = new Intl.DateTimeFormat("ko-KR", { timeZone: hq_timezone, month: "2-digit", day: "2-digit" }).formatToParts(at);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("month")}/${get("day")}`;
}
