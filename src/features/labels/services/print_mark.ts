import type { LabelCountry, LabelPack } from './label_generator';
import type { LabelPart } from './label_export';
import type { ProductionInput } from './label_output';

type MarkKey = 'net_weight' | 'expiry_date';
export type PrintMark = { key: MarkKey; text: string; mm: 2 | 3 | 4 | 6; error?: never } | { error: string; mm?: never };
export type MarkMeasurement = { key: MarkKey; required_mm: number; measured_mm: number | null };

// 프랑스 시행령 78-166 제1조, 1978-10-20 시행규칙 제2조 2.1. 제품 관리에서 확인된 실제 출력 문자열만 쓴다.
// SG 식품규정 10(4) 및 Second Schedule. 적용 여부는 담당자가 선택한다. 법령상 포장 예외는 자동 추정하지 않는다.
export function print_mark(country: LabelCountry, pack: LabelPack, part: LabelPart,
  rows: readonly { key: string; text: string }[] = [], checks?: ProductionInput['output_checks']): PrintMark | null {
  if (part === 'nutrition') return null;
  if (country === 'sg') {
    if ((checks?.sg_date_mark === true) === (checks?.sg_date_standard === true)) return { error: '기한 표시의 3 mm 대상 여부를 선택하세요.' };
    if (checks?.sg_date_standard) return null;
    const text = rows.find(r => r.key === 'expiry_date')?.text.trim() ?? '';
    if (!/^(?:USE BY|BEST BEFORE) \d{2}\/\d{2}\/\d{4}$/.test(text)) return { error: '기한 문구와 날짜를 확인하세요.' };
    return { key: 'expiry_date', text, mm: 3 };
  }
  if (pack === 'outer') return null; // 물류용 외박스는 소비자 판매용 정량 포장에 포함하지 않음
  const text = rows.find(r => r.key === 'net_weight')?.text.trim() ?? '';
  const match = /^(\d+(?:[.,]\d+)?)\s*(g|kg|mL|L)$/.exec(text);
  const amount = match && Number(match[1].replace(',', '.')) * (match[2] === 'kg' || match[2] === 'L' ? 1000 : 1);
  if (!amount || !Number.isFinite(amount)) return { error: '순내용량 숫자와 단위(g, kg, mL, L)를 확인하세요.' };
  if (amount < 5) return null;
  return { key: 'net_weight', text, mm: amount <= 50 ? 2 : amount <= 200 ? 3 : amount <= 1000 ? 4 : 6 };
}

// Pretendard 7pt 본문과 분리. 여유를 둔 시작 크기이며 실제 통과 여부는 아래의 글리프 측정으로 결정한다.
const mark_size_pt = { 2: 9, 3: 13, 4: 17, 6: 25 } as const;
type ValidMark = Exclude<PrintMark, {error: string}>;
const selector = (m: ValidMark) => '[data-label-value="' + m.key + '"]';
export function size_print_mark(copy: Element, mark: ValidMark): void {
  const value = copy.querySelector<HTMLElement>(selector(mark));
  if (value) {
    value.style.setProperty('font-size', mark_size_pt[mark.mm] + 'pt', 'important');
    value.style.whiteSpace = 'nowrap';
  }
}

// 측정 복사본의 실제 글꼴과 크기로 한 글자씩 잰다. CSS 픽셀 단위 반올림 오차를 줄이기 위해 32배로 표본화한다.
export function measure_print_mark(probe: HTMLElement, mark: ValidMark): MarkMeasurement {
  const result: MarkMeasurement = { key: mark.key, required_mm: mark.mm, measured_mm: null };
  const values = probe.querySelectorAll(selector(mark));
  if (values.length !== 1 || values[0].textContent?.trim() !== mark.text) return result;
  const canvas = document.createElement('canvas').getContext('2d');
  if (!canvas) return result;
  const walker = document.createTreeWalker(values[0], NodeFilter.SHOW_TEXT);
  let minimum = Infinity;
  const scale = 32;
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const glyphs = n.textContent?.match(mark.key === 'net_weight' ? /\d/g : /[A-Z0-9]/g);
    if (!glyphs?.length || !n.parentElement) continue;
    const cs = getComputedStyle(n.parentElement);
    const px = parseFloat(cs.fontSize);
    if (!Number.isFinite(px) || px <= 0 || !n.parentElement.getClientRects().length || cs.fontFamily.split(',')[0].replace(/["']/g, '').trim() !== 'Pretendard') return result;
    canvas.font = cs.fontWeight + ' ' + (px * scale) + 'px Pretendard';
    for (const ch of new Set(glyphs)) {
      const m = canvas.measureText(ch);
      minimum = Math.min(minimum, (m.actualBoundingBoxAscent + m.actualBoundingBoxDescent) * 25.4 / (96 * scale));
    }
  }
  return { ...result, measured_mm: Number.isFinite(minimum) && minimum > 0 ? minimum : null };
}
