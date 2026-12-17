// CoA 번역 '문서' 모델 (브라우저·서버 공용).
// 원본 성적서의 양식(제목·소제목·문단·글머리표·표·서명란)을 읽는 순서대로 블록에 담는다.
// 화면 편집·Word·PDF 내보내기가 모두 이 블록을 그대로 그리므로 화면과 내보낸 파일의 내용이 같다.
// 숫자·단위·기호·LOT 대조는 블록(표는 칸) 단위로 한다. (cursor_test document.ts · segments.ts 로직을 옮김)

/**
 * ignored: 담당자가 '이 경고 무시'를 누른 대조 경고의 키 (같은 불일치일 때만 숨긴다)
 * ai_target: AI가 처음 번역한 글 (AI 번역을 받을 때만 채움). 담당자가 고쳐 이 글과 낱말이 달라지면 '처음 번역과 다름'으로 표시한다
 * saved_target: 처음 번역이 없는 예전 번역본을 열 때의 글 (화면에서만 쓰고 저장하지 않음). 달라지면 '저장된 번역과 다름'
 * approved_target: 검수 완료로 저장할 때의 글. 지금 글이 이와 같으면 그 칸의 경고는 담당자가 검수 때 보고 넘긴 것으로 보고 숨긴다
 *   (2026-12-05 담당자 결정: 검수 완료 = 검수가 끝남. 그 뒤 고친 칸은 다시 경고)
 * plain_target: 문서 화면에서 위치(띄어쓰기·줄 나눔)를 조정하기 전의 글 (2026-12-13 담당자 결정 — 위치 조정은 번역문 검수 화면에 보이지 않게).
 *   있으면 target은 '위치를 입힌 글'(문서 화면·PDF·Word에 나가는 글)이고 plain_target이 '글자만 있는 글'(번역문 검수 화면·검사가 읽는 글)이다.
 *   둘은 빈칸·줄 나눔만 다르다. 위치를 조정한 적이 없으면 없다 (target 하나가 둘 다)
 */
/**
 * align: 이 칸만의 글 정렬 (없으면 표 정렬). 가운데·오른쪽 정렬 칸의 글 맨 앞에서 Backspace를 누르면 그 칸을 'left'로 바꾸고
 *   보이던 앞 여백을 띄어쓰기로 채워, 지울 때마다 글이 한 칸씩 왼쪽으로 온다 (2026-12-08 담당자 요청 — Word처럼 앞 여백을 지우기)
 */
/** merge: 원본에서 합쳐진 칸에 가려진 칸 (left = 왼쪽 칸에 합침, up = 위 칸에 합침). 표는 칸 수를 그대로 두고 그릴 때만 합친다 (table_spans, 2026-12-10 담당자 요청) */
export type DocCell = { source: string; target: string; plain_target?: string; ignored?: string[]; ai_target?: string; saved_target?: string; approved_target?: string; align?: "left" | "center" | "right"; merge?: "left" | "up" };
export type DocTextKind = "title" | "heading" | "paragraph" | "bullet" | "signature";
/** page: 원본 PDF의 몇 쪽에 있던 블록인지 (AI가 원본 파일을 직접 읽어 번역할 때만 채움). 번역본 화면에 '2쪽' 구분선을 그리는 데 쓴다
 *  (2026-12-05 담당자 요청: 그림으로 된 쪽이 번역본 어디서부터인지 보이게). 내보낸 Word·PDF에는 넣지 않는다 */
/** space_before: 이 칸 위에 띄운 빈 줄 수 (칸 사이를 눌러 Enter로 늘리고 Backspace로 줄인다, 2026-12-10 담당자 요청). 번역문 글자와 따로 저장해 대조·재번역에 섞이지 않는다
 *  page_break_before: 이 칸부터 다음 쪽 (2026-12-10 칸 사이 Ctrl+Enter → 2026-12-11 Ctrl+Enter는 빼고 원본 쪽이 바뀌는 곳에 자동 → 2026-12-12 자동도 뺌: 빈 줄이 쪽 끝을 넘을 때만 생김, 칸 사이 Backspace로 뺌). Word는 쪽 나누기, PDF는 다음 쪽에서 시작. 새 쪽 맨 위라 띄운 빈 줄은 내보낼 때 넣지 않는다 */
/** frame: 원본에서 테두리 상자로 둘러싸인 칸 묶음 번호 (이어진 칸이 같은 번호면 한 상자, 2026-12-11 담당자 요청). frame_fill: 그 상자 바탕이 회색 */
export type DocBlock =
  | { id: string; kind: DocTextKind; source: string; target: string; plain_target?: string; ignored?: string[]; ai_target?: string; saved_target?: string; approved_target?: string; page?: number; frame?: number; frame_fill?: boolean; image?: SignatureImage; ink?: InkStroke[]; /** 담당자가 직접 넣은 줄: 원본과 비교하지 않는다 */ added?: boolean; /** 미리보기에서 그림을 다른 쪽으로 넘길 때 그 쪽에 붙일 칸이 없어 프로그램이 만든 빈 칸 (그림이 떠나면 같이 없앤다 — 담당자가 만든 빈 칸은 남긴다) */ image_holder?: boolean; space_before?: number; page_break_before?: boolean; /** 담당자가 편집 화면에서 넣은 쪽 나누기 (열 때 빼지 않는다) */ break_by_hand?: boolean; /** 쪽 나누기 선 위에 남겨 둔 빈 줄 수 (편집 화면에만 — Enter로 띄운 빈 줄이 쪽 끝을 넘어 쪽 나누기로 바뀔 때의 '쪽 끝까지 빈 줄'. Backspace로 쪽 나누기를 빼면 이 줄 수로 돌아간다, 2026-12-12) */ space_above_break?: number; /** 이 칸 위 가로 구분선 (원본에 있으면) */ rule_above?: boolean; /** 마지막 탭 뒤 글을 줄 오른쪽 끝에 (원본에서 한 줄 왼쪽·오른쪽 끝에 나뉘어 있는 글) */ tab_right?: boolean; /** 원본 글 굵기 (all 줄 전체, label 이름만). 화면·PDF·Word에는 쓰지 않는다 (shown_bold) */ bold?: "all" | "label"; /** 굵기를 원본 파일(Word·Excel)에서 그대로 읽었음. AI가 쪽 그림을 보고 판단한 굵기는 틀릴 때가 많아 쓰지 않는다 (2026-12-11 담당자 요청) */ bold_exact?: boolean; /** 원본 글 크기 (본문보다 작게·크게) */ size?: "small" | "large"; /** 원본 줄 정렬 (없으면 제목은 가운데, 다른 줄은 왼쪽) */ align?: "left" | "center" | "right"; /** 글자 크기(pt, 번역문 본문 9.5pt 기준으로 원본 본문과의 비율을 옮긴 값). 있으면 size보다 먼저 */ font_pt?: number }
  | { id: string; kind: "table"; rows: { header: boolean; cells: DocCell[]; /** 담당자가 직접 넣은 행 */ added?: boolean }[]; page?: number; frame?: number; frame_fill?: boolean; image?: SignatureImage; ink?: InkStroke[]; align?: TableAlign; space_before?: number; page_break_before?: boolean; /** 담당자가 편집 화면에서 넣은 쪽 나누기 (열 때 빼지 않는다) */ break_by_hand?: boolean; /** 쪽 나누기 선 위에 남겨 둔 빈 줄 수 (편집 화면에만 — Enter로 띄운 빈 줄이 쪽 끝을 넘어 쪽 나누기로 바뀔 때의 '쪽 끝까지 빈 줄'. Backspace로 쪽 나누기를 빼면 이 줄 수로 돌아간다, 2026-12-12) */ space_above_break?: number; rule_above?: boolean; /** 테두리·바탕 없는 표 (원본의 '이름 위·값 아래' 항목 칸처럼 선 없이 늘어놓은 것) */ plain?: boolean; /** 표 선 모양 (없으면 모든 칸 선): horizontal 가로선만, outer 바깥 테두리만, none 선·머리 칸 바탕 없음 */ borders?: "horizontal" | "outer" | "none"; /** 열 넓이 비율(%, 열마다 하나, 합 100) */ col_widths?: number[]; /** 이름표 열 (열마다 하나, true = 그 열의 본문 칸이 이름표 — 원본에서 바탕색·굵기로 구분된 '성적서 번호 | 값 | 발행일 | 값' 꼴, 2026-12-13 담당자 요청) */ label_cols?: boolean[]; /** 표 칸 글자 크기(pt, font_pt와 같은 기준) */ font_pt?: number };

/**
 * 원본 쪽에 맞춰 자동으로 넣었던 쪽 나누기를 뺀다 (2026-12-12 담당자 요청 — 번역문은 이어지게, 원본이 쪽을 바꾼 자리에서 번역문도 쪽을 바꿀 필요 없음.
 * 2026-12-11에는 원본 쪽이 바뀌는 첫 칸에 자동으로 넣었으나, 번역문이 원본 한 쪽보다 길면 넘친 몇 줄 뒤가 빈 채로 다음 쪽이 됐다).
 * 자동으로 넣던 자리(쪽 번호가 앞에서 본 가장 큰 쪽보다 큰 첫 칸)의 쪽 나누기만 빼고, 담당자가 넣은 것(break_by_hand, 또는 선 위에 빈 줄을 남긴 것)과
 * 다른 자리의 쪽 나누기는 그대로 둔다. 바뀐 것이 없으면 받은 배열을 그대로 돌려준다
 */
export function drop_source_page_breaks(blocks: DocBlock[]): DocBlock[] {
  let top = 0;
  let changed = false;
  const out = blocks.map((block, index) => {
    const page = block.page;
    if (!page) return block;
    const starts = index > 0 && top > 0 && page > top;
    top = Math.max(top, page);
    if (!starts || !block.page_break_before || block.break_by_hand || block.space_above_break) return block;
    changed = true;
    const rest = { ...block };
    delete rest.page_break_before;
    return rest;
  });
  return changed ? out : blocks;
}

/**
 * 원본 테두리 상자 (2026-12-11 담당자 요청 — 원문 제목 둘레·'견본' 안내 둘레의 사각형 선이 번역문에는 없었음).
 * AI는 상자마다 첫 칸·끝 칸 순서(1부터)만 문서 끝에 한 번 적는다 (칸마다 필드를 두지 않아 비용이 거의 늘지 않음).
 * 잘못된 범위, 앞 상자와 겹치는 범위, 표 하나뿐인 상자(표 테두리와 같음)는 버린다. 상자 번호는 1부터 다시 매긴다
 */
export function apply_frames<T extends DocBlock>(blocks: T[], frames: readonly { first: number; last: number; shaded: boolean }[]): T[] {
  const marks = new Map<number, { n: number; fill: boolean }>();
  let used = 0;
  let n = 0;
  const sorted = [...frames].filter((frame) => Number.isInteger(frame.first) && Number.isInteger(frame.last)).sort((a, b) => a.first - b.first);
  for (const frame of sorted) {
    if (frame.first < 1 || frame.last < frame.first || frame.last > blocks.length || frame.first <= used) continue;
    if (frame.first === frame.last && blocks[frame.first - 1]?.kind === "table") continue;
    n += 1;
    used = frame.last;
    for (let at = frame.first; at <= frame.last; at += 1) marks.set(at - 1, { n, fill: frame.shaded === true });
  }
  if (!marks.size) return blocks;
  return blocks.map((block, index) => {
    const mark = marks.get(index);
    return mark ? { ...block, frame: mark.n, ...(mark.fill ? { frame_fill: true } : {}) } : block;
  });
}

/** 상자 하나 = 같은 frame 번호로 이어진 칸들 [start, end] (칸 index). 쪽 나누기가 있으면 거기서 나눈다 */
export type FrameRun = { start: number; end: number; fill: boolean };
export function frame_runs(blocks: readonly DocBlock[]): FrameRun[] {
  const runs: FrameRun[] = [];
  blocks.forEach((block, index) => {
    const n = block.frame;
    if (typeof n !== "number" || !Number.isFinite(n)) return;
    const last = runs[runs.length - 1];
    if (last && last.end === index - 1 && blocks[index - 1]?.frame === n && !breaks_before(blocks as DocBlock[], index)) last.end = index;
    else runs.push({ start: index, end: index, fill: block.frame_fill === true });
  });
  return runs;
}

/** 상자에서 빼기: 그 칸이 든 상자의 모든 칸에서 frame을 지운다 */
export function without_frame<T extends DocBlock>(blocks: T[], index: number): T[] {
  const run = frame_runs(blocks).find((item) => index >= item.start && index <= item.end);
  if (!run) return blocks;
  return blocks.map((block, at) => {
    if (at < run.start || at > run.end) return block;
    const rest = { ...block };
    delete rest.frame;
    delete rest.frame_fill;
    return rest;
  });
}

/**
 * 표 하나만 남은 상자는 뺀다 (apply_frames가 처음부터 받지 않는 모양). 상자 [표, 서명 줄]에서 서명 줄이
 * 표 안으로 되돌아가면(restore_table_cells) 표 혼자 상자로 남던 것 (2026-12-11 무작위 시험)
 */
export function without_lone_table_frames<T extends DocBlock>(blocks: T[]): T[] {
  let out = blocks;
  for (const run of frame_runs(blocks)) if (run.start === run.end && blocks[run.start].kind === "table") out = without_frame(out, run.start);
  return out;
}

/**
 * 표 칸 위 원문 줄(편집 화면)의 정렬 (2026-12-11 담당자 지적 — 원본에서 왼쪽인 열의 원문 줄이 표 정렬(가운데)을 따라 가운데로 나왔음).
 * 그 열의 머리 행이 아닌 칸(원문 있는 칸)이 모두 같은 칸 정렬이면 원본의 열 정렬로 보고 그 정렬, 아니면 null(표 정렬 그대로).
 * 담당자가 칸 하나만 Backspace로 왼쪽으로 만든 경우는 열 전체가 같지 않으므로 원문 줄은 그대로 남는다. 머리 행은 늘 표 정렬
 */
export function column_source_align(block: DocBlock, row: number, column: number): "left" | "center" | "right" | null {
  if (block.kind !== "table" || block.rows[row]?.header) return null;
  const cells = block.rows.filter((item) => !item.header).map((item) => item.cells[column]).filter((cell): cell is DocCell => Boolean(cell && cell.source.trim()));
  if (cells.length < 2) return null;
  const first = cells[0].align;
  return first && cells.every((cell) => cell.align === first) ? first : null;
}

/** 원본 쪽 채우기 (PDF·Word, 2026-12-11): 원본 쪽마다 번역문이 쪽 글 높이의 이 비율까지 차도록 키운다 */
export const fill_target = 0.88;
/** fits(배율) = 그 배율에서 모든 원본 쪽이 목표 높이 안에 드는지. 1에서도 안 들면 1, 아니면 max 이하에서 드는 가장 큰 배율(0.01 단위 내림) */
export function pick_fill_scale(fits: (scale: number) => boolean, max: number) {
  if (!(max > 1) || !fits(1)) return 1;
  if (fits(max)) return max;
  let low = 1;
  let high = max;
  for (let step = 0; step < 8; step += 1) {
    const mid = (low + high) / 2;
    if (fits(mid)) low = mid;
    else high = mid;
  }
  return Math.floor(low * 100) / 100;
}

/**
 * 두 언어로 나란히 찍힌 같은 줄을 한 칸으로 합친다 (2026-12-12 담당자 지적 — 베트남어 제목 'PHIẾU KẾT QUẢ KIỂM NGHIỆM' 아래 영어 'TEST REPORT'가 있는 원본에서
 * 번역문에 'TEST REPORT'가 두 번 나옴). AI는 두 줄에 같은 번역을 주므로, 이어진 글 줄(제목·소제목·문단) 둘의 번역이 같고 원문은 다르면 앞 칸만 남기고
 * 원문은 두 줄로 이어 붙인다 — 원문 대조에는 두 줄이 모두 남는다. 긴 문장(80자 초과)·글자가 없는 값·그림이 붙은 칸·쪽이나 상자가 갈리는 칸은 그대로 둔다
 */
/** 글에 쓰인 글자 체계 (로마자 / 부호 붙은 로마자 / 한글 / 한자 / 가나 / 키릴 / 태국 / 아랍 / 그 밖) — 두 줄이 서로 다른 언어인지 어림하는 데 쓴다 */
function letter_kinds(text: string) {
  const kinds: [string, RegExp][] = [
    ["a", /[A-Za-z]/u],
    ["x", /(?![A-Za-z])\p{Script=Latin}/u],
    ["k", /\p{Script=Hangul}/u],
    ["h", /\p{Script=Han}/u],
    ["j", /[\p{Script=Hiragana}\p{Script=Katakana}]/u],
    ["c", /\p{Script=Cyrillic}/u],
    ["t", /\p{Script=Thai}/u],
    ["r", /\p{Script=Arabic}/u],
    ["o", /(?![\p{Script=Latin}\p{Script=Hangul}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Cyrillic}\p{Script=Thai}\p{Script=Arabic}])\p{L}/u],
  ];
  return kinds.filter(([, re]) => re.test(text.normalize("NFC"))).map(([name]) => name).join("");
}

export function merge_twin_lines(blocks: DocBlock[]): DocBlock[] {
  const key = (text: string) => text.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
  const text_kind = (block: DocBlock) => block.kind === "title" || block.kind === "heading" || block.kind === "paragraph";
  const out: DocBlock[] = [];
  for (const block of blocks) {
    const before = out[out.length - 1];
    if (
      before && before.kind !== "table" && block.kind !== "table" && text_kind(before) && text_kind(block) &&
      key(block.target).length > 0 && key(block.target).length <= 80 && /\p{L}/u.test(block.target) &&
      key(before.target) === key(block.target) && key(before.source) !== key(block.source) &&
      // 병기 줄로 볼 수 있는 것만: 둘 다 제목·소제목이거나, 한 줄이 이미 번역 언어로 쓰여 있고(원문 = 번역문) 한쪽이 제목·소제목이거나 둘 다 ':'로 끝나는 이름표('Ghi chú:'·'Note:')일 때.
      // 그 밖의 문단은 합치지 않는다 (2026-12-12 — 판정·불검출을 자동 대조하지 않게 되면서, 'Không đạt'·'Passed'나 '대장균 -'·'Salmonella ND'처럼
      // 언어가 다른 두 결과 줄이 같은 번역을 받으면 아래 verify_pair로는 가릴 수 없어 둘째 결과가 사라졌다). 같은 글이 두 번 나오면 검수자가 한 줄을 지운다
      ((before.kind !== "paragraph" && block.kind !== "paragraph") ||
        ((key(before.source) === key(block.target) || key(block.source) === key(block.target)) &&
          (before.kind !== "paragraph" || block.kind !== "paragraph" || [before.source, block.source, block.target].every((text) => /[:：]\s*$/u.test(text))))) &&
      // 결과 표기(ND·KPH·줄표)나 탭으로 나눈 값이 든 줄은 제목으로 분류됐어도 합치지 않는다
      ![before.source, block.source, block.target].some((text) => /(?<![\p{L}\p{N}])(?:N\.?D\.?|KPH|[-–—])(?![\p{L}\p{N}])|\t/u.test(text)) &&
      // 두 원문이 서로 다른 언어로 보일 때만 병기다 (2026-12-12 재검토 3 — 'Salmonella〈탭〉ND'·'E. coli〈탭〉KPH', 'Salmonella Pass'·'E. coli Fail'처럼
      // 같은 글자 체계로 쓴 서로 다른 결과 줄이 같은 번역을 받으면 합쳐져 둘째 시험이 번역에서 사라졌음). 글자 체계가 같으면 병기인지 알 수 없어 그대로 둔다
      letter_kinds(before.source) !== letter_kinds(block.source) &&
      // 수치가 든 줄은 합치지 않는다 (PR 리뷰 2026-12-12 — 'Số: 12'·'No: 12'를 합치면 원문에는 12가 두 번, 번역에는 한 번이라 '(빠짐) → 12'가 떴음)
      !/\p{N}/u.test(`${before.source}${block.source}${block.target}`) &&
      // 시험 결과가 있는 줄('이름: 값')이나 원문과 번역이 맞지 않는 줄은 합치지 않는다 (2026-12-12 재검토 B — 'Salmonella: ND'와 'E. coli: -'가 같은 번역을 받으면
      // 한 줄로 합쳐져 둘째 결과와 경고가 사라졌음). 두 언어로 쓴 같은 제목('Ghi chú:'·'Note:'처럼 ':' 뒤가 빈 것 포함)은 합친다
      ![before.source, block.source, block.target].some((text) => /[:：]\s*\S/u.test(text)) &&
      verify_pair(before.source, before.target).length === 0 && verify_pair(block.source, block.target).length === 0 &&
      !block.image && !before.image && !block.page_break_before && before.frame === block.frame && before.page === block.page
    ) {
      out[out.length - 1] = { ...before, source: `${before.source}\n${block.source}` };
      continue;
    }
    out.push(block);
  }
  return out.length === blocks.length ? blocks : out;
}

/** 칸 위 빈 줄 수 (0~space_lines_max, 이상한 값은 0) */
export const space_lines_max = 30;
/** 이 칸 앞에서 쪽을 나누는지 (첫 칸은 이미 첫 쪽 맨 위라 나누지 않는다) */
/**
 * 그림이 떠나면 같이 없애도 되는 칸: 프로그램이 그림을 붙이려고 만든 빈 칸뿐 (2026-12-12 리뷰 5 — 담당자가 만든 구분선 있는 빈 단락까지 지워졌음).
 * 담당자가 그 칸에 글·구분선·빈 줄·쪽 나누기를 넣었으면 남긴다
 */
export function is_image_holder(blocks: DocBlock[], block: DocBlock) {
  return block.kind === "paragraph" && block.image_holder === true && !block.rule_above && !block.source.trim() && !block.target.trim() && !space_lines(block) && !breaks_before(blocks, blocks.indexOf(block));
}

/** 미리보기가 계산한 '출력에만 쓰는 그림 자리' (쪽 경계에 걸친 그림을 한 쪽 안으로). key = 계산할 때의 문서 모양 */
export type ImageFix = { key: string; spots: Record<string, { x: number; y: number }> };

/**
 * 문서 모양을 가르는 글 (비교용 기록 ai_target·saved_target·approved_target·ignored는 빼고) — 저장만 해도 바뀌는 값은 넣지 않는다.
 * 속성 순서와 상관없이 같은 글이 나온다 (2026-12-12 재검토 C3 — DB(JSONB)에 저장했다 읽으면 속성 순서가 바뀌어 같은 문서인데 다르다고 봤음)
 */
export function layout_key(blocks: DocBlock[]) {
  const sorted = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(sorted);
    if (!value || typeof value !== "object") return value;
    const from = value as Record<string, unknown>;
    return Object.fromEntries(Object.keys(from).filter((name) => from[name] !== undefined && !/^(?:ai|saved|approved|plain)_target$|^ignored$/.test(name)).sort().map((name) => [name, sorted(from[name])]));
  };
  return JSON.stringify(sorted(blocks));
}

/**
 * 저장된 번역본을 화면에 올릴 때의 정리 (옛 자동 쪽 나누기 빼기, 서명 칸을 문단으로, '이름  값' 간격을 탭으로, 한 줄이던 서명 합치기).
 * 편집 화면과 내보내기가 같은 정리를 거쳐야 화면·미리보기와 출력이 같다 (2026-12-12 재검토 C2 — 옛 초안은 화면에서만 공백 두 칸이 탭으로 바뀌어,
 * 미리보기가 계산한 그림 자리를 내보내기가 '다른 문서'로 보고 쓰지 않았음). 검수 완료본은 쪽 나누기·검수 기준을 그대로 둔다
 */
export function opened_blocks(blocks: DocBlock[], approved: boolean, lang: string, source_text: string | null | undefined): DocBlock[] {
  return with_label_tabs(with_signature_lines(with_saved_baseline(without_signature_kind(approved ? blocks : drop_source_page_breaks(strip_approved_baseline(blocks)), lang)), source_text));
}

/**
 * 내보낼 때만 그림 자리를 미리보기와 같게 (2026-12-12 리뷰 6 — 전에는 미리보기를 열기만 해도 문서를 고쳐 '저장 필요'·'재검수 필요'가 될 수 있었음).
 * 미리보기가 본 문서와 지금 내보내는 문서의 모양이 같을 때만 쓴다. 저장된 문서는 바꾸지 않는다
 */
export function with_image_fix(blocks: DocBlock[], fix: ImageFix | null | undefined) {
  if (!fix || !Object.keys(fix.spots).length || layout_key(blocks) !== fix.key) return blocks;
  return blocks.map((block) => {
    const spot = fix.spots[block.id];
    if (!spot || !block.image) return block;
    const image = { ...block.image };
    delete image.offset_x_mm;
    delete image.offset_y_mm;
    if (spot.x) image.offset_x_mm = spot.x;
    if (spot.y) image.offset_y_mm = spot.y;
    return { ...block, image };
  });
}

export function breaks_before(blocks: DocBlock[], index: number) {
  return index > 0 && blocks[index]?.page_break_before === true;
}
/** 쪽 나누기 선 위에 남겨 둔 빈 줄 수 (쪽 나누기가 없으면 0) */
export function lines_above_break(block: DocBlock) {
  const value = block.space_above_break;
  return block.page_break_before === true && typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.min(space_lines_max, Math.round(value))) : 0;
}
export function space_lines(block: DocBlock) {
  const value = block.space_before;
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.min(space_lines_max, Math.round(value))) : 0;
}

/** 원문을 읽을 수 없는 부분 표시 (OCR·AI·담당자 공통) */
export const unclear_mark = "[원문 확인 필요]";
/** 서명·직인은 번역하거나 다시 만들지 않는다: AI·글자 읽기가 서명 칸에 넣는 표시 (보일 때는 아래 signature_text로 번역 언어의 빈 자리 글) */
export const signature_note = "[서명·직인 — 원본 참조]";

/**
 * 서명 칸 (2026-12-05 담당자 요청 → 2026-12-08 밑줄(____) 없이 서명란 글도 다른 문단처럼 AI가 번역): 담당자가 고칠 수 있고,
 * 내보낸 파일의 그 자리에 담당자(우리 회사)가 서명·직인 이미지를 넣는다.
 * 예전 번역본에 저장된 표시(signature_note)는 그대로 두고, 보일 때 번역 언어의 서명 이름표('Signature/Seal:')로 바꾼다
 */
const signature_labels: Record<string, string> = { ko: "서명·직인", en: "Signature/Seal", fr: "Signature/Cachet", zh: "签名/印章", ja: "署名・印", vi: "Chữ ký/Con dấu" };

/**
 * 값 없는 서명·직인 이름표 줄('Signature et cachet :', 'Signature / Stamp', '서명:' 등)인지 (2026-12-11 담당자 지적 — 원본은 보통 글씨인데
 * AI가 소제목으로 보내 번역본에서만 굵게 나왔음). 이런 줄은 소제목이 아니고 굵게 하지 않는다. 이름 뒤에 값(사람 이름·날짜)이 있는 줄은 해당 없음
 */
const signature_word = /signature|\bsign(ed)?\b|cachet|stamp|\bseal\b|firma|sello|unterschrift|stempel|assinatura|carimbo|서명|직인|날인|签名|签字|印章|盖章|署名|捺印|chữ\s*ký|con\s*dấu|ลายเซ็น|ตราประทับ/i;
export function signature_label_line(source: string) {
  const line = source.trim();
  const label = line.replace(/[\s:：_.…\-–—]+$/u, "");
  return Boolean(label) && label.length <= 40 && !/[:：]/.test(label) && signature_word.test(label);
}

/**
 * 번역본 이미지 (2026-12-07 서명 칸 회사 직인·서명 → 2026-12-08 모든 칸으로: 로고·인증 마크·제품 사진 등을 문단 사이 아무 곳에).
 * 올릴 때 브라우저에서 작게 줄여(긴 변 600px) data URL로 그 칸(블록)에 담는다. 칸 하나에 이미지 하나.
 * 번역본과 함께 이 브라우저 저장소에만 있고 AI 서버로는 보내지 않는다. 내보낸 Word·PDF에도 같은 자리에 들어간다.
 */
/**
 * width_mm: 담당자가 정한 가로 크기(mm, 이미지 아래 '크기'). 없으면 가로 50mm·세로 30mm 안에 맞춤.
 * position: 서명 칸은 없으면 서명 글의 밑줄(____) 위에 겹쳐, 'above'는 글 위, 'below'는 글 아래.
 *           다른 칸(제목·문단·글머리·표)은 'above'면 칸 위, 'inline'이면 문장 끝(그 글 바로 뒤, 같은 단락 — 표·서명 칸은 칸 아래로), 그 밖(없음)은 칸 아래.
 * align: 'center'·'right'면 가운데·오른쪽, 없으면 왼쪽 (밑줄 위에 겹친 서명 이미지는 밑줄 자리라 정렬을 쓰지 않음)
 */
/**
 * 번역본 위에 펜으로 직접 그린 한 획 (2026-12-08). 그 획이 붙은 칸(블록) 왼쪽 위에서 잰 자리로,
 * 단위는 '글자 크기'(번역본 본문 글자 1개 높이 = 1) — 화면 확대·축소에 글과 같이 커지고 작아지며, 글이 늘어 칸이 밀리면 칸을 따라간다.
 * points = [x, y, x, y, …], width = 선 굵기(같은 단위), color = '#rrggbb'
 * cell = 표 안에서 시작한 획이면 그 표 칸 [행, 열] (0부터). 자리는 그 표 칸 번역 글의 왼쪽 위에서 잰다.
 *   (PR #44 리뷰: 표 전체 왼쪽 위에서 재면 화면의 행 높이(원문·한국어 뜻·경고가 함께 보임)와 인쇄·Word의 행 높이가 달라
 *    4행에 그린 체크가 인쇄 화면에서 7행으로 내려갔다. 칸에 붙이면 행 높이가 달라도 그 칸에 남는다)
 *   cell이 없는 표의 획(그전에 그린 획, 표 칸 밖에서 시작한 획)은 예전처럼 표 왼쪽 위 기준이다.
 */
export type InkStroke = { color: string; width: number; points: number[]; cell?: [number, number] };
/** 내보낼 때 글자 크기 1 = 몇 mm (Word 본문 10pt, PDF 본문 10.5pt) */
export const ink_unit_mm = { word: 3.53, pdf: 3.7 } as const;
const ink_max_strokes = 600;
const ink_color_re = /^#[0-9a-f]{6}$/i;

/** 칸에 그린 펜 획 중 쓸 수 있는 것만 (깨진 값은 뺀다) */
export function block_ink_of(block: DocBlock): InkStroke[] {
  if (!Array.isArray(block.ink)) return [];
  return block.ink
    .filter(
      (stroke): stroke is InkStroke =>
        Boolean(stroke) &&
        typeof stroke.color === "string" &&
        ink_color_re.test(stroke.color) &&
        typeof stroke.width === "number" &&
        stroke.width > 0 &&
        stroke.width <= 2 &&
        Array.isArray(stroke.points) &&
        stroke.points.length >= 2 &&
        stroke.points.length % 2 === 0 &&
        stroke.points.length <= 20000 &&
        stroke.points.every((value) => typeof value === "number" && Number.isFinite(value) && Math.abs(value) < 1000),
    )
    .slice(0, ink_max_strokes)
    .map((stroke) => {
      if (stroke.cell === undefined) return stroke;
      // 표 칸이 맞으면 그대로, 표가 아니거나 없는 칸이면 칸 표시만 뺀다 (획은 남김)
      const [r, c]: unknown[] = Array.isArray(stroke.cell) ? stroke.cell : [];
      const ok = block.kind === "table" && typeof r === "number" && typeof c === "number" && Number.isInteger(r) && Number.isInteger(c) && r >= 0 && c >= 0 && Boolean(block.rows[r]?.cells[c]);
      if (ok) return stroke;
      const rest = { ...stroke };
      delete rest.cell;
      return rest;
    });
}

/** 획이 붙은 표 칸 ('행:열', 표 칸이 아니면 "") */
export const ink_cell_of = (stroke: InkStroke) => (stroke.cell ? `${stroke.cell[0]}:${stroke.cell[1]}` : "");
/** 그 표 칸(at = '행:열', 칸 밖·표가 아닌 칸은 "")에 붙은 획만 */
export const ink_at = (strokes: InkStroke[], at: string) => strokes.filter((stroke) => ink_cell_of(stroke) === at);

/** 한 획 → SVG path (점 사이를 중간점 곡선으로 부드럽게). 점이 하나면 짧은 점 */
export function ink_path(points: number[], scale = 1) {
  const p = (i: number) => `${+(points[i] * scale).toFixed(3)} ${+(points[i + 1] * scale).toFixed(3)}`;
  if (points.length === 2) return `M${p(0)}l0.001 0`;
  let d = `M${p(0)}`;
  for (let i = 2; i < points.length - 2; i += 2) {
    const mx = ((points[i] + points[i + 2]) / 2) * scale;
    const my = ((points[i + 1] + points[i + 3]) / 2) * scale;
    d += `Q${p(i)} ${+mx.toFixed(3)} ${+my.toFixed(3)}`;
  }
  return `${d}L${p(points.length - 2)}`;
}

/** 획들이 차지하는 칸 (선 굵기 포함) */
export function ink_bounds(strokes: InkStroke[]) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const stroke of strokes) {
    const half = stroke.width / 2;
    for (let i = 0; i < stroke.points.length; i += 2) {
      x0 = Math.min(x0, stroke.points[i] - half);
      x1 = Math.max(x1, stroke.points[i] + half);
      y0 = Math.min(y0, stroke.points[i + 1] - half);
      y1 = Math.max(y1, stroke.points[i + 1] + half);
    }
  }
  return Number.isFinite(x0) ? { x0, y0, x1, y1 } : null;
}

/** 표 칸 글 정렬 (없으면 왼쪽, 2026-12-08 — 원본 표처럼 가운데 맞추기) */
export type TableAlign = "center" | "right";
export function table_align_of(block: DocBlock): TableAlign | null {
  return block.kind === "table" && (block.align === "center" || block.align === "right") ? block.align : null;
}
/** 표 칸 하나의 글 정렬 (칸에 정한 정렬, 없으면 표 정렬. null = 왼쪽) */
export function cell_align_of(block: DocBlock, cell: DocCell): TableAlign | null {
  if (cell.align === "left") return null;
  if (cell.align === "center" || cell.align === "right") return cell.align;
  return table_align_of(block);
}

/** 글 줄 정렬 (원본 모양, 2026-12-10 담당자 요청): null = 그 줄 종류의 기본(제목 가운데, 다른 줄 왼쪽). 서명 칸은 밑줄 자리를 재므로 늘 기본 */
export function text_align_of(block: DocBlock): "left" | "center" | "right" | null {
  if (block.kind === "table" || block.kind === "signature" || block.tab_right) return null;
  const align = block.align;
  if (align !== "left" && align !== "center" && align !== "right") return null;
  return align === (block.kind === "title" ? "center" : "left") ? null : align;
}

/** 제목·소제목 글자 크기 상한(pt) (2026-12-11 담당자 요청 — 원본 제목이 아주 크면 번역문 제목이 30pt 가까이 커져 너무 컸음).
 *  원본 비율은 그대로 따르되 이보다 크면 줄인다. 그릴 때 적용하므로 이미 번역된 문서도 바로 줄어든다 (편집 화면·PDF·Word 같음) */
export const title_pt_max = 20;
export const heading_pt_max = 14;

/** 저장된 글자 크기(pt). 이상한 값은 없는 것으로. 제목은 20pt, 그 밖의 줄은 14pt까지 */
export function font_pt_of(block: DocBlock): number | null {
  if (block.kind === "signature") return null;
  const pt = block.font_pt;
  if (!(typeof pt === "number" && Number.isFinite(pt) && pt >= 6 && pt <= 30)) return null;
  if (block.kind === "title") return Math.min(pt, title_pt_max);
  // 소제목과 그 밖의 줄(문단·글머리표 등)도 같은 상한: 원본 머리글(기관 이름 등)이 본문의 두세 배 크기면 문단으로 읽힌 줄이 30pt 가까이 커졌다
  // (2026-12-12 담당자 지적 — 'NATIONAL INSTITUTE FOR FOOD CONTROL'이 제목보다 크게 두 줄로 나옴). 제목(20pt)보다 큰 줄이 없게
  return Math.min(pt, heading_pt_max);
}
/** 번역문 본문 글자 크기(pt) — 편집 화면 A4 종이·PDF 본문과 같다. font_pt는 이 크기에 대한 비율로 화면에 그린다 */
export const body_pt = 9.5;

/**
 * 원본 글자 크기 → 번역문 글자 크기 (2026-12-10 담당자 요청). AI가 사진에서 잰 pt 숫자 자체는 들쭉날쭉하므로,
 * 원본 본문 크기(문단·글머리표 줄에서 가장 흔한 크기, 같으면 작은 쪽)와의 비율만 옮긴다 — 번역문 본문은 늘 9.5pt,
 * 원본에서 본문의 1.5배였던 줄은 14.25pt (0.5pt 단위, 6~30pt). 본문 크기를 모르면(원본을 못 봄·크기 0) 옮기지 않는다
 */
/** 원본 글자 크기 pt → 번역문 크기 (원본 본문 body가 번역문 본문 9.5pt가 되게, 0.5pt 단위, 6~30pt) */
export const scale_to_body = (pt: number, body: number) => Math.min(30, Math.max(6, Math.round(((pt * body_pt) / body) * 2) / 2));
/** 그 줄 종류의 기본 크기(pt) — 번역문에서 font_pt가 없을 때 찍히는 크기 (PDF·편집 화면 기준) */
export const usual_pt = (kind: DocBlock["kind"], plain = false) => (kind === "title" ? 15 : kind === "heading" ? 11.5 : kind === "table" && plain ? 10.5 : body_pt);

export function original_font_scale(items: readonly { kind: string; font_pt: number; source?: string }[]) {
  const usable = (pt: number) => Number.isFinite(pt) && pt >= 4 && pt <= 48;
  const counts = new Map<number, number>();
  // 쪽마다 되풀이되는 같은 줄(머리말·각주)은 한 번만 센다 (2026-12-15 — 작은 각주 5줄을 두 언어로 쪽마다 찍은 스캔 성적서에서
  // 각주 20줄이 본문 줄보다 많아 각주 크기가 본문으로 잡혀, 번역문 본문이 원본 비율보다 약 2.4배 크게 나왔음)
  const seen = new Set<string>();
  for (const item of items) {
    if ((item.kind === "paragraph" || item.kind === "bullet") && usable(item.font_pt)) {
      const pt = Math.round(item.font_pt * 2) / 2;
      const text = item.source?.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
      if (text) {
        if (seen.has(`${pt}|${text}`)) continue;
        seen.add(`${pt}|${text}`);
      }
      counts.set(pt, (counts.get(pt) ?? 0) + 1);
    }
  }
  const body = [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? null;
  return {
    body,
    scaled: (pt: number) => (body && usable(pt) ? scale_to_body(pt, body) : null),
    /** 본문보다 눈에 띄게 큰가 (1.15배 이상) */
    larger: (pt: number) => body !== null && usable(pt) && pt >= body * 1.15,
  };
}

/** 글 줄 글자 크기 ÷ 본문 크기 (원본 크기 font_pt, 없으면 작게·크게 size, 없으면 1) — 이름·값 열 맞추기 탭 자리를 본문 기준으로 맞출 때 쓴다 */
export function text_scale_of(block: DocBlock): number {
  if (block.kind === "table") return 1;
  const pt = font_pt_of(block);
  if (pt) return pt / body_pt;
  return block.size ? text_size_scale[block.size] : 1;
}

/** 표 열 넓이 비율(%) — 열 수와 맞을 때만 */
export function col_widths_of(block: DocBlock): number[] | null {
  if (block.kind !== "table" || !block.col_widths?.length) return null;
  const columns = Math.max(1, ...block.rows.map((row) => row.cells.length));
  const widths = block.col_widths;
  if (widths.length !== columns || !widths.every((value) => Number.isFinite(value) && value > 0)) return null;
  const sum = widths.reduce((total, value) => total + value, 0);
  return widths.map((value) => (value / sum) * 100);
}

/**
 * 이름표 열 (열마다 true·false, 2026-12-13 담당자 요청 — 원본 시료 정보 표의 회색 이름표 칸이 번역문에서 흰색이었음).
 * 열 수와 맞고, 선·바탕이 있는 표이고, 일부 열만 이름표일 때만. 머리 행이 아닌 칸에 머리 행과 같은 바탕·굵기로 쓴다
 */
export function label_cols_of(block: DocBlock): boolean[] | null {
  if (block.kind !== "table" || block.plain || block.borders === "none" || !Array.isArray(block.label_cols)) return null;
  const columns = Math.max(1, ...block.rows.map((row) => row.cells.length));
  const cols = block.label_cols;
  if (cols.length !== columns || !cols.some(Boolean) || cols.every(Boolean)) return null;
  return cols.map(Boolean);
}

/**
 * 합친 칸 (2026-12-10 담당자 요청 — 원본처럼 두 칸에 걸친 머리줄 등). 칸마다 merge 표시(left·up)를 따라 맨 왼쪽 위 칸(origin)을 찾고,
 * 가려진 칸이 직사각형을 꽉 채울 때만 합친다 (어긋나면 합치지 않고 칸을 따로 보인다). 가려진 칸에 글이 있으면 합치지 않는다.
 * hidden: 그리지 않는 칸 'r:c', spans: 합친 칸 'r:c' → 열·행 수, origin: 가려진 칸 → 합친 칸 [r, c]
 */
/** AI가 알려 준 표 모양 (열 수·행 수, 열 넓이%, 열마다 본문 칸 정렬, 칸마다 합침 표시) */
export type TableLayout = { columns: number; row_count: number; widths: number[]; col_align: ("left" | "center" | "right")[]; merges: ("none" | "left" | "up")[][]; /** 이름표 열 (열마다 하나) */ label_cols?: boolean[] };
/**
 * 표에 열 넓이·열 정렬·합친 칸을 넣는다 (2026-12-10 담당자 요청). 칸 되돌리기(빈칸 다시 넣기 등)로 칸 수·행 수가 AI가 준 것과 달라진 표는 넣지 않는다.
 * 열 정렬은 머리 행이 아닌 칸에, 표 정렬과 다를 때만 칸 정렬(align)로 넣는다 (담당자가 칸 앞 여백을 Backspace로 지우는 기능과 같은 자리)
 */
export function with_table_layout(blocks: DocBlock[], layouts: Map<string, TableLayout>): DocBlock[] {
  return blocks.map((block) => {
    const layout = layouts.get(block.id);
    if (block.kind !== "table" || !layout) return block;
    const same = block.rows.length === layout.row_count && block.rows.every((row, r) => row.cells.length === layout.columns && (layout.merges[r]?.length ?? 0) === layout.columns);
    if (!same) return block;
    const base = table_align_of(block) ?? "left";
    const rows = block.rows.map((row, r) => ({
      ...row,
      cells: row.cells.map((cell, c): DocCell => {
        const merge = layout.merges[r][c];
        const want = row.header ? undefined : layout.col_align[c];
        return {
          ...cell,
          ...((merge === "left" || merge === "up") && !cell.source.trim() && !cell.target.trim() ? { merge } : {}),
          ...(want && want !== base ? { align: want } : {}),
        };
      }),
    }));
    const sum = layout.widths.reduce((total, value) => total + value, 0);
    const widths = layout.widths.length === layout.columns && sum > 0 ? layout.widths.map((value) => Math.round((value / sum) * 1000) / 10) : null;
    // 이름표 열: 열 수와 맞고, 마지막 열은 이름표가 아닐 때만 (이름표 뒤에는 값 칸이 있어야 한다)
    const labels = layout.label_cols;
    const label_cols = labels && labels.length === layout.columns && labels.some(Boolean) && !labels[layout.columns - 1] ? labels.map(Boolean) : null;
    return { ...block, rows, ...(widths ? { col_widths: widths } : {}), ...(label_cols ? { label_cols } : {}) };
  });
}

export type TableSpans = { hidden: Set<string>; spans: Map<string, { cols: number; rows: number }>; origin: Map<string, [number, number]> };
export function table_spans(block: DocBlock): TableSpans {
  const out: TableSpans = { hidden: new Set(), spans: new Map(), origin: new Map() };
  if (block.kind !== "table") return out;
  const rows = block.rows;
  const memo = new Map<string, [number, number]>();
  const find = (r: number, c: number, depth = 0): [number, number] => {
    const key = `${r}:${c}`;
    const known = memo.get(key);
    if (known) return known;
    const cell = rows[r]?.cells[c];
    let at: [number, number] = [r, c];
    if (cell && depth < 400 && !cell.source.trim() && !cell.target.trim()) {
      if (cell.merge === "left" && c > 0 && rows[r].cells[c - 1]) at = find(r, c - 1, depth + 1);
      else if (cell.merge === "up" && r > 0 && rows[r - 1].cells[c]) at = find(r - 1, c, depth + 1);
    }
    memo.set(key, at);
    return at;
  };
  const groups = new Map<string, [number, number][]>();
  rows.forEach((row, r) =>
    row.cells.forEach((_, c) => {
      const [r0, c0] = find(r, c);
      if (r0 === r && c0 === c) return;
      const key = `${r0}:${c0}`;
      groups.set(key, [...(groups.get(key) ?? []), [r, c]]);
    }),
  );
  for (const [key, members] of groups) {
    const [r0, c0] = key.split(":").map(Number);
    const r1 = Math.max(r0, ...members.map(([r]) => r));
    const c1 = Math.max(c0, ...members.map(([, c]) => c));
    const inside = new Set(members.map(([r, c]) => `${r}:${c}`));
    let full = inside.size === (r1 - r0 + 1) * (c1 - c0 + 1) - 1;
    for (let r = r0; full && r <= r1; r += 1) for (let c = c0; full && c <= c1; c += 1) if ((r !== r0 || c !== c0) && !inside.has(`${r}:${c}`)) full = false;
    if (!full) continue;
    out.spans.set(key, { cols: c1 - c0 + 1, rows: r1 - r0 + 1 });
    for (const member of inside) {
      out.hidden.add(member);
      out.origin.set(member, [r0, c0]);
    }
  }
  return out;
}

/** 이미지를 끌어 옮긴 거리(mm, 원래 자리에서 오른쪽·아래가 +). 한 쪽 크기 안에서만 (2026-12-08) */
export const image_offset_limit_mm = 300;
const image_offset_ok = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value !== 0 && Math.abs(value) <= image_offset_limit_mm;
/** 옮긴 거리 (없으면 0) */
/** PDF 본문 한 줄 높이(mm): 9.5pt × 1.5 (본문이 쪽 틀 표 칸 안이라 9.5pt), 단락 아래 여백 4pt (coa_export.ts print_html) */
const print_line_mm = 5.03;
const print_gap_mm = 1.41;

/**
 * AI 번역 때 원본에서 옮겨 온 떠 있는 그림(서명·직인)이 위·아래 줄 글자에 겹치지 않게, 그림이 차지하는 높이만큼 칸 사이에 빈 줄을 넣는다
 * (2026-12-10 담당자 지적 — 편집 화면은 칸 사이가 넓어 그림이 줄 사이에 들어갔는데 PDF는 좁아 글자에 겹쳤다).
 * 빈 줄은 보통 빈 줄과 같아 화면·PDF·Word에 똑같이 나오고, 그림을 옮겨도 글이 따라 움직이지 않는다(그림이 자리를 차지하면 옮길 때 글이 같이 움직였음)
 */
/**
 * 이 칸의 떠 있는 그림(서명·직인)이 칸 위로 올라간 높이를 빈 줄 수로 (없으면 0).
 * 칸 앞에 쪽 나누기가 생길 때 새 쪽 맨 위에 이만큼 빈 줄을 둔다 — 안 그러면 그림 윗부분이 쪽 위로 넘어가 앞쪽 끝에 잘려 보였다 (2026-12-12 담당자 지적)
 */
export function image_lines_above(block: DocBlock): number {
  const image = block_image_of(block);
  if (!image || image.position !== "free") return 0;
  const above = -image_offset(image).y;
  return above > 0.5 ? Math.min(space_lines_max, Math.ceil(above / print_line_mm)) : 0;
}

/**
 * 쪽 나누기 바로 아래 칸의 떠 있는 그림이 칸 위로 올라가 있으면, 새 쪽 맨 위 빈 줄을 그 높이 이상으로 맞춘 칸 목록 (바뀔 것이 없으면 그대로).
 * PDF·Word·미리보기·쪽 계산이 모두 이 목록으로 그려, 그림이 쪽 위로 넘어가 앞쪽 끝에 잘려 보이지 않게 한다 (2026-12-12 담당자 지적). 저장된 값은 바꾸지 않는다
 */
export function with_break_image_room(blocks: DocBlock[]): DocBlock[] {
  let changed = false;
  const next = blocks.map((block, index) => {
    if (!breaks_before(blocks, index)) return block;
    const room = image_lines_above(block);
    if (room <= space_lines(block)) return block;
    changed = true;
    return { ...block, space_before: room };
  });
  return changed ? next : blocks;
}

export function with_free_image_space(blocks: DocBlock[], ids: Set<string>): DocBlock[] {
  const need = new Map<number, number>();
  blocks.forEach((block, index) => {
    if (!ids.has(block.id)) return;
    const image = block_image_of(block);
    if (!image || image.position !== "free") return;
    const { y } = image_offset(image);
    const { height } = signature_image_mm(image);
    const above = -y;
    const below = y + height - print_line_mm - print_gap_mm;
    if (above > 0.5 && index > 0) need.set(index, Math.max(need.get(index) ?? 0, Math.ceil(above / print_line_mm)));
    if (below > 0.5 && index + 1 < blocks.length) need.set(index + 1, Math.max(need.get(index + 1) ?? 0, Math.ceil(below / print_line_mm)));
  });
  if (!need.size) return blocks;
  return blocks.map((block, index) => {
    const lines = need.get(index);
    if (!lines || breaks_before(blocks, index)) return block;
    return { ...block, space_before: Math.min(space_lines_max, Math.max(space_lines(block), lines)) };
  });
}

export function image_offset(image: SignatureImage) {
  return { x: image_offset_ok(image.offset_x_mm) ? image.offset_x_mm : 0, y: image_offset_ok(image.offset_y_mm) ? image.offset_y_mm : 0 };
}

export type SignatureImage = { data_url: string; width: number; height: number; name: string; width_mm?: number; position?: "above" | "below" | "inline" | "line" | "free"; align?: "center" | "right"; offset_x_mm?: number; offset_y_mm?: number; height_mm?: number };
/**
 * free(2026-12-10 담당자 요청 — 이미지를 칸에 구애받지 않고 자유롭게 옮기고 배치): 칸 자리를 차지하지 않고 떠 있는 그림.
 * 자리 = 붙은 칸(펜 획과 같은 상자) 왼쪽 위에서 offset_x_mm·offset_y_mm. 붙은 칸은 놓은 자리 아래 칸으로 저절로 바뀐다(담당자가 고르지 않음)
 */
export type ImagePlace = "line" | "above" | "below" | "inline" | "free";

/** 밑줄 위에 겹칠 때: 이미지 아래 끝이 글 줄 기준선보다 이만큼(mm) 아래로 내려와 밑줄에 걸친다 */
export const signature_line_drop_mm = 1.5;

/**
 * 밑줄 위 이미지가 칸 위에 비워 둘 높이(mm, 글 한 줄 3.5mm는 빼고). 끌어 옮긴 이미지는 칸 밖으로도 떠 다니므로 칸을 넓히지 않는다
 * (2026-12-10 담당자 요청 — 옮긴 이미지 크기를 키우면 칸 빈자리가 같이 커졌음). Word는 줄 높이 기준이 달라 base_mm를 넘긴다
 */
export function signature_room_mm(image: SignatureImage, base_mm = 3.5) {
  if (image.position === "free") return 0;
  const shift = image_offset(image);
  if (shift.x || shift.y) return 0;
  return Math.max(0, signature_image_mm(image).height - base_mm);
}

/** 이미지를 바꾼 뒤(옮기기·크기) 칸 빈자리가 달라진 만큼 세로 옮긴 거리를 고쳐, 화면에서 놓은 자리에 그대로 있게 한다 */
export function keep_image_spot(before: SignatureImage, next: SignatureImage): SignatureImage {
  const diff = signature_room_mm(before) - signature_room_mm(next);
  if (!diff) return next;
  const y = Math.round(((next.offset_y_mm ?? 0) + diff) * 2) / 2;
  const fixed = { ...next };
  delete fixed.offset_y_mm;
  return image_offset_ok(y) ? { ...fixed, offset_y_mm: y } : fixed;
}

/** 서명 글을 첫 밑줄(___, 3개 이상) 앞·밑줄·뒤로 나눈다. 밑줄이 없으면 글 끝에 이미지를 붙이도록 blank는 빈 글 */
export function split_signature_blank(text: string) {
  const match = /_{3,}/.exec(text);
  if (!match) return { before: text, blank: "", after: "" };
  return { before: text.slice(0, match.index), blank: match[0], after: text.slice(match.index + match[0].length) };
}

/**
 * 크기 조절 범위(mm). 세로는 비율대로 따라가되 signature_max_height_mm를 넘지 않는다.
 * 2026-12-08 담당자 요청('크기 제한 없이 자유자재로'): 15~120 → 2~170. 2mm 아래는 안 보일 만큼 작고,
 * 170mm는 내보낸 Word 쪽의 글 폭(A4 210mm − 좌우 여백 20mm씩), 세로 250mm는 쪽의 글 높이(297 − 위아래 20mm씩)를 넘지 않게
 */
// 최대 190mm (2026-12-10): 서명과 쪽 오른쪽 끝 직인을 한 그림으로 옮기면 PDF 글 폭(A4 − 15mm×2 = 180mm)만큼 넓어진다
export const signature_width_range = { min: 2, max: 190, step: 1 } as const;
const signature_max_height_mm = 250;
/** 세로를 따로 정할 때 범위(mm) — 있으면 비율과 상관없이 그 높이로 늘이거나 줄인다 (2026-12-08 담당자 요청: 높이·너비 따로) */
export const signature_height_range = { min: 2, max: signature_max_height_mm, step: 1 } as const;
const height_ok = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= signature_height_range.min && value <= signature_height_range.max;

const image_data_re = /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/;
/** base64 길이가 풀 수 있는 모양인지 (채움 '='이 있으면 4의 배수, 없으면 4로 나눈 나머지가 1이 아님) — 깨진 저장 이미지로 Word 내보내기가 멈추지 않게 (2026-12-11 무작위 시험) */
const base64_length_ok = (data_url: string) => {
  const body = data_url.slice(data_url.indexOf(",") + 1);
  return body.includes("=") ? body.length % 4 === 0 : body.length % 4 !== 1;
};

/** 칸(블록)에 넣은 이미지가 쓸 수 있는 모양인지 (깨졌거나 다른 형식이면 null: 화면·내보내기에서 빼고 글만) */
export function block_image_of(block: DocBlock): SignatureImage | null {
  if (!block.image) return null;
  const { data_url, width, height, name, width_mm, position, align, offset_x_mm, offset_y_mm } = block.image;
  if (typeof data_url !== "string" || !image_data_re.test(data_url) || !base64_length_ok(data_url)) return null;
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null;
  const sized = typeof width_mm === "number" && Number.isFinite(width_mm) && width_mm >= signature_width_range.min && width_mm <= signature_width_range.max;
  return {
    data_url,
    width,
    height,
    name: typeof name === "string" ? name : "",
    ...(sized ? { width_mm } : {}),
    ...(position === "above" || position === "below" || position === "inline" || position === "line" || position === "free" ? { position } : {}),
    ...(align === "center" || align === "right" ? { align } : {}),
    ...(height_ok(block.image.height_mm) ? { height_mm: block.image.height_mm } : {}),
    ...(image_offset_ok(offset_x_mm) ? { offset_x_mm } : {}),
    ...(image_offset_ok(offset_y_mm) ? { offset_y_mm } : {}),
  };
}

/** 이미지가 들어갈 자리: 서명 칸은 밑줄 위(기본)·글 위·글 아래, 다른 글 칸은 칸 아래(기본)·문장 끝·칸 위, 표는 칸 아래(기본)·칸 위 */
export function image_place(block: DocBlock, image: SignatureImage): ImagePlace {
  if (image.position === "free") return "free";
  if (block.kind === "signature") return image.position === "above" || image.position === "below" || image.position === "inline" ? image.position : "line";
  if (image.position === "above") return "above";
  if (image.position === "inline" && block.kind !== "table") return "inline";
  // 다른 글 칸도 글에 밑줄(___)이 있으면 그 위에 겹칠 수 있다 (2026-12-08, 'Date : ____' 같은 칸)
  if (image.position === "line" && block.kind !== "table") return "line";
  return "below";
}

/** 문서에 찍을 크기(mm). 담당자가 정한 가로(width_mm)가 있으면 그 폭에 비율 그대로(세로 250mm까지), 없으면 가로 50mm·세로 30mm 안 */
export function signature_image_mm(image: SignatureImage) {
  const scale = image.width_mm
    ? Math.min(image.width_mm / image.width, signature_max_height_mm / image.height)
    : Math.min(50 / image.width, 30 / image.height);
  const base = { width: Math.round(image.width * scale * 10) / 10, height: Math.round(image.height * scale * 10) / 10 };
  // 세로를 따로 정했으면 가로는 정한 가로(없으면 비율 가로) 그대로, 세로만 그 값
  if (height_ok(image.height_mm)) return { width: image.width_mm ?? base.width, height: image.height_mm };
  return base;
}

/** 예전 번역본의 서명 표시(signature_note)는 번역 언어의 서명 이름표로 보인다 (2026-12-08부터 밑줄 없음 — 새 번역은 AI가 서명란 글을 번역) */
export function signature_text(target: string, lang: string) {
  return target === signature_note ? `${signature_labels[lang] ?? signature_labels.en}:` : target;
}

/** 저장·표시할 수 없는 제어문자 제거 (탭·줄바꿈은 유지) */
export function clean_text(text: string) {
  let out = "";
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (code === 9 || code === 10 || code === 13) out += char;
    else if (code < 32 || (code >= 0x7f && code < 0xa0) || code === 0xfffd || code === 0xfffe || code === 0xffff) continue;
    else out += char;
  }
  return out;
}

const bullet_re = /^[•·●▪◦\-–*]\s+/;
const heading_re = /^(\d{1,2}|[IVX]{1,4}|[A-Z])[.)]\s+\S/;

/**
 * 읽어 낸 원문 → 블록 뼈대 (번역문은 비어 있음).
 * 탭·3칸 이상 공백·" | "로 나뉜 줄은 표의 한 행, 연속된 행은 하나의 표로 묶는다.
 */
export function blocks_from_text(text: string): DocBlock[] {
  const out: DocBlock[] = [];
  let table: Extract<DocBlock, { kind: "table" }> | null = null;
  let first_text = true;
  for (const raw of clean_text(text).replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trim();
    if (!line) {
      table = null;
      continue;
    }
    // 탭으로 나눈 표(CSV·엑셀·Word·PDF)는 빈칸도 한 칸으로 유지한다 (기준 칸이 비어도 결과가 기준 칸으로 밀리지 않게)
    const tab_cells = raw.includes("\t") ? raw.replace(/\s+$/, "").split("\t").map((cell) => cell.trim()) : null;
    while (tab_cells && tab_cells.length && !tab_cells[tab_cells.length - 1]) tab_cells.pop();
    const cells = tab_cells && tab_cells.length >= 2 ? tab_cells : line.split(/\t+| {3,}| \| /).map((cell) => cell.trim()).filter(Boolean);
    if (cells.length >= 2) {
      if (!table) {
        table = { id: `b${out.length + 1}`, kind: "table", rows: [] };
        out.push(table);
      }
      table.rows.push({ header: table.rows.length === 0 && cells.every((cell) => !/\d/.test(cell)), cells: cells.map((cell) => ({ source: cell, target: "" })) });
      continue;
    }
    table = null;
    const kind: DocTextKind =
      first_text && line.length <= 60 && !line.includes(":")
        ? "title"
        : bullet_re.test(line)
          ? "bullet"
          : heading_re.test(line) && line.length <= 80
            ? "heading"
            : "paragraph";
    first_text = false;
    const source = kind === "bullet" ? line.replace(bullet_re, "") : line;
    out.push({ id: `b${out.length + 1}`, kind, source, target: "" });
  }
  return out;
}

export function has_any_target(blocks: DocBlock[]) {
  return blocks.some((block) => (block.kind === "table" ? block.rows.some((row) => row.cells.some((cell) => cell.target.trim())) : block.kind !== "signature" && block.target.trim()));
}

// ---------------- 숫자·단위·기호·LOT 대조 (검수 보조) ----------------

// 숫자: 앞에 글자·숫자가 붙지 않은 마이너스(-18, −18)는 숫자에 포함한다 (-18°C ≠ 18°C).
// 2026-11-12 같은 날짜의 '-'는 앞에 숫자가 있어 빼기로 보지 않는다.
// 한자·가나 바로 뒤의 마이너스도 숫자에 포함한다 (試料は-18℃, 样品在-18℃: 띄어쓰기 없이 붙여 쓴다)
const number_re = /(?:(?<![\p{N}\p{Script=Latin}\p{Script=Hangul}\p{Script=Cyrillic}\p{Script=Greek}\p{Script=Thai}\p{Script=Arabic}])[-−])?\d+(?:[.,]\d+)*/gu;
const comparator_re = /≤|≥|<=|>=|≦|≧|<|>|±|＜|＞/g;

// 낱말로 쓴 비교 표현도 부등호와 같게 본다 (0.2 이하 = ≤ 0.2 = not more than 0.2 = 0.2 or less = au plus 0.2)
// 베트남어 trên은 '초과'지만 앞에 값이 있으면 '~당'이다(32 kcal trên 10g = 10 g당 32 kcal): 숫자+단위 바로 뒤의 trên은 부등호로 읽지 않는다 (2026-12-09 담당자 요청)
// prefix: 숫자 앞에 오는 말(바로 뒤에 숫자가 있어야 함) / postfix: 숫자(·단위) 뒤에 오는 말(바로 앞에 숫자가 있어야 함)
// 숫자와 붙어 있을 때만 세므로 '이상 없음'(이상 = 문제), 'over the weekend' 같은 낱말은 비교 기호로 보지 않는다
const comparator_words: { value: string; prefix: string[]; postfix: string[] }[] = [
  {
    value: "≤",
    prefix: ["less than or equal to", "not more than", "no more than", "not exceeding", "not to exceed", "at most", "up to", "maximum", "max\.?", "inf[ée]rieure? ou [ée]gale? [àa]", "au plus", "au maximum", "kh[ôo]ng v[ưu][ợo]t qu[áa]", "kh[ôo]ng qu[áa]", "t[ốo]i [đd]a", "m[áa]ximo", "no m[áa]s de", "massimo", "non pi[ùu] di", "h[öo]chstens", "maximal", "maks\.?", "maksimum", "tidak lebih dari", "최대"],
    postfix: ["or less", "or lower", "or below", "ou moins", "o menos", "oder weniger", "tr[ởo] xu[ốo]ng", "이하", "maximum", "max\.?"],
  },
  {
    value: "≥",
    prefix: ["greater than or equal to", "more than or equal to", "not less than", "no less than", "at least", "minimum", "min\.?", "sup[ée]rieure? ou [ée]gale? [àa]", "au moins", "au minimum", "kh[ôo]ng [íi]t h[ơo]n", "kh[ôo]ng d[ưu][ớo]i", "t[ốo]i thi[ểe]u", "m[íi]nimo", "mindestens", "tidak kurang dari", "최소"],
    postfix: ["or more", "or higher", "or above", "or greater", "ou plus", "o m[áa]s", "oder mehr", "tr[ởo] l[êe]n", "이상", "minimum", "min\.?"],
  },
  { value: "<", prefix: ["less than", "lower than", "below", "under", "inf[ée]rieure? [àa]", "moins de", "en dessous de", "nh[ỏo] h[ơo]n", "d[ưu][ớo]i", "menos de", "menor (?:que|de)", "inferiore a", "minore di", "kleiner als", "unter", "kurang dari"], postfix: ["미만"] },
  { value: "±", prefix: ["plus ou moins", "plus or minus", "m[áa]s o menos", "plus oder minus"], postfix: [] },
  { value: ">", prefix: ["more than", "greater than", "higher than", "above", "over", "exceeding", "sup[ée]rieure? [àa]", "plus de", "au-dessus de", "l[ớo]n h[ơo]n", "v[ưu][ợo]t qu[áa]", "tr[êe]n", "m[áa]s de", "mayor (?:que|de)", "superiore a", "maggiore di", "gr[öo](?:ß|ss)er als", "[üu]ber", "lebih dari"], postfix: ["초과"] },
];
// 중국어·일본어 비교 낱말: 띄어쓰기 없이 앞뒤 글자에 붙어 쓰므로 낱말 경계를 보지 않는다 (含量不超过0.2, 0.2mg/kg以下)
const cjk_comparator_words: { value: string; prefix: string[]; postfix: string[] }[] = [
  { value: "≤", prefix: ["不超过", "不超過", "不高于", "不大于", "不多于", "最大", "最高", "最多"], postfix: ["以下"] },
  { value: "≥", prefix: ["不低于", "不少于", "不小于", "最小", "最低", "至少"], postfix: ["以上"] },
  { value: "<", prefix: ["小于", "低于", "少于", "未满"], postfix: ["未満", "未满"] },
  { value: ">", prefix: ["大于", "高于", "超过", "超過", "多于"], postfix: ["を超える", "を超え", "超"] },
];
const comparator_phrases = (side: "prefix" | "postfix", groups = comparator_words) =>
  groups
    .flatMap((group) => group[side].map((pattern) => ({ pattern, value: group.value, re: new RegExp(`^(?:${pattern})$`, "iu") })))
    .sort((a, b) => b.pattern.length - a.pattern.length);
const cjk_prefix = comparator_phrases("prefix", cjk_comparator_words);
const cjk_postfix = comparator_phrases("postfix", cjk_comparator_words);
const prefix_phrases = [...comparator_phrases("prefix"), ...cjk_prefix];
const postfix_phrases = [...comparator_phrases("postfix"), ...cjk_postfix];
const latin_prefix = comparator_phrases("prefix").map((phrase) => phrase.pattern).join("|");
const latin_postfix = comparator_phrases("postfix").map((phrase) => phrase.pattern).join("|");
// 찾은 낱말은 m[1](낱말 경계가 있는 말) 또는 m[2](중국어·일본어)
const prefix_word_re = new RegExp(`(?:(?<![\\p{L}\\p{N}])(${latin_prefix})(?!\\p{L})|(${cjk_prefix.map((phrase) => phrase.pattern).join("|")}))(?=\\s*[-−]?\\d)`, "giu");
// 뒤에 붙은 한글은 조사로 본다 (0.2 mg/kg 이하이어야, 5 미만인, 10 초과로). 중국어·일본어 말은 앞뒤 글자를 보지 않는다
const postfix_word_re = new RegExp(`(?<!\\p{L})(${latin_postfix})(?!(?![\\p{Script=Hangul}\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}])\\p{L})|(${cjk_postfix.map((phrase) => phrase.pattern).join("|")})`, "giu");
const detection_re = /\b(?:N\.D\.|N\.D|ND|n\.d\.|LOD|LOQ|MDL|LOR)(?![A-Za-z])/g;
// 단위는 홀로 쓰인 것만 (앞뒤에 다른 글자가 붙으면 낱말의 일부: écologique의 log, mppm 등은 단위가 아님)
// 단, 뒤에 붙은 한글은 조사로 보고 단위로 센다 (25 g에서, 10 °C의, 5 %를). 한자·가나도 낱말 띄어쓰기가 없어 그대로 붙으므로 같다 (0.2mg/kg以下, 25g中)
// 복합 단위(mg/kg 등, 띄어 쓰는 산가 단위 mg KOH/g·과산화물가 meq/kg 포함 — 2026-12-15)를 먼저 보고, 숫자 바로 뒤의 단순 단위(25 g, 25 mg, 5 mL, 100 IU)도 단위로 본다 (25 g ≠ 25 mg)
const unit_re =
  /(?<!\p{L})(?:(?:mg|[µμu]g|g)\s?(?:KOH|NaOH)\/g|m(?:eq|Eq|mol)\/kg|[µμu]g\/(?:kg|g|L|mL|100\s?g)|mg\/(?:kg|g|L|mL|100\s?g)|g\/(?:100\s?g|100\s?mL|kg|L)|CFU\/(?:g|mL)|cfu\/(?:g|mL)|MPN\/(?:g|100\s?g|mL)|ppm|ppb|kcal|kJ|°C|℃|%|log(?:10)?)(?!(?![\p{Script=Hangul}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}])\p{L})|(?<=\d\s?)(?:mg|[µμu]g|ng|kg|g|mL|ml|[µμ]L|L|IU|mmol|mol|cal)(?![\d/]|(?![\p{Script=Hangul}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}])\p{L})/gu;
// 칸 하나가 통째로 단위인 경우 (표의 단위 열). 줄 처음·탭 뒤에서 시작해 탭·줄 끝에서 끝나야 한다
const unit_cell_re =
  /(?<=^|\t)[ ]*((?:(?:mg|[µμu]g|g)\s?(?:KOH|NaOH)\/g|m(?:eq|Eq|mol)\/kg|[µμu]g\/(?:kg|g|L|mL|100\s?g)|mg\/(?:kg|g|L|mL|100\s?g)|g\/(?:100\s?g|100\s?mL|kg|L)|CFU\/(?:g|mL)|cfu\/(?:g|mL)|MPN\/(?:g|100\s?g|mL)|\/\s?\d+\s?(?:g|mL)|ppm|ppb|kcal|kJ|°C|℃|%|log(?:10)?|mg|[µμu]g|ng|kg|g|mL|ml|[µμ]L|L|IU|mmol|mol|cal))[ ]*(?=\t|$)/gmu;
const code_re = /\b(?=[A-Za-z0-9-]*\d)(?=[A-Za-z0-9-]*[A-Za-z])[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*\b/g;

type TokenKind = "number" | "comparator" | "detection" | "unit" | "code" | "date" | "result";
const kind_label: Record<TokenKind, string> = { number: "수치", comparator: "비교 기호", detection: "검출 표기", unit: "단위", code: "코드·LOT", date: "날짜", result: "판정" };

// 판정(정성 결과): 언어가 달라도 같은 뜻이면 같은 값으로 본다 (Negative = 음성 = Négatif ≠ 양성)
// 부정형을 먼저 찾아 지운다 (불검출 안의 '검출', 부적합 안의 '적합', non conforme 안의 'conforme'를 따로 세지 않게)
const qualitative: { value: string; re: RegExp }[] = [
  { value: "검출한계", re: /검출\s?한계|检出限|檢出限|検出限界|limit of detection|detection\s+limits?|limite de d[ée]tection|gi[ớo]i h[ạa]n ph[áa]t hi[ệe]n/giu },
  // 부정형: 검출되지 않았다·검출 안 됨·검출된 바 없음 / not (been) detected·No Salmonella was(could be) detected·none detected·not detectable /
  // pas (été) détecté·aucune … n'a été détectée / không (được) phát hiện.
  // 여기에 없는 부정(could not be detected, n'a pu être détectée, 검출되지 못했다 등)은 ordered_tokens의 negated()가 앞뒤 낱말로 가린다
  {
    value: "불검출",
    re: /未检出|未檢出|不得检出|没有检出|沒有檢出|未検出|不検出|検出されず|検出され(?:ませんでした|ない|なかった)|検出せず|불검출|미검출|비검출|검출되어서는\s?(?:아니|안)\s?되\p{L}*|검출되어서는\s?(?:아니|안)\s?(?:된다|됨)|검출되면\s?안\s?되\p{L}*|검출되지\s?(?:않|아니)\p{L}*|검출\s?안\s?(?:됨|되\p{L}*)|검출된\s?(?:바|것이|것은)\s?없\p{L}*|검출\s?없\p{L}*|not\s+(?:been\s+)?detected|(?:not|non)[-\s]?detectable|undetectable|non[-\s]?d[ée]tect[ée]e?s?|undetected|(?<!\p{L})(?:none|nothing)\s+(?:was\s+|were\s+|could\s+be\s+|can\s+be\s+)?detected|(?<!\p{L})no\s+(?![.\d])(?!(?:fewer|less|more|later|earlier|greater|lower|higher|other)\s+than(?!\p{L}))[\p{L}\p{N}.,() -]{1,40}?\s+(?:was|were|is|are|be|been|has\s+been|have\s+been|had\s+been|(?:could|can|may|might|would|will|shall|should|must)\s+(?:have\s+)?been|(?:could|can|may|might|would|will|shall|should|must)\s+be)\s+(?:detected|found|detectable)(?!\p{L})|(?<!\p{L})no\s+(?![.\d])(?!(?:fewer|less|more|later|earlier|greater|lower|higher|other)\s+than(?!\p{L}))[\p{L}\p{N}.() -]{1,40}?\s+(?:detected|found|detectable)(?!\p{L})|(?<!\p{L})pas\s+(?:été\s+)?d[ée]tect[ée]e?s?|(?<!\p{L})aucune?\s+[\p{L} -]{1,30}?\s?(?:n['’]\s?)?(?:a\s+été\s+|est\s+|a\s+pu\s+être\s+)?d[ée]tect[ée]e?s?|kh[ôo]ng\s+(?:đ[ưu][ợo]c\s+|th[ểe]\s+)?ph[áa]t hi[ệe]n|kh[ôo]ng\s+đ[ưu][ợo]c\s+c[óo](?!\p{L})|nicht\s+(?:nachweisbar|nachgewiesen)|(?<!\p{L})no\s+(?:se\s+)?detectad[oa]s?|no\s+se\s+detect[óo]|non\s+rilevat[oaie]|non\s+rilevabile|tidak\s+(?:terdeteksi|dikesan|ditemukan|dijumpai)|ไม่พบ|ไม่ตรวจพบ|(?<![\p{L}\p{N}])KPH(?![\p{L}\p{N}])/giu,
  },
  // 부정형: 적합하지 않다 / does·did not comply(conform)·fails to comply·not (in) compliance / n'est pas conforme
  {
    value: "부적합",
    re: /不合格|不符合|不適合|不适合|부적합|불합격|불통과|미통과|통과하지\s?(?:못|않)\p{L}*|통과\s?못\s?(?:함|했\p{L}*)|적합하지\s?(?:않|아니)\p{L}*|부합하지\s?(?:않|아니|못)\p{L}*|non[-\s]?conformes?|(?<!\p{L})pas\s+conformes?|(?:does|do|did)\s+not\s+(?:comply|conform)|fails?\s+to\s+(?:comply|conform)|not\s+(?:in\s+)?compli(?:ant|ance)|non[-\s]?compliant|failed|(?<!\p{L})fail(?!\p{L})|kh[ôo]ng đạt|kh[ôo]ng ph[ùu] h[ợo]p|nicht\s+konform|entspricht\s+nicht|no\s+conforme|no\s+cumple|tidak\s+(?:memenuhi\s+syarat|lulus)|(?<!\p{L})gagal(?!\p{L})|ไม่ผ่าน|부적격|불만족|불량(?!률)|未通过|未通過|(?:does|do|did)\s+not\s+meet|(?<!\p{L})(?:not\s+satisfactory|unsatisfactory|not\s+acceptable|unacceptable|out\s+of\s+(?:specifications?|spec))(?!\p{L})|(?<!\p{L})non\s+satisfaisante?s?(?!\p{L})|(?<!\p{L})(?:non|pas)[-\s]r[ée]ussie?s?(?!\p{L})|(?<!\p{L})(?:[ée]chou[ée]e?s?|[ée]chec)(?!\p{L})|nicht\s+bestanden/giu,
  },
  { value: "음성", re: /음성|阴性|陰性|(?<!\p{L})negative(?!\p{L})|(?<!\p{L})n[ée]gati(?:f|ve|vo|va|v)s?(?!\p{L})|(?<!\p{L})neg(?!\p{L})|[âa]m t[íi]nh|เป็นลบ|ผลลบ/giu },
  { value: "양성", re: /양성|阳性|陽性|(?<!\p{L})positive(?!\p{L})|(?<!\p{L})positi(?:f|ve|vo|va|v)s?(?!\p{L})|(?<!\p{L})pos(?!\p{L})|d[ưu]ơng t[íi]nh|เป็นบวก|ผลบวก/giu },
  { value: "불검출", re: /(?<!\p{L})absent(?:e|s|es)?(?!\p{L})|(?<!\p{L})absence(?!\p{L})|(?<!\p{L})(?:ausente|assente)s?(?!\p{L})|(?<!\p{L})ausencia(?!\p{L})|(?<=^|[\t\n])[ \u00a0]*없음[ \u00a0]*(?=$|[\t\n])/giu },
  { value: "검출", re: /검출|检出|檢出|検出|(?<!\p{L})detected(?!\p{L})|(?<!\p{L})d[ée]tect[ée]e?s?(?!\p{L})|(?<!\p{L})present(?!\p{L})|(?<!\p{L})pr[ée]sence(?!\p{L})|ph[áa]t hi[ệe]n|(?<!\p{L})(?:nachweisbar|nachgewiesen|detectad[oa]s?|rilevat[oaie]|terdeteksi|dikesan)(?!\p{L})|ตรวจพบ|(?<!ไม่)พบ/giu },
  { value: "적합", re: /적합|합격|부합|(?<!\p{Script=Hangul})통과|合格|符合|適合|适合|(?<!\p{L})conform(?:e|es|s|ed|ing)?(?!\p{L})|(?<!\p{L})compl(?:ies|iant|y)(?!\p{L})|(?<!\p{L})pass(?:ed)?(?!\p{L})|đạt|ph[ùu] h[ợo]p|(?<!\p{L})(?:konform|cumple|memenuhi\s+syarat|lulus)(?!\p{L})|ผ่าน|(?<!\p{Script=Hangul})적격|(?<!불)만족|(?<!\p{Script=Hangul})양호|通过(?!\p{L})|通過(?!\p{L})|基準内|(?<!\p{L})(?:satisfactory|acceptable|meets?\s+(?:the\s+)?(?:specifications?|spec|requirements?|standards?)|within\s+(?:the\s+)?(?:specifications?|spec))(?!\p{L})|(?<!\p{L})satisfaisante?s?(?!\p{L})|(?<!\p{L})r[ée]ussie?s?(?!\p{L})(?!\s+[àa](?!\p{L}))|(?<!\p{L})bestanden(?!\p{L})|(?<!\p{L})entspricht(?!\p{L})/giu },
];
// 판정 낱말이 들어 있지만 판정이 아닌 말 (적합성·적합 여부·적합하게, 검출 여부·검출 방법): 판정 낱말을 찾기 전에 지운다
const not_judgment_re = /부적합\s?여부|적합\s?(?:성|도|여부)|적합하게|적합하도록|검출\s?(?:여부|방법)|검출법/gu;
// 검출의 용도·방법·능력을 말하는 말 (검출할 수 있다·검출 가능, 이 방법은 살모넬라 검출에 사용된다, 검출하는 데, 검출을 위한, 検出に用いる, để phát hiện, pour la détection de)
// 검출의 명사꼴 (뜻은 read_tokens에서 앞뒤 말로 정한다)
const noun_detection_re = /(?<!\p{L})(detection|d[ée]tection)(?=\s+(?:of|de|d['’])(?!\p{L}))/giu;
const purpose_re = /검출\s?(?:할\s?수\s?있|(?:이|이\s)?\s?가능|에\s?(?:사용|쓰|이용|적용)|을\s?위|하기\s?위|하는\s?데|하는\s?(?:방법|시험|목적)|용(?![\p{Script=Hangul}])|\s?목적)|検出(?:に(?:用い|使用|使)|するため|用|方法|法)|检出(?:方法|用)|(?<!\p{L})(?:để|dùng\s+để)\s+ph[áa]t\s+hi[ệe]n|ph[ưu][ơo]ng\s+ph[áa]p\s+ph[áa]t\s+hi[ệe]n|(?<!\p{L})pour\s+(?:la\s+)?d[ée]tection|m[ée]thode\s+de\s+d[ée]tection|(?<!\p{L})for\s+(?:the\s+)?detection(?!\p{L})|(?<!\p{L})detection\s+methods?(?!\p{L})/giu;
// 긴 문장에서는 판정이 아닌 뜻으로 흔히 쓰는 낱말 (the present report, pass through, in the absence of)
const ambiguous_in_prose = /^(?:present|pr[ée]sence|absen(?:t|ts|te|tes|ce)|pass(?:ed)?|r[ée]ussie?s?|pos|neg)$/iu;

/**
 * 긍정 판정 낱말(검출·적합)이 부정문 안에 있는지. 목록(qualitative)에 없는 부정 표현도 잡기 위해 앞뒤 낱말을 본다.
 * - 영어·프랑스어·베트남어: 같은 구절(;·:·줄·칸·but 등 앞까지) 안에서 앞에 부정어가 있으면 부정.
 *   not·n't·never·cannot·pas·ne·không 같은 동사 부정은 쉼표를 넘지 않고(Salmonella was not tested, Listeria detected → 검출),
 *   no·none·neither·nor·aucun 같은 '없음' 낱말은 쉼표로 늘어놓은 목록을 넘는다(No Salmonella, Listeria or E. coli could be detected → 불검출)
 * - 한국어: 바로 뒤가 부정 어미면 부정 (검출되지 못했다, 검출할 수 없었다, 검출이 되지 않음, 적합치 않음, 적합이 아님)
 */
// 이유·조건·시간을 잇는 말: 앞 절의 부정(No·not)은 이 뒤의 절까지 닿지 않는다
// (No further testing was performed because Salmonella was detected → 검출. 이유 절의 내용은 앞 절이 부정이어도 참이다)
// as는 뒤에 주어와 동사가 올 때만 (as well as·such as는 목록)
const subordinate_source = String.raw`(?<!\p{L})(?:because|since|given\s+that|now\s+that|provided\s+that|so\s+that|seeing\s+that|therefore|thus|hence|consequently|after|once|when|whenever|if|unless|until|(?<!(?:well|such)\s)as(?!\s+well)(?=\s+(?:[\p{L}.-]+\s+){0,4}(?:was|were|is|are|has|had|have|could|did|may)(?!\p{L}))|parce\s+que|puisque|car|lorsque|quand|donc|b[ởo]i\s+v[ìi]|v[ìi]|n[êe]n|khi|n[ếe]u|weil|wenn|porque|perch[ée]|poich[ée]|karena|kerana|sebab)(?!\p{L})`;
const subordinate_re = new RegExp(subordinate_source, "iu");
const clause_cut_re = new RegExp(String.raw`[;:!?\n\t|]|(?<!\p{L})(?:but|however|whereas|although|though|while|yet|except|mais|cependant|tandis|sauf|nh[ưu]ng)(?!\p{L})|${subordinate_source}`, "giu");
// 문장 끝(마침표 뒤 대문자)은 대소문자를 가려야 하므로 따로 찾는다 (i 플래그에서는 \p{Lu}가 소문자에도 맞아 'spp. was'를 문장 끝으로 봄)
const sentence_cut_re = /\.\s+(?=[\p{Lu}\p{Script=Hangul}])/gu;
/** 절이 끊기는 곳들 (글자 위치 순) */
function clause_cuts(text: string) {
  return [...text.matchAll(clause_cut_re), ...text.matchAll(sentence_cut_re)].sort((a, b) => a.index - b.index);
}
// 비교 표현의 no·not은 부정이 아니다: no fewer than three samples(적어도 세 시료), not less than, no later than, none other than,
// pas moins de·pas plus de, no menos de, non meno di, nicht weniger als → 그 뒤의 검출은 검출 그대로
const comparison_after = String.raw`(?!\s+(?:fewer|less|more|later|earlier|sooner|greater|lower|higher|longer|shorter|other|smaller|larger|fewer|below|above)\s+(?:than|th[ae]n)(?!\p{L})|\s+(?:moins|plus)\s+(?:de|d['’]|que|qu['’])|\s+(?:menos|m[áa]s)\s+(?:de|que)(?!\p{L})|\s+(?:meno|pi[ùu])\s+(?:di|de|che)(?!\p{L})|\s+(?:weniger|mehr)\s+als(?!\p{L})|\s+(?:kurang|lebih)\s+dari(?!\p{L}))`;
// 원본 언어의 부정어도 본다: 이탈리아어 non(non è stata rilevata), 독일어 nicht(wurde nicht nachgewiesen), 인도네시아어·말레이어 tidak
const verb_negation_re = new RegExp(String.raw`(?<!\p{L})(?:not|never|cannot|ne|pas|jamais|plus\s+jamais|kh[ôo]ng|ch[ưu]a|non|nicht|tidak)(?!\p{L})${comparison_after}|n['’]t(?!\p{L})|(?<!\p{L})n['’](?=\s?\p{L})`, "iu");
const list_negation_re = new RegExp(String.raw`(?<!\p{L})(?:no(?!\s*[.\d])|none|nothing|neither|nor|without|aucune?|ni|sans)(?!\p{L})${comparison_after}`, "iu");
const korean_negated_after = {
  검출: /^(?:이|가|은|는|도)?\s?(?:(?:되|하)(?:지|진|질)?\s?(?:는|도|를|은)?\s?(?:않|아니|못)|(?:되|하|될|할)?\s?수\s?(?:가|는|도)?\s?없|안\s?(?:됨|되|된|돼)|(?:되|된|한)?\s?(?:바|것|사실)?\s?(?:이|가|은|는|도)?\s?없)/u,
  적합: /^(?:(?:하|한)?\s?(?:지|치)\s?(?:는|도)?\s?(?:않|아니|아님|못)|(?:이|가|은|는)?\s?아(?:니|님)|(?:한|된)\s?것이?\s?아(?:니|님))/u,
} as const;
// 부정어와 판정 낱말 사이를 나누는 곳 (쉼표·and·or 등)과, 나뉜 조각에 따로 있는 동사(was observed, a été observée)
const clause_join_re = /,|(?<!\p{L})(?:and|or|nor|et|ou|ni|và|hoặc|und|oder|dan|atau)(?!\p{L})/giu;
const and_join_re = /(?<!\p{L})(?:and|et|và|und|dan)(?!\p{L})/iu;
// 다른 절의 동사인지 보는 낱말. -ed 낱말은 부정어·관사 바로 뒤에 있고 뒤에 이름이 오면 꾸밈말이다
// (No confirmed Salmonella colonies were detected: confirmed는 꾸밈말 / No samples contained Salmonella, and …: contained는 동사)
// 사이에 -ly 부사나 붙임표 낱말이 있어도 꾸밈말이다 (No genetically modified material was detected, No heat-treated samples …)
const finite_verb_re = new RegExp(String.raw`(?<!\p{L})(?:was|were|is|are|been|being|has|have|had|did|does|showed|shown|shows|show|grew|grown|contains?|exceeds?|gave|gives?|meets?|met|yields?|indicates?|reveals?|remains?|became|appears?|occurs?|ont|est|sont|été|était|étaient|eu|avait|avaient|wurde|wurden|ist|sind|fue|fueron|è|stata|stato|sono|đã|được|telah)(?!\p{L})|(?<!\p{L})(?<!(?:^|(?<!\p{L})(?:no|none|any|the|a|an|or|and|nor|all|some|of|other|further|non|not)|[,(])\s*(?:\p{L}+ly\s+|\p{L}+-)*)[a-z]{3,}ed(?!\p{L})|(?<!\p{L})[a-z]{3,}ed(?!\p{L})(?!\s+(?!(?:on|in|at|from|with|by|for|to|under|during|after|before|within|and|or|but|nor|the|a|an|this|that|these|those|its|their|was|were|is|are|been|be|has|have|had|could|can|may|might|would|will|should|must|not)(?!\p{L}))\p{L})|(?<!\p{L})\p{L}{3,}(?:ée|ées|és|ait|aient)(?!\p{L})`, "iu");
// 대상이 아니라 자리를 말하는 구절 (on the control plate, in the blank): 목록의 시험명인지 따로 된 절인지 가리기 어렵게 만든다
const place_phrase_re = /(?<!\p{L})(?:on|in|at|from|within|sur|dans|trên|trong|auf|im|en|di|pada)\s+(?:the|a|an|la|le|les|l['’]|un|une|der|die|dem|el|il|lo)(?!\p{L})/iu;
/**
 * 부정어 뒤부터 판정 낱말 앞까지(middle)를 보고, 부정이 판정 낱말까지 닿는지.
 * - 'no·none·aucun' 같은 '없음' 낱말(list): 쉼표·and·or로 나뉜 앞 조각에 동사가 있으면 그 절은 이미 끝났다
 *   (No growth was observed on the control plate, and Salmonella was detected → 검출).
 *   앞 조각이 시험명뿐이면 목록이다 (No Salmonella, Listeria or E. coli could be detected → 불검출).
 *   앞 조각에 자리 구절이 있고 and로 이어지면(No growth on the control plate and Salmonella was detected) 어느 쪽인지 가릴 수 없다 → unsure
 * - not·pas 같은 동사 부정(verb): and·or 뒤에 새 주어와 동사가 오면 닿지 않는다 (was not tested and Listeria was detected → 검출),
 *   새 주어만 있으면 가릴 수 없다 (was not tested and Listeria detected → unsure). 그 밖(not found or detected)은 부정
 */
// 판정 낱말 바로 앞의 조동사·부정·나열 (Salmonella [was isolated or] detected, Salmonella [n'a été] détectée)
const trailing_aux_re = /(?:^|[\s,])+(?:was|were|is|are|be|been|being|has|have|had|could|can|may|might|would|will|shall|should|must|not|also|ever|or|and|nor|ou|et|ni|n['’]|a|ont|été|est|sont|pu|être|[a-z]{3,}ed|\p{L}{3,}(?:ée|ées|é|és))\s*$/iu;
function strip_trailing_aux(text: string) {
  let rest = text;
  for (let k = 0; k < 12; k += 1) {
    const m = trailing_aux_re.exec(rest);
    if (!m) break;
    rest = rest.slice(0, m.index);
  }
  return rest;
}
/**
 * 부정어 뒤부터 판정 낱말 앞까지(middle)를 보고, 부정이 판정 낱말까지 닿는지. lead는 같은 절에서 부정어 앞 글.
 * - 사이에 이유·조건·대조를 잇는 말(because·since·although·but·car·vì 등)이 있으면 닿지 않는다
 *   (No further testing was performed because Salmonella was detected → 검출)
 * - 'no·none·aucun' 같은 '없음' 낱말(list): 판정 낱말 앞 조동사(was·could be·n'a été)를 뗀 나머지에 동사가 있으면 부정어가 붙은 말은
 *   이미 제 동사를 가진 다른 절이다 (No growth was observed …, and Salmonella was detected / No further testing was performed due to Salmonella being detected → 검출).
 *   나머지가 시험명뿐이면 목록이다 (No Salmonella, Listeria or E. coli could be detected → 불검출).
 *   부정어 앞에 동사가 있고(There was no growth) and로 이어지면 뒤에 새 주어·동사가 있을 때 닿지 않고, 없으면 가릴 수 없다(unsure).
 *   자리 구절(on the …)이 있고 and로 이어져도 가릴 수 없다 (No growth on the control plate and Salmonella was detected → unsure)
 * - not·pas 같은 동사 부정(verb): and·or 뒤에 새 주어와 동사가 오면 닿지 않는다 (was not tested and Listeria was detected → 검출),
 *   새 주어만 있으면 가릴 수 없다 (was not tested and Listeria detected → unsure). 그 밖(not found or detected)은 부정
 */
function negation_reaches(middle: string, kind: "list" | "verb", lead = ""): boolean | "unsure" {
  // 부정이 위 절(확인하지 않았다·근거가 없다)에 걸리고 판정은 that·whether 뒤 절에 있으면 검출인지 단정할 수 없다
  // (It was not confirmed whether Salmonella was detected, There is no indication that Salmonella was detected)
  if (clause_cuts(middle).length) return false;
  if (/(?<!\p{L})(?:that|whether|que|qu['’]|ob|dass)(?!\p{L})/iu.test(middle)) return "unsure";
  if (kind === "list") {
    const core = strip_trailing_aux(middle);
    if (finite_verb_re.test(core)) return false;
    const joins = core.match(clause_join_re) ?? [];
    if (!joins.length) return true;
    const and_join = joins.some((join) => and_join_re.test(join));
    // that·que 뒤부터가 부정어의 절 (Results showed that no Salmonella and Listeria were detected → 불검출)
    const own_lead = lead.split(/(?<!\p{L})(?:that|que|qu['’]|dass)(?!\p{L})/iu).pop() ?? "";
    if (and_join && finite_verb_re.test(own_lead)) return finite_verb_re.test(middle.slice(core.length)) ? false : "unsure";
    if (and_join && core.split(clause_join_re).slice(0, -1).some((piece) => place_phrase_re.test(piece))) return "unsure";
    return true;
  }
  const pieces = middle.split(clause_join_re);
  if (pieces.length === 1) return true;
  const last = pieces[pieces.length - 1];
  if (!/\p{L}/u.test(last)) return true;
  return finite_verb_re.test(last) ? false : "unsure";
}
function negated(text: string, start: number, end: number, value: "검출" | "적합"): boolean | "unsure" {
  const word = text.slice(start, end);
  if (/\p{Script=Hangul}/u.test(word)) return korean_negated_after[value].test(text.slice(end, end + 16));
  // 판정 뒤의 부정 (Salmonella was detected in none of the samples, We detected Salmonella in no sample)
  // No. 1·No 2·no.3은 번호다 (Salmonella was detected in No. 1 sample → 검출)
  // no fewer than·no more than 같은 비교 표현은 부정이 아니다 (Listeria was detected in no fewer than three samples → 검출)
  if (new RegExp(String.raw`^\s+(?:[\p{L}.-]+\s+){0,3}(?:in|on|at|from)\s+(?:none|no(?!\s*\.?\s*\d))(?!\p{L})${comparison_after}`, "iu").test(text.slice(end, end + 50))) return true;
  const before = text.slice(Math.max(0, start - 100), start);
  let cut = 0;
  let cut_at = -1;
  for (const m of clause_cuts(before)) {
    cut = m.index + m[0].length;
    cut_at = m.index;
  }
  // 이유 자체를 부정하면(rejected not because Salmonella was detected, but …) 검출인지 아닌지 단정할 수 없다 → 직접 확인
  if (cut_at !== -1 && subordinate_re.test(before.slice(cut_at, cut)) && /(?<!\p{L})(?:not|pas|non|kh[ôo]ng|nicht)\s*$/iu.test(before.slice(0, cut_at))) return "unsure";
  const clause = before.slice(cut);
  const last_comma = clause.lastIndexOf(",");
  const tail = last_comma === -1 ? clause : clause.slice(last_comma + 1);
  // '없음' 낱말은 쉼표로 늘어놓은 목록(… Listeria or E. coli)일 때만 쉼표를 넘는다 (No deviation from the method, Salmonella detected → 검출)
  const in_list = /(?<!\p{L})(?:or|nor|and|ou|ni|et|hoặc|và)(?!\p{L})/iu.test(tail);
  const scope = in_list ? clause : tail;
  const list_hits = [...scope.matchAll(new RegExp(list_negation_re.source, "giu"))];
  if (list_hits.length) {
    const hit = list_hits[list_hits.length - 1];
    const reach = negation_reaches(scope.slice(hit.index + hit[0].length), "list", scope.slice(0, hit.index));
    if (reach) return reach;
  }
  if (/(?<!\p{L})not\s+only(?!\p{L})/iu.test(clause)) return false;
  const verb_hits = [...tail.matchAll(new RegExp(verb_negation_re.source, "giu"))];
  if (!verb_hits.length) return false;
  const hit = verb_hits[verb_hits.length - 1];
  return negation_reaches(tail.slice(hit.index + hit[0].length), "verb");
}

// 날짜는 통째로 하나의 값으로 비교한다 (12월 2일 ≠ 2월 12일). 형식이 달라도 같은 날이면 같게 본다:
// 2026-12-02 · 2026.12.2 · 2026년 12월 2일 · December 2, 2026 · 2 décembre 2026 → 2026-12-02 / 연도 없으면 12-02
// 숫자만 있는 일·월 순서 형식(02/12/2026)은 나라마다 뜻이 달라 바꾸지 않고 숫자 순서 그대로 비교한다 (02-12-2026)
const month_index: Record<string, number> = {
  jan: 1, january: 1, janv: 1, janvier: 1, feb: 2, february: 2, fev: 2, févr: 2, fevrier: 2, février: 2, mar: 3, march: 3, mars: 3, apr: 4, april: 4, avr: 4, avril: 4,
  may: 5, mai: 5, jun: 6, june: 6, juin: 6, jul: 7, july: 7, juil: 7, juillet: 7, aug: 8, august: 8, aout: 8, août: 8, sep: 9, sept: 9, september: 9, septembre: 9,
  oct: 10, october: 10, octobre: 10, nov: 11, november: 11, novembre: 11, dec: 12, december: 12, déc: 12, decembre: 12, décembre: 12,
  // 원본 언어(스페인어·이탈리아어·독일어·인도네시아어·말레이어)의 달 이름
  enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7, agosto: 8, septiembre: 9, setiembre: 9, octubre: 10, noviembre: 11, diciembre: 12,
  gennaio: 1, febbraio: 2, aprile: 4, maggio: 5, giugno: 6, luglio: 7, settembre: 9, ottobre: 10, dicembre: 12,
  januar: 1, jänner: 1, februar: 2, märz: 3, maerz: 3, juni: 6, juli: 7, oktober: 10, dezember: 12,
  januari: 1, februari: 2, maret: 3, mac: 3, mei: 5, julai: 7, agustus: 8, ogos: 8, desember: 12, disember: 12,
};
const month_word = Object.keys(month_index).sort((a, b) => b.length - a.length).join("|");
const date_patterns: { re: RegExp; value: (m: RegExpExecArray) => string | null }[] = [
  { re: /(?<!\d)(\d{4})\s*[년年]\s*(\d{1,2})\s*[월月]\s*(\d{1,2})\s*[일日号號]/gu, value: (m) => ymd(m[1], m[2], m[3]) },
  { re: /(?<!\d)(\d{1,2})\s*[월月]\s*(\d{1,2})\s*[일日号號]/gu, value: (m) => md(m[1], m[2]) },
  // 베트남어: ngày 2 tháng 11 năm 2026
  { re: /(?<!\p{L})ng[àa]y\s+(\d{1,2})\s+th[áa]ng\s+(\d{1,2})(?:\s+n[ăa]m\s+(\d{4}))?(?!\d)/giu, value: (m) => (m[3] ? ymd(m[3], m[2], m[1]) : md(m[2], m[1])) },
  { re: /(?<![\d.\-/])(\d{4})[-./](\d{1,2})[-./](\d{1,2})(?![\d\-/]|\.\d)/gu, value: (m) => ymd(m[1], m[2], m[3]) },
  { re: /(?<![\d.\-/])(\d{1,2})[-./](\d{1,2})[-./](\d{4}|\d{2})(?![\d\-/]|\.\d)/gu, value: (m) => `${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}-${m[3]}` },
  // 일-월-연(2 décembre 2026)을 먼저 본 뒤 월-일-연(December 2, 2026). 일은 1~2자리에서 끝나야 한다 (December 2026의 20을 일로 읽지 않게)
  { re: new RegExp(`(?<![\\d\\p{L}])(\\d{1,2})(?:er)?\\.?\\s+(?:de\\s+)?(${month_word})\\.?(?:\\s+(?:de\\s+|del\\s+)?(\\d{4}))?(?![\\p{L}\\d])`, "giu"), value: (m) => (m[3] ? ymd(m[3], String(month_index[m[2].toLowerCase()]), m[1]) : md(String(month_index[m[2].toLowerCase()]), m[1])) },
  { re: new RegExp(`(?<!\\p{L})(${month_word})\\.?\\s+(\\d{1,2})(?!\\d)(?:st|nd|rd|th)?,?(?:\\s+(\\d{4}))?(?![\\p{L}\\d])`, "giu"), value: (m) => (m[3] ? ymd(m[3], String(month_index[m[1].toLowerCase()]), m[2]) : md(String(month_index[m[1].toLowerCase()]), m[2])) },
];
function ymd(y: string, m: string, d: string) {
  const month = Number(m);
  const day = Number(d);
  return month >= 1 && month <= 12 && day >= 1 && day <= 31 ? `${y}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}` : null;
}
function md(m: string, d: string) {
  const month = Number(m);
  const day = Number(d);
  return month >= 1 && month <= 12 && day >= 1 && day <= 31 ? `${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}` : null;
}

const normalize_comparator = (value: string) => value.replace("<=", "≤").replace(">=", "≥").replace("≦", "≤").replace("≧", "≥").replace("＜", "<").replace("＞", ">");

// 코드·LOT: 대문자가 있거나(CT2611-03, 5JN09JSEZ01), 한 덩어리 안에 영문과 숫자가 붙은 것(ab12)만.
// '4-year', '3-month' 같은 일반 표현(숫자-소문자 낱말)은 코드로 보지 않는다.
const is_code = (value: string) => /[A-Za-z]/.test(value) && /\d/.test(value) && (/[A-Z]/.test(value) || value.split("-").some((part) => /[A-Za-z]/.test(part) && /\d/.test(part)));

/** prose: 긴 문장 속 판정·비교 낱말 (번역에서 표현이 바뀌기 쉬워, 판정이 뒤바뀐 경우만 경고한다 — settle_prose) */
// unsure: 부정어가 이 판정 낱말까지 닿는지 가릴 수 없음 (No growth on the control plate and Salmonella was detected) → 값으로 대조하지 않고 직접 확인
// optional: 시험명 'Detection of Salmonella'처럼 판정은 아니지만 번역에 '검출'이 나와도 되는 말 → 맞은편 같은 자리의 '검출' 하나를 함께 뺀다
// asserted: '검출됐다·Salmonella was detected·a été détectée'처럼 결과를 단정한 '검출' (시험명의 '살모넬라 검출'과 달리 판정이다)
// word: 기호(≤·>)가 아니라 낱말(이하·not more than·trên)에서 읽은 비교 표현 → 낱말 목록에 기대므로 다르면 빨강이 아니라 주황 '직접 확인'
type Token = { kind: TokenKind; value: string; index: number; end?: number; prose?: boolean; unsure?: true; optional?: true; asserted?: true; word?: true };
// 한국어 '검출' 뒤가 결과를 단정하는 꼴인지 (검출됐다·검출되었다·검출됨·검출된·검출돼·검출했다·검출이 되었다)
const korean_asserted_after = /^\s?(?:이|가)?\s?(?:되|됐|됨|된|돼|하였|했|함)/u;
// 다른 언어의 단정: 판정 낱말 앞의 조동사·주어 (Salmonella was detected, a été détectée, wurde nachgewiesen, fue detectada, è stata rilevata,
// đã được phát hiện, We detected Salmonella), 한자 문장 (被检出·已检出·检出了·検出された). 'Salmonella detected'·'Salmonella détectée'처럼
// 이름 뒤에 판정만 붙인 꼴은 시험명과 비슷해 단정으로 보지 않는다 ('살모넬라 검출'과 같음)
const asserted_before = /(?<!\p{L})(?:was|were|is|are|be|been|has\s+been|have\s+been|had\s+been|being|got|we|they|i|lab|laboratory|a\s+été|ont\s+été|été|est|sont|était|étaient|fut|furent|a|ont|avons|avez|nous|on|wurde|wurden|ist|sind|wurde\s+eindeutig|fue|fueron|es|son|ha\s+sido|han\s+sido|fu|furono|è|sono|è\s+stat[ao]|sono\s+stat[ie]|stat[aoie]|telah|sudah|đã|được|đã\s+được|bị)(?:\s+(?:also|then|subsequently|clearly|indeed|positively|actually|ensuite|bien|clairement|également|aussi|auch|también|anche|juga|cũng))?\s+$/iu;
const cjk_asserted = { before: /(?:被|已|已经|已經|有)\s*$/u, after: /^\s*(?:了|された|されました|されて|した|しました|されている|されています)/u };
function asserts_detection(text: string, start: number, end: number) {
  const word = text.slice(start, end);
  if (/^\p{Script=Hangul}+$/u.test(word)) return korean_asserted_after.test(text.slice(end, end + 8));
  if (/\p{Script=Han}/u.test(word)) return cjk_asserted.before.test(text.slice(Math.max(0, start - 4), start)) || cjk_asserted.after.test(text.slice(end, end + 8));
  // 같은 구절(줄·칸·문장 끝 앞) 안에서 판정 낱말 바로 앞
  const before = text.slice(Math.max(0, start - 40), start).split(/[\n\t|;:.!?]/u).pop() ?? "";
  return asserted_before.test(before);
}

/**
 * 판정을 세지 않을 긴 문장 구간 [시작, 끝). 줄·표 칸(탭, " | ")·'항목: 값'으로 나눈 조각 중
 * 글자가 60자를 넘거나 낱말이 9개 이상인 조각 (한국어는 글자가 적어도 긴 문장일 수 있어 낱말 수도 본다)
 */
const prose_limit = 60;
const prose_words = 9;
function prose_ranges(text: string): [number, number][] {
  const out: [number, number][] = [];
  // 빈칸 3개 이상도 칸 구분으로 본다 (글자 파일·PDF 표의 칸 사이 빈칸: 표 한 줄을 긴 문장으로 잘못 보지 않게, blocks_from_text와 같은 규칙)
  const part_re = /[^\n\t|]+?(?=\n|\t|\s\|\s|:\s| {3,}|$)/g;
  for (let m = part_re.exec(text); m; m = part_re.exec(text)) {
    if (!m[0]) {
      part_re.lastIndex += 1;
      continue;
    }
    const part = m[0].trim();
    if (part.length > prose_limit || part.split(/\s+/).length >= prose_words) out.push([m.index, m.index + m[0].length]);
  }
  return out;
}

/**
 * 글에서 지켜야 할 값을 읽는 순서대로 뽑는다. 날짜·코드·단위로 쓴 부분은 지워 두고 숫자를 뽑아, 같은 값이 두 번 잡히지 않게 한다.
 * with_prose: 긴 문장 속 판정·비교 낱말도 prose 표시를 달아 함께 돌려준다 (값 대조에서 판정이 뒤바뀐 것을 잡을 때만 쓴다)
 */
function ordered_tokens(text: string, with_prose = false): Token[] {
  // 같은 글을 여러 번 읽으므로(칸 대조·원본 대조·짝 확인, 글자를 칠 때마다 다시 계산) 결과를 기억해 둔다. 돌려준 목록은 고치지 않고 읽기만 한다
  const key = `${with_prose ? 1 : 0}${judge_words ? 1 : 0}${text}`;
  const cached = token_cache.get(key);
  if (cached) return cached;
  if (token_cache.size > 5000) token_cache.clear();
  const all = read_tokens(text, with_prose);
  // 판정 낱말이 목록에 없는 언어: 판정 낱말(음성·적합·불검출·검출한계)은 양쪽 모두 읽지 않는다. N.D. 같은 기호 표기는 그대로 본다
  const tokens = judge_words ? all : all.filter((token) => token.kind !== "result" && token.value !== "검출한계");
  token_cache.set(key, tokens);
  return tokens;
}
const token_cache = new Map<string, Token[]>();
let judge_words = true;

/**
 * 판정 낱말을 읽지 못하는 언어(폴란드어·러시아어 등, coa_languages의 unjudged_languages)의 번역본을 대조할 때 쓴다.
 * off가 true면 run 안의 대조(verify_blocks·check_against_source)는 판정 낱말을 보지 않는다: 원문의 Negative만 읽고 번역의 Ujemny는 읽지 못해
 * 맞는 번역에 빨강 '(빠짐) → 음성'이 뜨는 것을 막는다. 판정은 화면 위 '판정 — 자동 대조가 안 되는 언어'로 직접 확인하게 한다
 * (2026-12-09 담당자 요청: 폴란드어 번역본의 Negative → Ujemny, conforms → zgodna 칸에 고칠 곳이 뜸)
 */
export function without_judgement_words<T>(off: boolean, run: () => T): T {
  if (!off) return run();
  const before = judge_words;
  judge_words = false;
  try {
    return run();
  } finally {
    judge_words = before;
  }
}

/**
 * 아랍어 숫자·단위를 같은 값의 라틴 표기로 (2026-12-11 담당자 지적 — 아랍어 원문의 '131.3 غ'(그램)를 단위로 읽지 못해,
 * 바르게 옮긴 번역 '131.3 g'에 'g → (지우기)'가 떴음). 글자 수를 그대로 두어(빈칸으로 채움) 읽은 자리가 어긋나지 않게 한다.
 * 숫자 ٠-٩·۰-۹, 소수점 ٫, 자릿점 ٬, 퍼센트 ٪, 숫자나 '/' 뒤에 홀로 쓴 단위(غ·جم·غرام = g, كغ·كجم = kg, مغ·ملغ·ملجم = mg, مل = mL, لتر = L, °م = °C)
 */
const arabic_units: Record<string, string> = {
  ملجم: "mg", ملغ: "mg", مغ: "mg",
  كيلوغرام: "kg", كجم: "kg", كلغ: "kg", كغ: "kg",
  غرام: "g", جرام: "g", غم: "g", جم: "g", غ: "g",
  ملل: "mL", مل: "mL",
  لتر: "L",
};
const arabic_unit_re = /(?<=[\d/]\s?)(كيلوغرام|ملجم|ملغ|مغ|كجم|كلغ|كغ|غرام|جرام|غم|جم|غ|ملل|مل|لتر)(?!\p{L})/gu;
export function arabic_as_latin(text: string): string {
  if (!/[؀-ۿ]/u.test(text)) return text;
  const pad = (value: string, length: number) => (value.length >= length ? value : value + " ".repeat(length - value.length));
  return text
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/٫(?=\d)/g, ".")
    .replace(/٬(?=\d)/g, ",")
    .replace(/٪/g, "%")
    .replace(/°\s?م(?!\p{L})/gu, (word) => pad("°C", word.length))
    .replace(arabic_unit_re, (word) => {
      const latin = arabic_units[word] ?? word;
      // 라틴 표기는 늘 아랍어 낱말보다 짧거나 같다 — 남는 자리는 빈칸으로
      return latin.length <= word.length ? pad(latin, word.length) : word;
    });
}

function read_tokens(text: string, with_prose: boolean): Token[] {
  let masked = text
    .replaceAll(unclear_mark, " ".repeat(unclear_mark.length))
    .replace(not_judgment_re, (word) => " ".repeat(word.length))
    .replace(purpose_re, (word) => " ".repeat(word.length))
    // 전각 숫자·기호(중국어·일본어 문서)는 반각과 같은 값으로 본다: ５.０％ = 5.0%
    .replace(/[０-９]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0xfee0))
    .replace(/[Ａ-Ｚａ-ｚ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/％/g, "%")
    .replace(/．/g, ".")
    .replace(/，(?=\d)/g, ",");
  masked = arabic_as_latin(masked);
  const out: Token[] = [];
  // 찾은 값 자리를 빈칸으로 가린다. 한 번 찾기가 끝난 뒤 한꺼번에 가린다 — 찾을 때마다 글 전체를 새로 만들면
  // 큰 표(2,500행)에서 몇 초씩 걸렸다 (2026-12-11 속도 시험). 같은 찾기 안에서 앞 값 자리를 다시 보는 식이 아니면 결과는 같다
  // (무작위 문서로 전과 결과가 같은지 비교함)
  const take = (kind: TokenKind, re: RegExp, value: (m: RegExpExecArray) => string | null, mask = true) => {
    re.lastIndex = 0;
    const hide: [number, number][] = [];
    for (let m = re.exec(masked); m; m = re.exec(masked)) {
      if (!m[0]) {
        re.lastIndex += 1;
        continue;
      }
      const v = value(m);
      if (v !== null) out.push({ kind, value: v, index: m.index });
      if (mask && v !== null) hide.push([m.index, m[0].length]);
    }
    if (!hide.length) return;
    let next = "";
    let from = 0;
    for (const [at, length] of hide) {
      next += masked.slice(from, at) + " ".repeat(length);
      from = at + length;
    }
    masked = next + masked.slice(from);
  };
  for (const pattern of date_patterns) take("date", pattern.re, pattern.value);
  // 판정 낱말 (Negative·음성·Not detected·적합 등) — 판정은 보통 표 칸이나 '결과: 음성'처럼 짧은 값으로 쓴다.
  // 긴 문장 속 낱말은 prose 표시를 단다: 번역에서 표현이 바뀌기 쉬워 개수로 엄격히 맞추지 않고, 판정이 뒤바뀐 경우(음성 → 양성)만 경고한다
  const long_parts = prose_ranges(masked);
  // 판정 낱말을 지우기 전 글 (판정을 지워서 'Négatif / 25 g' 칸이 '/ 25 g'만 남은 것을 단위 칸으로 잘못 보지 않게)
  const before_judgment = masked;
  const in_prose = (index: number) => long_parts.some(([start, end]) => index >= start && index < end);
  // 검출의 명사꼴 (detection of, la détection de). 용도(for the detection of)는 purpose_re로 이미 지웠다. 뜻은 앞뒤 말로 정한다:
  // - 일이 일어난 뒤를 말하면 검출: following·upon·after·on·due to (the) detection of / confirmed·reported·revealed the detection of /
  //   Detection of Salmonella was confirmed. 부정이 걸리면(did not confirm the detection of, … was not confirmed) 단정할 수 없어 직접 확인
  // - 능력·가능을 말하면(allows·enables·permits the detection of) 판정이 아님
  // - 관사 없이 칸·문장 첫머리(시험명 'Detection of Salmonella spp.')는 판정이 아님
  // - 그 밖의 'the detection of'는 단정할 수 없어 직접 확인
  for (const m of masked.matchAll(noun_detection_re)) {
    const at = m.index;
    const word_end = at + m[1].length + (m[0].length - m[0].trimStart().length);
    const start = at + (m[0].length - m[0].trimStart().length);
    const pre = masked.slice(Math.max(0, start - 60), start);
    const post = masked.slice(start, start + 90);
    let state: "detected" | "unsure" | "skip" = "skip";
    let negative_hint = false;
    if (/(?<!\p{L})(?:upon|following|after|on|due\s+to|because\s+of|owing\s+to|despite|in\s+spite\s+of|suite\s+à|après|lors\s+de|malgré)\s+(?:the\s+|la\s+|l['’]\s*)?$/iu.test(pre)) state = "detected";
    else if (/(?<!\p{L})(?:confirm(?:s|ed)?|report(?:s|ed)?|reveal(?:s|ed)?|show(?:s|ed|n)?|indicat(?:es|ed)|demonstrat(?:es|ed)|verif(?:y|ies|ied)|record(?:s|ed)?|not(?:es|ed)|observ(?:es|ed)|identif(?:y|ies|ied)|confirmé|rapporté|signalé|observé|constaté|révélé|montré)\s+(?:the\s+|la\s+|l['’]\s*)?$/iu.test(pre)) {
      state = "detected";
      negative_hint = /(?<!\p{L})(?:not|never|n['’]|pas|non)(?!\p{L})/iu.test(pre.split(/[.;:,]/u).pop() ?? "");
    } else if (/^\S+\s+(?:of|de)\s+[^.;:\n\t]{1,40}?\s+(?:was|were|has\s+been|had\s+been|a\s+été|ont\s+été)\s+(?:not\s+|pas\s+)?(?:confirm|report|verif|observ|record|not|identif|confirmé|rapporté|observé|constaté)/iu.test(post)) {
      state = "detected";
      negative_hint = /^\S+\s+(?:of|de)\s+[^.;:\n\t]{1,40}?\s+(?:was|were|has\s+been|had\s+been|a\s+été|ont\s+été)\s+(?:not|pas)(?!\p{L})/iu.test(post) || /n['’]\s*(?:a|ont)\s+pas/iu.test(post);
    } else if (/(?<!\p{L})(?:allows?|enables?|permits?|provides?|improves?|facilitates?|for|in|of|permet|permettent|pour)\s+(?:the\s+|la\s+|l['’]\s*)?$/iu.test(pre)) state = "skip";
    else if (/(?<!\p{L})(?:the|la|l['’])\s*$/iu.test(pre)) state = "unsure";
    if (state === "skip") {
      // 시험명(관사 없이 칸·줄 첫머리): 판정은 아니지만 번역 '살모넬라 검출'의 '검출'과 짝지을 수 있게 남긴다
      if (/(?:^|[\n\t|])\s*$/u.test(pre)) out.push({ kind: "result", value: "검출", index: start, end: word_end, optional: true });
      continue;
    }
    const neg = negated(masked, start, word_end, "검출");
    const unsure = state === "unsure" || negative_hint || neg !== false;
    out.push({ kind: "result", value: "검출", index: start, end: word_end, ...(in_prose(start) ? { prose: true } : {}), ...(unsure ? { unsure: true as const } : {}) });
    masked = masked.slice(0, start) + " ".repeat(word_end - start) + masked.slice(word_end);
  }
  for (const item of qualitative) {
    const kind: TokenKind = item.value === "검출한계" ? "detection" : "result";
    const re = new RegExp(item.re.source, item.re.flags);
    for (let m = re.exec(masked); m; m = re.exec(masked)) {
      if (!m[0]) {
        re.lastIndex += 1;
        continue;
      }
      const prose = in_prose(m.index);
      if (prose && ambiguous_in_prose.test(m[0].trim())) continue;
      let value = item.value === "검출한계" ? "LOD" : item.value;
      let unsure = false;
      // 'No … was detected'꼴로 잡은 불검출이 쉼표·and를 넘었으면 부정이 판정 낱말까지 닿는지 다시 본다
      // (No growth was observed on the control plate, and Salmonella was detected: No는 대조 배지에만 해당 → 뒤의 detected는 아래 '검출'로 다시 읽는다)
      const no_lead = item.value === "불검출" ? /^no\s+/iu.exec(m[0]) : null;
      if (no_lead) {
        const middle = m[0].slice(no_lead[0].length).replace(/\S+$/u, "");
        const lead_text = masked.slice(Math.max(0, m.index - 100), m.index);
        let lead_cut = 0;
        for (const cut of clause_cuts(lead_text)) lead_cut = cut.index + cut[0].length;
        const reach = negation_reaches(middle, "list", lead_text.slice(lead_cut));
        if (!reach) {
          re.lastIndex = m.index + no_lead[0].length;
          // 'found'는 아래 '검출' 낱말 목록에 없으므로 여기서 검출로 남긴다 (…, but Salmonella was found → 검출)
          const last = /(\S+)$/u.exec(m[0]);
          if (last && /^found$/iu.test(last[1])) {
            const at = m.index + m[0].length - last[1].length;
            out.push({ kind, value: "검출", index: at, end: at + last[1].length, ...(in_prose(at) ? { prose: true } : {}) });
            masked = masked.slice(0, at) + " ".repeat(last[1].length) + masked.slice(at + last[1].length);
          }
          continue;
        }
        unsure = reach === "unsure";
      }
      // 목록에 없는 부정문 (could not be detected, n'a pu être détectée, 검출되지 못했다, 적합치 않음)
      if (value === "검출" || value === "적합") {
        const neg = negated(masked, m.index, m.index + m[0].length, value);
        if (neg) value = value === "검출" ? "불검출" : "부적합";
        unsure = neg === "unsure";
      }
      const asserted = value === "검출" && asserts_detection(masked, m.index, m.index + m[0].length);
      out.push({ kind, value, index: m.index, end: m.index + m[0].length, ...(prose ? { prose: true } : {}), ...(unsure ? { unsure: true as const } : {}), ...(asserted ? { asserted: true as const } : {}) });
      masked = masked.slice(0, m.index) + " ".repeat(m[0].length) + masked.slice(m.index + m[0].length);
    }
  }
  // 단위만 따로 쓴 칸 (시험명 | 단위 | 결과 표의 g·mg·mg/kg·%·/25 g)
  // 판정 낱말을 지워 생긴 빈칸까지 칸으로 치면 원문이 탭(엑셀)인지 빈칸(PDF)인지에 따라 25 g을 '/25g' 한 덩어리 또는 25 + g로 다르게 읽는다
  take("unit", new RegExp(unit_cell_re.source, unit_cell_re.flags), (m) => (before_judgment.slice(m.index, m.index + m[0].length) === m[0] ? m[1].replace(/\s/g, "").replace("μ", "µ").replace("℃", "°C") : null));
  take("unit", new RegExp(unit_re.source, unit_re.flags), (m) => m[0].replace(/\s/g, "").replace("μ", "µ").replace("℃", "°C"));
  // 코드·LOT 안의 숫자(CT2611-03의 2611, 03)는 코드로만 대조한다 (같은 불일치가 수치로 한 번 더 잡히지 않게)
  // 지수 표기 '2.3x10^2'의 '3x10'은 코드가 아니라 숫자다: 띄어 쓴 '2.3 x 10^2'와 같게 읽는다 (2026-12-11 무작위 시험)
  const exponent_at = (m: RegExpExecArray) => /^\d+[xX]10$/.test(m[0]) && /^(?:\^|[⁰¹²³⁴⁵⁶⁷⁸⁹⁻])/u.test(m.input.slice(m.index + m[0].length));
  take("code", new RegExp(code_re.source, code_re.flags), (m) => (is_code(m[0]) && !exponent_at(m) ? m[0] : null));
  take("comparator", new RegExp(comparator_re.source, comparator_re.flags), (m) => normalize_comparator(m[0]), false);
  // 낱말 비교 표현 (긴 문장 속 낱말은 판정과 같이 prose 표시)
  for (let re = new RegExp(prefix_word_re.source, prefix_word_re.flags), m = re.exec(masked); m; m = re.exec(masked)) {
    const value = prefix_phrases.find((phrase) => phrase.re.test(m[1] ?? m[2]))?.value;
    if (!value) continue;
    // 베트남어 trên: 앞에 값(숫자+단위)이 있으면 '~당'이라 부등호가 아니다. 단위를 지우기 전의 글(before_judgment)에서 본다
    if (/^tr[êe]n$/iu.test(m[1] ?? "") && /\d\s?[\p{L}µμ%/]{1,8}\s+$/u.test(before_judgment.slice(0, m.index))) continue;
    out.push({ kind: "comparator", value, index: m.index, word: true as const, ...(in_prose(m.index) ? { prose: true } : {}) });
    masked = masked.slice(0, m.index) + " ".repeat(m[0].length) + masked.slice(m.index + m[0].length);
  }
  postfix_re_loop: for (let re = new RegExp(postfix_word_re.source, postfix_word_re.flags), m = re.exec(masked); m; m = re.exec(masked)) {
    const prose = in_prose(m.index);
    // 바로 앞(사이에 단위·빈칸만)에 숫자가 있어야 비교 표현이다. 그 숫자 앞에 둔 것으로 쳐서 '≤ 0.2'와 '0.2 이하'의 순서가 같아지게 한다
    let at = m.index - 1;
    while (at >= 0 && (masked.charCodeAt(at) === 32 || masked.charCodeAt(at) === 160)) at -= 1; // 빈칸만 건너뜀 (줄·칸은 넘지 않음)
    // 중국어·일본어는 숫자와 以上 사이에 세는 말(3个以上, 5件以上)이 올 수 있다
    if (m[2] && at > 0 && /[个個项項件批次份株名人]/u.test(masked[at])) at -= 1;
    // 단위 목록에 없는 짧은 단위 낱말(35 Brix 이상, 20 ppb 이하)은 건너뛴다: 숫자 + 낱말 하나(로마자 8자까지) + 비교 낱말
    if (at > 0 && /[A-Za-z°]/.test(masked[at])) {
      let back = at;
      while (back > 0 && at - back < 8 && /[A-Za-z°]/.test(masked[back])) back -= 1;
      while (back > 0 && (masked.charCodeAt(back) === 32 || masked.charCodeAt(back) === 160)) back -= 1;
      if (/\d/.test(masked[back])) at = back;
    }
    if (at < 0 || !/\d/.test(masked[at])) continue postfix_re_loop;
    while (at > 0 && /[\d.,]/.test(masked[at - 1])) at -= 1;
    if (at > 0 && /[-−]/.test(masked[at - 1])) at -= 1;
    const value = postfix_phrases.find((phrase) => phrase.re.test(m[1] ?? m[2]))?.value;
    if (!value) continue;
    out.push({ kind: "comparator", value, index: at, word: true as const, ...(prose ? { prose: true } : {}) });
    masked = masked.slice(0, m.index) + " ".repeat(m[0].length) + masked.slice(m.index + m[0].length);
  }
  take("detection", new RegExp(detection_re.source, detection_re.flags), (m) => m[0].toUpperCase().replace(/^N\.D$/, "N.D."));
  // 위첨자 지수(1.0×10³, 10⁻²)도 숫자로 본다: 10³ → 10⁴가 경고 없이 지나가지 않게. 10^3과 같은 값(10, 3)으로 읽는다
  take("number", /⁻?[⁰¹²³⁴⁵⁶⁷⁸⁹]+/g, (m) => [...m[0]].map((char) => (char === "⁻" ? "-" : String("⁰¹²³⁴⁵⁶⁷⁸⁹".indexOf(char)))).join(""));
  // 숫자는 지우지 않고 읽는다: 지우면 범위의 다음 숫자(962-1489의 1489) 앞 '-'가 빈칸 뒤에 있는 것으로 보여 음수로 읽혔다 (2026-12-11 무작위 시험)
  take("number", new RegExp(number_re.source, number_re.flags), (m) => m[0].replace("−", "-"), false);
  return out.filter((token) => with_prose || !token.prose).sort((a, b) => a.index - b.index);
}

/**
 * 긴 문장 속 판정·비교 낱말(prose)을 짧은 값 대조 결과에 더한다.
 * missing·extra: 짧은 값끼리 비교해 남은 값(원문에만·번역에만), source_prose·target_prose: 양쪽 긴 문장 속 낱말.
 * ① 한쪽은 짧은 값('결과: 음성'), 다른 쪽은 긴 문장 속 같은 값이면 같은 것으로 본다 (번역에서 문장 길이가 달라진 경우)
 * ② 남은 긴 문장 낱말은 '뒤바뀐' 경우만 경고한다: 같은 종류에서 원문에만 있는 값과 번역에만 있는 값이 함께 있을 때 (음성 → 양성, 이하 → 초과).
 *    한쪽에만 있는 낱말(번역에서 표현을 바꿔 낱말이 사라짐, '적합한 조건'처럼 판정이 아닌 낱말)만으로는 경고하지 않는다
 * with_prose_diff: false면 ②를 하지 않는다 (원본 일부 쪽을 글자로 읽지 못해 번역에만 있는 값을 볼 수 없을 때)
 */
function settle_prose<T extends { kind: TokenKind; value: string }>(missing: T[], extra: T[], source_prose: T[], target_prose: T[], with_prose_diff = true) {
  const out_missing = [...missing];
  const out_extra = [...extra];
  // 양쪽 긴 문장에 함께 있는 낱말은 서로 짝이다. 남은 낱말로만 ①을 한다:
  // 원문 문장 속 '불검출'과 짝인 번역 문장 속 '불검출'이 빈 결과 칸의 '불검출'을 대신 채운 것으로 보면 빠진 값을 놓친다
  const paired = bag_diff(source_prose, target_prose);
  const left_source = [...paired.only_a];
  const left_target = [...paired.only_b];
  const cancel = (list: T[], pool: T[]) => {
    for (let i = list.length - 1; i >= 0; i -= 1) {
      const j = pool.findIndex((item) => item.kind === list[i].kind && item.value === list[i].value);
      if (j === -1) continue;
      list.splice(i, 1);
      pool.splice(j, 1);
    }
  };
  cancel(out_extra, left_source);
  cancel(out_missing, left_target);
  if (!with_prose_diff) return { missing: out_missing, extra: out_extra };
  const { only_a, only_b } = bag_diff(left_source, left_target);
  for (const kind of new Set([...only_a, ...only_b].map((item) => item.kind))) {
    const prose_missing = only_a.filter((item) => item.kind === kind);
    const prose_extra = only_b.filter((item) => item.kind === kind);
    const any_missing = prose_missing.length > 0 || out_missing.some((item) => item.kind === kind);
    const any_extra = prose_extra.length > 0 || out_extra.some((item) => item.kind === kind);
    if (prose_missing.length && any_extra) out_missing.push(...prose_missing);
    if (prose_extra.length && any_missing) out_extra.push(...prose_extra);
  }
  return { missing: out_missing, extra: out_extra };
}

/**
 * 두 값 목록을 개수로 맞춰 보고(순서 무관) 짝을 찾지 못한 값을 원래 순서대로 돌려준다.
 * same_place가 있으면 같은 자리(같은 줄)끼리 먼저 짝짓는다: 남은 값이 어느 줄의 것인지 맞게 남도록
 */
function bag_diff<T extends { kind: TokenKind; value: string }>(a: T[], b: T[], same_place?: (x: T, y: T) => boolean) {
  const used_a = new Set<number>();
  const used_b = new Set<number>();
  const match = (strict: boolean) =>
    a.forEach((x, i) => {
      if (used_a.has(i)) return;
      const j = b.findIndex((y, k) => !used_b.has(k) && y.kind === x.kind && y.value === x.value && (!strict || same_place!(x, y)));
      if (j === -1) return;
      used_a.add(i);
      used_b.add(j);
    });
  if (same_place) match(true);
  match(false);
  return { only_a: a.filter((_, i) => !used_a.has(i)), only_b: b.filter((_, i) => !used_b.has(i)) };
}

/** key: 같은 불일치인지 가리는 값 ('이 경고 무시'에 쓴다). missing: 원문에만 있음, extra: 번역문에만 있음 */
/** fixes: 고칠 곳을 "번역의 글자 → 원문대로 고친 글자"로 (예: "241 → 24", "Sauce1 → Sauce", "(빠짐) → ≤") */
// 괄호 짝 대조(닫는 ']'가 빠짐)는 뺐다 (2026-12-09 담당자 요청): AI가 만들 일이 거의 없고 값이 틀리는 것도 아니며,
// 사람이 지우다 빠뜨린 것은 '내가 고친 곳'(처음 번역과 다름)이 잡는다

/**
 * 원문 그대로 옮겨야 하는 이름(주소·지명·회사명의 붙임표 낱말: Sample-ro, Suwon-si, Gyeonggi-do)이 번역에서 한두 글자만 다른지.
 * 번역에 원문 낱말이 그대로 없고, 원문에 없는 비슷한 낱말(글자 1~2개 차이)이 있으면 '번역 낱말 → 원문 낱말'.
 * 붙임표가 없는 낱말은 번역어가 원문과 비슷한 경우(Certificate → Certificat)가 많아 보지 않는다
 */
const name_word_re = /(?<![\p{L}\p{N}])\p{Script=Latin}+(?:['’-]\p{Script=Latin}+)+(?![\p{L}\p{N}])/gu;
function edit_distance(a: string, b: string) {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i += 1) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const keep = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = keep;
    }
  }
  return row[b.length];
}
function name_fixes(source: string, target: string) {
  const out: string[] = [];
  const words = (text: string) => (text.match(new RegExp(name_word_re.source, "gu")) ?? []).filter((word) => /-/.test(word));
  const target_words = (target.match(/[\p{L}\p{N}'’-]+/gu) ?? []);
  const lower = (value: string) => value.toLowerCase();
  const source_lower = lower(source);
  const target_lower = target_words.map(lower);
  const used = new Set<number>();
  for (const word of new Set(words(source))) {
    const w = lower(word);
    if (w.replace(/[^\p{L}]/gu, "").length < 4 || target_lower.includes(w)) continue;
    const limit = w.length >= 9 ? 2 : 1;
    const k = target_lower.findIndex((v, i) => !used.has(i) && v !== w && !source_lower.includes(v) && Math.abs(v.length - w.length) <= limit && edit_distance(v, w) <= limit);
    if (k === -1) continue;
    used.add(k);
    out.push(`${target_words[k]} → ${word}`);
  }
  // 붙임표 없는 로마자 낱말(제품명 등)의 한 글자 차이 비교는 뺐다 (2026-12-09 담당자 요청): 제품명인지 가릴 기준이 없어
  // 맞는 번역(Odour → Odeur)을 오타로 잡았다. 사람이 고친 오타는 '내가 고친 곳'이 잡는다
  return out;
}

/** pair_check: 한 칸에 여러 시험의 판정이 있는데 어느 판정이 어느 시험의 것인지 자동으로 정할 수 없음 → 직접 확인 */
export type VerifyIssue = { kind: TokenKind | "unclear" | "empty" | "pair_check" | "name" | "edited" | "script"; message: string; key: string; /** 처음 번역에서는 없던 값 경고: 내가 고쳐서 생긴 것 (화면에서 주황으로) */ mine?: boolean; missing?: string[]; extra?: string[]; fixes?: string[]; base?: "ai" | "saved"; /** 기준 글(처음·저장된 번역)이 원문과 값이 맞는지 — 맞으면 낱말 고침으로 값 고침을 대신 보일 수 있다 */ base_ok?: boolean; /** 낱말 목록으로 읽은 것(판정 낱말·낱말 비교 표현·시험명과 결과의 짝)이 원문과 다름: 프로그램이 잘못 읽었을 수 있어 빨강 '고칠 곳'이 아니라 주황 '직접 확인' (2026-12-09 담당자 요청) */ soft?: boolean };

/** 글에 낱말로 쓴 비교 표현(이하·max·trên)이 있는지 */
// 숫자에 붙지 않아 비교 표현으로 읽지 못한 낱말(35 Brix 이상)도 낱말로 친다: 맞은편의 기호(≥ 35)가 '원문에 없는 기호'로 빨갛게 뜨지 않게
const has_word_comparator = (...texts: string[]) =>
  texts.some((text) => ordered_tokens(text, true).some((token) => token.kind === "comparator" && token.word) || new RegExp(postfix_word_re.source, postfix_word_re.flags).test(text) || new RegExp(prefix_word_re.source, prefix_word_re.flags).test(text));
/** 비교 기호 글자 (이 글자가 줄에 없으면 그 줄의 비교 표현은 낱말에서 읽은 것) */
const comparator_symbol_re = /[<>≤≥≦≧±＜＞]/u;
/**
 * 낱말로 읽은 비교 표현의 고침 가운데 방향이 반대인 것만 ('≥ → ≤', '> 3 → < 3'). 한쪽에서만 읽힌 것('(빠짐) → ≤')은 낱말 목록에 없는
 * 표현을 못 읽은 경우가 많아 알리지 않는다 (2026-12-09 담당자 요청 — 맞는 번역에 뜨는 주황의 대부분이 여기서 나왔음)
 */
const comparator_way = (side: string) => {
  const up = /[≤<≦＜]/u.test(side);
  const down = /[≥>≧＞]/u.test(side);
  return up === down ? null : up ? "up" : "down";
};
const reversed_comparator = (fix: string) => {
  const cut = fix.lastIndexOf(" → ");
  if (cut < 0) return false;
  const now = comparator_way(fix.slice(0, cut));
  const right = comparator_way(fix.slice(cut + 3));
  return now !== null && right !== null && now !== right;
};

/** 번역에만 있는 값(예: 오타로 붙은 Sauce1)을 원문의 비슷한 낱말(Sauce)로 짐작한다. 숫자를 뗀 모양이 같거나 앞부분이 겹치는 가장 긴 낱말 */
export function guess_from_source(value: string, source: string) {
  const bare = value.toLowerCase().replace(/\d+/g, "");
  if (bare.length < 2) return null;
  const words = source.match(/[\p{L}\p{N}][\p{L}\p{N}-]*/gu) ?? [];
  const hits = words.filter((word) => word.length >= 2 && word.toLowerCase() !== value.toLowerCase() && (word.toLowerCase().replace(/\d+/g, "") === bare || value.toLowerCase().startsWith(word.toLowerCase())));
  return hits.sort((a, b) => b.length - a.length)[0] ?? null;
}

/**
 * 고칠 곳 목록: 같은 자리(place가 같은 값)에서 바뀐 값만 짝지어 '번역 → 원문'으로 쓴다.
 * 자리가 다르면 짝짓지 않는다 — 포장 수량의 24가 빠지고 보관 방법에 241이 생기면 '241 → 24'(한 곳)가 아니라
 * '(빠짐) → 24'(포장 수량)와 '241 → (지우기)'(보관 방법) 두 곳. 원문에 없는 값은 원문의 비슷한 낱말로(없으면 지우기)
 */
function fixes_of<T extends { value: string }>(missing: T[], extra: T[], source: string, place: (item: T, side: "source" | "target") => string | null) {
  const out: { text: string; item: T; side: "source" | "target" }[] = [];
  const used = new Set<number>();
  for (const item of extra) {
    const at = place(item, "target");
    const i = at === null ? -1 : missing.findIndex((other, k) => !used.has(k) && place(other, "source") === at);
    if (i !== -1) {
      used.add(i);
      out.push({ text: `${item.value} → ${missing[i].value}`, item, side: "target" });
    } else out.push({ text: `${item.value} → ${guess_from_source(item.value, source) ?? "(지우기)"}`, item, side: "target" });
  }
  missing.forEach((item, k) => {
    if (!used.has(k)) out.push({ text: `(빠짐) → ${item.value}`, item, side: "source" });
  });
  return out;
}

const line_no = (text: string, index: number) => (text.slice(0, index).match(/\n/g) ?? []).length;

/**
 * 부정어가 어디까지인지 가릴 수 없는 판정(unsure)은 값으로 대조하지 않는다: 그 판정과 맞은편의 검출·불검출 하나를 함께 빼고 직접 확인으로 돌린다.
 * 원문이 '검출'로 읽혀도 '불검출'로 읽혀도 번역이 틀렸다고 단정할 수 없기 때문 (No growth on the control plate and Salmonella was detected)
 */
function set_aside_unsure(source: Token[], target: Token[], same_place?: (source_token: Token, target_token: Token) => boolean) {
  const dropped = new Set<Token>();
  // reason test_name: 시험명(Detection of …)을 결과로 단정한 번역 / 그 밖은 부정어 범위
  const unsure: { token: Token; side: "source" | "target"; reason?: "test_name" }[] = [];
  const detection_values = new Set(["검출", "불검출"]);
  // 맞은편 짝은 같은 자리(문단·표 행)에서만 고른다: 다른 자리의 판정을 빼면 그 자리의 오류가 가려진다
  const pair = (token: Token, other: Token[], side: "source" | "target") => {
    dropped.add(token);
    unsure.push({ token, side });
    const near = (one: Token) => !same_place || (side === "source" ? same_place(token, one) : same_place(one, token));
    const free = other.filter((one) => !dropped.has(one) && one.kind === "result" && near(one));
    const match = free.find((one) => one.value === token.value) ?? free.find((one) => detection_values.has(one.value));
    if (match) dropped.add(match);
  };
  // 시험명 속 '검출'(optional): 맞은편 같은 자리에 '검출'이 있으면 함께 빼고, 없어도 경고하지 않는다.
  // 단, 맞은편 '검출'이 결과를 단정하면(살모넬라가 검출됐다) 시험명을 판정으로 옮긴 것일 수 있어 직접 확인으로 돌린다
  for (const [list, other, side] of [[source, target, "source"], [target, source, "target"]] as const) {
    for (const token of list) {
      if (!token.optional || dropped.has(token)) continue;
      dropped.add(token);
      const near = (one: Token) => !same_place || (side === "source" ? same_place(token, one) : same_place(one, token));
      const match = other.find((one) => !dropped.has(one) && one.kind === "result" && one.value === "검출" && !one.optional && near(one));
      if (!match) continue;
      dropped.add(match);
      if (match.asserted) unsure.push({ token: match, side: side === "source" ? "target" : "source", reason: "test_name" });
    }
  }
  for (const token of source) if (token.unsure && !dropped.has(token)) pair(token, target, "source");
  for (const token of target) if (token.unsure && !dropped.has(token)) pair(token, source, "target");
  return { source: source.filter((token) => !dropped.has(token)), target: target.filter((token) => !dropped.has(token)), unsure };
}

/**
 * 비교 기호(≤·≥·<·>·±, 이하·이상·max·min·최대·최소 등)마다 그 기호가 걸린 숫자(바로 뒤 숫자, '0.2 이하'는 앞 숫자)를 짝지어 원문과 번역을 비교한다.
 * 기호 목록과 숫자 목록이 같은데 짝이 다를 때만 돌려준다: ≥ 3 / ≤ 9 → ≤ 3 / ≥ 9 = ['≤ 3 → ≥ 3', '≥ 9 → ≤ 9'].
 * (목록부터 다르면 기호·숫자 대조가 이미 잡는다)
 */
function comparator_bind_fixes(source: string, target: string) {
  const bound = (text: string) => {
    const tokens = ordered_tokens(text, true);
    const out: string[] = [];
    tokens.forEach((token, k) => {
      if (token.kind !== "comparator") return;
      // 낱말 비교 표현 '0.2 이하'는 숫자 앞 자리에 놓여 있어, 어느 쪽이든 다음 숫자가 그 기호의 숫자다 (사이에 다른 기호가 오면 짝 없음)
      const next = tokens.slice(k + 1).find((item) => item.kind === "number" || item.kind === "comparator");
      if (next?.kind === "number") out.push(`${token.value} ${next.value}`);
    });
    return out;
  };
  const s = bound(source);
  const t = bound(target);
  const bag = (list: string[], part: 0 | 1 | null) => list.map((item) => (part === null ? item : item.split(" ")[part])).sort().join("|");
  if (bag(s, null) === bag(t, null) || bag(s, 0) !== bag(t, 0) || bag(s, 1) !== bag(t, 1)) return [];
  const left = [...s];
  const extra: string[] = [];
  for (const item of t) {
    const at = left.indexOf(item);
    if (at >= 0) left.splice(at, 1);
    else extra.push(item);
  }
  // 번역의 짝마다 같은 숫자의 원문 짝으로 고친다 (≤ 3 → ≥ 3)
  return extra.map((item) => {
    const number = item.split(" ")[1];
    const at = left.findIndex((was) => was.split(" ")[1] === number);
    const fix = at >= 0 ? left.splice(at, 1)[0] : left.shift() ?? "";
    return `${item} → ${fix}`;
  });
}

/**
 * 검출 표기(ND·N.D.·LOD·LOQ·MDL·LOR, 낱말로 쓴 검출한계): 원문·번역 대조에서 빼는 값 (2026-12-12 담당자 결정).
 * 처음에는 ND·N.D.만 뺐으나, 검출한계도 언어마다 줄임말·표현이 달라(프랑스어 LD·LQ, 목록에 없는 언어의 낱말) 번역 언어를 추가하면
 * 맞는 번역에 빨강 '(빠짐) → LOD'·'LOD → (지우기)'가 떴다 → 검출 표기 전체를 뺀다. 판정·검출 표기는 [한국어 뜻]으로 사람이 확인한다. 함께 적힌 숫자·단위는 그대로 본다
 */
const is_nd = (token: Token) => token.kind === "detection";

/** 원문 한 조각과 번역문 한 조각의 수치·단위·기호·LOT·판정이 같은지 */
/**
 * 한 줄에 두 언어로 이어 쓴 원문을 한 번만 옮긴 번역이면, 대조할 원문으로 뒤 토막(앞 토막의 줄 번호 포함)을 돌려준다
 * (2026-12-15 담당자 화면 — '… ISO/IEC 17025/ Method is accredited … ISO/IEC 17025.'은 원문에 17025가 두 번, 번역에 한 번이라 '(빠짐) → 17025',
 * 'Điểm tiếp nhận yêu cầu 1/ Service Office 1: 주소'는 '(빠짐) → 1'). '/ '·' /'(또는 '1/Service'처럼 숫자 뒤 붙은 '/')로 나눈 두 토막이 모두 글이 있는 문장이고, 앞 토막의 값(숫자·단위·코드 등)이
 * 모두 뒤 토막에도 있으며, 번역의 값이 뒤 토막과 똑같을 때만. 원문 전체와 번역의 값이 이미 같으면 그대로 둔다
 */
function twin_line_half(source: string, target: string): string | null {
  if (source.includes("\n")) return null;
  // 줄 앞 번호('4.'·'(*)')는 앞 토막에만 있으므로 빼고 센다
  const lead = /^\s*(?:\(?\d{1,2}[.)]\s*)?(?:\(\*\)\s*)?/u;
  const values = (text: string) => ordered_tokens(text.replace(lead, "")).filter((token) => !is_nd(token)).map((token) => `${token.kind}:${token.value}`).sort();
  const whole = values(target).join("|");
  if (!whole || whole === values(source).join("|")) return null;
  // AI가 원문을 옮겨 적으며 '/'를 마침표로 바꾼 줄('… 17025. Method …', 2026-12-15 담당자 화면)도 나눈다 — 다만 마침표로 나눌 때는
  // 두 토막의 글자 체계가 달라야 한다(부호 붙은 로마자 ↔ 로마자 등). 같은 언어의 두 문장은 병기가 아니다
  for (const match of source.matchAll(/\s*\/\s+|\s+\/\s*|(?<=\p{N})\/(?=\p{Lu}\p{Ll})|(?<=[\p{L}\p{N})])\.\s+(?=\p{Lu}\p{Ll})/gu)) {
    const a = source.slice(0, match.index).trim();
    const b = source.slice(match.index + match[0].length).trim();
    if (match[0].trim() === "." && letter_kinds(a.replace(lead, "")) === letter_kinds(b)) continue;
    // 두 토막 모두 글(낱말)이 있는 문장일 때만 ('5 / 5' 같은 값 나눔은 아님)
    if (!/\p{L}{2}/u.test(a.replace(lead, "")) || !/\p{L}{2}/u.test(b) || values(b).join("|") !== whole) continue;
    const rest = [...values(b)];
    const inside = values(a).every((value) => {
      const at = rest.indexOf(value);
      if (at < 0) return false;
      rest.splice(at, 1);
      return true;
    });
    if (inside) return `${a.match(lead)?.[0] ?? ""}${b}`;
  }
  return null;
}

export function verify_pair(source: string, target: string, ignored: string[] = []): VerifyIssue[] {
  if (!source.trim()) return [];
  const half = twin_line_half(source, target);
  if (half) return verify_pair(half, target, ignored);
  // 빈 번역은 [이 경고 무시]로 숨길 수 있다 (원래 비워 두는 칸, 2026-12-08)
  if (!target.trim()) return ignored.includes("empty") ? [] : [{ kind: "empty", message: "번역 미입력", key: "empty" }];
  const issues: VerifyIssue[] = [];
  if (target.includes(unclear_mark) || source.includes(unclear_mark)) issues.push({ kind: "unclear", message: "원문 확인 필요 표시가 있습니다", key: "unclear" });
  const aside = set_aside_unsure(ordered_tokens(source, true), ordered_tokens(target, true));
  // 불검출 기호(ND·N.D.)는 원문과 번역을 대조하지 않는다 (2026-12-12 담당자 결정). 나라마다 줄임말이 달라(베트남어 KPH 등) 맞는 번역인지
  // 다른 시험에 붙은 것인지 규칙으로 가릴 수 없었고(PR #61 재검토에서 순서·구분 기호·원소 기호 사례가 이어짐), 언어가 늘수록 더 헷갈린다.
  // 양쪽에서 모두 빼고 본다 — 불검출 표기가 맞는지는 검수자가 원본과 대조한다. LOD·LOQ 같은 다른 검출 표기와 숫자·단위는 그대로 본다
  const s_all = aside.source.filter((token) => !is_nd(token));
  const t_all = aside.target.filter((token) => !is_nd(token));
  // 시험명을 결과로 옮긴 것만이면 '시험명 직접 확인', 그 밖은 '부정 범위 직접 확인'
  const name_only = aside.unsure.length > 0 && aside.unsure.every((item) => item.reason === "test_name");
  if (aside.unsure.length) issues.push({ kind: "pair_check", message: name_only ? "시험명 직접 확인" : "부정 범위 직접 확인", key: `${name_only ? "name_check" : "neg_check"}:${aside.unsure.map((item) => `${item.side}:${item.token.value}`).join(",")}` });
  // 여러 줄 문단: 원문·번역의 줄 수가 같으면 n번째 줄끼리 같은 자리로 본다 (다르면 문단 전체를 한 자리로)
  const by_line = source.split("\n").length === target.split("\n").length && source.includes("\n");
  const place = (token: Token, side: "source" | "target") => (by_line ? String(line_no(side === "source" ? source : target, token.index)) : "all");
  for (const kind of Object.keys(kind_label) as TokenKind[]) {
    const s = s_all.filter((token) => token.kind === kind);
    const t = t_all.filter((token) => token.kind === kind);
    const short = bag_diff(
      s.filter((token) => !token.prose),
      t.filter((token) => !token.prose),
      by_line ? (x, y) => place(x, "source") === place(y, "target") : undefined,
    );
    const settled = settle_prose(short.only_a, short.only_b, s.filter((token) => token.prose), t.filter((token) => token.prose));
    if (!settled.missing.length && !settled.extra.length) continue;
    // 빠진 값은 원문에 처음 나온 순서로 묶어 둔다 (같은 경고인지 가리는 key가 이전과 같게)
    const first = (value: string) => s.findIndex((token) => token.value === value);
    const missing = [...settled.missing].sort((a, b) => first(a.value) - first(b.value)).map((token) => token.value);
    const extra = settled.extra.map((token) => token.value);
    // 이용자에게는 '고칠 글자 → 고친 글자'로 보여 준다 (241 → 24, Sauce1 → Sauce, (빠짐) → ≤, 양성 → 음성)
    const fixes = fixes_of(settled.missing, settled.extra, source, place).map((fix) => fix.text);
    // 판정 낱말과 낱말로 읽은 비교 표현은 낱말 목록에 기댄다 → soft(주황). 양쪽 모두 기호면 글자가 다른 것이라 빨강
    const soft = kind === "result" || (kind === "comparator" && ([...settled.missing, ...settled.extra].some((token) => token.word) || has_word_comparator(source, target)));
    // 낱말로 읽은 비교 표현은 방향이 반대인 것만 알린다
    const shown = soft && kind === "comparator" ? fixes.filter(reversed_comparator) : fixes;
    if (!shown.length) continue;
    issues.push({ kind, message: `원문과 다름 — ${shown.join(", ")}`, key: `${kind}:${missing.join(",")}|${extra.join(",")}`, missing, extra, fixes: shown, ...(soft ? { soft: true } : {}) });
  }
  // 원문에 쓰인 비교 기호 글자가 번역에서 빠졌거나 다른 기호로 바뀜 (2026-12-15 — 같은 줄에 '미만'·'이하' 같은 비교 낱말이 함께 있으면
  // 위 대조가 낱말 기준(주황)으로 보아, 꺼져 있는 주황과 함께 숨겨져 '< 10'이 '> 10'이 되어도 알리지 않았음). 기호는 번역하지 않고 그대로
  // 옮기는 것이므로 낱말과 상관없이 빨강. 번역에만 더 있는 기호는 낱말을 기호로 옮긴 것일 수 있어 여기서는 보지 않는다
  if (!issues.some((issue) => issue.kind === "comparator" && !issue.soft)) {
    const one = (ch: string) => ({ "≦": "≤", "≧": "≥", "＜": "<", "＞": ">" })[ch] ?? ch;
    const count = (text: string) => {
      const out = new Map<string, number>();
      for (const ch of text.match(/[<>≤≥≦≧±＜＞]/gu) ?? []) out.set(one(ch), (out.get(one(ch)) ?? 0) + 1);
      return out;
    };
    const s_count = count(source);
    const t_count = count(target);
    const surplus = [...t_count].flatMap(([ch, n]) => Array.from({ length: Math.max(0, n - (s_count.get(ch) ?? 0)) }, () => ch));
    const lost = [...s_count].flatMap(([ch, n]) => Array.from({ length: Math.max(0, n - (t_count.get(ch) ?? 0)) }, () => ch));
    // 번역에 비교 낱말이 원문보다 많으면 빠진 기호를 낱말로 옮긴 것일 수 있다('≤ 5 mg/kg' → '5 mg/kg 이하') — 위 낱말 대조에 맡긴다
    const words = (text: string) => (text.match(new RegExp(postfix_word_re.source, postfix_word_re.flags)) ?? []).length + (text.match(new RegExp(prefix_word_re.source, prefix_word_re.flags)) ?? []).length;
    if (lost.length && words(target) <= words(source)) {
      const fixes = lost.map((ch, i) => `${surplus[i] ?? "(빠짐)"} → ${ch}`);
      for (let i = issues.length - 1; i >= 0; i--) if (issues[i]!.kind === "comparator") issues.splice(i, 1);
      issues.push({ kind: "comparator", message: `원문과 다름 — ${fixes.join(", ")}`, key: `comparator_symbol:${lost.join(",")}|${surplus.slice(0, lost.length).join(",")}`, missing: lost, extra: surplus.slice(0, lost.length), fixes });
    }
  }
  // 판정 개수가 같아도 시험끼리 판정이 서로 바뀌었는지 (살모넬라 음성·리스테리아 양성 → 살모넬라 양성·리스테리아 음성).
  // 개수가 달라 이미 경고했으면 더하지 않는다
  if (!issues.some((issue) => issue.kind === "result")) {
    const pair = pair_check(source, target);
    const judged = (text: string) => ordered_tokens(text, true).filter((token) => token.kind === "result").map((token) => token.value).join(",");
    if (pair.state === "mismatch") issues.push({ kind: "result", message: `시험별 판정이 원문과 다름 — ${pair.fixes.join(", ")}`, key: `pair:${pair.fixes.join(",")}`, fixes: pair.fixes, soft: true });
    else if (pair.state === "check") issues.push({ kind: "pair_check", message: "시험별 판정 직접 확인", key: `pair_check:${judged(source)}|${judged(target)}` });
  }
  // 비교 기호가 붙은 숫자가 바뀜 (≥ 3 / ≤ 9 → ≤ 3 / ≥ 9, 최소 3 → 최대 3): 기호·숫자 목록은 같아도 범위가 뒤집힘 (PR #22 9차 리뷰)
  if (!issues.some((issue) => issue.kind === "comparator" || issue.kind === "number")) {
    const worded = has_word_comparator(source, target);
    const bound = comparator_bind_fixes(source, target).filter((fix) => !worded || reversed_comparator(fix));
    if (bound.length) issues.push({ kind: "comparator", message: `원문과 다름 — ${bound.join(", ")}`, key: `comparator_bind:${bound.join(",")}`, fixes: bound, ...(worded ? { soft: true } : {}) });
  }
  // 원문 그대로 둘 이름·주소 (100, Sample-ro → 100, Samle-ro)
  const names = name_fixes(source, target);
  if (names.length) issues.push({ kind: "name", message: `원문과 다름 — ${names.join(", ")}`, key: `name:${names.join(",")}`, fixes: names });
  // 같은 글자 반복(sauceeeeeeee) 대조는 뺐다 (2026-12-09 담당자 요청): AI가 만들 일이 거의 없고,
  // 사람이 키를 길게 눌러 생긴 것은 '내가 고친 곳'(처음 번역과 다름)이 이미 잡는다
  return issues.filter((issue) => !ignored.includes(issue.key) && (word_checks_enabled || (!issue.soft && issue.kind !== "pair_check")));
}

/** 경고 종류별 제목 ([자세히]의 제목). 무엇이 다른지는 원문·번역문·빠진 값·없는 값으로 보여 주므로 긴 설명은 두지 않는다 */
export const issue_help: Record<Exclude<VerifyIssue["kind"], "empty">, { title: string }> = {
  number: { title: "숫자가 원문과 다름" },
  unit: { title: "단위가 원문과 다름" },
  comparator: { title: "비교 기호(≤·이하 등)가 원문과 다름" },
  detection: { title: "검출 표기(N.D. 등)가 원문과 다름" },
  result: { title: "판정(음성·적합 등)이 원문과 다름" },
  date: { title: "날짜가 원문과 다름" },
  code: { title: "코드·번호(LOT 등)가 원문과 다름" },
  unclear: { title: "AI가 못 읽은 곳 ([원문 확인 필요])" },
  pair_check: { title: "시험별 판정 직접 확인" },
  name: { title: "원문 그대로 둘 이름·주소가 다름" },
  edited: { title: "처음 번역과 다름" },
  script: { title: "번역 언어가 아닌 글자 (한자·한글 등)" },
};

export const cell_key = (block_id: string, row: number, cell: number) => `${block_id}:${row}:${cell}`;


export const token_kind_label = kind_label;


// ---------------- 시험명 ↔ 결과 짝 확인 ----------------
// 같은 값이 같은 순서로 있어도, 시험명과 결과의 짝이 바뀌면(납 5·카드뮴 2 → 카드뮴 5·납 2) 결과가 틀린다.
// 원문 줄(시험명 + 결과)마다 번역본에서 같은 결과를 가진 줄을 찾아, 시험명이 같은 시험인지 본다.
// - 자주 쓰는 시험 항목은 언어별 이름을 묶어 같은 시험인지 판정한다 (납 = Lead = Plomb = (Pb))
// - 원소기호·약어처럼 번역해도 그대로인 표시가 있으면 그것으로 판정한다
// - 판정할 수 없으면 '일치'로 보지 않고 '직접 확인 필요'로 돌려준다
// 긴 이름·좁은 이름을 먼저 둔다 (장출혈성 대장균·대장균군을 대장균으로, 엔테로박터 사카자키를 장내세균과로 다시 세지 않게)
const test_items: { id: string; re: RegExp }[] = [
  { id: "ehec", re: /장출혈성\s?대장균|e\.?\s?coli\s?o157(?::h7)?|\bo157\b|\bstec\b|\behec\b|肠出血性大肠|腸管出血性大腸菌/iu },
  { id: "coliform", re: /대장균군|coliformes?|coliforms?|大肠菌群|大腸菌群|coliformi|koliform|โคลิฟอร์ม/iu },
  { id: "ecoli", re: /대장균|e\.?\s?coli|escherichia|大肠杆菌|大肠埃希氏菌|大腸菌/iu },
  { id: "salmonella", re: /살모넬라|salmonella|沙门氏菌|沙門氏菌|サルモネラ/iu },
  { id: "listeria", re: /리스테리아|listeria|李斯特|リステリア/iu },
  { id: "staph", re: /황색포도상구균|staphylococcus|s\.\s?aureus|金黄色葡萄球菌|黄色ブドウ球菌/iu },
  { id: "cronobacter", re: /크로노박터|엔테로박터\s?사카자키|cronobacter|enterobacter\s+sakazakii|阪崎|クロノバクター/iu },
  { id: "enterobacteriaceae", re: /장내세균과|enterobacteriaceae|ent[ée]robact[ée]ries|肠杆菌科|腸内細菌科/iu },
  { id: "bacillus", re: /바[실]?[루러]스\s?세레우스|bacillus\s+cereus|b\.\s?cereus|蜡样芽孢杆菌|セレウス/iu },
  { id: "clostridium", re: /클로스트리디움(?:\s?퍼프린젠스)?|clostridium|c\.\s?perfringens|产气荚膜梭菌|ウェルシュ菌/iu },
  { id: "campylobacter", re: /캠필로박터|campylobacter|弯曲菌|カンピロバクター/iu },
  { id: "vibrio", re: /(?:장염)?비브리오|vibrio|弧菌|ビブリオ/iu },
  { id: "yersinia", re: /여시니아|예르시니아|yersinia|耶尔森|エルシニア/iu },
  { id: "shigella", re: /시겔라|이질균|shigella|志贺氏菌|赤痢菌/iu },
  { id: "tpc", re: /일반세균|세균수|total (?:plate|aerobic|viable) count|aerobic plate count|\btpc\b|\bapc\b|flore (?:a[ée]robie )?(?:m[ée]sophile )?totale|germes totaux|菌落总数|菌落總數|一般生菌数|細菌数|recuento total de aerobios|carica batterica totale|gesamtkeimzahl|angka lempeng total|kiraan plat aerobik|tổng số vi sinh vật hiếu khí|จำนวนจุลินทรีย์ทั้งหมด/iu },
  { id: "yeast", re: /효모|yeasts?|levures?|酵母|levaduras?|lieviti|hefen?|khamir|(?<!\p{L})yis(?!\p{L})|nấm men|ยีสต์/iu },
  { id: "mold", re: /곰팡이|mou?lds?|moisissures?|霉菌|カビ|mohos?|muffe|schimmelpilze|kapang|kulat|nấm mốc/iu },
  { id: "aflatoxin", re: /아플라톡신|aflatoxines?|黄曲霉毒素|アフラトキシン/iu },
  { id: "satfat", re: /포화지방|saturated fat|acides gras satur[ée]s/iu },
  { id: "transfat", re: /트랜스지방|trans fat|acides gras trans/iu },
  { id: "pb", re: /납|\blead\b|\bplomb\b|\bpb\b|\bchì\b|铅|鉛|plomo|piombo|(?<!\p{L})blei(?!\p{L})|timbal|plumbum|ตะกั่ว/iu },
  { id: "cd", re: /카드뮴|cadmium|\bcd\b|镉|カドミウム|cadmio|kadmium|cadimi|แคดเมียม/iu },
  { id: "hg", re: /수은|mercury|mercure|\bhg\b|thủy ngân|汞|水銀|mercurio|quecksilber|merkuri|raksa/iu },
  { id: "as", re: /비소|arsenic|\(as\)|砷|ヒ素|ars[ée]nico|(?<!\p{L})a(?:r)?sen(?!\p{L})/iu },
  { id: "sn", re: /주석|\(sn\)|\btin\b|[ée]tain/iu },
  { id: "moisture", re: /수분|moisture|water content|humidit[ée]|teneur en eau|độ ẩm|humedad|umidit[àa]|feuchtigkeit|wassergehalt|kadar air|kelembapan|ความชื้น/iu },
  { id: "fat", re: /지방|\bfats?\b|lipides?|mati[èe]res? grasses?|chất béo|grasas?|grassi|(?<!\p{L})fett(?!\p{L})|lemak/iu },
  { id: "protein", re: /단백질|proteins?|prot[ée]ines?|chất đạm|prote[íi]nas?|proteine|eiwei(?:ß|ss)|โปรตีน/iu },
  { id: "carb", re: /탄수화물|carbohydrates?|glucides|carbohidratos|carboidrati|kohlenhydrate|karbohidrat/iu },
  { id: "sugar", re: /당류|sugars?|sucres?|az[úu]cares|zuccheri|zucker|(?<!\p{L})gula(?!\p{L})/iu },
  { id: "fiber", re: /식이섬유|dietary fib(?:er|re)|fibres? alimentaires?/iu },
  { id: "sodium", re: /나트륨|sodium|\bna\b|natri|sodio|โซเดียม/iu },
  { id: "cholesterol", re: /콜레스테롤|cholest[ée]rol/iu },
  { id: "energy", re: /열량|에너지|energy|calories|[ée]nergie|valeur [ée]nerg[ée]tique|energ[íi]a|energie|energi/iu },
  { id: "ash", re: /회분|\bash\b|cendres?/iu },
  { id: "ph", re: /\bph\b/iu },
  { id: "appearance", re: /외관|성상|appearance|aspect/iu },
  { id: "taste", re: /맛|taste|flavou?r|go[ûu]t|saveur/iu },
  { id: "color", re: /색상|색깔|colou?r|couleur/iu },
  { id: "odor", re: /냄새|향|odou?r|smell|odeur/iu },
  { id: "foreign", re: /이물|foreign (?:matter|material|bod(?:y|ies))|corps [ée]trangers?|mati[èe]res? [ée]trang[èe]res?/iu },
  { id: "allergen", re: /알레르기|알러지|allerg[eè]ne?s?|allergens?/iu },
];

// 위 목록의 낱말 경계 표시는 영문 글자만 낱말로 보므로(Proteína의 na가 나트륨으로 걸림) 유니코드 글자 기준 경계로 바꿔 쓴다
const unicode_boundary = String.raw`(?:(?<![\p{L}\p{N}])(?=[\p{L}\p{N}])|(?<=[\p{L}\p{N}])(?![\p{L}\p{N}]))`;
for (const item of test_items) item.re = new RegExp(item.re.source.replaceAll(String.raw`\b`, unicode_boundary), item.re.flags);

/** 시험명에서 알아본 시험 항목 (긴 이름부터 지워 가며: 대장균군을 대장균으로 다시 세지 않게) */
function test_ids(name: string) {
  let rest = name;
  const ids = new Set<string>();
  for (const item of test_items) {
    const m = item.re.exec(rest);
    if (m) {
      ids.add(item.id);
      rest = rest.slice(0, m.index) + " ".repeat(m[0].length) + rest.slice(m.index + m[0].length);
    }
  }
  return ids;
}

// ---------------- 한 칸(문단) 안의 시험별 판정 짝 ----------------
// '살모넬라 음성·리스테리아 양성'처럼 한 문장에 여러 시험의 판정이 있으면 판정 낱말의 개수만으로는
// 두 결과가 서로 바뀐 것(살모넬라 양성·리스테리아 음성)을 알 수 없다. 시험 이름마다 붙은 판정을 찾아 원문과 비교한다.

/** 판정(음성·검출·적합 등)이 붙는 시험: 미생물·독소·알레르기·이물·중금속 (영양 성분처럼 수치로 쓰는 항목은 뺀다) */
const pair_test_ids = new Set(["ehec", "coliform", "ecoli", "salmonella", "listeria", "staph", "cronobacter", "enterobacteriaceae", "bacillus", "clostridium", "campylobacter", "vibrio", "yersinia", "shigella", "tpc", "yeast", "mold", "aflatoxin", "pb", "cd", "hg", "as", "allergen", "foreign"]);
type TestName = { id: string; name: string; index: number; end: number };
let pair_name_re: RegExp | null = null;

/** 글 속 시험 이름 위치. 한 글자 한글 이름(납)은 다른 낱말의 일부(납품·납부)가 아닐 때만 (뒤에 조사는 붙어도 된다) */
function test_names(text: string): TestName[] {
  let rest = text;
  const out: TestName[] = [];
  for (const item of test_items) {
    if (!pair_test_ids.has(item.id)) continue;
    const found = [...rest.matchAll(new RegExp(item.re.source, "giu"))].filter((m) => {
      if (!/^\p{Script=Hangul}$/u.test(m[0])) return true;
      const before = rest[m.index - 1] ?? "";
      const after = rest.slice(m.index + 1, m.index + 3);
      return !/\p{Script=Hangul}/u.test(before) && /^(?:[은는이가의도과와에을를]?(?!\p{Script=Hangul}))/u.test(after);
    });
    for (const m of found) {
      out.push({ id: item.id, name: m[0], index: m.index, end: m.index + m[0].length });
      rest = rest.slice(0, m.index) + " ".repeat(m[0].length) + rest.slice(m.index + m[0].length);
    }
  }
  return out.sort((a, b) => a.index - b.index);
}

/**
 * 판정마다 그 판정이 붙은 시험 이름을 찾는다. 줄·칸·';'를 넘지 않는다.
 * - '음성 for 살모넬라'꼴(negative for Salmonella, négatif pour …, âm tính với …)이면 판정 뒤의 이름
 * - 그 밖에는 앞 판정과 이 판정 사이의 이름 (살모넬라 음성, Salmonella: negative, 살모넬라와 리스테리아는 음성)
 * - 앞에 이름이 없고 판정 뒤가 ':'이면 뒤의 이름 (Negative: Salmonella)
 * 이름이 없는 판정(loose)이 있는데 한 판정에 이름이 여럿 묶였거나 짝 없는 이름이 남으면
 * ('살모넬라, 리스테리아: 각각 음성, 양성') 어느 판정이 어느 시험의 것인지 정할 수 없다(ambiguous).
 * 이름 없는 판정만 따로 있으면('… 본 제품은 적합') 전체 판정으로 보고 짝에서 뺀다.
 */
function result_links(text: string) {
  const results = ordered_tokens(text, true).filter((token) => token.kind === "result");
  const names = test_names(text);
  const cuts = [...text.matchAll(/[\n\t|;]/g)].map((m) => m.index);
  const crosses = (from: number, to: number) => cuts.some((cut) => cut >= from && cut < to);
  const claimed = new Set<number>();
  const by_id = new Map<string, { name: string; values: string[] }>();
  let loose = 0;
  const loose_values = new Set<string>();
  let multi = false;
  results.forEach((result, k) => {
    const end = result.end ?? result.index;
    const prev_end = k ? (results[k - 1].end ?? results[k - 1].index) : 0;
    const next_start = k + 1 < results.length ? results[k + 1].index : text.length;
    const after_text = text.slice(end, end + 24);
    const pick = (from: number, to: number) => names.map((name, i) => ({ name, i })).filter(({ name, i }) => !claimed.has(i) && name.index >= from && name.end <= to);
    const after = () => pick(end, next_start).filter(({ name }) => !crosses(end, name.index));
    const before = () => pick(prev_end, result.index).filter(({ name }) => !crosses(name.end, result.index));
    let mine: { name: TestName; i: number }[] = [];
    if (/^\s*(?:for|pour|à|vis-à-vis|đối với|với|towards?)\s/iu.test(after_text)) mine = after();
    if (!mine.length) mine = before();
    if (!mine.length && /^\s*[:：]/u.test(after_text)) mine = after();
    if (!mine.length) {
      // 이름 없는 적합·부적합은 문서 전체의 결론으로 본다 (… 본 제품은 기준에 적합)
      if (result.value === "적합" || result.value === "부적합") return;
      loose += 1;
      loose_values.add(result.value);
      return;
    }
    if (mine.length > 1) multi = true;
    for (const { name, i } of mine) {
      claimed.add(i);
      const entry = by_id.get(name.id) ?? { name: name.name, values: [] };
      entry.values.push(result.value);
      by_id.set(name.id, entry);
    }
  });
  // 판정이 서로 바뀔 수 있는 글: 시험이 둘 이상이고 판정 값이 둘 이상 (이름 없는 판정도 센다: '살모넬라, 리스테리아: 각각 음성, 양성')
  const ids = new Set(names.map((name) => name.id));
  const values = new Set([...[...by_id.values()].flatMap((entry) => entry.values), ...loose_values]);
  return { by_id, ambiguous: loose > 0 && (multi || claimed.size < names.length), many: ids.size >= 2 && values.size >= 2 };
}

/**
 * 원문과 번역의 시험별 판정 비교. none: 여러 시험·여러 판정이 섞인 글이 아님 / ok: 시험마다 판정이 같음 /
 * mismatch: 어떤 시험의 판정이 원문과 다름(fixes: '리스테리아: 음성 → 양성') / check: 어느 판정이 어느 시험의 것인지 정할 수 없어 직접 확인
 */
function pair_check(source: string, target: string): { state: "none" | "ok" | "mismatch" | "check"; fixes: string[] } {
  // 빠른 거르기: 어느 쪽에도 시험 이름이 둘 이상 없으면 볼 것이 없다 (대부분의 칸)
  pair_name_re ??= new RegExp(test_items.filter((item) => pair_test_ids.has(item.id)).map((item) => `(?:${item.re.source})`).join("|"), "giu");
  const enough = (text: string) => (text.match(pair_name_re!) ?? []).length >= 2;
  if (!enough(source) && !enough(target)) return { state: "none", fixes: [] };
  const s = result_links(source);
  const t = result_links(target);
  if (!s.many && !t.many) return { state: "none", fixes: [] };
  if (s.ambiguous || t.ambiguous) return { state: "check", fixes: [] };
  const ids = new Set([...s.by_id.keys(), ...t.by_id.keys()]);
  if ([...ids].some((id) => !s.by_id.has(id) || !t.by_id.has(id))) return { state: "check", fixes: [] };
  const fixes: string[] = [];
  for (const [id, entry] of s.by_id) {
    const want = [...entry.values].sort();
    const got = [...t.by_id.get(id)!.values].sort();
    if (want.join() !== got.join()) fixes.push(`${entry.name}: ${got.join("·")} → ${want.join("·")}`);
  }
  return { state: fixes.length ? "mismatch" : "ok", fixes };
}

/** 번역해도 그대로 남는 표시: 괄호 속 원소기호·약어(Pb, Cd, TPC), 라틴 학명(Salmonella spp., E. coli) */
function anchors(name: string) {
  const out = new Set<string>();
  for (const m of name.matchAll(/\(([A-Z][a-z]?|[A-Z]{2,6})\)/g)) out.add(m[1].toLowerCase());
  for (const m of name.matchAll(/\b([A-Z][a-z]+ spp?\.|[A-Z]\. ?[a-z]{3,})/g)) out.add(m[1].toLowerCase().replace(/\s/g, ""));
  return out;
}

const plain_name = (value: string) => value.toLowerCase().replace(/[\s.,:;()\[\]\-–—_*•·|]+/g, "");

type ResultRow = { name: string; line: string; key: string; cells: string[] | null };

// 순번(행 번호) 칸·머리 표시: 1 · 1. · 1) · (1) · No. 1 · #1 · N° 1 · i. · iv)
// 순번은 시험명도 결과도 아니므로 시험명–결과 짝을 볼 때 뺀다 (값 순서 대조에는 그대로 들어가 행 순서가 바뀌면 잡힌다)
const ordinal_cell_re = /^\s*(?:no\.?\s*|#\s*|n[°º]\.?\s*)?\(?\s*(?:\d{1,3}|[ivx]{1,5})\s*[.)]?\s*$/iu;
const ordinal_prefix_re = /^\s*(?:(?:no\.?\s*|#\s*|n[°º]\.?\s*)?(?:\d{1,3}|[ivx]{1,5})[.)]|\(\s*(?:\d{1,3}|[ivx]{1,5})\s*\)|(?:no\.?|#|n[°º]\.?)\s*\d{1,3})\s+(?=\S)/iu;

const has_letters = (value: string) => /[\p{Script=Hangul}\p{Script=Han}]|\p{L}{2,}/u.test(value);
const is_result_token = (token: Token) => token.kind === "number" || token.kind === "detection" || token.kind === "result";

/**
 * 한 줄(또는 표 한 행)을 시험명과 결과 값으로 나눈다. 결과 값이 없거나 시험명 글자가 없으면 null.
 * 맨 앞 순번 칸(표)이나 순번 머리(문장: '1. 수분 5%')는 빼고 본다. cells는 칸 위치 대조용으로 원래 칸 그대로 둔다.
 */
function result_row(cells: string[], line: string): ResultRow | null {
  const table = cells.length > 1;
  let body = cells;
  if (table && ordinal_cell_re.test(cells[0]) && cells.slice(1).some(has_letters)) body = cells.slice(1);
  if (!table) body = [cells[0].replace(ordinal_prefix_re, "")];
  const first_value_cell = body.findIndex((cell) => ordered_tokens(cell).some(is_result_token));
  if (first_value_cell === -1) return null;
  let name: string;
  let values_text: string;
  if (body.length > 1 && first_value_cell > 0) {
    name = body.slice(0, first_value_cell).join(" ");
    values_text = body.slice(first_value_cell).join("\t");
  } else {
    const text = body.join("\t");
    const first = ordered_tokens(text).find(is_result_token);
    name = first ? text.slice(0, first.index) : "";
    values_text = first ? text.slice(first.index) : "";
  }
  name = name.replace(/[:：\t]+\s*$/, "").trim();
  // 시험명 글자: 한글·한자는 한 글자도 이름이 된다(납, 铅), 그 밖의 글자는 두 글자 이상
  if (!has_letters(name)) return null;
  const key = ordered_tokens(values_text)
    .filter((token) => token.kind !== "code")
    .map((token) => `${token.kind}:${token.value}`)
    .join(" ");
  return key ? { name, line: line.replace(/\t/g, " | ").replace(/\s+/g, " ").trim(), key, cells: table ? cells : null } : null;
}

/** 시험 결과 줄로 볼 만한가: 아는 시험명이거나, 값에 단위·비교 기호·검출 표기·판정이 있다 */
const looks_like_test = (row: ResultRow) => test_ids(row.name).size > 0 || /(?:^| )(?:unit|comparator|detection|result):/.test(row.key);

/** 칸 하나의 지켜야 할 값 (칸 위치 대조용): 수치·단위·기호·판정·날짜·코드를 순서대로 */
const cell_values = (cell: string) =>
  ordered_tokens(cell)
    .map((token) => `${token.kind}:${token.value}`)
    .join(" ");

/** at: 번역본에서 그 줄(칸)의 위치 — 같은 내용의 줄이 여럿이어도 실제로 다른 줄로 [바로 가기] */
export type PairIssue = { source: string; target: string; at?: string | null };

/**
 * 결과 열(머리줄이 Result·결과·Résultat)의 값이 숫자·판정 낱말이 아닌 글(예: Trace, 소량, Red sauce)이면
 * 번역이 같은 뜻인지 기계로 판별할 수 없으므로 '직접 확인 필요'로 돌려준다
 */
function text_results(source_text: string): PairIssue[] {
  const out: PairIssue[] = [];
  let result_column = -1;
  for (const raw of source_text.split("\n")) {
    if (!raw.includes("\t")) {
      result_column = -1;
      continue;
    }
    const cells = raw.split("\t").map((cell) => cell.trim());
    const header = cells.findIndex((cell) => /^(?:results?|결과|시험\s?결과|r[ée]sultats?|k[ếe]t qu[ảa])$/iu.test(cell));
    if (header !== -1) {
      result_column = header;
      continue;
    }
    if (result_column === -1) continue;
    const cell = cells[result_column] ?? "";
    if (!cell || /^[-–—/]+$/.test(cell) || !/\p{L}/u.test(cell)) continue;
    const judged = ordered_tokens(cell).some((token) => token.kind === "number" || token.kind === "detection" || token.kind === "result");
    if (!judged) out.push({ source: raw.replace(/\t/g, " | ").replace(/\s+/g, " ").trim(), target: `결과 '${cell}'를 자동으로 판별할 수 없음` });
  }
  return out;
}

/**
 * AI가 돌려준 표에서 빈칸이 빠져 값이 옆 칸으로 밀렸으면, 업로드 원문의 같은 줄(탭으로 나눈 칸)을 보고 빈칸을 제자리에 다시 넣는다.
 * 빈칸이 아닌 칸의 원문이 순서대로 같을 때만 고친다 (확실하지 않으면 그대로 둔다).
 */
/**
 * 표 안 서명 칸 되돌리기 (2026-12-10 담당자 지적 — 원본 표 'Approved by | ___ | Signature / date | ___'에서 AI가 서명 규칙 때문에
 * 'Signature / date ___'를 표 밖 줄로 빼고 표 칸은 비워 둠). 읽어 낸 원문 줄로 판단한다:
 * 표 행의 글이 있는 칸이 원문 줄 앞부분과 같고 원문 줄에 칸이 더 있는데, 표 바로 뒤(3줄 안) 서명·문단 줄이 그 남은 칸들을 이은 글이면
 * 그 줄을 지우고 행의 빈칸(없으면 뒤에)에 남은 칸을 넣는다. 남은 칸은 1칸 또는 '이름표 + 빈 자리(____·....)' 2칸일 때만.
 * 원문 글자가 없는(파일을 AI가 직접 읽은) 번역은 지시문으로만 막는다
 */
export function restore_table_cells(blocks: DocBlock[], source_text: string | null): DocBlock[] {
  if (!source_text) return blocks;
  const norm = (value: string) => value.replace(/[_.…]{3,}/g, "___").replace(/\s+/g, " ").trim().toLowerCase();
  const blank = /^[_.…]{3,}$/;
  const lines = source_text
    .split("\n")
    .filter((line) => line.includes("\t"))
    .map((line) => line.split("\t").map((cell) => cell.trim()).filter(Boolean));
  const out = [...blocks];
  for (let index = 0; index < out.length; index += 1) {
    const table = out[index];
    if (table.kind !== "table") continue;
    let rows = table.rows;
    for (let r = 0; r < rows.length; r += 1) {
      const row = rows[r];
      const filled = row.cells.filter((cell) => cell.source.trim());
      if (!filled.length) continue;
      const line = lines.find((cells) => cells.length > filled.length && filled.every((cell, i) => norm(cell.source) === norm(cells[i])));
      if (!line) continue;
      const rest = line.slice(filled.length);
      if (rest.length > 2 || (rest.length === 2 && !blank.test(rest[1]))) continue;
      const want = norm(rest.join(" "));
      let found = -1;
      for (let j = index + 1; j < Math.min(out.length, index + 4); j += 1) {
        const block = out[j];
        if (block.kind === "table") break;
        if ((block.kind === "signature" || block.kind === "paragraph") && !block.added && norm(block.source) === want) {
          found = j;
          break;
        }
      }
      if (found < 0) continue;
      const stray = out[found];
      if (stray.kind === "table") continue;
      const label_target = rest.length === 2 ? stray.target.replace(/\s*[_.…]{3,}\s*$/, "").trim() : stray.target;
      const moved = rest.length === 2 ? [{ source: rest[0], target: label_target }, { source: rest[1], target: rest[1] }] : [{ source: rest[0], target: label_target }];
      // 마지막 글 칸 뒤의 빈칸부터 채운다
      let last = -1;
      row.cells.forEach((cell, i) => {
        if (cell.source.trim()) last = i;
      });
      const cells = [...row.cells];
      let at = last + 1;
      for (const cell of moved) {
        if (at < cells.length && !cells[at].source.trim() && !cells[at].target.trim()) cells[at] = cell;
        else cells.splice(at, 0, cell);
        at += 1;
      }
      rows = rows.map((item, i) => (i === r ? { ...item, cells } : item));
      out.splice(found, 1);
    }
    out[index] = { ...table, rows };
  }
  return out;
}

export function align_tables_to_source(blocks: DocBlock[], source_text: string | null): DocBlock[] {
  if (!source_text) return blocks;
  const norm = (value: string) => value.replace(/\s+/g, " ").trim().toLowerCase();
  const lines = source_text
    .split("\n")
    .filter((line) => line.includes("\t"))
    .map((line) => line.replace(/\s+$/, "").split("\t").map((cell) => cell.trim()));
  const is_blank = (value: string) => !value.trim() || /^[-–—]$/.test(value.trim());
  // 앞 행(앞 표)이 짝지어진 원문 줄 다음부터 먼저 찾는다: 같은 구분 행 이름('Microbiology | -')이 다른 표에도 있으면
  // 문서 첫 줄과 짝지어 2열 표의 행이 4칸이 되던 것 (2026-12-11 무작위 시험)
  let cursor = 0;
  const match_of = (filled: DocCell[]) => {
    const fits = (cells: string[]) => {
      const non_empty = cells.filter((cell) => !is_blank(cell));
      return non_empty.length === filled.length && non_empty.length > 0 && non_empty.every((cell, i) => norm(cell) === norm(filled[i].source));
    };
    for (const from of [cursor, 0]) {
      for (let k = from; k < lines.length; k += 1) {
        if (!fits(lines[k])) continue;
        cursor = k + 1;
        return lines[k];
      }
    }
    return null;
  };
  return blocks.map((block) => {
    if (block.kind !== "table") return block;
    return {
      ...block,
      rows: block.rows.map((row) => {
        const filled = row.cells.filter((cell) => !is_blank(cell.source));
        const line = match_of(filled);
        if (!line) return row;
        // 칸 수가 같아도 글 칸 자리가 원문과 다르면 고친다 ('Lead | 0.01 | (빈칸)' → 'Lead | (빈칸) | 0.01'). 끝의 내용 없는 빈칸은 세지 않는다
        let size = row.cells.length;
        while (size > line.length && !row.cells[size - 1].source.trim() && !row.cells[size - 1].target.trim() && !row.cells[size - 1].merge) size -= 1;
        if (size > line.length) return row;
        if (size === line.length && line.every((cell, i) => is_blank(cell) === is_blank(row.cells[i].source))) return row;
        let next = 0;
        const used = new Set<number>();
        const cells = line.map((cell) => {
          if (is_blank(cell)) {
            // 원문이 빈칸(또는 -)이면 AI 칸 중 같은 표시(번역문이 적힌 빈 원문 칸 포함)가 그 자리에 있으면 쓰고, 없으면 빈칸
            if (next < row.cells.length && norm(row.cells[next].source) === norm(cell)) {
              used.add(next);
              return row.cells[next++];
            }
            return { source: cell, target: cell };
          }
          while (next < row.cells.length && is_blank(row.cells[next].source)) next += 1;
          if (next < row.cells.length) used.add(next);
          return row.cells[next++] ?? { source: cell, target: "" };
        });
        // 건너뛴 칸에 번역문이 있으면 지우게 되므로 고치지 않는다
        if (row.cells.some((cell, i) => !used.has(i) && cell.target.trim() && cell.target.trim() !== cell.source.trim())) return row;
        // 원문 줄 끝의 빈칸은 잘려 있으므로(줄 끝 공백 지움) 행이 원래보다 짧아지지 않게 빈칸으로 채운다
        while (cells.length < row.cells.length) cells.push({ source: "", target: "" });
        return { ...row, cells };
      }),
    };
  });
}

/**
 * 원문 줄마다 같은 결과를 가진 번역 줄을 찾아
 * ① 시험명 짝(같은 시험인지)과 ② 칸 위치(값이 원문과 같은 칸에 있는지)를 본다.
 * strict_columns: 원문 칸 구조가 확실한 파일(CSV·엑셀·Word)이면 칸 수가 다를 때 '직접 확인 필요'로 돌려준다
 */
/**
 * '시험명 확인 필요'(주황: 시험명을 판단할 수 없음·결과가 글로 된 칸) 표시는 기준을 정할 때까지 보류한다 (2026-12-03 담당자 요청).
 * 시험명이 확실히 바뀐 경우(사전으로 다른 시험임이 확인됨)의 빨간 '다른 시험명에 붙은 결과'와 칸 위치 대조는 그대로 한다.
 * 다시 켜려면 true로 바꾼다.
 */
export const pair_unverified_enabled = false;
/**
 * 낱말 목록으로 읽어 판단하는 표시를 띄울지 (2026-12-09 담당자 결정: 끔).
 * 판정 낱말(음성 → 양성, 적합 → 부적합), 낱말로 쓴 비교 표현(이하 → 이상), 시험별 판정 짝, 시험명과 결과의 짝, '판정 직접 확인'이 여기에 든다.
 * 이용자가 헷갈린다는 이유로 모두 끈다 — 판정은 [한국어 뜻 표시]로 사람이 확인한다. 낱말은 계속 읽는다(뜻이 같은 번역 '≤ 5' = '5 이하'를
 * 빨강으로 잘못 알리지 않으려면 읽어야 함). 읽은 결과가 달라도 알리지 않을 뿐이다. 기호·숫자·단위·날짜·LOT 같은 글자 대조(빨강)는 그대로.
 * 다시 켜려면 true로 (그때는 낱말 비교 표현이 방향이 반대일 때만 뜨는 규칙 등 아래 코드가 그대로 쓰인다)
 */
export const word_checks_enabled: boolean = false;

function check_pairs(source_text: string, blocks: DocBlock[], strict_columns: boolean) {
  // 원문 표의 머리줄(결과 값이 없는 탭 줄)을 기억해 두었다가 칸 이름으로 쓴다
  const source_rows: (ResultRow & { header: string[] | null })[] = [];
  let header: string[] | null = null;
  for (const line of source_text.split("\n")) {
    if (!line.includes("\t")) header = null;
    const row = result_row(line.split("\t"), line);
    if (row) source_rows.push({ ...row, header });
    else if (line.includes("\t")) header = line.split("\t").map((cell) => cell.trim());
  }
  const target_rows: (ResultRow & { ai_name: string; at: string })[] = [];
  for (const block of blocks) {
    if (block.kind === "table") {
      block.rows.forEach((row, r) => {
        const target = result_row(row.cells.map((cell) => cell.target), row.cells.map((cell) => cell.target).join("\t"));
        const source = result_row(row.cells.map((cell) => cell.source), row.cells.map((cell) => cell.source).join("\t"));
        if (target) target_rows.push({ ...target, ai_name: source?.name ?? "", at: cell_key(block.id, r, Math.max(0, row.cells.findIndex((cell) => cell.target.trim()))) });
      });
    } else if (block.kind !== "signature") {
      for (const [index, line] of block.target.split("\n").entries()) {
        const target = result_row([line], line);
        const source = result_row([block.source.split("\n")[index] ?? ""], block.source.split("\n")[index] ?? "");
        if (target) target_rows.push({ ...target, ai_name: source?.name ?? "", at: block.id });
      }
    }
  }
  const used = new Set<number>();
  const mismatch: PairIssue[] = [];
  const unverified: PairIssue[] = [];
  const columns: PairIssue[] = [];
  let cursor = 0;
  for (const row of source_rows) {
    // 같은 결과 값을 가진 번역 줄을 순서대로 찾는다 (못 찾으면 값 대조에서 이미 경고됨)
    let found = -1;
    for (let i = cursor; i < target_rows.length && found === -1; i += 1) if (!used.has(i) && target_rows[i].key === row.key) found = i;
    for (let i = 0; i < cursor && found === -1; i += 1) if (!used.has(i) && target_rows[i].key === row.key) found = i;
    if (found === -1) continue;
    // 결과 값이 같은 줄이 여럿이면(대장균·리스테리아 모두 '불검출 / 25 g') 같은 시험명(또는 같은 AI 원문 줄)을 가진 줄을 먼저 고른다
    const want_ids = test_ids(row.name);
    const same_test = (i: number) => {
      if (plain_name(target_rows[i].ai_name) === plain_name(row.name) && target_rows[i].ai_name) return true;
      const ids = test_ids(target_rows[i].name);
      return want_ids.size > 0 && [...want_ids].some((id) => ids.has(id));
    };
    if (!same_test(found)) {
      const better = [...target_rows.keys()].find((i) => !used.has(i) && target_rows[i].key === row.key && same_test(i));
      if (better !== undefined) found = better;
      // 같은 시험의 번역 줄이 따로 있는데 그 줄 값이 어느 원문 줄과도 맞지 않으면(결과 칸을 못 읽음·비움·값이 바뀜 → 값 대조가 이미 경고)
      // 값만 같은 다른 시험 줄을 가로채 '짝 바뀜'으로 잘못 경고하지 않는다. 두 시험의 값이 서로 바뀐 경우는 그 줄 값이 다른 원문 줄과 맞으므로 그대로 본다
      else if ([...target_rows.keys()].some((i) => !used.has(i) && i !== found && same_test(i) && !source_rows.some((one) => one.key === target_rows[i].key))) continue;
    }
    used.add(found);
    cursor = found + 1;
    const target = target_rows[found];
    const issue = { source: row.line, target: target.line, at: target.at };
    // 한 줄에 판정이 붙는 시험이 여럿이면(살모넬라 음성, 리스테리아 음성) 첫 시험명만으로 짝을 볼 수 없다: 시험별 판정 짝(pair_check)이 본다
    if (new Set(test_names(row.line).map((name) => name.id)).size >= 2) continue;

    // ① 시험명 짝
    const source_ids = test_ids(row.name);
    const target_ids = test_ids(target.name);
    const ai_ids = target.ai_name ? test_ids(target.ai_name) : new Set<string>();
    const shares = (a: Set<string>, b: Set<string>) => [...a].some((id) => b.has(id));
    if (source_ids.size && target_ids.size) {
      if (!shares(source_ids, target_ids) || (ai_ids.size > 0 && !shares(source_ids, ai_ids))) mismatch.push(issue);
      continue;
    }
    if (plain_name(row.name) === plain_name(target.name)) continue;
    const source_marks = anchors(row.name);
    if (source_marks.size) {
      const target_marks = anchors(target.name);
      const target_plain = target.name.toLowerCase();
      if ([...source_marks].every((mark) => target_marks.has(mark) || target_plain.includes(mark))) continue;
      mismatch.push(issue);
      continue;
    }
    // 시험 결과 줄처럼 보이지 않으면(주소 번지 160, 파일 이름의 (1), 저장 시각처럼 단위·기호·판정 없이 숫자만 있는 줄) 짝을 묻지 않는다.
    // 이런 줄의 숫자도 값·순서 대조에서는 그대로 확인된다
    if (!looks_like_test(row)) continue;
    unverified.push(issue);
  }
  const column_check = check_columns(source_text, blocks, strict_columns);
  return { mismatch, columns: [...columns, ...column_check.moved], unsure: column_check.unsure, unverified: pair_unverified_enabled ? [...unverified, ...column_check.unverified, ...text_results(source_text)] : [] };
}

/**
 * 칸 위치 대조: 원문 표의 모든 줄(결과 줄뿐 아니라 LOT·날짜·코드가 있는 정보 줄도)에서
 * 지켜야 할 값이 원문과 같은 칸(열)에 있는지 본다. 예: 결과 25가 '기준' 칸으로, LOT가 '비고' 칸으로 옮겨 감.
 * 줄 짝은 '그 줄의 값 묶음'이 같은 번역 표 줄로 찾는다 (값이 바뀐 줄은 값 대조에서 따로 경고됨).
 */
function check_columns(source_text: string, blocks: DocBlock[], strict_columns: boolean) {
  const moved: PairIssue[] = [];
  const unverified: PairIssue[] = [];
  // 칸 구분이 어림인 원문(PDF 글자 간격)에서 칸 수가 다른 행: 같은 표의 다른 행이 원문과 칸 수가 맞으면 원문 칸 구분을 믿을 수 있으므로
  // 그 행만 칸이 늘거나 줄어 값이 다른 열로 밀린 것으로 보고 주황 '직접 확인'으로 알린다 (2026-12-15 담당자 요청 — AI가 표에 빈 칸을 하나 더 넣어
  // 결과값이 기준 열로 밀려도 PDF 원본에서는 아무 표시가 없었음, 가상 시험)
  const unsure: PairIssue[] = [];
  const odd_rows: { table: string; issue: PairIssue }[] = [];
  const table_rows = new Map<string, { same: number; odd: number }>();
  const signature = (cells: string[]) => cells.flatMap((cell) => (cell_values(cell) ? cell_values(cell).split(" ") : [])).sort().join(" ");
  const show_line = (cells: string[]) => cells.map((cell) => cell.trim() || "(빈칸)").join(" | ");
  // 가로로 합친 칸에 가려진 칸은 뺀다 (2026-12-10): 원문(Word 칸·PDF 글자 간격)에는 합친 칸이 칸 하나라, 넣으면 뒤 칸 값이 한 칸씩 밀려 보인다.
  // 위로 합친 칸의 맨 왼쪽 칸은 남긴다 (Word 원문에도 세로로 이어지는 빈 칸이 있음). columns: 남긴 칸의 실제 칸 번호 ([바로 가기]용)
  const target_meta = blocks.flatMap((block) => {
    if (block.kind !== "table") return [];
    const spans = table_spans(block);
    return block.rows.map((row, r) => {
      const columns = row.cells.map((_, c) => c).filter((c) => !spans.hidden.has(`${r}:${c}`) || spans.origin.get(`${r}:${c}`)?.[1] === c);
      return { id: block.id, r, cells: columns.map((c) => row.cells[c].target), columns, full: row.cells.map((cell) => cell.target) };
    });
  });
  const target_rows = target_meta.map((row) => row.cells);
  // 번역 표 줄마다 값 묶음을 한 번만 만든다 (원문 줄마다 모든 번역 줄을 다시 읽지 않게)
  const target_signatures = target_rows.map((cells) => signature(cells));
  const used = new Set<number>();
  let header: string[] | null = null;
  let cursor = 0;
  for (const line of source_text.split("\n")) {
    if (!line.includes("\t")) {
      header = null;
      continue;
    }
    const cells = line.replace(/\s+$/, "").split("\t").map((cell) => cell.trim());
    const sig = signature(cells);
    if (!sig) {
      header = cells;
      continue;
    }
    let found = -1;
    for (let i = cursor; i < target_rows.length && found === -1; i += 1) if (!used.has(i) && target_signatures[i] === sig) found = i;
    for (let i = 0; i < cursor && found === -1; i += 1) if (!used.has(i) && target_signatures[i] === sig) found = i;
    if (found === -1) continue;
    used.add(found);
    cursor = found + 1;
    // 엑셀 원문은 합친 칸에 가려진 칸도 빈 칸('-')으로 남으므로, 원문 칸 수가 가린 칸까지 센 수와 같으면 그쪽과 비교한다
    const meta = target_meta[found];
    const use_full = meta.full.length === cells.length && meta.cells.length !== cells.length;
    const target = use_full ? meta.full : target_rows[found];
    const column_of = (j: number) => (use_full ? j : (meta.columns[j] ?? j));
    // 칸 수가 다를 때: 칸 구조가 확실한 원문(CSV·엑셀·Word)이면 뒤를 빈칸으로 채워 같은 칸끼리 비교하고(칸이 줄거나 늘어 값이 밀리면 경고),
    // 칸 구분이 어림인 원문(PDF 글자 간격)이면 위치를 판단하지 않는다 (값·짝 대조는 따로 함)
    const odd = cells.length !== target.length && !strict_columns;
    const tally = table_rows.get(meta.id) ?? { same: 0, odd: 0 };
    if (cells.length === target.length) tally.same += 1;
    else tally.odd += 1;
    table_rows.set(meta.id, tally);
    const width = Math.max(cells.length, target.length);
    // 칸마다 값 묶음을 순서 없이 비교한다: 칸 안의 순서(살모넬라 음성·리스테리아 양성 → Listeria positive, Salmonella negative)는
    // 번역 어순일 수 있고, 값이 바뀐 것은 값 대조·시험별 판정 짝이 따로 본다. 여기서는 값이 다른 칸으로 옮겨 갔는지만 본다
    const bag = (cell: string) => (cell_values(cell) ? cell_values(cell).split(" ").sort().join(" ") : "");
    const diff = Array.from({ length: width }, (_, j) => j).filter((j) => bag(cells[j] ?? "") !== bag(target[j] ?? ""));
    if (!diff.length) continue;
    const label = (j: number) => (header?.[j] ? `'${header[j]}'` : `${j + 1}번째`);
    const at_column = Math.min(diff[0], Math.max(0, target.length - 1));
    const issue = {
      source: show_line(cells),
      target: `${show_line(target)} — ${diff.map((j) => `${label(j)} 칸: 원문 ${cells[j] || "(빈칸)"} → 번역 ${target[j]?.trim() || "(빈칸)"}`).join(", ")}`,
      at: cell_key(meta.id, meta.r, column_of(at_column)),
    };
    if (odd) {
      // 주황 안내는 한 줄로: 밀린 첫 값이 원문 어느 칸에서 번역 어느 칸으로 갔는지와 칸 수 차이
      const from = diff.find((j) => bag(cells[j] ?? ""));
      const to = from === undefined ? -1 : target.findIndex((cell, k) => k !== from && bag(cell) === bag(cells[from]));
      const gap = target.length - cells.length;
      const count_note = gap > 0 ? `번역 칸이 ${gap}개 많음` : `번역 칸이 ${-gap}개 적음`;
      const what = from === undefined ? count_note : `${cells[from]}: ${label(from)} 칸 → ${to >= 0 ? `${label(to)} 칸` : "다른 칸"} (${count_note})`;
      odd_rows.push({ table: meta.id, issue: { ...issue, target: what } });
    } else moved.push(issue);
  }
  // 같은 표에서 원문과 칸 수가 같은 행이 둘 이상이고, 칸 수가 다른 행보다 많을 때만 (표 전체의 칸 구분이 어긋난 PDF는 알리지 않음)
  for (const { table, issue } of odd_rows) {
    const tally = table_rows.get(table)!;
    if (tally.same >= 2 && tally.same > tally.odd) unsure.push(issue);
  }
  return { moved, unverified, unsure };
}

/**
 * 원문 기준 대조의 한 값: 어떤 값이, 원문(또는 번역문)의 어느 줄에 있었는지.
 * place: 번역본의 자리(표 행 'b2:3', 여러 줄 문단의 줄 'b5#1', 문단 'b5'), at: [바로 가기]로 갈 칸('b2:3:1')·문단('b5')
 */
export type SourceItem = { kind: TokenKind; value: string; line: string; place?: string | null; at?: string | null };
/** 고칠 곳 한 줄: '번역의 글자 → 원문대로 고친 글자', 그 값이 있던 줄, 번역본에서 그 칸(문단)의 위치(바로 가기) */
/** 원본 파일 대조 경고를 칸에서 무시할 때 그 칸 ignored에 적는 키 (고침 글이 같을 때만 숨는다) */
export const file_fix_key = (text: string) => `file:${text}`;
/** '다른 칸에 들어간 값'을 칸에서 무시할 때의 키 */
export const file_column_key = "file:column";
export type SourceFix = { text: string; line: string; at: string | null; /** 낱말 목록으로 읽은 것(판정·낱말 비교 표현) → 주황 '직접 확인' */ soft?: boolean };

/**
 * 같은 자리에서 빠진 숫자와 단위가 원문에서 한 값(471mg, 0.2 mg/kg)이면 고칠 곳 한 줄로 합친다
 * ('(빠짐) → 471', '(빠짐) → mg' → '(빠짐) → 471mg'). 원문에서 떨어져 있는 값은 그대로 따로 센다
 */
function join_missing_value(fixes: SourceFix[], source_text: string) {
  const missing_of = (fix: SourceFix) => /^\(빠짐\) → (.+)$/u.exec(fix.text)?.[1] ?? null;
  const out: SourceFix[] = [];
  for (const fix of fixes) {
    const last = out[out.length - 1];
    const a = last ? missing_of(last) : null;
    const b = missing_of(fix);
    if (last && a && b && last.at === fix.at && last.line === fix.line && /\d$/u.test(a) && !/\d/u.test(b)) {
      const joined = source_text.includes(`${a}${b}`) ? `${a}${b}` : source_text.includes(`${a} ${b}`) ? `${a} ${b}` : null;
      if (joined) {
        out[out.length - 1] = { ...last, text: `(빠짐) → ${joined}` };
        continue;
      }
    }
    out.push(fix);
  }
  return out;
}

/**
 * 업로드한 원문 기준 대조 (AI가 돌려준 원문이 아니라, 등록할 때 원본 파일에서 읽어 낸 글자 기준).
 * 값을 '읽는 순서'대로 늘어놓고 가장 길게 같은 순서로 맞는 부분을 찾아 비교한다(LCS).
 * 그래서 값의 개수만 같고 자리가 바뀐 경우(시험 A=5·B=2 → A=2·B=5)와 날짜의 일·월이 바뀐 경우도 잡는다.
 * - missing: 원문에서 제자리에 맞는 값을 번역본에서 찾지 못함 (바뀌었거나, 자리가 바뀌었거나, 시험 항목이 빠짐)
 * - extra: 번역본에서 원문과 제자리로 맞지 않는 값
 * - ai_source: AI가 돌려준 원문 칸이 업로드 원문과 다른 값
 * partial: 원본 일부 쪽을 글자로 읽지 못했으면(스캔 쪽) 번역본에만 있는 값은 그 쪽에서 왔을 수 있어 보지 않는다
 */
/** pair_mismatch: 시험명과 결과의 짝이 원문과 다름 / pair_unverified: 시험명이 번역돼 같은 시험인지 자동으로 판정할 수 없음 → 직접 확인 필요 */
/** column_mismatch: 값이 원문과 다른 칸(열)에 있음 */
/** missing_lines: 원본 파일에는 있는데 번역본(AI가 옮긴 원문 칸)에서 찾을 수 없는 줄 → 통째로 빠졌을 수 있어 직접 확인 */
/** result_unverified: 한 칸(문단)에 여러 시험의 판정이 있는데 어느 판정이 어느 시험의 것인지 정할 수 없음 → 직접 확인 */
export type SourceCheck = { available: boolean; partial: boolean; missing: SourceItem[]; extra: SourceItem[]; fixes: SourceFix[]; /** 낱말 목록으로 읽은 것이 원문과 다름 (주황 '직접 확인'. 고칠 곳 수 count에는 세지 않는다. pair_mismatch도 같다) */ soft_fixes: SourceFix[]; ai_source: SourceItem[]; pair_mismatch: PairIssue[]; column_mismatch: PairIssue[]; /** 칸 구분이 어림인 원문(PDF 글자)에서 한 행만 칸 수가 원본과 달라 값이 다른 열로 밀렸을 수 있음 → 주황 '직접 확인' (count에 세지 않음) */ column_unsure: PairIssue[]; pair_unverified: PairIssue[]; result_unverified: PairIssue[]; missing_lines: string[]; lost_rows: string[]; count: number };

const norm_text = (text: string) => text.replace(/\s+/g, " ").trim().toLowerCase();

/**
 * 번역본에서 값이 있는 칸(문단)을 찾는다: [바로 가기]로 그 칸으로 이동하기 위해.
 * value가 들어 있는 칸 중 그 줄(line)과 같은 줄을 먼저, 없으면 value가 처음 나오는 칸. value 없이 줄로만 찾을 수도 있다.
 */
export function locate(blocks: DocBlock[], value: string, side: "source" | "target", line = "") {
  const want = norm_text(line);
  const same_line = (text: string) => Boolean(want) && (norm_text(text) === want || norm_text(text).includes(want) || want.includes(norm_text(text)));
  let first: string | null = null;
  let best: string | null = null;
  for (const block of blocks) {
    if (block.kind === "table") {
      block.rows.forEach((row, r) => {
        const row_text = row.cells.map((cell) => cell[side]).join(" | ");
        row.cells.forEach((cell, c) => {
          const key = cell_key(block.id, r, c);
          if (value && cell[side].includes(value)) {
            first ??= key;
            if (same_line(row_text)) best ??= key;
          }
        });
        if (!value && same_line(row_text)) best ??= cell_key(block.id, r, Math.max(0, row.cells.findIndex((cell) => cell[side].trim())));
      });
    } else if (block.kind !== "signature") {
      const text = block[side];
      if (value && text.includes(value)) {
        first ??= block.id;
        if (same_line(text)) best ??= block.id;
      } else if (!value && same_line(text)) best ??= block.id;
    }
  }
  return best ?? first;
}

/** 줄의 항목 이름: 표 줄은 첫 칸, 문단 줄은 ':' 앞 (예: 'Fat | 0.12%' → fat, '분석일: 2026년 12월 2일' → 분석일) */
const label_of = (line: string) => norm_text(line.split(" | ")[0].split(/[:：]/)[0]);

/**
 * 고칠 곳을 짝지을 '자리'와 [바로 가기] 위치: 표는 같은 행, 문단은 같은 문단(원문·번역 줄 수가 같으면 같은 줄).
 * 값이 빠진 쪽은 원문 칸에서, 새로 생긴 쪽은 번역 칸에서 찾는다. 아래 순서로 찾고, 못 찾으면 null(짝짓지 않음):
 * ① 그 줄과 같은 줄에 값이 있는 칸 ② 그 줄과 같은 줄 ③ 항목 이름이 같은 줄(AI가 원문 값을 다르게 옮겼거나 날짜·판정처럼 글자가 바뀐 값)
 * ④ 값이 문서에 한 번만 나오면 그 칸
 */
function place_of_value(blocks: DocBlock[], item: SourceItem, side: "source" | "target") {
  const want = norm_text(item.line);
  const label = label_of(item.line);
  // 빈 줄·아주 짧은 줄(빈칸만 있는 행 등)은 어느 줄에나 '들어 있다'고 나오므로 같은 줄로 보지 않는다
  const same_line = (text: string) => {
    const mine = norm_text(text);
    if (!want || mine.replace(/[\s|]/g, "").length < 2) return false;
    return mine === want || mine.includes(want) || (mine.length >= 4 && want.includes(mine));
  };
  const same_label = (text: string) => Boolean(label) && label_of(text.replace(/\t/g, " | ")) === label;
  type Spot = { at: string; place: string; text: string; has_value: boolean };
  const spots: Spot[] = [];
  for (const block of blocks) {
    if (block.kind === "table") {
      block.rows.forEach((row, r) => {
        const text = row.cells.map((cell) => cell[side]).join(" | ");
        const with_value = row.cells.findIndex((cell) => cell[side].includes(item.value));
        const first = Math.max(0, row.cells.findIndex((cell) => cell[side].trim()));
        spots.push({ at: cell_key(block.id, r, with_value === -1 ? first : with_value), place: `${block.id}:${r}`, text, has_value: with_value !== -1 });
      });
    } else if (block.kind !== "signature") {
      // 여러 줄 문단은 원문·번역 줄 수가 같을 때만 줄 단위로 나눈다 (다르면 n번째 줄끼리 같은 자리라고 볼 수 없음)
      const lines = block[side].split("\n");
      const split = lines.length > 1 && block.source.split("\n").length === block.target.split("\n").length;
      if (!split) spots.push({ at: block.id, place: block.id, text: block[side], has_value: block[side].includes(item.value) });
      else lines.forEach((text, i) => spots.push({ at: block.id, place: `${block.id}#${i}`, text, has_value: text.includes(item.value) }));
    }
  }
  const with_value = spots.filter((spot) => spot.has_value);
  const found =
    spots.find((spot) => spot.has_value && same_line(spot.text)) ??
    spots.find((spot) => same_line(spot.text)) ??
    spots.find((spot) => same_label(spot.text)) ??
    (with_value.length === 1 ? with_value[0] : undefined);
  return found ? { at: found.at, place: found.place } : { at: null, place: null };
}

/** 자리(place_of_value)의 글: 표 행은 칸을 탭으로 이어서, 여러 줄 문단은 그 줄, 문단은 전체 */
function text_of_place(blocks: DocBlock[], place: string, side: "source" | "target") {
  const [head, line] = place.split("#");
  const [id, row] = head.split(":");
  const block = blocks.find((item) => item.id === id);
  if (!block) return "";
  if (block.kind === "table") return row === undefined ? "" : (block.rows[Number(row)]?.cells.map((cell) => cell[side]).join("\t") ?? "");
  if (block.kind === "signature") return "";
  return line === undefined ? block[side] : (block[side].split("\n")[Number(line)] ?? "");
}

/** 글을 이어 붙인 위치 → 자리(표 행 'b2:3', 여러 줄 문단의 줄 'b5#1', 문단 'b5')와 [바로 가기] 칸('b2:3:1')·문단('b5') */
type Spot = { start: number; end: number; place: string; at: string };

/** joined()와 같은 순서·글자로 번역본(AI 원문) 글을 이어 붙이고, 글자 위치마다 자리와 칸을 기록한다 */
function layout(blocks: DocBlock[], side: "source" | "target") {
  const spots: Spot[] = [];
  const parts: string[] = [];
  let pos = 0;
  for (const block of blocks) {
    if (block.kind === "signature") continue;
    if (block.kind === "table") {
      block.rows.forEach((row, r) => {
        let at = pos;
        row.cells.forEach((cell, c) => {
          spots.push({ start: at, end: at + cell[side].length, place: `${block.id}:${r}`, at: cell_key(block.id, r, c) });
          at += cell[side].length + 1;
        });
        const line = row.cells.map((cell) => cell[side]).join("\t");
        parts.push(line);
        pos += line.length + 1;
      });
      continue;
    }
    // 여러 줄 문단은 원문·번역 줄 수가 같을 때만 줄 단위 자리로 나눈다 (다르면 n번째 줄끼리 같은 자리라고 볼 수 없음)
    const text = block[side];
    if (text.includes("\n") && block.source.split("\n").length === block.target.split("\n").length) {
      let at = pos;
      text.split("\n").forEach((line, i) => {
        spots.push({ start: at, end: at + line.length, place: `${block.id}#${i}`, at: block.id });
        at += line.length + 1;
      });
    } else spots.push({ start: pos, end: pos + text.length, place: block.id, at: block.id });
    parts.push(text);
    pos += text.length + 1;
  }
  const spot_at = (index: number) => spots.find((spot) => index >= spot.start && index < spot.end) ?? spots.find((spot) => index >= spot.start && index <= spot.end) ?? null;
  return { text: parts.join("\n"), spots, spot_at };
}

/**
 * 업로드 원본의 줄마다 번역본의 자리를 찾는다. AI가 옮긴 원문 줄과 글자·숫자로 맞춘다(순서를 지키는 가장 긴 짝, LCS).
 * 같은 내용의 줄이 여럿이어도 순서대로 짝지어지므로 '몇 번째 줄'인지 구분된다 (첫 줄로 몰리지 않음).
 * 맞지 않은 줄(AI가 원문 값을 다르게 옮김·줄을 합침)은 앞뒤로 맞은 줄 사이에서 찾는다:
 * 줄 수가 같으면 순서대로, 아니면 항목 이름이 같은 줄, 사이에 AI 줄이 하나뿐이면 그 줄
 */
function align_source_lines(source_lines: string[], ai: ReturnType<typeof layout>) {
  const ai_lines: { text: string; place: string | null }[] = [];
  let pos = 0;
  for (const line of ai.text.split("\n")) {
    ai_lines.push({ text: line, place: ai.spot_at(pos)?.place ?? null });
    pos += line.length + 1;
  }
  const a = source_lines.map(plain);
  const b = ai_lines.map((line) => plain(line.text));
  const n = a.length;
  const m = b.length;
  const match: number[] = new Array(n).fill(-1);
  // 아주 긴 문서는 표를 만들지 않고(메모리) 아래 사이 줄 맞춤과 값으로 찾기(place_of_value)에 맡긴다
  if ((n + 1) * (m + 1) <= 4_000_000) {
    const table = new Uint16Array((n + 1) * (m + 1));
    for (let i = n - 1; i >= 0; i -= 1) {
      for (let j = m - 1; j >= 0; j -= 1) {
        table[i * (m + 1) + j] = a[i] && a[i] === b[j] ? table[(i + 1) * (m + 1) + j + 1] + 1 : Math.max(table[(i + 1) * (m + 1) + j], table[i * (m + 1) + j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (a[i] && a[i] === b[j]) match[i++] = j++;
      else if (table[(i + 1) * (m + 1) + j] >= table[i * (m + 1) + j + 1]) i += 1;
      else j += 1;
    }
  }
  const label = (line: string) => label_of(line.replace(/\t/g, " | "));
  let prev_i = -1;
  let prev_j = -1;
  const anchors = [...match.flatMap((j, i) => (j === -1 ? [] : [[i, j] as const])), [n, m] as const];
  for (const [next_i, next_j] of anchors) {
    const gap_up = Array.from({ length: Math.max(0, next_i - prev_i - 1) }, (_, k) => prev_i + 1 + k).filter((u) => a[u]);
    const gap_ai = Array.from({ length: Math.max(0, next_j - prev_j - 1) }, (_, k) => prev_j + 1 + k).filter((k) => b[k]);
    if (gap_up.length && gap_ai.length) {
      if (gap_up.length === gap_ai.length) gap_up.forEach((u, k) => (match[u] = gap_ai[k]));
      else
        for (const u of gap_up) {
          const same = gap_ai.find((k) => label(source_lines[u]) && label(ai_lines[k].text) === label(source_lines[u]));
          if (same !== undefined) match[u] = same;
          else if (gap_ai.length === 1) match[u] = gap_ai[0];
        }
    }
    prev_i = next_i;
    prev_j = next_j;
  }
  return match.map((k) => (k === -1 ? null : ai_lines[k].place));
}

/** 자리 안에서 [바로 가기]로 갈 칸: 표 행이면 조건에 맞는 칸(없으면 글자가 있는 첫 칸), 문단이면 그 문단 */
function cell_in_place(blocks: DocBlock[], place: string, pick: (cell: DocCell, c: number) => boolean): string;
function cell_in_place(blocks: DocBlock[], place: string, pick: (cell: DocCell, c: number) => boolean, fallback: false): string | null;
function cell_in_place(blocks: DocBlock[], place: string, pick: (cell: DocCell, c: number) => boolean, fallback = true) {
  const [head] = place.split("#");
  const [id, r] = head.split(":");
  const block = blocks.find((item) => item.id === id);
  if (block?.kind !== "table" || r === undefined) return id;
  const row = block.rows[Number(r)];
  if (!row) return id;
  const c = row.cells.findIndex(pick);
  if (c === -1 && !fallback) return null;
  return cell_key(id, Number(r), c !== -1 ? c : Math.max(0, row.cells.findIndex((cell) => cell.target.trim())));
}
const has_value = (text: string, value: string) => ordered_tokens(text, true).some((token) => token.value === value);

/** 고칠 곳 한 줄('번역 글자 → 원문')이 가리키는 칸: 번역에서 고칠 글자가 있는 칸, 빠진 값이면 원문에서 그 값이 있는 칸 */
function cell_of_fix(blocks: DocBlock[], place: string, text: string) {
  const [from, to = ""] = text.split(" → ");
  const want = to.replace(/\s*\(.*\)$/, "");
  // 빠진 값은 원문 칸에 그 값이 있는데 번역 칸에는 없는 칸을 먼저 (규격 '불검출 / 25 g'·결과 '불검출'에서 결과 칸이 빈 경우 결과 칸)
  if (from === "(빠짐)" && want && want !== "(지우기)") {
    const lacking = cell_in_place(blocks, place, (cell) => has_value(cell.source, want) && !has_value(cell.target, want), false);
    if (lacking) return lacking;
  }
  return cell_in_place(blocks, place, (cell) => (from !== "(빠짐)" && has_value(cell.target, from)) || (!!want && want !== "(지우기)" && from === "(빠짐)" && has_value(cell.source, want)));
}

/**
 * 한 자리(표 행·문단 줄)의 원본 글과 번역 글을 다시 비교한 고칠 곳. 표 행은 칸마다 비교해 고칠 곳마다 그 칸을 가리킨다
 * (같은 행에서 규격 10 → 11, 결과 20 → 22로 바뀌면 '11 → 10'은 규격 칸, '22 → 20'은 결과 칸).
 * 업로드 원본 줄의 칸 수가 번역본 행과 다르면(PDF 글자 간격으로 나눈 줄 등) 행 전체로 비교하고, 고칠 글자가 있는 칸을 찾는다.
 */
/** 표 칸(at = id:행:열)의 원문과 번역에서 읽은 값이 순서만 다르고 종류·개수는 같은지 */
function same_values_in_cell(blocks: DocBlock[], at: string) {
  const [id, r, c] = at.split(":");
  const block = blocks.find((item) => item.id === id);
  const cell = block?.kind === "table" && c !== undefined ? block.rows[Number(r)]?.cells[Number(c)] : undefined;
  if (!cell || !cell.source.trim() || !cell.target.trim()) return false;
  const bag = (text: string) => ordered_tokens(text, true).map((token) => `${token.kind}:${token.value}`).sort().join("|");
  return bag(cell.source) === bag(cell.target);
}

function recheck_place(blocks: DocBlock[], place: string, source: string, target: string, from_upload: boolean, kinds: Set<string>) {
  const out: { text: string; at: string; kind: string; soft?: boolean }[] = [];
  const keep = (issue: VerifyIssue) => kinds.has(issue.kind) && !issue.key.startsWith("pair");
  const [head] = place.split("#");
  const [id, r] = head.split(":");
  const block = blocks.find((item) => item.id === id);
  if (block?.kind === "table" && r !== undefined) {
    const row = block.rows[Number(r)];
    if (!row) return out;
    const upload_cells = source.split("\t");
    const cells = !from_upload ? row.cells.map((cell) => cell.source) : upload_cells.length === row.cells.length ? upload_cells : null;
    if (cells) {
      row.cells.forEach((cell, c) => {
        const at = cell_key(id, Number(r), c);
        // 원문이 빈칸인데 번역에 값을 쓴 칸 (칸 대조는 원문이 빈 칸을 보지 않으므로 여기서 본다)
        if (!(cells[c] ?? "").trim()) {
          for (const token of ordered_tokens(cell.target)) if (kinds.has(token.kind)) out.push({ text: `${token.value} → (지우기)`, at, kind: token.kind, soft: token.kind === "result" || !!token.word });
          return;
        }
        for (const issue of verify_pair(cells[c] ?? "", cell.target).filter(keep)) for (const text of issue.fixes ?? []) out.push({ text, at, kind: issue.kind, soft: issue.soft });
      });
      if (out.length) return out;
    }
    for (const issue of verify_pair(source, target).filter(keep)) for (const text of issue.fixes ?? []) out.push({ text, at: cell_of_fix(blocks, place, text), kind: issue.kind, soft: issue.soft });
    return out;
  }
  for (const issue of verify_pair(source, target).filter(keep)) for (const text of issue.fixes ?? []) out.push({ text, at: id, kind: issue.kind, soft: issue.soft });
  return out;
}

/** 글 안의 시험 이름(짝을 보는 시험)과 판정·검출 낱말을 나온 순서대로 (언어가 달라도 같은 뜻이면 같은 값) */
function judgement_order(text: string) {
  pair_name_re ??= new RegExp(test_items.filter((item) => pair_test_ids.has(item.id)).map((item) => `(?:${item.re.source})`).join("|"), "giu");
  const names = [...text.matchAll(pair_name_re)].map((match) => ({ index: match.index ?? 0, value: `name:${test_items.find((item) => pair_test_ids.has(item.id) && item.re.test(match[0]))?.id ?? match[0].toLowerCase()}` }));
  const results = ordered_tokens(text, true)
    .filter((token) => token.kind === "result" || token.kind === "detection")
    .map((token) => ({ index: token.index, value: `${token.kind}:${token.value}` }));
  return [...names, ...results].sort((a, b) => a.index - b.index).map((item) => item.value).join(" ");
}

/** 한 자리의 원문과 번역이 시험 이름·판정을 같은 순서로 적었는지: 표 행은 칸마다(원문 칸 ↔ 번역 칸), 문단은 글 전체 */
function same_judgement_order(blocks: DocBlock[], place: string, source: string, target: string) {
  const [head] = place.split("#");
  const [id, r] = head.split(":");
  const block = blocks.find((item) => item.id === id);
  const row = block?.kind === "table" && r !== undefined ? block.rows[Number(r)] : undefined;
  if (row) {
    // 업로드 원본 줄의 칸 수가 번역본 행과 같으면 그 칸과, 아니면 AI가 옮겨 적은 원문 칸과 견준다
    const upload = source.split("	");
    const cells = upload.length === row.cells.length ? upload : row.cells.map((cell) => cell.source);
    return row.cells.every((cell, c) => judgement_order(cells[c] ?? "") === judgement_order(cell.target));
  }
  return judgement_order(source) === judgement_order(target);
}

/**
 * 원본 대조의 고칠 곳과 '시험별 판정 직접 확인'. 문서 전체를 읽는 순서로 맞춘 결과(missing·extra)를 자리(표 행·문단 줄)별로 모은 뒤,
 * 그 자리의 업로드 원본 줄과 번역 줄을 다시 비교해 '번역 → 원문'으로 쓴다:
 * - 같은 자리에서 바뀐 값은 한 줄(0.1 → 0.01), 자리가 다르면 따로(포장 수량 '(빠짐) → 24', 보관 방법 '241 → (지우기)')
 * - 고칠 곳마다 그 값이 있는 칸으로 [바로 가기]. 같은 내용의 행이 둘이면 실제로 바뀐 행만 (자리는 업로드 원본 줄 순서로 정함)
 * - 두 행의 값이 서로 바뀐 경우(A=5·B=2 → A=2·B=5)도 행마다 '2 → 5', '5 → 2'
 * - 한 자리에 여러 시험의 판정이 있으면 시험별로 비교한다: 서로 바뀌면 '리스테리아: 음성 → 양성', 짝을 정할 수 없으면 직접 확인(manual).
 *   번역에서 시험 순서만 바뀐 것(Listeria positive, Salmonella negative)은 시험별 판정이 같으면 경고하지 않는다
 * 자리를 찾지 못한 값은 따로 한 줄씩 둔다
 */
function source_fixes(missing: SourceItem[], extra: SourceItem[], blocks: DocBlock[], source_text: string, source_of_place: Map<string, string>, target_places: string[]) {
  const fixes: SourceFix[] = [];
  const manual: PairIssue[] = [];
  const groups = new Map<string, { missing: SourceItem[]; extra: SourceItem[] }>();
  const add = (item: SourceItem, side: "source" | "target") => {
    const found = item.place ? { place: item.place, at: item.at ?? null } : place_of_value(blocks, item, side);
    // 자리를 못 찾은 값은 한 줄씩 (짝짓지 않음)
    const key = found.place ?? `?${groups.size}`;
    if (!groups.has(key)) groups.set(key, { missing: [], extra: [] });
    groups.get(key)![side === "source" ? "missing" : "extra"].push({ ...item, place: found.place, at: found.at });
  };
  missing.forEach((item) => add(item, "source"));
  extra.forEach((item) => add(item, "target"));
  const show = (text: string) => text.replace(/\t/g, " | ").replace(/\s+/g, " ").trim();
  const order = [...target_places, ...[...groups.keys()].filter((key) => !target_places.includes(key))];
  // 비교 기호 짝 고침(≤ 3 → ≥ 3)은 그 자리를 다시 비교할 때(recheck_place) 또 나오므로 한 번만 센다
  const bound = new Set<string>();
  const bind = (text: string, line: string, at: string, soft: boolean) => {
    if (bound.has(`${at}|${text}`)) return;
    bound.add(`${at}|${text}`);
    fixes.push({ text, line, at, ...(soft ? { soft: true } : {}) });
  };
  for (const place of order) {
    const group = groups.get(place);
    const real = !place.startsWith("?");
    const uploaded = real ? source_of_place.get(place) : undefined;
    const source = real ? (uploaded ?? text_of_place(blocks, place, "source")) : "";
    const target = real ? text_of_place(blocks, place, "target") : "";
    const pair = real && source.trim() && target.trim() ? pair_check(source, target) : { state: "none" as const, fixes: [] };
    const add_pair = () => {
      const at = cell_in_place(blocks, place, (cell) => ordered_tokens(cell.target, true).some((token) => token.kind === "result"));
      if (pair.state === "mismatch") for (const text of pair.fixes) fixes.push({ text, line: show(target), at, soft: true });
      // 원문과 번역이 칸마다(문단은 글 전체) 시험 이름·판정을 같은 순서로 적었으면 바뀐 것이 없다 → 직접 확인으로 보내지 않는다
      // (2026-12-09 담당자 요청: 'Negative / Negative → Négatif / Négatif'처럼 그대로 옮긴 칸에 '직접 확인'이 떠, 무엇이 틀렸는지 알 수 없었음)
      if (pair.state === "check" && !same_judgement_order(blocks, place, source, target)) manual.push({ source: show(source), target: show(target), at });
    };
    // 괄호 짝: 표 행은 칸마다(업로드 원본 줄의 칸 수가 같으면 그 칸, 아니면 원문 칸), 문단은 자리 전체
    if (real && target.trim()) {
      const [head] = place.split("#");
      const [id, r] = head.split(":");
      const block = blocks.find((item) => item.id === id);
      const row = block?.kind === "table" && r !== undefined ? block.rows[Number(r)] : undefined;
      if (row) {
        const upload_cells = uploaded?.split("\t");
        row.cells.forEach((cell, c) => {
          const cell_source = upload_cells && upload_cells.length === row.cells.length ? upload_cells[c] : cell.source;
          for (const text of name_fixes(cell_source, cell.target)) fixes.push({ text, line: show(target), at: cell_key(id, Number(r), c) });
          for (const text of comparator_bind_fixes(cell_source, cell.target)) bind(text, show(target), cell_key(id, Number(r), c), has_word_comparator(cell_source, cell.target));
        });
      } else {
        for (const text of name_fixes(source, target)) fixes.push({ text, line: show(target), at: id });
        for (const text of comparator_bind_fixes(source, target)) bind(text, show(target), id, has_word_comparator(source, target));
      }
    }
    if (!group) {
      add_pair();
      continue;
    }
    const kinds = new Set<string>([...group.missing, ...group.extra].map((item) => item.kind));
    const line = group.extra[0]?.line ?? group.missing[0]?.line ?? "";
    const found = real ? recheck_place(blocks, place, source, target, uploaded !== undefined, kinds) : [];
    for (const fix of found) if (!bound.has(`${fix.at}|${fix.text}`)) fixes.push({ text: fix.text, line, at: fix.at, ...(fix.soft ? { soft: true } : {}) });
    // 판정 개수는 같고 순서만 다르면 시험별 짝으로 판단한다 (서로 바뀜 → 고칠 곳, 짝 불명 → 직접 확인, 시험별로 같음 → 경고 없음)
    const by_pair = !found.some((fix) => fix.kind === "result") && pair.state !== "none";
    if (by_pair) add_pair();
    // 그 자리를 다시 비교해 고칠 곳을 찾았으면 그것만 쓴다: 문서 전체 순서 맞춤에서 생긴 나머지(두 행의 값이 서로 바뀌면 같이 밀린 '%' 등)는 실제로 고칠 곳이 아니다
    if (found.length || by_pair) continue;
    // 문단(줄)은 다시 비교해 값이 모두 같으면 낱말 순서만 다른 것이다 (Salmonella not detected in 25 g ↔ 25 g 중 살모넬라 불검출): 경고하지 않는다.
    // 표 행은 행 순서가 원본과 달라진 것이므로 아래에서 '(원본과 순서가 다름)'으로 알린다
    if (real && !place.split("#")[0].includes(":")) continue;
    for (const kind of kinds) {
      // 그 자리만 다시 봐서는 다른 점이 없으면(행 순서가 바뀐 경우 등) 문서 순서로 찾은 값을 그대로 쓴다
      const pairs = fixes_of(
        group.missing.filter((item) => item.kind === kind),
        group.extra.filter((item) => item.kind === kind),
        source_text,
        () => "same",
      );
      // 같은 값끼리 짝지어지면(5 → 5) 값은 맞고 자리(순서)만 원본과 다른 것
      for (const fix of pairs) {
        const [from, to] = fix.text.split(" → ");
        // 같은 칸 안에서 낱말 순서만 바뀐 값(900 kcal per 100 g → 100 g당 900 kcal)은 틀린 것이 아니다: 그 칸의 원문과 번역에서 읽은 값이 같으면 알리지 않는다
        if (from === to && fix.item.at && same_values_in_cell(blocks, fix.item.at)) continue;
        const soft = kind === "result" || (kind === "comparator" && !comparator_symbol_re.test(fix.item.line));
        fixes.push({ text: from === to ? `${to} (원본과 순서가 다름)` : fix.text, line: fix.item.line, at: fix.item.at ?? null, ...(soft ? { soft: true } : {}) });
      }
    }
  }
  return { fixes, manual };
}

/** 글자·숫자만 남긴 비교용 문자열 (띄어쓰기·줄바꿈·문장부호·대소문자 차이는 무시) */
const plain = (text: string) => text.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const page_line_re = /^(?:page|p\.|페이지|trang)\s*\d+|^\d+\s*(?:\/|of|de)\s*\d+$/iu;

/**
 * 숫자가 없는 문장(주의 문구·설명·결론)이 번역에서 통째로 빠졌는지: 원본 파일의 줄마다 번역본 원문 칸들(서명 칸 포함)에서 찾는다.
 * 낱말 2개 이상·글자 6자 이상인 줄만 보고, 쪽 번호 줄과 앱이 넣는 표시 글은 뺀다. 원본 일부 쪽을 글자로 읽지 못했으면(AI가 파일을 직접 읽음) 보지 않는다.
 */
function find_missing_lines(source_text: string, blocks: DocBlock[]) {
  // 숫자는 빼고 글자로만 찾는다: 숫자가 다른 줄(0.01 → 0.1)은 값 대조가 이미 잡으므로 '줄이 빠짐'으로 한 번 더 세지 않는다
  const letters = (value: string) => plain(value).replace(/\p{N}/gu, "");
  const ai_plain = letters(
    blocks.flatMap((block) => (block.kind === "table" ? block.rows.flatMap((row) => row.cells.map((cell) => cell.source)) : [block.source])).join(" "),
  );
  const out: string[] = [];
  for (const raw of source_text.split("\n")) {
    const line = raw.replace(/\t/g, " | ").replace(/\s+/g, " ").trim();
    // 이 앱이 넣는 표시('[서명·직인 — 원본 참조]'·'[원문 확인 필요]')는 원본 내용이 아니므로 빼고 본다.
    // 예전 내보내기 파일(서명 칸이 'Signature & Seal:: [서명·직인 — 원본 참조]')을 원본으로 다시 올렸을 때 줄이 빠졌다고 잘못 알리지 않게 (2026-12-08 담당자 요청)
    const content = line.split(signature_note).join(" ").split(unclear_mark).join(" ").trim();
    // 낱말 2개 기준의 예외 (2026-12-11 무작위 시험):
    // - 띄어쓰기 없는 한자·가나·태국 문자 줄은 문장 전체가 한 낱말로 세져 통째로 빠져도 못 잡았다 → 그 글자가 있으면 글자 수(6자)로만 본다
    // - 시험 이름이 낱말 하나인 표 행(Moisture | ≤ 16 % | 5.9 %)이 빠지면 '빠진 줄' 대신 흩어진 고칠 곳이 됐다 → 칸으로 나뉘고 값이 있는 줄도 본다
    const words = (content.match(/\p{L}{2,}/gu) ?? []).length;
    const unspaced = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u.test(content);
    const value_row = raw.includes("\t") && /\d/.test(content) && words >= 1;
    if ((words < 2 && !unspaced && !value_row) || page_line_re.test(content)) continue;
    const key = letters(content);
    // 값이 있는 표 행은 이름이 짧아도(钠·pH·수분) 본다: 6자 기준이면 통째로 빠진 행이 흩어진 고칠 곳이 되고, 빠진 기호가 맞는 칸을 빨갛게 했다
    if (key.length < (value_row ? 2 : 6) || ai_plain.includes(key) || out.includes(line)) continue;
    out.push(line);
  }
  return out;
}

const line_at = (text: string, index: number) => {
  const start = text.lastIndexOf("\n", index - 1) + 1;
  const end = text.indexOf("\n", index);
  return text.slice(start, end === -1 ? undefined : end).replace(/\t/g, " | ").replace(/\s+/g, " ").trim();
};

/** 두 값 목록을 순서까지 맞춰 보고, 짝을 찾지 못한 값을 돌려준다 */
function ordered_diff(a: Token[], b: Token[]) {
  // 값마다 번호를 매겨 두고 번호로 비교한다 (표를 채우는 이중 반복 안에서 글자를 만들지 않게)
  const ids = new Map<string, number>();
  const id_of = (token: Token) => {
    const key = `${token.kind}:${token.value}`;
    if (!ids.has(key)) ids.set(key, ids.size);
    return ids.get(key)!;
  };
  const all_a = Int32Array.from(a, id_of);
  const all_b = Int32Array.from(b, id_of);
  // 앞뒤로 같은 값은 표 없이 짝짓는다: 2,500행 표에서 (n+1)(m+1) 표가 수백 MB·수 초가 되던 것 (2026-12-11 무작위 시험)
  let head = 0;
  while (head < all_a.length && head < all_b.length && all_a[head] === all_b[head]) head += 1;
  let tail = 0;
  while (tail < all_a.length - head && tail < all_b.length - head && all_a[all_a.length - 1 - tail] === all_b[all_b.length - 1 - tail]) tail += 1;
  const ka = all_a.subarray(head, all_a.length - tail);
  const kb = all_b.subarray(head, all_b.length - tail);
  const n = ka.length;
  const m = kb.length;
  const only_a: Token[] = [];
  const only_b: Token[] = [];
  // 가운데가 아직 너무 크면 순서 없이 개수로만 맞춘다 (문서가 통째로 다른 경우라 어느 값이 빠졌는지 자리는 덜 정확해도 된다)
  if ((n + 1) * (m + 1) > 4_000_000) {
    const left = new Map<number, number>();
    for (const id of kb) left.set(id, (left.get(id) ?? 0) + 1);
    ka.forEach((id, k) => {
      const count = left.get(id) ?? 0;
      if (count > 0) left.set(id, count - 1);
      else only_a.push(a[head + k]);
    });
    const right = new Map<number, number>();
    for (const id of ka) right.set(id, (right.get(id) ?? 0) + 1);
    kb.forEach((id, k) => {
      const count = right.get(id) ?? 0;
      if (count > 0) right.set(id, count - 1);
      else only_b.push(b[head + k]);
    });
    return { only_a, only_b };
  }
  const table = new Uint32Array((n + 1) * (m + 1));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      table[i * (m + 1) + j] = ka[i] === kb[j] ? table[(i + 1) * (m + 1) + j + 1] + 1 : Math.max(table[(i + 1) * (m + 1) + j], table[i * (m + 1) + j + 1]);
    }
  }
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (ka[i] === kb[j]) {
      i += 1;
      j += 1;
    } else if (table[(i + 1) * (m + 1) + j] >= table[i * (m + 1) + j + 1]) only_a.push(a[head + i++]);
    else only_b.push(b[head + j++]);
  }
  while (i < n) only_a.push(a[head + i++]);
  while (j < m) only_b.push(b[head + j++]);
  return { only_a, only_b };
}

/**
 * 같은 값이 이어진 행이 여럿이면(리스테리아·대장균 모두 '불검출 / 25 g | 불검출') 문서 순서 대조만으로는 어느 행에서 값이 빠졌는지 정할 수 없다.
 * 빠진 값이 가리키는 칸의 번역에 그 값이 원문만큼 그대로 있으면, 원문 칸보다 번역 칸에 그 값이 적은 다른 표 칸(빈 칸·[원문 확인 필요])으로 옮긴다
 */
function move_to_short_cell(missing: SourceItem[], blocks: DocBlock[]) {
  if (!missing.length) return missing;
  const tokens_of = new Map<string, Token[]>();
  const count_of = (text: string, value: string) => {
    if (!tokens_of.has(text)) tokens_of.set(text, ordered_tokens(text, true));
    return tokens_of.get(text)!.filter((token) => token.value === value).length;
  };
  const cell_at = (key: string | null | undefined) => {
    const [id, r, c] = (key ?? "").split(":");
    const block = blocks.find((item) => item.id === id);
    return block?.kind === "table" && c !== undefined ? block.rows[Number(r)]?.cells[Number(c)] : undefined;
  };
  const claimed = new Map<string, number>();
  const short_by = (key: string, cell: DocCell, value: string) => count_of(cell.source, value) - count_of(cell.target, value) - (claimed.get(`${key}|${value}`) ?? 0);
  return missing.map((item) => {
    const here = cell_at(item.at);
    if (!here || !item.at) return item;
    if (short_by(item.at, here, item.value) > 0) {
      claimed.set(`${item.at}|${item.value}`, (claimed.get(`${item.at}|${item.value}`) ?? 0) + 1);
      return item;
    }
    for (const block of blocks) {
      if (block.kind !== "table") continue;
      for (const [r, row] of block.rows.entries()) {
        if (row.header) continue;
        for (const [c, cell] of row.cells.entries()) {
          const key = cell_key(block.id, r, c);
          if (short_by(key, cell, item.value) <= 0) continue;
          claimed.set(`${key}|${item.value}`, (claimed.get(`${key}|${item.value}`) ?? 0) + 1);
          return { ...item, at: key, place: `${block.id}:${r}`, line: row.cells.map((one) => one.source).join(" | ") };
        }
      }
    }
    return item;
  });
}

function check_core(source_text: string | null, blocks: DocBlock[], partial = false, strict_columns = false): SourceCheck {
  const empty: SourceCheck = { available: Boolean(source_text?.trim()), partial, missing: [], extra: [], fixes: [], soft_fixes: [], ai_source: [], pair_mismatch: [], column_mismatch: [], column_unsure: [], pair_unverified: [], result_unverified: [], missing_lines: [], lost_rows: [], count: 0 };
  if (!source_text?.trim() || !has_any_target(blocks)) return empty;
  const target = layout(blocks, "target");
  const ai_layout = layout(blocks, "source");
  const target_text = target.text;
  const ai_text = ai_layout.text;
  // 업로드 원본의 줄 → 번역본의 자리 (같은 내용의 행이 여럿이어도 몇 번째 행인지 구분)
  const source_lines = source_text.split("\n");
  const line_places = align_source_lines(source_lines, ai_layout);
  const line_starts: number[] = [];
  source_lines.reduce((start, line) => (line_starts.push(start), start + line.length + 1), 0);
  const source_line_of = (index: number) => {
    let u = 0;
    while (u + 1 < line_starts.length && line_starts[u + 1] <= index) u += 1;
    return u;
  };
  // 업로드 원본의 값: 그 줄의 자리, 칸은 원본 줄의 같은 칸(칸 수가 같을 때) 또는 원문 칸에 그 값이 있는 칸
  const source_spot = (token: Token) => {
    const u = source_line_of(token.index);
    const place = line_places[u];
    if (!place) return { place: null, at: null };
    const upload_cells = source_lines[u].split("\t");
    const column = (source_lines[u].slice(0, token.index - line_starts[u]).match(/\t/g) ?? []).length;
    const [head] = place.split("#");
    const [id, r] = head.split(":");
    const block = blocks.find((item) => item.id === id);
    const row = block?.kind === "table" && r !== undefined ? block.rows[Number(r)] : undefined;
    const at = row && upload_cells.length === row.cells.length ? cell_key(id, Number(r), column) : cell_in_place(blocks, place, (cell) => has_value(cell.source, token.value));
    return { place, at };
  };
  // 번역본(AI 원문)의 값: 글자 위치로 자리와 칸을 바로 안다
  const spot_of = (token: Token, where: ReturnType<typeof layout>) => {
    const spot = where.spot_at(token.index);
    return { place: spot?.place ?? null, at: spot?.at ?? null };
  };
  const aside = set_aside_unsure(ordered_tokens(source_text, true), ordered_tokens(target_text, true), (s_token, t_token) => {
    const at = source_spot(s_token).place;
    return at !== null && at === spot_of(t_token, target).place;
  });
  // 불검출 기호(ND·N.D.)는 원본·번역 대조에서도 뺀다 (verify_pair와 같은 결정). 원본과 AI가 읽은 원문의 대조(아래 ai)는 같은 언어라 그대로 본다
  const original_all = aside.source.filter((token) => !is_nd(token));
  const target_all = aside.target.filter((token) => !is_nd(token));
  const original = original_all.filter((token) => !token.prose);
  const diff = ordered_diff(original, target_all.filter((token) => !token.prose));
  // 긴 문장 속 판정·비교 낱말: 뒤바뀐 경우(음성 → 양성)만 더한다. 원본 일부 쪽을 읽지 못했으면 번역에만 있는 값을 볼 수 없어 더하지 않는다
  const settled = settle_prose(diff.only_a, diff.only_b, original_all.filter((token) => token.prose), target_all.filter((token) => token.prose), !partial);
  const missing = move_to_short_cell(
    [...settled.missing].sort((a, b) => a.index - b.index).map((token) => ({ kind: token.kind, value: token.value, line: line_at(source_text, token.index), ...source_spot(token) })),
    blocks,
  );
  const extra = partial ? [] : [...settled.extra].sort((a, b) => a.index - b.index).map((token) => ({ kind: token.kind, value: token.value, line: line_at(target_text, token.index), ...spot_of(token, target) }));
  // AI 원문 칸은 업로드 원문과 같은 언어라, 양쪽 모두 맞은편(번역)에 맞춰 덜어내기 전의 값끼리 비교한다 (시험명 Detection of의 '검출'이 한쪽에만 남지 않게)
  const ai = partial ? { only_a: [], only_b: [] } : ordered_diff(ordered_tokens(source_text), ordered_tokens(ai_text));
  const ai_source = [
    ...ai.only_a.map((token) => ({ kind: token.kind, value: token.value, line: line_at(source_text, token.index), ...source_spot(token) })),
    ...ai.only_b.map((token) => ({ kind: token.kind, value: token.value, line: line_at(ai_text, token.index), ...spot_of(token, ai_layout) })),
  ];
  const source_of_place = new Map<string, string>();
  line_places.forEach((place, u) => {
    if (place) source_of_place.set(place, source_of_place.has(place) ? `${source_of_place.get(place)}\n${source_lines[u]}` : source_lines[u]);
  });
  const pairs = check_pairs(source_text, blocks, strict_columns);
  const found = source_fixes(missing, extra, blocks, source_text, source_of_place, [...new Set(target.spots.map((spot) => spot.place))]);
  let fixes = join_missing_value(found.fixes, source_text);
  // 부정어가 어디까지인지 가릴 수 없는 판정: 그 자리의 원문·번역을 '직접 확인'에 더한다
  const manual = [...found.manual];
  for (const { token, side } of aside.unsure) {
    const from_source = side === "source";
    const spot = from_source ? source_spot(token) : spot_of(token, target);
    const place = spot.place;
    const show = (text: string) => text.replace(/	/g, " | ").replace(/\s+/g, " ").trim();
    const source_line = place ? (source_of_place.get(place) ?? text_of_place(blocks, place, "source")) : from_source ? line_at(source_text, token.index) : "";
    const target_line = place ? text_of_place(blocks, place, "target") : from_source ? "" : line_at(target_text, token.index);
    if (!manual.some((item) => item.at === (spot.at ?? null) && item.source === show(source_line))) manual.push({ source: show(source_line), target: show(target_line), at: spot.at ?? null });
  }
  // 검수 완료 때와 같은 칸의 경고는 담당자가 검수 때 확인한 것이므로 뺀다 (자리를 모르는 경고는 번역본 전체가 같을 때만)
  const fresh = <T extends { at?: string | null }>(items: T[]) => items.filter((item) => !is_approved_at(blocks, item.at));
  // 번역이 빈 칸의 빠진 값('(빠짐) → 음성')은 빨강 고칠 곳으로 또 세지 않는다: 그 칸은 주황 '번역이 빈 칸'으로 이미 알린다
  // (2026-12-09 담당자 요청: 칸 하나를 비웠는데 '고칠 곳 1 · 직접 확인 1' 둘이 떠 헷갈림)
  const blank_at = (at: string | null | undefined) => {
    if (!at) return false;
    const [id, r, c] = at.split(":");
    const block = blocks.find((item) => item.id === id);
    if (block?.kind === "table") {
      const cell = block.rows[Number(r)]?.cells[Number(c)];
      return !!cell && !!cell.source.trim() && !cell.target.trim();
    }
    return !!block && block.kind !== "signature" && !!block.source.trim() && !block.target.trim();
  };
  fixes = fixes.filter((fix) => !blank_at(fix.at));
  // 낱말 목록으로 읽은 것(판정·낱말 비교 표현)은 빨강 '고칠 곳'에서 빼 주황 '직접 확인'으로 보낸다 (2026-12-09 담당자 요청: 빨강은 글자가 다른 것만)
  // 낱말로 읽은 비교 표현(고침 글에 부등호가 있는 soft)은 방향이 반대인 것만 남긴다. 판정 낱말 고침('양성 → 음성')은 그대로
  const soft_fixes = fresh(fixes.filter((fix) => fix.soft && (!comparator_symbol_re.test(fix.text) || reversed_comparator(fix.text))));
  fixes = fixes.filter((fix) => !fix.soft);
  // 칸에서 [이 경고 무시](또는 [이 변경 맞음])한 원본 파일 대조 경고는 뺀다: 같은 고침 글일 때만 (값이 또 바뀌면 다시 뜬다).
  // 2026-12-10 담당자 요청: 현지 표기(0,2)처럼 일부러 다르게 적은 값을 끌 수 없었음
  const ignored_of = (at: string | null | undefined) => {
    if (!at) return [];
    const [id, r, c] = at.split(":");
    const block = blocks.find((item) => item.id === id);
    if (block?.kind === "table") return block.rows[Number(r)]?.cells[Number(c)]?.ignored ?? [];
    return (block as { ignored?: string[] } | undefined)?.ignored ?? [];
  };
  fixes = fixes.filter((fix) => !ignored_of(fix.at).includes(file_fix_key(fix.text)));
  const columns_left = pairs.columns.filter((item) => !ignored_of(item.at).includes(file_column_key));
  const unsure_left = pairs.unsure.filter((item) => !ignored_of(item.at).includes(file_column_key));
  const ai_left = ai_source.filter((item) => !ignored_of(item.at).includes(file_fix_key(`ai:${item.value}`)));
  const kept = { missing: fresh(missing), extra: fresh(extra), fixes: fresh(fixes), ai_source: fresh(ai_left), mismatch: fresh(pairs.mismatch), columns: fresh(columns_left), unverified: fresh(pairs.unverified), manual: fresh(manual) };
  return {
    available: true,
    partial,
    missing: kept.missing,
    extra: kept.extra,
    fixes: kept.fixes,
    soft_fixes: word_checks_enabled ? soft_fixes : [],
    ai_source: kept.ai_source,
    pair_mismatch: word_checks_enabled ? kept.mismatch : [],
    column_mismatch: kept.columns,
    column_unsure: fresh(unsure_left),
    pair_unverified: kept.unverified,
    result_unverified: word_checks_enabled ? kept.manual : [],
    missing_lines: partial || all_approved(blocks) ? [] : find_missing_lines(source_text, blocks),
    lost_rows: [],
    // 고칠 곳 한 줄 = 한 곳: 같은 자리에서 바뀐 값은 한 줄(0.01 → 0.1 = 1곳), 자리가 다르면 따로(24 빠짐 + 241 생김 = 2곳)
    // 시험명과 결과의 짝(pair_mismatch)은 시험 이름 목록으로 읽은 것이라 세지 않는다 (주황 '직접 확인')
    // 다른 칸에 들어간 값 가운데 같은 칸이 이미 고칠 곳에 나온 것은 세지 않는다: 화면도 그 줄을 보이지 않아 '고칠 곳 3'인데 목록은 2줄이었다 (2026-12-11 캡처 점검)
    count: kept.fixes.length + kept.columns.filter((item) => !kept.fixes.some((fix) => fix.at !== null && item.at != null && (fix.at === item.at || fix.at.startsWith(`${item.at}:`) || item.at.startsWith(`${fix.at}:`)))).length,
  };
}

/**
 * 원본 파일과 번역본 대조. 값(숫자·단위·판정)이 있는 줄이 번역본에서 통째로 빠졌으면 그 줄은 lost_rows(빨강 '번역본에 빠진 줄')로만 알린다:
 * 줄 글자도 번역본 원문 칸에 없고 그 줄의 값도 번역본에 없을 때만. 그 줄을 뺀 원본으로 다시 대조해서, 같은 줄이
 * '고칠 곳 (빠짐) → 100'·'AI가 적은 원문이 다른 값'·'원본 파일에만 있는 줄' 세 곳에 나오고 빠진 줄의 단위가 옆 줄에 붙어
 * 멀쩡한 칸이 빨갛게 되던 것을 없앤다 (2026-12-09 담당자 요청). 글만 있는 줄은 그대로 missing_lines(주황)
 */
export function check_against_source(source_text: string | null, all_blocks: DocBlock[], partial = false, strict_columns = false): SourceCheck {
  const blocks = without_spacing_edits(without_added(all_blocks));
  const base = check_core(source_text, blocks, partial, strict_columns);
  if (!source_text || !base.missing_lines.length) return base;
  const lost = base.missing_lines.filter((line) => base.missing.some((item) => item.line === line));
  if (!lost.length) return base;
  const shown = (raw: string) => raw.replace(/\t/g, " | ").replace(/\s+/g, " ").trim();
  const reduced = source_text.split("\n").map((raw) => (lost.includes(shown(raw)) ? "" : raw)).join("\n");
  if (!reduced.trim()) return base;
  const rest = check_core(reduced, blocks, partial, strict_columns);
  return { ...rest, lost_rows: lost, count: rest.count + lost.length };
}

/**
 * 번역본에 없는 원본 쪽 (2026-12-09 담당자 요청 — 17쪽 PDF에서 AI가 성적서가 아닌 첫 쪽을 건너뛰었는데 아무 표시가 없었음).
 * AI가 원본 PDF를 직접 읽어 칸마다 쪽 번호(page)를 준 번역본만 본다. 원본 쪽수 가운데 어느 칸에도 없는 쪽을 돌려준다.
 * 쪽 번호가 없는 번역본(읽어 낸 글자로 번역)·한 쪽짜리 원본·모든 칸이 검수 완료 때 그대로인 번역본은 빈 목록.
 * 글자가 없는 쪽(빈 쪽·그림만 있는 쪽)도 여기에 나온다
 */
export function absent_pages(blocks: DocBlock[], total: number | null | undefined) {
  if (!total || total < 2 || all_approved(blocks)) return [];
  const seen = new Set(blocks.flatMap((block) => (block.page ? [block.page] : [])));
  if (!seen.size) return [];
  return Array.from({ length: total }, (_, index) => index + 1).filter((page) => !seen.has(page));
}

// ---------------- 줄 넣기 (2026-12-09 담당자 요청) ----------------
/**
 * 담당자가 직접 넣은 줄(added)은 원문이 없어 원본과 비교하지 않는다: 대조할 때만 글이 없는 것으로 본다.
 * 줄을 빼지 않고 비우기만 하므로 표의 행 번호(칸 키)는 화면과 같다
 */
function without_added(blocks: DocBlock[]): DocBlock[] {
  const kept = (unit: { target: string; plain_target?: string; approved_target?: string }) => (unit.approved_target !== undefined && unit.approved_target === (unit.plain_target ?? unit.target) ? { approved_target: "" } : {});
  if (!blocks.some((block) => (block.kind === "table" ? block.rows.some((row) => row.added) : block.added))) return blocks;
  return blocks.map((block) => {
    if (block.kind === "table") return block.rows.some((row) => row.added) ? { ...block, rows: block.rows.map((row) => (row.added ? { ...row, cells: row.cells.map((cell) => ({ source: "", target: "", ...kept(cell) })) } : row)) } : block;
    return block.added ? { id: block.id, kind: block.kind, source: "", target: "", added: true, ...kept(block) } : block;
  });
}

/** 새 칸 id: 지금 문서에 없는 n1, n2 … */
export function new_block_id(blocks: DocBlock[]) {
  let n = 1;
  while (blocks.some((block) => block.id === `n${n}`)) n += 1;
  return `n${n}`;
}

/** 표 칸에 그린 펜 획은 행 번호로 붙어 있다: 행을 넣거나 빼면 그 아래 행의 획을 같이 옮긴다 (뺀 행의 획은 지움) */
const shift_ink = (ink: InkStroke[], from: number, by: 1 | -1) =>
  ink.flatMap((stroke): InkStroke[] => {
    if (!stroke.cell || stroke.cell[0] < from) return [stroke];
    if (by === -1 && stroke.cell[0] === from) return [];
    return [{ ...stroke, cell: [stroke.cell[0] + by, stroke.cell[1]] }];
  });

const without_merge = (cell: DocCell): DocCell => {
  if (!cell.merge) return cell;
  const { merge: _merge, ...rest } = cell;
  void _merge;
  return rest;
};

/**
 * 표의 r번째 자리에 행을 넣는다 (그 자리와 아래 행은 한 칸씩 밀림).
 * 세로로 합친 칸의 가운데에 넣으면 새 행의 빈 칸도 합친 칸에 이어 붙인다 — 전에는 합침이 풀리고 새 빈 칸끼리 합쳐졌다 (2026-12-11 무작위 시험)
 */
export function insert_row(blocks: DocBlock[], id: string, r: number, cells: DocCell[], added = false): DocBlock[] {
  return blocks.map((block) => {
    if (block.id !== id || block.kind !== "table") return block;
    const below = block.rows[r];
    const joined = cells.map((cell, c) => (below?.cells[c]?.merge === "up" && !cell.source && !cell.target ? { ...cell, merge: "up" as const } : without_merge(cell)));
    return { ...block, rows: [...block.rows.slice(0, r), { header: false, cells: joined, ...(added ? { added: true } : {}) }, ...block.rows.slice(r)], ...(block.ink ? { ink: shift_ink(block.ink, r, 1) } : {}) };
  });
}

/**
 * 표의 r번째 행을 뺀다.
 * 세로로 합친 칸의 맨 위 행을 빼면 바로 아래 행이 합친 칸의 맨 위가 된다 — 전에는 아래 칸의 '위와 합침'이 그 위의 다른 칸(머리 칸 등)에 붙었다 (2026-12-11 무작위 시험)
 */
export function remove_row(blocks: DocBlock[], id: string, r: number): DocBlock[] {
  return blocks.map((block) => {
    if (block.id !== id || block.kind !== "table") return block;
    const gone = block.rows[r];
    const rows = block.rows.flatMap((row, index) => {
      if (index === r) return [];
      if (index !== r + 1 || !gone) return [row];
      // 뺀 행이 합친 칸의 맨 위(위와 합치지 않은 칸)였던 열: 아래 칸이 그 자리를 이어받는다 (가로로 합친 칸이면 '왼쪽과 합침'도 이어받음)
      return [{ ...row, cells: row.cells.map((cell, c) => (cell.merge === "up" && gone.cells[c]?.merge !== "up" ? (gone.cells[c]?.merge === "left" ? { ...cell, merge: "left" as const } : without_merge(cell)) : cell)) }];
    });
    return { ...block, rows, ...(block.ink ? { ink: shift_ink(block.ink, r, -1) } : {}) };
  });
}

/**
 * 번역본에 빠진 원본 줄을 원본과 같은 자리에 넣는다: 원문 칸에는 원본 줄, 번역 칸은 비워 둔다(주황 '빈 칸'으로 보임).
 * 칸으로 나뉜 줄이고 앞(없으면 뒤) 줄이 칸 수가 같은 표 행이면 그 표의 행으로, 아니면 문단으로. at은 새 칸의 키
 */
export function insert_lost_line(source_text: string, blocks: DocBlock[], line: string): { blocks: DocBlock[]; at: string } | null {
  const source_lines = source_text.split("\n");
  const u = source_lines.findIndex((raw) => raw.replace(/\t/g, " | ").replace(/\s+/g, " ").trim() === line);
  if (u === -1) return null;
  const places = align_source_lines(source_lines, layout(blocks, "source"));
  const spot = (place: string | null | undefined) => {
    if (!place) return null;
    const [id, r] = place.split("#")[0].split(":");
    return { id, r: r === undefined ? null : Number(r) };
  };
  let prev: ReturnType<typeof spot> = null;
  let next: ReturnType<typeof spot> = null;
  for (let i = u - 1; i >= 0 && !prev; i -= 1) prev = spot(places[i]);
  for (let i = u + 1; i < source_lines.length && !next; i += 1) next = spot(places[i]);
  const cells = source_lines[u].split("\t").map((cell) => cell.trim());
  const row_of = (at: ReturnType<typeof spot>) => {
    const block = at && at.r !== null ? blocks.find((item) => item.id === at.id) : undefined;
    return block?.kind === "table" && at && at.r !== null ? block.rows[at.r] : undefined;
  };
  if (cells.length > 1) {
    const new_cells = () => cells.map((source): DocCell => ({ source, target: "" }));
    if (prev && prev.r !== null && row_of(prev)?.cells.length === cells.length) return { blocks: insert_row(blocks, prev.id, prev.r + 1, new_cells()), at: cell_key(prev.id, prev.r + 1, 0) };
    const below = row_of(next);
    if (next && next.r !== null && below && !below.header && below.cells.length === cells.length) return { blocks: insert_row(blocks, next.id, next.r, new_cells()), at: cell_key(next.id, next.r, 0) };
  }
  const id = new_block_id(blocks);
  const index = prev ? blocks.findIndex((block) => block.id === prev.id) + 1 : next ? blocks.findIndex((block) => block.id === next.id) : blocks.length;
  return { blocks: [...blocks.slice(0, index), { id, kind: "paragraph", source: line, target: "" }, ...blocks.slice(index)], at: id };
}

/** 블록(표는 칸)별 대조 결과. 키: "b3" 또는 "b4:2:1" */
/**
 * AI가 처음 번역한 글과 지금 글의 낱말 차이 (띄어쓰기로 나눈 낱말 단위, 줄 끝 공백·여러 칸 띄어쓰기는 같게 봄).
 * 고칠 곳은 다른 형식과 같이 '지금 낱말 → 처음 낱말' (처음에 없던 낱말은 '→ (지우기)', 지운 낱말은 '(빠짐) →')
 */
// 띄어쓰기 없이 쓰는 글자(중국어·일본어·태국어)는 한 글자씩 나눈다. 띄어쓰기로만 나누면 한 글자를 고쳐도 문장 전체가 '고칠 곳'이 된다
const unspaced_char = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;
const edit_unit_re = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]|[^\s\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]+/gu;
const join_units = (units: string[]) => units.reduce((out, unit, index) => (index && !(unspaced_char.test(unit) && unspaced_char.test(units[index - 1])) ? `${out} ${unit}` : out + unit), "");

/** [원문 확인 필요] 표시를 비교할 때 쓰는 한 덩어리 (낱말 단위 비교에서 표시 전체가 한 낱말이 되게) */
const mark_unit = "\u2047";

/** 기준 글의 표시(mark_unit) 자리를 지우기만 하고 다른 것을 넣지 않았는지 (낱말 단위 LCS) */
function cleared_marks(base: string, target: string) {
  if (!base.includes(mark_unit)) return false;
  const a = base.match(edit_unit_re) ?? [];
  const b = target.match(edit_unit_re) ?? [];
  const n = a.length;
  const m = b.length;
  const dp = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  let i = 0;
  let j = 0;
  let was: string[] = [];
  let now: string[] = [];
  let cleared = false;
  const flush = () => {
    if (was.includes(mark_unit) && !now.length) cleared = true;
    was = [];
    now = [];
  };
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) {
      flush();
      i++;
      j++;
    } else if (j < m && (i >= n || dp[i][j + 1] >= dp[i + 1][j])) now.push(b[j++]);
    else was.push(a[i++]);
  }
  flush();
  return cleared;
}

export function edited_fixes(ai_target: string, target: string) {
  const a = ai_target.match(edit_unit_re) ?? [];
  const b = target.match(edit_unit_re) ?? [];
  if (a.join(" ") === b.join(" ")) return [];
  const n = a.length;
  const m = b.length;
  const dp = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out: string[] = [];
  let i = 0;
  let j = 0;
  let was: string[] = [];
  let now: string[] = [];
  const flush = () => {
    // 바뀐 낱말 수가 같으면 낱말마다 따로 ('… :f [202f5-06-09] → : [2025-06-09]'보다 ':f → :', '[202f5-06-09] → [2025-06-09]'가 알아보기 쉽다)
    if (was.length > 1 && was.length === now.length && !was.some((unit) => unspaced_char.test(unit))) was.forEach((unit, index) => out.push(`${now[index]} → ${unit}`));
    else if (was.length || now.length) out.push(`${now.length ? join_units(now) : "(빠짐)"} → ${was.length ? join_units(was) : "(지우기)"}`);
    was = [];
    now = [];
  };
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) {
      flush();
      i++;
      j++;
    } else if (j < m && (i >= n || dp[i][j + 1] >= dp[i + 1][j])) now.push(b[j++]);
    else was.push(a[i++]);
  }
  flush();
  return out;
}

/**
 * 글자는 그대로이고 빈칸·탭·줄 나눔만 달라졌는지 (문서 미리보기에서 받는 고침과 같은 것).
 * 숫자를 쪼개거나 붙인 것('12 mg' → '1 2 mg', '1 000' → '1000')은 값이 달라져 보이므로 아니다
 */
export function only_spacing_changed(before: string, after: string) {
  const bare = (text: string) => text.replace(/[ \t\u00a0\n]+/g, "");
  return bare(before) === bare(after) && value_runs(before) === value_runs(after);
}

/** 숫자 뒤에 오는 단위 (빈칸으로 떨어져 있어도 숫자와 한 값이다). '/'·'°'·'%'·'µ'가 든 토막은 이 목록과 상관없이 값 토막 */
const unit_run_re = /^(?:[mkµμnd]?g|[mcdkµμ]?l|ppm|ppb|ppt|cfu|ufc|iu|ui|k?cal|kj|[mck]?m|h|hr|min|s|sec|bar|k?pa|mpa|mol|mmol|meq|ea|pcs|oz|lb|ph)[.,;:)\]]*$/iu;
/** 숫자 앞에 오는 부호·비교 기호만으로 된 토막 */
const sign_run_re = /^[-+−–±≤≥<>~≈=]+$/u;

/**
 * 띄어쓰기·줄 나눔으로 바뀌면 값이 달라져 보이는 것들의 지문 (PR #66 재검토 2026-12-13 — '-18°C'의 부호와 숫자, 'mg/kg' 안에서 줄을 나눌 수 있었음).
 * ① 값 토막: 숫자나 단위 기호(/ ° % µ)가 든 붙은 글자 토막('-18°C', 'mg/kg', '5JN09JSEZ01', '[2025-06-09]')과 숫자 뒤의 단위 토막('12 mg'의 'mg') —
 *    쪼개거나 이웃과 붙일 수 없다.
 * ② 값 짝: 부호 토막 + 숫자('≤ 0.2', '± 24'), 숫자 + 단위('0.5 mg/kg', '12 %') — 사이에 빈칸은 되지만 줄을 나눌 수 없다.
 * 지문이 앞뒤 글에서 같아야 띄어쓰기·줄 나눔만 바뀐 것으로 본다. 그 밖의 토막 사이와 보통 낱말 안은 자유
 */
function value_runs(text: string) {
  const parts = text.trim().split(/([ \t\u00a0\n]+)/);
  const runs = parts.filter((_, index) => index % 2 === 0);
  const gaps = parts.filter((_, index) => index % 2 === 1);
  const has_value = (run: string) => /[\d/°%µμ‰]/u.test(run);
  const ends_number = (run: string | undefined) => run !== undefined && /\d[^\p{L}]*$/u.test(run);
  const starts_number = (run: string | undefined) => run !== undefined && /^[^\p{L}\d]*\d/u.test(run);
  const is_unit = (run: string, index: number) => ends_number(runs[index - 1]) && (unit_run_re.test(run) || /^[^\d\s]*[/°%µμ‰]/u.test(run));
  const out: string[] = [];
  runs.forEach((run, index) => {
    if (has_value(run) || is_unit(run, index)) out.push(run);
    const next = runs[index + 1];
    if (next === undefined) return;
    const pair = (sign_run_re.test(run) && starts_number(next)) || is_unit(next, index + 1);
    if (pair) out.push(`${run}${gaps[index].includes("\n") ? "\n" : " "}${next}`);
  });
  return out.join("\u0000");
}

/**
 * 검사할 때 읽을 글: 기준 글(처음 번역, 없으면 열 때의 글)에서 띄어쓰기·줄 나눔만 바꾼 칸은 기준 글로 읽는다
 * (2026-12-13 담당자 요청 — 문서 화면에서 한 자리 고침으로 표시가 새로 뜨지 않게: 'Lot 5JN09' → 'Lot 5 JN09'가 원문과 다른 값으로 잡힐 수 있었음).
 * 검수 완료 때와 같은 글은 그대로 둔다 (그 글 전체가 확인된 것)
 */
const text_to_check = (item: { target: string; ai_target?: string; saved_target?: string; approved_target?: string }) => {
  // 검수 완료 때의 글 그대로면 손대지 않는다 (아래 검사들이 '검수 완료 글 === 지금 글'로 경고를 숨긴다)
  if (item.approved_target !== undefined && item.approved_target === item.target) return item.target;
  const now = item.target;
  const base = item.ai_target ?? item.saved_target;
  if (base === undefined || base === now) return now;
  return only_spacing_changed(base, now) ? base : now;
};

/** 띄어쓰기·줄 나눔만 바꾼 칸을 기준 글로 되돌린 문서 (검사용 — 화면·저장에는 쓰지 않는다) */
function without_spacing_edits(stored: DocBlock[]): DocBlock[] {
  // 문서 화면에서 위치를 조정한 칸은 글자만 있는 글로 검사한다 (검수 완료 기준 글도 글자만 있는 글이다 — with_approved_baseline)
  return plain_view(stored).map((block) => {
    if (block.kind === "table") {
      if (!block.rows.some((row) => row.cells.some((cell) => text_to_check(cell) !== cell.target))) return block;
      return { ...block, rows: block.rows.map((row) => ({ ...row, cells: row.cells.map((cell) => ({ ...cell, target: text_to_check(cell) })) })) };
    }
    const seen = text_to_check(block);
    return seen === block.target ? block : { ...block, target: seen };
  });
}

// ---- 위치를 입힌 글(target)과 글자만 있는 글(plain_target) (2026-12-13 담당자 결정: 문서 화면의 위치 조정은 번역문 검수 화면에 보이지 않게) ----

/** 글자만 있는 글로 본 칸 → 저장된 칸 (plain_view가 만든 칸을 그대로 돌려받으면 저장된 칸으로 되돌리려고) */
const plain_origin = new WeakMap<object, object>();

/**
 * 번역문 검수 화면이 보는 문서: 위치를 조정한 칸은 글자만 있는 글로 (plain_target이 target 자리에 오고 plain_target은 없다).
 * 위치를 조정한 칸이 없으면 받은 문서 그대로. 이 문서를 고친 것은 with_layout으로 저장할 문서로 되돌린다
 */
export function plain_view(blocks: DocBlock[]): DocBlock[] {
  const plain = <T extends { target: string; plain_target?: string }>(unit: T): T => {
    if (unit.plain_target === undefined) return unit;
    const copy = { ...unit, target: unit.plain_target };
    delete copy.plain_target;
    plain_origin.set(copy, unit);
    return copy;
  };
  let changed = false;
  const out = blocks.map((block) => {
    if (block.kind !== "table") {
      const next = plain(block);
      if (next !== block) changed = true;
      return next;
    }
    if (!block.rows.some((row) => row.cells.some((cell) => cell.plain_target !== undefined))) return block;
    changed = true;
    return { ...block, rows: block.rows.map((row) => (row.cells.some((cell) => cell.plain_target !== undefined) ? { ...row, cells: row.cells.map(plain) } : row)) };
  });
  return changed ? out : blocks;
}

const gap_char_re = /[ \t\u00a0\n\r]/u;
/** 글을 글자들과 그 사이 빈칸들로 (gaps[i] = i번째 글자 앞의 빈칸, 마지막은 글 끝의 빈칸) */
function gaps_of(text: string) {
  const gaps: string[] = [];
  const chars: string[] = [];
  let gap = "";
  for (const ch of text) {
    if (gap_char_re.test(ch)) gap += ch;
    else {
      gaps.push(gap);
      chars.push(ch);
      gap = "";
    }
  }
  gaps.push(gap);
  return { gaps, chars };
}

/**
 * 문서 화면의 위치 조정으로 받아도 되는 글인지: 글자만 있는 글(plain)과 글자가 같고, 달라진 것이 아래뿐일 때.
 *   · 줄 나눔은 어디서든 넣고 뺄 수 있다 (2026-12-13 담당자 결정 — 값 가운데도, 원본에 있던 줄 나눔을 붙이는 것도 담당자 몫)
 *   · 빈칸·탭은 only_spacing_changed와 같다: 값 안에 넣거나 숫자를 붙이지 못한다
 * 직전 글이 아니라 글자만 있는 글과 견준다 (PR #66 세 번째 재검토 — 직전 글과 견주면 Enter → Spacebar → 줄 지우기로 '12'가 '1 2'가 됐음):
 * 줄 나눔을 뺀 나머지 빈칸만으로 값이 그대로인지 본다
 */
export function position_only(plain: string, after: string) {
  const was = gaps_of(plain);
  const now = gaps_of(after);
  if (was.chars.join("") !== now.chars.join("")) return false;
  let rest = "";
  now.gaps.forEach((gap, index) => {
    const spaces = gap.replace(/[\n\r]/gu, "");
    // 줄 나눔만 있는 자리: 글자만 있는 글에서 떨어져 있던 자리면 떨어진 것으로, 붙어 있던 자리면 붙은 것으로 본다 (담당자가 넣은 줄 나눔은 넣고 되돌릴 수 있다).
    // 글자만 있는 글에서 떨어져 있던 자리를 붙이면 붙은 것으로 본다 — 원래 줄 나눔으로 떨어져 있던 숫자를 붙여 값이 합쳐지는 것('12⏎34' → '1234')은
    // 아래 값 비교에 걸린다 (PR #69 검토 2026-12-14 — 출력에 1234로 나가는데 검사는 글자만 있는 글을 보아 '모두 일치'였음). 숫자가 없는 낱말끼리 붙이는 것은 받는다
    const kept = spaces || (/[\n\r]/u.test(gap) && was.gaps[index] ? " " : "");
    rest += kept + (now.chars[index] ?? "");
  });
  return only_spacing_changed(plain, rest);
}

/**
 * 번역문 검수 화면에서 글자를 고친 칸에 예전 위치 조정을 다시 입힌다: 바뀌지 않은 앞부분·뒷부분의 글자 사이에 있던 위치 조정(빈칸·줄 나눔)은 그대로,
 * 고친 자리와 검수 화면에서 띄어쓰기를 바꾼 자리는 새 글대로. 맞출 수 없으면 새 글 그대로 (그 칸의 위치 조정은 사라진다)
 */
export function relayout(plain_before: string, layout_before: string, plain_now: string): string {
  const before = gaps_of(plain_before);
  const laid = gaps_of(layout_before);
  const now = gaps_of(plain_now);
  if (before.chars.join("") !== laid.chars.join("")) return plain_now;
  const was = before.chars.length;
  const count = now.chars.length;
  let head = 0;
  while (head < was && head < count && before.chars[head] === now.chars[head]) head++;
  let tail = 0;
  while (tail < was - head && tail < count - head && before.chars[was - 1 - tail] === now.chars[count - 1 - tail]) tail++;
  const same_chars = head === was && head === count;
  let out = "";
  for (let index = 0; index <= count; index++) {
    // 이 빈칸의 예전 자리: 앞부분은 같은 번호, 뒷부분은 글자 수 차이만큼 밀린 번호 (고친 자리 바로 앞·뒤 빈칸도 검수 화면에서 그대로 두었으면 예전 위치 조정을 지킨다).
    // 고친 자리 안쪽 빈칸은 새 글대로
    const old = index <= head || same_chars ? index : index >= count - tail ? index - (count - was) : -1;
    out += old >= 0 && now.gaps[index] === before.gaps[old] ? laid.gaps[old] : now.gaps[index];
    if (index < count) out += now.chars[index];
  }
  return out;
}

/**
 * 번역문 검수 화면(plain_view)에서 고친 문서를 저장할 문서로: 손대지 않은 칸은 저장된 칸 그대로(위치 조정 유지),
 * 글자를 고친 칸은 예전 위치 조정을 다시 입힌다(relayout). 줄·행을 더하거나 뺀 뒤 자리를 찾지 못한 칸은 고친 글 그대로
 */
export function with_layout(stored: DocBlock[], edited: DocBlock[]): DocBlock[] {
  type Unit = { target: string; plain_target?: string };
  const back = <T extends Unit>(unit: T, at: Unit | undefined): T => {
    const origin = plain_origin.get(unit) as T | undefined;
    if (origin) return origin;
    if (unit.plain_target !== undefined || at?.plain_target === undefined) return unit;
    if (unit.target === at.plain_target) return { ...unit, target: at.target, plain_target: at.plain_target };
    const laid = relayout(at.plain_target, at.target, unit.target);
    return laid !== unit.target && position_only(unit.target, laid) ? { ...unit, target: laid, plain_target: unit.target } : unit;
  };
  const by_id = new Map(stored.map((block) => [block.id, block]));
  let changed = false;
  const out = edited.map((block) => {
    const at = by_id.get(block.id);
    if (block.kind !== "table") {
      const next = back(block, at && at.kind !== "table" ? at : undefined);
      if (next !== block) changed = true;
      return next;
    }
    const table = at?.kind === "table" && at.rows.length === block.rows.length ? at : undefined;
    let touched = false;
    const rows = block.rows.map((row, r) => {
      const cells_at = table && table.rows[r].cells.length === row.cells.length ? table.rows[r].cells : undefined;
      const cells = row.cells.map((cell, c) => back(cell, cells_at?.[c]));
      if (cells.every((cell, c) => cell === row.cells[c])) return row;
      touched = true;
      return { ...row, cells };
    });
    if (!touched) return block;
    changed = true;
    return { ...block, rows };
  });
  return changed ? out : edited;
}

/** 문서 화면에서 위치를 바꾼 칸: 글자만 있는 글을 처음 바꿀 때 적어 두고, 다시 같아지면 지운다 */
export function with_position<T extends { target: string; plain_target?: string }>(unit: T, target: string): T {
  const plain = unit.plain_target ?? unit.target;
  const next = { ...unit, target };
  if (target === plain) delete next.plain_target;
  else next.plain_target = plain;
  return next;
}

/**
 * 칸(문단)의 대조 경고 + 기준 글과 낱말이 달라졌으면 경고 (키에 지금 글을 넣어, 무시한 뒤 다시 고치면 다시 보인다).
 * 기준은 AI 처음 번역('처음 번역과 다름'), 없으면 예전 번역본을 열 때의 글('저장된 번역과 다름')
 */
function verify_unit(source: string, target: string, ignored: string[] | undefined, ai_target: string | undefined, saved_target: string | undefined, approved_target?: string) {
  // 검수 완료 때와 같은 글이면 경고하지 않는다 (검수 때 담당자가 확인함)
  if (approved_target !== undefined && approved_target === target) return [];
  const issues = verify_pair(source, target, ignored);
  const base = ai_target ?? saved_target;
  if (base === undefined || !target.trim()) return issues;
  // AI가 [원문 확인 필요]로 남긴 자리를 원본을 보고 채운 것은 해야 할 일을 한 것이므로 '처음 번역과 다름'으로 세지 않는다
  // (채운 값은 원본 파일 대조에서 그대로 확인한다). 같은 칸의 다른 낱말 고침은 그대로 경고.
  // 표시는 한 덩어리(mark_unit)로 바꿔 비교한다: 낱말 '확인'·'필요'를 표시의 일부로 오해해 일반 문장의 '확인 → 취소'를 놓치지 않게 (PR #22 9차 리뷰)
  const marked = (text: string) => text.replaceAll(unclear_mark, ` ${mark_unit} `);
  // 표시를 채운 자리와 붙어 바뀐 다른 낱말은 표시만 빼고 남긴다 (예: 'Sodum 471mg → Sodium')
  // 띄어쓰기·줄 나눔만 바꾼 것(문서 미리보기에서 하는 고침)은 '내가 고친 곳'으로 세지 않는다 (2026-12-13 담당자 요청 — 'Hyeyum, → Hyeyu m,'가 실수인지 확인으로 떴음)
  const fixes = (only_spacing_changed(base, target) ? [] : edited_fixes(marked(base), marked(target))).flatMap((fix) => {
    const cut = fix.lastIndexOf(" → ");
    const was_units: string[] = fix.slice(cut + 3).match(edit_unit_re) ?? [];
    if (!was_units.includes(mark_unit)) return [fix.replaceAll(mark_unit, unclear_mark)];
    const rest = was_units.filter((unit) => unit !== mark_unit);
    return rest.length ? [`${fix.slice(0, cut).replaceAll(mark_unit, unclear_mark)} → ${join_units(rest)}`] : [];
  });
  // 표시만 지우고 그 자리에 아무것도 채우지 않았으면, 아직 원본을 보고 채울 곳이다 (AI가 못 읽음 그대로: 직접 확인)
  if (cleared_marks(marked(base), marked(target)) && !issues.some((issue) => issue.kind === "unclear") && !(ignored ?? []).includes("unclear_cleared"))
    issues.push({ kind: "unclear", message: "원문 확인 필요 표시를 지우고 값을 채우지 않았습니다", key: "unclear_cleared" });
  // 글자는 그대로인데 값(숫자·부호·단위) 안이나 값 짝 사이의 띄어쓰기·줄 나눔이 바뀐 것: 낱말 비교에는 안 걸리지만 출력되는 값이 갈라지므로 알린다
  // (PR #66 재검토 2026-12-13 — 번역문 수정 화면에서 '-18°C'를 '-'와 '18°C' 두 줄로 나눠도 '모두 일치'였음)
  if (!fixes.length && base !== target && !only_spacing_changed(base, target) && base.replace(/\s+/gu, "") === target.replace(/\s+/gu, "")) {
    const shown = (text: string) => text.trim().replace(/[ \t\u00a0]*\n[ \t\u00a0]*/gu, " ⏎ ");
    fixes.push(`${shown(target)} → ${shown(base)}`);
  }
  const key = `edited:${target.trim()}`;
  const from = ai_target !== undefined ? "ai" : "saved";
  if (fixes.length && !(ignored ?? []).includes(key)) {
    const base_ok = !verify_pair(source, base).some((issue) => is_value_issue(issue));
    issues.push({ kind: "edited", message: `${from === "ai" ? "처음 번역과 다름" : "저장된 번역과 다름"} — ${fixes.join(", ")}`, key, fixes, base: from, base_ok });
  }
  return issues;
}

const is_value_issue = (issue: VerifyIssue) => issue.kind !== "empty" && issue.kind !== "unclear" && issue.kind !== "pair_check" && issue.kind !== "edited";

/**
 * 원문에서 붙어 있는 값의 고침을 하나로 묶는다: '(빠짐) → 471, (빠짐) → mg' → '(빠짐) → 471mg',
 * '417 → 471, g → mg' → '417g → 471mg' (번역에서도 붙어 있을 때). 원문(번역)에 실제로 붙어 있을 때만 묶는다
 */
export function join_adjacent_fixes(fixes: string[], source: string, target = ""): string[] {
  const sides = (fix: string) => {
    const cut = fix.lastIndexOf(" → ");
    return cut < 0 ? null : { now: fix.slice(0, cut), was: fix.slice(cut + 3) };
  };
  const adjacent = (text: string, x: string, y: string) => (text.includes(x + y) ? x + y : text.includes(`${x} ${y}`) ? `${x} ${y}` : null);
  const out: string[] = [];
  for (const fix of fixes) {
    const a = out.length ? sides(out[out.length - 1]) : null;
    const b = sides(fix);
    // 숫자 뒤에 단위가 붙은 경우만 묶는다 (471 + mg). ':'·'[2025-06-09]'처럼 다른 낱말끼리는 따로 둬야 어디를 고칠지 보인다
    const number_unit = (x: string, y: string) => /\d$/.test(x) && !/\d/.test(y) && y.length <= 10;
    if (a && b && a.was !== "(지우기)" && b.was !== "(지우기)" && !/[()]/.test(a.was + b.was) && number_unit(a.was, b.was)) {
      const was = adjacent(source, a.was, b.was);
      const now = a.now === "(빠짐)" && b.now === "(빠짐)" ? "(빠짐)" : a.now !== "(빠짐)" && b.now !== "(빠짐)" && target ? adjacent(target, a.now, b.now) : null;
      if (was && now) {
        out[out.length - 1] = `${now} → ${was}`;
        continue;
      }
    }
    out.push(fix);
  }
  return out;
}

/**
 * 한 칸의 고칠 곳을 두 가지로 나눈다: diff = 원문과 다른 값('원문과 다름'), words = 그 밖에 처음(저장된) 번역에서 바뀐 낱말('처음 번역과 다름').
 * 고침을 하나 더 해도 앞 표시의 이름이 바뀌지 않게 둘을 합치지 않고, 같은 고침은 한쪽에만 센다.
 * - 한 글자 오타('[2026-06-09]' → '[20d26-06-09]')를 값 대조는 '20d → (지우기)', '26-06-09 → 2026-06-09'처럼 조각내 잡으므로,
 *   기준 글이 원문과 값이 맞으면(되돌리면 원문과 같아짐) 조각을 담은 낱말 고침('[20d26-06-09] → [2026-06-09]')을 diff로 보인다.
 * - 기준 글이 원문과 값부터 다르면(AI가 처음부터 틀림) 같은 자리의 낱말 고침은 틀린 기준으로 되돌리라는 뜻이 되므로 빼고 값 고침만 남긴다.
 */
export function split_fixes(value_fixes: string[], edited: VerifyIssue[]): { diff: string[]; words: string[] } {
  // 끝의 설명 괄호만 뗀다 ('→ (지우기)'·'→ (빠짐)'은 고침 자체라 남김)
  const clean = (fix: string) => fix.replace(/(?<!→)\s+\((?!지우기\)|빠짐\))[^()]*\)$/, "");
  // 기호(≤·≥·<·> 등)도 남긴다: '≤ → ≥'와 '≥ → ≤'는 다른 고침
  const key = (fix: string) => clean(fix).replace(/[^\p{L}\p{N}\p{S}]/gu, "").toLowerCase();
  const sides = (fix: string) => {
    const text = clean(fix);
    const cut = text.lastIndexOf(" → ");
    return cut < 0 ? null : { now: text.slice(0, cut), was: text.slice(cut + 3) };
  };
  const unique = (list: string[]) => list.filter((fix, index) => list.findIndex((other) => key(other) === key(fix)) === index);
  const words = unique(edited.flatMap((issue) => issue.fixes ?? []));
  // 값 조각이 낱말 고침 안에 들었는지: 글자·숫자만 보고 같은 순서로 들어 있으면 든 것으로 본다
  // (값 대조는 '202f5-06-09'를 '202f'·'05-06-09'처럼 겹쳐 자르기도 해 글자 그대로는 안 들어 있을 수 있다)
  const chars = (text: string) => text.replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();
  const inside = (part: string, whole: string) => {
    const a = chars(part);
    const b = chars(whole);
    if (!a) return whole.includes(part);
    let at = 0;
    for (const ch of b) if (ch === a[at]) at += 1;
    return at === a.length;
  };
  const covers = (word: string, value: string) => {
    const w = sides(word);
    const v = sides(value);
    if (!w || !v) return key(word) === key(value);
    if (v.now === "(빠짐)") return w.was !== "(지우기)" && inside(v.was, w.was);
    return w.now !== "(빠짐)" && inside(v.now, w.now);
  };
  const values = unique(value_fixes);
  if (!values.length) return { diff: [], words };
  // 낱말 고침이 값 고침의 일부이면(≤ → ≥ 가 '≤ 3 → ≥ 3'의 일부) 숫자까지 보이는 값 고침만 남긴다
  const symbols = (text: string) => text.replace(/[^\p{L}\p{N}\p{S}]/gu, "").toLowerCase();
  const part_of = (word: string, value: string) => {
    const w = sides(word);
    const v = sides(value);
    return Boolean(w && v && symbols(w.now) && symbols(w.was) && symbols(w.now) !== symbols(v.now) && symbols(v.now).includes(symbols(w.now)) && symbols(v.was).includes(symbols(w.was)));
  };
  const inner = words.filter((word) => values.some((value) => part_of(word, value)));
  if (inner.length) return split_fixes(value_fixes, edited.map((issue) => ({ ...issue, fixes: (issue.fixes ?? []).filter((fix) => !inner.some((word) => key(word) === key(fix))) })).filter((issue) => issue.fixes.length));
  const base_ok = edited.length > 0 && edited.every((issue) => issue.base_ok);
  if (base_ok) {
    const covering = words.filter((word) => values.some((value) => covers(word, value)));
    const left = values.filter((value) => !covering.some((word) => covers(word, value)));
    // 기준 글이 원문과 값이 맞으면, 값이 달라진 까닭은 이 칸에서 바뀐 낱말뿐이다. 글자로 짝지을 수 없는 값 고침
    // ('CONFO4RME'를 판정으로 못 알아봐 생긴 '(빠짐) → 적합')은 남은 낱말 고침이 원인이므로 그 낱말 고침으로 대신 보인다 (같은 오타를 두 번 세지 않게)
    if (left.length && words.length) return { diff: words, words: [] };
    return { diff: unique([...left, ...covering]), words: words.filter((word) => !covering.includes(word)) };
  }
  return { diff: values, words: words.filter((word) => !values.some((value) => covers(word, value))) };
}

/** 한 칸의 고칠 곳 전체 (원문과 다름 + 처음 번역과 다름) */
export function fold_fixes(value_fixes: string[], edited: VerifyIssue[]): string[] {
  const { diff, words } = split_fixes(value_fixes, edited);
  return [...diff, ...words];
}

const same_as_approved = (unit: { target: string; plain_target?: string; approved_target?: string }) => unit.approved_target !== undefined && unit.approved_target === (unit.plain_target ?? unit.target);

/** 번역본의 모든 칸(문단)이 검수 완료 때와 같은지 (서명 칸은 대조하지 않으므로 뺀다) */
export function all_approved(blocks: DocBlock[]) {
  let any = false;
  for (const block of blocks) {
    if (block.kind === "signature") continue;
    const units = block.kind === "table" ? block.rows.flatMap((row) => row.cells) : [block];
    for (const unit of units) {
      if (!same_as_approved(unit)) return false;
      any = true;
    }
  }
  return any;
}

/**
 * 그 자리(칸 'b2:3:1'·표 행 'b2:3'·문단 'b5', 줄 '#1'은 문단 전체로)가 검수 완료 때와 같은지.
 * 자리를 모르는 경고는 번역본 전체가 검수 완료 때와 같을 때만 같은 것으로 본다
 */
export function is_approved_at(blocks: DocBlock[], at: string | null | undefined) {
  if (!at) return all_approved(blocks);
  const [id, r, c] = at.split("#")[0].split(":");
  const block = blocks.find((item) => item.id === id);
  if (!block) return false;
  if (block.kind !== "table") return same_as_approved(block);
  const row = r === undefined ? undefined : block.rows[Number(r)];
  if (!row) return false;
  if (c === undefined) return row.cells.every(same_as_approved);
  const cell = row.cells[Number(c)];
  return Boolean(cell) && same_as_approved(cell);
}

/**
 * 검수 완료가 아닌 번역본(임시 저장 등): 검수 완료 글 기준을 뺀다 → 검수 때 넘긴 경고도 다시 보인다
 * (2026-12-08 담당자 요청: 검수 완료본을 고쳐 임시 저장한 뒤 다시 열면 고친 칸만 경고가 떠, 나머지 오류가 사라져 보였음)
 */
export function strip_approved_baseline(blocks: DocBlock[]): DocBlock[] {
  const strip = <T extends { approved_target?: string }>(item: T): T => {
    if (item.approved_target === undefined) return item;
    const copy = { ...item };
    delete copy.approved_target;
    return copy;
  };
  return blocks.map((block) => (block.kind === "table" ? { ...block, rows: block.rows.map((row) => ({ ...row, cells: row.cells.map(strip) })) } : strip(block)));
}

/** 검수 완료로 저장할 때: 칸(문단)마다 지금 글을 검수 완료 글로 적어 둔다 */
export function with_approved_baseline(blocks: DocBlock[]): DocBlock[] {
  return blocks.map((block) =>
    block.kind === "table"
      ? { ...block, rows: block.rows.map((row) => ({ ...row, cells: row.cells.map((cell) => ({ ...cell, approved_target: cell.plain_target ?? cell.target })) })) }
      : { ...block, approved_target: block.plain_target ?? block.target },
  );
}

/**
 * 서명 칸: 원문 값이 없어 숫자 대조는 하지 않고, 처음 글(번역 언어의 '서명·직인: ____')에서 낱말이 바뀌면 다른 칸처럼 '고칠 곳'
 * (2026-12-05 담당자 요청). [이 변경 맞음]·[처음 번역으로]·검수 완료 숨김도 다른 칸과 같다. 다 지운 칸은 빈 줄로 두는 것이라 경고하지 않는다
 */
function verify_signature(block: { target: string; ignored?: string[]; approved_target?: string }, lang: string): VerifyIssue[] {
  if (block.approved_target !== undefined && block.approved_target === block.target) return [];
  // 서명할 자리의 밑줄(____)은 길이를 바꾸거나 지워도 고칠 곳으로 보지 않는다 (2026-12-05 담당자 요청)
  const words = (text: string) => text.replace(/_+/g, " ").replace(/\s+/g, " ").trim();
  const base = words(signature_text(signature_note, lang));
  const target = words(signature_text(block.target, lang));
  if (!target) return [];
  const fixes = edited_fixes(base, target);
  const key = `edited:${target}`;
  if (!fixes.length || (block.ignored ?? []).includes(key)) return [];
  return [{ kind: "edited", message: `처음 번역과 다름 — ${fixes.join(", ")}`, key, fixes, base: "ai", base_ok: true }];
}

/** lang: 번역 언어 (주면 서명 칸도 처음 글과 비교한다) */
/**
 * 번역 언어가 아닌 글자 (2026-12-05 담당자 요청: 한국어 → 영어 번역에 '判定: Conforms'처럼 한자가 섞여 나옴).
 * 번역 언어에서 쓰지 않는 문자(한글·한자·가나·태국 문자)가 번역에 있고, 그 글이 원문에 그대로 있지 않으면(회사·제품 이름을 옮긴 것이 아니면) 고칠 곳.
 * [원문 확인 필요] 표시는 정해진 표시라 뺀다
 */
const script_runs: { re: RegExp; langs: string[] }[] = [
  { re: /\p{Script=Hangul}+(?:\s+\p{Script=Hangul}+)*/gu, langs: ["ko"] },
  { re: /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]+/gu, langs: ["zh", "ja"] },
  { re: /\p{Script=Thai}+/gu, langs: ["th"] },
];
function verify_script(source: string, target: string, lang: string | undefined, ignored: string[] | undefined): VerifyIssue[] {
  if (!lang || !target.trim()) return [];
  const text = target.replaceAll(unclear_mark, " ");
  const foreign = script_runs
    .filter((script) => !script.langs.includes(lang))
    .flatMap((script) => text.match(script.re) ?? [])
    .filter((run) => !source.includes(run));
  // 한자는 일본어 번역에서 가나와 함께 쓰므로 위에서 함께 허용. 한국어 번역의 한자는 원문에 없으면 고칠 곳
  const runs = [...new Set(foreign)];
  if (!runs.length) return [];
  const key = `script:${runs.join(",")}`;
  if ((ignored ?? []).includes(key)) return [];
  const fixes = runs.map((run) => `${run} → (번역 언어로)`);
  return [{ kind: "script", message: `번역 언어가 아닌 글자 — ${runs.join(", ")}`, key, fixes, extra: runs }];
}

export function verify_blocks(all_blocks: DocBlock[], lang?: string) {
  const blocks = without_spacing_edits(without_added(all_blocks));
  const out = new Map<string, VerifyIssue[]>();
  // 칸 대조 + 번역 언어가 아닌 글자 (검수 완료 때와 같은 글이면 둘 다 숨김)
  const unit = (item: { source: string; target: string; ignored?: string[]; ai_target?: string; saved_target?: string; approved_target?: string }) =>
    item.approved_target !== undefined && item.approved_target === item.target
      ? []
      : [...verify_unit(item.source, item.target, item.ignored, item.ai_target, item.saved_target, item.approved_target), ...verify_script(item.source, item.target, lang, item.ignored)];
  for (const block of blocks) {
    if (block.kind === "table") block.rows.forEach((row, r) => row.cells.forEach((cell, c) => out.set(cell_key(block.id, r, c), unit(cell))));
    // 서명 칸: AI가 번역한 칸(처음 번역이 있음)은 다른 문단과 같게, 예전 번역본의 서명 표시 칸은 처음 글과만 비교
    else if (block.kind !== "signature" || block.ai_target !== undefined) out.set(block.id, unit(block));
    else if (lang) out.set(block.id, verify_signature(block, lang));
  }
  return out;
}

/** 처음 번역이 없는 예전 번역본을 열 때: 칸(문단)마다 지금 글을 '저장된 번역'으로 적어 둔다 (화면에서만 씀) */
export function with_saved_baseline(blocks: DocBlock[]): DocBlock[] {
  return blocks.map((block) =>
    block.kind === "table"
      ? { ...block, rows: block.rows.map((row) => ({ ...row, cells: row.cells.map((cell) => (cell.ai_target === undefined ? { ...cell, saved_target: cell.target } : cell)) })) }
      : block.kind === "signature" || block.ai_target !== undefined
        ? block
        : { ...block, saved_target: block.target },
  );
}

/** 저장할 때: 화면에서만 쓰는 '저장된 번역' 기준을 뺀다 (다음에 열 때 그때의 글이 다시 기준이 된다) */
export function strip_saved_baseline(blocks: DocBlock[]): DocBlock[] {
  const strip = <T extends { saved_target?: string }>(item: T): T => {
    if (item.saved_target === undefined) return item;
    const copy = { ...item };
    delete copy.saved_target;
    return copy;
  };
  return blocks.map((block) => (block.kind === "table" ? { ...block, rows: block.rows.map((row) => ({ ...row, cells: row.cells.map(strip) })) } : strip(block)));
}

/**
 * 서명 칸을 보통 문단으로 바꾼다 (2026-12-09 담당자 요청: 서명 줄로 인식됐을 때만 달라지는 것 — 숫자 대조 안 함, 밑줄 길이 무시,
 * 빈 칸을 지울 수 없음, 회색 글 — 을 없애고 다른 줄과 똑같이). AI 번역 결과를 받을 때와 저장된 번역본을 열 때 거친다.
 * 예전 번역본의 서명 표시(signature_note)는 번역 언어의 이름표('Signature/Seal:')로, 자리를 정하지 않은 서명 이미지는 전과 같이 '밑줄 위에'로 둔다
 */
export function without_signature_kind(blocks: DocBlock[], lang: string): DocBlock[] {
  return blocks.map((block) => {
    if (block.kind !== "signature") return block;
    const text = (value: string | undefined) => (value === undefined ? undefined : signature_text(value, lang));
    const next: DocBlock = { ...block, kind: "paragraph", target: signature_text(block.target, lang) };
    for (const key of ["ai_target", "saved_target", "approved_target"] as const) {
      const value = text(block[key]);
      if (value !== undefined) next[key] = value;
    }
    if (block.image && !block.image.position) next.image = { ...block.image, position: "line" };
    return next;
  });
}

/** AI 번역 결과를 받을 때: 칸(문단)마다 지금 번역을 '처음 번역'으로 적어 둔다 */
// ---------------- '항목 이름 · 값' 줄 열 맞추기 (2026-12-10 담당자 요청) ----------------
// 원본의 'Product name   Seasoned Laver' / 'LOT No.   GS-…'처럼 이름과 값이 열로 맞춰진 줄을, AI는 띄어쓰기 몇 칸으로만 띄워
// 번역문에서는 값이 줄마다 다른 자리에서 시작했다. 이름과 값 사이(탭·두 칸 이상 빈칸)를 탭 하나로 바꾸고,
// 이어진 줄끼리는 화면·PDF·Word에서 같은 자리(가장 긴 이름 뒤)에 값을 놓는다

const label_gap_re = /^([^\t\n]{1,40}?)(?:[  ]*\t[  \t]*| {2,}| {2,})(\S[^\t\n]*)$/u;

/** 한 줄 '이름<간격>값'이면 [이름, 값]. 이름이 문장 끝(. ! ?)으로 끝나거나 값에 또 간격이 있으면 아님 */
export function split_label(text: string): [string, string] | null {
  const match = label_gap_re.exec(text.replace(/\s+$/u, ""));
  if (!match) return null;
  const label = match[1].trim();
  const value = match[2].trim();
  // 이름이 문장(네 낱말 넘고 . ! ?로 끝남)이면 아님 — 'LOT No.'처럼 짧은 이름의 마침표는 괜찮다
  if (!label || !value || (/[.!?。]$/u.test(label) && label.split(/\s+/u).length > 4) || / {2,}|\t/u.test(value)) return null;
  return [label, value];
}

/** 이름과 값 사이 간격을 탭 하나로 (아니면 그대로) */
export function tidy_label_gap(text: string) {
  const parts = split_label(text);
  return parts ? `${parts[0]}\t${parts[1]}` : text;
}

/** 번역문이 '이름<간격>값'인 문단의 원문·번역문·기준 글을 모두 탭 하나로 맞춘다 (기준 글도 같이 바꿔 '고친 곳'으로 잡히지 않게) */
export function with_label_tabs(blocks: DocBlock[]): DocBlock[] {
  return blocks.map((block) => {
    if (block.kind !== "paragraph" || !split_label(block.target)) return block;
    const next = { ...block, source: tidy_label_gap(block.source), target: tidy_label_gap(block.target) };
    for (const key of ["ai_target", "saved_target", "approved_target"] as const) {
      const value = block[key];
      if (value !== undefined) next[key] = tidy_label_gap(value);
    }
    return next;
  });
}

/** 줄 앞 번호 표시: '1.' '1)' '(1)' '①' (한두 자리) */
const list_number_re = /^(\(\d{1,2}\)|\d{1,2}[.)]|[①-⑳])\s+(\S.*)$/u;

/**
 * 번호로 시작하는 원본 줄('1. …', '(2) …', '③ …')의 번호가 원문·번역문 어느 쪽에서든 빠졌으면 되돌린다
 * (2026-12-13 담당자 지적 — 번호 붙은 비고 9줄이 '•' 목록이 되고, 원본에는 있는 번호가 번역문에 없어 줄마다 '불일치 1'이 떴음).
 * 되돌린 줄은 문단으로 바꾼다 (글머리표 줄은 화면·문서에서 앞에 '•'가 붙으므로). 원본 글자를 읽지 못한 원본(그림·스캔)은 그대로.
 *
 * 원본의 번호 줄 하나는 번역본의 한 칸에만 쓴다 (PR #66 재검토 2026-12-13 — 번호가 이미 있는 칸을 세지 않아 같은 글의 다음 줄에도 번호가 붙었음).
 * 번호 줄마다 맞는 칸을 세 등급으로 찾아 가장 높은 등급에 칸이 하나뿐일 때만 그 칸의 번호로 본다:
 *   ① 원문에 이미 그 번호가 있는 칸  ② 번호를 뗀 글이 원본 줄(쪽 너비에서 바뀐 줄은 이어진 줄까지)과 똑같은 칸  ③ 긴 줄(12자 이상)로 시작하는 칸.
 * 한 칸이 번호가 다른 여러 줄과 맞으면 어느 번호인지 알 수 없어 그대로 둔다
 */
export function with_list_numbers(blocks: DocBlock[], source_text: string | null | undefined): DocBlock[] {
  if (!source_text?.trim()) return blocks;
  const flat = (text: string) => text.replace(/\s+/gu, " ").trim();
  const squash = (text: string) => text.replace(/\s+/gu, "");
  const lines = source_text.split(/\r?\n/u).map(flat);
  const numbered = lines.flatMap((line, index) => {
    const found = list_number_re.exec(line);
    return found ? [{ index, mark: found[1], text: found[2] }] : [];
  });
  if (!numbered.length) return blocks;
  const listed = (block: DocBlock): block is Extract<DocBlock, { kind: DocTextKind }> => block.kind === "bullet" || block.kind === "paragraph";
  /** 번호를 뗀 글이 그 번호 줄(과 이어진 다음 줄들)을 붙인 것과 똑같은지 — 빈칸은 빼고 본다 (쪽 너비에서 줄이 바뀐 자리) */
  const same_lines = (bare: string, item: { index: number; text: string }) => {
    const want = squash(bare);
    let joined = squash(item.text);
    for (let next = item.index + 1; joined.length < want.length && next < lines.length; next++) joined += squash(lines[next]);
    return joined === want;
  };
  // 번호 줄의 주인은 글이 있는 모든 칸에서 찾는다 (PR #66 두 번째 재검토 2026-12-13 — 소제목 '1. 보관 조건'과 '보관 조건은 …'으로 시작하는 본문이 있으면
  // 소제목 칸을 세지 않아 본문에 소제목 번호가 또 붙었음). 번호를 붙이는 것은 지금처럼 글머리표·문단만
  const units = blocks.map((block) => {
    if (block.kind === "table") return null;
    const source = flat(block.source);
    if (!source) return null;
    const own = list_number_re.exec(source);
    return { mark: own ? own[1] : null, bare: own ? own[2] : source };
  });
  /** 번호 표시의 수: '1.' '1)' '(1)' '①' 모두 1 (AI가 원문의 번호 모양을 바꿔 적어도 같은 줄로 본다) */
  const number_of = (mark: string) => (/\d/u.test(mark) ? Number(mark.replace(/\D/gu, "")) : mark.codePointAt(0)! - 0x245f);
  const plain_lines = lines.filter((text) => text && !list_number_re.test(text));
  /** 번호 없는 원본 줄 가운데 이 글의 첫머리와 같고 번호 줄(글자 수 over)보다 긴 줄이 있는지 */
  const own_line = (bare: string, over: number) => plain_lines.some((text) => text.length > over && (bare.startsWith(text) || text.startsWith(bare)));
  /** 등급: 3 = 원문에 그 번호가 있음, 2 = 글이 똑같음, 1 = 긴 줄로 시작함, 0 = 아님 */
  const rank = (unit: NonNullable<(typeof units)[number]>, item: (typeof numbered)[number]) => {
    if (unit.mark !== null && number_of(unit.mark) !== number_of(item.mark)) return 0;
    const same = same_lines(unit.bare, item);
    // 긴 줄로 시작해도, 원본에 번호 없는 더 긴 줄이 그 칸 글의 첫머리로 따로 있으면 그 칸은 그 줄의 것이다 (번호 줄과 첫머리만 같은 본문)
    const starts = item.text.length >= 12 && unit.bare.startsWith(item.text) && !own_line(unit.bare, item.text.length);
    if (!same && !starts) return 0;
    return unit.mark !== null ? 3 : same ? 2 : 1;
  };
  // 칸마다 그 칸의 것으로 정해진 번호들
  const marks = new Map<number, Set<string>>();
  for (const item of numbered) {
    const ranks = units.map((unit) => (unit ? rank(unit, item) : 0));
    const best = Math.max(0, ...ranks);
    if (!best) continue;
    const winners = ranks.flatMap((value, index) => (value === best ? [index] : []));
    if (winners.length !== 1) continue;
    marks.set(winners[0], (marks.get(winners[0]) ?? new Set()).add(item.mark));
  }
  // 한 칸에 번호가 다른 줄이 둘 이상 정해졌으면 어느 번호인지 알 수 없어 그대로 둔다
  return blocks.map((block, index) => {
    const found = marks.get(index);
    if (!listed(block) || !found || found.size !== 1) return block;
    const [mark] = found;
    // 이미 번호로 시작하는 글에는 붙이지 않는다. 수치 '1.5 mg/kg'의 '1.'은 번호가 아니다 (번호 뒤에는 빈칸이 온다)
    const add = (text: string) => (text.trim() && !list_number_re.test(flat(text)) ? `${mark} ${text.trimStart()}` : text);
    const next = { ...block, kind: "paragraph" as const, source: add(block.source), target: add(block.target) };
    for (const key of ["ai_target", "saved_target", "approved_target"] as const) {
      const value = block[key];
      if (value !== undefined) next[key] = add(value);
    }
    return next.kind === block.kind && next.source === block.source && next.target === block.target ? block : next;
  });
}

/**
 * 원본에서 한 줄인 '승인자: 품질 책임자    서명·직인: ____'를 AI가 문단 + 서명 칸 둘로 나눴으면 서명 칸 하나로 합친다
 * (2026-12-10 담당자 요청 — 원문은 서명이 같은 줄 오른쪽인데 번역문은 아래 따로). 원본 글자에서 두 원문이 같은 줄에 차례로 있을 때만,
 * 앞 문단에 이미지·펜 획·쪽 나누기가 없을 때만. 두 부분 사이는 탭
 */
export function with_signature_lines(blocks: DocBlock[], source_text: string | null | undefined): DocBlock[] {
  if (!source_text?.trim()) return blocks;
  const lines = source_text.split(/\r?\n/u).map((line) => line.replace(/\s+/gu, " ").trim());
  const flat = (text: string) => text.replace(/\s+/gu, " ").trim();
  const out: DocBlock[] = [];
  for (const block of blocks) {
    const before = out.at(-1);
    // 서명 칸은 불러올 때 보통 문단이 되므로(without_signature_kind) 문단 둘을 본다. 너무 짧은 글(3자 미만)은 다른 줄에도 흔해 합치지 않는다
    if (
      (block.kind === "signature" || block.kind === "paragraph") &&
      before?.kind === "paragraph" &&
      flat(before.source).length >= 3 &&
      flat(block.source).replace(/_+$/u, "").trim().length >= 3 &&
      !block.target.includes("\n") &&
      !before.target.includes("\n") &&
      !before.image &&
      !before.ink?.length &&
      !block.page_break_before &&
      block.target !== signature_note &&
      before.source.trim() &&
      block.source.trim() &&
      // 두 글이 원문에서 저마다 한 줄이면 원래 다른 줄이다: 'Sample'·'Received' 두 줄이 아래 'Sample Received Date:' 줄 때문에 합쳐지던 것 (2026-12-11 무작위 시험)
      !(lines.includes(flat(before.source)) && lines.includes(flat(block.source))) &&
      lines.some((line) => {
        const at = line.indexOf(flat(before.source));
        return at >= 0 && line.indexOf(flat(block.source).replace(/_+$/u, "").trim(), at + flat(before.source).length) >= 0;
      })
    ) {
      const join = (a: string | undefined, b: string | undefined) => (a === undefined || b === undefined ? undefined : `${a.trim()}\t${b.trim()}`);
      const merged: DocBlock = { ...block, source: `${before.source.trim()}\t${block.source.trim()}`, target: `${before.target.trim()}\t${block.target.trim()}`, ...(before.page_break_before ? { page_break_before: true } : {}), ...(before.space_before ? { space_before: before.space_before } : {}) };
      for (const key of ["ai_target", "saved_target", "approved_target"] as const) {
        const value = join(before[key] ?? (key === "ai_target" ? undefined : before.target), block[key]);
        if (value !== undefined) merged[key] = value;
        else delete merged[key];
      }
      out[out.length - 1] = merged;
      continue;
    }
    out.push(block);
  }
  return out;
}

/** 글자 크기 배율 (본문 1) */
export const text_size_scale = { small: 0.85, large: 1.3 } as const;

/** 이름만 굵게인 줄: [굵게 할 이름, 나머지]. 탭 앞, 없으면 첫 ':' 까지 (못 나누면 null) */
/**
 * 번역문에 보일 본문 줄 굵기 — 지금은 늘 보통 굵기 (2026-12-11 담당자 요청: AI가 판단한 굵기는 자주 틀려서 빼고, 이어서 Word·Excel 파일에서 읽은 굵기도 빼 달라고 함).
 * 굵기 정보(bold, bold_exact)는 번역본에 계속 적어 두므로, 다시 보이게 하려면 여기만 바꾸면 된다. 제목·소제목·표 머리 행 굵기는 칸 종류에 따른 것이라 그대로
 */
export function shown_bold(block: DocBlock): "all" | "label" | undefined {
  void block;
  return undefined;
}

export function bold_label_split(text: string): [string, string] | null {
  const tab = text.indexOf("\t");
  if (tab > 0) return [text.slice(0, tab), text.slice(tab)];
  const colon = text.search(/[:：]/u);
  if (colon > 0 && colon < 60) return [text.slice(0, colon + 1), text.slice(colon + 1)];
  return null;
}

/** 값을 같은 자리에 맞출 줄 묶음: 이어진 '이름<탭>값' 문단들 (칸 id 목록) */
export function label_groups(blocks: DocBlock[]) {
  const groups: string[][] = [];
  let current: string[] = [];
  for (const block of blocks) {
    // 오른쪽 끝으로 미는 줄(tab_right)은 값 열 맞추기에서 뺀다.
    // 번역에서 값을 지워도 원문이 '이름<탭>값' 줄이면 묶음에 남긴다 (2026-12-11 담당자 지적 — 한 줄의 값을 지우자 묶음이 둘로 갈려
    // 그 줄과 아래 줄들의 원문·한국어 뜻 값 자리가 왼쪽으로 옮겨졌음)
    const label_line = block.kind === "paragraph" && !block.tab_right && Boolean(split_label(block.target) || split_label(block.source));
    if (label_line && !block.page_break_before) current.push(block.id);
    else {
      if (current.length) groups.push(current);
      current = label_line ? [block.id] : [];
    }
  }
  if (current.length) groups.push(current);
  return groups;
}

export function with_ai_baseline(blocks: DocBlock[]): DocBlock[] {
  return blocks.map((block) =>
    block.kind === "table"
      ? { ...block, rows: block.rows.map((row) => ({ ...row, cells: row.cells.map((cell) => ({ ...cell, ai_target: cell.target })) })) }
      : block.kind === "signature" && block.target === signature_note
        ? block
        : { ...block, ai_target: block.target },
  );
}

/** [원문 확인 필요]가 적힌 칸(문단)의 키 ('AI가 못 읽은 곳') */
export function unread_places(blocks: DocBlock[]) {
  const out = new Set<string>();
  for (const block of blocks) {
    if (block.kind === "table") block.rows.forEach((row, r) => row.cells.forEach((cell, c) => cell.target.includes(unclear_mark) && out.add(cell_key(block.id, r, c))));
    else if (block.kind !== "signature" && block.target.includes(unclear_mark)) out.add(block.id);
  }
  return out;
}

/**
 * 원본 대조 결과를 'AI가 못 읽은 곳'과 나머지로 나눈다. AI가 못 읽은 칸의 고칠 곳(빠진 값)은 그 칸을 채울 값이므로
 * '원본 파일과 다른 값' 수에서 빼고 'AI가 못 읽은 곳'에 함께 보여 준다 (한 곳을 두 번 세지 않게)
 */
/** 고침이 빠진 값을 채우는 것('(빠짐) → 0.01')인지 */
export const is_missing_fix = (text: string) => text.startsWith("(빠짐) →");

/** 값 경고의 고침이 모두 빠진 값 채우기인지 (고침 목록이 없으면 그렇다고 본다: 못 읽은 칸에서는 예전처럼 주황) */
export const only_missing_fixes = (issue: VerifyIssue) => !issue.fixes?.length || issue.fixes.every(is_missing_fix);

export function split_unread(check: SourceCheck, blocks: DocBlock[]) {
  const places = unread_places(blocks);
  // 못 읽은 칸이라도 '0.08 → 0.05'처럼 적힌 값이 틀린 것은 빨강으로 남긴다 (빠진 값 '(빠짐) → …'만 그 칸을 채울 값)
  const unread_fix = (fix: SourceFix) => fix.at !== null && places.has(fix.at) && is_missing_fix(fix.text);
  const unread_fixes = check.fixes.filter(unread_fix);
  const fixes = check.fixes.filter((fix) => !unread_fix(fix));
  return { places: [...places], unread_fixes, fixes, count: check.count - unread_fixes.length };
}

export function summarize_checks(checks: Map<string, VerifyIssue[]>) {
  let mismatch = 0;
  let empty = 0;
  let unclear = 0;
  let manual = 0;
  let edited = 0;
  let saved_edited = 0;
  let mine = 0;
  for (const issues of checks.values()) {
    // AI가 못 읽은 칸([원문 확인 필요])은 그 자리 값이 빠져 '원문과 다름'도 같이 걸리므로 'AI가 못 읽은 곳'으로만 센다
    // 단, 적힌 값이 틀린 고침('0.08 → 0.05')이 있으면 못 읽은 칸이어도 '원문과 다름'으로 센다
    const unread = issues.some((issue) => issue.kind === "unclear");
    const red_values = issues.filter((issue) => is_value_issue(issue) && !issue.soft && !(unread && only_missing_fixes(issue)));
    // 내가 고쳐서 생긴 값 경고만 있는 칸(mark_my_edits)은 화면처럼 주황 '내가 고친 곳'으로 센다
    if (red_values.length && red_values.every((issue) => issue.mine)) mine += 1;
    else if (red_values.length) mismatch += 1;
    // 같은 칸에 원문과 다른 값도 있으면 그쪽으로만 센다 (한 번의 수정을 두 번 세지 않게)
    const changed = issues.find((issue) => issue.kind === "edited");
    if (changed && !issues.some((issue) => is_value_issue(issue) && !issue.soft)) {
      if (changed.base === "saved") saved_edited += 1;
      else edited += 1;
    }
    if (issues.some((issue) => issue.kind === "empty")) empty += 1;
    if (issues.some((issue) => issue.kind === "unclear")) unclear += 1;
    if (issues.some((issue) => issue.kind === "pair_check" || issue.soft)) manual += 1;
  }
  return { mismatch, empty, unclear, manual, edited, saved_edited, mine, total: checks.size };
}

/** 칸마다 번역을 처음 번역(없으면 번역본을 열 때의 글)으로 되돌린 문서 */
export function first_version(blocks: DocBlock[]): DocBlock[] {
  const first = <T extends { target: string; plain_target?: string; ai_target?: string; saved_target?: string }>(item: T): T => {
    const was = item.ai_target ?? item.saved_target;
    if (was === undefined || (was === item.target && item.plain_target === undefined)) return item;
    const copy = { ...item, target: was };
    delete copy.plain_target;
    return copy;
  };
  return blocks.map((block) => (block.kind === "table" ? { ...block, rows: block.rows.map((row) => ({ ...row, cells: row.cells.map(first) })) } : block.kind === "signature" ? block : first(block)));
}

/** 칸(문단) 키의 원문·번역 글 */
export function block_text_at(blocks: DocBlock[], at: string, side: "source" | "target"): string {
  const [id, r, c] = at.split(":");
  const block = blocks.find((item) => item.id === id);
  if (block?.kind === "table") return block.rows[Number(r)]?.cells[Number(c)]?.[side] ?? "";
  return block && side in block ? ((block as { source?: string; target?: string })[side] ?? "") : "";
}

const red_value = (issue: VerifyIssue) => is_value_issue(issue) && !issue.soft;

/**
 * 칸 경고에 '내가 고쳐서 생긴 값'(mine) 표시를 붙인다: 처음 번역에서는 같은 종류의 값 경고가 없었고 그 칸의 글이 바뀌었으면 mine.
 * 처음 번역부터 원본 파일과 달랐던 칸(first_source.fixes)은 AI가 틀린 것으로 둔다. 화면(coa_panes)과 검수 완료 창이 같이 쓴다
 */
export function mark_my_edits(checks: Map<string, VerifyIssue[]>, blocks: DocBlock[], first_blocks: DocBlock[], first_checks: Map<string, VerifyIssue[]>, first_source: SourceCheck | null) {
  const out = new Map(checks);
  const first_wrong = new Set((first_source?.fixes ?? []).map((fix) => fix.at));
  for (const [at, issues] of out) {
    if (!issues.some(red_value) || first_wrong.has(at) || block_text_at(blocks, at, "target") === block_text_at(first_blocks, at, "target")) continue;
    const first = first_checks.get(at) ?? [];
    out.set(at, issues.map((issue) => (red_value(issue) && !first.some((was) => was.kind === issue.kind) ? { ...issue, mine: true } : issue)));
  }
  return out;
}

/** 원본 파일 대조에 걸린 칸 가운데 내가 고쳐서 생긴 것 (처음 번역은 원본 파일과 같았고, 칸 검사에도 AI가 틀린 값이 없음) */
export function my_edit_places(source_check: SourceCheck, first_source: SourceCheck | null, blocks: DocBlock[], first_blocks: DocBlock[], checks: Map<string, VerifyIssue[]>) {
  const out = new Set<string>();
  if (!first_source) return out;
  const first_wrong = new Set(first_source.fixes.map((fix) => fix.at));
  for (const fix of source_check.fixes) {
    if (!fix.at || first_wrong.has(fix.at) || block_text_at(blocks, fix.at, "target") === block_text_at(first_blocks, fix.at, "target")) continue;
    const values = (checks.get(fix.at) ?? []).filter(red_value);
    if (values.length && !values.every((issue) => issue.mine)) continue;
    out.add(fix.at);
  }
  return out;
}

/** 읽어 낸 원문에서 찾은 LOT 번호 (보관함 검색용. 문서에 없으면 만들지 않는다) */
export function find_lot(text: string | null | undefined) {
  if (!text) return null;
  const match = /(?:LOT|Lot|lot|Batch|batch|로트|제조번호|Số lô)\s*(?:No\.?|번호|Number)?\s*[:：#]?\s*([A-Za-z0-9][A-Za-z0-9-]{2,30})/.exec(text);
  return match ? match[1] : null;
}
