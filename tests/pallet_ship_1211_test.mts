// 12/11 팔레트로 선적: 켜면 PL CBM은 팔레트 부피, G.W에 빈 팔레트 무게 (Node 24, 공용 DB·네트워크 없음)
// 12/13: CI/PL 팔레트 칸을 없애 팔레트 크기·빈 팔레트 높이·무게는 제품 관리 값만 쓴다. 예전 저장본의 송장별 값은 읽지 않는다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';
registerHooks({ resolve(name, c, next) {
  if (name.endsWith('/account_session')) return { shortCircuit: true, url: 'data:text/javascript,export async function account_access_token(){return undefined}' };
  return next(name, c);
} });
const calc = await import('@/features/export_documents/calc');
const { form_data, output_blockers, pallet_geometry, pallet_plan, pallet_size_of, product_lines } = calc;
const { fresh_doc } = await import('@/features/export_documents/defaults');
const { download_cipl_xlsx, load_exceljs } = await import('@/features/export_documents/excel_export');
const { text_width } = await import('@/features/export_documents/col_widths');

// 박스 40×30×20cm, 16개 든 박스 순 2.88 / 총 3.58kg. A: 팔레트 적재 40(단 수 없음), B: 적재 20 · 4단
const base = { code: 'A', name_ko: '가', name_en: 'Rice cake A', net_content: 180, net_unit: 'g', hs6: '190230', hsk10: null, hs_pending: null,
  units_per_ctn: 16, ctn_net_kg: 2.88, ctn_gross_kg: 3.58, ctn_size_cm: { l: 40, w: 30, h: 20 }, pallet_ctn: 40, pallet_size_cm: { l: 120, w: 100 }, pallet_h_cm: 15, pallet_kg: 20 };
const products = [base, { ...base, code: 'B', name_ko: '나', name_en: 'Rice cake B', pallet_ctn: 20, pallet_layers: 4 }];
const items = { A: { ctn: 0, price: 1, pack: 16 * 80 }, B: { ctn: 0, price: 1, pack: 16 * 10 } };
const make = (pallet: object) => {
  const d = fresh_doc() as Record<string, unknown>;
  d.items = items;
  d.pallet = { on: true, l: null, w: null, h: null, kg: null, ...pallet };
  return d as never;
};
const lines = product_lines(products as never, { currency: 'USD', items } as never);
// 제품 관리에 빈 팔레트 높이·무게가 없는 경우
const no_hk = product_lines(products.map((p) => ({ ...p, pallet_h_cm: null, pallet_kg: null })) as never, { currency: 'USD', items } as never);

test('적재 높이 = 빈 팔레트 높이 + 단 수 × 박스 높이, 크기는 비우면 제품 관리 팔레트 크기', () => {
  const plan = pallet_plan(lines);
  const { geo, missing } = pallet_geometry(make({}), lines, plan);
  assert.deepEqual(missing, []);
  // A: 120×100 바닥에 40×30 박스 한 단 9개(3×3, 돌리면 4×2=8) → 40박스 5단 → 15 + 100 = 115cm, 1.2×1.0×1.15 = 1.38㎥
  // B: 적재 20 · 4단 → 한 단 5개, 10박스 2단 → 15 + 40 = 55cm
  assert.deepEqual(geo!.groups.map((g) => [g.h, Number(g.cbm_each.toFixed(3))]), [[115, 1.38], [55, 0.66]]);
  assert.deepEqual([geo!.l, geo!.w], [120, 100]);
});

test('켜면 PL Dimension·CBM이 팔레트 기준, 빈 팔레트 무게는 줄·품목 G.W 없이 TOTAL G.W에만 · 끄면 박스 기준', async () => {
  const D = form_data(make({}), 'fr' as never, lines, []) as never as { pl: Record<string, unknown>[]; pl_plain?: Record<string, unknown>[]; pallet_kg?: number };
  const row = (x: Record<string, unknown>) => [x.pallet_no ?? '', x.dim, x.cbm, x.dim_span ?? '', !!x.dim_merged, x.gw];
  // 품목 G.W는 그대로 (A 80박스 286.4, B 10박스 35.8), 팔레트 줄 없음. 빈 팔레트 20kg × 3 = 60은 pallet_kg로 TOTAL에만 (12/11 요청)
  assert.deepEqual(D.pl.map(row), [
    ['#1–#2\n(2 PLT)', '120×100×115', 2.76, 1, false, 286.4],
    ['#3', '120×100×55', 0.66, 1, false, 35.8],
  ]);
  assert.equal(D.pallet_kg, 60);
  const off = form_data(make({ on: false }), 'fr' as never, lines, []) as never as { pl: Record<string, unknown>[] };
  assert.deepEqual(off.pl.map((x) => [x.dim, x.cbm, x.gw]), [['40×30×20', 1.92, 286.4], ['40×30×20', 0.24, 35.8]]);
  const gw = (rows: Record<string, unknown>[]) => Math.round(rows.reduce((a, x) => a + Number(x.gw), 0) * 100) / 100;
  assert.equal(gw(D.pl), gw(off.pl));
  // 업로드 양식용 지금 형식 줄: CI와 같은 순서, 품목 G.W 그대로
  assert.deepEqual(D.pl_plain!.map((x) => [String(x.desc).slice(0, 11), x.gw]), [['Rice cake A', 286.4], ['Rice cake B', 35.8]]);
  assert.equal(gw(D.pl_plain!), gw(D.pl));
  // 엑셀: I·J열 팔레트 크기·CBM, 팔레트 줄 없음, TOTAL CBM 3.42 · G.W에 60kg 포함
  let buf: Blob | null = null;
  const g = globalThis as unknown as Record<string, unknown>;
  g.URL = Object.assign(URL, { createObjectURL: (b: Blob) => { buf = b; return 'blob:x'; }, revokeObjectURL: () => {} });
  g.document = { createElement: () => ({ click() {}, remove() {}, style: {} }), body: { appendChild() {} } };
  await download_cipl_xlsx(D as never);
  const ExcelJS = await load_exceljs();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await (buf as unknown as Blob).arrayBuffer());
  const ws = wb.getWorksheet('PL')!;
  assert.deepEqual([23, 24].map((r) => [ws.getCell(`H${r}`).value, ws.getCell(`J${r}`).value, ws.getCell(`K${r}`).value, ws.getCell(`L${r}`).value]),
    [['120×100×115', 2.76, 230.4, 286.4], ['120×100×55', 0.66, 28.8, 35.8]]);
  assert.equal(ws.getCell('B25').value, null);   // 팔레트 줄 없음
  const tot = ws.getCell('J26').value as { result: number }, gtot = ws.getCell('L26').value as { formula: string; result: number };
  assert.equal(tot.result, 3.42);
  assert.equal(gtot.formula, 'SUM(L23:L24)+60');   // TOTAL G.W = 품목 G.W 합 + 빈 팔레트 무게
  assert.equal(gtot.result, gw(D.pl) + 60);
  // 단위는 TOTAL 숫자 옆 한 칸에 (12/11 요청, 값은 숫자 · 표시 형식에 단위), 단위 줄 없음
  assert.deepEqual(['E', 'G', 'J', 'K', 'L'].map((c) => ws.getCell(`${c}26`).numFmt), ['#,##0" CTNS"', '#,##0" EA"', '0.000" CBM"', '#,##0.00" KGS"', '#,##0.00" KGS"']);
  assert.deepEqual(['E', 'G', 'J', 'K', 'L'].map((c) => ws.getCell(`${c}27`).value), [null, null, null, null, null]);
  assert.equal(ws.getCell('I23').master.address, 'H23');   // Dimension H:I
  // 묶은 줄 CTN/PLT: 팔레트 1개당 40, 숫자만 · 팔레트 무게 내역 줄 없음 (12/11 요청)
  assert.equal(ws.getCell('E23').value, 40);
  assert.equal(ws.getCell('E23').numFmt, '#,##0');
  assert.equal(ws.getCell('E28').value, null);
});

test('제품 관리 빈 팔레트 높이·무게를 쓰고, 예전 저장본의 송장별 값은 읽지 않음 · 제품마다 다르면 안내 (12/11 · 12/13)', () => {
  const { cipl_issues } = calc;
  const ps = products;
  const ls = product_lines(ps as never, { currency: 'USD', items } as never);
  const plan = pallet_plan(ls);
  const blank = make({ h: null, kg: null });
  const { geo, missing } = pallet_geometry(blank, ls, plan);
  assert.deepEqual(missing, []);
  assert.deepEqual([geo!.base_h, geo!.kg, geo!.groups.map((g) => g.h)], [15, 20, [115, 55]]);
  assert.equal((form_data(blank, 'fr' as never, ls, []) as never as { pallet_kg: number }).pallet_kg, 60);
  assert.deepEqual(output_blockers(blank, ls, []).filter((m) => m.startsWith('팔레트')), []);
  assert.deepEqual(pallet_size_of(blank, ls).from, ['l', 'w', 'h', 'kg']);
  // 예전 저장본에 송장별 값이 남아 있어도 읽지 않음(화면에서 고칠 수 없는 값이 서류에 찍히지 않게)
  assert.deepEqual([pallet_geometry(make({ l: 100, w: 80, h: 12, kg: 30 }), ls, plan).geo!.kg, pallet_geometry(make({ l: 100, w: 80, h: 12, kg: 30 }), ls, plan).geo!.l], [20, 120]);
  // 제품마다 무게가 다르면 첫 제품 값 + 안내 (저장은 막지 않음)
  const mix = product_lines([ps[0], { ...ps[1], pallet_kg: 25 }] as never, { currency: 'USD', items } as never);
  assert.equal(pallet_geometry(blank, mix, pallet_plan(mix)).geo!.kg, 20);
  assert.ok(cipl_issues(blank, 'fr' as never, mix, []).some((m) => m.includes('팔레트 1개 무게이(가) 제품마다 달라')));
  assert.ok(cipl_issues(make({ kg: 22 }), 'fr' as never, mix, []).some((m) => m.includes('제품 관리 값을 맞춰 주세요')), '송장 값으로는 안내가 사라지지 않음');
});

test('PL 계산 설명 (12/11 요청): 팔레트 CBM · Dimension은 팔레트 크기와 적재 높이, 중량은 박스 값 × 박스 수 · 덜 찬 박스는 나눠 계산', () => {
  const D = form_data(make({}), 'fr' as never, lines, []) as never as { pl: { how?: Record<string, string>; parts?: { how?: Record<string, string> }[] }[] };
  assert.equal(D.pl[0].how!.cbm, '1.2 × 1 × 1.15 m = 1.380 CBM/팔레트 × 2팔레트 = 2.760 CBM');
  assert.equal(D.pl[0].how!.dim, '팔레트 120×100cm, 높이 115cm = 빈 팔레트 15cm + 박스 20cm × 5단(40박스, 한 단 9박스)');
  assert.equal(D.pl[0].how!.nw, '박스 N.W. 2.88kg × 80박스 = 230.40kg');
  // 팔레트 없이: 박스 CBM, 덜 찬 박스 (16개 입수에 20개 → 16 + 4)
  const odd = product_lines([base] as never, { currency: 'USD', items: { A: { ctn: 0, price: 1, pack: 20 } } } as never);
  const P = form_data(make({ on: false }), 'fr' as never, odd, []) as never as typeof D;
  const [full, part] = P.pl[0].parts!.map((q) => q.how!);
  assert.equal(full.cbm, '40×30×20cm = 0.024 CBM/박스 × 1박스 = 0.024 CBM');
  assert.equal(part.nw, '박스 N.W. 2.88kg × 4개/16개 = 0.72kg (덜 찬 박스)');
  assert.match(part.gw, /^N\.W\. 0\.72kg \+ 포장 무게 \(박스 G\.W\. 3\.58 − 박스 N\.W\. 2\.88\)kg = 1\.42kg$/);
});

test('팔레트 적재를 끈 PL 엑셀 (12/11 요청): 위쪽 A:G | H:L(Q\'TY/CTN까지 왼쪽), Port 줄 A:D | E:G, 머리글·TOTAL이 잘리지 않는 열 너비', async () => {
  const D = form_data(make({ on: false }), 'fr' as never, lines, []);
  let buf: Blob | null = null;
  const g = globalThis as unknown as Record<string, unknown>;
  g.URL = Object.assign(URL, { createObjectURL: (b: Blob) => { buf = b; return 'blob:x'; }, revokeObjectURL: () => {} });
  g.document = { createElement: () => ({ click() {}, remove() {}, style: {} }), body: { appendChild() {} } };
  await download_cipl_xlsx(D as never);
  const ExcelJS = await load_exceljs();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await (buf as unknown as Blob).arrayBuffer());
  const ws = wb.getWorksheet('PL')!;
  assert.deepEqual(['G7', 'H2', 'L2', 'D16', 'G16'].map((a) => ws.getCell(a).master.address), ['A2', 'H2', 'H2', 'A16', 'E16']);
  assert.deepEqual(['F22', 'G22', 'H22', 'I22', 'K22'].map((a) => ws.getCell(a).value), ['CTN', "Q'TY/CTN", "Q'TY (EA)", 'Dimension (CM)', 'N.W. (KGS)']);
  const w = (c: number) => ws.getColumn(c).width ?? 0;
  // 머리글 · TOTAL("… CTNS" · "… KGS")이 열 너비 안에 들어감 (12/11 요청: "Dimension (CM)"이 잘림)
  for (const c of [1, 5, 6, 7, 8, 9, 10, 11, 12]) for (const r of [22, 26]) {
    const t = ws.getCell(r, c).text;
    if (t) assert.ok(text_width(t, true) <= w(c) + 0.01, `${ws.getCell(r, c).address} "${t}" ${text_width(t, true).toFixed(1)} > ${w(c)}`);
  }
  assert.ok(w(9) >= text_width('Dimension (CM)', true));
  // PL은 가로 A4, CI는 세로 (12/11 요청)
  assert.deepEqual([ws.pageSetup.orientation, wb.getWorksheet('CI')!.pageSetup.orientation], ['landscape', 'portrait']);
  const left = [1, 2, 3, 4, 5, 6, 7].reduce((a, c) => a + w(c), 0), right = [8, 9, 10, 11, 12].reduce((a, c) => a + w(c), 0);
  assert.ok(left / (left + right) > 0.4 && left / (left + right) < 0.6);
});

test('혼합 팔레트 높이: 박스 크기가 같으면 품목을 합쳐 층수를 셈, 다르면 따로 (12/11 검토: 9+1+18=28박스 → 7박스 × 4단)', () => {
  const c7 = { ...base, pallet_ctn: 28, pallet_layers: 4 };
  const ps = [c7, { ...c7, code: 'C', name_ko: '다' }, { ...c7, code: 'D', name_ko: '라', ctn_size_cm: { l: 40, w: 30, h: 25 } }];
  const ls = product_lines(ps as never, { currency: 'USD', items: { A: { ctn: 1, price: 1 }, C: { ctn: 1, price: 1 }, D: { ctn: 1, price: 1 } } } as never);
  const g = (its: [string, number][]) => ({ from: 1, to: 1, count: 1, mixed: true, partial: false, fill: 0,
    items: its.map(([code, n]) => ({ code, name: code, ctn_each: n, pack_each: null })) });
  const h = (its: [string, number][]) => pallet_geometry(make({}), ls, { groups: [g(its)], total: 1, missing: [] } as never).geo!.groups[0].h;
  assert.equal(h([['A', 9], ['A', 1], ['C', 18]]), 15 + 4 * 20);   // 따로 세면 2+1+3 = 6단(135cm)
  assert.equal(h([['A', 9], ['D', 18]]), 15 + 2 * 20 + 3 * 25);   // 박스 높이가 다르면 따로
});

test('켰는데 팔레트 정보가 비었거나 높이를 못 구하면 저장을 막음', () => {
  const b = (pallet: object, ls = lines) => output_blockers(make(pallet), ls, []).filter((m) => m.startsWith('팔레트'));
  assert.deepEqual(b({}, no_hk), ['팔레트 정보 미입력: 빈 팔레트 높이, 팔레트 1개 무게 (제품 관리 › 수출 · 물류 › 팔레트)']);
  assert.deepEqual(b({}), []);
  const no_size = product_lines([{ ...base, ctn_size_cm: null }] as never, { currency: 'USD', items } as never);
  assert.match(b({}, no_size)[0], /팔레트 적재 높이 계산 불가: 가/);
  assert.deepEqual(b({ on: false }, no_hk), []);
});

test('체크만 하면 Dimension은 바로 팔레트 크기 (높이·무게를 넣기 전에도), 팔레트 무게는 넣은 뒤 G.W에 (12/11)', () => {
  const D = form_data(make({}), 'fr' as never, no_hk, []) as never as { pl: Record<string, unknown>[] };
  // 빈 팔레트 높이 없이 박스 높이만: A 5단 100cm, B 2단 40cm
  assert.deepEqual(D.pl.map((x) => [x.dim, x.cbm, x.gw]), [['120×100×100', 2.4, 286.4], ['120×100×40', 0.48, 35.8]]);
  assert.equal((D as { pallet_kg?: number }).pallet_kg, undefined);   // 무게를 넣기 전에는 더하지 않음
  assert.deepEqual(output_blockers(make({}), no_hk, []).filter((m) => m.startsWith('팔레트')), ['팔레트 정보 미입력: 빈 팔레트 높이, 팔레트 1개 무게 (제품 관리 › 수출 · 물류 › 팔레트)']);
});

test('수출신고서 총중량도 PL TOTAL G.W와 같게 빈 팔레트 무게 포함 (12/11)', async () => {
  const { build_declaration } = await import('@/features/export_declaration/rules');
  const find = (d: unknown): string => JSON.stringify(d).match(/"label":"총중량"[^}]*?"value":"([^"]+)"/)?.[1] ?? JSON.stringify(d).match(/총중량[^}]*?(\d[\d,]*\.\d{2})/)?.[1] ?? '';
  const on = find(build_declaration({ doc: make({}), country: 'fr', lines, acc: [], cipl_blocked: false } as never));
  const off = find(build_declaration({ doc: make({ on: false }), country: 'fr', lines, acc: [], cipl_blocked: false } as never));
  assert.equal(on, '382.20');
  assert.equal(off, '322.20');
});

test('팔레트별 PL의 부속물품 줄: Case No. 표기, No.(CI 품목 번호)는 같은 물품이 처음 나오는 줄에만 (12/13)', async () => {
  const { accessory_lines } = calc;
  const { normalize_doc } = await import('@/features/export_documents/storage');
  const acc = (id: string) => ({ option_id: id, name_ko: `부속 ${id}`, option_name: '', name_en: `ACC ${id}`, hs6: '491110', hsk10: '4911100000', hs_pending: null,
    units_per_ctn: 100, ctn_net_kg: 10, ctn_gross_kg: 11, ctn_size_cm: null });
  const src = [acc('X'), acc('Y')];
  const doc = normalize_doc({ ...(make({}) as object), accessories: { X: { qty: 0, price: 0 }, Y: { qty: 0, price: 0 } },
    acc_cartons: [{ ctn: '1', id: 'X', qty: 13 }, { ctn: '1', id: 'Y', qty: 5 }, { ctn: '2', id: 'X', qty: 5 }, { ctn: '2', id: 'Y', qty: 2 }] });
  const D = form_data(doc, 'fr' as never, lines, accessory_lines(src as never, doc)) as never as { pl: Record<string, unknown>[] };
  const accs = D.pl.filter((x) => x.acc);
  // 제품 2품목 뒤라 X = 3, Y = 4. 2번 박스에서는 번호를 비움
  assert.deepEqual(accs.map((x) => [x.item_no ?? '', x.desc]), [
    [3, 'ACC X (Case No. 1)'], [4, 'ACC Y (Case No. 1)'], ['', 'ACC X (Case No. 2)'], ['', 'ACC Y (Case No. 2)'],
  ]);
});
