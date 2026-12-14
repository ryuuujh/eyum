// 이력 PDF 시험 공통: 저장 → 다시 열기(이력 상세가 보는 값), HTML 글자 뽑기, 인쇄 문서의 줄 읽기.
import { parse_snapshot, type ReviewSnapshot } from '../src/features/regulations/review_snapshot.ts';
import { supabase_review_store, type ResultSummary } from '../src/features/regulations/storage.ts';
import { memory_server } from './ready_sim_helpers.mts';

export async function saved(list: { snapshot: ReviewSnapshot; title: string }[]) {
  const server = memory_server();
  const store = supabase_review_store(server.client_for('demo-a'), 'demo-a');
  const ids: string[] = [];
  for (const [index, item] of list.entries()) ids.push((await store.save_result(`req-${index}`, item.snapshot, item.title)).id);
  const fresh = supabase_review_store(server.client_for('demo-a'), 'demo-a');
  return Promise.all(ids.map(async (id) => {
    const { snapshot, ...summary } = (await fresh.get_result(id))!;
    return { summary: summary as ResultSummary, snapshot: parse_snapshot(snapshot)! };
  }));
}

export const text_of = (html: string) => html.replace(/<style>[^]*?<\/style>/g, '').replace(/<title>[^]*?<\/title>/, '').replace(/<[^>]+>/g, ' ')
  .replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

// 인쇄 문서의 한 줄(data-export-row / -doc / -task) → [이름, 담당자, 준비 시점]
export function export_cells(html: string, attr: string, key: string) {
  const match = [...html.matchAll(new RegExp(`<tr ${attr}="([^"]+)"[^>]*>([^]*?)</tr>`, 'g'))].filter((m) => m[1] === key);
  if (match.length !== 1) throw new Error(`${attr}=${key} 줄 ${match.length}개`);
  return [...match[0][2].matchAll(/<t[hd]\b[^>]*>([^]*?)<\/t[hd]>/g)].map((m) => text_of(m[1]));
}
// 위쪽 목록(싱가포르·프랑스)의 한 항목(<li data-export-doc / -task / -row>) → [서류명, 담당자] 또는 자료별 준비 시점이 있으면 [서류명, 담당자, 준비 시점]
export function export_item(html: string, attr: string, key: string) {
  const match = [...html.matchAll(new RegExp(`<li ${attr}="([^"]+)"><span class="name">([^]*?)</span><span class="owner"[^>]*>([^<]*?)</span>(?:<span class="timing" data-export-timing>준비 시점: ([^<]*?)</span>)?</li>`, 'g'))]
    .filter((m) => m[1] === key);
  if (match.length !== 1) throw new Error(`목록 ${attr}=${key} 항목 ${match.length}개`);
  const owner = text_of(match[0][3]);
  const cells = [text_of(match[0][2].replace(/ <span class="official">[^<]*<\/span>/, '')), attr === 'data-export-row' ? owner.replace(/^담당자: /, '') : owner];
  return match[0][4] === undefined ? cells : [...cells, text_of(match[0][4])];
}
export const keys_of = (html: string, attr: string) => [...html.matchAll(new RegExp(`${attr}="([^"]+)"`, 'g'))].map((m) => m[1]);

export function table_sections(html: string) {
  return [...html.matchAll(/<section class="table_section">\s*<h2 class="group_title">([^<]+)<\/h2>\s*(<table data-export-table>[^]*?<\/table>)\s*<\/section>/g)]
    .map(([, title, table]) => ({ title: text_of(title), table }));
}
