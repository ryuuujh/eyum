"use client";

// ⑦ 확인할 알림. 각 탭이 같은 모양으로 내보내는 알림 주소를 조회만 한다 (cursor_test notices 계약).
// 받는 곳: 제품 관리(/api/products/notices, 있음) · 라벨링(/api/labels/notices) · 식품 규제(/api/regulations/notices).
// 라벨링·식품 규제 주소는 각 탭이 만들 예정이라, 아직 없으면(404) '연결 전'으로 두고 오류로 보지 않는다.
// 알림 모양은 제품 관리 TabNoticeList와 같다: { available, unresolved, notices: [{ id, source_tab, title, message, detected_at, state, link }] }
// 읽음·처리 완료는 각 탭 화면에서 한다.
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import styles from "../../app/home.module.css";
import { hq_timezone } from "./home_constants";
import { date_key_in_zone, format_date_time_ko } from "./home_time";

type NoticeState = "unread" | "read" | "resolved";
type Notice = { key: string; source: string; title: string; message: string; detected_at: string; state: NoticeState; link: string | null };
type Source = { tab: string; label: string; url: string };
type SourceResult = { source: Source; status: "ok"; notices: Notice[] } | { source: Source; status: "not_connected" } | { source: Source; status: "error"; message: string };

/** 알림을 내보내는 탭. 다른 탭이 같은 모양의 주소를 열면 한 줄 추가한다 */
const sources: Source[] = [
  { tab: "products", label: "제품 관리", url: "/api/products/notices" },
  { tab: "labels", label: "라벨링", url: "/api/labels/notices" },
  { tab: "regulations", label: "식품 규제", url: "/api/regulations/notices" },
];
const refresh_ms = 10 * 60 * 1000;
const states: NoticeState[] = ["unread", "read", "resolved"];

const str = (value: unknown) => (typeof value === "string" ? value : "");
/** 앱 내부 경로만 허용 */
const safe_link = (value: unknown) => (typeof value === "string" && value.startsWith("/") && !value.startsWith("//") ? value : null);

/** available=false 면 null(미연동). 처리 완료(resolved)와 모양이 틀린 항목은 뺀다 */
function parse_notices(json: unknown, source: Source): Notice[] | null {
  if (!json || typeof json !== "object") throw new Error("알림 응답 형식이 올바르지 않습니다.");
  const body = json as { available?: unknown; notices?: unknown };
  if (body.available === false) return null;
  if (!Array.isArray(body.notices)) throw new Error("알림 응답 형식이 올바르지 않습니다.");
  return body.notices.flatMap((raw, index): Notice[] => {
    if (!raw || typeof raw !== "object") return [];
    const row = raw as Record<string, unknown>;
    const title = str(row.title);
    const state = states.includes(row.state as NoticeState) ? (row.state as NoticeState) : "unread";
    if (!title || state === "resolved") return [];
    const id = str(row.id) || (typeof row.id === "number" ? String(row.id) : `${index}`);
    const detected = str(row.detected_at);
    return [
      {
        key: `${source.tab}:${id}`,
        source: str(row.source_tab) || source.label,
        title,
        message: str(row.message),
        detected_at: Number.isNaN(Date.parse(detected)) ? "" : detected,
        state,
        link: safe_link(row.link),
      },
    ];
  });
}

async function fetch_source(source: Source): Promise<SourceResult> {
  try {
    const response = await fetch(source.url, { cache: "no-store" });
    if (response.status === 404) return { source, status: "not_connected" };
    if (!response.ok) return { source, status: "error", message: `${source.label} 알림을 불러오지 못했습니다 (${response.status})` };
    const notices = parse_notices(await response.json(), source);
    return notices ? { source, status: "ok", notices } : { source, status: "not_connected" };
  } catch (error) {
    return { source, status: "error", message: `${source.label} 알림을 불러오지 못했습니다${error instanceof Error ? ` (${error.message})` : ""}` };
  }
}

/** 안 읽은 것 먼저, 그다음 최근 감지순 */
function sort_notices(list: Notice[]) {
  return [...list].sort((a, b) => {
    if (a.state !== b.state) return a.state === "unread" ? -1 : 1;
    return a.detected_at < b.detected_at ? 1 : a.detected_at > b.detected_at ? -1 : 0;
  });
}

export function NoticesCard() {
  const [results, set_results] = useState<SourceResult[] | null>(null);

  const load = useCallback(() => Promise.all(sources.map(fetch_source)).then(set_results), []);

  useEffect(() => {
    let active = true;
    const run = () => {
      Promise.all(sources.map(fetch_source)).then((next) => {
        if (active) set_results(next);
      });
    };
    run();
    const id = window.setInterval(run, refresh_ms);
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, []);

  const notices = sort_notices((results ?? []).flatMap((result) => (result.status === "ok" ? result.notices : [])));
  const errors = (results ?? []).flatMap((result) => (result.status === "error" ? [result] : []));
  const connected = (results ?? []).filter((result) => result.status === "ok").map((result) => result.source.label);
  const waiting = (results ?? []).filter((result) => result.status === "not_connected").map((result) => result.source.label);
  const unread = notices.filter((notice) => notice.state === "unread").length;

  return (
    <section className={`${styles.card} ${styles.notices_card}`} aria-labelledby="home_notices_heading">
      <div className={styles.card_head}>
        <h2 id="home_notices_heading">
          확인할 알림
          {notices.length > 0 && <span className={styles.count}> {notices.length}건{unread > 0 && ` · 새 알림 ${unread}`}</span>}
        </h2>
      </div>
      {results === null ? (
        <p className={styles.card_status}>알림 확인 중…</p>
      ) : notices.length > 0 ? (
        <ul className={`${styles.plain_list} ${styles.scroll_list}`}>
          {notices.map((notice) => {
            const body = (
              <>
                <span className={styles.unread_dot} data-on={notice.state === "unread" || undefined} aria-label={notice.state === "unread" ? "안 읽음" : "읽음"} />
                <span className={styles.row_text}>
                  <span className={styles.list_title}>
                    <span className={styles.source_chip}>{notice.source}</span> {notice.title}
                  </span>
                  {notice.message && <span className={styles.list_meta}>{notice.message}</span>}
                </span>
                <span className={styles.row_time} title={notice.detected_at ? format_date_time_ko(notice.detected_at) : undefined}>
                  {notice.detected_at ? date_key_in_zone(new Date(notice.detected_at), hq_timezone).slice(5).replace("-", "/") : ""}
                </span>
              </>
            );
            return (
              <li key={notice.key}>
                {notice.link ? (
                  <Link href={notice.link} prefetch={false} className={styles.notice_row}>{body}</Link>
                ) : (
                  <div className={styles.notice_row}>{body}</div>
                )}
              </li>
            );
          })}
        </ul>
      ) : errors.length === 0 ? (
        <p className={styles.empty_text}>
          {connected.length > 0 ? "현재 확인할 알림이 없습니다." : `알림이 아직 연결되지 않았습니다 (${waiting.join(" · ")}). 각 탭의 알림이 연결되면 표시됩니다.`}
        </p>
      ) : null}
      {errors.map((result) => (
        <p key={result.source.tab} className={styles.alert_warn}>
          {result.message}
          <button type="button" className={styles.link_button} onClick={() => { set_results(null); load(); }}>다시 시도</button>
        </p>
      ))}
      {results !== null && (connected.length > 0 || waiting.length > 0) && (
        <p className={styles.card_foot}>
          받는 곳: {sources.map((source) => source.label).join(" · ")}
          {waiting.length > 0 && connected.length > 0 && ` (연결 전: ${waiting.join(" · ")})`} · 읽음·처리는 각 탭에서 합니다.
        </p>
      )}
    </section>
  );
}
