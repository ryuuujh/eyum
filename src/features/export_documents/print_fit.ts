// PL PDF 한 쪽 맞춤 (2026-12-11, PR #48 검토: PL을 가로 A4로 바꾼 뒤 제품 1개·부속물품 2개만으로도 2쪽이 되고 2쪽에는 꼬리말만 남음)
// 가로 A4는 세로보다 쓸 수 있는 높이가 짧다(190mm). 한 쪽보다 조금 긴 PL은 인쇄 직전에 높이를 재 비율만큼 줄여 한 쪽에 담는다.
// 70%로 줄여도 안 들어가는 긴 PL은 줄이지 않고 그대로 여러 쪽으로 찍는다(글자가 너무 작아지지 않게).
const PX_PER_MM = 96 / 25.4;
/** @page pl_land: A4 가로(297×210mm), 여백 10mm → 쓸 수 있는 폭·높이 */
export const PL_PAGE_MM = { w: 297 - 20, h: 210 - 20 };
export const PL_MIN_ZOOM = 0.7;
/** 화면 글꼴·인쇄 엔진 차이로 조금 더 길게 찍힐 수 있어 3% 남긴다 */
const SAFE = 0.97;

/** 잰 PL 높이(px)로 줄일 비율. 한 쪽에 들어가면 1, 70% 이상으로 줄여 들어가면 그 비율, 더 길면 1(여러 쪽) */
export function pl_fit_zoom(height_px: number, page_h_px = PL_PAGE_MM.h * PX_PER_MM * SAFE): number {
  if (!(height_px > page_h_px)) return 1;
  const zoom = Math.floor((page_h_px / height_px) * 1000) / 1000;
  return zoom >= PL_MIN_ZOOM ? zoom : 1;
}

/**
 * 인쇄 영역(화면에서는 display:none) 안 PL 감싸개를 화면 밖에 가로 쪽 폭으로 잠깐 펼쳐 높이를 재고, 넘치면 zoom을 건다.
 * 인쇄가 끝나면 인쇄 영역이 통째로 사라지므로 따로 되돌리지 않는다.
 */
export function fit_pl_page(wrap: HTMLElement | null): number {
  const target = wrap?.parentElement;
  if (!wrap || !target) return 1;
  const prev = target.getAttribute("style");
  target.setAttribute("style", `display:block;position:fixed;left:-10000px;top:0;visibility:hidden;width:${PL_PAGE_MM.w}mm;padding:0 3px;box-sizing:border-box`);
  wrap.style.removeProperty("zoom");
  const height = wrap.getBoundingClientRect().height;
  if (prev == null) target.removeAttribute("style"); else target.setAttribute("style", prev);
  const zoom = pl_fit_zoom(height);
  if (zoom < 1) wrap.style.setProperty("zoom", String(zoom));
  return zoom;
}
