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
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { compare_snapshot, law_watch_sources } from '../services/law_watch.ts';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { compare_fr_snapshot, fr_watch_sources, with_changed_parts } from '../services/law_watch_fr.ts';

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
  /** 2026-12-13(PR #59 4차 검토 ②): 저장 충돌 뒤 재비교에서 EU 법령의 판본 쌍(이전 판 → 새 판)이 처음 비교와 달라졌을 때, 그 쌍의 이전·이후 발췌를 새로 받는다
   *  (두 판 본문을 공식 사이트에서 받음 — law_watch_fr_core.ts eu_act_excerpts). 없거나 실패하면 발췌 없이 알린다. changed = 본문이 달라진 조·부속서 이름 전체. */
  act_excerpts?: (source_id: string, old_celex: string, new_celex: string) => Promise<{ changed: string[]; list: NonNullable<LawNoticeReviewExcerpts> } | null>;
  now?: () => Date;
};
// 한 번 실행에 AI 정리를 받는 알림 수 상한(개정이 몰려도 호출이 늘지 않게). 넘친 알림은 발췌만 남는다.
export const law_review_max_calls = 6;
export type LawWatchJobResult =
  | { ran: false; reason: 'not_due' }
  // 이 실행이 도는 동안 다른 실행이 먼저 저장했고, 최신 기준과 다시 비교해 보니 이 실행에 더 남길 것이 없음(찾은 변경 없음·같은 내용).
  | { ran: false; reason: 'superseded' }
  // rebased = 저장 충돌 뒤 최신 기준을 다시 읽어 이 실행이 읽은 내용과 재비교해 저장함(2026-12-13 PR #59 3차 검토).
  | { ran: true; checked: number; failed: number; changes: number; new_notices: number; reviewed: number; rebased?: true };
// 저장 충돌 뒤 다시 비교·저장을 시도하는 횟수. 다시 저장하는 사이 또 다른 실행이 끼어들면 한 번 더 한다. 모두 충돌하면 조용히 버리지 않고 오류로 끝낸다.
export const law_watch_conflict_retries = 5;

type LawNoticeReviewExcerpts = FrWatchChange['excerpts'];
type FoundChange = { country: 'SG' | 'FR'; change: LawWatchChange | FrWatchChange };
// 재비교한 변경 가운데 발췌를 새로 받아야 하는 EU 법령 변경(판본 쌍이 처음 비교와 달라짐).
type ExcerptRefetch = { change: LawWatchChange | FrWatchChange; source_id: string; old_celex: string; new_celex: string };
// 변경의 "무엇에서 무엇으로"만 남긴 값: 지문에서 이전 확인 시각을 뺀다. 같은 종류이고 이 값이 같으면 같은 판본·내용 쌍의 변경이다.
const pair_key = (c: LawWatchChange | FrWatchChange) => `${c.kind}|${(c.fingerprint ?? '').replace(/이전 [^|]*/g, '이전')}`;
/** 2026-12-13(PR #59 3차 검토): 저장 충돌 뒤의 재비교. 사이트는 다시 읽지 않는다.
 *  fresh = 이 실행이 이번에 읽는 데 성공한 출처의 행, latest = 방금 다시 읽은 최신 비교 기준, original = 이 실행이 처음(읽었던 기준과) 비교해 찾은 변경.
 *  출처마다 어느 쪽이 더 늦게 읽었는지(checked_at)로 나눈다.
 *   - 최신 기준에 내용이 없음(먼저 저장한 실행이 읽지 못함): 이 실행의 내용을 기준으로 채운다.
 *   - 이 실행이 더 늦게 읽음: 최신 기준 → 이 실행의 내용을 다시 비교해, 다르면 그 변경을 알리고 이 실행의 내용을 새 기준으로 남긴다.
 *   - 이 실행이 더 먼저(또는 같은 때) 읽음: 원문은 "읽었던 기준 → 이 실행의 내용 → 최신 기준" 순서로 바뀐 것이므로 처음 찾은 변경(original)을 그대로 알리고 기준은 최신 그대로 둔다.
 *     (먼저 저장한 실행이 같은 변경을 봤다면 같은 기준·같은 변경이라 알림 키가 같아 DB가 한 번만 남긴다.)
 *  읽는 순서 판단이 실제와 달라도 변경은 빠지지 않는다 — 알림은 어느 쪽이든 남고, 다음 실행이 남은 기준과 원문을 비교한다.
 *  읽기 실패 알림은 다시 남기지 않는다(먼저 저장한 실행의 결과가 최신). rows = 최신 버전 위에 덮어쓸 비교 기준(없으면 알림만 더한다).
 *  2026-12-13(PR #59 4차 검토):
 *   ① checked_at은 그 출처의 자료를 받은 시각이다(law_watch_core.ts·law_watch_fr_core.ts) — 먼저 시작했어도 늦게 받은 쪽이 "더 늦게 읽음"이다.
 *      5차 검토 ①: 여러 번 요청해 읽는 출처는 "무엇이 최신인지"를 알려 준 첫 응답(EU 통합본 목록·SG 출처 페이지·소비법 목차)을 받은 시각이다. 본문·PDF가 늦게 와도 뒤늦은 시각이 붙지 않는다.
 *   ② 다시 비교해 만든 변경이 처음 찾은 변경과 같은 쌍(pair_key — 종류와 이전·이후 내용이 같음)이면 처음에 확보한 발췌(와 EU 첫 실행의 바뀐 곳 이름)를 그대로 쓴다.
 *      EU 법령은 비교 함수가 발췌를 만들지 못한다(본문은 기록에 지문만 있음). 쌍이 달라져 발췌가 없으면 refetch에 넣어, 부르는 쪽이 그 쌍의 본문을 받아 발췌를 만든다. */
export function rebase_run(fresh: WatchStateRow[], latest: WatchStateRow[], original: FoundChange[]): { rows: WatchStateRow[]; changes: FoundChange[]; refetch: ExcerptRefetch[] } {
  const by_id = new Map(latest.map(r => [r.source_id, r]));
  const rows: WatchStateRow[] = [], changes: FoundChange[] = [], refetch: ExcerptRefetch[] = [];
  for (const mine of fresh) {
    if (!mine.snapshot || !mine.checked_at) continue;
    const cur = by_id.get(mine.source_id), prev = cur?.snapshot ?? null;
    const mine_later = !prev || !cur?.checked_at || Date.parse(mine.checked_at) > Date.parse(cur.checked_at);
    if (!mine_later) { changes.push(...original.filter(c => c.change.source_id === mine.source_id && c.change.kind !== 'unreadable')); continue; }
    const sg = law_watch_sources.find((s: { id: string }) => s.id === mine.source_id), fr = fr_watch_sources.find((s: { id: string }) => s.id === mine.source_id);
    const found: (LawWatchChange | FrWatchChange)[] = mine.country_code === 'SG'
      ? (sg ? compare_snapshot(sg, prev as never, mine.snapshot as never) : [])
      : (fr ? compare_fr_snapshot(fr, prev as never, mine.snapshot as never) : []);
    if (prev && !found.length) continue;
    for (const change of found) {
      const first = original.find(o => o.change.source_id === change.source_id && pair_key(o.change) === pair_key(change))?.change;
      if (first?.excerpts?.length && !change.excerpts?.length) change.excerpts = first.excerpts;
      // 처음 비교에서 두 판 본문을 받아 채운 바뀐 곳(과 그에 맞춘 요약)도 같은 쌍이면 그대로 쓴다 — 발췌는 붙는데 요약만 "특정하지 못함"으로 남지 않게(6차 검토)
      if (first && !change.sections.length && first.sections.length) { change.sections = first.sections; change.summary = first.summary; }
      if (!change.excerpts?.length && fr?.kind === 'eu_act' && (change.kind === 'new_version' || change.kind === 'baseline_mismatch')) {
        const old_version = (prev as { version?: string | null } | null)?.version, new_version = (mine.snapshot as { version?: string | null }).version;
        const old_celex = prev ? (old_version ?? fr.celex) : (fr.baseline ?? fr.celex), new_celex = new_version ?? fr.celex;
        if (old_celex !== new_celex) refetch.push({ change, source_id: mine.source_id, old_celex, new_celex });
      }
      changes.push({ country: mine.country_code, change });
    }
    rows.push({ source_id: mine.source_id, country_code: mine.country_code, snapshot: mine.snapshot, checked_at: mine.checked_at, attempted_at: mine.attempted_at });
  }
  return { rows, changes, refetch };
}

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
  //  reuse = 저장 충돌 뒤 재비교 때, 처음에 이미 정리를 받은 알림(같은 출처·종류·같은 발췌)의 정리를 다시 쓴다(AI를 또 부르지 않음).
  let calls = 0;
  const add_reviews = async (list: WatchNoticeRow[], list_changes: (LawWatchChange | FrWatchChange)[], reuse: WatchNoticeRow[]) => {
    for (const [i, row] of list.entries()) {
      if (!row.review || !deps.ask_review) continue;
      const same = reuse.find(r => r.source_id === row.source_id && r.kind === row.kind && r.review && JSON.stringify(r.review.excerpts) === JSON.stringify(row.review!.excerpts));
      if (same) { row.review = same.review; continue; }
      if (calls >= law_review_max_calls) { row.review = { ...row.review, ai_error: '이번 실행의 AI 정리 상한을 넘어 발췌만 남김' }; continue; }
      calls += 1;
      const change = list_changes[i];
      const input: LawReviewInput = { country: row.country_code, source_label: change.label, change_summary: change.summary, excerpts: row.review.excerpts, checks: review_targets(row.country_code === 'FR' ? 'fr' : 'sg') };
      try {
        const { raw, model } = await deps.ask_review(input);
        const ai = verify_law_review(raw, input, { model, created_at: now.toISOString() });
        row.review = { ...row.review, ai, ai_error: ai ? null : 'AI 답 형식이 달라 정리를 쓰지 않음' };
      } catch (e) {
        row.review = { ...row.review, ai_error: `AI 정리 실패(${e instanceof Error ? e.message.slice(0, 120) : '알 수 없는 오류'}) · 발췌로 직접 확인` };
      }
    }
  };
  await add_reviews(notices, [...sg_run.changes, ...fr_run.changes], []);
  const new_notices = await deps.save_run(with_base_revision(rows, states), notices);
  const failed = [...sg_run.changes, ...fr_run.changes].filter(c => c.kind === 'unreadable').length;
  // 이번에 읽기에 성공한 출처 = 마지막 성공 시각이 바뀐 출처(실패한 출처는 지난 시각 그대로)
  //  시각은 값으로 비교한다: DB가 돌려주는 글자 모양(+00:00)과 기록 안의 모양(Z)이 달라도 같은 시각이면 같은 것(2026-12-13 — 글자로 비교하면 실패한 출처도 읽은 것으로 셌다).
  const before = new Map(states.map(s => [s.source_id, s.checked_at ? Date.parse(s.checked_at) : null]));
  const fresh = rows.filter(r => r.checked_at && Date.parse(r.checked_at) !== before.get(r.source_id));
  if (new_notices > law_watch_save_conflict) return { ran: true, checked: fresh.length, failed, changes: notices.length, new_notices, reviewed: calls };
  // 2026-12-13(PR #59 3차 검토): 저장 충돌 = 이 실행이 도는 동안 다른 실행이 먼저 저장함. 예전(재검토 ②)에는 여기서 이 실행의 결과를 통째로 버려,
  //  먼저 저장한 실행이 "변경 없음(A)"을 봤고 이 실행만 변경(B)을 본 경우 B 알림이 사라졌다(다음 정기 확인 전에 원문이 A로 돌아오면 끝내 남지 않음).
  //  이제 최신 기준을 다시 읽어 이 실행이 읽은 내용과 재비교하고(rebase_run), 이 실행만 본 변경의 알림과 비교 기준을 최신 버전 위에 다시 저장한다.
  for (let attempt = 0; attempt < law_watch_conflict_retries; attempt += 1) {
    const latest = await deps.load_states();
    const again = rebase_run(fresh, latest, [...sg_run.changes.map(change => ({ country: 'SG' as const, change })), ...fr_run.changes.map(change => ({ country: 'FR' as const, change }))]);
    if (!again.rows.length && !again.changes.length) return { ran: false, reason: 'superseded' };
    // 판본 쌍이 달라진 EU 법령 변경은 그 쌍의 발췌를 새로 받는다(받지 못하면 발췌 없이 알림 — 처음 비교 때와 같은 규칙).
    for (const r of again.refetch) {
      const got = deps.act_excerpts ? await deps.act_excerpts(r.source_id, r.old_celex, r.new_celex).catch(() => null) : null;
      if (got?.list.length) r.change.excerpts = got.list;
      if (got) with_changed_parts(r.change, got.changed);
    }
    const again_changes = again.changes.map(c => c.change);
    const again_notices: WatchNoticeRow[] = again.changes.flatMap(c => notice_rows(c.country, [c.change], now, deps.hash));
    await add_reviews(again_notices, again_changes, notices);
    const saved = await deps.save_run(with_base_revision(again.rows, latest), again_notices);
    if (saved > law_watch_save_conflict) return { ran: true, checked: fresh.length, failed, changes: again_notices.length, new_notices: saved, reviewed: calls, rebased: true };
  }
  throw new Error('label_law_watch_conflict');
}
