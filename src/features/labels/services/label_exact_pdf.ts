// 12/7 통합(STEP 2): 2026-12-04 실규격 PDF 개발본(STEP 1-1~1-3, stash 보존본)을 현재 브랜치에 옮겼다. A(제품 정보)·B(영양정보)·A+B(합본) 출력을 지원하고 부분마다 따로 mm 면적을 받는다.
//   - 복사본에서 영양정보 덩어리([data-label-part="nutrition"])를 기준으로 나눈 뒤(label_export.split_sheet_copy) 그 면적으로 측정·출력한다. 문구는 고치지 않는다.
//   - 번역되지 않은 주의 문구는 "[번역 필요 · 미번역 원문]" 표시를 붙여 정상 번역문처럼 출력되지 않게 한다(label_export.mark_untranslated).
// STEP 1-1 (2026-12-04, 박진혁): 실규격 PDF(검토본). 입력한 부착 면적(mm)과 같은 크기의 PDF 한 페이지를 브라우저 인쇄 창으로 만든다.
// - 기존 A4 방식(print_label)과 같은 인쇄 창 방식을 확장한다. 새 라이브러리·글꼴 설치 없음(기존 Pretendard 사용).
// - 면적은 라벨 화면에서 입력한 값만 쓴다. 빈값·잘못된 값은 출력 차단하고, 저장본의 빈 면적을 제품 기본값으로 바꾸지 않는다.
// - 자동 축소·강제 스케일링·내용 삭제·잘림·추가 페이지·A4 대체는 하지 않는다. 안 들어가면 사유를 알리고 출력하지 않는다.
// - 글자 크기는 물리 단위(pt)로 고정해 브라우저 확대·축소·화면 크기·rem 설정에 영향받지 않는다.
// - 글자 높이 확인은 "기술적 확인"이다. 법령상 최소 글자 높이·예외 기준은 미확정이라 법적 기준으로 쓰지 않으며, 통과해도 법령 적합성 확인이 아니다.
// - 실제 부착용이 아닌 검토본: 비스듬한 반투명 "DRAFT - NOT FOR USE" 워터마크(별도 면적 없음)를 넣고 legal_approval·print_ready는 false 그대로다.
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { text_segments } from './text_segments.ts';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { split_sheet_copy, mark_untranslated, type LabelPart } from './label_export.ts';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { size_print_mark, measure_print_mark, type PrintMark, type MarkMeasurement } from './print_mark.ts';

export const watermark_text = 'DRAFT - NOT FOR USE';
// 기술적 가독성 하한(검토용). 법령 기준이 아니다.
// ※ 아래 글자 크기(본문 7pt·제목 10pt·영양표 6.5pt)와 x-height 하한은 임시 기술 설정값이다. 사용자 승인값도 법령상 확정 기준도 아니다.
export const technical_min_x_height_mm = 0.9;
export const exact_body_pt = 7;
export const mm_to_px = (mm: number) => mm * 96 / 25.4;
const bottom_guard_mm = 0.3;   // 페이지 높이와 정확히 같은 상자가 빈 두 번째 페이지를 만드는 것을 막는 여유(페이지 크기는 그대로)

export type ExactArea = { width_mm: number; height_mm: number; compact?:boolean };
// 입력칸 문자열 → 면적. 빈칸·숫자 아님·0 이하·5080mm 초과(기존 입력 제한과 같음)는 사유와 함께 차단한다.
export function validate_exact_area(w: unknown, h: unknown): { ok: true; area: ExactArea } | { ok: false; reason: string } {
  const text = (v: unknown) => typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '';
  if (!text(w) || !text(h)) return { ok: false, reason: '실규격 PDF 생성 시 라벨 부착 면적(가로·세로 mm) 입력 필요' };
  const width_mm = Number(text(w)), height_mm = Number(text(h));
  if (![width_mm, height_mm].every(n => Number.isFinite(n) && n > 0 && n <= 5080)) return { ok: false, reason: '라벨 부착 면적: 0 초과 5080 이하 숫자(mm)만 가능' };
  return { ok: true, area: { width_mm, height_mm } };
}

export type FitInput = {
  special?: MarkMeasurement;
  area: ExactArea;
  fonts_ready: boolean;
  box_px: { w: number; h: number };                       // 실제 측정한 상자 안쪽 크기
  content_px: { scroll_w: number; scroll_h: number; right: number; bottom: number };   // 내용이 차지한 크기(상자 기준)
  text: { font_px: number; x_height_mm: number }[];       // 글자가 있는 요소별 글자 크기와 측정한 x-height
  watermark_fits: boolean;
};
// 출력 전 기술 검증. 사유가 하나라도 있으면 출력하지 않는다(축소·삭제로 맞추지 않음).
// min_x(2026-12-10 최유진): 나라별 글자 높이 하한. FR은 EU 1169/2011 제13조 제2·3항의 법정 하한(1.2 mm, 가장 큰 면 80 cm² 미만 확인 시 0.9 mm), 없으면 기술적 하한 0.9 mm.
export function check_exact_fit(m: FitInput, min_x: { mm: number; legal: boolean } = { mm: technical_min_x_height_mm, legal: false }): { ok: boolean; reasons: string[]; min_x_height_mm: number | null } {
  const reasons: string[] = [];
  const tol = 0.5;
  if (!m.fonts_ready) reasons.push('글꼴(Pretendard) 불러오기 실패 · 실제 출력 서식 확인 불가');
  if (m.special) {
    const { key, required_mm, measured_mm } = m.special;
    const name = key === 'net_weight' ? '프랑스 순내용량 숫자' : '싱가포르 기한 표시';
    if (measured_mm === null || !Number.isFinite(measured_mm) || measured_mm <= 0) reasons.push(`${name} 높이 측정 실패 · ${required_mm} mm 이상 필요`);
    else if (measured_mm < required_mm) reasons.push(`${name} 높이 ${measured_mm.toFixed(2)} mm · ${required_mm} mm 미만`);
  }
  const over_w = Math.max(m.content_px.scroll_w, m.content_px.right) - m.box_px.w > tol;
  const over_h = Math.max(m.content_px.scroll_h, m.content_px.bottom) - m.box_px.h > tol;
  if (over_w) reasons.push(`내용이 가로 부착 면적(${m.area.width_mm}mm) 초과`);
  if (over_h) reasons.push(`내용이 세로 부착 면적(${m.area.height_mm}mm) 초과 · 부착 면적과 표시 구성(포장·항목) 확인 필요`);
  // 측정 실패(NaN·0 이하)를 추정값으로 통과시키지 않는다.
  const unmeasured = m.text.filter(t => !Number.isFinite(t.x_height_mm) || t.x_height_mm <= 0);
  if (unmeasured.length || !m.text.length) reasons.push('글자 높이(x-height) 측정 실패 · 가독성 확인 불가');
  const small = m.text.filter(t => Number.isFinite(t.x_height_mm) && t.x_height_mm > 0 && t.x_height_mm < min_x.mm);
  if (small.length) reasons.push(min_x.legal
    ? `글자 높이(x-height) ${Math.min(...small.map(t => t.x_height_mm)).toFixed(2)}mm가 법정 하한 ${min_x.mm}mm 미만(EU 1169/2011 제13조)`
    : `글자 높이(x-height) ${Math.min(...small.map(t => t.x_height_mm)).toFixed(2)}mm가 기술적 가독성 하한 ${min_x.mm}mm 미만(법령 기준 아님)`);
  if (!m.watermark_fits) reasons.push('워터마크가 부착 면적을 벗어남');
  // 12/10: 측정된 가장 작은 x-height를 함께 돌려 준다(실제 부착용 판정의 FR 법정 글자 크기 확인용). 측정 실패가 있으면 null.
  const measured = m.text.map(t => t.x_height_mm);
  const min_x_height_mm = measured.length && !unmeasured.length ? Math.min(...measured) : null;
  return { ok: reasons.length === 0, reasons, min_x_height_mm };
}

// 인쇄 상자와 측정 상자가 같은 규칙을 쓰도록 한 곳에서 만든다. prefix는 상자 선택자.
export function exact_box_rules(prefix: string, area: ExactArea, wm_font_mm: number): string {
  const w = area.width_mm, h = Math.max(area.height_mm - bottom_guard_mm, 0.1);
  const p = prefix;
  return [
    `${p}{position:relative;box-sizing:border-box;width:${w}mm;height:${h}mm;overflow:visible;margin:0;padding:0;background:#fff;color:#000;font-family:"Pretendard","Apple SD Gothic Neo","Malgun Gothic",system-ui,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact;break-inside:avoid;page-break-inside:avoid}`,
    `${p} [data-label-sheet]{display:grid;gap:.8mm;margin:0;padding:1.5mm;border:0;border-radius:0;background:#fff;color:#000;font-size:${exact_body_pt}pt;line-height:1.3}`,
    `${p} [data-label-sheet] p{margin:0}`,
    `${p} [data-label-sheet]>p:first-child{font-size:${exact_body_pt + 3}pt;line-height:1.2;padding-bottom:.8mm;margin-bottom:0}`,
    `${p} [data-label-sheet]>div{padding-top:.8mm}`,
    `${p} [data-label-sheet] table{font-size:${exact_body_pt}pt;margin-top:.5mm}`,
    `${p} [data-label-sheet] th,${p} [data-label-sheet] td{padding:.2mm 0}`,
    `${p} [data-label-sheet] span{font-size:inherit!important}`,
    // 간격만 조정하며 글자 크기, 강조, 표시 항목, 순서와 바깥 여백은 유지한다.
    ...(area.compact===true ? [
      `${p} [data-label-sheet]{gap:.25mm;line-height:1.2}`,
      `${p} [data-label-sheet]>p:first-child{padding-bottom:.35mm}`,
      `${p} [data-label-sheet]>div{padding-top:.25mm}`,
      `${p} [data-label-sheet] th,${p} [data-label-sheet] td{padding:.1mm 0}`,
    ] : []),
    `${p} .exact_watermark{position:absolute;left:0;top:0;width:100%;height:100%;display:flex;align-items:center;justify-content:center;pointer-events:none;z-index:9}`,
    `${p} .exact_watermark span{display:block;white-space:nowrap;font-weight:800;letter-spacing:.04em;color:rgba(200,30,30,.22);transform:rotate(-30deg);font-size:${wm_font_mm}mm!important;line-height:1}`,
  ].join('\n');
}
export function exact_print_css(area: ExactArea, wm_font_mm: number): string {
  const h = Math.max(area.height_mm - bottom_guard_mm, 0.1);
  return `@media screen{#label_exact_box{display:none}}\n@media print{@page{size:${area.width_mm}mm ${area.height_mm}mm;margin:0}html,body{margin:0!important;padding:0!important;background:#fff!important;width:${area.width_mm}mm;height:${h}mm}body>*:not(#label_exact_box){display:none!important}#label_exact_box{display:block}\n${exact_box_rules('#label_exact_box', area, wm_font_mm)}}`;
}

// ───── 브라우저 전용(DOM) ─────
// 복사본에서 화면 전용 요소를 모두 뺀다: 항목명 클릭 속성, 툴팁(역번역 등), 검토용 표시. 문구·알레르기 굵게(<strong>)는 그대로 둔다.
export function clean_exact_copy(source: Element): Element {
  const copy = source.cloneNode(true) as Element;
  copy.querySelectorAll('[data-law-trigger]').forEach(el => { for (const name of ['data-law-trigger', 'role', 'tabindex', 'aria-haspopup', 'aria-expanded', 'aria-describedby', 'data-editing']) el.removeAttribute(name); });
  copy.querySelectorAll('[role="tooltip"], [lang="ko"], button, input, textarea, select').forEach(el => el.remove());
  copy.querySelectorAll('[role="button"]').forEach(el => { for (const name of ['role', 'tabindex', 'aria-haspopup', 'aria-expanded']) el.removeAttribute(name); });
  return copy;
}

// 글꼴 로딩 + 이 라벨에 실제로 쓰인 글자(악센트·기호 포함)를 Pretendard가 그릴 수 있는지 확인한다.
async function fonts_ready(label_text: string): Promise<boolean> {
  try {
    const sample = `${label_text.slice(0, 4000)}Éàçœ°`;
    await Promise.all(['400 14px Pretendard', '600 14px Pretendard', '800 14px Pretendard'].map(f => document.fonts.load(f, sample)));
    await document.fonts.ready;
    // STEP 1-3: document.fonts.check는 글꼴이 아예 등록되지 않아도 true가 될 수 있어, 실제로 불러온 Pretendard 글꼴 파일이 있는지도 함께 확인한다.
    // (개별 글리프 지원까지 보증하지는 않는다. 글리프 포함 여부는 PDF 글자 추출·글꼴 파일 대조로 따로 확인한다.)
    const loaded = [...document.fonts].some(f => f.family.replace(/["']/g, '') === 'Pretendard' && f.status === 'loaded');
    return loaded && document.fonts.check('400 14px Pretendard', sample) && document.fonts.check('800 14px Pretendard', sample);
  } catch { return false; }
}
function measure(box: HTMLElement, area: ExactArea, ready: boolean): FitInput {
  const rect = box.getBoundingClientRect();
  let right = 0, bottom = 0;
  const text: FitInput['text'] = [];
  const canvas = document.createElement('canvas').getContext('2d');
  const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
  const seen = new Set<Element>();
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const el = n.parentElement;
    if (!el || !n.textContent?.trim() || el.closest('.exact_watermark')) continue;
    const range = document.createRange(); range.selectNodeContents(n);
    for (const r of range.getClientRects()) { right = Math.max(right, r.right - rect.left); bottom = Math.max(bottom, r.bottom - rect.top); }
    if (seen.has(el)) continue;
    seen.add(el);
    const cs = getComputedStyle(el), px = parseFloat(cs.fontSize);
    // 실측만 사용한다. 측정하지 못하면 NaN으로 두어 출력 전 검증이 차단한다(font-size 비율로 추정하지 않음).
    let x_px = Number.NaN;
    if (canvas) { canvas.font = `${cs.fontWeight} ${px}px Pretendard`; const m = canvas.measureText('x'); if (m.actualBoundingBoxAscent > 0) x_px = m.actualBoundingBoxAscent; }
    text.push({ font_px: px, x_height_mm: x_px * 25.4 / 96 });
  }
  return { area, fonts_ready: ready, box_px: { w: rect.width, h: rect.height }, content_px: { scroll_w: box.scrollWidth, scroll_h: box.scrollHeight, right, bottom }, text, watermark_fits: true };
}
// 워터마크: 회전 뒤 바깥 사각형이 상자 안에 완전히 들어가도록 글자 크기만 줄여 맞춘다(내용이 아니라 겹쳐 놓은 표시만 조정).
function fit_watermark(probe: HTMLElement, area: ExactArea, ready_css: (wm: number) => string, style: HTMLStyleElement): { mm: number; fits: boolean } {
  let mm = Math.min(area.width_mm, area.height_mm) * 0.35;
  for (let i = 0; i < 40; i++) {
    style.textContent = ready_css(mm);
    const wm = probe.querySelector('.exact_watermark span') as HTMLElement, box = probe.getBoundingClientRect(), r = wm.getBoundingClientRect();
    if (r.left >= box.left - 0.5 && r.right <= box.right + 0.5 && r.top >= box.top - 0.5 && r.bottom <= box.bottom + 0.5) return { mm, fits: true };
    mm *= 0.92;
  }
  return { mm, fits: false };
}

// 직전 출력의 정리 함수(인쇄 완료·취소 후 afterprint, 또는 다음 출력 시작 시 호출). 연속 출력 때 문서 제목이 이전 출력 제목으로 남지 않게 한다.
let pending_cleanup: (() => void) | null = null;
// 실규격 PDF 인쇄. 반환: 인쇄 창을 열었으면 ok, 차단이면 사유(기존 상태 메시지로 안내). 인쇄가 끝나면 복사본·스타일·문서 제목을 되돌린다.
// 12/10: gate는 actual_print_gate()의 결과다. allowed가 true이고 사유가 없을 때만 워터마크 없이 출력한다. 없거나 하나라도 막히면 항상 DRAFT 워터마크(검토본).
export const is_actual_print = (gate?: { allowed: boolean; blockers: string[] }): boolean => gate?.allowed === true && gate.blockers.length === 0;
// 12/10(실제 부착용 연결): actual_request가 있으면 워터마크 없는 복사본을 먼저 측정하고, 같은 복사본의 측정값(치수 맞음·최소 x-height)으로 evaluate를 호출한다.
// evaluate가 허용하지 않으면 인쇄 창을 열지 않고 차단한다(워터마크 있는 출력으로 대신하지 않음). 요청이 없으면 항상 DRAFT 워터마크 검토본이다.
// 2026-12-10 최유진(3단계): 출력 복사본에 남은 "확인 필요" 자리표시([À vérifier]·[Confirmation required], 시트의 data-label-pending)와 미번역 표식의 위치(항목명).
// 실제 부착용은 하나라도 있으면 막는다 — 빈 줄이 자리표시 문구로 인쇄되는 것을 판정 입력(최종 저장 차단 사유)에만 맡기지 않는다.
export function pending_places(copy: Element): string[] {
  const out: string[] = [];
  // mark_untranslated가 data-label-untranslated를 지우고 [data-label-review-note] 안내를 붙이므로 둘 다 본다(4단계에서 발견·수정).
  copy.querySelectorAll('[data-label-pending], [data-label-untranslated], [data-label-review-note]').forEach(el => {
    const line = el.closest('tr, p');
    const head = (line?.querySelector('th') ?? line)?.textContent?.split(':')[0]?.trim() || '항목';
    out.push(`${head}${el.hasAttribute('data-label-untranslated') || el.hasAttribute('data-label-review-note') ? '(미번역)' : ''}`);
  });
  return [...new Set(out)];
}
export type LayoutTarget = { part:LabelPart; area:ExactArea; mark:PrintMark|null; estimate:boolean; alternative?:boolean };
export type LayoutResult = LayoutTarget & { height:number|null; excess:number; reasons:string[] };

export function layout_targets(input:import('./draft_storage').AreaInput,has_panel:boolean,mark:PrintMark|null) {
  const targets:LayoutTarget[]=[],missing:LabelPart[]=[];
  const parts:LabelPart[]=has_panel?['all','info','nutrition']:['all'];
  for (const part of parts) {
    const dims=part==='all'?input:input.parts?.[part];
    const estimate=part!=='all'&&!dims?.w.trim()&&!dims?.h.trim();
    const size=estimate?input:dims;
    const validated=validate_exact_area(size?.w,size?.h);
    if(!validated.ok){
      if(!estimate)missing.push(part);
      continue;
    }
    const area={...validated.area,compact:input.compact===true};
    targets.push({part,area,estimate,mark:part==='nutrition'?null:mark});
    if(part==='all')targets.push({part,area:{...area,compact:!area.compact},estimate,mark,alternative:true});
  }
  return {targets,missing};
}

// 실제 출력과 같은 여유를 포함한다. 고정된 인쇄 상자 높이 대신 내용 자체를 재야 여백도 계산된다.
export function required_height(content_px:number, area:ExactArea) {
  if(!Number.isFinite(content_px)||content_px<=0)return {height:null,excess:0};
  const height=Math.ceil((content_px*25.4/96+bottom_guard_mm)*10-1e-8)/10;
  return {height,excess:Math.max(0,Math.ceil((height-area.height_mm)*10-1e-8)/10)};
}

// 인쇄 대화상자와 전역 출력 요소를 건드리지 않는다. 늦은 글꼴 응답은 취소하고 새 화면에서 다시 잰다.
export async function measure_layout(source:Element,targets:LayoutTarget[],min_x:{mm:number;legal:boolean},signal:AbortSignal):Promise<LayoutResult[]> {
  const original=clean_exact_copy(source);
  const ready=await fonts_ready(original.textContent??'');
  if(signal.aborted)return [];
  return targets.map(target=>{
    const {area,part,mark}=target;
    const copy=original.cloneNode(true) as HTMLElement;
    const split=split_sheet_copy(copy,part);
    if(!split.ok)return {...target,height:null,excess:0,reasons:[split.reason]};
    mark_untranslated(copy);
    if(mark?.mm)size_print_mark(copy,mark);
    const box=document.createElement('div');
    box.className='label_layout_probe';
    box.setAttribute('aria-hidden','true');
    box.inert=true;
    const css=document.createElement('style');
    css.textContent='.label_layout_probe{position:fixed;left:-100000px;top:0;visibility:hidden;pointer-events:none}\n'+exact_box_rules('.label_layout_probe',area,0);
    box.append(copy);
    try{
      document.head.append(css);
      document.body.append(box);
      const metrics=measure(box,area,ready);
      const special=mark?.mm?measure_print_mark(box,mark):undefined;
      const fit=check_exact_fit({...metrics,special,watermark_fits:true},min_x);
      const size=required_height(Math.max(copy.getBoundingClientRect().height,metrics.content_px.bottom),area);
      const reasons=fit.reasons.filter(reason=>!(size.excess&&reason.startsWith('내용이 세로')));
      if(mark?.error)reasons.push(mark.error);
      return {...target,...size,reasons};
    }finally{box.remove();css.remove();}
  });
}

export type ActualRequest = { mark: PrintMark | null; evaluate: (measured: { fit_ok: true; min_x_height_mm: number | null }) => { allowed: boolean; blockers: string[] } };
export async function print_label_exact(source: Element, area: ExactArea, title: string, part: LabelPart = 'all', actual_request?: ActualRequest, min_x?: { mm: number; legal: boolean }): Promise<{ ok: true; min_x_height_mm: number | null } | { ok: false; reason: string; reasons?: string[] }> {
  // 연속 출력·이전 출력의 미정리 요소가 있으면 먼저 정리한다(중복 생성 방지, 문서 제목 복원).
  pending_cleanup?.();
  for (const id of ['label_exact_box', 'label_exact_probe', 'label_exact_style', 'label_exact_probe_style']) document.getElementById(id)?.remove();
  const copy = clean_exact_copy(source);
  // 글꼴을 기다리는 동안 화면이 바뀌어도 확인한 시점의 복사본만 출력한다.
  const ready = await fonts_ready(copy.textContent ?? '');
  // A·B 나누기: 영양정보가 없는 라벨의 B는 만들지 않는다(출력 전 차단). 나누기는 덩어리 단위로만 하고 문구는 건드리지 않는다.
  const split = split_sheet_copy(copy, part);
  if (!split.ok) return { ok: false, reason: `실규격 PDF 출력 차단 · ${split.reason}` };
  mark_untranslated(copy);
  const mark = actual_request?.mark;
  if (mark && mark.mm === undefined) return { ok: false, reason: 'PDF 출력 차단 · ' + mark.error };
  if (mark) size_print_mark(copy, mark);
  const actual = Boolean(actual_request);
  const watermark = document.createElement('div');
  watermark.className = 'exact_watermark'; watermark.setAttribute('aria-hidden', 'true');
  const wm_span = document.createElement('span'); wm_span.textContent = watermark_text; watermark.append(wm_span);
  const probe = document.createElement('div');
  probe.id = 'label_exact_probe';
  probe.append(copy.cloneNode(true));
  if (!actual) probe.append(watermark.cloneNode(true));
  const probe_style = document.createElement('style');
  probe_style.id = 'label_exact_probe_style';
  const rules = (wm: number) => `#label_exact_probe{position:fixed;left:-100000px;top:0;visibility:hidden}\n${exact_box_rules('#label_exact_probe', area, wm)}`;
  probe_style.textContent = rules(Math.min(area.width_mm, area.height_mm) * 0.35);
  document.head.append(probe_style); document.body.append(probe);
  let result: { ok: true; wm_mm: number; min_x_height_mm: number | null } | { ok: false; reason: string; reasons?: string[] };
  try {
    const wm = actual ? { mm: 0, fits: true } : fit_watermark(probe, area, rules, probe_style);
    const special = mark ? measure_print_mark(probe, mark) : undefined;
    const fit = check_exact_fit({ ...measure(probe, area, ready), special, watermark_fits: wm.fits }, min_x);
    if (fit.ok && actual_request) {
      const pending = pending_places(copy);
      if (pending.length) { const why = `확인 필요 문구가 그대로 인쇄됨: ${pending.join(', ')} · 내용 입력(또는 해당 없음 확인) 후 출력`; return { ok: false, reason: `PDF 출력 차단 · ${why}`, reasons: [why] }; }
      const gate = actual_request.evaluate({ fit_ok: true, min_x_height_mm: fit.min_x_height_mm });
      if (!is_actual_print(gate)) return { ok: false, reason: `PDF 출력 차단 · ${gate.blockers.join(' ')}`, reasons: gate.blockers };
    }
    result = fit.ok ? { ok: true, wm_mm: wm.mm, min_x_height_mm: fit.min_x_height_mm } : { ok: false, reason: `실규격 PDF 출력 차단 · ${fit.reasons.join(' ')}`, reasons: fit.reasons };   // reasons: 사유별 목록(화면이 면적 관련 사유와 그 밖의 사유를 따로 다룸 · 08·09)
  } finally { probe.remove(); probe_style.remove(); }
  if (!result.ok) return result;
  const box = document.createElement('div');
  box.id = 'label_exact_box';
  box.append(copy);
  if (!actual) box.append(watermark);
  const style = document.createElement('style');
  style.id = 'label_exact_style';
  style.textContent = exact_print_css(area, result.wm_mm);
  const old_title = document.title;
  document.head.append(style); document.body.append(box);
  document.title = title;
  const done = () => { style.remove(); box.remove(); document.title = old_title; window.removeEventListener('afterprint', done); if (pending_cleanup === done) pending_cleanup = null; };
  pending_cleanup = done;
  window.addEventListener('afterprint', done);
  window.print();
  return { ok: true, min_x_height_mm: result.min_x_height_mm };
}
// 테스트·진단용: 인쇄 복사본에 문구가 그대로(알레르기 굵게 포함) 남았는지 보는 글자 목록.
export function bold_texts(text: string, emphasis?: { start: number; end: number }[]): string[] { return text_segments(text, emphasis).filter(s => s.bold).map(s => s.text); }
