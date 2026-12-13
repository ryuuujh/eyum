// 2026-12-12 최유진: 라벨 근거 자료 월 1회 자동 확인의 실행 부분(services/law_watch.ts의 계산을 실제 문서에 적용).
// 내려받기·PDF 글자 추출·지문 계산은 밖에서 넣는다(deps) — 시험은 가짜 문서로, 서버는 law_watch_server.ts가 실제 요청·unpdf·SHA-256을 넣는다.
// - 출처 하나가 실패해도 나머지는 계속 본다. 실패한 출처는 이전 기록을 그대로 두고 'unreadable' 알림을 낸다(다음 실행에 다시 본다).
// - 같은 페이지(SFA 표시 요건 페이지: 안내서·브리핑 PDF 링크가 함께 있음)는 한 번만 받는다.
// - 저장·월 1회 실행·알림 전달은 하지 않는다(DB·개발환경 담당 협의 후, 미정). 결과(snapshots·changes)를 돌려줄 뿐이다.
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시(ai_translate_core.ts와 같은 방식)
import { compare_snapshot, consultation_items, contents_sections, find_pdf_link, latest_amendment, law_watch_sources, page_last_updated } from '../services/law_watch.ts';
import type { LawWatchChange, LawWatchSnapshot, LawWatchSource, LawWatchSourceId } from '../services/law_watch';

export type LawWatchDeps = {
  fetch_text: (url: string) => Promise<string>;
  fetch_bytes: (url: string) => Promise<Uint8Array>;
  extract_pages: (bytes: Uint8Array) => Promise<string[]>;
  hash: (text: string) => string;
  now?: () => Date;
};
export type LawWatchRun = { snapshots: Partial<Record<LawWatchSourceId, LawWatchSnapshot>>; changes: LawWatchChange[] };

const page_key = (text: string) => text.replace(/\s+/g, ' ').trim();

async function read_source(source: LawWatchSource, deps: LawWatchDeps, html_of: (url: string) => Promise<string>, at: string): Promise<LawWatchSnapshot> {
  const html = await html_of(source.page_url);
  const base: LawWatchSnapshot = { source_id: source.id, checked_at: at, page_updated: page_last_updated(html), pdf_url: null, amendment: null, page_hashes: [], sections: [], items: [] };
  if (source.kind === 'page') return { ...base, items: consultation_items(html) };
  const pdf_url = find_pdf_link(html, source.page_url, source.link_label ?? /$^/);
  if (!pdf_url) throw new Error('페이지에서 PDF 링크를 찾지 못함(링크 이름·페이지 구성 변경 가능)');
  const pages = await deps.extract_pages(await deps.fetch_bytes(pdf_url));
  if (!pages.length || pages.every(p => !p.trim())) throw new Error('PDF에서 글자를 읽지 못함');
  const contents = pages.slice(0, 4).find(p => /\bCONTENTS\b/i.test(p));
  // 2026-12-13: 쪽별 본문도 남긴다(다음 변경 때 이전·이후 발췌, feature_spec §124).
  return { ...base, pdf_url, amendment: latest_amendment(pages[0] ?? ''), page_hashes: pages.map(p => deps.hash(page_key(p))), sections: contents ? contents_sections(contents) : [], page_texts: pages.map(page_key) };
}

export async function run_law_watch(prev: Partial<Record<LawWatchSourceId, LawWatchSnapshot>>, deps: LawWatchDeps, sources: LawWatchSource[] = law_watch_sources): Promise<LawWatchRun> {
  const at = (deps.now?.() ?? new Date()).toISOString();
  const pages = new Map<string, Promise<string>>();
  // 2026-12-13(PR #59 5차 검토 ① — EU와 같은 문제를 SG에도): 출처의 checked_at = 그 출처 페이지(어느 PDF가 최신인지 알려 주는 첫 응답)를 받은 시각.
  //  예전(4차)에는 PDF까지 다 받은 뒤의 시각이라, 페이지에서 예전 PDF 주소를 먼저 봤어도 PDF 내려받기가 늦어지면 뒤늦은 시각이 붙어
  //  그사이 다른 실행이 저장한 더 최신 기록을 덮어쓸 수 있었다. 여러 출처가 같은 페이지를 쓰면 한 번 받고 같은 시각을 쓴다.
  const seen = new Map<string, string>();
  const html_of = (url: string) => { if (!pages.has(url)) pages.set(url, deps.fetch_text(url).then(html => { seen.set(url, (deps.now?.() ?? new Date()).toISOString()); return html; })); return pages.get(url)!; };
  const snapshots: LawWatchRun['snapshots'] = { ...prev };
  const changes: LawWatchChange[] = [];
  for (const source of sources) {
    try {
      // 2026-12-13(PR #59 4차 검토 ①): checked_at = 이 출처의 자료를 받은 시각(예전: 실행을 시작한 시각). 5차 ①부터는 출처 페이지를 받은 시각(위 seen).
      //  동시에 돈 두 실행 중 어느 쪽 자료가 더 최신인지는 받은 순서로 가린다 — 먼저 시작했어도 늦게 받은 자료가 더 최신이다(law_watch_job.ts rebase_run).
      const read = await read_source(source, deps, html_of, at);
      const before = prev[source.id];
      // 2026-12-13(PR #59 7차 검토 ①과 같은 문제 — "이번 응답에 없다"는 "없어졌다"가 아니다):
      //  의견 수렴 페이지에서 지난 기록에 있던 개정안 제목을 이번에 하나도 찾지 못하면(페이지가 덜 왔거나 구성이 바뀜) 읽기 실패로 두고 기록을 유지한다.
      //  빈 목록을 기준으로 저장하면 다음 실행에 목록이 돌아올 때 모두 "새 개정안"으로 알린다. 일부만 빠진 것은 실제로 내려간 개정안일 수 있어 그대로 받는다.
      if (source.kind === 'page' && before?.items.length && !read.items.length) throw new Error('페이지에서 식품규정 개정안 목록을 찾지 못함(지난 확인에는 있었음 — 페이지 구성 변경 가능)');
      //  페이지 갱신 날짜를 이번에 찾지 못하면 지난 날짜를 그대로 둔다 — 비워 저장하면 다음 실행에 날짜가 다시 보일 때 "페이지 갱신(이전 없음)"으로 알린다.
      const page_updated = read.page_updated ?? before?.page_updated ?? null;
      const next = { ...read, page_updated, checked_at: seen.get(source.page_url) ?? (deps.now?.() ?? new Date()).toISOString() };
      changes.push(...compare_snapshot(source, prev[source.id] ?? null, next));
      snapshots[source.id] = next;
    } catch (error) {
      changes.push({ source_id: source.id, label: source.label, kind: 'unreadable', sections: [], url: source.page_url,
        summary: `자동 확인 실패: ${error instanceof Error ? error.message : '알 수 없는 오류'} · 링크를 직접 열어 확인` });
    }
  }
  return { snapshots, changes };
}
