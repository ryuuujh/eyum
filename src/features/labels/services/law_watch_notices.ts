// 2026-12-12 최유진(담당자 요청: 월 1회 자동 확인 결과와 변경 알림을 팀 DB에 저장하고 HOME 알림에 연결 — "그래 그렇게 해"):
// 자동 확인 결과(SG law_watch.ts · FR law_watch_fr.ts)를 DB 행으로 바꾸고, DB 알림을 HOME 알림 모양으로 바꾸는 순수 계산만 한다.
// DB 읽기·쓰기는 server/law_watch_store.ts, 실행 순서는 server/law_watch_job.ts. 표 정의는 supabase/migrations/20261213000600_label_law_watch.sql.
import type { LawWatchChange, LawWatchSourceId } from './law_watch';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { law_watch_interval_days, law_watch_sources } from './law_watch.ts';
import type { FrWatchChange, FrWatchSourceId } from './law_watch_fr';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { fr_watch_sources } from './law_watch_fr.ts';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { home_message, read_notice_review } from './law_change_review.ts';
import type { LawNoticeReview } from './law_change_review';

export type WatchCountry = 'SG' | 'FR';
export type WatchSourceId = LawWatchSourceId | FrWatchSourceId;
export const watch_source_ids: Record<WatchCountry, WatchSourceId[]> = {
  SG: law_watch_sources.map((s: { id: LawWatchSourceId }) => s.id),
  FR: fr_watch_sources.map((s: { id: FrWatchSourceId }) => s.id),
};

// 출처별 저장 행(label_law_watch_snapshots). snapshot이 null이면 한 번도 읽지 못한 출처.
// revision = DB가 저장할 때마다 1씩 올리는 비교 기준 버전(2026-12-13 PR #59 재검토 ②). 읽어 온 행에만 있다.
export type WatchStateRow = { source_id: string; country_code: WatchCountry; snapshot: Record<string, unknown> | null; checked_at: string | null; attempted_at: string; revision?: number };
// 저장할 행: base_revision = 이 실행이 비교 기준으로 읽었던 버전(행이 없었으면 0). DB 함수가 저장 시점의 버전과 다르면 아무것도 저장하지 않는다.
export type WatchSaveRow = Omit<WatchStateRow, 'revision'> & { base_revision: number };
/** save_run이 돌려주는 값: 이 실행이 읽은 뒤 다른 실행이 먼저 저장해 비교 기준이 바뀌었음(아무것도 저장하지 않음). */
export const law_watch_save_conflict = -1;
/** 저장할 행에 읽었던 버전을 붙인다. 버전을 읽지 못한 행(값 없음·숫자 아님)과 없던 행은 0. */
export function with_base_revision(rows: WatchStateRow[], loaded: WatchStateRow[]): WatchSaveRow[] {
  const by_id = new Map(loaded.map(r => [r.source_id, r.revision]));
  return rows.map(r => {
    const v = by_id.get(r.source_id);
    return { source_id: r.source_id, country_code: r.country_code, snapshot: r.snapshot, checked_at: r.checked_at, attempted_at: r.attempted_at, base_revision: typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : 0 };
  });
}

const day_ms = 24 * 60 * 60 * 1000;
// 읽기에 실패한 출처를 다시 시도하는 간격. 예약 실행기가 하루 한 번보다 자주 불러도 하루에 한 번까지만 다시 시도한다.
export const law_watch_retry_hours = 20;

/** 확인할 때가 됐는가: 출처 중 하나라도 (읽은 적 없음 또는 마지막 성공 후 30일 지남)이고, 마지막 시도 후 20시간이 지났으면 true. */
export function watch_due(rows: WatchStateRow[], now: Date): boolean {
  const by_id = new Map(rows.map(r => [r.source_id, r]));
  return [...watch_source_ids.SG, ...watch_source_ids.FR].some(id => {
    const r = by_id.get(id);
    if (!r) return true;
    const stale = !r.checked_at || now.getTime() - Date.parse(r.checked_at) >= law_watch_interval_days * day_ms;
    const rested = now.getTime() - Date.parse(r.attempted_at) >= law_watch_retry_hours * 60 * 60 * 1000;
    return stale && rested;
  });
}

/** 저장된 행 → 각 확인 함수에 넘길 "지난 결과". 읽은 적 없는 출처는 빠진다(첫 실행처럼 기준만 남김). */
export function previous_snapshots<T>(rows: WatchStateRow[], country: WatchCountry): Partial<Record<WatchSourceId, T>> {
  const out: Partial<Record<WatchSourceId, T>> = {};
  for (const r of rows) if (r.country_code === country && r.snapshot && watch_source_ids[country].includes(r.source_id as WatchSourceId)) out[r.source_id as WatchSourceId] = r.snapshot as T;
  return out;
}

/** 이번 확인 결과 → 저장 행. 실패한 출처는 확인 함수가 지난 결과를 그대로 돌려주므로 checked_at도 지난 성공 시각이 유지된다. */
export function state_rows(country: WatchCountry, snapshots: Partial<Record<string, { checked_at: string }>>, now: Date): WatchStateRow[] {
  return watch_source_ids[country].map(id => {
    const s = snapshots[id];
    return { source_id: id, country_code: country, snapshot: s ? (s as unknown as Record<string, unknown>) : null, checked_at: s ? s.checked_at : null, attempted_at: now.toISOString() };
  });
}

// 알림 행(label_law_notices). 같은 (출처, 종류, change_key)는 DB가 한 번만 남긴다.
// review = 2026-12-13 바뀐 곳의 이전·이후 발췌와 AI 정리(law_change_review.ts, feature_spec §124). 발췌가 없으면 null.
export type WatchNoticeRow = { country_code: WatchCountry; source_id: string; kind: string; change_key: string; title: string; message: string; url: string | null; review: LawNoticeReview | null };
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** 바뀐 점 → 알림 행. 읽기 실패는 같은 달에 한 번만(매일 다시 시도해도 알림은 한 달에 한 번), 나머지는 내용 지문으로 같은 변경을 알아본다.
 *  2026-12-13(유정현 검토 ③): 지문에 바뀐 뒤 내용(c.fingerprint — 바뀐 쪽·조항의 새 본문 지문 등)을 넣는다.
 *  예전에는 종류·요약·바뀐 곳 이름만 넣어, 같은 문서의 같은 쪽이 연속으로 바뀌면 두 번째 변경이 같은 알림으로 보여 남지 않았다.
 *  2026-12-13(PR #59 재검토 ①): c.fingerprint에 바뀌기 전 기준(이전 확인 시각·이전 내용)도 들어 있어, 예전 내용으로 되돌아간 변경(A → B → C → B)도 키가 달라 새 알림이 된다.
 *  같은 키가 다시 나오는 경우는 같은 기준에서 같은 변경을 두 번 본 때뿐이다(동시에 돈 두 실행 등 — DB가 한 번만 남긴다). */
export function notice_rows(country: WatchCountry, changes: (LawWatchChange | FrWatchChange)[], now: Date, hash: (text: string) => string): WatchNoticeRow[] {
  return changes.map(c => ({
    country_code: country,
    source_id: c.source_id,
    kind: c.kind,
    change_key: c.kind === 'unreadable' ? `unreadable:${now.toISOString().slice(0, 7)}` : hash(`${c.kind}|${c.summary}|${c.sections.join('|')}|${c.fingerprint ?? ''}`),
    title: clip(`${country === 'SG' ? '싱가포르' : '프랑스'} · ${c.label}`, 200),
    // 요약에 이미 들어 있는 항목(예: 조항 번호)은 다시 붙이지 않는다
    message: clip([c.summary, ...c.sections.filter(x => !c.summary.includes(x)).slice(0, 8)].join(' · '), 4000),
    url: /^https:\/\//.test(c.url) ? clip(c.url, 500) : null,
    review: c.excerpts?.length ? { excerpts: c.excerpts, ai: null, ai_error: null } : null,
  }));
}

// HOME 알림 모양(src/features/home/notices_card.tsx · 제품 관리 /api/products/notices와 같음).
export type WatchNoticeRecord = WatchNoticeRow & { id: string; detected_at: string; resolved_at: string | null };
export type HomeNotice = { id: string; source_tab: 'labels'; title: string; message: string; detected_at: string; state: 'unread' | 'resolved'; link: string; category: string; kind: string };
export type HomeNoticeList = { available: boolean; unresolved: number; notices: HomeNotice[] };

export function home_notices(records: WatchNoticeRecord[], all: boolean): HomeNoticeList {
  const sorted = [...records].sort((a, b) => (a.detected_at < b.detected_at ? 1 : a.detected_at > b.detected_at ? -1 : 0));
  const unresolved = sorted.filter(r => !r.resolved_at).length;
  const shown = all ? sorted.slice(0, 30) : sorted.filter(r => !r.resolved_at);
  return {
    available: true,
    unresolved,
    notices: shown.map(r => ({
      id: r.id,
      source_tab: 'labels',
      title: r.title,
      // AI 정리가 있으면 짧은 한 줄(요약 첫 문장 · 해당 여부 · [확인] 영향 줄 수), 자세한 내용은 라벨 탭에서
      message: home_message(r.message, read_notice_review(r.review)),
      detected_at: r.detected_at,
      state: r.resolved_at ? 'resolved' : 'unread',
      // 라벨 탭의 해당 나라 화면으로(앱 안 주소만 — HOME이 바깥 주소는 버린다). 원문 주소는 message·DB url에 있다.
      link: `/labels?country=${r.country_code}`,
      category: r.kind === 'unreadable' ? '라벨 근거 자동 확인 실패' : '라벨 근거 자료 변경',
      kind: r.kind,
    })),
  };
}
