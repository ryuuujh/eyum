// 12/10 박진혁: 라벨 법령 변경 후보 조회 (GET /api/labels/law_check?country=fr|sg) — 공식 출처 읽기 전용 조회.
//  - 로그인한 혜윰 팀원만 호출할 수 있다(제품 읽기와 같은 기준: require_product_reader). 로컬 DB 모드에서는 제품 읽기와 같이 확인 없이 통과한다.
//  - 저장소는 서버 프로세스 메모리(로컬 검증용)다. 팀 DB에 쓰지 않는다. 한계: 서버를 다시 시작하거나 서버리스 인스턴스가 바뀌면 호출 제한(24시간 간격)·기준 버전이 초기화되어 다시 조회한다.
//    인스턴스가 여러 개면 각자 조회한다. 같은 국가의 동시 요청은 한 번의 조회를 공유(단일 비행)해 중복 호출을 막는다.
//  - EUR-Lex SPARQL·SFA RSS 3종·SSO는 공개 주소 조회(차단 우회 없음). Légifrance는 인증 설정(환경변수 이름만 확인)이 없으면 조회하지 않는다(값은 읽지도 출력하지도 않음).
//  - 응답은 "변경 후보·승인 상태·공식 링크"이며 법령 개정 확정·적합성 판정이 아니다. 승인 기록이 저장되지 않으므로 이 경로로는 fresh가 되지 않는다.
import { ProductReadBlocked, product_read_error_message, product_read_status, require_product_reader } from '@/features/products/data';
import { check_sources, law_sources, law_status, memory_law_store, type CheckStatus, type Fetcher, type LawCountry } from '@/features/labels/services/law_monitor';
import { evidence_revision } from '@/features/labels/services/regulatory_evidence';

export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'no-store' };
const store = memory_law_store();
const last_outcomes: Record<string, { status: CheckStatus; detail: string }> = {};
const inflight = new Map<string, Promise<void>>();

const fetcher: Fetcher = async (url, source) => {
  if (source.kind === 'fr_search') {
    // Flask 개발본·LEGIFRANCE_API_TEST는 PISTE Sandbox 검색만 사용했다(운영 API 아님). 인증 설정이 없으면 조회하지 않는다.
    if (!process.env.LEGIFRANCE_CLIENT_ID || !process.env.LEGIFRANCE_CLIENT_SECRET) return { ok: false, status: null, error: 'Légifrance 인증 미설정' };
    return { ok: false, status: null, error: 'Légifrance 인증 조회 미연결(Sandbox 전용 흐름 미이식)' };
  }
  try {
    const r = await fetch(url, { headers: { 'User-Agent': 'label-law-check/1.0 (read-only)', Accept: '*/*' }, signal: AbortSignal.timeout(30000), redirect: 'follow' });
    if (!r.ok) {
      const retry = Number(r.headers.get('retry-after'));
      return { ok: false, status: r.status, error: `HTTP ${r.status}`, ...(r.status === 429 && Number.isFinite(retry) && retry > 0 ? { retry_after_ms: retry * 1000 } : {}) };
    }
    return { ok: true, status: r.status, text: await r.text() };
  } catch (e) { return { ok: false, status: null, error: e instanceof Error ? e.name : 'error' }; }
};

async function refresh(country: LawCountry) {
  const sources = law_sources.filter(s => s.countries.includes(country));
  for (const o of await check_sources(fetcher, store, new Date(), { sources })) if (o.status !== 'skipped') last_outcomes[o.source_id] = { status: o.status, detail: o.detail };
}

export async function GET(request: Request) {
  // 12/10: 팀 협의 전 보류 — 서버 환경변수로 켜지 않으면 외부 조회를 하지 않는다(코드는 보존).
  if (process.env.LABELS_LAW_CHECK_ENABLED !== 'true') return Response.json({ status: 'disabled', message: '법령 자동 조회는 팀 협의 전까지 꺼져 있어요.' }, { status: 503, headers });
  try { await require_product_reader(); }
  catch (e) {
    const status = product_read_status(e);
    return Response.json({ status: e instanceof ProductReadBlocked ? (e.kind === 'login' ? 'login_required' : e.kind === 'member' ? 'member_required' : 'auth_unavailable') : 'unavailable', message: product_read_error_message(e) }, { status, headers });
  }
  const country = new URL(request.url).searchParams.get('country');
  if (country !== 'fr' && country !== 'sg') return Response.json({ status: 'bad_request', message: '수출국 값이 맞지 않아요.' }, { status: 400, headers });
  let run = inflight.get(country);
  if (!run) { run = refresh(country).finally(() => inflight.delete(country)); inflight.set(country, run); }
  await run;
  const now = new Date();
  const records = store.all();
  const status = law_status(country, records, now, { current_rules_revision: evidence_revision });
  return Response.json({
    mode: 'live_read_only_memory_store',   // 실제 공식 출처 읽기 전용 조회 + 서버 메모리 저장소(DB 아님)
    country, checked_at: now.toISOString(), rules_revision: evidence_revision, fresh: status.fresh, blockers: status.blockers, candidates: status.candidates,
    sources: law_sources.filter(s => s.countries.includes(country)).map(s => {
      const r = records.find(x => x.source_id === s.id), last = last_outcomes[s.id];
      return { id: s.id, label: s.label, url: s.url, kind: s.kind, version_key: r?.version_key ?? null, item_count: r?.items.length ?? 0, checked_at: r?.checked_at ?? null, approved: Boolean(r?.approved), error: r?.last_error ?? null, state: r?.last_error ? 'failed' : last?.status === 'changed' || last?.status === 'unchanged' || last?.status === 'first_seen' ? last.status : 'not_checked' };
    }),
  }, { headers });
}
