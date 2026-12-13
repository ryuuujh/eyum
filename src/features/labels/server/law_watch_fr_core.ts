// 2026-12-12 최유진: FR 라벨 근거 자료 월 1회 자동 확인의 실행 부분(services/law_watch_fr.ts의 계산을 실제 자료에 적용).
// 요청은 밖에서 넣는다(deps) — 시험은 가짜 응답으로, 서버는 law_watch_server.ts가 실제 요청·Légifrance 토큰·SHA-256을 넣는다.
// - 출처 하나가 실패해도 나머지는 계속 본다. 실패한 출처는 이전 기록을 그대로 두고 'unreadable' 알림을 낸다(다음 실행에 다시 본다).
// - EU 법령은 SPARQL 한 번으로 7개의 최신 통합본을 받고, 통합본이 바뀐 법령(또는 첫 실행)만 Cellar 본문을 받는다.
// - Légifrance 키가 없으면(deps.legifrance 없음) 그 출처만 'unreadable'(키 없음)로 둔다.
// - 저장·월 1회 실행·알림 전달은 하지 않는다(DB·개발환경 담당 협의 후, 미정). 결과(snapshots·changes)를 돌려줄 뿐이다.
// - 2026-12-13(feature_spec §124): EU 법령이 바뀌었다고 알릴 때 이전 판(지난 기록의 판, 첫 실행이면 라벨 규칙 대조 판) 본문도 받아 바뀐 조·부속서의 이전·이후 발췌를 붙인다.
//   [확인] 근거가 인용한 조·부속서를 먼저 고른다. 이전 판을 받지 못하면 발췌 없이 알린다. 소비법은 조항 본문을 기록에 남겨 다음 변경 때 발췌한다.
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시(law_watch_core.ts와 같은 방식)
import { act_parts, cellar_url, compare_fr_snapshot, with_changed_parts, ec_guidance_items, fr_watch_sources, fr_watch_sparql_url, legifrance_article_key, legifrance_consumer_code, legifrance_extra_articles, legifrance_targets, parse_sparql_latest, part_name, part_order, sparql_latest_query } from '../services/law_watch_fr.ts';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { act_number, cited_parts, excerpt_pair, pick_excerpts, review_targets } from '../services/law_change_review.ts';
import type { ChangeExcerpt } from '../services/law_change_review';
import type { FrWatchChange, FrWatchSnapshot, FrWatchSource, FrWatchSourceId } from '../services/law_watch_fr';

export type FrWatchDeps = {
  fetch_text: (url: string, headers?: Record<string, string>) => Promise<string>;
  fetch_json: (url: string, headers?: Record<string, string>) => Promise<unknown>;
  legifrance?: (path: string, body: unknown) => Promise<unknown>;
  hash: (text: string) => string;
  now?: () => Date;
};
export type FrWatchRun = { snapshots: Partial<Record<FrWatchSourceId, FrWatchSnapshot>>; changes: FrWatchChange[] };

const unreadable = (s: FrWatchSource, error: unknown): FrWatchChange => ({ source_id: s.id, label: s.label, kind: 'unreadable', sections: [], url: s.url,
  summary: `자동 확인 실패: ${error instanceof Error ? error.message : '알 수 없는 오류'} · 링크를 직접 열어 확인` });

// 통합본이 있는 것으로 아는 판: 지난 기록의 판, 기록이 없으면(첫 실행) 라벨 규칙 대조 판. 없으면 null(원문만 있는 법령).
const known_version = (a: Extract<FrWatchSource, { kind: 'eu_act' }>, before: FrWatchSnapshot | undefined): string | null => (before ? before.version : a.baseline) ?? null;
export const sparql_missing_note = (known: string) => `최신 통합본 목록에 이 법령이 없음(알고 있는 판 ${known}) — 목록 응답에서 빠진 것으로 보고 기록을 그대로 둠`;
export const sparql_empty_note = '최신 통합본 목록이 비어 있음 — 목록 응답을 믿을 수 없어 기록을 그대로 둠';

export async function run_fr_law_watch(prev: Partial<Record<FrWatchSourceId, FrWatchSnapshot>>, deps: FrWatchDeps, sources: FrWatchSource[] = fr_watch_sources): Promise<FrWatchRun> {
  const now = deps.now?.() ?? new Date(), at = now.toISOString();
  const snapshots: FrWatchRun['snapshots'] = { ...prev };
  const changes: FrWatchChange[] = [];
  const keep = (s: FrWatchSource, next: FrWatchSnapshot) => { changes.push(...compare_fr_snapshot(s, prev[s.id] ?? null, next)); snapshots[s.id] = next; };
  // 2026-12-13(PR #59 4차 검토 ①): checked_at = 그 출처의 자료를 받은 시각(예전: 실행을 시작한 시각 at). 한 번 요청하는 출처는 empty()를 자료를 받은 뒤에 부른다(여러 번 요청하는 출처는 아래 5차 ①).
  //  동시에 돈 두 실행 중 어느 쪽 자료가 더 최신인지는 받은 순서로 가린다(law_watch_job.ts rebase_run).
  const stamp = () => (deps.now?.() ?? new Date()).toISOString();
  const empty = (s: FrWatchSource): FrWatchSnapshot => ({ source_id: s.id, checked_at: stamp(), version: null, parts: {}, items: [] });
  // 2026-12-13(PR #59 5차 검토 ①): 여러 번 요청해 읽는 출처의 checked_at = "무엇이 최신인지"를 알려 준 첫 응답을 받은 시각.
  //  EU 법령은 최신 통합본 목록(SPARQL) 응답, 소비법은 목차 응답. 예전에는 본문까지 다 받은 뒤의 시각이라, 목록에서 B를 먼저 봤어도
  //  다른 법령의 본문 요청이 늦어지면 B에 뒤늦은 시각이 붙어, 그사이 다른 실행이 저장한 더 최신 C를 덮어썼다.
  //  본문은 목록이 알려 준 판(번호)으로 받으므로 늦게 받아도 내용은 목록을 받은 때의 것이다.

  // ① EU 법령: SPARQL 한 번 → 통합본이 바뀐 법령만 Cellar 본문
  const acts = sources.filter(s => s.kind === 'eu_act') as Array<Extract<FrWatchSource, { kind: 'eu_act' }>>;
  if (acts.length) {
    let latest: Record<string, string | null> | null = null;
    try {
      const bases = acts.map(a => a.celex);
      latest = parse_sparql_latest(await deps.fetch_json(`${fr_watch_sparql_url}?query=${encodeURIComponent(sparql_latest_query(bases))}`, { Accept: 'application/sparql-results+json' }), bases);
      // 2026-12-13(PR #59 7차 검토 ①): 통합본이 있는 것으로 아는 법령이 있는데 목록에 통합본이 하나도 없으면(빈 목록) 응답 전체를 믿지 않는다 — EU 법령 모두 읽기 실패.
      if (acts.some(a => known_version(a, prev[a.id]) !== null) && Object.values(latest).every(v => v === null)) throw new Error(sparql_empty_note);
    } catch (error) { latest = null; for (const a of acts) changes.push(unreadable(a, error)); }
    const seen = stamp();   // 최신 통합본 목록을 받은 시각 — 이 실행의 모든 EU 법령 기록에 같은 시각을 쓴다
    if (latest) for (const a of acts) {
      try {
        const version = latest[a.celex], before = prev[a.id];
        // 2026-12-13(PR #59 7차 검토 ①): 목록에 이 법령 줄이 없다고(version null) 통합본이 없어진 것이 아니다 — 통합본은 생기면 없어지지 않는다.
        //  지난 기록(첫 실행이면 라벨 규칙 대조 판)에 판이 있었는데 이번 목록에 없으면 응답에서 그 줄이 빠진 것으로 보고 읽기 실패로 둔다(기록은 그대로, 다음 실행에 다시 본다).
        //  예전에는 판을 null(원문)로 받아들여 원법 본문을 받고 "새 통합본 원문 · 바뀐 곳: …" 알림과 원법 문구 발췌를 남겼고, 다음 실행에 목록이 돌아오면 같은 알림이 한 번 더 생겼다.
        const known = known_version(a, before);
        if (version === null && known !== null) throw new Error(sparql_missing_note(known));
        if (before && before.version === version) { snapshots[a.id] = { ...before, checked_at: seen }; continue; }
        // 2026-12-12 실제 실행: 828/2014 통합본(02014R0828-20140731)은 SPARQL에 있지만 Cellar 본문이 404 → 원문 본문으로 비교한다.
        // 2026-12-13(PR #59 5차 검토 ②): 그렇게 대신 받은 원문(원법) 본문은 요청한 판의 본문이 아니다. 기록에 body_missing으로 표시하고,
        //  그 본문으로는 발췌·AI 정리를 만들지 않으며 바뀐 조·부속서도 적지 않는다(판이 바뀌었다는 알림만 — compare_fr_snapshot).
        const headers = { Accept: 'application/xhtml+xml, text/html', 'Accept-Language': 'fra' };
        // 2026-12-13(PR #59 6차 검토 ①): 새 판 본문과 원법 본문을 모두 받지 못해도(또는 받은 본문에서 조·부속서를 찾지 못해도) 판이 바뀐 것은
        //  목록(SPARQL)으로 이미 확인된 사실이다. 예전에는 여기서 예외로 빠져 "읽기 실패" 알림만 남고 기록은 이전 판 그대로여서,
        //  다음 확인 전에 목록이 이전 판으로 돌아오면 그 변경은 끝내 알림으로 남지 않았다. 이제 본문 없이(body_missing, parts 비움) 판본 변경을 알리고 기록을 새 판으로 넘긴다.
        //  알릴 변경이 없는 경우(첫 실행인데 최신 판이 대조 판과 같음)는 전처럼 읽기 실패로 두어 다음 실행이 본문을 다시 받는다.
        let exact = true, parts: Record<string, string> | null = null, body_error: unknown = null;
        try {
          const html = version ? await deps.fetch_text(cellar_url(version), headers).catch(() => { exact = false; return deps.fetch_text(cellar_url(a.celex), headers); }) : await deps.fetch_text(cellar_url(a.celex), headers);
          const got = act_parts(html);
          if (!Object.keys(got).length) throw new Error('Cellar 본문에서 조·부속서를 찾지 못함');
          parts = got;
        } catch (error) { body_error = error; exact = false; }
        const next: FrWatchSnapshot = { source_id: a.id, checked_at: seen, version, parts: parts ? Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, deps.hash(v)])) : {}, items: [], ...(exact ? {} : { body_missing: true }) };
        const found = compare_fr_snapshot(a, before ?? null, next);
        if (!parts && !found.length) throw body_error;
        if (found.length) {
          // 이전 판: 지난 기록의 판(통합본이 없었으면 원문), 첫 실행이면 라벨 규칙 대조 판(없으면 원문)
          const old_celex = before ? (before.version ?? a.celex) : (a.baseline ?? a.celex);
          const excerpts = exact && parts && old_celex !== (version ?? a.celex) ? await act_excerpts(a, old_celex, parts, headers, deps).catch(() => null) : null;
          for (const c of found) {
            if (excerpts?.list.length) c.excerpts = excerpts.list;
            // 두 판 본문을 실제로 받았을 때만 바뀐 곳을 채운다(본문 없는 지난 기록과의 비교였어도 이번에 두 판을 받았으면 적는다)
            if (excerpts) with_changed_parts(c, excerpts.changed);
          }
        }
        changes.push(...found);
        snapshots[a.id] = next;
      } catch (error) { changes.push(unreadable(a, error)); }
    }
  }

  for (const s of sources) {
    if (s.kind === 'eu_act') continue;
    try {
      if (s.kind === 'ec_guidance') {
        const items = ec_guidance_items(await deps.fetch_text(s.url));
        if (!items.length) throw new Error('안내 문서 링크를 찾지 못함(페이지 구성 변경 가능)');
        keep(s, { ...empty(s), items });
      } else {
        if (!deps.legifrance) throw new Error('Légifrance API 키 없음(LEGIFRANCE_CLIENT_ID·LEGIFRANCE_CLIENT_SECRET)');
        const toc = await deps.legifrance('/consult/code/tableMatieres', { textId: legifrance_consumer_code, date: at.slice(0, 10), nature: 'CODE' });
        const toc_seen = stamp();   // 목차(조항의 판 id)를 받은 시각 — 조항 본문은 그 id로 받는다
        const parts: Record<string, string> = {}, texts: Record<string, string> = {};
        const targets = legifrance_targets(toc);
        // 2026-12-13(PR #59 7차 검토 ①과 같은 문제): 목차에서 제2절 조항이 통째로 빠지면(따로 보는 조항만 남음) 조항이 모두 폐지된 것이 아니라 목차 응답이 덜 온 것으로 본다 — 읽기 실패, 기록 유지.
        //  그대로 받으면 "R412-2(삭제·폐지) …" 알림이 남고 다음 실행에 "(새 조항)" 알림이 한 번 더 생긴다.
        if (!targets.some(t => !legifrance_extra_articles.includes(t.num))) throw new Error('목차의 제2절에 조항이 하나도 없음(목차 응답 누락 가능)');
        for (const t of targets) {
          const a = legifrance_article_key(await deps.legifrance('/consult/getArticle', { id: t.id }));
          parts[a.num] = `${a.id}|${a.date}|${a.etat}|${deps.hash(a.text)}`;
          texts[a.num] = a.text;
        }
        keep(s, { ...empty(s), checked_at: toc_seen, parts, texts });
      }
    } catch (error) { changes.push(unreadable(s, error)); }
  }
  return { snapshots, changes };
}

/** 2026-12-13(PR #59 4차 검토 ②): EU 법령 한 건의 판본 쌍(이전 판 → 새 판) 발췌를 따로 만든다 — 저장 충돌 뒤 재비교에서 판본 쌍이 처음 비교와 달라졌을 때 쓴다.
 *  두 판 본문을 Cellar에서 받는다. 목록에 없는 출처·같은 판이면 null.
 *  2026-12-13(PR #59 5차 검토 ②): 요청한 새 판 본문을 받지 못하면 null(발췌 없음) — 예전에는 원문(원법) 본문으로 대신해, 그 본문이 새 판의 "변경 후" 발췌로 들어갔다. */
export async function eu_act_excerpts(source_id: string, old_celex: string, new_celex: string, deps: Pick<FrWatchDeps, 'fetch_text' | 'hash'>, sources: FrWatchSource[] = fr_watch_sources): Promise<{ changed: string[]; list: ChangeExcerpt[] } | null> {
  const a = sources.find(s => s.id === source_id);
  if (!a || a.kind !== 'eu_act' || old_celex === new_celex) return null;
  const headers = { Accept: 'application/xhtml+xml, text/html', 'Accept-Language': 'fra' };
  const html = await deps.fetch_text(cellar_url(new_celex), headers).catch(() => null);
  if (html === null) return null;
  const parts = act_parts(html);
  if (!Object.keys(parts).length) throw new Error('Cellar 본문에서 조·부속서를 찾지 못함');
  return act_excerpts(a, old_celex, parts, headers, deps);
}

// 이전 판 본문을 받아 바뀐 조·부속서의 발췌를 만든다. changed = 본문이 달라진 곳 전체(이름), list = 고른 발췌(최대 6곳).
async function act_excerpts(a: Extract<FrWatchSource, { kind: 'eu_act' }>, old_celex: string, parts: Record<string, string>, headers: Record<string, string>, deps: Pick<FrWatchDeps, 'fetch_text'>): Promise<{ changed: string[]; list: ChangeExcerpt[] }> {
  const old = act_parts(await deps.fetch_text(cellar_url(old_celex), headers));
  if (!Object.keys(old).length) throw new Error('이전 판 본문에서 조·부속서를 찾지 못함');
  const keys = [...new Set([...Object.keys(old), ...Object.keys(parts)])].sort(part_order);
  const all = keys.flatMap(k => { const e = excerpt_pair(old[k] ?? '', parts[k] ?? '', k, part_name(k)); return e ? [e] : []; });
  const no = act_number(a.label);
  const cited = (no && cited_parts(review_targets('fr')).acts.get(no)) || new Set<string>();
  return { changed: all.map(e => e.name), list: pick_excerpts(all, cited) };
}
