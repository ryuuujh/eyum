// 한 파일에 제품이 둘 이상 들어 있을 때 제품별로 나눈다 (Claude, 12/2).
// 엑셀 표처럼 "제품명: ○○ | 입수: 24 | ..." 줄이 제품마다 하나씩 있는 글을 줄 단위로 자른다.
// 제품명 줄이 하나이거나 같은 제품만 있으면 나누지 않는다([] 반환). 제품명 줄 앞의 머리글(# 포장사양 등)은 모든 조각에 붙인다.
export function packaging_subject_product(text: string): string | null {
  const subject = text.match(/^제목[ \t]*[:：][ \t]*(.*)$/m)?.[1];
  const name = subject?.replace(/^(?:\[[^\]]+\][ \t]*)+/, '')
    .match(/^(.+?)[ \t]+(?:수출용[ \t]+)?포장[ \t]*사양(?:[ \t]+.*)?$/)?.[1]?.trim();
  return name || null;
}

const product_heading = /^[ \t]*(제품명|완제품[ \t]*명|영문[ \t]*제품명|product[ _-]*name)(?:[ \t]*[:：][ \t]*|[ \t]+)([^\s:：|][^\r\n|]*)$/i;
const korean_product_heading = (label: string) => /^(?:제품명|완제품[ \t]*명)$/.test(label);
const sample_name = /^[ \t]*(?:시료[ \t]*명|검체[ \t]*명|sample[ _-]*name)(?:[ \t]*[:：][ \t]*|[ \t]+|(?=\r?$))([^\r\n|]*)/gim;
const sample_number = /^[ \t]*(?:시료[ \t]*번호|검체[ \t]*번호|시험[ \t]*번호|sample[ \t]*(?:id|no\.?))(?:[ \t]*[:：][ \t]*|[ \t]+|(?=\r?$))([^\r\n|]*)/gim;
export const is_sample_name_column = (label: string) => /^(?:시료[ \t]*명|검체[ \t]*명|sample[ _-]*name)$/i.test(label.trim());
export const is_product_name_column = (label: string) => /^(?:제품명|영문[ \t]*제품명|완제품[ \t]*명|product[ _-]*name)$/i.test(label.trim());
export const orphan_row_marker = '# 제품명 없는 행 적용 제외';

export function finished_product_names(text: string): string[] {
  return text.split(/[\r\n|]/).flatMap((line) => {
    const match = line.match(/^[ \t]*(?:완제품[ \t]*명|적용[ \t]*제품(?:명)?|finished[ _-]*product[ _-]*name)(?:[ \t]*[:：][ \t]*|[ \t]+)(.+)$/i);
    return match?.[1]?.trim() ? [match[1].trim()] : [];
  });
}

export function product_names_in(text: string) {
  return text.split(/[\r\n|]/).flatMap((cell) => {
    const heading = cell.match(product_heading);
    return heading ? [{ korean: korean_product_heading(heading[1]), name: heading[2].trim() }] : [];
  });
}

function expand_sample_rows(text: string): string {
  return text.split(/\r?\n/).map((line) => {
    const cells = line.split('|');
    const first = cells.findIndex((cell) => cell.search(sample_name) >= 0);
    if (cells.length === 1 || first < 0) return line;
    const number = cells.findIndex((cell) => cell.search(sample_number) >= 0);
    const ordered = number < 0 ? [first] : [number, first];
    return [...ordered.map((index) => cells[index]), ...cells.filter((_, index) => !ordered.includes(index))]
      .map((cell) => cell.trim()).join('\n');
  }).join('\n');
}

export function has_unmapped_sample_numbers(text: string): boolean {
  text = expand_sample_rows(text);
  const numbers = [...text.matchAll(sample_number)];
  if (numbers.length < 2) return false;
  const ids = numbers.map((match) => match[1].trim());
  if (ids.some((id) => !id) || new Set(ids).size !== ids.length) return true;
  return numbers.some((match, index) => {
    const section = text.slice(match.index + match[0].length, numbers[index + 1]?.index);
    const names = [...section.matchAll(sample_name)];
    return names.length !== 1 || !names[0][1].trim() || Boolean(section.slice(0, names[0].index).trim());
  });
}

export function split_by_product(text: string, rows_only = false, include_preamble = true): { product: string; text: string; aliases?: string[] }[] {
  const lines = text.split('\n');
  const heads: { line: number; name: string; korean: boolean; aliases: string[] }[] = [];
  lines.forEach((l, n) => {
    const names = l.split('|').map((cell) => cell.match(product_heading)).filter((match) => match !== null);
    const name = names.find((match) => korean_product_heading(match[1])) ?? names[0];
    if (!name) return;
    const previous = heads.at(-1);
    const bilingual = /^영문/.test(name[1]) || (previous && lines.slice(previous.line + 1, n).every((line) => !line.trim()));
    if (!rows_only && !l.includes('|') && !korean_product_heading(name[1]) && previous?.korean && !previous.aliases.length && bilingual) {
      previous.aliases.push(name[2].trim());
      return;
    }
    heads.push({ line: n, name: name[2].trim(), korean: korean_product_heading(name[1]), aliases: names.filter((match) => match !== name).map((match) => match[2].trim()) });
  });
  if (rows_only) return heads.map((head) => ({ product: head.name, aliases: head.aliases, text: lines[head.line] }));
  if (new Set(heads.map((h) => h.name.replace(/\s+/g, ''))).size < 2) return [];
  const pre = [...new Set([...(include_preamble ? lines.slice(0, heads[0].line) : []), ...lines.filter((line) => line.trim() === orphan_row_marker)])].join('\n').trim();
  return heads.map((h, k) => ({
    product: h.name,
    aliases: h.aliases,
    text: [pre, lines.slice(h.line, k + 1 < heads.length ? heads[k + 1].line : lines.length).join('\n').trim()].filter(Boolean).join('\n'),
  }));
}

export function split_nutrition_samples(text: string) {
  text = expand_sample_rows(text);
  const matches = [...text.matchAll(sample_name)];
  if (!matches.length || (matches.length === 1 && matches[0][1].trim())) return [];
  const header = text.slice(0, matches[0].index).split(/\r?\n/).filter((line) =>
    /^(?:영양성분 (?:분석|시험)(?: 결과)?|(?:기준\s*[:：]\s*)?100\s*(?:g|mL)\s*당)\s*$/i.test(line.trim())).join('\n');
  return matches.map((match, index) => ({
    sample: match[1].trim(),
    text: [header, `시료명: ${match[1].trim()}`, text.slice(match.index + match[0].length, matches[index + 1]?.index).trim()].filter(Boolean).join('\n'),
  }));
}
