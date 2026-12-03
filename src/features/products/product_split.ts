// 한 파일에 제품이 둘 이상 들어 있을 때 제품별로 나눈다 (Claude, 12/2).
// 엑셀 표처럼 "제품명: ○○ | 입수: 24 | ..." 줄이 제품마다 하나씩 있는 글을 줄 단위로 자른다.
// 제품명 줄이 하나이거나 같은 제품만 있으면 나누지 않는다([] 반환). 제품명 줄 앞의 머리글(# 포장사양 등)은 모든 조각에 붙인다.
export function packaging_subject_product(text: string): string | null {
  const subject = text.match(/^제목[ \t]*[:：][ \t]*(.*)$/m)?.[1];
  const name = subject?.replace(/^(?:\[[^\]]+\][ \t]*)+/, '')
    .match(/^(.+?)[ \t]+(?:수출용[ \t]+)?포장[ \t]*사양(?:[ \t]+.*)?$/)?.[1]?.trim();
  return name || null;
}

export function split_by_product(text: string): { product: string; text: string }[] {
  const lines = text.split('\n');
  const heads: { line: number; name: string }[] = [];
  lines.forEach((l, n) => {
    const m = l.match(/(?:^|\|)\s*제품명\s*[:：]\s*([^|]+?)\s*(?:\||$)/);
    if (m) heads.push({ line: n, name: m[1] });
  });
  if (new Set(heads.map((h) => h.name.replace(/\s+/g, ''))).size < 2) return [];
  const pre = lines.slice(0, heads[0].line).join('\n').trim();
  return heads.map((h, k) => ({
    product: h.name,
    text: [pre, lines.slice(h.line, k + 1 < heads.length ? heads[k + 1].line : lines.length).join('\n').trim()].filter(Boolean).join('\n'),
  }));
}
