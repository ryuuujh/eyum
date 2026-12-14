"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import home from "../../app/home.module.css";
import styles from "./fair_card.module.css";
import { EmptyState } from "./empty_state";
import { HomeDialog } from "./home_dialog";
import { country_name, hq_timezone } from "./home_constants";
import { format_clock } from "./home_time";
import {
  active_fairs, fair_day, fair_id, fair_period, is_fair_soon, notice_window, visible_notices,
  type FairFeed, type FairNotice, type FoodFair,
} from "./food_fairs";

type FairView = { tab: "schedule" | "notices"; selected?: string };
const refresh_interval = 30 * 60_000;

function useFairFeed(today: string) {
  const [feed, set_feed] = useState<FairFeed | null>(null);
  const [now, set_now] = useState(Date.now);
  const [failed, set_failed] = useState(false);
  const [attempt, set_attempt] = useState(0);
  useEffect(() => {
    const request = new AbortController();
    let pending = false;
    async function refresh() {
      if (pending || document.hidden) return;
      pending = true;
      try {
        const res = await fetch("/api/home/fairs", { cache: "no-store", signal: request.signal });
        if (!res.ok) throw new Error();
        const result: FairFeed = await res.json();
        if (!Array.isArray(result.fairs) || !Array.isArray(result.notices)) throw new Error();
        if (!request.signal.aborted) {
          set_feed(result);
          set_failed(false);
        }
      } catch {
        if (!request.signal.aborted) set_failed(true);
      } finally {
        if (!request.signal.aborted) set_now(Date.now());
        pending = false;
      }
    }
    void refresh();
    const timer = window.setInterval(refresh, refresh_interval);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      request.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [today, attempt]);
  // 외부 재조회 없이도 열어 둔 창에서 다음 접수 시작·마감 시각에 대표 공고를 바꾼다.
  useEffect(() => {
    if (!feed) return;
    const sources = feed.notices.flatMap((item) => [item, ...(item.other_sources ?? [])]);
    const times = sources.flatMap((item) => [item.opens_at, item.closes_at]);
    const next = Math.min(...times.filter((time): time is number => time !== undefined && time > now));
    if (!Number.isFinite(next)) return;
    const timer = window.setTimeout(() => set_now(Date.now()), Math.min(next - Date.now(), refresh_interval));
    return () => window.clearTimeout(timer);
  }, [feed, now]);
  return { feed, now, failed, retry: () => { set_failed(false); set_attempt((n) => n + 1); } };
}

const short_names: Record<string, string> = {
  "ANUGA SELECT IBERICA": "마드리드 아누가",
  "PROD EXPO": "모스크바 프로드엑스포",
  NPEW: "애너하임 엑스포 웨스트",
  FOODEX: "도쿄 FOODEX",
  FHA: "FHA 싱가포르",
  THAIFEX: "방콕 THAIFEX",
};

function fair_place(item: FoodFair) {
  const nation = country_name(item.code);
  return !item.city || item.city === nation ? nation : nation + " " + item.city;
}

export function FairCard({ today }: { today: string }) {
  const { feed, now, failed, retry } = useFairFeed(today);
  const [view, set_view] = useState<FairView | null>(null);
  const fairs = active_fairs(feed?.fairs ?? [], today);
  const notices = visible_notices(feed?.notices ?? [], today, now);
  const notice_unavailable = failed || (feed?.notice_status && !notices.length);
  const notice_label = !feed || notice_unavailable ? "공고" : "공고 " + notices.length + "건";
  const schedule_issue = failed ? "박람회 갱신 실패" : feed?.schedule_status;

  return (
    <section className={home.card + " " + home.fair_slot + " " + styles.fair_card} aria-labelledby="home_fair_heading">
      <div className={styles.heading}>
        <h2 id="home_fair_heading">다가오는 식품 박람회</h2>
        <button type="button" className={styles.shortcut} aria-haspopup="dialog"
          disabled={!feed} onClick={() => set_view({ tab: "notices" })} title={feed?.notice_status || "지원 공고 보기"}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z M10 20.5a2 2 0 0 0 4 0" />
          </svg>
          {notice_label}{(failed || feed?.notice_status) && <span className={styles.alert_dot} role="img" aria-label="조회 상태 확인 필요" />}
        </button>
        <button type="button" className={styles.all_button} disabled={!feed} aria-haspopup="dialog"
          aria-label="해외 식품박람회 전체 보기" title={schedule_issue || "전체 보기"} onClick={() => set_view({ tab: "schedule" })}>
          전체 보기{schedule_issue && <span className={styles.alert_dot} role="img" aria-label="갱신 상태 확인 필요" />}
        </button>
      </div>
      {!feed && failed ? (
        <EmptyState title="박람회 조회 실패" action={{ label: "다시 시도", on_click: retry }} alert />
      ) : !feed ? (
        <EmptyState title="박람회 불러오는 중…" />
      ) : fairs.length === 0 ? (
        <EmptyState title={schedule_issue || "예정된 박람회 없음"} />
      ) : (
        <div className={styles.list}>
          {fairs.slice(0, 4).map((item) => (
            <button key={fair_id(item)} type="button" className={styles.row} aria-haspopup="dialog"
              title={item.name + " · " + fair_place(item) + " · " + fair_period(item.start, item.end, true)}
              onClick={() => set_view({ tab: "schedule", selected: fair_id(item) })}>
              <span className={styles.day} data-soon={is_fair_soon(today, item.start)}>{fair_day(today, item.start)}</span>
              <span className={styles.name}>{short_names[item.name] ?? item.name}</span>
              <span className={styles.period}>{fair_period(item.start, item.end)}</span>
            </button>
          ))}
        </div>
      )}
      {feed && view && (
        <FairDialog initial={view} today={today} now={now} feed={{ ...feed, fairs, notices }} failed={failed} close={() => set_view(null)} />
      )}
    </section>
  );
}

function notice_id(item: FairNotice) {
  // 대표 출처가 바뀌어도 펼쳐 둔 상세를 유지한다.
  return [item.url, ...(item.other_sources ?? []).map((other) => other.url)].sort().join(" ");
}

function NoticeDetails({ item, today, now }: { item: FairNotice; today: string; now: number }) {
  if (!item.other_sources) return (
    <>
      {item.summary && <p>{item.summary}</p>}
      <a href={item.url} target="_blank" rel="noopener noreferrer">{item.source} 공고 원문 보기 ↗</a>
    </>
  );
  const sources = item.source === "기업마당" ? [...item.other_sources, item] : [item, ...item.other_sources];
  return (
    <>
      <p className={styles.advice}>출처별 마감 정보가 다릅니다. 신청 전 주관기관 원문에서 접수 가능 여부를 확인하세요.</p>
      {sources.map((source) => {
        const status = notice_window(source, today, now);
        const time = source.closes_at === undefined ? "시각 미표기" : format_clock(new Date(source.closes_at), hq_timezone) + " (한국 시각)";
        return (
          <div key={source.url} className={styles.deadline}>
            <a href={source.url} target="_blank" rel="noopener noreferrer">{source.source} 공고 원문 보기 ↗</a>
            <span>{source.deadline ? source.deadline.replaceAll("-", ".") + " · " + time : "마감일 미표기"}
              {status !== "기간 내" && <strong> · {status}</strong>}
            </span>
          </div>
        );
      })}
      {item.summary && <p>{item.summary}</p>}
    </>
  );
}

function FairDialog({ initial, today, now, feed, failed, close }: {
  initial: FairView; today: string; now: number; feed: FairFeed; failed: boolean; close: () => void;
}) {
  const [tab, set_tab] = useState(initial.tab);
  const [selected, set_selected] = useState(initial.selected);
  const [country, set_country] = useState("");
  const expanded_row = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (!selected) return;
    const frame = requestAnimationFrame(() => expanded_row.current?.scrollIntoView({ block: "nearest" }));
    return () => cancelAnimationFrame(frame);
  }, [selected]);
  const schedule = tab === "schedule";
  const { fairs, notices } = feed;
  const countries = [...new Set(fairs.map((item) => item.code))]
    .sort((a, b) => country_name(a).localeCompare(country_name(b), "ko"));
  const filter = countries.includes(country) ? country : "";
  const visible = fairs.filter((item) => !filter || item.code === filter);
  const checked = schedule ? feed.schedule_checked : feed.notice_checked;
  const issue = failed ? "갱신 실패 · 이전 자료 표시 중" : schedule ? feed.schedule_status : feed.notice_status;
  const booth_count = notices.filter((item) => item.category === "참가 모집").length;
  const stamp = checked && new Date(checked).toLocaleString("ko-KR", {
    timeZone: hq_timezone, month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false,
  });

  function entry(id: string, tag: string, title: string, sub: string, date: string | null, details: ReactNode, pending = "확인 필요") {
    const expanded = selected === id;
    return (
      <li key={id} className={styles.entry} ref={expanded ? expanded_row : null} aria-current={expanded || undefined}>
        <button type="button" className={styles.summary} aria-expanded={expanded}
          onClick={() => set_selected(expanded ? undefined : id)}>
          <span className={styles.tag} data-promo={!schedule && tag === "홍보 지원"}>{tag}</span>
          <span className={styles.caption}><strong>{title}</strong><span>{sub}</span></span>
          <span className={date ? styles.remaining : styles.remaining + " " + styles.pending}
            data-soon={date && is_fair_soon(today, date)}>
            {date ? (schedule ? "" : "마감 ") + fair_day(today, date) : pending}
          </span>
          <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="m3 6 5 5 5-5" /></svg>
        </button>
        {expanded && <div className={styles.details}>{details}</div>}
      </li>
    );
  }

  return (
    <HomeDialog title="해외 식품박람회 전체" on_close={close} wide class_name={styles.fair_dialog}
      footer={<>
        <span className={home.foot_hint + " " + styles.source}>{schedule ? "aT · 주최사 · 기업마당" : "기업마당 · aT · 중소기업 해외전시포털 · KOTRA"}{stamp && " · " + stamp + " 조회"}</span>
        <button type="button" className={home.button_secondary} onClick={close}>닫기</button>
      </>}>
      <div className={styles.window}>
        <div className={styles.tools}>
          <div role="group" aria-label="박람회 정보" className={styles.tabs}>
            <button type="button" aria-pressed={schedule} onClick={() => { set_tab("schedule"); set_selected(undefined); }}>
              개최 일정 <span>{fairs.length}</span>
            </button>
            <button type="button" aria-pressed={!schedule} onClick={() => { set_tab("notices"); set_selected(undefined); }}>
              지원 공고 {feed.notice_checked && (!feed.notice_status || notices.length > 0) && <span>{notices.length}</span>}
            </button>
          </div>
          {schedule && <select value={filter} aria-label="개최 국가" onChange={(e) => { set_country(e.target.value); set_selected(undefined); }}>
            <option value="">전체 국가</option>
            {countries.map((code) => <option key={code} value={code}>{country_name(code)}</option>)}
          </select>}
        </div>
        <div className={styles.scroll} key={tab + filter} aria-live="polite">
          {issue && <p role="status" className={styles.warning}>{issue}</p>}
          {schedule ? (
            visible.length ? <ul className={styles.entries}>
              {visible.map((item) => entry(fair_id(item), item.code, short_names[item.name] ?? item.name,
                fair_place(item) + " · " + fair_period(item.start, item.end, true), item.start,
                <>
                  {short_names[item.name] && <strong>{item.name}</strong>}
                  <p>{item.tentative ? "한국관 참가 여부 미정 · " : ""}개최 기간과 참가 신청 기간은 다릅니다. 최신 일정은 원문에서 확인하세요.</p>
                  <a href={item.url} target="_blank" rel="noopener noreferrer">{item.source} 원문 보기 ↗</a>
                </>,
              ))}
            </ul> : !issue && <EmptyState title="예정된 박람회 없음" />
          ) : notices.length ? (
            <>
              <p className={styles.hint}>참가 모집 {booth_count}건 · 홍보 지원 {notices.length - booth_count}건</p>
              <ul className={styles.entries}>
                {notices.map((item) => entry(notice_id(item), item.category, item.title,
                  (item.other_sources ? item.source : item.agency) + " · " + item.period + (item.stale ? " · 이전 공고" : ""),
                  item.other_sources ? null : item.deadline,
                  <NoticeDetails item={item} today={today} now={now} />,
                  item.other_sources ? "출처별 마감 확인" : "확인 필요",
                ))}
              </ul>
              <p className={styles.hint}>신청 자격과 접수 가능 여부는 공고 원문에서 확인하세요.</p>
            </>
          ) : !issue && <EmptyState title="현재 접수 가능한 공고 없음" />}
        </div>
      </div>
    </HomeDialog>
  );
}
