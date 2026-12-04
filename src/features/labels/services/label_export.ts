import type { DraftRow } from './label_generator';
import type { review_nutrition_label } from './nutrition_label';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시 (pdf_review_document.ts와 같은 방식)
import { text_segments } from './text_segments.ts';

// 12/3 PM 요청: 라벨 탭 오른쪽 위 [엑셀]·[PDF] 내보내기.
// 엑셀: 화면 라벨 미리보기와 같은 문구(줄별 항목·라벨 문구·한국어 뜻·상태)와 영양표. exceljs는 내려받을 때만 불러온다(CI/PL 탭과 같은 방식).
// 내보낸 파일도 검토용 초안이다(법적 승인·인쇄 확정 아님). 파일 안에 그 사실을 한 줄 남긴다.
type Nutrition = ReturnType<typeof review_nutrition_label>;
export type ExportMeta = { product_name: string; country: 'fr' | 'sg'; pack: 'unit' | 'outer'; area: { width_mm: number; height_mm: number } | null; now: Date };

// 필수 문구 목록의 상태 배지와 같은 이름.
export function status_name(row: DraftRow): string {
  if (row.status === 'edited') return '직접 수정';
  if (row.source_fill?.translate) return '번역 필요';
  if (row.ai && !row.ai.uncertain && row.status === 'candidate') return 'AI 번역';
  if (row.status === 'pending') return '확인 필요';
  return row.mock_translation ? '모의 번역' : '자동 생성';
}
const country_names = { fr: '프랑스', sg: '싱가포르' } as const;
const pack_names = { unit: '개별포장', outer: '외박스' } as const;
const two = (n: number) => String(n).padStart(2, '0');
const stamp = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;

// 엑셀 한 장에 들어갈 값(행 단위). 테스트할 수 있게 exceljs와 분리했다.
export function label_sheet_rows(rows: DraftRow[], nutrition: Nutrition | null, meta: ExportMeta) {
  const info: [string, string][] = [
    ['제품', meta.product_name],
    ['수출국', country_names[meta.country]],
    ['포장', pack_names[meta.pack]],
    ['라벨 부착 면적', meta.area ? `${meta.area.width_mm} × ${meta.area.height_mm} mm` : '미입력'],
    ['내보낸 시각', stamp(meta.now)],
    ['비고', '검토용 초안 · 법적 승인·인쇄 확정 아님'],
  ];
  const header = ['번호', '항목', '라벨 표시 항목', '라벨 문구', '한국어 뜻', '상태'];
  const lines = rows.map((row, i) => [String(i + 1), row.label_ko, row.title,
    row.key === 'nutrition' && !row.text && nutrition ? '아래 영양표' : row.text,
    row.ai ? `${row.ai.source_lang === 'ko' ? '한국어' : '영문'} 원문: ${row.ai.source_text} · AI 역번역: ${row.ai.back_ko}` : row.meaning ?? '', row.text || (row.key === 'nutrition' && nutrition) ? status_name(row) : '미입력']);
  const nutrition_title = nutrition ? `${nutrition.title} (${nutrition.basis}) · 검토용` : null;
  const nutrition_rows = nutrition ? nutrition.rows.map(n => [n.name, n.ko, n.value ?? '확인 필요']) : [];
  return { info, header, lines, nutrition_title, nutrition_rows };
}
export function export_file_name(meta: ExportMeta, ext: 'xlsx' | 'pdf'): string {
  const d = meta.now;
  const name = `라벨_${meta.product_name}_${country_names[meta.country]}_${pack_names[meta.pack]}_${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}`;
  return `${name.replace(/[\\/:*?"<>|\s]+/g, '_')}.${ext}`;
}

export async function download_label_xlsx(rows: DraftRow[], nutrition: Nutrition | null, meta: ExportMeta): Promise<string> {
  const ExcelJS = (await import('exceljs')).default;
  const data = label_sheet_rows(rows, nutrition, meta);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('라벨');
  [6, 14, 28, 60, 40, 12].forEach((w, i) => (ws.getColumn(i + 1).width = w));
  const wrap = { wrapText: true, vertical: 'top' } as const;
  for (const [k, v] of data.info) { const r = ws.addRow([k, '', v]); ws.mergeCells(r.number, 1, r.number, 2); r.getCell(1).font = { bold: true }; }
  ws.addRow([]);
  const head = ws.addRow(data.header);
  head.font = { bold: true };
  head.eachCell(c => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEFF3F1' } }; c.border = { bottom: { style: 'thin' } }; });
  // 12/4: 알레르기 원재료 굵게(미리보기와 같은 위치)를 서식 있는 글자로 넣는다.
  for (const [i, line] of data.lines.entries()) {
    const r = ws.addRow(line);
    r.eachCell(c => { c.alignment = wrap; });
    const row = rows[i];
    if (row?.text && row.emphasis?.length) r.getCell(4).value = { richText: text_segments(row.text, row.emphasis).map(seg => ({ text: seg.text, font: { bold: seg.bold } })) };
  }
  if (data.nutrition_title) {
    ws.addRow([]);
    const t = ws.addRow(['', data.nutrition_title]); ws.mergeCells(t.number, 2, t.number, 4); t.font = { bold: true };
    for (const [name, ko, value] of data.nutrition_rows) ws.addRow(['', ko, name, value]).eachCell(c => { c.alignment = wrap; });
  }
  const buf = await wb.xlsx.writeBuffer();
  const file = export_file_name(meta, 'xlsx');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  a.download = file;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  return file;
}

// PDF: 브라우저 인쇄 창으로 라벨 시트만 인쇄한다(대상 "PDF로 저장"). 한글 글꼴 파일 없이 화면 글꼴 그대로 저장된다.
// 시트를 복사해 body 끝에 붙이고, 인쇄 중에는 그것만 보이게 한다. 인쇄가 끝나면 복사본·스타일·문서 제목을 되돌린다.
// 문서 제목을 파일 이름으로 바꿔 두면 "PDF로 저장"의 기본 파일 이름이 된다. 아래에 검토용 초안 표시를 한 줄 붙인다.
export function print_label(source: Element, meta: ExportMeta): void {
  const box = document.createElement('div');
  box.id = 'label_print_box';
  const copy = source.cloneNode(true) as Element;
  // 12/4: 항목명 법령 팝업용 클릭 속성은 인쇄·PDF 복사본에 남기지 않는다(글자만 남김).
  copy.querySelectorAll('[data-law-trigger]').forEach(el => { for (const name of ['data-law-trigger', 'role', 'tabindex', 'aria-haspopup', 'aria-expanded']) el.removeAttribute(name); });
  box.append(copy);
  const note = document.createElement('p');
  note.textContent = `검토용 초안 · 법적 승인·인쇄 확정 아님 · ${stamp(meta.now)}`;
  note.style.cssText = 'margin-top:6mm;font-size:9pt;color:#555';
  box.append(note);
  const style = document.createElement('style');
  style.textContent = '@media screen{#label_print_box{display:none}}@media print{@page{size:A4;margin:12mm}body>*:not(#label_print_box){display:none!important}#label_print_box{display:block}}';
  const title = document.title;
  document.head.append(style);
  document.body.append(box);
  document.title = export_file_name(meta, 'pdf').replace(/\.pdf$/, '');
  const done = () => { style.remove(); box.remove(); document.title = title; window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  window.print();
}
