"use client";

// HOME 업무 대시보드 배치와 상태 연결.
//   상단: 환율 (약 55%) | 현지 시각 (약 45%)
//   왼쪽(약 75%): 업무 캘린더, 그 아래 확인할 알림 | 이어서 할 작업
//   오른쪽(가운데 줄 폭의 22.5%, 사이드바를 접으면 같은 비율로 넓어짐): 다가오는 일정(내용만큼), 그 아래 특이사항 메모(맨 아래까지)
import { useMemo, useState, useSyncExternalStore } from "react";
import styles from "../../app/home.module.css";
import { useAccount } from "../login_management/account_session";
import { CalendarCard } from "./calendar_card";
import { DayDialog, EventDetailDialog, EventFormDialog } from "./event_dialogs";
import { country_name } from "./home_constants";
import { save_prefs, useHomeEvents, useHomePrefs, type HomePrefs, type StoredEvent } from "./home_store";
import { month_distance, month_of, select_upcoming, shift_month, to_korea_view, today_key } from "./home_time";
import { ClockCard, RatesCard } from "./info_cards";
import { NoticesCard } from "./notices_card";
import { NotesCard } from "./notes_card";
import { UpcomingCard } from "./upcoming_card";
import { WorkItemsCard } from "./work_items_card";

function subscribe_minute(callback: () => void) {
  const id = window.setInterval(callback, 30_000);
  return () => window.clearInterval(id);
}

/** 한국 시간 기준 오늘. 자정이 지나면 30초 안에 바뀐다. 서버 렌더 때는 null */
function useToday() {
  return useSyncExternalStore(subscribe_minute, () => today_key(), () => null);
}

export function HomeDashboard({ export_country }: { export_country: string | null }) {
  const today = useToday();
  const account = useAccount();
  // 로그인하지 않았으면 작성자를 비워 둔다 (화면에 작성자 표시 없음)
  const author = account.profile?.name ?? "";
  const events = useHomeEvents();
  const prefs = useHomePrefs();

  const [month_offset, set_month_offset] = useState(0);
  const [country_filter, set_country_filter] = useState("");
  const [detail, set_detail] = useState<StoredEvent | null>(null);
  const [form, set_form] = useState<{ event: StoredEvent | null; date: string; key: number } | null>(null);
  const [day, set_day] = useState<string | null>(null);
  const [pref_error, set_pref_error] = useState<{ field: keyof HomePrefs; message: string } | null>(null);

  const filtered = useMemo(
    () => (country_filter ? events.value.filter((event) => event.country_code === country_filter) : events.value),
    [events.value, country_filter],
  );
  // 캘린더·날짜 목록·다가오는 일정은 모두 한국 시간 기준 (현지 시간 일정은 한국 날짜·시간으로 바꿔 보여 줌, 종일 일정은 그대로)
  const shown = useMemo(() => filtered.map(to_korea_view), [filtered]);
  // 목록에서 누르면 바꾼 사본이 아니라 저장된 원래 일정으로 상세를 연다 (상세에 현지 정보, 수정은 입력한 그대로)
  const open_detail = (event: StoredEvent) => set_detail(events.value.find((item) => item.id === event.id) ?? event);
  // 다가오는 일정은 현지 종료 시각으로 끝났는지 본다. 30초마다 다시 계산해 끝난 일정이 빠지게 한다
  // 한도 없이 모두 구하고, 카드는 앞 20건만·[전체 보기] 창은 전부 보인다 (upcoming_card.tsx)
  const minute = useSyncExternalStore(subscribe_minute, () => Math.floor(Date.now() / 30_000), () => 0);
  const upcoming = useMemo(() => (today && minute ? select_upcoming(shown, today, new Date(minute * 30_000), Infinity) : []), [shown, today, minute]);

  if (!today) {
    return <p className={styles.card_status}>HOME 불러오는 중…</p>;
  }

  const base_month = month_of(today);
  const month = shift_month(base_month, month_offset);
  const event_status =
    events.status === "loading" ? "일정 불러오는 중…" : events.status === "unavailable" ? "이 브라우저의 저장소를 쓸 수 없어 일정을 불러오지 못했습니다." : null;

  function change_prefs(field: keyof HomePrefs, next: string[]) {
    try {
      save_prefs({ [field]: next });
      set_pref_error(null);
    } catch (error) {
      set_pref_error({ field, message: error instanceof Error ? error.message : "설정을 저장하지 못했습니다." });
    }
  }

  return (
    <div className={styles.dashboard}>
      {/* 화면에는 보이지 않는 제목 (스크린 리더용) */}
      <h1 className={styles.sr_only}>홈</h1>

      <div className={styles.top_row}>
        <RatesCard selected={prefs.value.currencies} on_change={(next) => change_prefs("currencies", next)} save_error={pref_error?.field === "currencies" ? pref_error.message : ""} />
        <ClockCard timezones={prefs.value.timezones} on_change={(next) => change_prefs("timezones", next)} save_error={pref_error?.field === "timezones" ? pref_error.message : ""} />
      </div>

      <div className={styles.middle_row}>
        <div className={styles.main_column}>
          <CalendarCard
            month={month}
            today={today}
            events={shown}
            status_text={event_status}
            country_filter={country_filter}
            on_country_filter={set_country_filter}
            on_month_change={(delta) => set_month_offset((offset) => (delta === "today" ? 0 : offset + delta))}
            on_create={(date) => set_form({ event: null, date, key: Date.now() })}
            on_open_event={open_detail}
            on_open_day={set_day}
          />
          <div className={styles.bottom_row}>
            <NoticesCard />
            <WorkItemsCard />
          </div>
        </div>
        <div className={styles.side_column}>
          <UpcomingCard items={upcoming} status_text={event_status} country_label={country_filter ? country_name(country_filter) : null} on_open={open_detail} />
          <NotesCard default_country={export_country} author={author} />
        </div>
      </div>

      {day && (
        <DayDialog
          day={day}
          events={shown}
          on_close={() => set_day(null)}
          on_open={(event) => {
            set_day(null);
            open_detail(event);
          }}
          on_create={(date) => {
            set_day(null);
            set_form({ event: null, date, key: Date.now() });
          }}
        />
      )}
      {detail && (
        <EventDetailDialog
          key={detail.id}
          event={detail}
          on_close={() => set_detail(null)}
          on_edit={(event) => {
            set_detail(null);
            set_form({ event, date: event.start_date, key: Date.now() });
          }}
          on_deleted={() => set_detail(null)}
        />
      )}
      {form && (
        <EventFormDialog
          key={form.key}
          event={form.event}
          default_date={form.date}
          default_country={export_country}
          author={author}
          on_close={() => set_form(null)}
          on_saved={(saved) => {
            set_form(null);
            // 저장한 일정이 있는 달로 이동 (캘린더처럼 한국 날짜 기준: 현지 12/31 밤 → 한국 1/1이면 1월)
            set_month_offset(month_distance(base_month, month_of(to_korea_view(saved).start_date)));
          }}
        />
      )}
    </div>
  );
}
