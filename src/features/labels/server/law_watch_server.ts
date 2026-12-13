// 2026-12-12 최유진: 라벨 근거 자료 월 1회 자동 확인 — 서버 전용 연결(실제 요청·unpdf 글자 추출·SHA-256).
// SFA 공개 페이지만 일반 요청으로 받는다(브라우저 흉내·우회 없음). SSO는 자동 요청을 막아 대상에서 뺐다(services/law_watch.ts).
// 아직 어디서도 부르지 않는다: 월 1회 실행(예약 실행기)·결과 저장(DB)·알림(HOME)은 DB·개발환경 담당과 협의 후 연결(미정).
// 2026-12-12: FR(check_fr_label_law_sources) 추가 — EU 출판국 SPARQL·Cellar(공개 API, 인증 없음), EU 집행위 안내 문서 페이지, Légifrance API(PISTE OAuth).
//  Légifrance 키는 서버 환경변수(LEGIFRANCE_CLIENT_ID·LEGIFRANCE_CLIENT_SECRET)에서만 읽고 브라우저·오류 문구·기록에 내보내지 않는다.
//  LEGIFRANCE_API_ENV=production이면 운영 주소, 없으면 샌드박스 주소(2026-12-12 받은 키는 샌드박스에서만 인증됨 — 운영 키는 PISTE에서 운영 앱 등록 후).
//  2026-12-13: 운영 키는 받지 않고 샌드박스 키로 운영한다. 샌드박스 소비법 목차에 2026-11-20 시행 개정까지 들어 있음을 확인했다(feature_spec §123).
import 'server-only';
import { createHash } from 'node:crypto';
import { extractText, getDocumentProxy } from 'unpdf';
import { run_law_watch, type LawWatchRun } from './law_watch_core';
import { eu_act_excerpts, run_fr_law_watch, type FrWatchRun } from './law_watch_fr_core';
import type { LawWatchSnapshot, LawWatchSourceId } from '../services/law_watch';
import type { FrWatchSnapshot, FrWatchSourceId } from '../services/law_watch_fr';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { piste } from '../services/source_urls.ts';

const timeout_ms = 60_000;
async function get(url: string, headers?: Record<string, string>): Promise<Response> {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(timeout_ms), redirect: 'follow', cache: 'no-store' });
  if (!res.ok) throw new Error(`요청 실패 ${res.status}`);
  return res;
}

export function check_label_law_sources(prev: Partial<Record<LawWatchSourceId, LawWatchSnapshot>>): Promise<LawWatchRun> {
  return run_law_watch(prev, {
    fetch_text: async url => (await get(url)).text(),
    fetch_bytes: async url => new Uint8Array(await (await get(url)).arrayBuffer()),
    extract_pages: async bytes => (await extractText(await getDocumentProxy(bytes), { mergePages: false })).text,
    hash: text => createHash('sha256').update(text).digest('hex'),
  });
}

// 키가 없으면 undefined → Légifrance 출처만 "키 없음"으로 실패 처리(나머지는 계속). 토큰은 한 번 받아 이번 실행에서만 쓴다(저장하지 않음).
function legifrance_client(): ((path: string, body: unknown) => Promise<unknown>) | undefined {
  const id = process.env.LEGIFRANCE_CLIENT_ID?.trim(), secret = process.env.LEGIFRANCE_CLIENT_SECRET?.trim();
  if (!id || !secret) return undefined;
  const host = process.env.LEGIFRANCE_API_ENV === 'production' ? piste.production : piste.sandbox;
  let token: Promise<string> | null = null;
  const get_token = async () => {
    const res = await fetch(host.oauth, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, cache: 'no-store', signal: AbortSignal.timeout(timeout_ms),
      body: new URLSearchParams({ grant_type: 'client_credentials', client_id: id, client_secret: secret, scope: 'openid' }) });
    const json = res.ok ? await res.json() as { access_token?: unknown } : null;
    if (!json || typeof json.access_token !== 'string') throw new Error(`Légifrance 인증 실패 ${res.status}(키 종류·환경 확인: LEGIFRANCE_API_ENV)`);
    return json.access_token;
  };
  return async (path, body) => {
    token ??= get_token();
    const res = await fetch(host.api + path, { method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(timeout_ms),
      headers: { Authorization: `Bearer ${await token}`, 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) });
    if (!res.ok) throw new Error(`Légifrance 요청 실패 ${res.status}`);
    return res.json();
  };
}

export function check_fr_label_law_sources(prev: Partial<Record<FrWatchSourceId, FrWatchSnapshot>>): Promise<FrWatchRun> {
  return run_fr_law_watch(prev, {
    fetch_text: async (url, headers) => (await get(url, headers)).text(),
    fetch_json: async (url, headers) => (await get(url, headers)).json(),
    legifrance: legifrance_client(),
    hash: text => createHash('sha256').update(text).digest('hex'),
  });
}

// 2026-12-13(PR #59 4차 검토 ②): 저장 충돌 뒤 재비교에서 EU 법령의 판본 쌍이 달라졌을 때 그 쌍의 이전·이후 발췌를 받는다(law_watch_job.ts act_excerpts).
export function fetch_eu_act_excerpts(source_id: string, old_celex: string, new_celex: string) {
  return eu_act_excerpts(source_id, old_celex, new_celex, {
    fetch_text: async (url, headers) => (await get(url, headers)).text(),
    hash: text => createHash('sha256').update(text).digest('hex'),
  });
}
