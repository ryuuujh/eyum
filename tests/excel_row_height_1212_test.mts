// 12/12 CI 엑셀 위쪽 칸 높이: 고정 높이라 긴 주소·여러 줄이 잘리던 문제. 내용 줄 수로 높이를 정하는지 (가상 값, 네트워크 없음)
// 실행: node --conditions=react-server --import ./tests/ts_resolve_hook.mjs --test tests/excel_row_height_1212_test.mts  (XLSX_OUT=경로 이면 파일도 저장)
import assert from 'node:assert/strict';
import test from 'node:test';
import { writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import ExcelJS from 'exceljs';
registerHooks({ resolve(name, c, next) {
  if (name.endsWith('/account_session')) return { shortCircuit: true, url: 'data:text/javascript,export async function account_access_token(){return undefined}' };
  return next(name, c);
} });
const { form_data, product_lines } = await import('@/features/export_documents/calc');
const { fresh_doc } = await import('@/features/export_documents/defaults');
const { download_cipl_xlsx, text_lines } = await import('@/features/export_documents/excel_export');

async function xlsx(D: unknown): Promise<Buffer> {
  let blob: Blob | null = null;
  const g = globalThis as unknown as Record<string, unknown>;
  g.URL = Object.assign(URL, { createObjectURL: (b: Blob) => { blob = b; return 'blob:x'; }, revokeObjectURL: () => {} });
  g.document = { createElement: () => ({ click() {}, remove() {}, style: {} }), body: { appendChild() {} } };
  await download_cipl_xlsx(D as never);
  return Buffer.from(await (blob as unknown as Blob).arrayBuffer());
}
const p = { code: 'A', name_ko: '가', name_en: 'TEST CAKE 110g', hs6: '190190', hsk10: '1901909091', hs_pending: null, net_content: 110, net_unit: 'g', units_per_ctn: 10, ctn_net_kg: 1, ctn_gross_kg: 1.5, ctn_size_cm: { l: 45, w: 30, h: 30 } };

test('긴 주소·여러 줄도 CI 위쪽 칸 높이가 내용 줄 수 이상', async () => {
  const base = fresh_doc() as never as Record<string, unknown>;
  const d = { ...base, items: { A: { pack: 200, price: 1 } }, inv_no: '12', notify: 'TEST NOTIFY', vessel: '12', payment: 'Payment via T/T within 30 days after receipt of goods.',
    shipper: { name: 'TEST EXPORTER', reg: '000-00-00000', addr: 'B1, Units 0000-1 and 0000, 000 Test-ro, Test-gu, Test-si, Gyeonggi-do, Republic of Korea', attn: 'Test Person', tel: '+82-10-0000-0000', email: 'test@example.com' },
    buyer: { ...(base.buyer as object), company: 'Test Buyer SAS', tax_code: 'FR00 000 000 000', line1: '27 bis Rue de Test, Résidence Les Jardins de Test, Bâtiment C, Escalier 2, 4e étage, Appartement 412', city: 'Paris', postal: '75011', contact: 'Test Contact', phone: '+33 1 00 00 00 00', email: 'contact@example.com' },
  } as never;
  const D = form_data(d, 'fr' as never, product_lines([p] as never, d), []);
  const buf = await xlsx(D);
  if (process.env.XLSX_OUT) writeFileSync(process.env.XLSX_OUT, buf);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  const ws = wb.worksheets[0];
  const wl = [1, 2, 3].reduce((a, c) => a + (ws.getColumn(c).width ?? 10), 0);
  const ship_lines = text_lines(D.shipper.map(([l, v]: [string, string]) => l + v).join('\n'), wl);
  const cons_lines = text_lines(D.consignee.map(([l, v]: [string, string]) => l + v).join('\n'), wl);
  assert.ok(ship_lines >= 7, `SHIPPER 주소가 줄바꿈돼 7줄 이상 (${ship_lines})`);
  assert.ok(ws.getRow(2).height! + ws.getRow(3).height! >= ship_lines * 15, 'SHIPPER 칸(2~3행) 높이');
  assert.ok(ws.getRow(4).height! >= cons_lines * 15, 'CONSIGNEE 칸(4행) 높이');
  for (const r of [2, 5, 6, 7]) assert.ok(ws.getRow(r).height! >= 2 * 15, `${r}행: 제목 + 값 두 줄`);
});
