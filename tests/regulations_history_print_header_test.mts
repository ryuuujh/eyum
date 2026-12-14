// 싱가포르·프랑스 공유용 PDF의 저장 메타데이터, 국기, 로고 검증.
import assert from 'node:assert/strict';
import test from 'node:test';
import { history_print_html, print_file_base, print_heading } from '../src/features/regulations/history_print.ts';
import { fr_both_snapshot, sg_ready_snapshot } from './history_print_fixtures.mts';
import { saved, text_of } from './history_print_helpers.mts';

const fr_title = '프랑스 복합식품 검토 · 냉장 크림 소스와 상온 치즈 분말 봉지의 공식 증명서와 사적증명서, 사전통지와 국경검사 서류를 함께 확인한 기록 · 현지 수입자 및 통관 대리인 협의 반영, 포장 단위별 수입 요건 최종 검토';
const header_of = (html: string) => html.slice(html.indexOf('<header class="meta" data-print-meta>'), html.indexOf('</header>') + 9);
test('PDF의 검토 중인 후보는 저장 순서와 당시 품명을 따르고 예전 메모를 숨긴다', async () => {
  for (const snapshot of [sg_ready_snapshot('A'), fr_both_snapshot()]) {
    const [record] = await saved([{ snapshot, title: '후보 인쇄 검증' }]);
    const print = (hs_notes: typeof snapshot.hs_notes) => history_print_html(record.summary, { ...record.snapshot, hs_notes });
    for (const empty of [undefined, []]) assert.doesNotMatch(print(empty), /data-print-hs-candidates/);
    const html = print([{ code: '19019099', name: '저장 품명 <A>' }, { code: '19019091', memo: '숨겨진 예전 메모' }]);
    assert.match(html, /<h2>검토 중인 후보<\/h2>\s*<ul><li><strong>1901\.90\.99<\/strong><span>저장 품명 &lt;A&gt;<\/span><\/li><li><strong>1901\.90\.91<\/strong><\/li><\/ul>/);
    assert.doesNotMatch(html, /숨겨진 예전 메모/);
  }
});
test('싱가포르·프랑스 머리말: 각 이력의 국가 체크리스트·제품명·이력 제목·저장 당시 날짜, 표시 순서', async () => {
  const [sg, fr] = await saved([{ snapshot: sg_ready_snapshot('A'), title: '싱가포르 · 선적 전 서류 검토' }, { snapshot: fr_both_snapshot(), title: fr_title }]);
  assert.equal([...fr_title].length, 120);
  const cases = [
    { record: sg, country: '싱가포르', other: '프랑스', title: '싱가포르 · 선적 전 서류 검토' },
    { record: fr, country: '프랑스', other: '싱가포르', title: fr_title },
  ];
  for (const { record, country, other, title } of cases) {
    const html = history_print_html(record.summary, record.snapshot);
    const header = header_of(html);
    const expected = [`${country} 수출 준비 체크리스트`, record.summary.product_name, title, '검토 제품', '저장 일시', '규칙 확인일(저장 당시)'];
    let at = -1;
    const text = text_of(header);
    for (const part of expected) {
      const next = text.indexOf(part, at + 1);
      assert.ok(next > at, country + ': 머리말 순서 ' + part);
      at = next;
    }
    assert.equal(print_heading(record.summary, record.snapshot), expected[0]);
    assert.ok(header.includes(`<span>식품 규제 · ${country}</span>`) && !header.includes(other));
    assert.ok(header.includes(`data-print-history-title>${title}</span>`));
    assert.match(header, /<dd data-print-date>\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}<\/dd>/);
    assert.ok(header.includes('data-print-rule-date'));
    assert.equal((header.match(/data-print-logo\b/g) ?? []).length, 1);
    assert.equal((html.match(/data-print-logo\b/g) ?? []).length, 1, '문서 첫 머리말에 로고 한 번');
    assert.ok(!html.includes('<script'));
    assert.ok(print_file_base(record.summary).startsWith('수출 준비 체크리스트 - '));
    assert.ok(html.includes(`<title>${print_file_base(record.summary)}</title>`));
    assert.ok(html.includes('data-print-official') && html.includes('<table data-export-table>'));
  }
});

test('PDF 머리말은 제공된 로고의 E:YUM 영역만 인쇄한다', () => {
  const html = history_print_html({ id: 'r', product_name: '시험', country: 'sg', saved_at: '2026-12-09T00:00:00Z', title: 't' } as never, sg_ready_snapshot('A'));
  const header = header_of(html);
  assert.ok(header.includes('<img class="brand_logo" data-print-logo src="/images/eyum_print_logo.png" alt="E:YUM" onerror="this.remove()">'));
  assert.ok(header.indexOf('data-print-title') < header.indexOf('data-print-logo'));
  assert.ok(header.indexOf('data-print-logo') < header.indexOf('data-print-product'));
  assert.doesNotMatch(header, /by\s+hyeyum/i);
});

test('미등록 국가의 이름도 머리말에 표시한다', () => {
  const snapshot = sg_ready_snapshot('A');
  const html = history_print_html({ id: 'r', request_id: 'r', product_code: 'p', product_name: '시험', country: 'xx', pending_count: 0, saved_at: '2026-12-09T00:00:00Z', title: 't' } as never,
    { ...snapshot, country: { ...snapshot.country, code: 'xx' as never, name: '가상국' } });
  assert.ok(header_of(html).includes('<h1 data-print-title>가상국 수출 준비 체크리스트</h1>'));
  assert.ok(!header_of(html).includes('data-print-flag'));
});
