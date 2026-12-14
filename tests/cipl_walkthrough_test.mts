// CI/PL 탭 실행 점검(2026-12-10)에서 찾은 문제의 재발 방지 시험. 가상 제품·가상 바이어만 쓴다.
// 실행: node --conditions=react-server --import ./tests/ts_resolve_hook.mjs --test tests/cipl_walkthrough_test.mts
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
// source.ts가 부르는 account_session(react 클라이언트)을 react-server 조건에서 못 읽어 가짜 모듈로 바꾼다
registerHooks({ resolve(name, c, next) {
  if (name.endsWith('/account_session')) return { shortCircuit: true, url: 'data:text/javascript,export async function account_access_token(){return undefined}' };
  return next(name, c);
} });
const { parse_pi, pi_same_value, pi_row_default_on } = await import('@/features/export_documents/pi_import');
const { fresh_doc } = await import('@/features/export_documents/defaults');
const { normalize_doc } = await import('@/features/export_documents/storage');
const { to_source_product } = await import('@/features/export_documents/source');
const { product_lines, form_data, cipl_issues, is_notice, doc_origin } = await import('@/features/export_documents/calc');
const { fill_values, scan_template, load_exceljs } = await import('@/features/export_documents/template_fill').then(async (m) => ({ ...m, load_exceljs: (await import('@/features/export_documents/excel_export')).load_exceljs }));

const names = (rows: string[][]) => parse_pi(rows as never, 'fr').items.map((x) => x.name);
const HEAD = ['ITEM', 'QTY (PCS)', 'PRICE USD', 'AMOUNT USD'];

test('PI 품목 표: 빈 줄 1개 뒤 품목도 읽는다 (예전에는 말없이 빠짐)', () => {
  assert.deepEqual(names([HEAD, ['Rice Cake', '80', '2.8', '224'], ['', '', '', ''], ['Seaweed Chips', '60', 'TBD', '']]), ['Rice Cake', 'Seaweed Chips']);
  assert.deepEqual(names([HEAD, ['Rice Cake', '80', '2.8', '224'], [], [], ['Seaweed Chips', '60', '3', '180']]), ['Rice Cake', 'Seaweed Chips']);
});

test('PI 품목 표: 빈 줄 3개가 이어지거나 다른 내용 줄이 오면 표가 끝난 것으로 본다', () => {
  assert.deepEqual(names([HEAD, ['Rice Cake', '80', '2.8', '224'], [], [], [], ['Seaweed Chips', '60', '3', '180']]), ['Rice Cake']);
  assert.deepEqual(names([HEAD, ['Rice Cake', '80', '2.8', '224'], ['', '', '', 'Bank: TEST BANK'], ['Seaweed Chips', '60', '3', '180']]), ['Rice Cake']);
  assert.deepEqual(names([HEAD, ['Rice Cake', '80', '2.8', '224'], [], ['TOTAL', '80', '', '224'], ['Seaweed Chips', '60', '3', '180']]), ['Rice Cake']);
});

test('PI 전화번호: 표기만 다른 같은 번호는 "동일", 기본 체크 안 함', () => {
  assert.equal(pi_same_value('buyer.phone', '1 23 45 67 89', '123456789'), true);
  assert.equal(pi_same_value('buyer.phone', '+33 1 23 45 67 89', '123456789'), true);
  assert.equal(pi_same_value('shipper.tel', '+82-2-000-0000', '02-000-0000'), true);
  assert.equal(pi_same_value('buyer.phone', '1 23 45 67 89', '987654321'), false);
  assert.equal(pi_same_value('buyer.phone', '12', '912'), false);   // 너무 짧으면 끝자리 일치로 보지 않음
  assert.equal(pi_same_value('buyer.company', 'ABC', 'abc'), false);   // 전화 외 칸은 그대로 비교
  assert.equal(pi_row_default_on('buyer.phone', '1 23 45 67 89', '123456789', 'A', 'A'), false);
  assert.equal(pi_row_default_on('buyer.phone', '1 23 45 67 89', '987654321', 'A', 'A'), true);
});

const f = (k: string, raw: unknown, ok = true) => ({ doc_key: k, field: k, raw, usable: ok, status_label: ok ? '확인됨' : '확인 필요' });
const prod = (code: string, origin: string) => to_source_product({ code, name_ko: code, fields: [f('name_en', 'Test ' + code), f('hsk10', '1905909090'), f('units_per_ctn', 10), f('ctn_net_kg', 2), f('ctn_gross_kg', 3), f('origin_country', origin)], packs: { unit: { net_content: 100, net_unit: 'g' }, outer: { units_per_ctn: 10, net_kg: 2, gross_kg: 3, size_cm: null } } } as never);

test('외국산 품목 Country of Origin 안내는 [저장]을 막지 않는 안내로 분류', () => {
  const products = [prod('A', '대한민국'), prod('B', '중국')];
  const doc = normalize_doc({ ...fresh_doc(), items: { A: { pack: 10, price: 1 }, B: { pack: 10, price: 1 } } } as never);
  const lines = product_lines(products, doc);
  const issues = cipl_issues(doc, 'fr' as never, lines, []);
  const notice = issues.filter(is_notice);
  assert.equal(notice.length, 1);
  assert.match(notice[0], /KOREA, CHINA/);
  assert.ok(issues.some((x) => !is_notice(x)), '은행 정보 등 다른 누락은 그대로 저장을 막음');
  assert.equal(is_notice('Country of Origin: 원산지가 입력되지 않은 품목(X)은 넣지 않았습니다 (제품 관리에서 원산지 입력)'), false);
});

test('다른 양식 업로드: 품목 표 아래 "Country of Origin" 라벨도 채운다', async () => {
  const ExcelJS = await load_exceljs();
  const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('INVOICE');
  ws.getCell('A1').value = 'COMMERCIAL INVOICE'; ws.mergeCells('A1:F1');
  ws.getCell('D3').value = 'Invoice No.';
  ['No.', 'Description', "Q'ty", 'Unit Price', 'Amount'].forEach((t, i) => { ws.getCell(10, i + 1).value = t; });
  for (let r = 11; r <= 13; r++) ws.getCell(r, 1).value = r - 10;
  ws.getCell('B14').value = 'TOTAL';
  ws.getCell('A16').value = 'Country of Origin';
  ws.getCell('A17').value = 'Shipping Marks';
  const buf = await wb.xlsx.writeBuffer();
  const products = [prod('A', '대한민국')];
  const doc = normalize_doc({ ...fresh_doc(), inv_no: 'QA-1', marks: 'QA BUYER', items: { A: { pack: 10, price: 1 } } } as never);
  const lines = product_lines(products, doc);
  const D = form_data(doc, 'fr' as never, lines, []);
  const scan = await scan_template(buf as ArrayBuffer, fill_values(D, doc_origin(doc, lines, [])), D, 'CI');
  const at = (key: string) => scan.placements.find((p) => p.key === key);
  assert.equal(at('origin')?.target, 'B16');
  assert.equal(at('origin')?.value, 'KOREA');
  assert.equal(at('marks')?.target, 'B17');
  assert.equal(at('inv_no')?.target, 'E3');
  // 품목 표 안(머리글~합계 줄)의 칸은 라벨로 읽지 않는다
  assert.ok(!scan.placements.some((p) => p.key !== 'item' && /^[A-Z]+1[0-4]$/.test(p.target)), JSON.stringify(scan.placements.map((p) => [p.key, p.target])));
});
