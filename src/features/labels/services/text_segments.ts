// 12/4 박진혁: 굵게 표시 위치(row.emphasis)를 글자 조각으로 나눈다. 미리보기(React)·Excel(서식 있는 글자)·A4 인쇄(미리보기 복사)가 같은 함수를 쓴다.
// 위치는 검증된 알레르기 분류로 코드가 계산한 값이며, AI가 준 HTML·Markdown은 해석하지 않는다. 범위를 벗어나거나 겹치는 위치는 버린다.
export function text_segments(text: string, emphasis?: { start: number; end: number }[]): { text: string; bold: boolean }[] {
  const ranges = (emphasis ?? []).filter(r => Number.isInteger(r.start) && Number.isInteger(r.end) && r.start >= 0 && r.end <= text.length && r.start < r.end).sort((a, b) => a.start - b.start);
  const out: { text: string; bold: boolean }[] = [];
  let at = 0;
  for (const r of ranges) { if (r.start < at) continue; if (r.start > at) out.push({ text: text.slice(at, r.start), bold: false }); out.push({ text: text.slice(r.start, r.end), bold: true }); at = r.end; }
  if (at < text.length) out.push({ text: text.slice(at), bold: false });
  return out;
}
