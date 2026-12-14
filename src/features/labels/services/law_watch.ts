// 2026-12-12 최유진(담당자 요청):
// 싱가포르 라벨 규칙의 근거 자료가 바뀌었는지 월 1회 자동으로 비교한다. 판정·저장·출력 조건과는 무관한 "바뀌었으니 확인하라"는 알림용이다.
// - SSO 식품규정 원문은 자동 요청을 막는다(2026-12-12 서버 요청 403, robots.txt·e-Gazette도 403) → 우회하지 않는다. 사람이 가끔 보는 보조 확인으로 남긴다(law_confirm.ts).
// - 대신 SFA 자료를 본다. SFA는 표시 조항이 바뀌면 안내서(A Guide to Food Labelling and Advertisements)를 개정하고, 개정안은 의견 수렴 페이지에 먼저 올린다.
//   ① 안내서 PDF: 표지 개정 이력의 마지막 항목(2026-12-12 기준 "November 2025" = 라벨 규칙 기준판)과 쪽별 본문 지문을 비교 → 바뀐 쪽을 목차의 절 이름으로 알린다.
//   ② 개정 브리핑 PDF: 쪽별 본문 지문 비교.
//   ③ 개정안 의견 수렴 페이지: "Last Updated" 날짜와 식품규정 개정안 제목 목록 비교.
//   PDF 주소(asset id)만 바뀌고 내용이 같으면 "라벨 탭 출처 링크 갱신 필요"로 알린다(basis_links.ts·law_confirm.ts가 PDF 주소를 쓴다).
// - 이 파일은 순수 계산(문서 읽기·비교)만 한다. 내려받기·지문 계산은 server/law_watch_core.ts, 저장(DB)·월 1회 실행·HOME 알림은 DB·개발환경 담당과 협의 후(미정).
// - 첫 실행(이전 기록 없음)은 기준만 남기고 알리지 않는다. 자동 반영은 없다 — 알림을 받으면 개발 담당이 바뀐 내용을 읽고 라벨 규칙을 고친다.

// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { source_urls } from './source_urls.ts';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { excerpt_pair, excerpt_max_parts } from './law_change_review.ts';
import type { ChangeExcerpt } from './law_change_review';

export const law_watch_interval_days = 30;
const SFA_LABELLING_PAGE = source_urls.sfa_labelling_page;
const SFA_CONSULTATION_PAGE = source_urls.sfa_consultation_page;

export type LawWatchSourceId = 'sfa_label_guide' | 'sfa_briefing' | 'sfa_consultation';
export type LawWatchSource = { id: LawWatchSourceId; country: 'sg'; label: string; page_url: string; kind: 'pdf' | 'page'; link_label?: RegExp };
export const law_watch_sources: LawWatchSource[] = [
  { id: 'sfa_label_guide', country: 'sg', label: 'SFA 식품 표시·광고 안내서(A Guide to Food Labelling and Advertisements)', page_url: SFA_LABELLING_PAGE, kind: 'pdf', link_label: /A Guide to Food Labelling/i },
  { id: 'sfa_briefing', country: 'sg', label: 'SFA 표시 개정 브리핑 자료(Briefing Deck for Amendments to Labelling Requirements)', page_url: SFA_LABELLING_PAGE, kind: 'pdf', link_label: /Briefing Deck for Amendments to Labelling|Labelling Amendments to the Food Regulations/i },
  { id: 'sfa_consultation', country: 'sg', label: 'SFA 법령 개정안 의견 수렴(Proposed Amendments to Legislation)', page_url: SFA_CONSULTATION_PAGE, kind: 'page' },
];

// 출처별 마지막 확인 결과. DB에는 이 모양 그대로 JSON으로 둔다(저장 위치 미정).
export type LawWatchSection = { title: string; page: number };
export type LawWatchSnapshot = {
  source_id: LawWatchSourceId;
  checked_at: string;          // ISO 시각
  page_updated: string | null; // 페이지 "Last Updated" 날짜(YYYY-MM-DD)
  pdf_url: string | null;      // 페이지에서 찾은 PDF 주소
  amendment: string | null;    // PDF 표지 개정 이력의 마지막 항목(YYYY-MM)
  page_hashes: string[];       // PDF 쪽별 본문 지문(공백 정리 후 SHA-256)
  sections: LawWatchSection[]; // PDF 목차(절 이름 → 시작 쪽)
  items: string[];             // 의견 수렴 페이지의 식품규정 개정안 제목
  page_texts?: string[];       // PDF 쪽별 본문(공백 정리). 2026-12-13 추가 — 다음 변경 때 이전·이후 발췌를 보이려고. 예전 기록에는 없다.
};
export type LawWatchChangeKind = 'amendment' | 'pdf_changed' | 'pdf_moved' | 'page_updated' | 'new_items' | 'unreadable';
// excerpts = 바뀐 쪽의 이전·이후 본문 발췌(2026-12-13, law_change_review.ts). 이전 본문이 기록에 없으면 없다.
// fingerprint = 바뀐 뒤 내용을 가리키는 값(바뀐 쪽 번호와 새 쪽 지문 등, 2026-12-13 유정현 검토 ③). 알림 중복 판정(change_key)에 넣어
//  같은 쪽이 연속으로 바뀌어도 내용이 다르면 각각 알림이 남는다.
//  2026-12-13(PR #59 재검토 ①): 바뀌기 전 기준(이전 확인 시각과 이전 내용)도 넣는다. 바뀐 뒤 내용만 넣으면 A → B → C → B처럼
//  예전 내용으로 되돌아간 변경의 값이 처음 B가 됐을 때와 같아 새 알림이 남지 않았다(A → B → A → B도 이전 확인 시각이 달라 각각 남는다).
export type LawWatchChange = { source_id: LawWatchSourceId; label: string; kind: LawWatchChangeKind; summary: string; sections: string[]; url: string; excerpts?: ChangeExcerpt[]; fingerprint?: string };

const months: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const month_re = /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+(\d{4})\b/gi;
const ym = (m: string, y: string) => `${y}-${String(months[m.slice(0, 3).toLowerCase()]).padStart(2, '0')}`;

// 페이지의 "Last Updated 11 Nov 2026"(사이에 <!-- --> 등이 끼어도 됨) → 2026-11-11
export function page_last_updated(html: string): string | null {
  const m = html.match(/Last Updated(?:\s|<!--\s*-->|\\",\\"|["',])*(\d{1,2})\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+(\d{4})/i);
  return m ? `${ym(m[2], m[3])}-${m[1].padStart(2, '0')}` : null;
}

// 페이지에서 링크 이름(aria-label 또는 글자)이 맞는 PDF(/api/assets/…) 주소. 같은 주소가 여러 번 있어도 하나.
export function find_pdf_link(html: string, page_url: string, label: RegExp): string | null {
  for (const m of html.matchAll(/<a\b[^>]*href="([^"]*\/api\/assets\/[^"]+)"[^>]*>([\s\S]{0,300}?)<\/a>/gi)) {
    const tag = m[0].slice(0, m[0].indexOf('>') + 1), aria = tag.match(/aria-label="([^"]*)"/i)?.[1] ?? '';
    if (label.test(aria) || label.test(m[2].replace(/<[^>]+>/g, ' '))) return new URL(m[1].replace(/&amp;/g, '&'), page_url).toString();
  }
  return null;
}

// 표지 "Amendments in Oct 2011, …, July 2025, November 2025" → 가장 늦은 달(2025-11). 개정 이력이 없으면 null.
export function latest_amendment(first_page_text: string): string | null {
  const at = first_page_text.search(/Amendments?\s+in/i);
  if (at < 0) return null;
  const found = [...first_page_text.slice(at).matchAll(month_re)].map(m => ym(m[1], m[2]));
  return found.length ? found.sort().at(-1)! : null;
}

// 목차 "(A) General Labelling Requirements ..... 7  1. Name or description of food ..... 8" → [{title:'(A) General Labelling Requirements', page:7}, {title:'(A)1 Name or description of food', page:8}]
// 라벨 탭 근거 표기("SFA 라벨 가이드 (A)2(d)", "(C)5")와 같은 모양으로 절 번호를 붙인다.
export function contents_sections(contents_text: string): LawWatchSection[] {
  // "제목 ...... 쪽" 이 이어진 글: 점선+쪽 번호로 자르면 [제목, 쪽, 제목, 쪽, …, 나머지]
  const parts = contents_text.replace(/\s+/g, ' ').replace(/^.*?\bCONTENTS\b/i, '').split(/\s*\.{3,}\s*(\d{1,3})\b\s*/);
  const out: LawWatchSection[] = [];
  let group = '';
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const raw = parts[i].trim(), page = Number(parts[i + 1]);
    if (!raw) continue;
    const g = raw.match(/^\(([A-Z])\)\s*(.*)$/), n = raw.match(/^(\d{1,2})\.\s*(.*)$/);
    if (g) { group = g[1]; out.push({ title: `(${g[1]}) ${g[2]}`, page }); }
    else if (n && group) out.push({ title: `(${group})${n[1]} ${n[2]}`, page });
    else out.push({ title: raw, page });
  }
  return out;
}

// 쪽 번호(1부터) → 그 쪽이 든 절 이름(시작 쪽이 그 쪽 이하인 마지막 절). 목차보다 앞이면 null.
export function section_for_page(sections: LawWatchSection[], page: number): string | null {
  let hit: LawWatchSection | null = null;
  for (const s of sections) if (s.page <= page && (!hit || s.page >= hit.page)) hit = s;
  return hit?.title ?? null;
}

// 의견 수렴 페이지의 식품규정 개정안 제목("Food Regulations regarding general labelling requirements for prepacked food products" 등).
export function consultation_items(html: string): string[] {
  const text = html.replace(/\\u003c/g, '<').replace(/<[^>]+>/g, '\n').replace(/\\[nt"]/g, ' ');
  const seen = new Map<string, string>();   // 대소문자·공백·&nbsp; 차이는 같은 제목으로 본다
  for (const m of text.matchAll(/(?:Food|Sale of Food)[^\n<"\\]{0,40}?Regulations?\b[^\n<"\\]{3,160}/g)) {
    const t = m[0].replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim(), k = t.toLowerCase();
    if (!seen.has(k)) seen.set(k, t);
  }
  return [...seen.values()].sort();
}

export function law_watch_due(last_checked_at: string | null | undefined, now: Date = new Date()): boolean {
  const t = last_checked_at ? Date.parse(last_checked_at) : NaN;
  return Number.isNaN(t) || now.getTime() - t >= law_watch_interval_days * 24 * 60 * 60 * 1000;
}

const changed_pages = (a: string[], b: string[]): number[] => {
  const out: number[] = [];
  for (let i = 0; i < Math.max(a.length, b.length); i++) if (a[i] !== b[i]) out.push(i + 1);
  return out;
};
const pages_text = (pages: number[]) => pages.length > 8 ? `${pages.slice(0, 8).join(', ')} 외 ${pages.length - 8}쪽` : pages.join(', ');

// 이전 기록과 새 결과 비교 → 알림 목록. 이전 기록이 없으면(첫 실행) 기준만 남기고 알리지 않는다.
export function compare_snapshot(source: LawWatchSource, prev: LawWatchSnapshot | null, next: LawWatchSnapshot): LawWatchChange[] {
  if (!prev) return [];
  const base = { source_id: source.id, label: source.label, url: next.pdf_url ?? source.page_url };
  const out: LawWatchChange[] = [];
  if (source.kind === 'pdf') {
    const pages = changed_pages(prev.page_hashes, next.page_hashes);
    const sections = [...new Set(pages.map(p => section_for_page(next.sections.length ? next.sections : prev.sections, p)).filter((s): s is string => Boolean(s)))];
    const where = pages.length ? ` · 바뀐 쪽: ${pages_text(pages)}${prev.page_hashes.length !== next.page_hashes.length ? ` (전체 ${prev.page_hashes.length}쪽 → ${next.page_hashes.length}쪽)` : ''}` : '';
    // 바뀐 쪽 발췌: 이전 기록에 쪽 본문이 있을 때만(앞쪽부터 최대 6쪽). 쪽이 밀리면 뒤쪽이 모두 바뀐 것으로 보일 수 있다.
    const excerpts = prev.page_texts && next.page_texts ? pages.flatMap(p => {
      const sec = section_for_page(next.sections.length ? next.sections : prev.sections, p);
      const e = excerpt_pair(prev.page_texts![p - 1] ?? '', next.page_texts![p - 1] ?? '', `p${p}`, `${p}쪽${sec ? ` (${sec})` : ''}`);
      return e ? [e] : [];
    }).slice(0, excerpt_max_parts) : [];
    const ex = excerpts.length ? { excerpts } : {};
    const page_fp = pages.map(p => `${p}:${next.page_hashes[p - 1] ?? '-'}`).join(',');
    const from = `이전 ${prev.checked_at}|${pages.map(p => `${p}:${prev.page_hashes[p - 1] ?? '-'}`).join(',')}`;
    if (next.amendment && next.amendment !== prev.amendment) out.push({ ...base, kind: 'amendment', sections, summary: `개정 이력 새 항목 ${next.amendment}(이전 ${prev.amendment ?? '없음'})${where} · 바뀐 절을 읽고 라벨 규칙 반영 여부 확인`, ...ex, fingerprint: `${next.amendment}|${page_fp}|${from}|${prev.amendment ?? ''}` });
    else if (pages.length) out.push({ ...base, kind: 'pdf_changed', sections, summary: `본문 변경(개정 이력 그대로)${where} · 바뀐 절을 읽고 라벨 규칙 반영 여부 확인`, ...ex, fingerprint: `${page_fp}|${from}` });
    else if (prev.pdf_url && next.pdf_url && prev.pdf_url !== next.pdf_url) out.push({ ...base, kind: 'pdf_moved', sections: [], summary: `PDF 주소만 바뀜(내용 같음) · 라벨 탭 출처 링크(basis_links.ts·law_confirm.ts) 갱신 필요`, fingerprint: `${next.pdf_url}|${from}|${prev.pdf_url}` });
  } else {
    const added = next.items.filter(i => !prev.items.includes(i));
    if (added.length) out.push({ ...base, kind: 'new_items', sections: added, summary: `새 식품규정 개정안 ${added.length}건 · 표시 관련이면 내용과 시행 예정일 확인`, fingerprint: `${added.join('|')}|이전 ${prev.checked_at}|${prev.items.join('|')}` });
    else if (next.page_updated && next.page_updated !== prev.page_updated) out.push({ ...base, kind: 'page_updated', sections: [], summary: `페이지 갱신 ${next.page_updated}(이전 ${prev.page_updated ?? '없음'}) · 개정안 목록은 그대로 — 표시 관련 변경인지 확인`, fingerprint: `${next.page_updated}|이전 ${prev.checked_at}|${prev.page_updated ?? ''}` });
  }
  return out;
}
