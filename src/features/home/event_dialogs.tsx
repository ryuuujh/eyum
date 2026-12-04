"use client";

// 일정 등록·수정, 일정 상세(수정·삭제), 날짜별 일정 목록. cursor_test의 EventFormModal·EventDetailModal 흐름을 따른다.
import { useState, type FormEvent, type ReactNode } from "react";
import styles from "../../app/home.module.css";
import { CountrySelect } from "./country_select";
import { TimeSelect } from "./time_select";
import { cities, city_of, country_name, event_type_keys, event_type_label, hq_timezone, type EventType, type EventTypeId } from "./home_constants";
import { EventTypeSelect } from "./event_type_select";
import { HomeDialog } from "./home_dialog";
import { create_event, delete_event, update_event, useHomePrefs, type StoredEvent } from "./home_store";
import {
  events_on,
  format_date_ko,
  format_range,
  to_seoul_text,
  validate_event,
  type EventErrors,
  type EventInput,
} from "./home_time";

const all_day_default: Record<EventType, boolean> = { fair: true, trip: true, buyer_meeting: false, doc_deadline: true, payment: true, other: true };
/** 직접 만든 유형은 종일 일정으로 시작한다 */
const all_day_of = (type: EventTypeId) => ((event_type_keys as string[]).includes(type) ? all_day_default[type as EventType] : true);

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
      country_code: event.country_code,
      memo: event.memo,
    };
  }
  return {
    title: "",
    event_type: default_type,
    start_date: date,
    end_date: date,
    all_day: all_day_of(default_type),
    start_time: "10:00",
    end_time: "11:00",
    timezone: hq_timezone,
    country_code,
    memo: "",
  };
}

function Field({ label, html_for, error, hint, required, children }: { label: string; html_for: string; error?: string; hint?: string; required?: boolean; children: ReactNode }) {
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
  const [errors, set_errors] = useState<EventErrors>({});
  const [submit_error, set_submit_error] = useState("");

  function set<K extends keyof EventInput>(key: K, value: EventInput[K]) {
    set_form((current) => {
      const next = { ...current, [key]: value };
      if (key === "start_date" && typeof value === "string" && next.end_date < value) next.end_date = value;
      return next;
    });
  }

  /** 시작 시간을 바꾸면 종료 시간도 원래 걸리는 시간만큼 함께 옮긴다 (같은 날 일정, 자정을 넘기지 않는 범위) */
  function change_start_time(value: string) {
    set_form((current) => {
      const next = { ...current, start_time: value };
      const minutes = (time: string | null) => (time && /^\d{2}:\d{2}$/.test(time) ? Number(time.slice(0, 2)) * 60 + Number(time.slice(3)) : null);
      const old_start = minutes(current.start_time);
      const old_end = minutes(current.end_time);
      const new_start = minutes(value);
      if (current.start_date === current.end_date && new_start !== null) {
        const length = old_start !== null && old_end !== null && old_end > old_start ? old_end - old_start : 60;
        const end = Math.min(new_start + length, 23 * 60 + 59);
        if (end > new_start) next.end_time = `${String(Math.floor(end / 60)).padStart(2, "0")}:${String(end % 60).padStart(2, "0")}`;
      }
      return next;
    });
  }

  function change_type(type: EventTypeId) {
    set_form((current) => ({ ...current, event_type: type, all_day: event ? current.all_day : all_day_of(type) }));
  }

  function submit(submit_event: FormEvent) {
    submit_event.preventDefault();
    const found = validate_event(form);
    set_errors(found);
    if (Object.keys(found).length) return;
    set_submit_error("");
    try {
      on_saved(event ? update_event(event.id, form) : create_event(form, author));
    } catch (error) {
      // 저장 실패: 성공 표시를 하지 않고 입력을 그대로 둔다
      set_submit_error(error instanceof Error ? error.message : "저장하지 못했습니다. 다시 시도해 주세요.");
    }
  }

  // 해외 시간대면 한국 시간 기준 시작을 보여 준다. 시작일·시간을 다 입력했을 때만 계산한다 (시작일을 지운 중에도 창이 닫히지 않게)
  const show_kst = !form.all_day && form.timezone !== hq_timezone && /^\d{4}-\d{2}-\d{2}$/.test(form.start_date) && Boolean(form.start_time) && /^\d{2}:\d{2}$/.test(form.start_time ?? "");

  return (
    <HomeDialog
      title={event ? "일정 수정" : "일정 등록"}
      on_close={on_close}
      footer={
        <>
          <button type="button" className={styles.button_secondary} onClick={on_close}>취소</button>
          <button type="submit" form="home_event_form" className={styles.button_primary}>저장</button>
        </>
      }
    >
      <form id="home_event_form" className={styles.form_grid} onSubmit={submit} noValidate>
        <Field label="일정 제목" html_for="event_title" required error={errors.title}>
          <input id="event_title" className={styles.input} value={form.title} maxLength={200} placeholder="예: 싱가포르 식품 박람회" onChange={(e) => set("title", e.target.value)} autoFocus />
        </Field>
        <div className={styles.form_row}>
          <Field label="일정 유형" html_for="event_type" error={errors.event_type}>
            <EventTypeSelect id="event_type" className={styles.input} value={form.event_type} on_change={change_type} />
          </Field>
          <Field label="관련 국가" html_for="event_country">
            <CountrySelect id="event_country" className={styles.input} value={form.country_code ?? ""} on_change={(code) => set("country_code", code || null)} empty_label="선택 안 함" />
          </Field>
        </div>
        <div className={styles.form_row}>
          <Field label="시작 날짜" html_for="event_start" required error={errors.start_date}>
            <input id="event_start" type="date" className={styles.input} value={form.start_date} onChange={(e) => set("start_date", e.target.value)} />
          </Field>
          <Field label="종료 날짜" html_for="event_end" required error={errors.end_date}>
            <input id="event_end" type="date" className={styles.input} value={form.end_date} min={form.start_date} onChange={(e) => set("end_date", e.target.value)} />
          </Field>
        </div>
        <label className={styles.check_label}>
          <input type="checkbox" checked={form.all_day} onChange={(e) => set("all_day", e.target.checked)} />
          종일 일정
        </label>
        {!form.all_day && (
          <div className={styles.time_box}>
            <div className={styles.form_row}>
              <Field label="시작 시간" html_for="event_start_time" required error={errors.start_time}>
                <TimeSelect id="event_start_time" value={form.start_time ?? ""} on_change={change_start_time} invalid={Boolean(errors.start_time)} />
              </Field>
              <Field label="종료 시간" html_for="event_end_time" required error={errors.end_time}>
                <TimeSelect
                  id="event_end_time"
                  value={form.end_time ?? ""}
                  on_change={(value) => set("end_time", value)}
                  start_from={form.start_date === form.end_date ? form.start_time : null}
                  invalid={Boolean(errors.end_time)}
                />
              </Field>
            </div>
            <Field
              label="시간대"
              html_for="event_timezone"
              error={errors.timezone}
              hint={show_kst ? `한국 시간 기준 시작: ${to_seoul_text(form.start_date, form.start_time!, form.timezone)}` : "바이어 미팅은 상대 도시의 현지 시간으로 입력할 수 있습니다."}
            >
              <select id="event_timezone" className={styles.input} value={form.timezone} onChange={(e) => set("timezone", e.target.value)}>
                {cities.map((city) => (
                  <option key={city.timezone} value={city.timezone}>
                    {city.timezone === hq_timezone ? "한국 시간 (서울)" : `${city.city} 현지 시간 (${city.country})`}
                  </option>
                ))}
              </select>
            </Field>
          </div>
        )}
        <Field label="상세 메모" html_for="event_memo" error={errors.memo}>
          <textarea id="event_memo" rows={3} className={styles.input} value={form.memo} maxLength={5000} placeholder="부스 번호, 담당 바이어, 준비물 등" onChange={(e) => set("memo", e.target.value)} />
        </Field>
        {submit_error && <p className={styles.alert_error} role="alert">{submit_error}</p>}
      </form>
    </HomeDialog>
  );
}

export function event_time_text(event: StoredEvent) {
  if (event.all_day || !event.start_time || !event.end_time) return "종일";
  const zone = event.timezone === hq_timezone ? "한국 시간" : `${city_of(event.timezone)?.city ?? event.timezone} 현지 시간`;
  return `${event.start_time} ~ ${event.end_time} (${zone})`;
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
  const custom_types = useHomePrefs().value.custom_event_types;
  const foreign = !event.all_day && event.timezone !== hq_timezone && event.start_time && event.end_time;

  function remove() {
    try {
      delete_event(event.id);
      on_deleted();
    } catch (failure) {
      set_error(failure instanceof Error ? failure.message : "삭제하지 못했습니다.");
      set_confirming(false);
    }
  }

  return (
    <HomeDialog
      title="일정 상세"
      on_close={on_close}
      footer={
        confirming ? (
          <>
            <span className={styles.confirm_text}>이 일정을 삭제할까요? 되돌릴 수 없습니다.</span>
            <button type="button" className={styles.button_secondary} onClick={() => set_confirming(false)}>취소</button>
            <button type="button" className={styles.button_danger} onClick={remove}>삭제</button>
          </>
        ) : (
          <>
            <button type="button" className={styles.button_danger_outline} onClick={() => set_confirming(true)}>삭제</button>
            <button type="button" className={styles.button_primary} onClick={() => on_edit(event)}>수정</button>
          </>
        )
      }
    >
      <p className={styles.type_chip}>{event_type_label(event.event_type, custom_types)}</p>
      <h3 className={styles.detail_title}>{event.title}</h3>
      <dl className={styles.detail_list}>
        <dt>날짜</dt>
        <dd>{format_range(event.start_date, event.end_date)}</dd>
        <dt>시간</dt>
        <dd>
          {event_time_text(event)}
          {foreign && (
            <span className={styles.detail_sub}>
              한국 시간: {to_seoul_text(event.start_date, event.start_time!, event.timezone)} ~ {to_seoul_text(event.end_date, event.end_time!, event.timezone)}
            </span>
          )}
        </dd>
        {event.country_code && (
          <>
            <dt>관련 국가</dt>
            <dd>{country_name(event.country_code)}</dd>
          </>
        )}
      </dl>
      {event.memo && <p className={styles.detail_memo}>{event.memo}</p>}
      {error && <p className={styles.alert_error} role="alert">{error}</p>}
    </HomeDialog>
  );
}

/** 날짜를 누르면 그 날짜에 걸친 일정 전체 (+N건 포함) */
export function DayDialog({
  day,
  events,
  on_close,
  on_open,
  on_create,
}: {
  day: string;
  events: StoredEvent[];
  on_close: () => void;
  on_open: (event: StoredEvent) => void;
  on_create: (day: string) => void;
}) {
  const list = events_on(events, day);
  const custom_types = useHomePrefs().value.custom_event_types;
  return (
    <HomeDialog
      title={format_date_ko(day, true)}
      on_close={on_close}
      footer={<button type="button" className={styles.button_primary} onClick={() => on_create(day)}>이 날짜에 일정 등록</button>}
    >
      {list.length === 0 ? (
        <p className={styles.empty_text}>이 날짜에 등록된 일정이 없습니다.</p>
      ) : (
        <ul className={styles.plain_list}>
          {list.map((event) => (
            <li key={event.id}>
              <button type="button" className={styles.list_button} onClick={() => on_open(event)}>
                <span className={styles.list_title}>{event.title}</span>
                <span className={styles.list_meta}>
                  {event_type_label(event.event_type, custom_types)} · {event_time_text(event)}
                  {event.start_date !== event.end_date && ` · ${format_range(event.start_date, event.end_date)}`}
                  {event.country_code && ` · ${country_name(event.country_code)}`}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </HomeDialog>
  );
}
