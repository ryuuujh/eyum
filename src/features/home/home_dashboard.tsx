"use client";

// HOME 업무 대시보드 배치와 상태 연결.
//   상단: 환율 (약 55%) | 현지 시각 (약 45%)
//   넓은 화면 (2026-12-09 배치 변경): 왼쪽 = 업무 캘린더, 그 아래 이어서 할 작업 | 특이사항 메모 / 오른쪽(22.5%) = 다가오는 일정, 그 아래 식품 박람회
//   확인할 알림은 카드 대신 종 버튼으로 연다. 종은 12/13부터 공통 사이드바 계정 줄에 있다 (components/dashboard_frame.tsx).
//   메모는 코드에서는 오른쪽 칸(side_column)에 그대로 두고, 넓은 화면에서만 CSS 격자(home.module.css 맨 아래)로 아래 줄에 놓는다.
import { useCallback, useMemo, useState, useSyncExternalStore } from "react";
import styles from "../../app/home.module.css";
import { EmptyState } from "./empty_state";
import { useAccount } from "../login_management/account_session";
import { CalendarCard } from "./calendar_card";
import { DayDialog, EventDetailDialog, EventFormDialog } from "./event_dialogs";
import { FairCard } from "./fair_card";
import { save_prefs, store_notice, useHomeEvents, useHomePrefs, type HomePrefs, type StoredEvent } from "./home_store";
import { month_distance, month_of, select_upcoming, shift_month, to_korea_view, today_key } from "./home_time";
import { ClockCard, RatesCard } from "./info_cards";
import { StripSettingsDialog } from "./strip_settings";
import { NotesCard } from "./notes_card";
import { UpcomingCard } from "./upcoming_card";
import { WorkItemsCard } from "./work_items_card";
import { MobileTabs, SideTabs, WeekStrip, type MobileTab, type SideTab } from "./mobile_home";

function subscribe_minute(callback: () => void) {
  const id = window.setInterval(callback, 30_000);
  return () => window.clearInterval(id);
}

/** 한국 시간 기준 오늘. 자정이 지나면 30초 안에 바뀐다. 서버 렌더 때는 null */
function useToday() {
  return useSyncExternalStore(subscribe_minute, () => today_key(), () => null);
}

/** 대시보드가 들어갈 최소 폭 (home.module.css `.dashboard { min-width: 56rem }`와 같게) */
const design_min_rem = 56;
/** 펼친 사이드바가 차지하는 폭 (공통 틀 globals.css `.app_shell { grid-template-columns: 14.75rem … }` = 바깥 여백 1rem + 카드 13.75rem, 12/13) */
const sidebar_open_rem = 14.75;
/** 이보다 더 줄이면 글자를 읽기 어려워, 그 아래로는 줄이지 않고 스크롤로 본다 */
const min_zoom = 0.6;
/** 이 폭 이하는 모바일 배치(탭)로 본다. 공통 틀(globals.css)이 사이드바를 위 메뉴로 바꾸는 폭과 같다 */
// 핸드폰 가로(높이 500px 이하)도 같은 배치 (home.module.css 끝 모바일 B안 구역과 같은 조건)
const narrow_query = "(max-width: 800px), (max-height: 500px) and (orientation: landscape)";

/** 확대하거나 창이 좁아 본문 폭이 최소 폭보다 작아지면, 대시보드 전체를 그 비율만큼 줄여 항상 한 화면에 맞춘다
 *  (2026-12-09 담당자 요청: 확대·축소해도 100%와 같은 배치, 스크롤 없이 한 화면). 넉넉하면 아무것도 하지 않는다.
 *  줄인 비율은 `--home_zoom`으로도 넘겨 화면 높이 계산(home.module.css)에 쓴다 */
function useFitZoom() {
  return useCallback((element: HTMLDivElement | null) => {
    const parent = element?.parentElement;
    if (!element || !parent) return;
    // 사이드바를 접어서 본문이 넓어진 만큼(px). 이 폭은 오른쪽 '다가오는 일정' 열에만 준다 (home.module.css `--home_side_extra`)
    let extra_width = 0;
    const set_zoom = (zoom: number) => {
      // 줄여서 볼 때는 줄어든 뒤의 폭이 extra_width가 되도록
      element.style.setProperty("--home_side_extra", `${extra_width / Math.min(1, zoom)}px`);
      if (zoom < 1) {
        element.style.setProperty("zoom", String(zoom));
        element.style.setProperty("--home_zoom", String(zoom));
      } else {
        element.style.removeProperty("zoom");
        element.style.removeProperty("--home_zoom");
      }
    };
    const apply = () => {
      // 좁은 화면(800px 이하, 2026-12-14 반응형)은 한 줄로 쌓아 세로로 스크롤하므로 줄이지 않는다 (home.module.css 끝 '좁은 화면' 구역)
      if (window.matchMedia(narrow_query).matches) {
        extra_width = 0;
        set_zoom(1);
        return;
      }
      // ① 폭: 본문 폭이 최소 폭보다 좁으면 그 비율로
      const style = getComputedStyle(parent);
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
      // 사이드바를 접어도 캘린더·아래 카드는 펼쳤을 때와 같은 크기로 둔다 (2026-12-10 담당자 요청: 펼친 상태의 화면 비율이 가장 보기 좋음).
      // 펼쳤을 때 폭 = 화면 폭 − 사이드바 14.75rem − 본문 좌우 여백. 본문에 최대 폭이 걸린 넓은 화면에서는 본문 폭이 더 작으므로 둘 중 작은 값.
      // 접어서 더 생긴 폭은 좌우 여백으로 두지 않고 오른쪽 열(다가오는 일정)을 넓히는 데 쓴다
      const padding = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
      const full_width = parent.clientWidth - padding;
      const available = Math.min(full_width, document.documentElement.clientWidth - sidebar_open_rem * rem - padding);
      extra_width = Math.max(0, full_width - available);
      const needed = design_min_rem * rem;
      let zoom = Math.min(1, Math.max(min_zoom, Math.floor((available / needed) * 1000) / 1000));
      set_zoom(zoom);
      // ② 높이: 그래도 화면 아래로 넘치면(캘린더 주 높이가 더는 못 줄 때) 넘친 만큼 더 줄인다
      const overflow = document.documentElement.scrollHeight - window.innerHeight;
      const height = element.getBoundingClientRect().height;
      if (overflow > 0 && height > overflow) {
        zoom = Math.max(min_zoom, Math.floor(((zoom * (height - overflow)) / height) * 1000) / 1000);
        set_zoom(zoom);
      }
    };
    apply();
    const observer = new ResizeObserver(apply);
    observer.observe(parent);
    window.addEventListener("resize", apply);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", apply);
    };
  }, []);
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
  // 환율·현지 시각 설정 창 (띠 오른쪽 끝 버튼 하나)
  const [strip_settings, set_strip_settings] = useState(false);
  const [form, set_form] = useState<{ event: StoredEvent | null; date: string; key: number } | null>(null);
  const [day, set_day] = useState<string | null>(null);
  // 그날 일정 창에서 연 상세는 닫으면 그 창으로 돌아간다 (2026-12-12 채채)
  const [back_day, set_back_day] = useState<string | null>(null);
  // 좁은 화면(800px 이하)에서 고른 탭과 월 달력 펼침 (넓은 화면에는 영향 없음, 2026-12-14 모바일 B안)
  const [mobile_tab, set_mobile_tab] = useState<MobileTab>("schedule");
  const [side_tab, set_side_tab] = useState<SideTab>("upcoming");
  const [month_open, set_month_open] = useState(false);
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
  // 다가오는 일정은 캘린더의 국가 선택과 상관없이 항상 전체 국가 (2026-12-10 담당자 확인: 한 나라만 보는 중에도 다른 나라의 급한 일정을 놓치지 않게. 줄마다 국가 코드가 있음)
  const all_shown = useMemo(() => events.value.map(to_korea_view), [events.value]);
  const upcoming = useMemo(() => (today && minute ? select_upcoming(all_shown, today, new Date(minute * 30_000), Infinity) : []), [all_shown, today, minute]);

  const fit_ref = useFitZoom();

  if (!today) {
    return <EmptyState title="불러오는 중…" />;
  }

  const base_month = month_of(today);
  const month = shift_month(base_month, month_offset);
  // 캘린더 위 한 줄 안내: 불러오는 중 · 로그인 전(로그인하면 팀 일정 표시) · 불러오지 못함
  const event_notice = store_notice(events, "일정");
  const event_status = event_notice ? [event_notice.title, event_notice.sub].filter(Boolean).join(" · ") : null;

  function change_prefs(field: keyof HomePrefs, next: string[]) {
    try {
      save_prefs({ [field]: next });
      set_pref_error(null);
    } catch (error) {
      set_pref_error({ field, message: error instanceof Error ? error.message : "설정을 저장하지 못했습니다." });
    }
  }

  return (
    <div className={styles.dashboard} ref={fit_ref} data-mobile-tab={mobile_tab} data-side-tab={side_tab} data-month-open={month_open ? "" : undefined}>
      {/* 화면에는 보이지 않는 제목 (스크린 리더용) */}
      <h1 className={styles.sr_only}>홈</h1>

      <div className={styles.top_row}>
        <RatesCard selected={prefs.value.currencies} on_change={(next) => change_prefs("currencies", next)} save_error={pref_error?.field === "currencies" ? pref_error.message : ""} on_settings={() => set_strip_settings(true)} />
        <ClockCard timezones={prefs.value.timezones} on_change={(next) => change_prefs("timezones", next)} save_error={pref_error?.field === "timezones" ? pref_error.message : ""} on_settings={() => set_strip_settings(true)} />
        {strip_settings && (
          <StripSettingsDialog
            currencies={prefs.value.currencies}
            timezones={prefs.value.timezones}
            on_change_currencies={(next) => change_prefs("currencies", next)}
            on_change_timezones={(next) => change_prefs("timezones", next)}
            on_close={() => set_strip_settings(false)}
            error={pref_error?.message}
          />
        )}
      </div>

      <MobileTabs tab={mobile_tab} on_change={set_mobile_tab} />
      <WeekStrip
        today={today}
        events={shown}
        month_open={month_open}
        on_toggle_month={() => set_month_open((open) => !open)}
        on_open_day={set_day}
        on_create={(date) => set_form({ event: null, date, key: Date.now() })}
      />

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
            <WorkItemsCard />
          </div>
        </div>
        <div className={styles.side_column}>
          <SideTabs tab={side_tab} on_change={set_side_tab} />
          <UpcomingCard items={upcoming} today={today} status_text={event_status} on_open={open_detail} all_events={all_shown} originals={events.value} />
          <NotesCard default_country={export_country} author={author} />
          <FairCard today={today} />
        </div>
      </div>

      {day && (
        <DayDialog
          day={day}
          events={shown}
          originals={filtered}
          on_close={() => set_day(null)}
          on_create={(date) => {
            set_day(null);
            set_form({ event: null, date, key: Date.now() });
          }}
          on_open={(event) => {
            set_back_day(day);
            set_day(null);
            open_detail(event);
          }}
        />
      )}
      {detail && (
        <EventDetailDialog
          key={detail.id}
          event={detail}
          on_close={() => {
            set_detail(null);
            if (back_day) set_day(back_day);
            set_back_day(null);
          }}
          on_edit={(event) => {
            set_detail(null);
            set_back_day(null);
            set_form({ event, date: event.start_date, key: Date.now() });
          }}
          on_deleted={() => {
            set_detail(null);
            if (back_day) set_day(back_day);
            set_back_day(null);
          }}
        />
      )}
      {form && (
        <EventFormDialog
          key={form.key}
          event={form.event}
          default_date={form.date}
          // 새 일정의 관련 국가는 비운 채('공통', 2026-12-10에 '선택 안 함'에서 이름만 바꿈)로 시작 (2026-12-09 담당자 요청: 상단 수출국이 미리 들어가 있지 않게). 메모는 그대로 수출국이 기본
          default_country={null}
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
