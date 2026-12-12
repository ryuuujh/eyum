// 2026-12-12 최유진: FR 라벨 근거 자료 월 1회 자동 확인의 실행 부분(services/law_watch_fr.ts의 계산을 실제 자료에 적용).
// 요청은 밖에서 넣는다(deps) — 시험은 가짜 응답으로, 서버는 law_watch_server.ts가 실제 요청·Légifrance 토큰·SHA-256을 넣는다.
// - 출처 하나가 실패해도 나머지는 계속 본다. 실패한 출처는 이전 기록을 그대로 두고 'unreadable' 알림을 낸다(다음 실행에 다시 본다).
// - EU 법령은 SPARQL 한 번으로 7개의 최신 통합본을 받고, 통합본이 바뀐 법령(또는 첫 실행)만 Cellar 본문을 받는다.
// - Légifrance 키가 없으면(deps.legifrance 없음) 그 출처만 'unreadable'(키 없음)로 둔다.
// - 저장·월 1회 실행·알림 전달은 하지 않는다(DB·개발환경 담당 협의 후, 미정). 결과(snapshots·changes)를 돌려줄 뿐이다.
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시(law_watch_core.ts와 같은 방식)
import { act_parts, cellar_url, compare_fr_snapshot, ec_guidance_items, fr_watch_sources, fr_watch_sparql_url, legifrance_article_key, legifrance_consumer_code, legifrance_targets, parse_sparql_latest, sparql_latest_query } from '../services/law_watch_fr.ts';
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

export async function run_fr_law_watch(prev: Partial<Record<FrWatchSourceId, FrWatchSnapshot>>, deps: FrWatchDeps, sources: FrWatchSource[] = fr_watch_sources): Promise<FrWatchRun> {
  const now = deps.now?.() ?? new Date(), at = now.toISOString();
  const snapshots: FrWatchRun['snapshots'] = { ...prev };
  const changes: FrWatchChange[] = [];
  const keep = (s: FrWatchSource, next: FrWatchSnapshot) => { changes.push(...compare_fr_snapshot(s, prev[s.id] ?? null, next)); snapshots[s.id] = next; };
  const empty = (s: FrWatchSource): FrWatchSnapshot => ({ source_id: s.id, checked_at: at, version: null, parts: {}, items: [] });

  // ① EU 법령: SPARQL 한 번 → 통합본이 바뀐 법령만 Cellar 본문
  const acts = sources.filter(s => s.kind === 'eu_act') as Array<Extract<FrWatchSource, { kind: 'eu_act' }>>;
  if (acts.length) {
    let latest: Record<string, string | null> | null = null;
    try {
      const bases = acts.map(a => a.celex);
      latest = parse_sparql_latest(await deps.fetch_json(`${fr_watch_sparql_url}?query=${encodeURIComponent(sparql_latest_query(bases))}`, { Accept: 'application/sparql-results+json' }), bases);
    } catch (error) { for (const a of acts) changes.push(unreadable(a, error)); }
    if (latest) for (const a of acts) {
      try {
        const version = latest[a.celex], before = prev[a.id];
        if (before && before.version === version) { snapshots[a.id] = { ...before, checked_at: at }; continue; }
        // 2026-12-12 실제 실행: 828/2014 통합본(02014R0828-20140731)은 SPARQL에 있지만 Cellar 본문이 404 → 원문 본문으로 비교한다.
        const headers = { Accept: 'application/xhtml+xml, text/html', 'Accept-Language': 'fra' };
        const html = version ? await deps.fetch_text(cellar_url(version), headers).catch(() => deps.fetch_text(cellar_url(a.celex), headers)) : await deps.fetch_text(cellar_url(a.celex), headers);
        const parts = act_parts(html);
        if (!Object.keys(parts).length) throw new Error('Cellar 본문에서 조·부속서를 찾지 못함');
        keep(a, { ...empty(a), version, parts: Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, deps.hash(v)])) });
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
        const parts: Record<string, string> = {};
        for (const t of legifrance_targets(toc)) {
          const a = legifrance_article_key(await deps.legifrance('/consult/getArticle', { id: t.id }));
          parts[a.num] = `${a.id}|${a.date}|${a.etat}|${deps.hash(a.text)}`;
        }
        keep(s, { ...empty(s), parts });
      }
    } catch (error) { changes.push(unreadable(s, error)); }
  }
  return { snapshots, changes };
}
