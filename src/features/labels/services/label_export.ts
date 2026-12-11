import type { DraftRow } from './label_generator';
import type { review_nutrition_label } from './nutrition_label';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시 (pdf_review_document.ts와 같은 방식)
import { row_untranslated, row_meaning_plain } from './meaning_display.ts';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시 (pdf_review_document.ts와 같은 방식)
import { text_segments } from './text_segments.ts';

// 12/3 PM 요청: 라벨 탭 오른쪽 위 [엑셀]·[PDF] 내보내기.
// 엑셀: 화면 라벨 미리보기와 같은 문구(줄별 항목·라벨 문구·한국어 뜻·상태)와 영양표. exceljs는 내려받을 때만 불러온다(CI/PL 탭과 같은 방식).
// 내보낸 파일도 검토용 초안이다(법적 승인·인쇄 확정 아님). 파일 안에 그 사실을 한 줄 남긴다.
type Nutrition = ReturnType<typeof review_nutrition_label>;
// 12/7(기업 답변): 프랑스 등에서 라벨을 영양정보 기준으로 2장으로 나눠 붙이기도 한다. A = 제품 정보(영양정보 앞까지), B = 영양정보, A+B = 한 장 전체.
// 지금은 PDF(A4 검토용) 출력만 이 선택을 지원한다. 부분마다 따로 mm 면적을 주는 실규격 PDF는 별도 단계(stash 보존)에서 같은 data-label-part 표시를 쓴다.
export type LabelPart = 'all' | 'info' | 'nutrition';
export const part_file_suffix: Record<LabelPart, string> = { all: '', info: '_A_제품정보', nutrition: '_B_영양정보' };
export type ExportMeta = { product_name: string; country: 'fr' | 'sg'; pack: 'unit' | 'outer'; area: { width_mm: number; height_mm: number } | null; now: Date; part?: LabelPart };

// 필수 문구 목록의 상태 배지와 같은 이름.
export function status_name(row: DraftRow): string {
  if (row.status === 'edited') return row_untranslated(row) ? '번역 필요' : '직접 수정';   // 12/8: 직접 입력 원문이 번역 전이면 상태 이름도 같은 판정
  if (row.source_fill?.translate || row_untranslated(row)) return '번역 필요';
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
    row.ai ? `${row.ai.source_lang === 'ko' ? '한국어' : '영문'} 원문: ${row.ai.source_text} · AI 역번역: ${row.ai.back_ko}` : (row_meaning_plain(row) ?? ''), row.text || (row.key === 'nutrition' && nutrition) ? status_name(row) : '미입력']);
  const nutrition_title = nutrition ? `${nutrition.title} (${nutrition.basis}) · 검토용` : null;
  const nutrition_rows = nutrition ? nutrition.rows.map(n => [n.name, n.ko, n.value ?? '확인 필요']) : [];
  return { info, header, lines, nutrition_title, nutrition_rows };
}
export function export_file_name(meta: ExportMeta, ext: 'xlsx' | 'pdf'): string {
  const d = meta.now;
  const name = `라벨_${meta.product_name}_${country_names[meta.country]}_${pack_names[meta.pack]}${part_file_suffix[meta.part ?? 'all']}_${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}`;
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
// 복사본에서 A(제품 정보)·B(영양정보)만 남긴다. 영양정보 덩어리는 [data-label-part="nutrition"]로 표시돼 있다. 내용은 고치지 않고 덩어리 단위로만 나눈다.
export function split_sheet_copy(copy: Element, part: LabelPart): { ok: true } | { ok: false; reason: string } {
  if (part === 'all') return { ok: true };
  const nutrition = copy.querySelector('[data-label-part="nutrition"]');
  if (part === 'info') { nutrition?.remove(); return { ok: true }; }
  if (!nutrition) return { ok: false, reason: '영양정보 줄이 없어 B(영양정보)를 만들 수 없어요.' };
  for (const child of Array.from(copy.children)) if (child !== nutrition) child.remove();
  return { ok: true };
}
// 12/7: 번역되지 않은 주의 문구는 원문을 지우지 않고 "[번역 필요 · 미번역 원문]" 표시를 앞에 붙여 정상 번역문처럼 출력되지 않게 한다(A4 검토용·실규격 PDF 공통, 검토용 출력 정책 유지).
export function mark_untranslated(copy: Element): void {
  copy.querySelectorAll('[data-label-untranslated]').forEach(el => {
    const tag = document.createElement('strong');
    tag.textContent = '[번역 필요 · 미번역 원문] ';
    tag.setAttribute?.('data-label-review-note', '');   // 12/8: 한국어 검토용 안내(라벨 문구가 아님)임을 표시

    tag.style.cssText = 'color:#b42318';
    el.prepend(tag);
    el.removeAttribute('data-label-untranslated');
  });
}
export function print_label(source: Element, meta: ExportMeta): { ok: true } | { ok: false; reason: string } {
  const box = document.createElement('div');
  box.id = 'label_print_box';
  const copy = source.cloneNode(true) as Element;
  copy.querySelectorAll?.('[role="tooltip"]')?.forEach(el => el.remove());   // 12/8: 한국어 뜻 툴팁은 인쇄하지 않는다
  const split = split_sheet_copy(copy, meta.part ?? 'all');
  if (!split.ok) return split;
  // 12/4: 항목명 법령 팝업용 클릭 속성은 인쇄·PDF 복사본에 남기지 않는다(글자만 남김).
  copy.querySelectorAll('[data-law-trigger]').forEach(el => { for (const name of ['data-law-trigger', 'role', 'tabindex', 'aria-haspopup', 'aria-expanded']) el.removeAttribute(name); });
  mark_untranslated(copy);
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
  return { ok: true };
}
