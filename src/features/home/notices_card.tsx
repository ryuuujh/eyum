"use client";

// ⑦ 확인할 알림. 각 탭이 같은 모양으로 내보내는 알림 주소를 조회만 한다 (cursor_test notices 계약).
// 받는 곳: 제품 관리(/api/products/notices, 있음) · 라벨링(/api/labels/notices) · 식품 규제(/api/regulations/notices).
// 라벨링·식품 규제 주소는 각 탭이 만들 예정이라, 아직 없으면(404) '연결 전'으로 두고 오류로 보지 않는다.
// 알림 모양은 제품 관리 TabNoticeList와 같다: { available, unresolved, notices: [{ id, source_tab, title, message, detected_at, state, link }] }
// 읽음·처리 완료는 각 탭 화면에서 한다. HOME의 [확인]은 빨간 점(안 읽음)만 끄고, [지우기]는 HOME 목록에서만 숨긴다.
// 둘 다 탭의 상태는 바꾸지 않는다 (이 브라우저에 기억). 지운 알림은 [전체 보기] 아래에서 되돌린다.
// 카드에는 큰 틀(예: HS코드 변경)만 한 줄로, [전체 보기]에서 구체적인 제목·설명과 [확인]·[지우기].
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import styles from "../../app/home.module.css";
import { account_access_token, useAccount } from "../login_management/account_session";
import { hq_timezone } from "./home_constants";
import { demo_notices } from "./home_demo";
import { HomeDialog } from "./home_dialog";
import { request_home_notice } from "./notice_request";
import { mark_notices_done, mark_notices_read, purge_notices, unmark_notices_done, useNoticesDone, useNoticesPurged, useNoticesRead } from "./home_store";
import { date_key_in_zone, format_date_time_ko } from "./home_time";

type NoticeState = "unread" | "read" | "resolved";
type Notice = { key: string; done_key: string; source: string; kind_label: string; title: string; message: string; detected_at: string; state: NoticeState; link: string | null };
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

/**
 * 카드에 보일 큰 틀. 알림에 category(짧은 분류)가 있으면 그것을, 없으면 탭의 kind를 아래 표로 바꾼다.
 * 표에도 없으면 제목을 그대로 쓴다. 라벨링·식품 규제가 알림을 내면 category를 함께 보내 달라고 요청 (미정)
 */
const kind_labels: Record<string, string> = {
  hs_data: "HS코드 변경", // 제품 관리: HSK·표준품명 데이터 변경 감지·자동 확인 실패
};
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
        // 같은 알림이 다시 감지되면(감지 시각이 바뀌면) [확인]·[지우기]했어도 다시 안 읽음으로 보인다
        done_key: `${source.tab}:${id}:${detected}`,
        source: str(row.source_tab) || source.label,
        kind_label: str(row.category).trim() || kind_labels[str(row.kind)] || title,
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
    const response = await request_home_notice(source.url, account_access_token);
    if (response.status === 404) return { source, status: "not_connected" };
    if (!response.ok) return { source, status: "error", message: `${source.label} 알림을 불러오지 못했습니다 (${response.status})` };
    const notices = parse_notices(await response.json(), source);
    return notices ? { source, status: "ok", notices } : { source, status: "not_connected" };
  } catch (error) {
    return { source, status: "error", message: `${source.label} 알림을 불러오지 못했습니다${error instanceof Error ? ` (${error.message})` : ""}` };
  }
}

/** 안 읽은 것 먼저(HOME에서 [확인]한 것은 읽음으로 침), 그다음 최근 감지순 */
function sort_notices(list: Notice[]) {
  return [...list].sort((a, b) => {
    if (a.state !== b.state) return a.state === "unread" ? -1 : 1;
    return a.detected_at < b.detected_at ? 1 : a.detected_at > b.detected_at ? -1 : 0;
  });
}

const short_date = (notice: Notice) => (notice.detected_at ? date_key_in_zone(new Date(notice.detected_at), hq_timezone).slice(5).replace("-", "/") : "");

function save_or_alert(action: () => void) {
  try {
    action();
  } catch (error) {
    window.alert(error instanceof Error ? error.message : "저장하지 못했습니다.");
  }
}

/** 카드 한 줄: [안 읽음 점][탭][큰 틀…][날짜]. 버튼 없이 누르면 해당 탭으로 이동. 안 읽은 알림이 하나도 없으면 점 자리를 빼서 탭을 왼쪽에 붙인다 */
function NoticeCardRow({ notice, show_dot }: { notice: Notice; show_dot: boolean }) {
  const body = (
    <>
      {show_dot && <span className={styles.unread_dot} data-on={notice.state === "unread" || undefined} aria-label={notice.state === "unread" ? "안 읽음" : "읽음"} />}
      <span className={styles.source_chip}>{notice.source}</span>
      <span className={styles.notice_title} title={notice.title}>{notice.kind_label}</span>
      <span className={styles.row_time} title={notice.detected_at ? format_date_time_ko(notice.detected_at) : undefined}>{short_date(notice)}</span>
    </>
  );
  return (
    <li>
      {notice.link ? (
        <Link href={notice.link} prefetch={false} className={styles.notice_row}>{body}</Link>
      ) : (
        <div className={styles.notice_row}>{body}</div>
      )}
    </li>
  );
}

/**
 * 전체 보기 한 줄. 모든 줄이 같은 칸 너비(격자): [점][탭][큰 틀 / 제목 / 설명][날짜] + 오른쪽 버튼 칸.
 * 버튼 칸: 안 읽음이면 [확인](빨간 점 끄기), 그다음 [지우기](목록에서 숨김). 지운 알림 목록에서는 [되돌리기]·[완전 삭제].
 * 설명이 없어도 같은 높이가 되게 '설명 없음'을 흐리게 적는다
 */
function NoticeDialogRow({ notice, done, show_dot }: { notice: Notice; done: boolean; show_dot: boolean }) {
  const unread = notice.state === "unread";
  const body = (
    <>
      {show_dot && <span className={styles.unread_dot} data-on={(!done && unread) || undefined} aria-label={unread ? "안 읽음" : "읽음"} />}
      <span className={styles.source_chip}>{notice.source}</span>
      <span className={styles.notice_detail_text}>
        {notice.kind_label !== notice.title && <span className={styles.notice_kind}>{notice.kind_label}</span>}
        <span className={styles.notice_title}>{notice.title}</span>
        <span className={styles.notice_message} data-empty={!notice.message || undefined}>{notice.message || "설명 없음"}</span>
      </span>
      <span className={styles.row_time} title={notice.detected_at ? format_date_time_ko(notice.detected_at) : undefined}>{short_date(notice)}</span>
    </>
  );
  return (
    <li className={styles.notice_dialog_item} data-done={done || undefined}>
      {notice.link ? (
        <Link href={notice.link} prefetch={false} className={styles.notice_dialog_row} data-no_dot={!show_dot || undefined}>{body}</Link>
      ) : (
        <div className={styles.notice_dialog_row} data-no_dot={!show_dot || undefined}>{body}</div>
      )}
      {/* 버튼은 링크 밖에 둔다 (누르면 이동하지 않음). 모두 HOME에서만 적용되고 탭의 알림 상태는 바뀌지 않는다 */}
      <span className={styles.notice_actions}>
        {done ? (
          <>
            <button type="button" className={`${styles.button_small} ${styles.notice_action}`} onClick={() => save_or_alert(() => unmark_notices_done([notice.done_key]))} title="HOME 목록에 다시 보이게 합니다.">
              되돌리기
            </button>
            <button
              type="button"
              className={`${styles.button_small} ${styles.notice_action}`}
              data-danger
              onClick={() => {
                if (window.confirm(`'${notice.title}' 알림을 HOME에서 완전히 지울까요?
되돌릴 수 없습니다. 탭의 알림 상태는 바뀌지 않고, 다시 감지되면 새 알림으로 보입니다.`)) save_or_alert(() => purge_notices([notice.done_key]));
              }}
              title="지운 알림 목록에서도 뺍니다. 되돌릴 수 없습니다."
            >
              완전 삭제
            </button>
          </>
        ) : (
          <>
            {unread ? (
              <button type="button" className={`${styles.button_small} ${styles.notice_action}`} onClick={() => save_or_alert(() => mark_notices_read([notice.done_key]))} title="빨간 점(안 읽음)을 끕니다. 탭의 알림 상태는 바뀌지 않습니다.">
                확인
              </button>
            ) : (
              <span className={styles.notice_action_blank} aria-hidden />
            )}
            <button type="button" className={`${styles.button_small} ${styles.notice_action}`} data-muted onClick={() => save_or_alert(() => mark_notices_done([notice.done_key]))} title="HOME 목록에서 숨깁니다. 아래 '지운 알림'에서 되돌릴 수 있습니다.">
              지우기
            </button>
          </>
        )}
      </span>
    </li>
  );
}

/** 시연용 예시 알림 (home_demo.ts). 탭마다 '연결됨' 결과로 묶는다. 키 앞에 demo: 를 붙여 실제 알림의 확인·지우기 기록과 섞이지 않게 한다 */
function demo_results(): SourceResult[] {
  const list = demo_notices();
  return sources.map((source) => ({
    source,
    status: "ok",
    notices: list
      .filter((notice) => notice.tab === source.tab)
      .map((notice) => ({
        key: `demo:${source.tab}:${notice.id}`,
        done_key: `demo:${source.tab}:${notice.id}:${notice.detected_at}`,
        source: notice.label,
        kind_label: notice.category,
        title: notice.title,
        message: notice.message,
        detected_at: notice.detected_at,
        state: notice.state,
        link: notice.link,
      })),
  }));
}

export function NoticesCard() {
  const { user_id, status } = useAccount();
  return <AccountNoticesCard key={user_id ?? status} />;
}

function AccountNoticesCard() {
  const [results, set_results] = useState<SourceResult[] | null>(null);
  const [show_all, set_show_all] = useState(false);
  const [show_done, set_show_done] = useState(false);
  const done_store = useNoticesDone();
  const read_store = useNoticesRead();
  const purged_store = useNoticesPurged();

  // 알림 주소가 모두 '연결 전'이면 시연용 예시 알림을 보인다 (home_demo.ts, 제목 옆 '예시'). 한 탭이라도 연결되면 실제 알림만.
  // 예시는 처음 한 번만 만든다 (시각이 바뀌면 [확인]·[지우기] 기록이 풀리므로). 새로고침하면 처음 상태로
  const [demo_list] = useState(demo_results);
  const fetch_all = useCallback(
    () => Promise.all(sources.map(fetch_source)).then((next) => (next.every((result) => result.status === "not_connected") ? demo_list : next)),
    [demo_list],
  );
  const load = useCallback(() => fetch_all().then(set_results), [fetch_all]);

  useEffect(() => {
    let active = true;
    const run = () => {
      fetch_all().then((next) => {
        if (active) set_results(next);
      });
    };
    run();
    const id = window.setInterval(run, refresh_ms);
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, [fetch_all]);

  // HOME에서 [확인]한 알림은 읽음으로 본다 (빨간 점·새 알림 수에서 빠짐)
  const read_keys = new Set(read_store.value);
  const purged_keys = new Set(purged_store.value);
  const all_notices = (results ?? [])
    .flatMap((result) => (result.status === "ok" ? result.notices : []))
    // [완전 삭제]한 알림은 어디에도 보이지 않는다
    .filter((notice) => !purged_keys.has(notice.done_key))
    .map((notice): Notice => (notice.state === "unread" && read_keys.has(notice.done_key) ? { ...notice, state: "read" } : notice));
  // HOME에서 [확인]한 알림은 빼고 보여 준다. 저장소를 읽기 전(loading)에는 숨긴 것이 잠깐 보이지 않게 목록을 비워 둔다
  const done_keys = new Set(done_store.value);
  const loading = results === null || done_store.status === "loading" || read_store.status === "loading" || purged_store.status === "loading";
  const notices = loading ? [] : sort_notices(all_notices.filter((notice) => !done_keys.has(notice.done_key)));
  const done_notices = loading ? [] : sort_notices(all_notices.filter((notice) => done_keys.has(notice.done_key)));
  const restore_all = () => save_or_alert(() => unmark_notices_done(done_notices.map((notice) => notice.done_key)));
  const errors = (results ?? []).flatMap((result) => (result.status === "error" ? [result] : []));
  const connected = (results ?? []).filter((result) => result.status === "ok").map((result) => result.source.label);
  const waiting = (results ?? []).filter((result) => result.status === "not_connected").map((result) => result.source.label);
  const unread = notices.filter((notice) => notice.state === "unread").length;
  const demo = results !== null && results === demo_list;

  return (
    <section className={`${styles.card} ${styles.notices_card}`} aria-labelledby="home_notices_heading">
      <div className={styles.card_head}>
        <h2 id="home_notices_heading">
          확인할 알림
          {notices.length > 0 && <span className={styles.count}> {notices.length}건{unread > 0 && ` · 새 알림 ${unread}`}</span>}
          {demo && <span className={styles.demo_chip} title="시연용 예시 데이터입니다. 각 탭의 알림이 연결되면 실제 알림으로 바뀝니다.">예시</span>}
        </h2>
        {/* 알림이 있으면(확인해 숨긴 것만 있어도 되돌릴 수 있게) 오른쪽 위에 [전체 보기] */}
        {all_notices.length > 0 && !loading && (
          <div className={styles.card_actions}>
            <button type="button" className={styles.link_button} onClick={() => set_show_all(true)}>전체 보기</button>
          </div>
        )}
      </div>
      {loading ? (
        <p className={styles.card_status}>알림 확인 중…</p>
      ) : notices.length > 0 ? (
        <ul className={`${styles.plain_list} ${styles.scroll_list}`}>
          {notices.map((notice) => (
            <NoticeCardRow key={notice.key} notice={notice} show_dot={unread > 0} />
          ))}
        </ul>
      ) : errors.length === 0 ? (
        <p className={styles.empty_text}>
          {connected.length > 0 ? "현재 확인할 알림이 없습니다." : `알림이 아직 연결되지 않았습니다 (${waiting.join(" · ")}). 각 탭의 알림이 연결되면 표시됩니다.`}
          {done_notices.length > 0 && ` 지운 알림 ${done_notices.length}건은 [전체 보기]에서 되돌릴 수 있습니다.`}
        </p>
      ) : null}
      {errors.map((result) => (
        <p key={result.source.tab} className={styles.alert_warn}>
          {result.message}
          <button type="button" className={styles.link_button} onClick={() => { set_results(null); load(); }}>다시 시도</button>
        </p>
      ))}
      {show_all && (
        <HomeDialog title={`확인할 알림 전체 (${notices.length}${unread > 0 ? ` · 새 알림 ${unread}` : ""})`} on_close={() => set_show_all(false)} wide>
          {/* 많으면 목록 안에서 스크롤 (팝업이 화면 밖으로 길어지지 않게) */}
          {notices.length > 0 ? (
            <ul className={`${styles.plain_list} ${styles.notice_dialog_list}`}>
              {notices.map((notice) => (
                <NoticeDialogRow key={notice.key} notice={notice} done={false} show_dot={unread > 0} />
              ))}
            </ul>
          ) : (
            <p className={styles.empty_text}>현재 확인할 알림이 없습니다.</p>
          )}
          {/* [지우기]는 HOME에서만 숨기므로, 펼쳐서 하나씩 또는 모두 되돌릴 수 있게 */}
          {done_notices.length > 0 && (
            <div className={styles.notice_done_section}>
              <div className={styles.notice_done_head}>
                <button type="button" className={styles.link_button} onClick={() => set_show_done((open) => !open)} aria-expanded={show_done}>
                  지운 알림 {done_notices.length}건 {show_done ? "접기" : "보기"}
                </button>
                <button type="button" className={styles.link_button} onClick={restore_all}>모두 되돌리기</button>
              </div>
              {show_done && (
                <ul className={`${styles.plain_list} ${styles.notice_dialog_list} ${styles.notice_done_list}`}>
                  {done_notices.map((notice) => (
                    <NoticeDialogRow key={notice.key} notice={notice} done show_dot={unread > 0} />
                  ))}
                </ul>
              )}
            </div>
          )}
        </HomeDialog>
      )}
    </section>
  );
}
