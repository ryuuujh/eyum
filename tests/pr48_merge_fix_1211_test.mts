// PR #48 머지 전 검토(2026-12-11) 수정 확인: 팔레트를 켰을 때 합계 G.W가 SUM 수식인 PL 양식, PL PDF 한 쪽 맞춤 비율, 저장 이름 200자.
// 가상 제품만 쓰고 공용 DB·네트워크는 쓰지 않는다.
// 실행: node --conditions=react-server --import ./tests/ts_resolve_hook.mjs --test tests/pr48_merge_fix_1211_test.mts
import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';
registerHooks({ resolve(name, c, next) {
  if (name.endsWith('/account_session')) return { shortCircuit: true, url: 'data:text/javascript,export async function account_access_token(){return undefined}; export function account_client(){return null}' };
  return next(name, c);
} });
const { form_data, product_lines, doc_origin } = await import('@/features/export_documents/calc');
const { fresh_doc } = await import('@/features/export_documents/defaults');
const { scan_template, fill_values } = await import('@/features/export_documents/template_fill');
const { load_exceljs } = await import('@/features/export_documents/excel_export');
const { pl_fit_zoom, PL_MIN_ZOOM } = await import('@/features/export_documents/print_fit');

// pallet_ship_1211_test와 같은 가상 제품: A 80박스(G.W 286.4) · B 10박스(35.8), 빈 팔레트 20kg × 3개 = 60kg
const base = { code: 'A', name_ko: '가', name_en: 'Rice cake A', net_content: 180, net_unit: 'g', hs6: '190230', hsk10: null, hs_pending: null,
  units_per_ctn: 16, ctn_net_kg: 2.88, ctn_gross_kg: 3.58, ctn_size_cm: { l: 40, w: 30, h: 20 }, pallet_ctn: 40, pallet_size_cm: { l: 120, w: 100 }, pallet_h_cm: 15, pallet_kg: 20 };
const products = [base, { ...base, code: 'B', name_ko: '나', name_en: 'Rice cake B', pallet_ctn: 20, pallet_layers: 4 }];
const items = { A: { ctn: 0, price: 1, pack: 16 * 80 }, B: { ctn: 0, price: 1, pack: 16 * 10 } };
// 12/13: 빈 팔레트 높이·무게는 제품 관리 값(CI/PL 팔레트 칸 삭제)
const doc = () => { const d = fresh_doc() as Record<string, unknown>; d.items = items; d.pallet = { on: true, l: null, w: null, h: null, kg: null }; return d as never; };
const lines = product_lines(products as never, { currency: 'USD', items } as never);

/** 합계 줄 G.W가 =SUM(품목 줄)인 PL 양식. rows = 품목 줄 수 */
async function sum_template(rows: number) {
  const ExcelJS = await load_exceljs();
  const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('PL');
  ws.getCell('A1').value = 'PACKING LIST';
  ['No.', 'Description', "Q'ty", 'N.W', 'G.W'].forEach((t, i) => { ws.getCell(10, i + 1).value = t; });
  const last = 10 + rows;
  ws.getCell(last + 1, 2).value = 'TOTAL';
  ws.getCell(last + 1, 3).value = { formula: `SUM(C11:C${last})` } as never;
  ws.getCell(last + 1, 4).value = { formula: `SUM(D11:D${last})` } as never;
  ws.getCell(last + 1, 5).value = { formula: `SUM(E11:E${last})` } as never;
  return wb.xlsx.writeBuffer();
}

test('팔레트 켬 + 합계 G.W가 SUM 수식인 양식: 품목 다음 줄에 빈 팔레트 줄을 넣어 수식 결과가 CI 합계 G.W와 같고 내려받기가 막히지 않음', async () => {
  const D = form_data(doc(), 'fr' as never, lines, []);
  assert.equal((D as { pallet_kg?: number }).pallet_kg, 60);
  const scan = await scan_template(await sum_template(4) as ArrayBuffer, fill_values(D, doc_origin(doc(), lines, [])), D, 'PL');
  assert.deepEqual(scan.formula_issues, []);
  const at = (t: string) => scan.placements.find((p) => p.target === t)?.value;
  assert.equal(at('B13'), 'EMPTY PALLET (3 PLT)');
  assert.equal(at('E13'), 60);
  // 수식은 그대로 두고 결과만 CI 합계 G.W(품목 322.2 + 팔레트 60)로
  assert.equal(scan.placements.find((p) => p.target === 'E15' && p.formula)?.value, 382.2);
  assert.ok(scan.tables[0].notes.some((n) => n.includes('빈 팔레트 무게 60kg 줄')));
});

test('팔레트 켬 + 빈 줄 없는 SUM 양식: 수식 불일치로 막고, 줄을 더 만들라는 안내', async () => {
  const D = form_data(doc(), 'fr' as never, lines, []);
  const scan = await scan_template(await sum_template(2) as ArrayBuffer, fill_values(D, doc_origin(doc(), lines, [])), D, 'PL');
  assert.ok(scan.formula_issues.some((x) => /G\.W/.test(x) && x.includes('≠ CI 382.2')), JSON.stringify(scan.formula_issues));
  assert.ok(scan.tables[0].notes.some((n) => n.includes('넣을 빈 줄이 없어')));
});

test('팔레트 끔: 빈 팔레트 줄을 넣지 않음 (예전 결과 그대로)', async () => {
  const off = (() => { const d = fresh_doc() as Record<string, unknown>; d.items = items; return d as never; })();
  const D = form_data(off, 'fr' as never, lines, []);
  const scan = await scan_template(await sum_template(4) as ArrayBuffer, fill_values(D, doc_origin(off, lines, [])), D, 'PL');
  assert.deepEqual(scan.formula_issues, []);
  assert.ok(!scan.placements.some((p) => String(p.value).startsWith('EMPTY PALLET')));
});

test('PL PDF 한 쪽 맞춤 비율: 들어가면 1, 조금 넘치면 줄임, 70%로도 안 들어가면 1(여러 쪽)', () => {
  const page = 700;
  assert.equal(pl_fit_zoom(650, page), 1);
  assert.equal(pl_fit_zoom(700, page), 1);
  assert.equal(pl_fit_zoom(800, page), 0.875);
  assert.ok(pl_fit_zoom(1000, page) >= PL_MIN_ZOOM && pl_fit_zoom(1000, page) < 1);
  assert.equal(pl_fit_zoom(1100, page), 1);
});

test('저장 이름 200자: 자동 이름은 200자로 자르고, 한글·이모지도 글자 수로 센다 (DB char_length와 같음)', async () => {
  const { fit_title, TITLE_MAX } = await import('@/features/export_documents/document_saves');
  assert.equal(TITLE_MAX, 200);
  assert.equal(fit_title('  짧은 이름  '), '짧은 이름');
  const long = '가'.repeat(250);
  assert.equal(Array.from(fit_title(long)).length, 200);
  const emoji = '🍙'.repeat(201);
  assert.equal(Array.from(fit_title(emoji)).length, 200);
  assert.ok(!fit_title(emoji).includes('�'));
});

test('HOME 이어서 할 작업: CI/PL 공급자가 refresh로 계정 DB 임시 저장을 먼저 받는다', async () => {
  const { readFileSync } = await import('node:fs');
  const card = readFileSync(new URL('../src/features/home/work_items_card.tsx', import.meta.url), 'utf8');
  const provider = card.slice(card.indexOf('const cipl_provider'), card.indexOf('});', card.indexOf('const cipl_provider')));
  assert.match(provider, /refresh: cipl_work\.refresh_incomplete_work,/);
  // 연결 설정이 없으면(account_client() = null) refresh는 오류 없이 끝나고 이 브라우저 저장소를 읽는다
  const { load_work_items } = await import('@/features/home/work_items_load');
  const cipl_work = await import('@/features/export_documents/home_work_items');
  const r = await load_work_items([{ label: 'CI/PL', list_incomplete: () => cipl_work.list_incomplete_work('guest'), refresh: cipl_work.refresh_incomplete_work }]);
  assert.deepEqual(r.failed, []);
});
