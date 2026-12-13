// 2026-12-12 최유진: 라벨 근거 자료 자동 확인의 실행 순서(저장된 결과 읽기 → 때가 됐는지 → SG·FR 확인 → 결과·알림 저장).
// DB·외부 요청은 주입받는다(시험은 가짜로). 실제 연결은 law_watch_store.ts(server-only)가 한다.
import type { LawWatchChange, LawWatchSnapshot } from '../services/law_watch';
import type { FrWatchChange, FrWatchSnapshot } from '../services/law_watch_fr';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { law_watch_save_conflict, notice_rows, previous_snapshots, state_rows, watch_due, with_base_revision } from '../services/law_watch_notices.ts';
import type { WatchNoticeRow, WatchSaveRow, WatchStateRow } from '../services/law_watch_notices';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { review_targets, verify_law_review } from '../services/law_change_review.ts';
import type { LawReviewInput } from '../services/law_change_review';

type Run<S, C> = { snapshots: Partial<Record<string, S>>; changes: C[] };
export type LawWatchJobDeps = {
  load_states: () => Promise<WatchStateRow[]>;
  /** 2026-12-13(유정현 검토 ②): 비교 기준(states)과 알림(notices)을 한 번에(한 트랜잭션) 저장하고 새로 남긴 알림 수를 돌려준다.
   *  같은 (출처, 종류, change_key) 알림은 건너뛴다. 실패하면 둘 다 저장되지 않아 다음 실행이 같은 변경을 다시 찾는다.
   *  2026-12-13(PR #59 재검토 ②): 저장할 행마다 이 실행이 읽었던 비교 기준 버전(base_revision)을 함께 보낸다. 저장 시점의 버전이 다르면
   *  (이 실행이 도는 동안 다른 실행이 먼저 저장함) 아무것도 저장하지 않고 law_watch_save_conflict(-1)를 돌려준다. */
  save_run: (states: WatchSaveRow[], notices: WatchNoticeRow[]) => Promise<number>;
  check_sg: (prev: Partial<Record<string, LawWatchSnapshot>>) => Promise<Run<LawWatchSnapshot, LawWatchChange>>;
  check_fr: (prev: Partial<Record<string, FrWatchSnapshot>>) => Promise<Run<FrWatchSnapshot, FrWatchChange>>;
  hash: (text: string) => string;
  /** 2026-12-13(§124): 바뀐 곳 발췌를 AI에 보내 정리를 받는다(서버의 OpenAI 호출). 없으면 AI 정리 없이 발췌만 남긴다. */
  ask_review?: (input: LawReviewInput) => Promise<{ raw: unknown; model: string }>;
  now?: () => Date;
};
// 한 번 실행에 AI 정리를 받는 알림 수 상한(개정이 몰려도 호출이 늘지 않게). 넘친 알림은 발췌만 남는다.
export const law_review_max_calls = 6;
export type LawWatchJobResult =
  | { ran: false; reason: 'not_due' }
  // 이 실행이 도는 동안 다른 실행이 먼저 저장함 → 이 실행의 결과(비교 기준·알림)는 버린다. 먼저 저장된 결과가 새 기준이고, 다음 실행이 그 기준과 비교한다.
  | { ran: false; reason: 'superseded' }
  | { ran: true; checked: number; failed: number; changes: number; new_notices: number; reviewed: number };

export async function run_law_watch_job(deps: LawWatchJobDeps, opts: { force?: boolean } = {}): Promise<LawWatchJobResult> {
  const now = (deps.now ?? (() => new Date()))();
  const states = await deps.load_states();
  if (!opts.force && !watch_due(states, now)) return { ran: false, reason: 'not_due' };
  // 두 나라는 서로 다른 사이트라 함께 확인한다. 한 나라 전체가 실패해도(예외) 다른 나라 결과는 저장한다.
  const [sg, fr] = await Promise.allSettled([
    deps.check_sg(previous_snapshots<LawWatchSnapshot>(states, 'SG')),
    deps.check_fr(previous_snapshots<FrWatchSnapshot>(states, 'FR')),
  ]);
  const keep = (country: 'SG' | 'FR') => Object.fromEntries(states.filter(s => s.country_code === country && s.snapshot).map(s => [s.source_id, s.snapshot as unknown as { checked_at: string }]));
  const failed_all = (country: 'SG' | 'FR', reason: unknown): Run<{ checked_at: string }, LawWatchChange | FrWatchChange> => ({
    snapshots: keep(country),
    changes: [{ source_id: country === 'SG' ? 'sfa_label_guide' : 'eu_1169', label: '근거 자료 전체', kind: 'unreadable', summary: `확인 실행 실패(${reason instanceof Error ? reason.message.slice(0, 200) : '알 수 없는 오류'}) · 다음 날 다시 확인`, sections: [], url: '' } as LawWatchChange],
  });
  const sg_run = sg.status === 'fulfilled' ? sg.value : failed_all('SG', sg.reason);
  const fr_run = fr.status === 'fulfilled' ? fr.value : failed_all('FR', fr.reason);
  const rows = [...state_rows('SG', sg_run.snapshots, now), ...state_rows('FR', fr_run.snapshots, now)];
  // 2026-12-13(유정현 검토 ②): 예전에는 비교 기준을 먼저 저장하고 알림을 나중에 저장해, 알림 저장이 실패하면 다음 실행에서 그 변경을 다시 찾지 못했다.
  //  이제 AI 정리까지 마친 뒤 비교 기준과 알림을 save_run 한 번으로 함께 저장한다.
  const notices: WatchNoticeRow[] = [...notice_rows('SG', sg_run.changes, now, deps.hash), ...notice_rows('FR', fr_run.changes, now, deps.hash)];
  // 발췌가 있는 알림만 AI 정리를 받는다. AI가 실패해도 알림·발췌는 그대로 남긴다(AI 답은 검증 후에만 붙인다).
  let calls = 0;
  for (const [i, row] of notices.entries()) {
    if (!row.review || !deps.ask_review) continue;
    if (calls >= law_review_max_calls) { row.review = { ...row.review, ai_error: '이번 실행의 AI 정리 상한을 넘어 발췌만 남김' }; continue; }
    calls += 1;
    const change = [...sg_run.changes, ...fr_run.changes][i];
    const input: LawReviewInput = { country: row.country_code, source_label: change.label, change_summary: change.summary, excerpts: row.review.excerpts, checks: review_targets(row.country_code === 'FR' ? 'fr' : 'sg') };
    try {
      const { raw, model } = await deps.ask_review(input);
      const ai = verify_law_review(raw, input, { model, created_at: now.toISOString() });
      row.review = { ...row.review, ai, ai_error: ai ? null : 'AI 답 형식이 달라 정리를 쓰지 않음' };
    } catch (e) {
      row.review = { ...row.review, ai_error: `AI 정리 실패(${e instanceof Error ? e.message.slice(0, 120) : '알 수 없는 오류'}) · 발췌로 직접 확인` };
    }
  }
  // 2026-12-13(PR #59 재검토 ②): 예전에는 늦게 끝난 실행이 먼저 저장된 최신 비교 기준을 자기가 읽었던 예전 기준의 결과로 덮어썼다
  //  (실패한 나라는 예전 기록을 그대로 다시 써서 최신 기록이 과거 값으로 돌아갔다). 이제 읽었던 버전을 함께 보내 저장 시점에 다시 확인한다.
  const new_notices = await deps.save_run(with_base_revision(rows, states), notices);
  if (new_notices <= law_watch_save_conflict) return { ran: false, reason: 'superseded' };
  const failed = [...sg_run.changes, ...fr_run.changes].filter(c => c.kind === 'unreadable').length;
  // 이번에 읽기에 성공한 출처 = 마지막 성공 시각이 바뀐 출처(실패한 출처는 지난 시각 그대로)
  const before = new Map(states.map(s => [s.source_id, s.checked_at]));
  const checked = rows.filter(r => r.checked_at && r.checked_at !== before.get(r.source_id)).length;
  return { ran: true, checked, failed, changes: notices.length, new_notices, reviewed: calls };
}
