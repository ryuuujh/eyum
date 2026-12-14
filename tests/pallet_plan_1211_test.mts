// 12/11 팔레트 구성: 어느 팔레트에 몇 박스, 몇 팔레트 (Node 24, 앱 루트에서. 공용 DB·네트워크 없음)
import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';
registerHooks({ resolve(name, c, next) {
  if (name.endsWith('/account_session')) return { shortCircuit: true, url: 'data:text/javascript,export async function account_access_token(){return undefined}' };
  return next(name, c);
} });
const { pallet_plan, pallet_nos, pallet_range_text, product_lines } = await import('@/features/export_documents/calc');
const { to_source_product } = await import('@/features/export_documents/source');

const base = { code: 'A', name_ko: '가상 떡', name_en: 'Rice cake', net_content: 180, net_unit: 'g', hs6: '190230', hsk10: null, hs_pending: null,
  units_per_ctn: 16, ctn_net_kg: 2.88, ctn_gross_kg: 3.58, ctn_size_cm: { l: 40, w: 30, h: 20 } };
const doc = (items: Record<string, { pack: number }>) => ({ currency: 'USD', items: Object.fromEntries(Object.entries(items).map(([k, v]) => [k, { ctn: 0, price: 1, ...v }])) }) as never;

const shape = (plan: { groups: { from: number; to: number; items: { code: string; ctn_each: number; pack_each: number | null }[]; partial: boolean }[] }) =>
  plan.groups.map((g) => [g.from, g.to, g.items.map((i) => `${i.code}:${i.ctn_each}/${i.pack_each}`).join('+'), g.partial]);

test('표 순서대로 이어 채움: 위 제품 남은 박스가 든 팔레트에 다음 제품이 이어짐 (12/11 후속)', () => {
  const products = [{ ...base, pallet_ctn: 40 }, { ...base, code: 'B', name_ko: '가상 소스', pallet_ctn: 50 }];
  const lines = product_lines(products, doc({ A: { pack: 16 * 90 + 8 }, B: { pack: 16 * 50 } }));   // A 91박스(마지막 8개), B 50박스
  const plan = pallet_plan(lines);
  // A 91박스: #1–#2 40씩, #3에 11박스(마지막 박스 8개) → #3 남은 자리(1 − 11/40)에 B 36박스, B 나머지 14박스는 #4
  assert.equal(plan.total, 4);
  assert.deepEqual(shape(plan), [[1, 2, 'A:40/640', false], [3, 3, 'A:11/168+B:36/576', true], [4, 4, 'B:14/224', true]]);
  assert.equal(pallet_range_text(pallet_nos(plan, 'A')), '#1–#3');
  assert.equal(pallet_range_text(pallet_nos(plan, 'B')), '#3–#4');
});

test('박스 수가 딱 맞아도 덜 찬 박스가 든 마지막 팔레트는 따로', () => {
  const lines = product_lines([{ ...base, pallet_ctn: 10 }], doc({ A: { pack: 16 * 19 + 4 } }));   // 20박스, 마지막 박스 4개
  assert.deepEqual(shape(pallet_plan(lines)), [[1, 1, 'A:10/160', false], [2, 2, 'A:10/148', true]]);
});

test('제품끼리 섞어 담고, 자리가 모자라면 다음 팔레트로 나눔 (12/11 후속)', () => {
  // A 적재 40 · 50박스 → 꽉 찬 1 + 남은 10(팔레트 1/4), B 적재 20 · 30박스 → 꽉 찬 1 + 남은 10(1/2), C 적재 10 · 6박스(6/10)
  // #2: A 10(1/4) 뒤 남은 3/4에 B 15 → 꽉 참. #3: B 15(3/4) 뒤 남은 1/4에 C 2(0.2) → 0.05 남음. C 나머지 4는 #4
  const products = [{ ...base, pallet_ctn: 40 }, { ...base, code: 'B', name_ko: '나', pallet_ctn: 20 }, { ...base, code: 'C', name_ko: '다', pallet_ctn: 10 }];
  const plan = pallet_plan(product_lines(products, doc({ A: { pack: 16 * 50 }, B: { pack: 16 * 30 }, C: { pack: 16 * 6 } })));
  assert.equal(plan.total, 4);
  assert.deepEqual(shape(plan), [[1, 1, 'A:40/640', false], [2, 2, 'A:10/160+B:15/240', false], [3, 3, 'B:15/240+C:2/32', true], [4, 4, 'C:4/64', true]]);
  assert.equal(plan.groups[1].mixed, true);
  assert.deepEqual(plan.groups.map((g) => Math.round(g.fill * 100)), [100, 100, 95, 40]);   // 적재율
  assert.equal(pallet_range_text(pallet_nos(plan, 'C')), '#3–#4');
});

test('적재 박스 수가 없으면 계산에서 빼고 이유를 남김', () => {
  const lines = product_lines([{ ...base }, { ...base, code: 'B', name_ko: '나' }], doc({ A: { pack: 32 }, B: { pack: 32 } }));
  const plan = pallet_plan(lines);
  assert.equal(plan.total, 0);
  assert.deepEqual(plan.missing, [{ name: '가상 떡', why: '팔레트 적재 미등록' }, { name: '나', why: '팔레트 적재 미등록' }]);
});

test('제품 관리 통로: 팔레트 적재는 확인 상태와 상관없이 읽음 (12/11 후속)', () => {
  const p = (usable: boolean) => to_source_product({ code: 'A', name_ko: 'x',
    fields: [{ doc_key: 'pallet_ctn_count', field: 'pallet_ctn_count', raw: 40, usable, status_label: usable ? '확인됨' : '확인 필요' }],
    packs: { unit: { net_content: null, net_unit: null }, outer: { units_per_ctn: null, net_kg: null, gross_kg: null, size_cm: null },
      pallet: { l_cm: 110, w_cm: 110, layers: 5, ctn_count: 40 } } });
  assert.deepEqual([p(true).pallet_ctn, p(true).pallet_size_cm, p(true).pallet_layers], [40, { l: 110, w: 110 }, 5]);
  assert.deepEqual([p(false).pallet_ctn, p(false).pallet_size_cm, p(false).pallet_layers], [40, { l: 110, w: 110 }, 5]);
});

test('제품 관리 통로: 빈 팔레트 높이 h_cm · 무게 weight_kg (12/11 추가, 예전 통로처럼 없으면 null)', () => {
  const q = (pallet: object) => to_source_product({ code: 'A', name_ko: 'x', fields: [],
    packs: { unit: { net_content: null, net_unit: null }, outer: { units_per_ctn: null, net_kg: null, gross_kg: null, size_cm: null }, pallet } } as never);
  const r = q({ l_cm: 110, w_cm: 110, h_cm: 15, layers: 4, ctn_count: 28, weight_kg: 25 });
  assert.deepEqual([r.pallet_h_cm, r.pallet_kg], [15, 25]);
  const old = q({ l_cm: 110, w_cm: 110, layers: 4, ctn_count: 28 });
  assert.deepEqual([old.pallet_h_cm, old.pallet_kg], [null, null]);
  const none = q({ l_cm: 110, w_cm: 110, h_cm: null, layers: 4, ctn_count: 28, weight_kg: null });
  assert.deepEqual([none.pallet_h_cm, none.pallet_kg], [null, null]);
});

test('팔레트별 PL: 맨 왼쪽 Pallet No.로 팔레트 순서대로 묶고, 팔레트 정보가 없으면 지금 형식 (12/11)', async () => {
  const { form_data } = await import('@/features/export_documents/calc');
  const { fresh_doc } = await import('@/features/export_documents/defaults');
  const { download_cipl_xlsx, load_exceljs } = await import('@/features/export_documents/excel_export');
  // A 90박스(적재 40, 마지막 박스 8개) → #1–#2 40씩, #3에 A 10 + B 15(혼합), B 나머지 15는 #4. C는 적재 미등록 → 뒤에 "-"
  const products = [{ ...base, name_en: 'Rice cake A', pallet_ctn: 40 }, { ...base, code: 'B', name_ko: '나', name_en: 'Rice cake B', pallet_ctn: 20 }, { ...base, code: 'C', name_ko: '다', name_en: 'Rice cake C' }];
  const lines = product_lines(products, doc({ A: { pack: 16 * 89 + 8 }, B: { pack: 16 * 30 }, C: { pack: 16 * 2 } }));
  type Row = { desc: string; item_no?: number; box: number; pack: number; pallet_no?: string; pallet_rows?: number; pallet_merged?: boolean; parts?: { box: number; pack: number }[] };
  const on = () => { const d = fresh_doc(); d.pallet = { ...d.pallet, on: true }; return d; };   // [팔레트 적재] 켬 (12/11)
  const D = form_data(on() as never, 'fr' as never, lines, []) as unknown as { pl_by_pallet?: boolean; pallet_total?: number; pl: Row[] };
  assert.equal(D.pl_by_pallet, true);
  assert.equal(D.pallet_total, 4);
  assert.deepEqual(D.pl.map((x) => [x.pallet_no ?? '', x.pallet_rows ?? '', !!x.pallet_merged, x.desc.split(' ').slice(0, 3).join(' '), x.box, x.pack, (x.parts ?? []).map((q) => `${q.box}/${q.pack}`).join('+')]), [
    ['#1–#2\n(2 PLT)', 1, false, 'Rice cake A', 80, 1280, ''],
    ['#3', 3, false, 'Rice cake A', 10, 152, '9/144+1/8'],   // 덜 찬 박스가 든 줄은 두 줄
    ['', '', true, 'Rice cake B', 15, 240, ''],
    ['#4', 1, false, 'Rice cake B', 15, 240, ''],
    ['-', 1, false, 'Rice cake C', 2, 32, ''],
  ]);
  assert.deepEqual(D.pl.map((x) => x.item_no), [1, 1, 2, 2, 3]);   // 품목 No.는 CI 번호 (나뉜 제품은 같은 번호)
  // 합계는 지금 형식과 같음
  const plain = product_lines(products.map((p) => ({ ...p, pallet_ctn: null })), doc({ A: { pack: 16 * 89 + 8 }, B: { pack: 16 * 30 }, C: { pack: 16 * 2 } }));
  const P = form_data(on() as never, 'fr' as never, plain, []) as unknown as { pl_by_pallet?: boolean; pl: Row[] };
  assert.equal(P.pl_by_pallet, undefined);   // 팔레트 정보가 없으면 지금 형식
  assert.equal(P.pl.some((x) => x.pallet_no), false);
  // [팔레트 적재]를 끄면 팔레트 적재가 있어도 지금 형식 (12/11 요청)
  const O = form_data(fresh_doc() as never, 'fr' as never, lines, []) as unknown as { pl_by_pallet?: boolean; pl: Row[] };
  assert.equal(O.pl_by_pallet, undefined);
  assert.equal(O.pl.some((x) => x.pallet_no), false);
  const tot = (rows: Row[]) => [rows.reduce((a, x) => a + x.box, 0), rows.reduce((a, x) => a + x.pack, 0)];
  assert.deepEqual(tot(D.pl), tot(P.pl));
  // 엑셀 PL 시트: A22 "Pallet No.", A열 팔레트 번호, TOTAL 줄 "4 PLT"
  let buf: Blob | null = null;
  const g = globalThis as unknown as Record<string, unknown>;
  g.URL = Object.assign(URL, { createObjectURL: (b: Blob) => { buf = b; return 'blob:x'; }, revokeObjectURL: () => {} });
  g.document = { createElement: () => ({ click() {}, remove() {}, style: {} }), body: { appendChild() {} } };
  await download_cipl_xlsx(D as never);
  const ExcelJS = await load_exceljs();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await (buf as unknown as Blob).arrayBuffer());
  const ws = wb.getWorksheet('PL')!;
  assert.equal(ws.getCell('A22').value, 'Pallet No.');
  assert.equal(ws.getCell('B22').value, 'No.');
  assert.equal(ws.getCell('C22').value, 'Description of Goods');
  assert.equal(ws.getCell('D16').master.address, 'D16');   // Port of Loading A:C | Final Destination D:E
  assert.equal(ws.getCell('C16').master.address, 'A16');
  // 위쪽 왼쪽 A:F · 오른쪽 G:L (12/11 후속: Q'TY/CTN까지 왼쪽): SHIPPER A2:F7, Packing List No. G2:L2, Final Destination D16:F16
  assert.deepEqual(['F7', 'G2', 'L2', 'F16'].map((a) => ws.getCell(a).master.address), ['A2', 'G2', 'G2', 'D16']);
  const w = (c: number) => ws.getColumn(c).width ?? 0;
  // 열 너비 (12/11 요청): 수량 칸(F · G)이 Dimension 한 칸(H)보다 넓고, 위쪽은 반반이 아니어도 됨
  assert.ok(w(6) > w(8) && w(7) > w(8) && w(12) < 16);
  assert.deepEqual([23, 24, 26, 27, 28].map((r) => ws.getCell(`B${r}`).value), [1, 1, 2, 2, 3]);
  assert.match(String(ws.getCell('C23').value), /^Rice cake A/);
  const colA: string[] = [];
  for (let r = 23; r <= 32; r++) { const v = ws.getCell(`A${r}`); if (v.value != null && !(v.isMerged && v.master.address !== v.address)) colA.push(String(v.value)); }
  assert.deepEqual(colA.slice(0, 4), ['#1–#2\n(2 PLT)', '#3', '#4', '-']);
  // Box는 팔레트 1개당 (12/11): #1–#2 A 80박스 → Box/PLT 40, Pack = 2 × 40 × 16, TOTAL Box에 1 × 40 더함
  // 팔레트별 PL 칸 배치 (12/11): A Pallet No. · B No. · C 품명 · D HS · E CTN/PLT · F Q'TY/CTN · G Q'TY (EA) · H:I Dimension
  assert.deepEqual(['D22', 'E22', 'F22', 'G22', 'H22'].map((a) => ws.getCell(a).value), ['HS Code', 'CTN/PLT', "Q'TY/CTN", "Q'TY (EA)", 'Dimension (CM)']);
  assert.equal(ws.getCell('I22').master.address, 'H22');
  assert.equal(ws.getCell('E23').value, 40);
  assert.equal((ws.getCell('G23').value as { formula: string }).formula, '2*E23*F23');
  const tb = ws.getCell('E30').value as { formula: string; result: number };
  assert.match(tb.formula, /^SUM\(E23:E\d+\)\+1\*E23$/);
  assert.equal(tb.result, 122);
  assert.ok(colA.includes('4 PLT'), colA.join(' | '));
  assert.equal(ws.getCell('A25').master.address, 'A24');   // #3 팔레트(A 두 줄 + B 한 줄)는 세로로 합침
  assert.equal(ws.getCell('A26').master.address, 'A24');
});
