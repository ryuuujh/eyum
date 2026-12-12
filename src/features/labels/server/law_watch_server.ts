// 2026-12-12 최유진: 라벨 근거 자료 월 1회 자동 확인 — 서버 전용 연결(실제 요청·unpdf 글자 추출·SHA-256).
// SFA 공개 페이지만 일반 요청으로 받는다(브라우저 흉내·우회 없음). SSO는 자동 요청을 막아 대상에서 뺐다(services/law_watch.ts).
// 아직 어디서도 부르지 않는다: 월 1회 실행(예약 실행기)·결과 저장(DB)·알림(HOME)은 DB·개발환경 담당과 협의 후 연결(미정).
import 'server-only';
import { createHash } from 'node:crypto';
import { extractText, getDocumentProxy } from 'unpdf';
import { run_law_watch, type LawWatchRun } from './law_watch_core';
import type { LawWatchSnapshot, LawWatchSourceId } from '../services/law_watch';

const timeout_ms = 60_000;
async function get(url: string): Promise<Response> {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeout_ms), redirect: 'follow', cache: 'no-store' });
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
