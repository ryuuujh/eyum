// 12/10 법령 변경 후보 감지(독립형 Flask V3F2 services/law_monitor.py·monitor_legacy의 조회·비교·호출 제한 개념을 이식).
//  - 순수 로직: 네트워크(fetcher)·저장소(store)·시계(now)는 밖에서 주입한다. DB·스케줄러·비밀 환경변수는 이 파일에 없다(Légifrance 인증은 주입하는 fetcher 쪽 책임).
//  - "버전 키"가 바뀔 때만 변경 후보로 본다. 홈페이지·본문의 사소한 변화는 법령 개정으로 판정하지 않는다(버전 키를 못 읽으면 실패 처리).
//      · EU: Publications Office SPARQL로 02011R1169-YYYYMMDD 통합본 중 최신 날짜 탐색(Flask eurlex.get_latest_version). 고정 통합본 URL을 쓰지 않는다.
//      · FR: Légifrance 검색 API(Flask refresh_fr)에서 식품·표시 관련 항목 식별자 집합. 후보 탐색용이며 개정 확정이 아니다.
//      · SG: SFA RSS 3종(circulars·newsroom·food_alerts)의 표시(label) 관련 항목 집합 + SSO 식품규정 "as at" 날짜.
//  - 처리 단계를 나눈다: 조회 성공(first_seen) ≠ 후보 확인(resolve_candidate) ≠ 생성 규칙 반영(mark_rules_applied) ≠ 법령 버전 승인(approve_version).
//    승인된 버전·승인 시 생성 규칙 버전이 현재와 같을 때만 law_status가 fresh다. 최초 조회·조회 성공만으로는 승인되지 않는다.

export type LawCountry = 'fr' | 'sg';
export type SourceKind = 'eu_celex' | 'sfa_rss' | 'sso_asat' | 'fr_search' | 'manual';
export type LawSource = {
  id: string; label: string; countries: LawCountry[]; kind: SourceKind;
  url: string;                 // 사람이 열어 확인하는 공식 원문 링크
  fetch_urls: string[];        // 자동 조회 주소(manual은 비어 있음)
  celex_prefix?: string;       // eu_celex: 통합본 CELEX 접두어
  note: string;
};
const sparql_endpoint = 'https://publications.europa.eu/webapi/rdf/sparql';
const sparql_url = (prefix: string) => `${sparql_endpoint}?format=${encodeURIComponent('application/sparql-results+json')}&query=${encodeURIComponent(
  `PREFIX cdm: <http://publications.europa.eu/ontology/cdm#> SELECT DISTINCT ?celex WHERE { ?work cdm:resource_legal_id_celex ?celex . FILTER(STRSTARTS(STR(?celex), "${prefix}-")) } LIMIT 200`)}`;
export const law_sources: readonly LawSource[] = [
  { id: 'eu_1169_2011', label: 'EU 식품정보제공규정 1169/2011', countries: ['fr'], kind: 'eu_celex', celex_prefix: '02011R1169', url: 'https://eur-lex.europa.eu/eli/reg/2011/1169/oj/eng', fetch_urls: [sparql_url('02011R1169')], note: '최신 통합본 탐색' },
  { id: 'eu_lot_2011_91', label: 'EU 로트 표시 지침 2011/91/EU', countries: ['fr'], kind: 'eu_celex', celex_prefix: '02011L0091', url: 'https://eur-lex.europa.eu/eli/dir/2011/91/oj/eng', fetch_urls: [sparql_url('02011L0091')], note: '통합본 없으면 원문 기준' },
  { id: 'fr_legifrance', label: '프랑스 Légifrance(식품 표시 후보)', countries: ['fr'], kind: 'fr_search', url: 'https://www.legifrance.gouv.fr/', fetch_urls: ['https://sandbox-api.piste.gouv.fr/dila/legifrance/lf-engine-app/search'], note: '검색 API(인증은 fetcher 담당) · 후보 탐색용' },
  { id: 'sg_sfa_rss', label: '싱가포르 SFA 공지(RSS 3종)', countries: ['sg'], kind: 'sfa_rss', url: 'https://www.sfa.gov.sg/regulatory-standards-frameworks-guidelines/food-labelling-packaging-guidelines/labelling-requirements-for-food', fetch_urls: ['https://www.sfa.gov.sg/rss/annual-listing-circulars', 'https://www.sfa.gov.sg/rss/newsroom', 'https://www.sfa.gov.sg/rss/annual-listing-food-alerts'], note: '표시 관련 공지만 후보' },
  { id: 'sg_sso_food_regulations', label: '싱가포르 식품규정(SSO)', countries: ['sg'], kind: 'sso_asat', url: 'https://sso.agc.gov.sg/SL/SFA1973-RG1', fetch_urls: ['https://sso.agc.gov.sg/SL/SFA1973-RG1'], note: '"as at" 날짜 비교 · 접근 차단 시 직접 확인' },
];

export const day_ms = 24 * 60 * 60 * 1000;
export const manual_valid_ms = 30 * day_ms;
export type FetchResult = { ok: true; status: number; text: string } | { ok: false; status: number | null; error: string; retry_after_ms?: number };
export type Fetcher = (url: string, source: LawSource) => Promise<FetchResult>;

export type ItemRef = { id: string; title: string; link: string | null };
export type Candidate = {
  detected_at: string; changed_items: ItemRef[];   // 새로 나타난 표시 관련 항목(공식 직접 링크 보존). 버전 키만 바뀐 출처(EU·SSO)는 빈 목록
  previous_version_key: string | null; version_key: string;
  decision: 'no_rule_change' | 'rule_change_needed' | null;   // 후보 확인 결과
  reviewed_by: string | null; reviewed_at: string | null;
  applied_rules_revision: string | null; applied_at: string | null;   // 생성 규칙 반영 기록(rule_change_needed일 때)
};
export type Approval = { version_key: string; rules_revision: string; approved_by: string; approved_at: string };
export type LawRecord = {
  source_id: string; items: ItemRef[]; section_digests?: Record<string, string>; version_key: string | null; checked_at: string | null; attempted_at: string | null; last_error: string | null; retry_not_before: string | null;
  candidate: Candidate | null; approved: Approval | null;
};
export interface LawStore { get(id: string): Promise<LawRecord | null>; put(record: LawRecord): Promise<void>; }
export function memory_law_store(seed: LawRecord[] = []): LawStore & { all(): LawRecord[] } {
  const map = new Map(seed.map(r => [r.source_id, structuredClone(r)]));
  return { async get(id) { const r = map.get(id); return r ? structuredClone(r) : null; }, async put(r) { map.set(r.source_id, structuredClone(r)); }, all: () => [...map.values()].map(r => structuredClone(r)) };
}
const empty = (source_id: string): LawRecord => ({ source_id, items: [], version_key: null, checked_at: null, attempted_at: null, last_error: null, retry_not_before: null, candidate: null, approved: null });

export async function sha256_hex(text: string): Promise<string> {
  const hash = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(hash)].map(b => b.toString(16).padStart(2, '0')).join('');
}
const strip_tags = (s: string) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
const month_index: Record<string, string> = { jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06', jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12' };

// ── 버전 키 추출(순수). 읽지 못하면 null → 조회 실패로 처리(변경으로 오판하지 않음). ──
// EU: SPARQL JSON의 celex 값 중 최신 날짜. 통합본이 하나도 없으면(JSON은 정상) 'base' = 원문 그대로.
export function eu_latest_version(text: string, prefix: string): string | null {
  let data: unknown; try { data = JSON.parse(text); } catch { return null; }
  const bindings = (data as { results?: { bindings?: unknown } })?.results?.bindings;
  if (!Array.isArray(bindings)) return null;
  const dates: string[] = [];
  for (const b of bindings) {
    const celex = (b as { celex?: { value?: unknown } })?.celex?.value;
    const m = typeof celex === 'string' ? celex.match(new RegExp(`^${prefix}-(\\d{4})(\\d{2})(\\d{2})$`)) : null;
    if (!m) continue;
    const d = `${m[1]}-${m[2]}-${m[3]}`;
    if (!Number.isNaN(Date.parse(d)) && new Date(d).toISOString().startsWith(d)) dates.push(d);
  }
  return dates.length ? dates.sort().at(-1)! : 'base';
}
export type FeedItem = { id: string; title: string; link: string | null; relevant: boolean };
export function parse_feed_items(xml: string): FeedItem[] | null {
  if (!/<(rss|feed|rdf:RDF)[\s>]/i.test(xml)) return null;
  const items: FeedItem[] = [];
  for (const m of xml.matchAll(/<item[\s>][\s\S]*?<\/item>/gi)) {
    const part = m[0], tag = (t: string) => strip_tags(part.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`, 'i'))?.[1] ?? '');
    const title = tag('title'), id = tag('guid') || tag('link') || title;
    if (!id) continue;
    const link = tag('link');
    items.push({ id, title, link: /^https?:\/\//.test(link) ? link : null, relevant: /\blabel(?:l)?ing\b|\blabels?\b/i.test(`${title} ${tag('description')}`) });
  }
  return items;
}
// SFA: 표시(label) 관련 공지 식별자 집합의 요약. 새 표시 관련 공지가 생길 때만 키가 바뀐다(다른 공지·홈페이지 변화는 무시).
export async function sfa_rss_version(texts: string[]): Promise<string | null> {
  const ids: string[] = [];
  for (const t of texts) { const items = parse_feed_items(t); if (!items) return null; ids.push(...items.filter(i => i.relevant).map(i => i.id)); }
  return (await sha256_hex([...new Set(ids)].sort().join('\n'))).slice(0, 16);
}
// SSO: "as at 13 Feb 2026" 형태의 현행 버전 날짜.
export function sso_asat_version(text: string): string | null {
  const m = strip_tags(text).match(/as at\s+(\d{1,2})\s+([A-Za-z]{3})[a-z]*\s+(\d{4})/i);
  const mon = m ? month_index[m[2].toLowerCase()] : null;
  return m && mon ? `${m[3]}-${mon}-${m[1].padStart(2, '0')}` : null;
}
// FR: Légifrance 검색 응답에서 식품·표시 관련 항목(Flask ingest_fr의 relevant 정규식)의 식별자 집합 요약.
export async function fr_search_version(text: string): Promise<string | null> {
  let data: unknown; try { data = JSON.parse(text); } catch { return null; }
  const results = (data as { results?: unknown })?.results;
  if (!Array.isArray(results)) return null;
  const ids: string[] = [];
  for (const r of results as { titles?: { cid?: string; id?: string; title?: string }[]; sections?: unknown }[]) {
    const body = strip_tags(JSON.stringify(r.sections ?? []));
    for (const t of r.titles ?? []) { const id = t.cid || t.id; if (id && t.title && /aliment|denr[eé]e|nutrition|allerg[eè]ne|[ée]tiquetage/i.test(`${t.title} ${body}`)) ids.push(id); }
  }
  return (await sha256_hex([...new Set(ids)].sort().join('\n'))).slice(0, 16);
}
// 후보별 직접 링크 보존용: SFA RSS의 표시 관련 항목, Légifrance 결과 항목(링크는 Flask ingest_fr와 같은 규칙).
export function relevant_items_of(source: LawSource, texts: string[]): ItemRef[] {
  if (source.kind === 'sfa_rss') return texts.flatMap(t => (parse_feed_items(t) ?? []).filter(i => i.relevant).map(i => ({ id: i.id, title: i.title, link: i.link })));
  if (source.kind === 'fr_search') {
    let data: unknown; try { data = JSON.parse(texts[0] ?? ''); } catch { return []; }
    const results = (data as { results?: unknown })?.results; if (!Array.isArray(results)) return [];
    const out: ItemRef[] = [];
    for (const r of results as { titles?: { cid?: string; id?: string; title?: string }[]; sections?: unknown }[]) {
      const body = strip_tags(JSON.stringify(r.sections ?? []));
      for (const t of r.titles ?? []) { const id = t.cid || t.id; if (id && t.title && /aliment|denr[eé]e|nutrition|allerg[eè]ne|[ée]tiquetage/i.test(`${t.title} ${body}`)) out.push({ id, title: t.title, link: id.startsWith('JORFTEXT') ? `https://www.legifrance.gouv.fr/jorf/id/${id}` : null }); }
    }
    return out;
  }
  return [];
}
// 조항별 비교(Flask monitor_legacy/sso.py compare_sections의 added·removed·changed·unchanged 구분 이식). 공백·대소문자 차이는 같은 것으로 본다.
// 입력은 조항 번호 → 본문. 이 결과는 "개정 후보 조항" 목록일 뿐 개정 내용을 확정하지 않는다. SSO 실제 본문 파서는 접근 차단(403)으로 검증하지 못해 연결하지 않았다.
export type SectionChange = { id: string; status: 'added' | 'removed' | 'changed' };
// Flask monitor_legacy/sso.py comparison_key와 같은 규칙: NFKC 정규화·따옴표·대시 통일 후 모든 공백 제거(PDF에서 단어 사이 공백이 사라지는 문제 완화). 대소문자는 구분한다.
const comparison_key = (t: string) => t.normalize('NFKC').replace(/[­​﻿]/g, '').replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/[–—]/g, '-').replace(/\s+/g, '');
export function compare_sections(old_sections: Record<string, string>, new_sections: Record<string, string>): { changes: SectionChange[]; unchanged: number } {
  const changes: SectionChange[] = []; let unchanged = 0;
  for (const id of new Set([...Object.keys(old_sections), ...Object.keys(new_sections)])) {
    if (!(id in old_sections)) changes.push({ id, status: 'added' });
    else if (!(id in new_sections)) changes.push({ id, status: 'removed' });
    else if (comparison_key(old_sections[id]) === comparison_key(new_sections[id])) unchanged++;
    else changes.push({ id, status: 'changed' });
  }
  return { changes, unchanged };
}
export async function version_key_of(source: LawSource, texts: string[]): Promise<string | null> {
  switch (source.kind) {
    case 'eu_celex': return eu_latest_version(texts[0] ?? '', source.celex_prefix ?? '');
    case 'sfa_rss': return sfa_rss_version(texts);
    case 'sso_asat': return sso_asat_version(texts[0] ?? '');
    case 'fr_search': return fr_search_version(texts[0] ?? '');
    default: return null;
  }
}

// ── SSO 수동 확보 PDF 비교(접근 차단 우회 없음) ──
// SSO 자동 조회는 403이다. Flask 개발본처럼 사람이 브라우저에서 공식 PDF를 내려받아 텍스트로 변환한 뒤(별도 도구) 이 함수로 조항별 비교만 한다.
// 조항 분리는 Flask monitor_legacy/sso.py split_sections의 조항 번호 규칙(1~261, 번호 순서 증가, 숫자+영문 1자)을 이식했다. 부속서·표는 비교하지 않는다.
const sso_reg_pattern = /^[ 	]*(\d{1,3}[A-Z]?)\.[ 	]*(?=\S)/gm;
export function split_sso_regulations(text: string): Record<string, string> {
  const schedule = text.search(/^[ 	]*(?:FIRST|SECOND|THIRD|FOURTH|FIFTH|SIXTH|SEVENTH|EIGHTH|NINTH|TENTH|ELEVENTH|TWELFTH|THIRTEENTH|FOURTEENTH|FIFTEENTH)[ 	]*SCHEDULE[ 	]*$/m);
  const body = schedule >= 0 ? text.slice(0, schedule) : text;
  const accepted: { id: string; at: number }[] = [];
  let prev: [number, string] = [-1, ''];
  for (const m of body.matchAll(sso_reg_pattern)) {
    const n = m[1].match(/^(\d+)([A-Z]?)$/); if (!n) continue;
    const order: [number, string] = [Number(n[1]), n[2]];
    if (order[0] < 1 || order[0] > 261 || order[0] < prev[0] || (order[0] === prev[0] && order[1] <= prev[1])) continue;   // 표 안 번호 등 비정상 후보 제외
    accepted.push({ id: `REG_${m[1]}`, at: m.index ?? 0 }); prev = order;
  }
  const out: Record<string, string> = {};
  accepted.forEach((a, i) => { out[a.id] = body.slice(a.at, i + 1 < accepted.length ? accepted[i + 1].at : body.length); });
  return out;
}
export type ManualImport = { status: 'baseline' | 'unchanged' | 'changed' | 'invalid'; detail: string; changes: SectionChange[] };
// 수동 확보 본문 가져오기: as_at(예: '2026-11-24')은 사람이 파일에서 확인해 넣는다. 조항이 50개 미만이면 구조 읽기 실패로 거부한다.
export async function import_sso_manual(store: LawStore, source_id: string, text: string, as_at: string, now: Date): Promise<ManualImport> {
  const sections = split_sso_regulations(text);
  if (Object.keys(sections).length < 50 || !/^\d{4}-\d{2}-\d{2}$/.test(as_at)) return { status: 'invalid', detail: '조항 구조를 읽지 못했거나 기준일 형식이 맞지 않음', changes: [] };
  const digests: Record<string, string> = {};
  for (const [id, body] of Object.entries(sections)) digests[id] = await sha256_hex(comparison_key(body));
  const record = (await store.get(source_id)) ?? empty(source_id), iso = now.toISOString();
  const base = { ...record, section_digests: digests, version_key: as_at, checked_at: iso, attempted_at: iso, last_error: null, retry_not_before: null };
  if (!record.section_digests) { await store.put(base); return { status: 'baseline', detail: `기준 ${as_at} 저장 · 승인 전`, changes: [] }; }
  const changes: SectionChange[] = [];
  for (const id of new Set([...Object.keys(record.section_digests), ...Object.keys(digests)])) {
    if (!(id in record.section_digests)) changes.push({ id, status: 'added' });
    else if (!(id in digests)) changes.push({ id, status: 'removed' });
    else if (record.section_digests[id] !== digests[id]) changes.push({ id, status: 'changed' });
  }
  if (!changes.length) { await store.put(base); return { status: 'unchanged', detail: `${as_at} 조항 변경 없음`, changes }; }
  const url = law_sources.find(x => x.id === source_id)?.url ?? null;
  const keep = record.candidate && !record.candidate.reviewed_at ? record.candidate : null;
  const candidate: Candidate = { detected_at: keep?.detected_at ?? iso, changed_items: changes.map(c => ({ id: c.id, title: `${c.id.replace('REG_', '제')}조 ${c.status === 'added' ? '추가' : c.status === 'removed' ? '삭제' : '변경 후보'}`, link: url })), previous_version_key: keep?.previous_version_key ?? record.version_key, version_key: as_at, decision: null, reviewed_by: null, reviewed_at: null, applied_rules_revision: null, applied_at: null };
  await store.put({ ...base, candidate });
  return { status: 'changed', detail: `조항 ${changes.length}건 변경 후보 · 공식 원문 확인 필요(개정 내용 확정 아님)`, changes };
}

export type CheckStatus = 'first_seen' | 'unchanged' | 'changed' | 'failed' | 'skipped' | 'manual';
export type CheckOutcome = { source_id: string; status: CheckStatus; detail: string };
export type CheckOptions = { min_interval_ms?: number; failure_cooldown_ms?: number; sources?: readonly LawSource[] };

// 출처별 조회·비교. 호출 제한: 같은 출처는 min_interval_ms(기본 24시간) 안에 다시 조회하지 않고, 실패·차단(403·429)은 쿨다운(429의 Retry-After 우선) 동안 재시도하지 않는다.
export async function check_sources(fetcher: Fetcher, store: LawStore, now: Date, options: CheckOptions = {}): Promise<CheckOutcome[]> {
  const min_interval = options.min_interval_ms ?? day_ms, cooldown = options.failure_cooldown_ms ?? day_ms;
  const out: CheckOutcome[] = [];
  for (const source of options.sources ?? law_sources) {
    if (source.kind === 'manual') { out.push({ source_id: source.id, status: 'manual', detail: '자동 비교 대상 아님 · 공식 링크에서 직접 확인' }); continue; }
    const record = (await store.get(source.id)) ?? empty(source.id);
    const attempted = record.attempted_at ? Date.parse(record.attempted_at) : null;
    const wait_until = record.retry_not_before ? Date.parse(record.retry_not_before) : attempted !== null ? attempted + (record.last_error ? cooldown : min_interval) : null;
    if (wait_until !== null && now.getTime() < wait_until) { out.push({ source_id: source.id, status: 'skipped', detail: record.last_error ? '직전 조회 실패 · 대기 중' : '24시간 내 조회됨' }); continue; }
    const iso = now.toISOString(), texts: string[] = [];
    let failure: { status: number | null; error: string; retry_after_ms?: number } | null = null;
    for (const url of source.fetch_urls) {
      const r = await fetcher(url, source);
      if (!r.ok) { failure = r; break; }
      texts.push(r.text);
    }
    const fail = async (detail: string, retry_after_ms?: number) => {
      await store.put({ ...record, attempted_at: iso, last_error: detail, retry_not_before: retry_after_ms ? new Date(now.getTime() + retry_after_ms).toISOString() : null });
      out.push({ source_id: source.id, status: 'failed', detail: `${detail} · 공식 링크에서 직접 확인` });
    };
    if (failure) { const blocked = failure.status === 403 || failure.status === 429; await fail(blocked ? `조회 차단(HTTP ${failure.status})` : `조회 실패(${failure.error})`, failure.status === 429 ? failure.retry_after_ms : undefined); continue; }
    const key = await version_key_of(source, texts);
    if (!key) { await fail('버전 표시를 읽지 못함'); continue; }
    const items = relevant_items_of(source, texts);
    const base = { ...record, items, version_key: key, checked_at: iso, attempted_at: iso, last_error: null, retry_not_before: null };
    if (record.version_key === null) { await store.put(base); out.push({ source_id: source.id, status: 'first_seen', detail: `기준 버전 ${key} 저장 · 승인 전` }); }
    else if (record.version_key === key) { await store.put(base); out.push({ source_id: source.id, status: 'unchanged', detail: `버전 ${key} 변경 없음` }); }
    else {
      const keep = record.candidate && !record.candidate.reviewed_at ? record.candidate : null;   // 검토 전 후보는 처음 감지 시각을 보존
      const known = new Set(record.items.map(i => i.id));
      const fresh_items = items.filter(i => !known.has(i.id));
      const candidate: Candidate = { detected_at: keep?.detected_at ?? iso, changed_items: [...(keep?.changed_items ?? []), ...fresh_items.filter(i => !(keep?.changed_items ?? []).some(k => k.id === i.id))], previous_version_key: keep?.previous_version_key ?? record.version_key, version_key: key, decision: null, reviewed_by: null, reviewed_at: null, applied_rules_revision: null, applied_at: null };
      await store.put({ ...base, candidate });
      out.push({ source_id: source.id, status: 'changed', detail: `변경 후보 ${record.version_key} → ${key} · 공식 원문 확인 필요` });
    }
  }
  return out;
}

// 후보 확인: 공식 원문을 보고 "생성 규칙 변경 불필요/필요"를 기록한다. 검토자 이름 필수. (생성 규칙 반영 완료와 다른 단계)
export async function resolve_candidate(store: LawStore, source_id: string, reviewer: string, decision: 'no_rule_change' | 'rule_change_needed', now: Date): Promise<boolean> {
  const r = await store.get(source_id);
  if (!r?.candidate || r.candidate.reviewed_at || !reviewer.trim()) return false;
  await store.put({ ...r, candidate: { ...r.candidate, decision, reviewed_by: reviewer.trim(), reviewed_at: now.toISOString() } });
  return true;
}
// 생성 규칙 반영 완료 기록: 규칙 변경이 필요하다고 확인된 후보에 대해 반영한 생성 규칙 버전을 적는다.
export async function mark_rules_applied(store: LawStore, source_id: string, rules_revision: string, now: Date): Promise<boolean> {
  const r = await store.get(source_id);
  if (!r?.candidate || r.candidate.decision !== 'rule_change_needed' || !rules_revision.trim()) return false;
  await store.put({ ...r, candidate: { ...r.candidate, applied_rules_revision: rules_revision.trim(), applied_at: now.toISOString() } });
  return true;
}
// 법령 버전 승인: 현재 조회된 버전을 검토 완료로 기록(승인 시점의 생성 규칙 버전 포함). 해결되지 않은 후보·버전 없음·미반영 변경이 있으면 거부.
export async function approve_version(store: LawStore, source_id: string, reviewer: string, rules_revision: string, now: Date, manual = false): Promise<boolean> {
  const r = (await store.get(source_id)) ?? empty(source_id);
  const key = manual ? 'manual' : r.version_key;
  if (!key || !reviewer.trim() || !rules_revision.trim()) return false;
  const c = r.candidate;
  if (c && (!c.reviewed_at || (c.decision === 'rule_change_needed' && c.applied_rules_revision !== rules_revision))) return false;
  await store.put({ ...r, candidate: null, approved: { version_key: key, rules_revision: rules_revision.trim(), approved_by: reviewer.trim(), approved_at: now.toISOString() } });
  return true;
}

export type LawStatus = { country: LawCountry; fresh: boolean; blockers: string[]; candidates: { source_id: string; label: string; url: string; detected_at: string; version_key: string; stage: '미검토' | '규칙 미반영'; links: { title: string; url: string }[] }[]; links: { label: string; url: string }[] };
// 국가별 법령 확인 상태. fresh는 모든 출처가 ① 최근 조회 성공 ② 후보 없음(또는 확인·반영 완료) ③ 승인된 버전 = 현재 버전 ④ 승인 시 생성 규칙 버전 = 현재 규칙 버전일 때만 true.
export function law_status(country: LawCountry, records: LawRecord[], now: Date, options: { current_rules_revision: string; max_age_ms?: number; sources?: readonly LawSource[] }): LawStatus {
  const max_age = options.max_age_ms ?? day_ms;
  const sources = (options.sources ?? law_sources).filter(s => s.countries.includes(country));
  const blockers: string[] = [], candidates: LawStatus['candidates'] = [];
  for (const s of sources) {
    const r = records.find(x => x.source_id === s.id), ap = r?.approved ?? null;
    if (s.kind === 'manual') {
      if (!ap || now.getTime() - Date.parse(ap.approved_at) > manual_valid_ms) blockers.push(`${s.label}: 직접 확인 기록 없음 또는 30일 경과`);
    } else if (!r || !r.checked_at) { blockers.push(`${s.label}: 조회 기록 없음`); continue; }
    else {
      if (now.getTime() - Date.parse(r.checked_at) > max_age) blockers.push(`${s.label}: 조회 후 24시간 경과`);
      if (r.last_error) blockers.push(`${s.label}: ${r.last_error}`);
      const c = r.candidate;
      if (c && !c.reviewed_at) { blockers.push(`${s.label}: 변경 후보 미검토`); candidates.push({ source_id: s.id, label: s.label, url: s.url, detected_at: c.detected_at, version_key: c.version_key, stage: '미검토', links: c.changed_items.filter(i => i.link).map(i => ({ title: i.title, url: i.link! })) }); }
      else if (c && c.decision === 'rule_change_needed' && c.applied_rules_revision !== options.current_rules_revision) { blockers.push(`${s.label}: 확인된 변경이 생성 규칙에 미반영`); candidates.push({ source_id: s.id, label: s.label, url: s.url, detected_at: c.detected_at, version_key: c.version_key, stage: '규칙 미반영', links: c.changed_items.filter(i => i.link).map(i => ({ title: i.title, url: i.link! })) }); }
      else if (!ap) blockers.push(`${s.label}: 검토 완료된 법령 버전 없음`);
      else if (ap.version_key !== r.version_key) blockers.push(`${s.label}: 승인 버전(${ap.version_key})과 현재 버전(${r.version_key}) 불일치`);
    }
    if (ap && ap.rules_revision !== options.current_rules_revision) blockers.push(`${s.label}: 승인 시 생성 규칙 버전과 현재 규칙 버전 불일치`);
  }
  return { country, fresh: blockers.length === 0, blockers, candidates, links: sources.map(s => ({ label: s.label, url: s.url })) };
}
