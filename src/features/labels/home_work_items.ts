// 12/8 박진혁(주상준 HOME 요청 "이어서 할 작업 연결 – 라벨링"): HOME '이어서 할 작업'에 라벨링 임시저장을 보여 주기 위한 읽기 전용 함수.
// HOME은 읽기만 하고 저장하지 않는다. 계약(변경 금지): `export function list_incomplete_work(): WorkItem[]` — 동기 함수, 타입은 HOME의 WorkItem.
//   work_id = saved.key(제품·수출국·포장 키, 같은 문서를 묶음) · work_type "labeling" · title null · product_name · country_code = 대문자 ISO 두 글자("SG"·"FR")
//   status temp→"in_progress"·final→"completed" · last_action null · last_saved_at = saved_at · resume_url "/labels?country=SG&work=<URL 인코딩한 key>"
// 저장소 구분(라벨 작업 저장소와 같은 규칙, services/work_repository.ts):
//   - 모의(mock, 계정 연결 설정 없음): 라벨 탭이 쓰는 같은 브라우저 localStorage 저장 목록을 그대로 읽는다(동기).
//   - 운영(db, 계정 연결됨): 라벨 작업은 로그인 계정의 DB에 있어 동기로 읽을 수 없다. 이 함수는 Promise를 돌려주거나 계약을 바꾸지 않고, 메모리에만 있는 "현재 로그인 계정의 목록"을 돌려준다
//     (브라우저에 영구 복제하지 않고 계정이 바뀌거나 로그아웃하면 비운다). 메모리 목록은 HOME이 `refresh_incomplete_work()`를 한 번 불러 채운다(아래 HOME 쪽 필요 사항).
// HOME 쪽에 필요한 추가 연동(주상준 전달 사항): 운영 모드에서는 HOME이 마운트될 때·로그인 계정이 바뀔 때 `await refresh_incomplete_work()`를 호출한 뒤 다시 그리면 된다.
//   모의 모드나 DB 연결이 없을 때는 호출하지 않아도 되고(호출해도 안전), 호출 전의 list_incomplete_work()는 빈 배열이다.
//   refresh는 DB 조회·로그인 확인에 실패하면 HomeWorkError를 던진다(HOME은 '라벨링 작업 조회 실패·다시 시도'를 보이면 된다). 비로그인은 오류가 아니라 빈 배열이다.
//   같은 브라우저의 다른 창에서 저장한 DB 작업은 이 창의 메모리에 없으므로, 운영 모드에서는 HOME이 다른 창의 변경을 알았을 때 refresh를 다시 불러야 한다(list만으로는 갱신되지 않음). 모의 모드는 list만 다시 불러도 된다.
import type { WorkItem } from "@/features/home/work_items_card";
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시 (pdf_review_document.ts와 같은 방식)
import { create_work_store, works_key, type WorkState } from "./services/label_storage.ts";
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { summary_of, type WorkSummary } from "./services/work_repository.ts";
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { classify_store_error } from "./services/store_readiness.ts";

const country_codes = { fr: "FR", sg: "SG" } as const;
// 작업 키: [item_id, product_code, country, pack] 모양의 JSON 배열 문자열이어야 한다(아니면 HOME에 보내지 않는다).
export function is_work_key(key: unknown): key is string {
  if (typeof key !== "string" || key.length > 600) return false;
  try {
    const parsed: unknown = JSON.parse(key);
    return Array.isArray(parsed) && parsed.length === 4 && parsed.every(v => typeof v === "string" && v.trim() !== "") && ["fr", "sg"].includes(String(parsed[2]).toLowerCase()) && ["unit", "outer"].includes(String(parsed[3]));
  } catch { return false; }
}
export const work_status = (state: WorkState): "in_progress" | "completed" => (state === "temp" ? "in_progress" : "completed");
export const resume_url_of = (country: "fr" | "sg", key: string): string => `/labels?country=${country_codes[country]}&work=${encodeURIComponent(key)}`;
export function to_work_item(w: WorkSummary): WorkItem | null {
  if (!is_work_key(w.key) || !(w.country in country_codes) || typeof w.saved_at !== "string" || !w.saved_at) return null;
  return { work_id: w.key, work_type: "labeling", title: null, product_name: w.product_name || null, country_code: country_codes[w.country], status: work_status(w.state), last_action: null, last_saved_at: w.saved_at, resume_url: resume_url_of(w.country, w.key) };
}
// HOME에 보낼 "작성 중" 작업: 같은 키는 가장 최근 임시저장 1건만, 같은 키에 더 늦거나 같은 시각의 최종 저장이 있으면 그 임시저장은 빼고(최종 저장하면 작성 중에서 빠짐),
// 과거의 최종 저장이 있어도 그보다 나중에 새로 쓴 임시저장은 그대로 보인다. 최근 저장순.
export function incomplete_work_items(works: WorkSummary[]): WorkItem[] {
  const final_at = new Map<string, string>(), temp = new Map<string, WorkSummary>();
  for (const w of works) {
    if (!is_work_key(w.key)) continue;
    if (w.state === "final") { if (!(final_at.get(w.key) ?? "") || (final_at.get(w.key) as string) < w.saved_at) final_at.set(w.key, w.saved_at); }
    else { const before = temp.get(w.key); if (!before || before.saved_at < w.saved_at) temp.set(w.key, w); }
  }
  return [...temp.values()].filter(w => !((final_at.get(w.key) ?? "") >= w.saved_at && final_at.has(w.key)))
    .sort((a, b) => (a.saved_at < b.saved_at ? 1 : a.saved_at > b.saved_at ? -1 : 0)).flatMap(w => to_work_item(w) ?? []);
}

// ── HOME 연결부: 모의 모드(브라우저 저장 목록) · 운영 모드(로그인 계정 DB의 메모리 목록) ──────────────────────────────────────────────
// 12/8 안정성 보완(HOME 최종 점검 반영):
//   - 조회 실패는 빈 목록이 아니라 HomeWorkError로 던진다(로그인 확인 실패 auth_unavailable · 조회 실패 query_failed). 메시지에 계정·토큰·DB 내용은 넣지 않는다. 비로그인은 오류가 아닌 빈 배열.
//   - 호출 세대 번호(generation): 가장 나중에 시작한 refresh와 로그인 계정 변경(로그인·로그아웃·전환) 이후의 요청만 캐시를 바꾼다. 오래된 응답(성공·실패 모두)은 버리고 현재 캐시에 아무 영향도 주지 않는다.
//   - 라벨 화면이 저장·삭제에 성공하면 같은 계정의 메모리 목록만 갱신한다(home_work_saved·home_work_removed). 다른 브라우저 창의 변경은 알 수 없으므로 HOME이 refresh를 다시 불러야 한다.
//   - 작성 중 조회는 임시저장만 쪽 나누어 읽는다(최종 저장 이력 200건 한도와 무관, 한도를 넘으면 일부만 보이지 않고 오류).
//   - DB 연결 설정이 있으면 localStorage 작업으로 대신하지 않는다. 목록은 메모리에만 있고 브라우저에 저장하지 않는다.
export class HomeWorkError extends Error {
  // not_ready(12/8, 발견 사항 34): 라벨 작업 저장 표가 아직 적용되지 않아 조회할 수 없음(= 작업이 없다·모두 완료라는 뜻이 아님). HOME은 '조회 실패'와 구분해 '저장 기능 준비 중'으로 보일 수 있다(선택, 없어도 기존처럼 실패로 처리됨).
  readonly code: "auth_unavailable" | "query_failed" | "not_ready";
  constructor(code: "auth_unavailable" | "query_failed" | "not_ready") {
    super(code === "auth_unavailable" ? "라벨링 작업 조회용 로그인 확인 실패" : code === "not_ready" ? "라벨링 저장 기능 준비 중" : "라벨링 작업 불러오기 실패");
    this.name = "HomeWorkError"; this.code = code;
  }
}
type AuthSession = { user: { id: string } } | null;
export type HomeAuthClient = { auth: { getSession(): Promise<{ data: { session: AuthSession }; error?: unknown }>; onAuthStateChange(callback: (event: string, session: AuthSession) => void): unknown } };
export type HomeBridgeDeps = {
  is_browser(): boolean;
  db_configured(): boolean;
  local_items(): WorkItem[];                                                  // 모의 모드: 브라우저 저장 목록
  get_client(): Promise<HomeAuthClient | null>;                               // 로그인 클라이언트(공용 account_client). 연결 설정이 있는데 null이면 확인 실패
  list_in_progress(client: HomeAuthClient, user_id: string): Promise<WorkSummary[]>;
};
const by_recent = (a: WorkItem, b: WorkItem) => (a.last_saved_at < b.last_saved_at ? 1 : a.last_saved_at > b.last_saved_at ? -1 : 0);

export function create_home_bridge(deps: HomeBridgeDeps) {
  let db_cache: { user_id: string; items: WorkItem[] } | null = null;   // 메모리에만 둔다(영구 저장 없음)
  let generation = 0;                       // refresh 시작·계정 변경마다 올라가는 세대 번호
  let mutations = 0;                        // 라벨 화면의 저장·삭제 횟수(조회 도중 일어나면 한 번 더 읽는다)
  let observed: string | null | undefined;  // 마지막으로 확인한 로그인 계정(undefined = 아직 모름)
  let attached: HomeAuthClient | null = null;
  const copy = (items: WorkItem[]) => items.map(item => ({ ...item }));

  function list(): WorkItem[] {
    if (!deps.is_browser()) return [];
    if (deps.db_configured()) return db_cache ? copy(db_cache.items) : [];
    try { return deps.local_items(); } catch { return []; }
  }
  function attach(client: HomeAuthClient) {
    if (attached === client) return;
    attached = client;
    client.auth.onAuthStateChange((_event, session) => {
      const next = session?.user.id ?? null;
      if (observed === undefined) { observed = next; if (db_cache && db_cache.user_id !== next) db_cache = null; return; }
      if (next !== observed) { observed = next; generation += 1; if (db_cache?.user_id !== next) db_cache = null; }   // 계정 변경: 진행 중 요청을 모두 무효화하고 이전 계정 목록을 제거
    });
  }
  async function refresh(): Promise<WorkItem[]> {
    if (!deps.is_browser() || !deps.db_configured()) return list();
    const mine = (generation += 1);
    const stale = () => mine !== generation;
    const max_attempts = 3;                  // 재조회는 최대 3회(무한 재시도 없음)
    for (let attempt = 0; attempt < max_attempts; attempt += 1) {
      const seen_mutations = mutations;
      let client: HomeAuthClient | null = null;
      try { client = await deps.get_client(); } catch { client = null; }
      if (stale()) return list();
      if (!client) throw new HomeWorkError("auth_unavailable");
      attach(client);
      let before: string | null;
      try {
        const first = await client.auth.getSession();
        if (first.error) throw new Error("session");
        before = first.data.session?.user.id ?? null;
      } catch { if (stale()) return list(); throw new HomeWorkError("auth_unavailable"); }
      if (stale()) return list();
      if (observed === undefined) observed = before;
      if (!before) { db_cache = null; return []; }                                     // 정상 비로그인: 오류가 아닌 빈 배열
      if (db_cache && db_cache.user_id !== before) db_cache = null;
      let items: WorkItem[];
      try { items = incomplete_work_items(await deps.list_in_progress(client, before)); }
      catch (error) {
        if (stale() || (error instanceof Error && error.message === "account_changed")) return list();
        throw new HomeWorkError(classify_store_error(error, ["label_works"]) === "not_deployed" ? "not_ready" : "query_failed");   // 표 미적용은 일반 조회 실패와 구분(빈 목록으로 보이지 않음)
      }
      if (stale()) return list();
      let after: string | null;
      try {
        const second = await client.auth.getSession();
        if (second.error) throw new Error("session");                                  // 17: 인증 조회 오류는 비로그인·로그아웃이 아니다
        after = second.data.session?.user.id ?? null;
      } catch { if (stale()) return list(); throw new HomeWorkError("auth_unavailable"); }   // 오래된 요청의 오류는 버리고, 현재 요청의 오류만 HOME에 전달
      if (stale()) return list();
      if (after !== before) { db_cache = null; return []; }                            // 읽는 동안 계정이 바뀌었으면 버린다
      if (mutations !== seen_mutations) {
        // 18: 읽는 동안 이 창에서 저장·삭제가 있었다. 이 조회 결과는 그 변경을 모를 수 있으므로 캐시에 반영하지 않는다.
        if (attempt < max_attempts - 1) continue;                                      // 처음 두 번은 최신 상태로 다시 읽는다
        // 재조회 한도(3회) 도달: 오래된 결과로 캐시를 덮지 않는다. 같은 계정의 캐시가 있으면(저장·삭제 반영이 이미 들어 있음) 그것을 돌려주고, 없으면 일부 틀린 목록 대신 조회 실패로 알려 HOME이 다시 시도하게 한다.
        if (db_cache?.user_id === before) return copy(db_cache.items);
        throw new HomeWorkError("query_failed");
      }
      db_cache = { user_id: before, items };
      return copy(items);
    }
    throw new HomeWorkError("query_failed");
  }
  // 라벨 화면의 저장·삭제 성공 뒤 호출. 같은 계정의 메모리 목록만 바꾼다(다른 계정·미확인 계정은 건드리지 않음). 실패해도 던지지 않는다.
  function saved(user_id: string, work: WorkSummary) {
    if (!deps.db_configured() || (observed !== undefined && observed !== user_id)) return;
    mutations += 1;
    if (!db_cache || db_cache.user_id !== user_id) return;
    // 12/10(PR #40 검토 7): 이미 저장된 결과 저장본을 수정한 저장(revision 2 이상)은 내 임시저장을 지우지 않으므로 작성 중 목록을 건드리지 않는다.
    // 새 결과 저장(revision 1)만 같은 작업 키의 임시저장이 정리되므로 목록에서 뺀다.
    if (work.state === "final" && typeof work.revision === "number" && work.revision > 1) return;
    const rest = db_cache.items.filter(item => item.work_id !== work.key);
    const item = work.state === "temp" ? to_work_item(work) : null;                     // 최종 저장: 작성 중에서 제외
    db_cache = { user_id, items: (item ? [...rest, item] : rest).sort(by_recent) };
  }
  function removed(user_id: string, work: WorkSummary) {
    if (!deps.db_configured() || (observed !== undefined && observed !== user_id)) return;
    mutations += 1;
    if (!db_cache || db_cache.user_id !== user_id || work.state !== "temp") return;
    db_cache = { user_id, items: db_cache.items.filter(item => item.work_id !== work.key) };
  }
  return {
    list, refresh, saved, removed,
    set_cache(user_id: string | null, items: WorkItem[]) { db_cache = user_id ? { user_id, items } : null; },
    cache_user(): string | null { return db_cache?.user_id ?? null; },
  };
}

const db_configured = () => Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() && process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim());
const bridge = create_home_bridge({
  is_browser: () => typeof window !== "undefined",
  db_configured,
  local_items: () => incomplete_work_items(create_work_store(window.localStorage).list().map(summary_of)),
  async get_client() { const { account_client } = await import("@/features/login_management/account_session"); return account_client() as unknown as HomeAuthClient | null; },
  async list_in_progress(client, user_id) {
    const { supabase_work_repository } = await import("./services/supabase_work_repository");
    const repo = supabase_work_repository(client as never, user_id);
    return repo.list_in_progress ? repo.list_in_progress() : repo.list();
  },
});
export function set_db_work_cache(user_id: string | null, items: WorkItem[]): void { bridge.set_cache(user_id, items); }
export function db_work_cache_user(): string | null { return bridge.cache_user(); }
export const home_work_saved = (user_id: string, work: WorkSummary): void => bridge.saved(user_id, work);
export const home_work_removed = (user_id: string, work: WorkSummary): void => bridge.removed(user_id, work);

export function list_incomplete_work(): WorkItem[] { return bridge.list(); }
// 운영 모드: 로그인 계정의 라벨 작업을 DB에서 읽어 메모리 목록을 채우고 같은 목록을 돌려준다. 정상 비로그인은 빈 배열, 로그인 확인·조회 실패는 HomeWorkError를 던진다. 모의 모드는 list_incomplete_work()와 같다.
export async function refresh_incomplete_work(): Promise<WorkItem[]> { return bridge.refresh(); }
export { works_key };
