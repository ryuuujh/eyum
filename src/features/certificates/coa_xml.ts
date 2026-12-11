// Word·Excel XML 읽기 도우미 (브라우저·서버 공용). 원본 글자 읽기(coa_extract_server.ts)와 Word 원본 모양 읽기(coa_docx_layout.ts)가 같이 쓴다

/** 문자 번호 → 글자. 유니코드 범위 밖이면 대체 글자(�) — 잘못된 값 하나로 파일 전체를 못 읽지 않게 (2026-12-11 무작위 시험) */
const code_point = (value: number) => (Number.isInteger(value) && value >= 0 && value <= 0x10ffff ? String.fromCodePoint(value) : "�");

export const decode_xml = (value: string) =>
  value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => code_point(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => code_point(parseInt(n, 16)))
    .replace(/&amp;/g, "&");

/** 요소 하나: 통째(whole), 여는 태그의 속성(attrs), 안쪽(inner, 스스로 닫는 요소는 "") */
export type XmlElement = { whole: string; attrs: string; inner: string };

/**
 * tag 요소를 앞에서부터 차례로 꺼낸다 (같은 요소가 안에 또 있는 경우는 생각하지 않음 — 시트 행·칸, 글꼴·서식처럼 겹치지 않는 요소용).
 * 정규식 `<tag[\s\S]*?</tag>` 대신 쓴다: 닫는 태그가 없는 파일에서 정규식은 여는 태그마다 문서 끝까지 다시 읽어
 * 서버가 몇 분씩 멈췄다 (2026-12-11 무작위 시험 — 닫지 않은 <row> 8만 개 = 9초). 여기서는 닫는 태그가 없으면 바로 멈춘다
 */
export function xml_elements(xml: string, tag: string): XmlElement[] {
  const out: XmlElement[] = [];
  const open = `<${tag}`;
  const close = `</${tag}>`;
  let from = 0;
  for (;;) {
    let start = xml.indexOf(open, from);
    // <fonts 처럼 이름이 tag로 시작하는 다른 요소는 건너뛴다
    while (start !== -1 && !/[\s>/]/.test(xml[start + open.length] ?? "")) start = xml.indexOf(open, start + open.length);
    if (start === -1) return out;
    const head_end = xml.indexOf(">", start);
    if (head_end === -1) return out;
    const self_closing = xml[head_end - 1] === "/";
    const attrs = xml.slice(start + open.length, self_closing ? head_end - 1 : head_end).trim();
    if (self_closing) {
      out.push({ whole: xml.slice(start, head_end + 1), attrs, inner: "" });
      from = head_end + 1;
      continue;
    }
    const end = xml.indexOf(close, head_end + 1);
    if (end === -1) return out;
    out.push({ whole: xml.slice(start, end + close.length), attrs, inner: xml.slice(head_end + 1, end) });
    from = end + close.length;
  }
}

/** tag 요소를 모두 뺀 xml (닫는 태그가 없는 요소는 그대로 둔다, xml_elements와 같은 이유) */
export function without_elements(xml: string, tag: string) {
  let out = "";
  let from = 0;
  const open = `<${tag}`;
  const close = `</${tag}>`;
  for (;;) {
    let start = xml.indexOf(open, from);
    while (start !== -1 && !/[\s>/]/.test(xml[start + open.length] ?? "")) start = xml.indexOf(open, start + open.length);
    if (start === -1) break;
    const head_end = xml.indexOf(">", start);
    if (head_end === -1) break;
    const end = xml[head_end - 1] === "/" ? head_end + 1 : (() => {
      const at = xml.indexOf(close, head_end + 1);
      return at === -1 ? -1 : at + close.length;
    })();
    if (end === -1) break;
    out += xml.slice(from, start);
    from = end;
  }
  return out + xml.slice(from);
}

/**
 * xml 안에서 바깥쪽(다른 요소 안에 들어 있지 않은) 요소만 순서대로 꺼낸다.
 * 표 안의 표, 글상자 안의 문단처럼 같은 요소가 안에 또 있으면 짧은 일치(.*?)로는 바깥 요소가 안쪽 닫는 태그에서 일찍 끝난다
 */
export function top_elements(xml: string, tags: string[]) {
  const out: string[] = [];
  // 태그 안 속성은 '<'를 넘지 않게 ([^<>]) — '>'가 없는 깨진 태그에서 문서 끝까지 다시 읽지 않게 (2026-12-11 무작위 시험)
  const re = new RegExp(`<(/?)(${tags.join("|")})(?=[\\s>/])[^<>]*?(/?)>`, "g");
  let depth = 0;
  let start = -1;
  for (const match of xml.matchAll(re)) {
    const closing = match[1] === "/";
    const self_closing = match[3] === "/";
    if (closing) {
      depth = Math.max(0, depth - 1);
      if (depth === 0 && start !== -1) {
        out.push(xml.slice(start, match.index + match[0].length));
        start = -1;
      }
    } else if (self_closing) {
      if (depth === 0) out.push(match[0]);
    } else {
      if (depth === 0) start = match.index;
      depth += 1;
    }
  }
  return out;
}

/** 요소의 여는·닫는 태그를 뺀 안쪽 */
export const inner_of = (element: string) => element.slice(element.indexOf(">") + 1, element.lastIndexOf("</"));

export function word_paragraph(xml: string) {
  let out = "";
  for (const match of xml.matchAll(/<w:t(?:\s[^<>]*)?>([^<]*)<\/w:t>|<w:tab\/>|<w:br\/>/g)) out += match[0].startsWith("<w:t") && match[1] !== undefined ? decode_xml(match[1]) : " ";
  return out.replace(/\s+/g, " ").trim();
}
