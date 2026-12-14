// 12/11 저장 문서 이름 기본값: "날짜 - 국가 - 바이어 - 제품" 영어로 (Node 24, 네트워크 없음)
import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';
registerHooks({ resolve(name, c, next) {
  if (name.endsWith('/account_session')) return { shortCircuit: true, url: 'data:text/javascript,export async function account_access_token(){return undefined}' };
  return next(name, c);
} });
const { doc_title, product_lines } = await import('@/features/export_documents/calc');
const { fresh_doc } = await import('@/features/export_documents/defaults');

const p = (code: string, en: string | null, ko = code) => ({ code, name_ko: ko, name_en: en, units_per_ctn: 16, ctn_net_kg: 1, ctn_gross_kg: 2, net_content: 100, net_unit: 'g' });
const doc = (items: Record<string, object>, inv_date = '') => ({ ...fresh_doc(), items, inv_date }) as never;

test('날짜 - 국가 - 제품: Invoice Date가 있으면 그 날짜, 수량 있는 제품만 영문 품명', () => {
  const d = doc({ GF: { pack: 2400, price: 12 }, CUP: { pack: 2400, price: 12 }, ZERO: { pack: 0, price: 1 } }, '2026-12-20');
  const ls = product_lines([p('GF', 'TOTTEOK GF'), p('CUP', 'CUP-TOTTEOK'), p('ZERO', 'NOTHING')] as never, d);
  assert.equal(doc_title(d, 'fr' as never, ls), '2026-12-20 - FRANCE - TOTTEOK GF, CUP-TOTTEOK');
  const b = { ...d as object, buyer: { ...(d as { buyer: object }).buyer, company: '  Maison  Kimchi SAS ' } } as never;
  assert.equal(doc_title(b, 'fr' as never, ls), '2026-12-20 - FRANCE - Maison Kimchi SAS - TOTTEOK GF, CUP-TOTTEOK');
});

test('Invoice Date가 없으면 오늘, 영문 품명이 없으면 한글, 넷 이상이면 +N', () => {
  const d = doc({ A: { pack: 1 }, B: { pack: 1 }, C: { pack: 1 }, D: { pack: 1 } });
  const ls = product_lines([p('A', 'ALPHA'), p('B', null, '베타'), p('C', 'GAMMA'), p('D', 'DELTA')] as never, d);
  assert.equal(doc_title(d, 'sg' as never, ls, new Date(2026, 11, 11)), '2026-12-11 - SINGAPORE - ALPHA, 베타, GAMMA +1');
  assert.equal(doc_title(doc({}), 'jp' as never, [], new Date(2026, 0, 5)), '2026-01-05 - JAPAN');
});

test('내려받는 파일 이름: 저장 이름과 같고, 파일에 못 쓰는 글자는 _ · 150자 제한', async () => {
  const { file_base } = await import('@/features/export_documents/excel_export');
  assert.equal(file_base('2026-12-20 - FRANCE - Maison Kimchi SAS - TOTTEOK GF, CUP-TOTTEOK +1'), '2026-12-20 - FRANCE - Maison Kimchi SAS - TOTTEOK GF, CUP-TOTTEOK +1');
  assert.equal(file_base('2026-12-20 - KOREA - A/B "Foods" Co.'), '2026-12-20 - KOREA - A_B _Foods_ Co');
  assert.equal(file_base('x'.repeat(300)).length, 150);
  assert.equal(file_base('  '), '');
});
