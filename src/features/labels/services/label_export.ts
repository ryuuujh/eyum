import type { ProductionInput, OutputModel } from './label_output';
import type { DraftRow } from './label_generator';
import type { AreaParts } from './workspace_state';
// 2026-12-10 최유진(4단계): 엑셀 내보내기(label_sheet_rows·download_label_xlsx), A4 검토용 인쇄(print_label), 상태 이름(status_name, 삭제된 필수 문구 목록용)을 지웠다.
// 남은 것: 출력 단위(A+B·A·B)·PDF 파일 이름과 실규격 PDF가 쓰는 복사본 나누기·미번역 표시. 엑셀은 12/7 기업 의견으로 화면에서 끊겼던 기능이다.
// 12/7(기업 답변): 프랑스 등에서 라벨을 영양정보 기준으로 2장으로 나눠 붙이기도 한다. A = 제품 정보(영양정보 앞까지), B = 영양정보, A+B = 한 장 전체.
// 실규격 PDF가 부분마다 따로 mm 면적을 받아 같은 data-label-part 표시로 나눈다.
export type LabelPart = 'all' | 'info' | 'nutrition';
// 2026-12-13(담당자 결정): 파일 이름에서도 A·B를 뺀다(제품 정보만 → _제품정보, 영양 정보만 → _영양정보, 전체는 접미사 없음).
export const part_file_suffix: Record<LabelPart, string> = { all: '', info: '_제품정보', nutrition: '_영양정보' };
type ExportIdentity = { lot: string; version: string };
export type ExportMeta = { product_name: string; country: 'fr' | 'sg'; pack: 'unit' | 'outer'; area: { width_mm: number; height_mm: number } | null; now: Date; part?: LabelPart; identity?: ExportIdentity | null; actual?: boolean };

// 두 면을 나누기 전 같은 출력 내용에 번호를 붙인다. 작업용 식별 번호이며 승인·위변조 증명이 아니다.
// 확인 담당자명·주소·내부 식별자는 파일명에 그대로 노출하지 않는다.
export function export_identity(input:ProductionInput|null, rows:DraftRow[]|undefined, nutrition:OutputModel['nutrition']|null,
  area:{w:string;h:string;compact?:boolean;parts?:AreaParts}|null):ExportIdentity|null {
  if (!input || !rows) return null;
  const lot = input.lot_enabled===false || !input.lot.confirmed ? '' : input.lot.value.trim();
  const size = (a?:{w:string;h:string}|null) => a ? [a.w,a.h] : null;
  const snapshot = JSON.stringify([
    input.product_id,input.country,input.pack,input.batch_id,input.export_id,lot,input.manufactured_at.value,
    input.expiry_at.value,input.expiry_override?.confirmation,input.output_checks?.sg_date_mark===true,
    rows.map(r=>[r.key,r.title,r.text,r.emphasis?.map(e=>[e.start,e.end])]),
    nutrition && [nutrition.title,nutrition.basis,nutrition.column,nutrition.rows.map(r=>[r.key,r.name,r.value,r.sub])],
    size(area),size(area?.parts?.info),size(area?.parts?.nutrition),...(area?.compact===true?['compact']:[]),
  ]);
  // FNV-1a 64비트. 원래 LOT와 문구를 먼저 반영해 파일명 금지 문자 치환·길이 제한이 있어도 구별한다.
  let hash=BigInt('14695981039346656037');
  const prime=BigInt('1099511628211');
  for (const byte of new TextEncoder().encode(snapshot)) hash=BigInt.asUintN(64,(hash^BigInt(byte))*prime);
  return {lot,version:'V'+hash.toString(36).toUpperCase().padStart(13,'0')};
}

const country_names = { fr: '프랑스', sg: '싱가포르' } as const;
const pack_names = { unit: '개별포장', outer: '외박스' } as const;
const two = (n: number) => String(n).padStart(2, '0');

export function export_file_name(meta: ExportMeta, ext: 'pdf'): string {
  const d = meta.now;
  const short = (s:string) => Array.from(s).slice(0,20).join('');
  const tag = meta.identity ? `_LOT-${short(meta.identity.lot)||'미표기'}_${meta.identity.version}_${meta.actual?'부착용':'검토용'}` : '';
  const name = `라벨_${short(meta.product_name)}_${country_names[meta.country]}_${pack_names[meta.pack]}${tag}${part_file_suffix[meta.part ?? 'all']}_${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}`;
  return `${name.replace(/[\\/:*?"<>|\s\p{Cc}\p{Cf}]+/gu, '_')}.${ext}`;
}

// 복사본에서 A(제품 정보)·B(영양정보)만 남긴다. 영양정보 덩어리는 [data-label-part="nutrition"]로 표시돼 있다. 내용은 고치지 않고 덩어리 단위로만 나눈다.
export function split_sheet_copy(copy: Element, part: LabelPart): { ok: true } | { ok: false; reason: string } {
  if (part === 'all') return { ok: true };
  const nutrition = copy.querySelector('[data-label-part="nutrition"]');
  if (part === 'info') { nutrition?.remove(); return { ok: true }; }
  if (!nutrition) return { ok: false, reason: '영양정보 줄이 없어 영양 정보 라벨을 만들 수 없어요.' };
  for (const child of Array.from(copy.children)) if (child !== nutrition) child.remove();
  return { ok: true };
}
// 12/7: 번역되지 않은 주의 문구는 원문을 지우지 않고 "[번역 필요 · 미번역 원문]" 표시를 앞에 붙여 정상 번역문처럼 출력되지 않게 한다(실규격 PDF).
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
