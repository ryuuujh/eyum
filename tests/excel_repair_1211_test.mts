// 12/11 엑셀 "내용에 문제가 있습니다… 복구하시겠습니까?" 원인: 서식 있는 글자(rich text)의 빈 조각 <t></t>
// Excel 16 복구 기록 "복구된 레코드: /xl/sharedStrings.xml 부분의 문자열 속성". 빈 조각을 빼면 정상으로 열림 (Node 24, 네트워크 없음)
import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';
import JSZip from 'jszip';
registerHooks({ resolve(name, c, next) {
  if (name.endsWith('/account_session')) return { shortCircuit: true, url: 'data:text/javascript,export async function account_access_token(){return undefined}' };
  return next(name, c);
} });
const { form_data, product_lines } = await import('@/features/export_documents/calc');
const { fresh_doc } = await import('@/features/export_documents/defaults');
const { download_cipl_xlsx } = await import('@/features/export_documents/excel_export');

async function xlsx(D: unknown): Promise<Buffer> {
  let blob: Blob | null = null;
  const g = globalThis as unknown as Record<string, unknown>;
  g.URL = Object.assign(URL, { createObjectURL: (b: Blob) => { blob = b; return 'blob:x'; }, revokeObjectURL: () => {} });
  g.document = { createElement: () => ({ click() {}, remove() {}, style: {} }), body: { appendChild() {} } };
  await download_cipl_xlsx(D as never);
  return Buffer.from(await (blob as unknown as Blob).arrayBuffer());
}

const p = { code: 'A', name_ko: '가', name_en: 'ALPHA', hs6: '190190', hsk10: '1901909091', hs_pending: null, net_content: 100, net_unit: 'g', units_per_ctn: 10, ctn_net_kg: 1, ctn_gross_kg: 1.5, ctn_size_cm: { l: 45, w: 30, h: 30 } };

for (const [name, items] of [['빈 새 문서', {}], ['제품 있는 문서', { A: { pack: 25, price: 2 } }]] as const) {
  test(`엑셀 서식 글자에 빈 조각이 없다: ${name}`, async () => {
    const d = { ...fresh_doc(), items } as never;
    const D = form_data(d, 'fr' as never, product_lines([p] as never, d), []);
    const zip = await JSZip.loadAsync(await xlsx(D));
    const ss = await zip.file('xl/sharedStrings.xml')!.async('string');
    const runs = ss.match(/<r>.*?<\/r>/gs) ?? [];
    assert.ok(runs.length > 0, '서식 글자가 있어야 시험이 의미 있음');
    const empty = runs.filter((r) => /<t(?: [^>]*)?(?:\/>|><\/t>)/.test(r));
    assert.deepEqual(empty, []);
  });
}
