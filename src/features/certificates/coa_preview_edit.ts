// 문서 미리보기에서 글·자리 고치기 (2026-12-13 담당자 요청 — 편집 화면에서 자리를 바꾸면 결과를 못 본 채 맞춰야 했음.
// 내려받을 PDF 모양 그대로인 미리보기에서 줄을 눌러 커서를 놓고 Spacebar·Backspace·Enter와 글자 입력으로 직접 옮긴다).
// 이 파일은 화면(틀 안 문서)과 떨어진 규칙만 둔다: 틀 안 글 읽기·커서 자리 세기, 키 하나가 문서를 어떻게 바꾸는지, 바꾼 문서 만들기.
// 정렬 단추는 두지 않는다 (담당자 결정: "그냥 정렬 말고 키보드로 직접 옮기는 거")

import { position_only, with_position, space_lines, space_lines_max, table_spans, text_align_of, type DocBlock } from "./coa_document";

/** 틀 안 문서의 노드 가운데 여기서 쓰는 부분 (DOM Node가 그대로 맞는다) */
export type EditNode = { nodeType: number; nodeName: string; nodeValue: string | null; childNodes: ArrayLike<EditNode> };

/** 글로 세지 않는 요소: 그림·펜 획 */
const skipped = (node: EditNode) => /^(img|svg)$/i.test(node.nodeName);
const is_break = (node: EditNode) => /^br$/i.test(node.nodeName);
/**
 * 왼쪽·오른쪽 끝으로 나뉜 줄(print_html의 p.right_line): 저장된 글의 마지막 탭 자리를 두 <span>으로 나눠 그려 탭 글자가 없다.
 * 첫 자식 뒤를 탭 한 글자로 센다 (2026-12-14 담당자 지적 — 탭을 세지 않아 화면 글과 저장된 글이 달라 이 줄은 누를 수 없었음)
 */
const is_split = (node: EditNode) => node.nodeType === 1 && /(^|\s)right_line(\s|$)/.test(String((node as { className?: unknown }).className ?? ""));

/** 인쇄용 문서의 글 요소를 저장된 글로 읽는다: 글 노드는 그대로, <br>은 줄바꿈, 나뉜 줄은 두 토막 사이에 탭 (print_html의 html_escape와 반대) */
export function linear_text(node: EditNode): string {
  if (node.nodeType === 3) return node.nodeValue ?? "";
  if (is_break(node)) return "\n";
  if (skipped(node)) return "";
  let out = "";
  Array.from(node.childNodes).forEach((child, index) => {
    out += linear_text(child);
    if (index === 0 && is_split(node)) out += "\t";
  });
  return out;
}

/** 커서 자리(노드와 그 안 위치)가 글의 몇째 글자 앞인지. root 밖이면 null */
export function caret_offset(root: EditNode, node: EditNode, offset: number): number | null {
  let count = 0;
  let found: number | null = null;
  const walk = (now: EditNode): boolean => {
    if (now === node) {
      if (now.nodeType === 3) found = count + Math.min(offset, (now.nodeValue ?? "").length);
      else {
        let inner = count;
        Array.from(now.childNodes)
          .slice(0, offset)
          .forEach((child) => (inner += linear_text(child).length));
        found = inner + (is_split(now) && offset > 1 ? 1 : 0);
      }
      return true;
    }
    if (now.nodeType === 3 || is_break(now) || skipped(now)) {
      count += linear_text(now).length;
      return false;
    }
    const kids = Array.from(now.childNodes);
    for (let index = 0; index < kids.length; index += 1) {
      if (walk(kids[index])) return true;
      if (index === 0 && is_split(now)) count += 1;
    }
    return false;
  };
  walk(root);
  return found;
}

/** 글의 몇째 글자 앞(offset)에 커서를 놓을 노드와 위치. 글보다 크면 맨 끝 */
export function caret_point<T extends EditNode>(root: T, offset: number): { node: T; offset: number } {
  let left = Math.max(0, offset);
  const walk = (now: EditNode): { node: EditNode; offset: number } | null => {
    const kids = Array.from(now.childNodes);
    for (let index = 0; index < kids.length; index += 1) {
      const child = kids[index];
      if (child.nodeType === 3) {
        const size = (child.nodeValue ?? "").length;
        if (left <= size) return { node: child, offset: left };
        left -= size;
      } else if (is_break(child)) {
        if (left === 0) return { node: now, offset: index };
        left -= 1;
      } else if (!skipped(child)) {
        const hit = walk(child);
        if (hit) return hit;
      }
      // 나뉜 줄의 탭 자리: 탭 바로 앞이면 왼쪽 토막 끝에, 아니면 탭 한 글자를 건넌다
      if (index === 0 && is_split(now)) {
        if (left === 0) return { node: child, offset: child.childNodes.length };
        left -= 1;
      }
    }
    return null;
  };
  const hit = walk(root) ?? { node: root, offset: root.childNodes.length };
  return hit as { node: T; offset: number };
}

/** 고치는 자리: 칸 id와, 표면 몇째 행·열 */
export type EditPlace = { id: string; cell: { r: number; c: number } | null };

/** 미리보기에 글머리 기호('• ')를 붙여 그리는 줄 */
export const shown_prefix = (block: DocBlock) => (block.kind === "bullet" ? "• " : "");

/** 그 자리에 저장된 글. 없는 자리면 null */
export function place_text(blocks: DocBlock[], place: EditPlace): string | null {
  const block = blocks.find((item) => item.id === place.id);
  if (!block) return null;
  if (block.kind === "table") return place.cell ? (block.rows[place.cell.r]?.cells[place.cell.c]?.target ?? null) : null;
  return place.cell ? null : block.target;
}

/** 표의 r행에서 화면에 그려진 k째 칸이 저장된 몇째 열인지 (합쳐져 가려진 칸은 그리지 않으므로 건너뛴다). 없으면 null */
export function shown_cell(block: DocBlock, r: number, k: number): number | null {
  if (block.kind !== "table" || !block.rows[r]) return null;
  const columns = Math.max(1, ...block.rows.map((row) => row.cells.length));
  const hidden = table_spans(block).hidden;
  const shown = Array.from({ length: columns }, (_, c) => c).filter((c) => !hidden.has(`${r}:${c}`));
  return shown[k] ?? null;
}
/** shown_cell의 반대: 저장된 c열이 그 행에서 화면의 몇째 칸인지. 가려진 칸이면 -1 */
export function shown_index(block: DocBlock, r: number, c: number): number {
  if (block.kind !== "table" || !block.rows[r]) return -1;
  const hidden = table_spans(block).hidden;
  if (hidden.has(`${r}:${c}`)) return -1;
  let k = 0;
  for (let at = 0; at < c; at += 1) if (!hidden.has(`${r}:${at}`)) k += 1;
  return k;
}

/** 글자 하나의 화면 자리 (틀 안 좌표) */
export type CharBox = { top: number; right: number };

/**
 * 커서 자리(at)에 Spacebar로 빈칸을 더 넣어도 화면이 그대로인지 — 그런 빈칸은 받지 않는다.
 * 줄 끝 빈칸은 화면에 그리지 않아(pre-wrap, Word도 같음) 이미 다음 줄로 넘어간 자리에서 더 누르면 보이지 않는 빈칸이 쌓이고,
 * Backspace를 그만큼 눌러야 줄이 올라왔다 (2026-12-14 담당자 지적 — "backspace 누르니까 다시 위로 안 올라와", "우측 끝에서 안 넘어가").
 * 커서 바로 앞이 빈칸이고, 그 뒤 첫 글자(빈칸이 아닌)가 그 빈칸보다 아랫줄이면 숨는 빈칸이다.
 * 뒤에 글이 없거나 줄 나눔이면 앞 빈칸이 이미 글 폭(edge)을 넘었을 때 숨는 빈칸이다. box: 글자 번호 → 화면 자리(재지 못하면 null — 그때는 막지 않는다)
 */
export function space_hidden(text: string, at: number, box: (index: number) => CharBox | null, edge: number): boolean {
  if (at <= 0 || at > text.length || text[at - 1] !== " ") return false;
  const prev = box(at - 1);
  if (!prev) return false;
  let next = at;
  while (next < text.length && text[next] === " ") next += 1;
  if (next >= text.length || text[next] === "\n") return prev.right > edge + 0.5;
  const after = box(next);
  return !!after && after.top > prev.top + 1;
}

/**
 * 가운데·오른쪽 정렬된 한 줄 글의 앞 여백이 빈칸 몇 개인지 (편집 화면의 unalign_on_backspace와 같은 셈).
 * 글이 칸 폭을 채웠거나 여백이 빈칸 하나보다 작으면 null
 */
export function pad_spaces(text_width: number, room: number, space_width: number, align: "center" | "right"): number | null {
  if (!(space_width > 0) || !(text_width > 0) || text_width >= room) return null;
  const gap = align === "center" ? (room - text_width) / 2 : room - text_width;
  const spaces = Math.round(gap / space_width);
  return spaces >= 1 ? spaces : null;
}

/** 키를 누른 순간의 상태. start·end = 고른 범위(글머리 기호는 뺀 자리) */
export type KeyState = {
  text: string;
  start: number;
  end: number;
  /** 이 칸 위에 띄운 빈 줄 수 */
  lines: number;
  /** 아래 칸 위에 띄운 빈 줄 수 (아래 칸이 없으면 null) */
  next_lines: number | null;
  /** 표 칸 안인지 (표 칸은 칸 사이 빈 줄을 건드리지 않는다) */
  in_cell: boolean;
  /** 가운데·오른쪽 정렬된 한 줄 글이면 앞 여백의 빈칸 수, 아니면 null */
  pad: number | null;
};

/**
 * 키 하나가 하는 일.
 * native = 브라우저에 맡긴다(보통 글자 입력·지우기), stop = 아무것도 하지 않는다,
 * text = 글을 바꾼다(unalign이면 정렬을 풀고 앞 여백을 빈칸으로), space = 이 칸 위 빈 줄 수, next_space = 아래 칸 위 빈 줄 수
 */
export type KeyEdit = { kind: "native" } | { kind: "stop" } | { kind: "text"; text: string; caret: number; unalign?: boolean } | { kind: "space"; lines: number } | { kind: "next_space"; lines: number };

export type EditKey = "Enter" | "Backspace" | "Delete" | " " | "Tab";

/**
 * 규칙 (워드처럼 — 보이는 자리가 곧 PDF 자리):
 * - Enter: 줄 맨 앞이면 이 줄 위에 빈 줄 하나(글과 따로 저장되는 '칸 위 빈 줄'), 줄 맨 끝이면 아래 줄을 한 줄 민다, 가운데면 그 자리에서 줄을 나눈다.
 *   표 칸 안에서는 늘 칸 안 줄바꿈
 * - Backspace: 줄 맨 앞에서 — 정렬된 줄이면 정렬을 풀고 앞 여백을 빈칸으로 바꿔 한 칸 당긴다, 아니면 위 빈 줄을 하나 지운다. 그 밖에는 글자 지우기
 * - Delete: 줄 맨 끝에서 아래 줄 위 빈 줄을 하나 지운다
 * - Spacebar: 정렬된 줄 맨 앞이면 정렬을 풀고 한 칸 민다(정렬된 채로는 앞 빈칸이 자리를 못 바꾼다). 그 밖에는 빈칸 입력
 * - Tab: 탭 글자를 넣는다 (초점이 틀 밖으로 나가지 않게)
 */
export function key_edit(key: EditKey, state: KeyState): KeyEdit {
  const { text, start, end } = state;
  const put = (piece: string): KeyEdit => ({ kind: "text", text: text.slice(0, start) + piece + text.slice(end), caret: start + piece.length });
  if (key === "Tab") return put("\t");
  if (start !== end) return key === "Enter" ? put("\n") : { kind: "native" };
  if (key === "Enter") {
    if (state.in_cell) return put("\n");
    if (start === 0) return state.lines < space_lines_max ? { kind: "space", lines: state.lines + 1 } : { kind: "stop" };
    if (start >= text.length) return state.next_lines !== null && state.next_lines < space_lines_max ? { kind: "next_space", lines: state.next_lines + 1 } : { kind: "stop" };
    return put("\n");
  }
  if (key === "Backspace") {
    if (start > 0) return { kind: "native" };
    if (state.pad !== null && text) return { kind: "text", text: " ".repeat(state.pad - 1) + text, caret: state.pad - 1, unalign: true };
    if (!state.in_cell && state.lines > 0) return { kind: "space", lines: state.lines - 1 };
    return { kind: "stop" };
  }
  if (key === "Delete") {
    if (start < text.length) return { kind: "native" };
    if (!state.in_cell && state.next_lines) return { kind: "next_space", lines: state.next_lines - 1 };
    return { kind: "stop" };
  }
  if (start === 0 && state.pad !== null && text) return { kind: "text", text: " ".repeat(state.pad + 1) + text, caret: state.pad + 1, unalign: true };
  return { kind: "native" };
}

const with_space = (block: DocBlock, lines: number): DocBlock => {
  const rest = { ...block };
  delete rest.space_before;
  const count = Math.max(0, Math.min(space_lines_max, Math.round(lines)));
  return count ? { ...rest, space_before: count } : rest;
};

/** 키 상태에 넣을 빈 줄 수: 이 칸 위와 아래 칸 위 */
export function place_lines(blocks: DocBlock[], id: string): { lines: number; next_lines: number | null } {
  const index = blocks.findIndex((block) => block.id === id);
  const next = index >= 0 ? blocks[index + 1] : undefined;
  return { lines: index >= 0 ? space_lines(blocks[index]) : 0, next_lines: next ? space_lines(next) : null };
}

/**
 * 고친 내용을 문서에 넣는다 (편집 화면의 set_text·unalign_text·set_cell·빈 줄 바꾸기와 같은 규칙). 바뀐 것이 없거나 자리가 없으면 null.
 * 되돌리기 묶음 이름(merge)도 편집 화면과 같게: 같은 칸 글을 이어 치면 한 단계
 */
/** keep_plain: 위치만 바꾸는 화면(문서 화면)에서 — 글자만 있는 글(plain_target)을 따로 남겨 번역문 검수 화면에는 위치 조정이 보이지 않게 한다 */
export function apply_preview_edit(blocks: DocBlock[], place: EditPlace, edit: KeyEdit, keep_plain = false): { blocks: DocBlock[]; merge?: string } | null {
  const index = blocks.findIndex((block) => block.id === place.id);
  if (index < 0 || edit.kind === "native" || edit.kind === "stop") return null;
  if (edit.kind === "space" || edit.kind === "next_space") {
    const at = edit.kind === "space" ? index : index + 1;
    const block = blocks[at];
    if (!block || space_lines(block) === Math.max(0, Math.min(space_lines_max, Math.round(edit.lines)))) return null;
    return { blocks: blocks.map((item, i) => (i === at ? with_space(item, edit.lines) : item)) };
  }
  const block = blocks[index];
  if (block.kind === "table") {
    const spot = place.cell;
    const cell = spot ? block.rows[spot.r]?.cells[spot.c] : undefined;
    if (!spot || !cell || (cell.target === edit.text && !edit.unalign)) return null;
    const rows = block.rows.map((row, r) => (r === spot.r ? { ...row, cells: row.cells.map((item, c) => (c === spot.c ? { ...(keep_plain ? with_position(item, edit.text) : { ...item, target: edit.text }), ...(edit.unalign ? { align: "left" as const } : {}) } : item)) } : row));
    return { blocks: blocks.map((item, i) => (i === index ? { ...block, rows } : item)), merge: `cell:${block.id}:${spot.r}:${spot.c}` };
  }
  if (place.cell || (block.target === edit.text && !edit.unalign)) return null;
  const next = keep_plain ? with_position(block, edit.text) : { ...block, target: edit.text };
  if (edit.unalign) {
    // 제목은 기본이 가운데라 왼쪽으로 적어 둔다
    if (block.kind === "title") next.align = "left";
    else delete next.align;
  } else if (!edit.text && text_align_of(block)) {
    // 정렬된 줄의 글을 다 지우면 정렬도 푼다 (빈 줄의 커서가 정렬 자리에만 서지 않게)
    delete next.align;
    delete next.tab_right;
  }
  return { blocks: blocks.map((item, i) => (i === index ? next : item)), merge: `text:${block.id}` };
}

/**
 * 자리만 옮기는 화면(문서 미리보기)에서 받아도 되는 글 바뀜인지: 글자는 그대로이고 빈칸·탭·줄 나눔만 달라졌을 때 (줄 앞뿐 아니라 줄 가운데·끝도).
 * 2026-12-13 담당자 요청으로 줄 가운데의 Spacebar·Enter·Backspace도 받는다 (처음에는 줄 앞 빈칸과 글 앞뒤 빈 줄만 받았음).
 * 글자를 넣거나 지운 것은 아니다 (글은 편집 화면에서 — 대조 색을 보면서 고치게).
 * 숫자는 빈칸으로 쪼개거나 붙일 수 없다 ('12 mg' → '1 2 mg', '1 000' → '1000' — 값이 달라진다)
 */
export function only_moved(plain: string, after: string) {
  // 견주는 글은 직전 글이 아니라 글자만 있는 글이다 (position_only — 여러 번에 나눠 눌러도 값 안에 빈칸이 남지 않게)
  return position_only(plain, after);
}

/** 대조 결과 자리('칸 id' 또는 '표 id:행:열') → 미리보기에서 찾을 자리. 그 밖의 자리(쪽 표시 등)는 null */
export function tone_place(key: string): EditPlace | null {
  const parts = key.split(":");
  if (parts.length === 1 && parts[0]) return { id: parts[0], cell: null };
  if (parts.length !== 3 || parts[0] === "page") return null;
  const r = Number(parts[1]);
  const c = Number(parts[2]);
  return Number.isInteger(r) && Number.isInteger(c) && r >= 0 && c >= 0 ? { id: parts[0], cell: { r, c } } : null;
}
