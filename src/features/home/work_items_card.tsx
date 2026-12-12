"use client";

// ⑤ 이어서 할 작업. 각 서류 탭이 저장한 작업 상태를 HOME은 조회만 한다 (cursor_test work-items 계약).
// 탭마다 home_work_items.ts의 list_incomplete_work()(필요하면 refresh_incomplete_work())를 공급자(providers)에 한 줄씩 넣는다.
// 공급자가 없거나 작업이 없으면 빈 상태(시연용 예시는 2026-12-10 없앰). 목록은 화면이 뜬 뒤 브라우저에서 읽는다
// (탭이 브라우저 저장을 읽으므로 서버가 그린 화면과 어긋나지 않게). 계정이 바뀔 때·다른 창에서 저장할 때·HOME 창으로 돌아올 때(바로) 다시 받는다.
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import styles from "../../app/home.module.css";
import { EmptyState } from "./empty_state";
import { country_name, hq_timezone } from "./home_constants";
import { HomeDialog } from "./home_dialog";
import { date_key_in_zone, format_date_time_ko } from "./home_time";
import { load_work_items, type WorkLoad, type WorkProvider } from "./work_items_load";
import { useAccount } from "../login_management/account_session";
import * as coa_work from "../certificates/home_work_items";
import { language_label } from "../certificates/coa_languages";
import * as labels_work from "../labels/home_work_items";
import * as cipl_work from "../export_documents/home_work_items";

/** 이어서 할 작업을 받는 탭은 이 세 개뿐 (2026-12-11 담당자 확인). 수출신고서는 받지 않는다 — 다른 종류로 온 작업은 prepare_work_items에서 뺀다 */
export const work_types = { labeling: "라벨링", ci_pl: "CI/PL", coa: "CoA 번역" } as const;
type WorkType = keyof typeof work_types;

/**
 * 상태는 두 가지만: 각 탭에서 [임시 저장]을 누르면 in_progress('작성 중'), 문서를 끝내면 completed.
 * HOME에는 '작성 중'만 보이고, completed는 뺀다. 줄마다 같은 말이라 '작성 중' 칩은 두지 않는다 (2026-12-11 담당자 결정, 칩 자리에 서류 종류)
 */
type WorkStatus = "in_progress" | "completed";

export type WorkItem = {
  work_id: string;
  work_type: WorkType;
  /** 탭이 붙인 문서 이름. 화면 제목은 제품명 (제품명이 없을 때만 대신 씀) */
  title: string | null;
  product_name: string | null;
  country_code: string | null;
  status: WorkStatus;
  last_action: string | null;
  last_saved_at: string;
  /** 해당 탭의 정확한 문서 경로 (앱 내부 경로) */
  resume_url: string;
};

// 연결 예 (탭 코드가 저장소에 올라오면): import * as 탭_work from "../<탭>/home_work_items"; 다음 아래 목록에 한 줄
//   { label: "탭 이름", list_incomplete: 탭_work.list_incomplete_work, refresh: (DB를 읽는 탭만) }
// 수출신고서는 이어서 할 작업을 받지 않는다 (2026-12-11 담당자 결정, 연결하지 않음).
// CoA 번역: 브라우저 저장소(IndexedDB)를 읽으므로 refresh를 먼저 부른다. 임시 저장·재검수 필요 번역본만 온다 (검수 완료는 빠짐)
const providers: WorkProvider[] = [
  // 라벨링: develop에 들어온 labels/home_work_items.ts(박진혁). refresh가 목록을 돌려줘서(HOME은 Promise<void>) 감싸 부른다 (PR #51 검토 2026-12-10에 연결)
  { label: "라벨링", list_incomplete: labels_work.list_incomplete_work, refresh: async () => { await labels_work.refresh_incomplete_work(); } },
  { label: "CoA 번역", list_incomplete: coa_work.list_incomplete_work, refresh: coa_work.refresh_incomplete_work },
];
/**
 * C/I·P/L(최유진, develop의 export_documents/home_work_items.ts): 이 브라우저의 초안 중 로그인한 사람의 것만 돌려주므로
 * CI/PL 화면과 같은 기준(draft_owner(로그인 이메일), 로그인 전이면 '이 브라우저')의 소유자를 넘긴다 → 계정마다 공급자를 만든다.
 * (PR #51 재검토 뒤 같은 문제 점검 2026-12-10: 라벨링처럼 develop에 들어왔는데 연결이 빠져 있었음)
 */
const cipl_provider = (email: string | null | undefined): WorkProvider => ({
  label: "CI/PL",
  list_incomplete: () => cipl_work.list_incomplete_work(cipl_work.draft_owner(email)),
  // 로그인하면 임시 저장이 계정 DB에 있어, 먼저 DB에서 받아 둬야 목록에 나온다 (PR #48 리뷰 2026-12-11)
  refresh: cipl_work.refresh_incomplete_work,
});
const preview_count = 4;
/** HOME 창으로 돌아오면 바로 다시 받는다. 창을 바꿀 때 신호(focus·visibilitychange)가 연달아 오는 것만 거르는 간격 */
const return_refresh_ms = 1_500;

const safe_url = (url: string) => url.startsWith("/") && !url.startsWith("//");

/** 작성 중·안전한 경로·받는 서류 종류(work_types)만, 같은 작업은 최근 저장 1건만, 최근 저장순 */
export function prepare_work_items(items: WorkItem[]) {
  const latest = new Map<string, WorkItem>();
  for (const item of items) {
    if (item.status !== "in_progress" || !safe_url(item.resume_url) || !Object.hasOwn(work_types, item.work_type)) continue;
    const key = `${item.work_type}:${item.work_id}`;
    const before = latest.get(key);
    if (!before || before.last_saved_at < item.last_saved_at) latest.set(key, item);
  }
  return [...latest.values()].sort((a, b) => (a.last_saved_at < b.last_saved_at ? 1 : a.last_saved_at > b.last_saved_at ? -1 : 0));
}

function stamp(iso: string) {
  const at = new Date(iso);
  // 날짜만 (2026-12-09 담당자 요청: 특이사항 메모와 같게 시간은 뺌). 정확한 시각은 마우스를 올리면 보인다
  return date_key_in_zone(at, hq_timezone).slice(5).replace("-", "/");
}

/**
 * 화면 제목 규칙: 제품명 (예: 떡볶이 소스). 서류 종류는 줄 맨 앞 칩에 있으므로 제목에 붙이지 않는다
 * (2026-12-11 담당자 결정 — 그 전 팀 규칙은 '제품명 + 서류 종류', 예: 떡볶이 소스 CoA 번역).
 * 임시 저장 때 이름을 따로 받지 않으므로 탭마다 다르게 짓지 않고 HOME이 같은 규칙으로 만든다.
 * 제품명이 없으면 탭이 보낸 제목, 그것도 없으면 '제목 없음'
 */
export function work_display_title(item: Pick<WorkItem, "work_type" | "title" | "product_name">) {
  const product = item.product_name?.trim();
  if (product) return product;
  // 탭이 보낸 제목 끝의 서류 종류는 칩과 겹치므로 뗀다 (예: CI/PL 초안 '유자차 CI/PL' → '유자차')
  const type_names = [work_types[item.work_type], ...(item.work_type === "ci_pl" ? ["C/I·P/L", "CI·PL", "CIPL"] : [])];
  let title = item.title?.trim() ?? "";
  for (const name of type_names) {
    if (title.toLowerCase().endsWith(name.toLowerCase())) title = title.slice(0, -name.length).trim();
  }
  return title || "제목 없음";
}

/**
 * CoA 번역본의 번역 언어 이름 (2026-12-11 담당자 요청: CoA 번역 오른쪽에 번역어).
 * CoA 공급자가 이어서 열 주소에 넣는 lang 값(coa_resume_url)을 읽고, 이름은 CoA 화면과 같은 language_label로 만든다 (CoA 파일은 바꾸지 않음)
 */
export function coa_target_language(item: Pick<WorkItem, "work_type" | "resume_url">) {
  if (item.work_type !== "coa") return null;
  const lang = new URLSearchParams(item.resume_url.split("?")[1] ?? "").get("lang");
  return lang ? language_label(lang) : null;
}

/**
 * 한 줄 (2026-12-12 채채 시안 HomeV2·PopWorkAll): 탭 이름 · 제목(제품명) · 나라 코드(CoA는 번역 언어) · 저장한 날 · ›, 줄 전체를 누르면 그 탭의 작성 화면.
 * 상태 칩은 두지 않는다 (HOME에는 '작성 중'만 와서 줄마다 같은 말, 2026-12-11 담당자 결정)
 */
function WorkRow({ item }: { item: WorkItem }) {
  const language = coa_target_language(item);
  const meta = language ?? item.country_code ?? "";
  return (
    <li>
      <Link href={item.resume_url} prefetch={false} className={styles.work_link}>
        <span className={styles.work_tab}>{work_types[item.work_type]}</span>
        <span className={styles.work_link_title}>{work_display_title(item)}</span>
        {meta && <span className={styles.work_code} title={language ?? country_name(item.country_code)}>{meta}</span>}
        <span className={styles.work_time} title={`마지막 저장 ${format_date_time_ko(item.last_saved_at)}`}>{stamp(item.last_saved_at)}</span>
        <span className={styles.work_chev} aria-hidden="true">›</span>
      </Link>
    </li>
  );
}

export function WorkItemsCard() {
  // 시연용 예시 작업은 없앰 (2026-12-10 담당자 요청 — 연결된 탭(CoA)의 실제 작업만 보인다)
  const [show_all, set_show_all] = useState(false);
  // 전체 보기 창의 탭 칩 거르기 (2026-12-12 채채 시안 PopWorkAll). 빈 값 = 전체
  const [tab_filter, set_tab_filter] = useState<WorkType | "">("");
  // 실제 공급자 목록: 화면이 뜬 뒤 읽는다 (null = 확인 중)
  const [loaded, set_loaded] = useState<WorkLoad | null>(null);
  const [retry, set_retry] = useState(0);
  const sequence = useRef(0);
  // 로그인 계정이 바뀌면(로그인·로그아웃·다른 계정) DB에서 다시 받는다
  const account = useAccount();
  const account_key = account.status === "loading" ? null : (account.user_id ?? "guest");
  const email = account.profile?.email ?? null;

  useEffect(() => {
    if (account_key === null) return;
    let last_run = 0;
    const run = () => {
      const id = ++sequence.current;
      last_run = Date.now();
      void load_work_items([...providers, cipl_provider(email)]).then((result) => {
        if (id === sequence.current) set_loaded(result);
      });
    };
    run();
    // 다른 창(같은 브라우저)에서 임시 저장하면 새로 받는다. DB에 저장하는 탭(라벨링)은 다시 읽기만으로는 최신 목록이 안 오므로 refresh부터 (2026-12-07 박진혁 답장)
    const on_storage = () => run();
    // DB에 저장하면 브라우저 저장이 바뀌지 않아 위 신호가 없다 → HOME 창으로 돌아오면 바로 새로 받는다 (2026-12-07 담당자 요청, 겹친 신호만 1.5초 안에서 거름)
    const on_return = () => {
      if (document.visibilityState === "visible" && Date.now() - last_run >= return_refresh_ms) run();
    };
    window.addEventListener("storage", on_storage);
    window.addEventListener("focus", on_return);
    document.addEventListener("visibilitychange", on_return);
    return () => {
      window.removeEventListener("storage", on_storage);
      window.removeEventListener("focus", on_return);
      document.removeEventListener("visibilitychange", on_return);
    };
  }, [account_key, email, retry]);

  const items = prepare_work_items(loaded?.items ?? []);
  const failed = loaded?.failed ?? [];

  const retry_load = () => {
    set_loaded(null);
    set_retry((count) => count + 1);
  };

  return (
    <section className={`${styles.card} ${styles.work_card}`} aria-labelledby="home_work_heading">
      <div className={styles.card_head}>
        <h2 id="home_work_heading">
          이어서 할 작업
          {items.length > 0 && <span className={styles.count}> {items.length}건</span>}
        </h2>
        {/* 작업이 있으면 항상 오른쪽 위에 [전체 보기] (카드에는 일부만 보일 수 있어서) */}
        {items.length > 0 && (
          <div className={styles.card_actions}>
            <button type="button" className={styles.link_button} onClick={() => { set_tab_filter(""); set_show_all(true); }}>전체 보기</button>
          </div>
        )}
      </div>
      {loaded === null ? (
        <EmptyState title="작업 불러오는 중…" />
      ) : items.length === 0 ? (
        failed.length === 0 ? (
          <EmptyState title="이어서 할 작업 없음" sub="임시 저장한 서류가 여기에 표시" />
        ) : (
          // 받아 온 작업이 하나도 없고 실패한 탭만 있을 때: 카드 가운데에 안내 + [다시 시도]
          <EmptyState alert title="작업을 불러오지 못함" sub={failed.join(" · ")} action={{ label: "다시 시도", on_click: retry_load }} />
        )
      ) : (
        // 카드 높이에 다 안 들어가면 목록 안에서 스크롤 (넓은 화면에서 카드가 낮아 2건 넘게는 잘려 보이지 않던 문제)
        <ul className={`${styles.plain_list} ${styles.scroll_list}`}>
          {items.slice(0, preview_count).map((item) => (
            <WorkRow key={`${item.work_type}:${item.work_id}`} item={item} />
          ))}
        </ul>
      )}
      {/* 한 탭이 실패해도 다른 탭 작업은 보이고, 실패한 탭만 알린다 */}
      {failed.length > 0 && items.length > 0 && (
        <p className={styles.state_line}>
          {failed.join(" · ")} 작업을 불러오지 못함
          <button type="button" className={styles.link_button} onClick={retry_load}>다시 시도</button>
        </p>
      )}
      {show_all && (
        <HomeDialog
          title={`이어서 할 작업 전체 (${items.length}건)`}
          on_close={() => set_show_all(false)}
          // 메모 [전체 보기] 창과 같은 크기 (2026-12-12 채채)
          wide
          class_name={styles.full_list_dialog}
          footer={
            <>
              <span className={styles.foot_hint}>한 줄을 누르면 그 탭의 작성 화면으로 이동</span>
              <button type="button" className={styles.button_secondary} onClick={() => set_show_all(false)}>닫기</button>
            </>
          }
        >
          {/* 다가오는 일정 전체 창과 같은 기본 폭(480px) 창 (2026-12-07 담당자 요청) */}
          {/* 8건이 넘으면 목록 안에서 스크롤 (팝업이 화면 밖으로 길어지지 않게) */}
          {new Set(items.map((item) => item.work_type)).size > 1 && (
            <div className={`${styles.filter_chips} ${styles.work_filter}`}>
              <button type="button" className={styles.filter_chip} aria-pressed={!tab_filter} onClick={() => set_tab_filter("")}>전체 {items.length}</button>
              {(Object.keys(work_types) as WorkType[])
                .filter((type) => items.some((item) => item.work_type === type))
                .map((type) => (
                  <button key={type} type="button" className={styles.filter_chip} aria-pressed={tab_filter === type} onClick={() => set_tab_filter(tab_filter === type ? "" : type)}>
                    {work_types[type]} {items.filter((item) => item.work_type === type).length}
                  </button>
                ))}
            </div>
          )}
          <ul className={`${styles.plain_list} ${styles.work_dialog_list}`}>
            {items.filter((item) => !tab_filter || item.work_type === tab_filter).map((item) => (
              <WorkRow key={`${item.work_type}:${item.work_id}`} item={item} />
            ))}
          </ul>
        </HomeDialog>
      )}
    </section>
  );
}
