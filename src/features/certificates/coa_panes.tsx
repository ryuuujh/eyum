"use client";

// 원본·번역본 비교 칸. 왼쪽: 원본 미리보기(PDF·이미지는 파일 그대로, 문서 파일은 읽어 낸 글자). 오른쪽: 번역본 편집.
// 원본·번역본은 같은 높이의 칸 안에서 각각 스크롤한다. 확대·축소(PDF 포함)와 크게 보기를 지원하며 원본은 수정하지 않는다.
import { createContext, Fragment, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from "react";
import { plain_view, with_layout, is_image_holder, layout_key, type ImageFix, lines_above_break, image_lines_above, with_break_image_room, column_source_align, shown_bold, only_missing_fixes, first_version, block_text_at, mark_my_edits, my_edit_places, frame_runs, without_frame, absent_pages, block_ink_of, body_pt, text_scale_of, cell_align_of, col_widths_of, label_cols_of, font_pt_of, ink_at, table_align_of, table_spans, text_align_of, blocks_from_text, cell_key, check_against_source, file_column_key, file_fix_key, insert_lost_line, insert_row, new_block_id, remove_row, join_adjacent_fixes, without_judgement_words, word_checks_enabled, locate, block_image_of, image_offset, image_offset_limit_mm, image_place, signature_height_range, signature_image_mm, signature_width_range, signature_note, signature_text, space_lines, space_lines_max, breaks_before, tidy_label_gap, text_size_scale, bold_label_split, split_unread, split_fixes, unclear_mark, verify_blocks, type DocBlock, type InkStroke, type PairIssue, type SignatureImage, type SourceItem, type VerifyIssue } from "./coa_document";
import { BlockImageEditor, DocImage, SealDialog, SignatureLine, pdf_spot, remember_view_nudge, text_origin, view_only_plain, type ImageSize } from "./coa_seal_picker";
import { fill_scale, page_cuts, preview_pages } from "./coa_page_lines";
import { image_file_of, read_seal_image, SealError } from "./coa_seal";
import { label_tab_stops } from "./coa_label_tabs";
import { apply_preview_edit, caret_offset, caret_point, key_edit, linear_text, pad_spaces, place_lines, only_moved, place_text, shown_cell, shown_index, shown_prefix, space_hidden, tone_place, type EditKey, type EditPlace, type KeyEdit } from "./coa_preview_edit";

/** 원문·한국어 뜻 줄 글자 크기 (번역문 대비, coa.module.css .source_hint·.gloss_hint의 .86em) */
const hint_scale = 0.86;
import { InkLayer, PenBar, PenOverlay, type PenState } from "./coa_ink";
import { docx_mime, is_image_mime, xlsx_mime } from "./coa_files";
import { apply_docx_layout, read_docx_layout } from "./coa_docx_layout";
import { apply_xlsx_layout, read_xlsx_layout } from "./coa_xlsx_layout";
import { fetch_gloss, gloss_key_of, load_gloss, needs_gloss, save_gloss, type GlossMap } from "./coa_gloss";
import { open_pdf, pdf_max_pages, render_pdf_page, type PdfDoc } from "./coa_pdf_render";
import { print_html } from "./coa_export";
import styles from "./coa.module.css";

const zoom_steps = [0.6, 0.75, 0.9, 1, 1.15, 1.3, 1.5, 1.75, 2];

// 배율은 보통 칸과 크게 보기가 따로 갖는다. 크게 보기는 열 때마다 100%(한 쪽이 화면에 다 들어오는 크기)에서 시작하고,
// 닫으면 보통 칸은 크게 보기 전의 배율 그대로 (크게 보기에서 키운 배율이 보통 칸으로 넘어오지 않게)
function useZoom() {
  const [index, set_index] = useState({ normal: 3, expanded: 3 });
  const [mode, set_mode] = useState<"normal" | "expanded">("normal");
  const step = (change: (value: number) => number) => set_index((value) => ({ ...value, [mode]: change(value[mode]) }));
  return {
    zoom: zoom_steps[index[mode]],
    out: () => step((value) => Math.max(0, value - 1)),
    in: () => step((value) => Math.min(zoom_steps.length - 1, value + 1)),
    reset: () => step(() => 3),
    /** 크게 보기 중인지 */
    expanded: mode === "expanded",
    /** Pane이 크게 보기를 열고 닫을 때 알린다 */
    on_expanded: (expanded: boolean) => {
      if (expanded) set_index((value) => ({ ...value, expanded: 3 }));
      set_mode(expanded ? "expanded" : "normal");
    },
  };
}

/** 이 칸이 크게 보기 중인지 (원본 PDF·이미지가 한 쪽이 화면에 다 들어오게 맞추는 데 쓴다) */
const ExpandedContext = createContext(false);

// 칸 크게 보기: 화면 위에 칸 하나를 크게 띄우고(뒤는 어둡게), 문서는 가운데에 두고 칸 안에서 스크롤한다. Esc·바깥 누르기로 닫는다.
function Pane({
  title,
  extra,
  tools,
  bar,
  children,
  cover,
  on_expanded,
  on_wheel_zoom,
}: {
  title: ReactNode;
  extra?: ReactNode;
  tools?: ReactNode;
  bar?: ReactNode;
  children: ReactNode;
  /** 칸 내용 위에 가운데로 겹쳐 띄우는 안내 (예: AI 번역 중). 아래 내용은 흐리게 두고 스크롤과 상관없이 늘 가운데 */
  cover?: ReactNode;
  on_expanded?: (expanded: boolean) => void;
  /** 칸 안에서 Ctrl+휠(터치패드 벌리기·오므리기 포함): 1 = 확대, -1 = 축소. 오른쪽 위 −/+와 같은 배율 단계 */
  on_wheel_zoom?: (direction: 1 | -1) => void;
}) {
  const [expanded, set_expanded_state] = useState(false);
  // 열고 닫을 때 배율(보통 칸 / 크게 보기)을 바꾸도록 알린다. Esc는 아래 효과에서 닫으므로 최신 함수를 ref로 둔다
  const notify = useRef(on_expanded);
  const wheel_zoom = useRef(on_wheel_zoom);
  useEffect(() => {
    notify.current = on_expanded;
    wheel_zoom.current = on_wheel_zoom;
  });
  // Ctrl+휠은 브라우저가 화면 전체(또는 PDF 보기 안쪽)를 확대하므로 막고 칸의 배율을 바꾼다.
  // 터치패드는 작은 값이 여러 번 오므로 모아서 한 단계씩 (passive가 아니어야 막을 수 있어 직접 붙인다)
  const body = useRef<HTMLDivElement>(null);
  // 크게 보기의 종이 폭: 원본 PDF 한 쪽이 창 높이에 맞는 폭과 같게 (칸 머리 아래 높이 기준이라 대조 줄이 있는 번역본 칸도 원본과 같은 폭).
  // 글자 문서(번역본·Word 등 글자 원본)는 이 폭의 종이로 보이고, 길면 스크롤한다
  const section = useRef<HTMLElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const [sheet, set_sheet] = useState(0);
  useEffect(() => {
    const box = section.current;
    if (!expanded || !box) return;
    const measure = () => {
      const page_height = box.clientHeight - (head.current?.offsetHeight ?? 0);
      set_sheet(Math.round(Math.min(box.clientWidth, max_sheet, (page_height - page_gap * 2) / page_ratio + page_gap * 2)));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, [expanded]);
  useEffect(() => {
    const box = body.current;
    if (!box) return;
    let total = 0;
    let last = 0;
    // 칸을 끝까지 내린(올린) 뒤에도 휠을 계속 굴리면 바깥 화면이 이어서 움직이게 한다 (2026-12-12 담당자 요청 — 브라우저는 굴리던 동안에는
    // 그 칸에 붙잡혀 있어, 끝에 닿아도 잠깐 멈췄다 다시 굴려야 바깥이 움직였다). 크게 보기(창)에서는 뒤 화면을 움직이지 않는다
    const pass_on = (event: WheelEvent) => {
      if (event.deltaY === 0 || Math.abs(event.deltaX) > Math.abs(event.deltaY) || box.closest("[data-expanded]")) return false;
      const down = event.deltaY > 0;
      const stuck = (element: HTMLElement) => (down ? element.scrollTop + element.clientHeight >= element.scrollHeight - 1 : element.scrollTop <= 0);
      const scrolls = (element: HTMLElement) => element.scrollHeight > element.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(element).overflowY);
      // 휠 아래에 더 굴릴 수 있는 안쪽 칸이 있으면 그 칸이 먼저
      for (let inner = event.target as HTMLElement | null; inner && inner !== box; inner = inner.parentElement) if (scrolls(inner) && !stuck(inner)) return false;
      if (!stuck(box)) return false;
      let outer: HTMLElement | null = box.parentElement;
      while (outer && !(scrolls(outer) && !stuck(outer))) outer = outer.parentElement;
      const target = outer ?? (document.scrollingElement as HTMLElement | null);
      if (!target || stuck(target)) return false;
      const unit = event.deltaMode === 1 ? 40 : event.deltaMode === 2 ? target.clientHeight : 1;
      event.preventDefault();
      target.scrollBy({ top: event.deltaY * unit });
      return true;
    };
    const on_wheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return void pass_on(event);
      if (!wheel_zoom.current) return;
      event.preventDefault();
      if (event.timeStamp - last > 300) total = 0;
      last = event.timeStamp;
      total += event.deltaY;
      if (Math.abs(total) < 40) return;
      wheel_zoom.current(total < 0 ? 1 : -1);
      total = 0;
    };
    box.addEventListener("wheel", on_wheel, { passive: false });
    return () => box.removeEventListener("wheel", on_wheel);
  }, []);
  const set_expanded = (value: boolean) => {
    set_expanded_state(value);
    notify.current?.(value);
  };
  useEffect(() => {
    if (!expanded) return;
    const on_key = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      set_expanded_state(false);
      notify.current?.(false);
    };
    const root = document.documentElement;
    const before = root.style.overflow;
    root.style.overflow = "hidden";
    window.addEventListener("keydown", on_key);
    return () => {
      root.style.overflow = before;
      window.removeEventListener("keydown", on_key);
    };
  }, [expanded]);
  return (
    <>
      {expanded && <div className={styles.pane_backdrop} onClick={() => set_expanded(false)} aria-hidden="true" />}
      <section ref={section} className={styles.pane} data-expanded={expanded || undefined} role={expanded ? "dialog" : undefined} aria-modal={expanded || undefined}>
        <div ref={head} className={styles.pane_head}>
          <div className={styles.pane_title}>{title}</div>
          <div className={styles.pane_tools}>
            {extra}
            {tools}
            <button
              type="button"
              className={styles.expand_button}
              aria-label={expanded ? "작게 보기" : "크게 보기"}
              aria-pressed={expanded}
              onClick={() => set_expanded(!expanded)}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                {expanded ? <path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7" /> : <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />}
              </svg>
            </button>
          </div>
        </div>
        {bar && <div className={styles.pane_bar}>{bar}</div>}
        <div className={styles.pane_stage}>
          <div ref={body} className={styles.pane_body} style={expanded && sheet ? { ["--sheet" as string]: `${sheet}px` } : undefined} inert={Boolean(cover)} data-covered={cover ? "" : undefined}>
            <ExpandedContext.Provider value={expanded}>{children}</ExpandedContext.Provider>
          </div>
          {cover && <div className={styles.pane_cover}>{cover}</div>}
        </div>
      </section>
    </>
  );
}

function ZoomTools({ zoom }: { zoom: ReturnType<typeof useZoom> }) {
  return (
    <span className={styles.zoom_group}>
      <button type="button" className={styles.zoom_button} onClick={zoom.out} aria-label="축소">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5M8 11h6" />
        </svg>
      </button>
      <button type="button" className={styles.zoom_value} onClick={zoom.reset}>
        {Math.round(zoom.zoom * 100)}%
      </button>
      <button type="button" className={styles.zoom_button} onClick={zoom.in} aria-label="확대">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5M8 11h6M11 8v6" />
        </svg>
      </button>
    </span>
  );
}

/** 읽기 전용 문서 보기 (원본 글자, 번역 미리보기 공용) */
export function DocView({ blocks, side }: { blocks: DocBlock[]; side: "source" | "target" }) {
  const text = (block: { source: string; target: string }) => (side === "source" ? block.source : block.target);
  const body = (block: DocBlock) => {
    if (block.kind === "table") {
      const columns = Math.max(1, ...block.rows.map((row) => row.cells.length));
      const widths = col_widths_of(block);
      const labels = label_cols_of(block);
      return (
        <table className={styles.doc_table} style={widths ? { tableLayout: "fixed" } : undefined}>
          {widths && (
            <colgroup>
              {widths.map((width, c) => (
                <col key={c} style={{ width: `${width}%` }} />
              ))}
            </colgroup>
          )}
          <tbody>
            {block.rows.map((row, r) => (
              <tr key={r}>
                {Array.from({ length: columns }, (_, c) => {
                  const Cell = row.header ? "th" : "td";
                  const cell = row.cells[c];
                  // 원본 파일에서 읽은 칸 정렬 (Word·Excel 원본, 없으면 왼쪽)
                  const align = cell ? cell_align_of(block, cell) : null;
                  return <Cell key={c} data-label={!row.header && labels?.[c] ? "" : undefined} style={align ? { textAlign: align } : undefined}>{cell ? text(cell) : ""}</Cell>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      );
    }
    const value = text(block);
    // 문장 끝에 넣은 이미지는 그 글 바로 뒤 같은 단락에
    const image = side === "target" ? block_image_of(block) : null;
    const tail = image && image_place(block, image) === "inline" ? <> <DocImage image={image} extra={styles.image_inline} /></> : null;
    // 원본 파일에서 읽은 줄 정렬 (없으면 그 줄 종류의 기본)
    const line_align = text_align_of(block);
    const look = line_align ? { textAlign: line_align } : undefined;
    if (block.kind === "title") return <p className={styles.doc_title} style={look}>{value}{tail}</p>;
    if (block.kind === "heading") return <p className={styles.doc_heading} style={look}>{value}{tail}</p>;
    if (block.kind === "bullet") return <p className={styles.doc_bullet} style={look}>• {value}{tail}</p>;
    return <p className={styles.doc_para} style={look}>{value}{tail}</p>;
  };
  return (
    <>
      {blocks.map((block) => {
        // 이미지(직인·로고 등)는 번역본 쪽에서만, 고른 자리에
        const image = side === "target" ? block_image_of(block) : null;
        if (block.kind === "signature") return <SignatureLine key={block.id} text={text(block)} image={image} className={styles.doc_signature} />;
        const place = image ? image_place(block, image) : null;
        // 떠 있는 이미지: 칸 왼쪽 위에서 옮긴 만큼 겹쳐 (칸 자리는 차지하지 않음)
        if (image && place === "free")
          return (
            <div key={block.id} className={styles.block_image}>
              {body(block)}
              <div className={styles.free_layer}>
                <DocImage image={image} extra={styles.free_image} />
              </div>
            </div>
          );
        return (
          <Fragment key={block.id}>
            {image && place === "above" && <DocImage image={image} />}
            {body(block)}
            {image && place === "below" && <DocImage image={image} />}
          </Fragment>
        );
      })}
    </>
  );
}

// 원본을 담는 칸(pane_body)의 보이는 폭·높이를 잰다
function useBoxSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, set_size] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const box = ref.current?.parentElement;
    if (!box) return;
    const measure = () => set_size({ width: box.clientWidth, height: box.clientHeight });
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    measure();
    return () => observer.disconnect();
  }, []);
  return { ref, ...size };
}

/**
 * 확대·축소해도 보고 있던 곳(칸 가운데)이 그대로 있게 칸 스크롤을 맞춘다 (2026-12-08 담당자 요청 — 확대하면 스크롤이 왼쪽 끝에 그대로라
 * 가운데 있던 문서가 오른쪽으로 밀리고 왼쪽 빈 회색만 보여 헷갈림). 스크롤할 때마다 칸 가운데가 내용의 어디(비율)인지 기억해 두고,
 * 크기가 바뀐 뒤 같은 비율 자리를 다시 칸 가운데로. 처음에는 가로 가운데·맨 위
 */
function useZoomAnchor(ref: RefObject<HTMLElement | null>, size_key: number) {
  const anchor = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    const box = ref.current?.parentElement;
    if (!box) return;
    const remember = () => {
      anchor.current = {
        x: box.scrollWidth ? (box.scrollLeft + box.clientWidth / 2) / box.scrollWidth : 0.5,
        y: box.scrollHeight ? (box.scrollTop + box.clientHeight / 2) / box.scrollHeight : 0,
      };
    };
    box.addEventListener("scroll", remember, { passive: true });
    return () => box.removeEventListener("scroll", remember);
  }, [ref]);
  useLayoutEffect(() => {
    const box = ref.current?.parentElement;
    if (!box || !size_key) return;
    scroll_to_anchor(box, anchor.current);
  }, [ref, size_key]);
}

/** 기억한 비율 자리(없으면 가로 가운데·세로는 그대로)를 칸 가운데로 */
function scroll_to_anchor(box: HTMLElement, at: { x: number; y: number } | null) {
  box.scrollLeft = Math.max(0, (at?.x ?? 0.5) * box.scrollWidth - box.clientWidth / 2);
  if (at) box.scrollTop = Math.max(0, at.y * box.scrollHeight - box.clientHeight / 2);
}

const page_ratio = 1.415; // A4 세로/가로 (어림값)
const page_gap = 12;
const max_sheet = 832; // 폭 맞춤 최대 폭 (글자 원본 .doc 최대 폭 52rem과 같게)

// 문서 미리보기: 칸 폭에 맞춰(번역본과 나란히 읽기) 쪽수만큼 높이를 잡고, 칸 안에서 스크롤한다. 확대하면 커진다.
// 크게 보기에서는 100%일 때 한 쪽이 화면(칸 높이)에 다 들어오는 폭으로 맞춘다.
function PdfFrame({ url, pages, title, zoom }: { url: string; pages: number; title: string; zoom: number }) {
  const { ref, width, height: box_height } = useBoxSize<HTMLDivElement>();
  const expanded = useContext(ExpandedContext);
  const count = Math.max(1, Math.min(pages, 40));
  // 한 쪽 높이 = (폭 - 여백) × 쪽 비율 + 여백 → 칸 높이에 맞는 폭
  const page_fit = (box_height - page_gap * 2) / page_ratio + page_gap * 2;
  const fit_width = Math.min(width, max_sheet, expanded && box_height ? page_fit : Number.POSITIVE_INFINITY);
  const frame_width = Math.round(Math.max(fit_width, 200) * zoom);
  const height = width && box_height ? Math.round(count * ((frame_width - page_gap * 2) * page_ratio + page_gap) + page_gap) : undefined;
  useZoomAnchor(ref, height ? frame_width : 0);
  return (
    <div ref={ref} className={styles.pdf_wrap}>
      {/* 칸 크기를 잰 뒤에 띄워야 미리보기가 처음부터 맞는 배율로 열린다 */}
      {height ? (
        <div className={styles.pdf_sheet} style={{ width: `${frame_width}px`, height: `${height}px` }}>
          <iframe className={styles.pane_frame} src={`${url}#toolbar=0&navpanes=0&view=FitH`} title={`원본 미리보기: ${title}`} />
          {/* PDF 보기는 별도 화면이라 Ctrl+휠이 그 안에서만 확대된다. 투명한 덮개로 휠을 칸이 받게 해
              Ctrl+휠은 칸 배율(−/+)로, 그냥 휠은 칸 스크롤로 */}
          <div className={styles.pdf_cover} aria-hidden="true" />
        </div>
      ) : null}
    </div>
  );
}

/**
 * 원본 PDF를 쪽마다 직접 그린다 (2026-12-08 담당자 요청 — 브라우저 PDF 보기는 쪽을 틀 폭보다 훨씬 작게 그렸음).
 * 모든 쪽을 같은 폭(칸 폭, 최대 832px)에 맞춰 위아래로 잇고, 확대하면 그 폭에 배율을 곱한다. 크게 보기 100%는 첫 쪽이 칸 높이에 다 들어오는 폭.
 * 화면 근처의 쪽만 그리고(멀어지면 비움) 확대·축소가 멈춘 뒤 다시 선명하게 그린다. 열지 못하는 PDF(암호 등)는 예전 브라우저 PDF 보기로.
 * 파일이 바뀌면 key로 새로 만든다
 */
function PdfPages({ file, url, pages, title, zoom }: { file: Blob; url: string; pages: number; title: string; zoom: number }) {
  const { ref, width, height: box_height } = useBoxSize<HTMLDivElement>();
  const expanded = useContext(ExpandedContext);
  const [doc, set_doc] = useState<PdfDoc | null>(null);
  const [failed, set_failed] = useState(false);
  useEffect(() => {
    let alive = true;
    let opened: PdfDoc | null = null;
    open_pdf(file)
      .then((result) => {
        if (alive) {
          opened = result;
          set_doc(result);
        } else void result.proxy.loadingTask.destroy();
      })
      .catch(() => {
        if (alive) set_failed(true);
      });
    return () => {
      alive = false;
      if (opened) void opened.proxy.loadingTask.destroy();
    };
  }, [file]);
  const first = doc?.sizes[0];
  const first_ratio = first ? first.height / first.width : page_ratio;
  const page_fit = (box_height - page_gap * 2) / first_ratio + page_gap * 2;
  const fit_width = Math.min(width, max_sheet, expanded && box_height ? page_fit : Number.POSITIVE_INFINITY);
  const sheet_width = Math.round(Math.max(fit_width, 200) * zoom);
  const page_width = sheet_width - page_gap * 2;
  useZoomAnchor(ref, doc && width ? sheet_width : 0);
  if (failed) return <PdfFrame url={url} pages={pages} title={title} zoom={zoom} />;
  return (
    <div ref={ref} className={styles.pdf_wrap}>
      {doc && width ? (
        <div className={styles.pdf_pages} style={{ width: `${sheet_width}px`, padding: `${page_gap}px`, gap: `${page_gap}px` }}>
          {doc.sizes.map((size, index) => (
            <PdfPageCanvas key={index} doc={doc} index={index} width={page_width} height={Math.round((page_width * size.height) / size.width)} scroll_root={ref} />
          ))}
          {doc.proxy.numPages > pdf_max_pages && <p className={styles.pdf_note}>앞 {pdf_max_pages}쪽만 보여 줍니다 (전체 {doc.proxy.numPages}쪽).</p>}
        </div>
      ) : (
        <p className={styles.pdf_note}>원본 PDF를 여는 중…</p>
      )}
    </div>
  );
}

/** PDF 한 쪽: 칸에서 보이는 곳 근처(위아래 1200px)에 오면 그리고, 멀어지면 캔버스를 비워 메모리를 돌려준다 */
function PdfPageCanvas({ doc, index, width, height, scroll_root }: { doc: PdfDoc; index: number; width: number; height: number; scroll_root: RefObject<HTMLElement | null> }) {
  const canvas_ref = useRef<HTMLCanvasElement>(null);
  const [near, set_near] = useState(false);
  useEffect(() => {
    const canvas = canvas_ref.current;
    if (!canvas) return;
    const observer = new IntersectionObserver(([entry]) => set_near(entry.isIntersecting), { root: scroll_root.current?.parentElement ?? null, rootMargin: "1200px 0px" });
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [scroll_root]);
  useEffect(() => {
    const canvas = canvas_ref.current;
    if (!canvas) return;
    if (!near) {
      clear_canvas(canvas);
      return;
    }
    // 확대·축소를 연달아 누르면 마지막 크기로 한 번만 다시 그린다 (그 사이에는 이전 그림을 늘려 보여 줌)
    let job: ReturnType<typeof render_pdf_page> | null = null;
    const timer = window.setTimeout(() => {
      job = render_pdf_page(doc, index, canvas, width);
    }, 150);
    return () => {
      window.clearTimeout(timer);
      job?.cancel();
    };
  }, [doc, index, width, near]);
  return <canvas ref={canvas_ref} className={styles.pdf_page} style={{ width: `${width}px`, height: `${height}px` }} role="img" aria-label={`원본 ${index + 1}쪽`} />;
}

/** 멀어진 쪽의 그림을 비운다 (캔버스 크기를 0으로) */
function clear_canvas(canvas: HTMLCanvasElement) {
  canvas.width = 0;
  canvas.height = 0;
}

// 이미지 원본: PDF와 같이 칸 폭에 맞추고, 확대하면 커지고 스크롤한다.
// 크게 보기에서는 100%일 때 그림 전체가 화면(칸 높이)에 다 들어오게 맞춘다.
function FitImage({ url, title, zoom }: { url: string; title: string; zoom: number }) {
  const { ref, width, height } = useBoxSize<HTMLDivElement>();
  const expanded = useContext(ExpandedContext);
  const [ratio, set_ratio] = useState(0); // 그림 가로/세로
  const pad = 24;
  const height_fit = expanded && height && ratio ? (height - pad) * ratio : Number.POSITIVE_INFINITY;
  const shown_width = width ? Math.round(Math.min(width - pad, max_sheet, height_fit) * zoom) : 0;
  useZoomAnchor(ref, ratio ? shown_width : 0);
  return (
    <div ref={ref} className={styles.image_wrap}>
      {/* eslint-disable-next-line @next/next/no-img-element -- 사용자가 올린 원본 파일(blob)을 그대로 보여 준다 */}
      <img
        src={url}
        alt={`원본 성적서: ${title}`}
        onLoad={(event) => set_ratio(event.currentTarget.naturalWidth / Math.max(1, event.currentTarget.naturalHeight))}
        style={width ? { width: `${shown_width}px`, height: "auto" } : undefined}
      />
    </div>
  );
}

// 문서 미리보기 (2026-12-08 담당자 요청): 번역본을 내려받을 PDF와 같은 모양으로 본다.
// PDF 내보내기가 쓰는 인쇄용 문서(print_html)를 그대로 A4 폭(210mm) 틀에 넣고 칸 폭에 맞춰 줄인다 — 화면과 PDF가 따로 놀지 않게.
// 원문·한국어 줄, 대조 표시는 PDF처럼 빠진다. 읽기 전용(누르기·휠은 칸이 받음).
// 쪽 나눔 (2026-12-11 담당자 지적 — 한 장으로 이어 보여 쪽 나누기가 안 보였음): 편집창 쪽 표시와 같은 규칙으로 쪽이 넘어가는 자리를 찾아
// A4 종이를 쪽마다 따로 그리고, 종이마다 같은 문서의 그 쪽 부분만 보인다. 재기 전에는 한 장으로
const a4_px = 794; // 210mm (96dpi)
const a4_height_px = 1123; // 297mm
const print_page_gap = 12;
// 쪽 본문 높이: 297mm − 위·아래 여백 15mm씩. 마지막 쪽은 글이 끝난 아래도 종이 끝까지 보인다 (글 아래에 놓은 서명·직인 이미지가 잘리지 않게, 2026-12-11)
const print_body_px = ((297 - 30) * 96) / 25.4;

// Word·Excel 원본을 A4 종이 모양으로 (2026-12-11 담당자 요청 — "별로면 다시 삭제할 거야"라 시험 삼아 넣음).
// 빼려면 source_paper_mimes를 빈 배열로 하거나, 이 컴포넌트와 원본 칸의 SourcePaper 줄, coa.module.css의 .source_paper 묶음을 지운다.
// 파일에서 읽은 글·표를 A4 폭(210mm, 여백 15mm) 종이에 놓고 칸 폭에 맞춰 줄인 것이라, 쪽 경계선(297mm마다)은 실제 Word 쪽 나눔과 다를 수 있다
const source_paper_mimes = [docx_mime, xlsx_mime];
function SourcePaper({ zoom, children }: { zoom: number; children: ReactNode }) {
  const { ref, width } = useBoxSize<HTMLDivElement>();
  const scale = width ? (Math.min(width - page_gap * 2, max_sheet) / a4_px) * zoom : 0;
  return (
    <div ref={ref} className={styles.source_paper_box}>
      {scale > 0 && (
        <div className={styles.source_paper} style={{ zoom: scale }}>
          {children}
        </div>
      )}
    </div>
  );
}

/** 미리보기 안 칸 자리 (인쇄용 문서 px, 96dpi): 떠 있는 이미지의 기준점 = 칸 글이 시작하는 왼쪽 위 (print_html의 .ink_host와 같은 자리) */
type PreviewHost = { id: string; left: number; top: number; bottom: number };
type PreviewRect = { left: number; top: number; width: number; height: number };
// 손잡이는 모서리 넷 + 변 넷 (2026-12-12 담당자 요청 — 오른쪽·아래 변에만 있어 한쪽으로 치우쳐 보였음. 왼쪽·위 변을 더해 대칭)
type PreviewGrip = "move" | "nw" | "ne" | "sw" | "se" | "e" | "s" | "w" | "n";
const preview_grips: Exclude<PreviewGrip, "move">[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
const preview_px_per_mm = 96 / 25.4;
const free_image_of = (block: DocBlock) => {
  const image = block_image_of(block);
  return image && image_place(block, image) === "free" ? image : null;
};

/**
 * 미리보기 한 쪽의 틀. 문서(srcdoc)는 처음 붙을 때 한 번만 넣고, 그 뒤 바뀐 문서는 PrintPreview가 맞춘다
 * (고치는 중에는 틀 안 글만 갈아 끼우고, 아니면 다시 읽는다 — srcDoc 속성으로 두면 바뀔 때마다 다시 읽어 깜빡이고 커서를 잃는다)
 */
function SheetFrame({ index, html, attach, ...rest }: { index: number; html: string; attach: (index: number, el: HTMLIFrameElement | null, first_html: string, gone?: HTMLIFrameElement) => void } & Omit<ComponentProps<"iframe">, "ref" | "srcDoc">) {
  const ref = useRef<HTMLIFrameElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    attach(index, el, html);
    return () => attach(index, null, "", el);
    // 붙을 때 한 번만 (그때의 문서·처리로)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index]);
  return <iframe ref={ref} {...rest} />;
}

// 떠 있는 이미지는 문서 미리보기에서만 넣고 옮긴다 (2026-12-11 담당자 요청 — 편집 화면은 글 폭·줄바꿈이 PDF와 달라, 거기서 놓은 자리를
// 계산으로 PDF에 옮기면 문서에 따라 서명 줄에서 벗어났음. 미리보기는 내려받을 PDF 그대로라 보이는 자리가 곧 결과).
// - 인쇄용 문서는 떠 있는 이미지를 빼고 그리고(이미지는 칸 자리를 차지하지 않아 글 자리는 같다), 이미지는 그 위 층에 같은 계산
//   (칸 글 시작점 + 옮긴 mm × 쪽 채우기 배율)으로 그린다 — 옮겨도 문서를 다시 읽지 않아 깜빡이지 않는다
// - 누르면 선택, 끌어 옮기기, 모서리(비율 그대로)·오른쪽 변(가로)·아래 변(세로)으로 크기, Delete로 빼기, 화살표 1mm(Shift 5mm)
// - 놓으면 그림과 세로로 가장 많이 겹치는 칸(이미지가 없는 칸)에 다시 붙인다 — 글을 고쳐 줄이 밀려도 그 줄을 따라가게
// pending: 이미지 창·붙여넣기로 받은 이미지 → 보이는 쪽 가운데에 넣는다
type PreviewTones = ReadonlyMap<string, "red" | "amber">;
// 안내는 짧게 (2026-12-13 담당자 요청). 글을 고치는 화면의 이름은 머리줄 단추와 같은 [번역문 수정]
const move_only_note = "위치 조정 전용 · 글자는 [번역문 검수]";
const space_end_note = "줄 끝에서는 빈칸이 더 들어가지 않습니다 · 줄을 나누려면 Enter";
const tone_note = "원문과 대조할 곳 · [번역문 검수]에서 확인";
// 미리보기 틀 안에만 넣는 모양 (인쇄용 문서에는 없다): 고칠 수 있는 줄 위의 글 커서, 대조 색(편집 화면의 칸 색과 같은 빨강·주황 — 자리를 차지하지 않게 테두리 대신 바깥선), 고치는 줄의 점선
const preview_frame_css =
  '[data-b] :is(p, h1, h2, td, th) { cursor: text; } ' +
  '[data-tone] { background: #fff3f1; outline: 1.5px solid #f0a8a0; outline-offset: 1px; } [data-tone="amber"] { background: #fff8ec; outline-color: #f1c479; } ' +
  ':is(td, th)[data-tone] { outline-offset: -2px; } ' +
  '[contenteditable] { outline: 1px dashed rgb(30 122 60 / .6); outline-offset: 2px; }';

function PrintPreview({ blocks, lang, zoom, on_change, pending, on_placed, on_note, on_output_fix, on_drop_data, move_only, tones, on_open }: { blocks: DocBlock[]; lang: string; zoom: number; /** 글자는 못 고치고 자리만 (줄 앞 빈칸·빈 줄) — 글은 편집 화면에서 */ move_only?: boolean; /** 대조 결과 색: 자리(칸 id · 표 id:행:열) → 빨강·주황. 화면에만 (내보낸 파일에는 없다) */ tones?: PreviewTones; /** 줄·표 칸을 두 번 눌렀을 때 (편집 화면의 그 칸으로) */ on_open?: (key: string) => void; /** merge: 같은 칸 글을 이어 치면 되돌리기 한 단계로 묶을 이름 */ on_change?: (blocks: DocBlock[], merge?: string) => void; pending?: SignatureImage | null; on_placed?: () => void; on_note?: (note: string) => void; on_output_fix?: (fix: ImageFix) => void; /** 미리보기 글 위에 파일을 끌어 놓았을 때 (틀 안이라 바깥 칸의 놓기 처리가 받지 못한다) */ on_drop_data?: (data: DataTransfer) => void }) {
  const { ref, width } = useBoxSize<HTMLDivElement>();
  // 쪽마다 하나씩인 틀 (0 = 첫 쪽: 쪽 자리를 재는 틀)
  const frames = useRef(new Map<number, HTMLIFrameElement>());
  // 원본 쪽 채우기 배율 (2026-12-11 담당자 요청): 내려받을 PDF와 같게 미리보기에도. 재는 동안은 앞 배율로
  const [size_scale, set_size_scale] = useState(1);
  useEffect(() => {
    let live = true;
    void fill_scale(blocks, lang).then((next) => {
      if (live) set_size_scale(next);
    });
    return () => {
      live = false;
    };
  }, [blocks, lang]);
  // 칸마다 data-b로 감싼 문서(모양은 같음)로 그려 칸 자리를 잰다. 떠 있는 이미지만 바뀌면 글자가 같은 문서라 틀을 다시 읽지 않는다
  const html = useMemo(
    () =>
      print_html(
        {
          // 쪽 나누기 아래 칸의 그림 자리(새 쪽 맨 위 빈 줄)는 그림을 떼기 전에 맞춘다
          blocks: with_break_image_room(blocks).map((block) => {
            if (!free_image_of(block)) return block;
            const rest = { ...block };
            delete rest.image;
            return rest;
          }),
          file_base: "문서 미리보기",
          target_lang: lang,
          size_scale,
        },
        true,
      ),
    [blocks, lang, size_scale],
  );
  const [content_height, set_content_height] = useState(a4_height_px);
  const [paged, set_paged] = useState<{ top: number; pages: { from: number; to: number }[] } | null>(null);
  const [layout, set_layout] = useState<{ hosts: PreviewHost[]; s: number } | null>(null);
  const measure = () => {
    const doc = frames.current.get(0)?.contentDocument;
    const view = doc?.defaultView;
    if (!doc?.documentElement || !view) return;
    doc.documentElement.style.overflow = "hidden";
    set_content_height(Math.max(a4_height_px, doc.documentElement.scrollHeight));
    void preview_pages(doc).then((next) => {
      if (next && next.pages.length) set_paged(next);
      if (!doc.defaultView) return;
      // 글꼴이 다 실린 뒤의 높이로 한 번 더 (글꼴이 실리기 전 높이가 조금 작으면 틀 안에 스크롤 막대가 생길 수 있다)
      set_content_height(Math.max(a4_height_px, doc.documentElement.scrollHeight));
      // 칸 글이 시작하는 자리: 칸 위 빈 줄·쪽 나누기·가로선은 뺀다 (coa_page_lines save_geometry와 같은 기준)
      const hosts = Array.from(doc.querySelectorAll<HTMLElement>("[data-b]")).flatMap((wrap): PreviewHost[] => {
        const rects = Array.from(wrap.children)
          .filter((child) => !child.matches(".space_lines, .page_break, hr.rule"))
          .map((part) => part.getBoundingClientRect());
        if (!rects.length) return [];
        return [{ id: wrap.dataset.b ?? "", left: Math.min(...rects.map((rect) => rect.left)), top: Math.min(...rects.map((rect) => rect.top)) + view.scrollY, bottom: Math.max(...rects.map((rect) => rect.bottom)) + view.scrollY }];
      });
      set_layout({ hosts, s: parseFloat(view.getComputedStyle(doc.documentElement).getPropertyValue("--s")) || 1 });
    });
  };
  const scale = width ? (Math.min(width - page_gap * 2, max_sheet) / a4_px) * zoom : 0;
  useZoomAnchor(ref, scale ? Math.round(a4_px * scale) : 0);
  // 글을 고치면 앞 쪽 나눔대로 다시 그리고, 첫 쪽 틀이 다시 열리면 새로 잰다 (한 장으로 돌아갔다 오며 깜빡이지 않게)
  const pages = paged ? paged.pages : null;
  const sheet_width = Math.round(a4_px * scale);

  // ---- 떠 있는 이미지 층 ----
  const unit = preview_px_per_mm * (layout?.s ?? 1);
  /**
   * 그림은 한 쪽(종이 한 장) 안에만 둔다 (2026-12-12 담당자 지적 — 쪽 경계에 걸친 그림이 윗부분은 앞쪽 끝, 아랫부분은 다음 쪽 맨 위에 나뉘어 보였고,
   * 쪽 나누기 아래 빈자리에 놓은 그림은 잘려 보였음). 그림의 쪽 = 붙은 칸이 있는 쪽. 자리는 그 쪽 종이의 본문 높이(위 여백 아래 267mm) 안 —
   * 쪽 나누기 뒤의 빈자리에도 놓을 수 있다(문서 높이로는 다음 쪽 범위지만 붙은 칸의 쪽에 그린다)
   */
  const page_edge = 6;
  /** 문서 높이 y가 있는 쪽 (몇째 종이) */
  const sheet_at = (y: number) => (paged ? Math.max(0, paged.pages.findLastIndex((page) => page.from <= y + 0.5)) : 0);
  /** sheet쪽 종이 안으로 위아래만 옮긴 자리. 끝에서 조금 안쪽: 고른 그림의 테두리·손잡이(상자 밖 4px)가 잘리지 않게. 쪽보다 큰 그림은 맨 위에 */
  const on_page = (rect: PreviewRect, sheet: number): PreviewRect => {
    const page = paged?.pages[Math.min(sheet, paged.pages.length - 1)];
    if (!page) return rect;
    const top = Math.max(page.from + page_edge, Math.min(rect.top, page.from + print_body_px - page_edge - rect.height));
    // 좌우도 종이 폭 안으로 (2026-12-12 담당자 지적 — 종이 오른쪽 끝에서 그림이 잘렸음)
    const left = Math.max(page_edge, Math.min(rect.left, a4_px - page_edge - rect.width));
    return Math.abs(top - rect.top) < 0.5 && Math.abs(left - rect.left) < 0.5 ? rect : { ...rect, top, left };
  };
  /**
   * 끌거나 옮긴 자리(sheet쪽 기준 문서 높이)가 실제로 어느 쪽 종이 위인지와 그 쪽 기준 자리 (2026-12-12 담당자 요청 — 여러 쪽일 때 그림을 다음 쪽으로 끌어 넘기기).
   * 종이들이 화면에 세로로 쌓인 간격(종이 높이 + 쪽 사이 틈)으로 따져, 그림 가운데가 가장 가까운 종이를 고른다
   */
  const across = (rect: PreviewRect, sheet: number): { sheet: number; rect: PreviewRect } => {
    if (!paged || !scale) return { sheet, rect };
    const last = paged.pages.length - 1;
    const start = Math.min(sheet, last);
    const pitch = a4_height_px + print_page_gap / scale;
    const stacked = start * pitch + (rect.top - paged.pages[start].from);
    const at = Math.max(0, Math.min(last, Math.round((stacked + rect.height / 2 - print_body_px / 2) / pitch)));
    return { sheet: at, rect: on_page({ ...rect, top: paged.pages[at].from + stacked - at * pitch }, at) };
  };
  const images = blocks.flatMap((block) => {
    const image = free_image_of(block);
    const host = image && layout?.hosts.find((item) => item.id === block.id);
    if (!image || !host) return [];
    const mm = signature_image_mm(image);
    const offset = image_offset(image);
    const raw = { left: host.left + offset.x * unit, top: host.top + offset.y * unit, width: mm.width * unit, height: mm.height * unit } as PreviewRect;
    // 그림의 쪽: 붙은 칸이 걸쳐 있는 쪽들 가운데 그림 가운데가 있는 쪽. 칸이 한 쪽에서 끝나면 그 쪽(쪽 나누기 뒤 빈자리 포함),
    // 칸 하나가 여러 쪽에 걸치면(칸 안에서 Enter로 길게 띄운 글·긴 표) 그림이 놓인 쪽 — 전에는 늘 칸이 시작하는 쪽이라 2쪽에 놓은 그림이 1쪽 끝으로 갔다 (2026-12-12 담당자 지적)
    const sheet = Math.max(sheet_at(host.top), Math.min(sheet_at(host.bottom - 1), sheet_at(raw.top + raw.height / 2)));
    return [{ id: block.id, image, raw, sheet, rect: on_page(raw, sheet) }];
  });
  const [selected, set_selected] = useState<string | null>(null);
  const [live, set_live] = useState<{ id: string; rect: PreviewRect } | null>(null);
  // rect: 끄는 중의 자리 — 놓는 순간에는 화면 상태(live)가 마지막 움직임을 아직 못 받았을 수 있어 여기 값을 쓴다
  const drag = useRef<{ id: string; grip: PreviewGrip; x: number; y: number; from: PreviewRect; moved: boolean; rect: PreviewRect } | null>(null);
  const round = (value: number) => Math.round(value * 10) / 10;
  // 놓은 뒤 다른 칸에 붙으면 그 그림이 새로 그려져 초점을 잃는다 → 다시 초점을 줘 Delete·화살표가 이어서 먹게
  const focus_next = useRef<{ id: string; tries: number } | null>(null);
  useEffect(() => {
    const want = focus_next.current;
    if (!want) return;
    // 새 칸에 붙은 그림은 문서가 바뀐 뒤에야 그려진다 — 그려질 때까지 몇 번 기다린다 (문서와 선택이 따로 그려질 수 있음)
    const box = Array.from(ref.current?.querySelectorAll<HTMLElement>("[data-preview-image]") ?? []).find((el) => el.dataset.previewImage === want.id);
    if (!box) {
      want.tries += 1;
      if (want.tries > 20) focus_next.current = null;
      return;
    }
    focus_next.current = null;
    box.focus({ preventScroll: true });
  });
  const select = (id: string) => {
    focus_next.current = { id, tries: 0 };
    set_selected(id);
  };
  /** 그림 자리(문서 px)가 붙을 칸과 그 칸에서 옮긴 mm. own = 지금 붙어 있는 칸(그 칸에는 다시 붙을 수 있다) */
  const spot_of = (rect: PreviewRect, own: string | null, sheet: number) => {
    if (!layout) return null;
    // 그 쪽에 걸쳐 있는 칸에만 붙인다 (그 쪽에서 시작하거나, 앞쪽에서 시작해 그 쪽까지 이어진 칸). 없으면 전처럼 모든 칸
    const on_sheet = layout.hosts.filter((host) => sheet_at(host.top) <= sheet && sheet <= sheet_at(host.bottom - 1));
    const hosts = on_sheet.length ? on_sheet : layout.hosts;
    const bottom = rect.top + rect.height;
    const middle = rect.top + rect.height / 2;
    const free = hosts
      .filter((host) => host.id === own || !block_image_of(blocks.find((block) => block.id === host.id) ?? { id: "", kind: "paragraph", source: "", target: "" }))
      .map((host) => ({ host, overlap: Math.max(0, Math.min(bottom, host.bottom) - Math.max(rect.top, host.top)), gap: middle < host.top ? host.top - middle : middle > host.bottom ? middle - host.bottom : 0 }))
      .sort((a, b) => b.overlap - a.overlap || a.gap - b.gap);
    for (const { host } of free) {
      const x_mm = round((rect.left - host.left) / unit);
      const y_mm = round((rect.top - host.top) / unit);
      if (Math.abs(x_mm) <= image_offset_limit_mm && Math.abs(y_mm) <= image_offset_limit_mm) return { id: host.id, x_mm, y_mm };
    }
    return null;
  };
  /** 그림을 넘길 쪽에 붙일 칸이 없어 put이 만든 빈 칸 (담당자가 만든 빈 단락은 아님) */
  const image_only = (block: DocBlock) => is_image_holder(blocks, block);
  /** 그림을 rect 자리·크기로 (from = 지금 붙은 칸, 새 이미지면 null). sized = 크기도 바꿈(free = 가로·세로 따로). to_sheet = 넘길 쪽을 정해 줌(키보드) */
  const put = (from: string | null, image: SignatureImage, placed: PreviewRect, sized: "ratio" | "free" | null, sheet: number, to_sheet?: number) => {
    // 종이 밖으로 옮겼으면 그 자리의 종이로 넘긴다
    const over = to_sheet === undefined ? across(placed, sheet) : { sheet: to_sheet, rect: on_page(placed, to_sheet) };
    let rect = over.rect;
    let spot = spot_of(rect, from, over.sheet);
    // 넘기려는 쪽의 칸마다 이미 그림이 있으면(한 칸에 그림 하나) 그 쪽 마지막 칸 아래에 글 없는 빈 칸을 하나 만들어 거기에 붙인다
    // (2026-12-12 담당자 화면 — 서명 줄 하나뿐인 2쪽에 이미 서명 그림이 있어, 1쪽의 서명·직인 그림을 2쪽으로 끌어도 넘어가지 않았음).
    // 빈 단락은 높이가 0이라 미리보기·PDF의 글 자리는 그대로다. 그 쪽에서 끝나는 칸이 없으면 지금 쪽 끝에 둔다
    let fresh: { after: string; id: string } | null = null;
    if (!spot && layout && on_change && over.sheet !== sheet) {
      const ends = layout.hosts.filter((host) => sheet_at(host.top) <= over.sheet && sheet_at(host.bottom - 1) === over.sheet);
      const last = ends.length ? ends.reduce((a, b) => (b.bottom > a.bottom ? b : a)) : null;
      const x_mm = last ? round((rect.left - Math.min(...layout.hosts.map((host) => host.left))) / unit) : 0;
      // 새 칸은 마지막 칸의 아래 여백(단락 4pt) 다음에서 시작한다
      const y_mm = last ? round((rect.top - last.bottom - (4 * 96 / 72) * (layout.s || 1)) / unit) : 0;
      if (last && Math.abs(x_mm) <= image_offset_limit_mm && Math.abs(y_mm) <= image_offset_limit_mm) {
        fresh = { after: last.id, id: new_block_id(blocks) };
        spot = { id: fresh.id, x_mm, y_mm };
      } else if (from) {
        rect = on_page(placed, sheet);
        spot = spot_of(rect, from, sheet);
        if (spot) on_note?.("그 쪽에는 이미지를 붙일 자리가 없어 지금 쪽 끝에 두었습니다");
      }
    }
    if (!spot || !on_change) return null;
    const next: SignatureImage = { ...image, position: "free" };
    delete next.align;
    delete next.offset_x_mm;
    delete next.offset_y_mm;
    if (spot.x_mm) next.offset_x_mm = spot.x_mm;
    if (spot.y_mm) next.offset_y_mm = spot.y_mm;
    if (sized) {
      next.width_mm = round(rect.width / unit);
      if (sized === "free" || image.height_mm !== undefined) next.height_mm = round(rect.height / unit);
    }
    const moved = blocks.flatMap((block) => {
      if (block.id === spot.id) return [{ ...block, image: next }];
      if (block.id !== from) return [block];
      // 그림만 들고 있던 빈 칸(위에서 만든 것)은 그림이 떠나면 같이 없앤다
      if (image_only(block)) return [];
      const rest = { ...block };
      delete rest.image;
      return [rest];
    });
    if (fresh) moved.splice(moved.findIndex((block) => block.id === fresh.after) + 1, 0, { id: fresh.id, kind: "paragraph", source: "", target: "", image: next, image_holder: true });
    on_change(moved);
    return spot.id;
  };
  // 쪽 경계에 걸쳐 저장돼 있던 그림(글이 바뀌어 쪽이 밀린 경우 등)은 한 쪽 안으로 옮긴 자리에 보여 준다.
  // 문서는 고치지 않는다 (2026-12-12 리뷰 6 — 열기만 해도 '저장 필요'·'재검수 필요'가 될 수 있었음). 옮긴 자리는 내보낼 때만 쓰도록 작업 화면에 알린다
  const fix_text = JSON.stringify(
    Object.fromEntries(
      images.flatMap((item) => {
        const host = item.rect !== item.raw && layout?.hosts.find((entry) => entry.id === item.id);
        if (!host) return [];
        const x = round((item.rect.left - host.left) / unit);
        const y = round((item.rect.top - host.top) / unit);
        return Math.abs(x) <= image_offset_limit_mm && Math.abs(y) <= image_offset_limit_mm ? [[item.id, { x, y }]] : [];
      }),
    ),
  );
  const fix_out = useRef(on_output_fix);
  useEffect(() => {
    fix_out.current = on_output_fix;
  });
  useEffect(() => {
    fix_out.current?.({ key: layout_key(blocks), spots: JSON.parse(fix_text) as ImageFix["spots"] });
  }, [fix_text, blocks]);
  const remove = (id: string) => {
    on_change?.(
      blocks.flatMap((block) => {
        if (block.id !== id) return [block];
        if (image_only(block)) return [];
        const rest = { ...block };
        delete rest.image;
        return [rest];
      }),
    );
    set_selected(null);
  };
  const grip_rect = (grip: PreviewGrip, from: PreviewRect, dx: number, dy: number): PreviewRect => {
    if (grip === "move") return { ...from, left: from.left + dx, top: from.top + dy };
    const min_w = signature_width_range.min * unit;
    const max_w = signature_width_range.max * unit;
    const min_h = signature_height_range.min * unit;
    const max_h = signature_height_range.max * unit;
    const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
    if (grip === "e") return { ...from, width: clamp(from.width + dx, min_w, max_w) };
    if (grip === "s") return { ...from, height: clamp(from.height + dy, min_h, max_h) };
    // 왼쪽·위 변: 반대쪽 변은 제자리
    if (grip === "w") {
      const width = clamp(from.width - dx, min_w, max_w);
      return { ...from, left: from.left + from.width - width, width };
    }
    if (grip === "n") {
      const height = clamp(from.height - dy, min_h, max_h);
      return { ...from, top: from.top + from.height - height, height };
    }
    // 모서리: 비율 그대로, 누른 모서리의 반대쪽 모서리는 제자리
    const ratio = from.height / from.width;
    const wide = clamp(from.width + (grip === "nw" || grip === "sw" ? -dx : dx), Math.max(min_w, min_h / ratio), Math.min(max_w, max_h / ratio));
    const high = wide * ratio;
    return { left: grip === "nw" || grip === "sw" ? from.left + from.width - wide : from.left, top: grip === "nw" || grip === "ne" ? from.top + from.height - high : from.top, width: wide, height: high };
  };
  const down = (event: ReactPointerEvent<HTMLElement>, id: string, grip: PreviewGrip, from: PreviewRect) => {
    if (event.button !== 0 || !on_change) return;
    event.preventDefault();
    event.stopPropagation();
    (event.currentTarget.closest<HTMLElement>("[data-preview-image]") ?? event.currentTarget).focus({ preventScroll: true });
    set_selected(id);
    drag.current = { id, grip, x: event.clientX, y: event.clientY, from, moved: false, rect: from };
    // 끄는 동안은 틀이 마우스를 받지 않게 (틀 위에서는 움직임이 틀 안 문서로 가 바깥 창이 받지 못한다)
    ref.current?.setAttribute("data-dragging", "");
    // 움직임·놓기는 창 전체에서 받는다: 다른 쪽 종이로 넘어가면 그림이 그 종이에 새로 그려져, 그림에 붙인 처리는 끊긴다 (2026-12-12)
    const on_move = (next: PointerEvent) => drag_handlers.current.move(next);
    const on_up = () => {
      window.removeEventListener("pointermove", on_move);
      window.removeEventListener("pointerup", on_up);
      window.removeEventListener("pointercancel", on_up);
      ref.current?.removeAttribute("data-dragging");
      drag_handlers.current.up();
    };
    window.addEventListener("pointermove", on_move);
    window.addEventListener("pointerup", on_up);
    window.addEventListener("pointercancel", on_up);
  };
  const move = (event: { clientX: number; clientY: number }) => {
    const now = drag.current;
    if (!now || !scale) return;
    const dx = (event.clientX - now.x) / scale;
    const dy = (event.clientY - now.y) / scale;
    if (!now.moved && Math.abs(dx) + Math.abs(dy) < 2 / scale) return;
    now.moved = true;
    now.rect = grip_rect(now.grip, now.from, dx, dy);
    set_live({ id: now.id, rect: now.rect });
  };
  const up = () => {
    const now = drag.current;
    drag.current = null;
    set_live(null);
    if (!now || !now.moved) return;
    const item = images.find((entry) => entry.id === now.id);
    if (!item) return;
    const id = put(now.id, item.image, now.rect, now.grip === "move" ? null : now.grip.length === 1 ? "free" : "ratio", item.sheet);
    if (id) select(id);
    else on_note?.("이미지를 놓을 자리가 없습니다 — 다른 이미지가 없는 줄 근처에 놓아 주세요");
  };
  // 창에 건 처리가 늘 지금 그려진 값(칸·쪽·배율)으로 돌게
  const drag_handlers = useRef({ move, up });
  useEffect(() => {
    drag_handlers.current = { move, up };
  });
  const key = (event: ReactKeyboardEvent<HTMLElement>, id: string, image: SignatureImage, rect: PreviewRect, sheet: number) => {
    if (event.key === "Escape") return set_selected(null);
    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      return remove(id);
    }
    const step = (event.shiftKey ? 5 : 1) * unit;
    const by = event.key === "ArrowLeft" ? [-step, 0] : event.key === "ArrowRight" ? [step, 0] : event.key === "ArrowUp" ? [0, -step] : event.key === "ArrowDown" ? [0, step] : null;
    if (!by) return;
    event.preventDefault();
    const moved = { ...rect, left: rect.left + by[0], top: rect.top + by[1] };
    // 쪽 끝에서 더 누르면 다음(앞) 쪽으로 넘긴다 (2026-12-12 리뷰 8 — 화살표로는 쪽 끝에 머물기만 했음). 넘긴 쪽의 맨 위(맨 아래)에 놓인다
    const to = by[1] && paged && Math.abs(on_page(moved, sheet).top - rect.top) < 0.5 ? sheet + Math.sign(by[1]) : -1;
    const page = paged?.pages[to];
    const next = page ? put(id, image, { ...rect, top: by[1] > 0 ? page.from : page.from + print_body_px - rect.height }, null, sheet, to) : put(id, image, moved, null, sheet);
    if (next) select(next);
    else if (page) on_note?.("그 쪽에는 이미지를 붙일 자리가 없습니다");
  };
  // 다른 곳을 누르면 선택 풀림
  useEffect(() => {
    if (!selected) return;
    const away = (event: PointerEvent) => {
      if ((event.target as HTMLElement | null)?.closest?.("[data-preview-image]")) return;
      focus_next.current = null;
      set_selected(null);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [selected]);
  // 새 이미지: 지금 보이는 쪽의 가운데에
  useEffect(() => {
    const root = ref.current;
    if (!pending || !layout || !scale || !root || !on_change) return;
    const view = root.closest<HTMLElement>(`.${styles.pane_body}`) ?? root.parentElement ?? root;
    const seen = view.getBoundingClientRect();
    const middle = (seen.top + seen.bottom) / 2;
    const sheets = Array.from(root.querySelectorAll<HTMLElement>("[data-preview-from]")).map((el) => ({ from: Number(el.dataset.previewFrom) || 0, box: el.getBoundingClientRect() }));
    const sheet = sheets.find((item) => middle >= item.box.top && middle <= item.box.bottom) ?? sheets.sort((a, b) => Math.abs((a.box.top + a.box.bottom) / 2 - middle) - Math.abs((b.box.top + b.box.bottom) / 2 - middle))[0];
    if (sheet) {
      const mm = signature_image_mm(pending);
      const size = { width: mm.width * unit, height: mm.height * unit };
      const y = Math.min(Math.max(middle, sheet.box.top), sheet.box.bottom);
      const rect = { left: Math.max(0, (a4_px - size.width) / 2), top: Math.max(sheet.from, sheet.from + (y - sheet.box.top) / scale - size.height / 2), ...size };
      const base = { ...pending };
      delete base.offset_x_mm;
      delete base.offset_y_mm;
      const id = put(null, base, rect, null, sheet_at(sheet.from));
      if (id) {
        select(id);
        on_note?.("");
      } else on_note?.("이미지를 더 넣을 자리가 없습니다 — 있는 이미지를 누르고 Delete로 뺀 뒤 넣으세요");
    }
    on_placed?.();
    // pending이 생겼을 때 한 번만 (그때의 칸 자리·배율로)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending, layout, scale]);

  // ---- 글·자리 고치기 (2026-12-13 담당자 요청 — 미리보기에서 줄을 눌러 커서를 놓고 Spacebar·Backspace·Enter·글자 입력으로 직접 옮긴다. 규칙은 coa_preview_edit) ----
  // - 누른 줄(제목·문단·표 칸)만 그 자리에서 고칠 수 있게 하고, 키를 누를 때마다 문서를 바꾼다. 문서가 바뀌면 틀을 다시 읽지 않고
  //   틀 안 글만 새 인쇄용 문서의 것으로 갈아 끼운 뒤 커서를 제자리에 돌려놓고 쪽을 다시 나눈다 (다시 읽으면 깜빡이고 커서를 잃는다)
  // - 쪽마다 틀이 따로라(같은 문서를 쪽 높이만큼 올려 보임) 모든 틀을 같이 갈아 끼운다. 줄이 다른 쪽으로 넘어가면 커서도 그 쪽 틀로 옮긴다
  // - 그림이 붙은 줄·양쪽 끝으로 나뉜 줄·서명 안내 글처럼 보이는 글이 저장된 글과 다른 줄은 여기서 고치지 않는다 (번역문 화면에서)
  const body_cell = "table.page > tbody > tr > td";
  /** 틀마다 지금 그려 둔 인쇄용 문서 (같으면 손대지 않는다) */
  const frame_html = useRef(new WeakMap<HTMLIFrameElement, string>());
  const session = useRef<{ place: EditPlace; sheet: number; caret: number; el: HTMLElement | null; composing: boolean } | null>(null);
  const tones_live = useRef<PreviewTones | undefined>(tones);
  /** 틀 안 글을 갈아 끼우거나 커서를 다른 틀로 옮기는 중 (그때 생기는 초점 잃음은 고치기 끝으로 보지 않는다) */
  const patching = useRef(false);
  const blocks_live = useRef(blocks);
  const html_live = useRef(html);
  /** 틀이 화면에 붙을 때(el)·떨어질 때(null, gone = 떨어진 틀). 처음 붙은 틀에는 그때의 문서를 넣는다 */
  const attach = (index: number, el: HTMLIFrameElement | null, first_html: string, gone?: HTMLIFrameElement) => {
    if (!el) {
      if (frames.current.get(index) === gone) frames.current.delete(index);
      return;
    }
    frames.current.set(index, el);
    if (frame_html.current.get(el) !== undefined) return;
    frame_html.current.set(el, first_html);
    el.srcdoc = first_html;
  };
  const locate = (doc: Document, place: EditPlace): HTMLElement | null => {
    const wrap = Array.from(doc.querySelectorAll<HTMLElement>("[data-b]")).find((item) => item.dataset.b === place.id);
    const block = blocks_live.current.find((item) => item.id === place.id);
    if (!wrap || !block) return null;
    if (block.kind !== "table") return place.cell ? null : wrap.querySelector<HTMLElement>("p, h1, h2");
    if (!place.cell) return null;
    const k = shown_index(block, place.cell.r, place.cell.c);
    return k < 0 ? null : (wrap.querySelector("table")?.rows[place.cell.r]?.cells[k] ?? null);
  };
  /** 대조 색을 틀 안 줄·표 칸에 입힌다 (글을 갈아 끼우면 지워지므로 그때마다 다시) */
  const paint = (doc: Document | null | undefined) => {
    if (!doc) return;
    doc.querySelectorAll("[data-tone]").forEach((item) => item.removeAttribute("data-tone"));
    for (const [key, tone] of tones_live.current ?? []) {
      const place = tone_place(key);
      if (!place) continue;
      // 글 줄이 없는 칸(표 전체·이미지만 있는 칸)은 칸 묶음에
      const el = locate(doc, place) ?? (place.cell ? null : Array.from(doc.querySelectorAll<HTMLElement>("[data-b]")).find((item) => item.dataset.b === place.id));
      el?.setAttribute("data-tone", tone);
    }
  };
  const prefix_of = (place: EditPlace) => {
    const block = blocks_live.current.find((item) => item.id === place.id);
    return block ? shown_prefix(block) : "";
  };
  /** 고른 범위 (글머리 기호를 뺀 글자 자리). 커서가 그 줄 밖이면 null */
  const read_caret = (el: HTMLElement, place: EditPlace) => {
    const pick = el.ownerDocument.getSelection();
    if (!pick || !pick.rangeCount) return null;
    const range = pick.getRangeAt(0);
    const start = caret_offset(el, range.startContainer, range.startOffset);
    const end = caret_offset(el, range.endContainer, range.endOffset);
    if (start === null || end === null) return null;
    const skip = prefix_of(place).length;
    return { start: Math.max(0, start - skip), end: Math.max(0, end - skip) };
  };
  const put_caret = (el: HTMLElement, place: EditPlace, at: number) => {
    const doc = el.ownerDocument;
    doc.defaultView?.focus();
    el.focus({ preventScroll: true });
    const point = caret_point(el as Node, at + prefix_of(place).length);
    const range = doc.createRange();
    range.setStart(point.node, point.offset);
    range.collapse(true);
    const pick = doc.getSelection();
    pick?.removeAllRanges();
    pick?.addRange(range);
  };
  const open_edit = (el: HTMLElement) => {
    // 글자만 (붙여넣기·끌어 놓기로 글꼴·색이 섞이지 않게). 지원하지 않는 브라우저는 보통 편집으로 — 붙여넣기는 아래에서 글자만 넣는다
    try {
      el.contentEditable = "plaintext-only";
    } catch {
      el.contentEditable = "true";
    }
    el.spellcheck = false;
  };
  const close_edit = (el: HTMLElement | null) => {
    el?.removeAttribute("contenteditable");
    el?.removeAttribute("spellcheck");
  };
  const stop_edit = () => {
    const now = session.current;
    if (!now) return;
    session.current = null;
    patching.current = true;
    close_edit(now.el);
    if (now.el?.isConnected) now.el.blur();
    patching.current = false;
    // 한글 조합 중에 끝냈으면(Esc 등) 조합하던 글자가 틀에 남고 문서는 그대로라 같은 문서로 여겨 다시 그리지 않았다 — 그 틀을 문서대로 다시 그린다
    // (2026-12-14 담당자 화면 — 문서 화면에서 한국어를 치자 글자 하나가 남음)
    const frame = now.composing ? frames.current.get(now.sheet) : undefined;
    if (frame) frame_html.current.set(frame, "");
    // 글자 조합 중이라 갈아 끼우지 못한 틀이 있으면 지금 맞춘다
    sync();
  };
  /** 갈아 끼운 뒤(또는 다른 쪽 틀로 옮긴 뒤) 고치던 줄을 다시 열고 커서를 돌려놓는다 */
  const resume = (index: number) => {
    const now = session.current;
    const doc = frames.current.get(index)?.contentDocument;
    const el = now && doc ? locate(doc, now.place) : null;
    if (!now) return;
    if (!el) {
      session.current = null;
      return;
    }
    now.sheet = index;
    now.el = el;
    open_edit(el);
    put_caret(el, now.place, now.caret);
  };
  /** 틀 안 글을 지금 문서(html_live)에 맞춘다. 고치는 중이면 갈아 끼우고, 아니면 전처럼 틀을 다시 읽는다 */
  const sync = () => {
    const next_html = html_live.current;
    const now = session.current;
    let parsed: Document | null = null;
    for (const [index, el] of frames.current) {
      if (frame_html.current.get(el) === next_html) continue;
      const doc = el.contentDocument;
      const cell = doc?.querySelector(body_cell);
      const active = !!now && now.sheet === index;
      // 한글처럼 조합해 치는 글자는 조합이 끝난 뒤에 맞춘다 (조합 중에 글을 갈아 끼우면 조합이 끊긴다)
      if (active && now.composing) continue;
      parsed ??= now ? new DOMParser().parseFromString(next_html, "text/html") : null;
      const from = parsed?.querySelector(body_cell);
      frame_html.current.set(el, next_html);
      if (!now || !doc || !cell || !from) {
        el.srcdoc = next_html;
        continue;
      }
      // 쪽 채우기 배율(--s)은 스타일에 있다
      const style = doc.querySelector("style");
      const style_next = parsed?.querySelector("style")?.textContent;
      if (style && typeof style_next === "string" && style.textContent !== style_next) style.textContent = style_next;
      if (active) {
        // 직접 친 글이 새 문서와 이미 같으면 그대로 둔다 (커서·고른 범위를 건드리지 않게)
        const copy = cell.cloneNode(true) as Element;
        copy.querySelectorAll("[contenteditable]").forEach((item) => {
          item.removeAttribute("contenteditable");
          item.removeAttribute("spellcheck");
        });
        copy.querySelectorAll("[data-tone]").forEach((item) => item.removeAttribute("data-tone"));
        if (copy.innerHTML === from.innerHTML) continue;
      }
      patching.current = true;
      cell.innerHTML = from.innerHTML;
      paint(doc);
      if (active) resume(index);
      patching.current = false;
    }
    if (now) measure();
  };
  /** 커서 자리에 빈칸을 더 넣어도 화면이 그대로인지 (줄 끝에 숨는 빈칸 — space_hidden) */
  const hidden_space = (el: HTMLElement, place: EditPlace, text: string, at: number) => {
    const view = el.ownerDocument.defaultView;
    if (!view) return false;
    const skip = prefix_of(place).length;
    const box = (index: number) => {
      const from = caret_point(el as Node, index + skip);
      const to = caret_point(el as Node, index + 1 + skip);
      const range = el.ownerDocument.createRange();
      try {
        range.setStart(from.node, from.offset);
        range.setEnd(to.node, to.offset);
      } catch {
        return null;
      }
      const rect = range.getBoundingClientRect();
      return rect.width || rect.height ? { top: rect.top, right: rect.right } : null;
    };
    const style = view.getComputedStyle(el);
    return space_hidden(text, at, box, el.getBoundingClientRect().right - (parseFloat(style.paddingRight) || 0));
  };
  /** 가운데·오른쪽 정렬된 한 줄 글의 앞 여백이 빈칸 몇 개인지 (정렬을 풀 때 그만큼 빈칸으로 바꾼다) */
  const pad_of = (el: HTMLElement, text: string) => {
    const view = el.ownerDocument.defaultView;
    if (!view || !text || text.includes("\n")) return null;
    const style = view.getComputedStyle(el);
    const align = style.textAlign === "center" ? "center" : style.textAlign === "right" || style.textAlign === "end" ? "right" : null;
    if (!align || style.display === "flex") return null;
    const range = el.ownerDocument.createRange();
    range.selectNodeContents(el);
    const box = range.getBoundingClientRect();
    const line = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.5 || 20;
    if (box.height > line * 1.8) return null; // 여러 줄로 넘어간 글
    const pen = el.ownerDocument.createElement("canvas").getContext("2d");
    if (!pen) return null;
    pen.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    return pad_spaces(box.width, el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight), pen.measureText(" ").width, align);
  };
  /** 틀 안 줄의 글을 저장할 글로 (글머리 기호를 떼고) */
  const read_text = (el: HTMLElement, place: EditPlace) => {
    const shown = linear_text(el);
    const prefix = prefix_of(place);
    const text = prefix ? (shown.startsWith(prefix) ? shown.slice(prefix.length) : shown.replace(/^•? ?/, "")) : shown;
    // 글을 다 지우면 브라우저가 빈 줄 표시(<br>)를 하나 남긴다
    return text === "\n" ? "" : text;
  };
  /** 자리만 옮기는 화면에서 글자가 바뀌는 입력: 받지 않고 틀 안 글을 문서의 글로 되돌린다 (한글 조합처럼 미리 막지 못한 입력) */
  const refuse = () => {
    const now = session.current;
    const frame = now ? frames.current.get(now.sheet) : undefined;
    on_note?.(move_only_note);
    if (!now || !frame) return;
    frame_html.current.set(frame, "");
    sync();
  };
  const commit = (edit: KeyEdit, caret: number) => {
    const now = session.current;
    if (!now) return;
    if (move_only && edit.kind === "text") {
      // 글자만 있는 글과 견준다 (직전 글과 견주면 여러 번에 나눠 눌러 값 안에 빈칸을 남길 수 있었음)
      const plain = place_text(plain_view(blocks_live.current), now.place);
      if (plain === null || !only_moved(plain, edit.text)) return refuse();
    }
    now.caret = edit.kind === "text" ? edit.caret : caret;
    const out = apply_preview_edit(blocks_live.current, now.place, edit, move_only);
    if (!out) return;
    blocks_live.current = out.blocks;
    on_change?.(out.blocks, out.merge);
  };
  /** 글 한 토막을 고른 범위 자리에 넣는다 (붙여넣기) */
  const insert = (piece: string) => {
    const now = session.current;
    const pick = now?.el ? read_caret(now.el, now.place) : null;
    if (!now?.el || !pick) return;
    const text = read_text(now.el, now.place);
    commit({ kind: "text", text: text.slice(0, pick.start) + piece + text.slice(pick.end), caret: pick.start + piece.length }, pick.start);
  };
  const edit = {
    down(index: number, event: MouseEvent) {
      if (!on_change || event.button !== 0) return;
      // 틀 안을 누른 것은 바깥 문서가 모른다: 고른 그림을 푼다
      focus_next.current = null;
      set_selected(null);
      const target = event.target as Element | null;
      const doc = frames.current.get(index)?.contentDocument;
      if (!doc || !target?.closest) return;
      const wrap = target.closest<HTMLElement>("[data-b]");
      const id = wrap?.dataset.b ?? "";
      const block = wrap ? blocks_live.current.find((item) => item.id === id) : undefined;
      let el: HTMLElement | null = null;
      let cell: { r: number; c: number } | null = null;
      if (wrap && block?.kind === "table") {
        const td = target.closest<HTMLTableCellElement>("td, th");
        const table = wrap.querySelector("table");
        const row = td?.parentElement as HTMLTableRowElement | null;
        if (td && row && table && td.closest("table") === table) {
          const c = shown_cell(block, row.rowIndex, td.cellIndex);
          if (c !== null) {
            el = td;
            cell = { r: row.rowIndex, c };
          }
        }
      } else if (wrap && block) el = wrap.querySelector<HTMLElement>("p, h1, h2");
      const place: EditPlace = { id, cell };
      const text = el ? place_text(blocks_live.current, place) : null;
      if (!el || !block || text === null) return stop_edit();
      if (linear_text(el) !== shown_prefix(block) + text) {
        stop_edit();
        on_note?.("이 줄은 여기서 옮길 수 없습니다 · [번역문 검수]에서");
        return;
      }
      on_note?.(el.closest("[data-tone]") ? tone_note : "");
      if (session.current?.el !== el) {
        stop_edit();
        open_edit(el);
        session.current = { place, sheet: index, caret: 0, el, composing: false };
      }
      const opened = el;
      // 줄 위 빈 줄처럼 글 밖을 눌렀으면 커서를 줄 맨 앞에 (Backspace로 위 빈 줄을 바로 지울 수 있게)
      if (!opened.contains(target)) {
        event.preventDefault();
        return put_caret(opened, place, 0);
      }
      // 누른 자리에 커서를 놓는 것은 브라우저가 한다. 놓이지 않았으면(누르는 순간에 고칠 수 있게 바꾼 줄) 직접 놓는다
      const x = event.clientX;
      const y = event.clientY;
      window.setTimeout(() => {
        if (session.current?.el !== opened || doc.activeElement === opened) return;
        const spot = doc.caretRangeFromPoint?.(x, y);
        const at = spot && opened.contains(spot.startContainer) ? caret_offset(opened, spot.startContainer, spot.startOffset) : null;
        put_caret(opened, place, Math.max(0, (at ?? 0) - prefix_of(place).length));
      }, 0);
    },
    key(index: number, event: KeyboardEvent) {
      const now = session.current;
      if (!now?.el || now.sheet !== index || event.isComposing || now.composing) return;
      const mod = event.ctrlKey || event.metaKey;
      // 되돌리기·다시 하기는 문서 전체 것으로 (틀 안 키는 바깥 창이 받지 못해 넘겨준다)
      if (mod && !event.altKey && (event.code === "KeyZ" || event.code === "KeyY")) {
        event.preventDefault();
        document.body.dispatchEvent(new KeyboardEvent("keydown", { key: event.key, code: event.code, ctrlKey: event.ctrlKey, metaKey: event.metaKey, shiftKey: event.shiftKey, bubbles: true, cancelable: true }));
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        return stop_edit();
      }
      if (mod || event.altKey) return;
      const key: EditKey | null = event.key === "Enter" || event.key === "Backspace" || event.key === "Delete" || event.key === " " || event.key === "Tab" ? event.key : null;
      const pick = key ? read_caret(now.el, now.place) : null;
      if (!key || !pick) return;
      const text = read_text(now.el, now.place);
      const next = key_edit(key, { text, ...pick, ...place_lines(blocks_live.current, now.place.id), in_cell: !!now.place.cell, pad: pick.start === 0 && pick.end === 0 ? pad_of(now.el, text) : null });
      if (next.kind === "native") {
        // 이미 다음 줄로 넘어간 자리의 빈칸은 화면에 보이지 않고 쌓이기만 한다 — 받지 않는다 (2026-12-14 담당자 지적)
        if (key === " " && pick.start === pick.end && hidden_space(now.el, now.place, text, pick.start)) {
          event.preventDefault();
          on_note?.(space_end_note);
        }
        return;
      }
      event.preventDefault();
      if (next.kind !== "stop") commit(next, pick.start);
    },
    input(index: number) {
      const now = session.current;
      if (!now?.el || now.sheet !== index) return;
      const text = read_text(now.el, now.place);
      const at = read_caret(now.el, now.place)?.start ?? text.length;
      commit({ kind: "text", text, caret: at }, at);
    },
    paste(index: number, event: ClipboardEvent) {
      const now = session.current;
      if (!now?.el || now.sheet !== index) return;
      event.preventDefault();
      if (move_only) return on_note?.(move_only_note);
      // 글자만, '[원문 확인 필요]' 표시는 빼고 (편집 화면과 같게 — 이 표시는 AI가 못 읽은 자리에만)
      const piece = (event.clipboardData?.getData("text/plain") ?? "").replace(/\r\n?/g, "\n").replaceAll(unclear_mark, "");
      if (piece) insert(piece);
    },
    /** 자리만 옮기는 화면: 빈칸 넣기와 한 글자 지우기만 브라우저에 맡기고(받을지는 commit이 글을 보고 정한다) 나머지 입력은 미리 막는다 */
    before_input(index: number, event: InputEvent) {
      const now = session.current;
      if (!move_only || !now?.el || now.sheet !== index) return;
      const type = event.inputType;
      // 조합 중인 글자는 막을 수 없다 — 조합이 끝나면 commit이 되돌린다
      if (type === "insertCompositionText" || type === "deleteCompositionText" || type === "insertFromComposition") return;
      // 되돌릴 때 커서를 돌려놓을 자리
      const pick = read_caret(now.el, now.place);
      if (pick) now.caret = pick.start;
      const spaces = type === "insertText" && /^[ \t\u00a0]+$/.test(event.data ?? "");
      const one_char = (type === "deleteContentBackward" || type === "deleteContentForward") && !!pick && pick.start === pick.end;
      if (spaces || one_char) return;
      event.preventDefault();
      on_note?.(move_only_note);
    },
    /** 두 번 누르기: 편집 화면의 그 칸으로 — 2026-12-13 담당자 요청으로 번역본 칸은 on_open을 넘기지 않아 아무 일도 하지 않는다 (낱말 고르기 같은 브라우저 기본 동작 그대로) */
    open(index: number, event: MouseEvent) {
      const target = event.target as Element | null;
      const wrap = target?.closest?.<HTMLElement>("[data-b]");
      const id = wrap?.dataset.b;
      const block = id ? blocks_live.current.find((item) => item.id === id) : undefined;
      if (!on_open || !wrap || !id || !block) return;
      let key = id;
      if (block.kind === "table") {
        const td = target?.closest<HTMLTableCellElement>("td, th");
        const row = td?.parentElement as HTMLTableRowElement | null;
        const c = td && row && td.closest("table") === wrap.querySelector("table") ? shown_cell(block, row.rowIndex, td.cellIndex) : null;
        if (row && c !== null) key = cell_key(id, row.rowIndex, c);
      }
      event.preventDefault();
      stop_edit();
      on_open(key);
    },
    compose(index: number, on: boolean) {
      const now = session.current;
      if (!now || now.sheet !== index) return;
      now.composing = on;
      // 자리만 옮기는 화면: 한글 조합은 미리 막을 수 없어 조합 중인 글자가 줄에 보였다(2026-12-14 담당자 화면 — 'Thành ⊥phố').
      // 조합이 시작되면 바로 편집을 닫고 그 줄을 문서대로 다시 그린다 (stop_edit이 조합 중이던 틀을 다시 그림)
      if (on && move_only) {
        on_note?.(move_only_note);
        window.setTimeout(() => {
          if (session.current === now) stop_edit();
        }, 0);
        return;
      }
      if (on) return;
      edit.input(index);
      sync();
    },
    focus_out(event: FocusEvent) {
      const now = session.current;
      if (patching.current || !now || event.target !== now.el) return;
      stop_edit();
    },
    selection(index: number) {
      const now = session.current;
      if (patching.current || !now?.el || now.sheet !== index) return;
      const pick = read_caret(now.el, now.place);
      if (pick) now.caret = pick.start;
    },
    drag_over(event: DragEvent) {
      if (!event.dataTransfer?.types.includes("Files")) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
    },
    drop(event: DragEvent) {
      if (!event.dataTransfer?.types.includes("Files")) return;
      // 그대로 두면 브라우저가 틀 안에서 그 파일을 연다
      event.preventDefault();
      on_drop_data?.(event.dataTransfer);
    },
    sync,
    wheel(index: number, event: WheelEvent) {
      // Ctrl+휠 확대는 바깥 칸이 한다 (그대로 두면 브라우저 화면 전체가 커진다). 그냥 굴리는 것은 브라우저가 바깥 칸으로 이어 준다
      if (!event.ctrlKey) return;
      event.preventDefault();
      frames.current.get(index)?.dispatchEvent(new WheelEvent("wheel", { deltaX: event.deltaX, deltaY: event.deltaY, deltaMode: event.deltaMode, ctrlKey: true, bubbles: true, cancelable: true }));
    },
  };
  const edit_now = useRef(edit);
  useEffect(() => {
    edit_now.current = edit;
  });
  /** 틀이 문서를 다 읽으면: 그 문서에 누르기·키 처리를 건다 (틀 안 일은 바깥 문서로 올라오지 않는다) */
  const wire = (index: number, el: HTMLIFrameElement) => {
    const doc = el.contentDocument;
    if (!doc || !on_change) return;
    const style = doc.createElement("style");
    style.textContent = preview_frame_css;
    doc.head?.append(style);
    paint(doc);
    doc.addEventListener("beforeinput", (event) => edit_now.current.before_input(index, event));
    doc.addEventListener("dblclick", (event) => edit_now.current.open(index, event));
    doc.addEventListener("mousedown", (event) => edit_now.current.down(index, event));
    doc.addEventListener("keydown", (event) => edit_now.current.key(index, event));
    doc.addEventListener("input", () => edit_now.current.input(index));
    doc.addEventListener("paste", (event) => edit_now.current.paste(index, event));
    doc.addEventListener("compositionstart", () => edit_now.current.compose(index, true));
    doc.addEventListener("compositionend", () => edit_now.current.compose(index, false));
    doc.addEventListener("focusout", (event) => edit_now.current.focus_out(event));
    doc.addEventListener("selectionchange", () => edit_now.current.selection(index));
    doc.addEventListener("dragover", (event) => edit_now.current.drag_over(event));
    doc.addEventListener("drop", (event) => edit_now.current.drop(event));
    doc.addEventListener("wheel", (event) => edit_now.current.wheel(index, event), { passive: false });
  };
  useEffect(() => {
    blocks_live.current = blocks;
  }, [blocks]);
  // 문서가 바뀌면 틀을 맞춘다
  useEffect(() => {
    html_live.current = html;
    edit_now.current.sync();
  }, [html]);
  // 대조 결과가 바뀌면 색만 다시 입힌다 (틀은 그대로)
  const paint_now = useRef(paint);
  useEffect(() => {
    paint_now.current = paint;
  });
  useEffect(() => {
    tones_live.current = tones;
    for (const el of frames.current.values()) paint_now.current(el.contentDocument);
  }, [tones]);
  // 쪽을 다시 나눈 뒤: 고치던 줄이 다른 쪽으로 넘어갔으면 커서를 그 쪽 틀로 옮기고, 커서가 화면 밖이면 따라간다
  const follow = () => {
    const now = session.current;
    const doc = now ? frames.current.get(now.sheet)?.contentDocument : null;
    if (!now?.el?.isConnected || !doc || !paged || now.composing) return;
    const caret_box = () => {
      const pick = now.el?.ownerDocument.getSelection();
      const box = pick?.rangeCount ? pick.getRangeAt(0).getClientRects()[0] : undefined;
      return box && box.height ? box : now.el?.getBoundingClientRect();
    };
    let box = caret_box();
    if (!box) return;
    const want = sheet_at(box.top + Math.min(box.height / 2, 8));
    if (want !== now.sheet && frames.current.get(want)?.contentDocument?.querySelector(body_cell)) {
      patching.current = true;
      close_edit(now.el);
      resume(want);
      patching.current = false;
      box = session.current ? caret_box() : undefined;
    }
    const frame_box = session.current ? frames.current.get(session.current.sheet)?.getBoundingClientRect() : undefined;
    const scroller = ref.current?.closest<HTMLElement>(`.${styles.pane_body}`);
    if (!box || !frame_box || !scroller) return;
    const seen = scroller.getBoundingClientRect();
    const top = frame_box.top + box.top * scale;
    const bottom = frame_box.top + box.bottom * scale;
    if (bottom > seen.bottom - 12) scroller.scrollBy({ top: bottom - seen.bottom + 12 });
    else if (top < seen.top + 12) scroller.scrollBy({ top: top - seen.top - 12 });
  };
  const follow_now = useRef(follow);
  useEffect(() => {
    follow_now.current = follow;
  });
  useEffect(() => {
    follow_now.current();
  }, [paged]);

  /** 한 쪽(문서 높이 from부터 보이는 창) 위의 이미지 층 */
  // 그림은 한 종이에만 그린다: 평소에는 붙은 칸의 쪽, 끄는 중에는 지금 끌려가 있는 쪽 (다음 쪽으로 끌어 넘길 수 있다)
  const layer = (from: number, at = 0) =>
    images.map(({ id, image, rect, sheet }) => {
      const place = live?.id === id ? across(live.rect, sheet) : { sheet, rect };
      if (place.sheet !== at) return null;
      const shown = place.rect;
      const on = selected === id;
      return (
        <div
          key={id}
          className={styles.preview_image}
          data-preview-image={id}
          data-selected={on ? "" : undefined}
          data-fixed={on_change ? undefined : ""}
          tabIndex={on_change ? 0 : undefined}
          role={on_change ? "button" : undefined}
          aria-label={on_change ? `이미지${image.name ? `: ${image.name}` : ""} — 끌어서 옮기기, 모서리로 크기, Delete로 빼기` : undefined}
          style={{ left: `${shown.left * scale}px`, top: `${(shown.top - from) * scale}px`, width: `${shown.width * scale}px`, height: `${shown.height * scale}px` }}
          onPointerDown={(event) => down(event, id, "move", rect)}
          onKeyDown={(event) => key(event, id, image, rect, sheet)}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- 번역본에 넣은 data URL 이미지 */}
          <img src={image.data_url} alt="" draggable={false} />
          {on && on_change && preview_grips.map((grip) => <span key={grip} className={styles.preview_grip} data-grip={grip} onPointerDown={(event) => down(event, id, grip, rect)} />)}
        </div>
      );
    });
  return (
    <div ref={ref} className={styles.print_preview}>
      {scale > 0 && !pages && (
        <div className={styles.print_sheet} data-preview-from={0} style={{ width: `${sheet_width}px`, height: `${Math.round(content_height * scale)}px` }}>
          <SheetFrame
            index={0}
            html={html}
            attach={attach}
            data-edit={on_change ? "" : undefined}
            onLoad={(event) => {
              wire(0, event.currentTarget);
              measure();
            }}
            title="문서 미리보기"
            tabIndex={-1}
            style={{ width: `${a4_px}px`, height: `${content_height}px`, transform: `scale(${scale})` }}
          />
          {layer(0)}
        </div>
      )}
      {scale > 0 &&
        pages &&
        paged &&
        pages.map((page, index) => (
          <div key={index} className={styles.print_sheet} style={{ width: `${sheet_width}px`, height: `${Math.round(a4_height_px * scale)}px`, marginBottom: index < pages.length - 1 ? `${print_page_gap}px` : undefined }} aria-label={`${index + 1}쪽`}>
            {/* 바깥 창 = 종이 본문 전체(그림 층), 안쪽 창 = 그 쪽 글이 보이는 높이. 쪽 나누기 뒤 빈자리에 놓은 그림이 잘리지 않게 나눴다 (2026-12-12) */}
            <div className={styles.print_clip} data-preview-from={page.from} style={{ top: `${paged.top * scale}px`, height: `${print_body_px * scale}px` }}>
              <div className={styles.print_clip} style={{ top: 0, height: `${(index === pages.length - 1 ? print_body_px : Math.max(0, page.to - page.from)) * scale}px` }}>
              <SheetFrame
                index={index}
                html={html}
                attach={attach}
                data-edit={on_change ? "" : undefined}
                // 둘째 쪽부터의 틀도 스크롤 막대가 생기지 않게 (2026-12-13 담당자 화면 — 2쪽 맨 위에 1쪽 마지막 줄이 잘린 채 또 보였음:
                // 쪽 자리는 스크롤 막대 없는 첫 틀에서 재는데, 다른 틀에 막대가 생기면 글 폭이 줄어 긴 줄이 한 줄 더 넘어가고 그 아래가 한 줄씩 밀린다)
                onLoad={(event) => {
                  wire(index, event.currentTarget);
                  if (index === 0) measure();
                  else event.currentTarget.contentDocument?.documentElement.style.setProperty("overflow", "hidden");
                }}
                title={`문서 미리보기 ${index + 1}쪽`}
                tabIndex={-1}
                style={{ width: `${a4_px}px`, height: `${content_height}px`, transform: `scale(${scale}) translateY(${-page.from}px)` }}
              />
              </div>
              {layer(page.from, index)}
            </div>
          </div>
        ))}
    </div>
  );
}

export function OriginalPane({
  file,
  pages,
  mime,
  source_text,
  title,
  actions,
}: {
  file: Blob | null;
  pages?: number | null;
  mime: string;
  source_text: string | null;
  title: string;
  actions?: ReactNode;
}) {
  const zoom = useZoom();
  const url = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  // 미리보기 주소 해제는 잠깐 미룬다. 개발 모드처럼 효과가 정리 후 곧바로 다시 실행되면 해제를 취소해,
  // 칸 크기를 잰 뒤 늦게 열리는 문서 미리보기가 이미 해제된 주소를 받지 않게 한다.
  const revoke_timers = useRef(new Map<string, number>());
  useEffect(() => {
    if (!url) return;
    const timers = revoke_timers.current;
    window.clearTimeout(timers.get(url));
    timers.delete(url);
    return () => {
      timers.set(url, window.setTimeout(() => {
        URL.revokeObjectURL(url);
        timers.delete(url);
      }, 1000));
    };
  }, [url]);
  const text_blocks = useMemo(() => (source_text ? blocks_from_text(source_text) : []), [source_text]);
  // Word·Excel 원본: 파일 안에 적힌 정렬·열 넓이를 읽어 원본 칸에도 보인다 (2026-12-11 담당자 지적 — 원본 칸은 늘 왼쪽 정렬로 그려,
  // 파일에서 가운데 정렬인 표가 왼쪽으로 보여 번역문 정렬이 틀린 것처럼 보였음). 못 읽으면 읽은 글자 그대로
  const [shaped, set_shaped] = useState<{ from: DocBlock[]; blocks: DocBlock[] } | null>(null);
  useEffect(() => {
    if (!file || !text_blocks.length || (mime !== docx_mime && mime !== xlsx_mime)) return;
    let live = true;
    void (async () => {
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const next = mime === docx_mime ? apply_docx_layout(text_blocks, (await read_docx_layout(bytes))!) : apply_xlsx_layout(text_blocks, (await read_xlsx_layout(bytes))!);
        if (live) set_shaped({ from: text_blocks, blocks: next });
      } catch {
        // 모양 없이 그대로
      }
    })();
    return () => {
      live = false;
    };
  }, [file, mime, text_blocks]);
  const blocks = shaped?.from === text_blocks ? shaped.blocks : text_blocks;
  const is_pdf = mime === "application/pdf";
  const is_image = is_image_mime(mime);
  const has_file_view = is_pdf || is_image;
  // PDF·이미지는 원본 파일 그대로, 그 밖(Word·Excel·TXT)은 읽어 낸 글자로 보여 준다 (보기 방식 선택 칸 없음)
  const showing = has_file_view ? "file" : "text";

  return (
    <Pane
      title={
        <>
          <span className={styles.pane_icon} data-tone="green" aria-hidden="true">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
              <path d="M14 3v5h5" />
              <path d="M9 13h6M9 17h4" />
            </svg>
          </span>
          <span>원본</span>
        </>
      }
      tools={<ZoomTools zoom={zoom} />}
      on_expanded={zoom.on_expanded}
      on_wheel_zoom={(direction) => (direction > 0 ? zoom.in() : zoom.out())}
    >
      {!file ? (
        <div className={styles.empty_pane}>원본이 없습니다.</div>
      ) : showing === "file" && is_pdf && url ? (
        <PdfPages key={url} file={file} url={url} pages={pages ?? 1} title={title} zoom={zoom.zoom} />
      ) : showing === "file" && is_image && url ? (
        <FitImage url={url} title={title} zoom={zoom.zoom} />
      ) : blocks.length && source_paper_mimes.includes(mime) ? (
        <SourcePaper zoom={zoom.zoom}>
          <div className={[styles.doc, styles.source_paper_doc].join(" ")}>
            <DocView blocks={blocks} side="source" />
          </div>
        </SourcePaper>
      ) : blocks.length ? (
        <div className={styles.doc} style={{ ["--zoom" as string]: zoom.zoom }}>
          <DocView blocks={blocks} side="source" />
        </div>
      ) : (
        <div className={styles.empty_pane}>
          <p>이 파일은 화면에서 바로 볼 수 없고, 아직 글자를 읽지 못했습니다.</p>
          {actions}
        </div>
      )}
    </Pane>
  );
}

// 번역이 빈 칸도 칸 아래에 주황 '직접 확인'을 띄운다 — 위 대조 줄에는 세는데 칸에는 안 보여 헷갈림 (2026-12-09 담당자 요청)
const shown_issues = (issues: VerifyIssue[] | undefined) => issues ?? [];

// 대조 경고: 칸에는 '원문과 다름 [자세히]'(또는 '원문 확인 필요 표시가 있습니다') 한 줄만 보이고,
// [자세히]를 누르면 원문·번역문·고칠 곳(번역의 글자 → 원문대로)을 보여 주고 '이 경고 무시'를 고를 수 있다.
// 한 칸에 다른 곳이 여러 종류(숫자·단위 등)여도 '원문과 다름' 한 줄로 묶는다
/** 고칠 곳 목록에서 끝의 괄호 설명만 다른 같은 내용('sauceeeee → sauce (같은 글자 반복)'과 'sauceeeee → sauce')은 앞의 것 하나만 남긴다 */
/** 같은 고침인지 볼 때: 끝의 설명 괄호와 문장부호·띄어쓰기는 보지 않는다 ('3 → 2'와 '3. → 2.'는 같은 고침) */
const fix_key = (fix: string) => fix.replace(/\s*\([^()]*\)$/, "").replace(/[^\p{L}\p{N}→]/gu, "").toLowerCase();

function unique_fixes(fixes: string[]) {
  const seen = new Set<string>();
  return fixes.filter((fix) => {
    const base = fix_key(fix);
    if (seen.has(base)) return false;
    seen.add(base);
    return true;
  });
}

/** 칸 테두리 색: 고칠 것(원문과 다른 값·처음 번역에서 바뀐 낱말)이 있으면 빨강(""), 사람이 확인할 것만 있으면 주황 */
function issue_tone(issues: VerifyIssue[]) {
  const unread = issues.some((issue) => issue.kind === "unclear");
  // 빨강은 AI가 틀린 것, 주황은 내가 고친 것(2026-12-09 담당자 요청): 바뀐 낱말(edited)과, 처음 번역에서는 맞았는데
  // 고치면서 원문과 달라진 값(mine)만 있는 칸은 주황
  // 못 읽은 칸([원문 확인 필요])은 빠진 값 채우기만 주황이고, 적힌 값이 틀린 고침('0.08 → 0.05')은 빨강으로 남긴다
  const red = issues.some((issue) => is_value(issue) && !(unread && only_missing_fixes(issue))) && !mine_cell(issues);
  return red ? "" : "amber";
}

/** 값 경고인지 (빈 칸·AI가 못 읽음·판정 직접 확인·바뀐 낱말이 아닌 것) */
// soft(판정 낱말·낱말 비교 표현처럼 낱말 목록으로 읽은 것)는 값 경고가 아니라 주황 '직접 확인'이다 (2026-12-09 담당자 요청: 빨강은 글자가 다른 것만)
const is_value = (issue: VerifyIssue) => issue.kind !== "empty" && issue.kind !== "unclear" && issue.kind !== "pair_check" && issue.kind !== "edited" && !issue.soft;
/** 주황 '직접 확인 — 다르게 읽힘' 한 줄의 이유 이름 */
const soft_why = "다르게 읽힘";
/** 칸의 soft 경고를 보여 줄 글로 ('양성 → 음성', '다른 시험 줄에 붙은 결과') */
/** 칸 수가 원본과 다른 행의 주황 '직접 확인' 제목 (2026-12-15) */
const column_unsure_title = "칸 수가 원본과 다름 — 값이 다른 열로 밀렸는지 확인";
const column_why = "칸 수가 원본과 다름";
const soft_lines = (issues: VerifyIssue[]) => issues.filter((issue) => issue.soft).flatMap((issue) => (issue.fixes?.length ? issue.fixes : [issue.message]));
/** 칸의 값 경고가 모두 내가 고쳐서 생긴 것인지 (하나라도 AI가 처음부터 틀린 값이면 그 칸은 빨강) */
const mine_cell = (issues: VerifyIssue[]) => {
  const values = issues.filter(is_value);
  return values.length > 0 && values.every((issue) => issue.mine);
};

/** 고칠 곳 글('지금 → 처음')을 바뀐 낱말 글('처음 → 지금')로 뒤집는다: 'Humidte → Humidité' → 'Humidité → Humidte' */
function flip_fix(text: string) {
  const parts = text.split(" → ");
  if (parts.length !== 2) return text;
  const [now, first] = parts;
  return `${first === "(지우기)" ? "(없음)" : first} → ${now === "(빠짐)" ? "(지움)" : now}`;
}

/** 칸의 '원문과 다름' 고칠 곳 (칸 [자세히]와 위 대조 줄 수가 같은 계산을 쓴다) */
function cell_fixes(issues: VerifyIssue[], source: string, target: string) {
  const values = issues.filter(is_value).flatMap((issue) => issue.fixes ?? []);
  const edited = issues.filter((issue) => issue.kind === "edited");
  // 원문과 다른 값(diff)과 그 밖의 바뀐 낱말(words)을 나눠, 고침을 더 해도 앞 표시 이름이 바뀌지 않게 한다.
  // 같은 오타를 값 조각과 낱말로 두 번 세지 않고(split_fixes), 원문에서 붙어 있는 숫자·단위(471 + mg)는 한 고침으로
  const { diff, words } = edited.length ? split_fixes(values, edited) : { diff: unique_fixes(values), words: [] as string[] };
  return { diff: join_adjacent_fixes(diff, source, target), words };
}

/** 칸의 고칠 곳을 셋으로: diff = AI가 틀린 값(빨강), mine = 내가 고쳐서 원문과 달라진 값(주황), words = 바뀐 낱말(주황) */
function cell_parts(issues: VerifyIssue[], source: string, target: string) {
  const fixes = cell_fixes(issues, source, target);
  const mine = mine_cell(issues);
  return { diff: mine ? [] : fixes.diff, mine: mine ? fixes.diff : [], words: fixes.words };
}

/**
 * [자세히]의 원문·처음 번역·지금 번역이 길면(문단) 바뀐 낱말 앞뒤만 짧게 보이고 그 낱말을 강조한다 (2026-12-05 담당자 요청).
 * 고칠 곳 'wfith → with'에서 지금 번역은 wfith, 처음 번역은 with를 찾는다. 원문에서 못 찾으면 번역에서 찾은 자리와 비슷한 비율의 자리를 보인다
 */
const excerpt_limit = 90;
const excerpt_side = 38;
type Excerpt = { parts: { text: string; mark: boolean }[]; ratio: number | null };
function fix_terms(fixes: string[], side: "now" | "was") {
  return fixes.flatMap((fix) => {
    const cut = fix.lastIndexOf(" → ");
    if (cut < 0) return [];
    const value = (side === "now" ? fix.slice(0, cut) : fix.slice(cut + 3)).trim();
    return value && !/^\(.*\)$/.test(value) ? [value] : [];
  });
}
type Span = { at: number; end: number };
function make_excerpt(text: string, terms: string[], ratio: number | null, cut = true): Excerpt {
  const hits = terms.flatMap((term) => {
    const out: Span[] = [];
    for (let at = text.indexOf(term); at >= 0; at = text.indexOf(term, at + term.length)) out.push({ at, end: at + term.length });
    return out;
  }).sort((a, b) => a.at - b.at);
  return excerpt_of(text, hits, ratio, cut);
}
/**
 * 두 글에서 서로 다른 글자의 자리 (was = 고치기 전에만 있는 글자, now = 지금만 있는 글자).
 * 내가 고친 곳 창에서 바뀐 글자만 색칠하려고 쓴다 (2026-12-09 담당자 요청 — 낱말 전체 색칠·'바뀐 곳' 목록은 한눈에 안 들어옴).
 * 앞뒤 같은 부분을 떼고 가운데만 비교하며, 가운데가 아주 길면 통째로 다른 것으로 본다
 */
function char_diff(was: string, now: string): { was: Span[]; now: Span[] } {
  let head = 0;
  while (head < was.length && head < now.length && was[head] === now[head]) head += 1;
  let tail = 0;
  while (tail < was.length - head && tail < now.length - head && was[was.length - 1 - tail] === now[now.length - 1 - tail]) tail += 1;
  const a = was.slice(head, was.length - tail);
  const b = now.slice(head, now.length - tail);
  const spans = (flags: boolean[]) => {
    const out: Span[] = [];
    flags.forEach((on, i) => {
      if (!on) return;
      const last = out.at(-1);
      if (last && last.end === head + i) last.end += 1;
      else out.push({ at: head + i, end: head + i + 1 });
    });
    return out;
  };
  if (a.length * b.length > 400_000) return { was: spans(Array.from(a, () => true)), now: spans(Array.from(b, () => true)) };
  // 가장 긴 공통 부분열에 들지 않는 글자가 바뀐 글자
  const size = b.length + 1;
  const table = new Uint16Array((a.length + 1) * size);
  for (let i = a.length - 1; i >= 0; i -= 1) for (let j = b.length - 1; j >= 0; j -= 1) table[i * size + j] = a[i] === b[j] ? table[(i + 1) * size + j + 1] + 1 : Math.max(table[(i + 1) * size + j], table[i * size + j + 1]);
  const gone = Array.from(a, () => true);
  const added = Array.from(b, () => true);
  for (let i = 0, j = 0; i < a.length && j < b.length; ) {
    if (a[i] === b[j]) {
      gone[i] = false;
      added[j] = false;
      i += 1;
      j += 1;
    } else if (table[(i + 1) * size + j] >= table[i * size + j + 1]) i += 1;
    else j += 1;
  }
  return { was: spans(gone), now: spans(added) };
}
function excerpt_of(text: string, hits: Span[], ratio: number | null, cut = true): Excerpt {
  const first = hits[0];
  let start = 0;
  let end = text.length;
  if (cut && text.length > excerpt_limit && (first || ratio !== null)) {
    const center = first ? first.at : Math.round((ratio ?? 0) * text.length);
    start = Math.max(0, center - excerpt_side);
    end = Math.min(text.length, (first ? first.end : center) + excerpt_side);
    // 낱말 중간에서 자르지 않게 띄어쓰기에 맞춘다
    if (start > 0) start = text.indexOf(" ", start) + 1 || start;
    if (end < text.length) end = text.lastIndexOf(" ", end) > start ? text.lastIndexOf(" ", end) : end;
  }
  const parts: Excerpt["parts"] = [];
  let at = start;
  for (const hit of hits) {
    if (hit.at < at || hit.end > end) continue;
    if (hit.at > at) parts.push({ text: text.slice(at, hit.at), mark: false });
    parts.push({ text: text.slice(hit.at, hit.end), mark: true });
    at = hit.end;
  }
  if (at < end) parts.push({ text: text.slice(at, end), mark: false });
  if (start > 0) parts.unshift({ text: "… ", mark: false });
  if (end < text.length) parts.push({ text: " …", mark: false });
  return { parts, ratio: first ? first.at / Math.max(1, text.length) : null };
}
function ExcerptText({ excerpt }: { excerpt: Excerpt }) {
  return <>{excerpt.parts.map((part, index) => (part.mark ? <mark key={index} className={styles.issue_mark}>{part.text}</mark> : <span key={index}>{part.text}</span>))}</>;
}

function IssueNotes({
  issues,
  source,
  target,
  base_target,
  on_ignore,
  on_restore,
}: {
  issues: VerifyIssue[];
  source: string;
  target: string;
  /** 비교 기준 글: AI 처음 번역, 없으면 예전 번역본을 열 때의 글 (보여 주고 되돌릴 때 씀) */
  base_target?: string;
  on_ignore: (keys: string[]) => void;
  on_restore?: () => void;
}) {
  const [open, set_open] = useState<string | null>(null);
  // 긴 문단이면 바뀐 낱말 앞뒤만 보이다가 [전체 보기]로 펼침
  const [full, set_full] = useState(false);
  // 자세히 창은 화면 기준(fixed)으로 띄워 번역본 칸·창 오른쪽 끝에서 잘리지 않게 한다.
  // 버튼 아래(자리가 없으면 위)에, 화면 좌우 끝을 넘지 않게 놓는다. 스크롤하면 버튼을 따라 움직인다 (아래 follow)
  const [anchor, set_anchor] = useState<DOMRect | null>(null);
  const [place, set_place] = useState<{ left: number; top: number } | null>(null);
  const detail_ref = useRef<HTMLDivElement | null>(null);
  const anchor_button = useRef<HTMLButtonElement | null>(null);
  // 버튼 아래·위 중 어디에 띄웠는지: 열 때(와 창 크기를 바꿀 때) 한 번 정하고, 스크롤하는 동안은 바꾸지 않는다 (위로 갑자기 뛰지 않게)
  const side = useRef<"below" | "above" | null>(null);
  useLayoutEffect(() => {
    const box = detail_ref.current;
    if (!open || !anchor || !box) {
      side.current = null;
      return set_place(null);
    }
    const gap = 12;
    // 화면 너비·높이는 브라우저 스크롤 막대를 뺀 크기(clientWidth)로 잰다 — innerWidth는 스크롤 막대를 포함해 창 오른쪽 끝이 막대 밑으로 들어간다
    const view_width = document.documentElement.clientWidth;
    const view_height = document.documentElement.clientHeight;
    const width = box.offsetWidth;
    const height = box.offsetHeight;
    const left = Math.max(gap, Math.min(anchor.left, view_width - width - gap));
    const below = anchor.bottom + 4;
    side.current ??= below + height <= view_height - gap ? "below" : "above";
    const top = side.current === "below" ? below : anchor.top - height - 4;
    set_place({ left, top });
  }, [open, anchor, full]);
  useEffect(() => {
    if (!open) return;
    // 스크롤: 닫지 않고 버튼을 따라 움직인다 (2026-12-11 담당자 요청 — 뜬 자리에 멈춰 두면 칸에서 떨어져 표를 가렸음).
    // 아래·위 방향은 열 때 정한 그대로라 갑자기 위로 뛰지 않는다 (2026-12-09 지적). 창 안에서 굴리는 것은 무시.
    // 버튼이 번역본 칸 밖으로 스크롤되어 안 보이면 닫는다. 창 크기를 바꾸면 방향도 다시 정한다
    const follow = (event: Event) => {
      if (event.target instanceof Node && detail_ref.current?.contains(event.target)) return;
      const button = anchor_button.current;
      if (!button?.isConnected) return set_open(null);
      const rect = button.getBoundingClientRect();
      const view = button.closest(`.${styles.pane_body}`)?.getBoundingClientRect();
      const top_edge = Math.max(0, view?.top ?? 0);
      const bottom_edge = Math.min(document.documentElement.clientHeight, view?.bottom ?? Number.POSITIVE_INFINITY);
      if (rect.bottom < top_edge || rect.top > bottom_edge) return set_open(null);
      if (event.type === "resize") side.current = null;
      set_anchor(rect);
    };
    window.addEventListener("scroll", follow, true);
    window.addEventListener("resize", follow);
    return () => {
      window.removeEventListener("scroll", follow, true);
      window.removeEventListener("resize", follow);
    };
  }, [open]);
  const value_issues = issues.filter(is_value);
  const soft_issues = issues.filter((issue) => issue.soft);
  const edited_issues = issues.filter((issue) => issue.kind === "edited");
  // 안내 문구를 고르려고: 값 경고가 모두 그 종류인지, 하나라도 있는지
  const only_kind = (kind: VerifyIssue["kind"]) => value_issues.length > 0 && value_issues.every((issue) => issue.kind === kind);
  const has_kind = (kind: VerifyIssue["kind"]) => value_issues.some((issue) => issue.kind === kind);
  // 원문과 다른 값(diff)과 그 밖의 바뀐 낱말(words)로 나눈 고칠 곳 (같은 고침은 한쪽에만)
  const fixes = cell_fixes(issues, source, target);
  // 원본 파일 대조에서만 걸린 칸: 작은 원문과 번역은 같고, 둘 다 원본 파일과 다르다
  // 값 경고가 모두 내가 고쳐서 생긴 것이면 빨강이 아니라 주황 '직접 확인'으로 (빨강은 AI가 틀린 것)
  const my_values = mine_cell(issues);
  const from_file = !my_values && issues.some((issue) => issue.key === file_key);
  // 기준이 AI 처음 번역인지, 예전 번역본을 열 때의 글인지에 따라 이름을 바꾼다
  const from_saved = edited_issues[0]?.base === "saved";
  const base_name = from_saved ? "저장된 번역" : "처음 번역";
  // AI가 원문을 읽지 못해 [원문 확인 필요]를 적은 칸은 그 자리의 값도 빠지므로 '원문과 다름'이 같이 뜬다.
  // 둘 다 있으면 '원문 확인 필요' 한 줄로 합치고, 자세히에 채울 값(고칠 곳)을 함께 보여 준다
  const unclear_issues = issues.filter((issue) => issue.kind === "unclear");
  const with_unclear = unclear_issues.length > 0 && value_issues.length > 0;
  // 빨강은 '고칠 곳' 하나로: 원문과 다른 값과 처음(저장된) 번역에서 바뀐 낱말을 한 표시에 모으고, 줄마다 잡힌 이유를 붙인다.
  // 고침을 하나 더 해도 이름은 그대로 '고칠 곳 N'이고 수만 바뀐다
  type Fix = { text: string; why?: string };
  const base_why = `${base_name}과 다름`;
  // 2026-12-09 담당자 요청: 바뀐 낱말은 빨강 '고칠 곳'이 아니라 주황 '직접 확인'으로 따로 (틀린 것이 아니라 일부러 고친 것인지 볼 곳).
  // 빨강은 원문과 다른 값만 남긴다
  const diff_items: Fix[] = fixes.diff.map((text) => ({ text }));
  const word_items: Fix[] = fixes.words.map((text) => ({ text }));
  const fix_items: Fix[] = with_unclear || my_values ? [] : diff_items;
  const fix_count = with_unclear || my_values ? 0 : Math.max(fixes.diff.length, value_issues.length ? 1 : 0);
  // 내가 고친 것: 원문과 달라진 값(있으면) + 바뀐 낱말
  const changed_values = my_values && !with_unclear;
  const mine_items: Fix[] = [...(changed_values ? diff_items : []), ...word_items];
  const mine_count = (changed_values ? Math.max(fixes.diff.length, 1) : 0) + word_items.length;
  // 직접 확인 줄: [무엇을 확인할지] (이유)
  const pair_checks = issues.filter((issue) => issue.kind === "pair_check");
  // 번역이 빈 칸: 원문이나 처음 번역이 '[원문 확인 필요]'였으면 'AI가 못 읽음', 아니면 '빈 칸'
  const empty_issues = issues.filter((issue) => issue.kind === "empty");
  const cleared_from = empty_issues.length > 0 && !!base_target?.trim();
  const empty_unread = source.includes(unclear_mark) || !!base_target?.includes(unclear_mark);
  const check_items: Fix[] = [
    ...empty_issues.map(() => (empty_unread ? { text: "원본을 보고 값 채우기", why: "AI가 못 읽음" } : { text: "번역을 적어 넣기", why: "빈 칸" })),
    ...unclear_issues.map(() => ({ text: with_unclear && fixes.diff.length ? `채울 값 ${fixes.diff.join(", ")}` : "원본을 보고 값 채우기", why: "AI가 못 읽음" })),
    // 시험명·부정 표현·판정 여럿은 할 일이 같아 '판정' 하나로 보인다 (2026-12-09 담당자 요청: 이유마다 이름·안내가 달라 읽을 것이 많았음)
    // 칸 수가 원본과 다른 행(PDF 원본, 2026-12-15): 판정이 아니라 값이 제 열에 있는지 본다
    ...pair_checks.map((issue) => (issue.key === file_column_key ? { text: issue.message, why: column_why } : { text: "판정이 원문과 같은지", why: "판정" })),
    // 판정 낱말·낱말 비교 표현이 원문과 다르게 읽힘: 프로그램이 읽은 차이('양성 → 음성')를 그대로 보여 준다
    ...soft_lines(issues).map((text) => ({ text, why: soft_why })),
  ];
  const check_keys = [...empty_issues, ...unclear_issues, ...(with_unclear ? value_issues : []), ...pair_checks, ...soft_issues].map((issue) => issue.key);
  const groups = [
    ...(fix_count > 0
      ? [
          {
            id: "fix",
            label: `불일치 ${fix_count}`,
            title: "불일치",
            // 바뀐 낱말이 값 고침과 겹쳐 따로 남지 않았으면(같은 고침) 그 경고도 여기서 함께 무시한다
            keys: [...(with_unclear ? [] : value_issues), ...(word_items.length ? [] : edited_issues)].map((issue) => issue.key),
            fixes: fix_items,
            manual: false,
            edited: false,
            with_ai: edited_issues.length > 0,
            unclear: false,
          },
        ]
      : []),
    // 내가 고친 것: 주황. 같은 칸에 다른 '직접 확인'이 있으면 표시 이름이 겹치지 않게 '내가 고친 곳 N'
    ...(mine_count > 0
      ? [
          {
            id: "word",
            label: `${check_items.length ? "내가 고친 곳" : "직접 확인"} ${mine_count}`,
            title: `직접 확인 — 내가 고친 곳 ${mine_count}`,
            keys: [...(changed_values ? value_issues : []), ...edited_issues].map((issue) => issue.key),
            fixes: mine_items,
            manual: false,
            edited: true,
            with_ai: true,
            unclear: false,
          },
        ]
      : []),
    // 주황은 '직접 확인' 하나로: 프로그램이 맞는지 가릴 수 없어 사람이 볼 곳. 줄마다 무엇을 확인할지와 이유를 붙인다
    ...(check_items.length
      ? [{ id: "check", label: `직접 확인 ${check_items.length}`, title: "직접 확인", keys: check_keys, fixes: check_items, manual: true, edited: false, with_ai: cleared_from, unclear: unclear_issues.length > 0 || empty_issues.length > 0 }]
      : []),
  ];
  return (
    <div className={styles.issue_list}>
      {groups.map((group) => {
        const is_open = open === group.id;
        return (
          <div key={group.id} className={styles.issue_wrap}>
            <button
              type="button"
              className={styles.issue_text}
              // 빨강은 고칠 것(원문과 다름·처음 번역과 다름)만, 사람이 확인할 것(AI가 못 읽은 곳·○○ 직접 확인)은 주황
              data-tone={group.unclear || group.manual || group.edited ? "amber" : undefined}
              aria-expanded={is_open}
              onClick={(event) => {
                anchor_button.current = event.currentTarget;
                side.current = null;
                set_anchor(event.currentTarget.getBoundingClientRect());
                set_open(is_open ? null : group.id);
                set_full(false);
              }}
            >
              {group.label} <span className={styles.issue_more}>{is_open ? "닫기" : "자세히"}</span>
            </button>
            {is_open && (
              <div
                ref={detail_ref}
                className={styles.issue_detail}
                data-tone={group.unclear || group.manual || group.edited ? "amber" : undefined}
                role="dialog"
                aria-label={group.title}
                style={place ? { left: place.left, top: place.top } : { left: 0, top: 0, visibility: "hidden" }}
              >
                <strong>{group.title}</strong>
                {(() => {
                  // 고칠 곳(빨강)이고 글이 길면 바뀐 낱말 앞뒤만. 지금 번역에서 찾은 자리를 원문·처음 번역에도 맞춘다
                  const texts = group.manual ? [] : group.fixes.map((fix) => fix.text);
                  const long = !group.manual && [source, base_target ?? "", target].some((text) => text.length > excerpt_limit);
                  const short = long && !full;
                  // 내가 고친 곳(주황): 처음 번역과 지금 번역에서 바뀐 글자만 색칠하고, 원문은 색칠하지 않는다
                  const changed = group.edited ? char_diff(base_target ?? "", target) : null;
                  const now = changed ? excerpt_of(target, changed.now, null, short) : make_excerpt(target, fix_terms(texts, "now"), null, short);
                  const was = changed ? excerpt_of(base_target ?? "", changed.was, now.ratio, short) : make_excerpt(base_target ?? "", fix_terms(texts, "was"), now.ratio, short);
                  const src = make_excerpt(source, changed ? [] : fix_terms(texts, "was"), now.ratio ?? was.ratio, short);
                  const show = (text: string, cut: Excerpt) => (text ? <ExcerptText excerpt={cut} /> : "-");
                  return (
                    <>
                      <dl>
                        <dt>{from_file && !group.manual && !group.edited ? "AI가 적은 원문" : "원문"}</dt>
                        <dd>
                          {show(source, src)}
                          {from_file && !group.manual && !group.edited && <em className={styles.issue_wrong}> ← 원본 파일과 다름</em>}
                        </dd>
                        {group.with_ai && (
                          <>
                            <dt>{base_name}</dt>
                            <dd>{show(base_target ?? "", was)}</dd>
                          </>
                        )}
                        <dt>{group.with_ai ? "지금 번역" : "번역문"}</dt>
                        <dd>{show(target, now)}</dd>
                      </dl>
                      {long && (
                        <button type="button" className={styles.issue_full} onClick={() => set_full((value) => !value)}>
                          {full ? "바뀐 곳만 보기" : "전체 보기"}
                        </button>
                      )}
                    </>
                  );
                })()}
                <dl>
                  {/* 직접 확인(주황)은 '확인할 것' 줄을 두지 않는다: 아래 이유별 설명이 같은 말을 하고, 못 읽은 칸에 새로 쓰는 글을
                      표시와 비교한 값('채울 값 ㅇㅇ → ㅇ' 등)은 엉뚱한 안내가 된다 (2026-12-08 담당자 요청) */}
                  {/* 내가 고친 곳(주황)도 목록을 두지 않는다: 위 처음 번역·지금 번역의 색칠이 같은 것을 보여 준다 (2026-12-09 담당자 요청) */}
                  {group.fixes.length > 0 && !group.manual && !group.edited && (
                    <>
                      <dt>불일치</dt>
                      <dd className={styles.issue_values}>
                        {group.fixes.some((fix) => fix.why) || group.fixes.length > 1 ? (
                          // 줄마다 한 고침. 빨강(고칠 곳)은 이유(원문과 다름 / 처음 번역과 다름)를 붙이지 않는다: 어느 쪽이든 할 일은 원문과 같게 고치기라
                          // 이유 이름이 늘수록 헷갈려서. 주황(직접 확인)은 확인하는 법이 이유마다 달라 이유를 붙인다
                          <ul className={styles.issue_fix_list}>
                            {group.fixes.map((fix) => (
                              <li key={fix.text}>
                                {group.edited ? flip_fix(fix.text) : fix.text} {group.manual && fix.why && <small className={styles.issue_why}>({fix.why})</small>}
                              </li>
                            ))}
                          </ul>
                        ) : (
                          group.fixes.map((fix) => (group.edited ? flip_fix(fix.text) : fix.text)).join(", ")
                        )}
                      </dd>
                    </>
                  )}
                </dl>
                {/* 설명: 이유마다 한 묶음(굵은 첫 문장 + 다음 문장은 새 줄), 마지막에 [이 경고 무시] 안내는 흐리게 따로.
                    문장 가운데서 줄이 끊기지 않게 한 문장씩 줄을 나눈다 (2026-12-09 담당자 요청) */}
                <div className={styles.issue_guide}>
                  {group.edited ? (
                    <p>
                      <b>{base_name}과 다름</b>
                      <span>실수면 [{base_name}으로], 일부러 고친 것이면 [이 변경 맞음] 선택</span>
                    </p>
                  ) : group.manual ? (
                    // 직접 확인: 들어 있는 이유마다 확인하는 법
                    <>
                      {group.fixes.some((fix) => fix.why === "AI가 못 읽음") && (
                        <p>
                          <b>원본 보고 값 입력</b>
                          <span>AI가 원문의 이 부분을 읽지 못해 [원문 확인 필요]로 남긴 자리</span>
                        </p>
                      )}
                      {/* 칸 수가 원본과 다른 행 (2026-12-15): 어느 값이 어느 칸으로 밀렸는지 */}
                      {group.fixes.some((fix) => fix.why === column_why) && (
                        <p>
                          <b>값이 원본과 같은 열에 있는지 확인</b>
                          {group.fixes.filter((fix) => fix.why === column_why).map((fix) => (
                            <span key={fix.text}>{fix.text}</span>
                          ))}
                          <span>이 행만 원본과 칸 수가 다름 · 칸이 밀렸으면 빈 칸을 지우거나 값을 제 칸으로 옮기기</span>
                        </p>
                      )}
                      {group.fixes.some((fix) => fix.why === "빈 칸") && (
                        <p>
                          <b>번역 입력</b>
                          <span>{cleared_from ? `번역 칸 비어 있음 · 실수로 지웠으면 [${base_name}으로] 선택` : "원문은 있으나 번역 칸 비어 있음"}</span>
                        </p>
                      )}
                      {/* 판정 확인 하나로: 낱말로 읽은 판정·비교 표현이 원문과 다르게 읽힌 것(soft)도 같은 안내에, 읽은 차이만 한 줄 더한다
                          (2026-12-09 담당자 요청: 구역·안내가 따로 있어 화면이 복잡했음) */}
                      {group.fixes.some((fix) => fix.why === "판정" || fix.why === soft_why) && (
                        <p>
                          <b>판정이 원문과 같은지 확인</b>
                          {group.fixes.some((fix) => fix.why === soft_why) && (
                            <span data-soft-read="">프로그램이 읽은 뜻(번역 → 원문): {group.fixes.filter((fix) => fix.why === soft_why).map((fix) => fix.text).join(", ")}</span>
                          )}
                          <span>오류 표시 아님 · 번역문의 뜻은 [한국어 뜻]에서 확인</span>
                        </p>
                      )}
                    </>
                  ) : group.with_ai && group.fixes.some((fix) => fix.why === base_why) ? (
                    <p>
                      <b>원문과 같게 수정</b>
                      <span>이 중 몇 곳은 {from_saved ? "번역본을 열 때의" : "AI가 처음 번역한"} 낱말이 바뀐 곳</span>
                      <span>실수면 [{base_name}으로] 선택</span>
                    </p>
                  ) : from_file ? (
                    <p>
                      <b>‘불일치’의 화살표(→) 오른쪽 값으로 수정</b>
                      <span>오른쪽 값이 등록한 원본 파일(왼쪽 화면)에 적힌 값</span>
                      <span>AI가 원문을 옮겨 적을 때부터 틀려 번역도 같이 틀린 칸</span>
                    </p>
                  ) : (
                    // 번역 언어가 아닌 글자는 '원문과 같게'가 맞지 않아 할 일을 따로 적는다 (2026-12-09 담당자 요청)
                    <p>
                      <b>{only_kind("script") ? "번역 언어로 옮기기" : "원문과 같게 수정"}</b>
                      {has_kind("script") && <span>{only_kind("script") ? "번역문에 번역 언어가 아닌 글자 남음" : "‘(번역 언어로)’ 줄은 번역 언어로 옮기기"}</span>}
                    </p>
                  )}
                </div>
                {/* 원본 파일 대조에서 걸린 것도 칸에서 무시할 수 있다: 무시하면 맨 위 줄 수와 검수 완료 창에서도 빠진다 (2026-12-10 담당자 요청) */}
                {!group.edited && <p className={styles.issue_hint}>확인 결과 문제 없으면 [이 경고 무시] 선택</p>}
                <div className={styles.issue_actions}>
                  <button type="button" className={`${styles.button} ${styles.small}`} onClick={() => set_open(null)}>닫기</button>
                  {group.with_ai && on_restore && base_target !== undefined && (
                    <button
                      type="button"
                      className={`${styles.button} ${styles.small}`}
                      onClick={() => {
                        set_open(null);
                        on_restore();
                      }}
                    >
                      {base_name}으로
                    </button>
                  )}
                  <button
                    type="button"
                    className={`${styles.button_primary} ${styles.small}`}
                    onClick={() => {
                      set_open(null);
                      on_ignore(group.keys);
                    }}
                  >
                    {group.edited ? "이 변경 맞음" : "이 경고 무시"}
                  </button>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** 글 폭을 재는 캔버스 (한 번 만들어 다시 씀) */
let measure_context: CanvasRenderingContext2D | null = null;

/**
 * 가운데·오른쪽 정렬 칸의 글 맨 앞에서 Backspace: 지금 보이는 앞 여백이 띄어쓰기 몇 칸인지 재서, 그만큼 띄어쓰기를 넣은 왼쪽 정렬 글로 바꾸고
 * 한 칸을 지운다 (2026-12-08 담당자 요청 — 앞 여백이 있는데 Backspace로 글이 왼쪽으로 오지 않았음). 한 줄 글만. 바꿀 수 없으면 null
 */
/**
 * 번역본 PDF 쪽 계산 (화면에는 아무것도 그리지 않는다): 내보낸 PDF에서 쪽이 넘어가는 자리를 계산해(coa_page_lines.ts) 칸 위 빈 줄 안에서 넘어가는 칸과
 * 손으로 넣은 쪽 나누기 아래의 쪽 번호만 알려 준다. 쪽이 저절로 넘어가는 자리의 회색 점선과 'PDF 2쪽'(2026-12-10)은 2026-12-13 담당자 요청으로 뺐다 — 쪽은 문서 미리보기에서 본다
 */
function PageLines({ blocks, lang, on_space_cut, on_break_pages }: { blocks: DocBlock[]; lang: string; /** 칸 위 빈 줄 안에서 쪽이 넘어가는 칸 id들 */ on_space_cut?: (ids: string[]) => void; /** 손으로 넣은 쪽 나누기 아래가 PDF 몇 쪽인지 (칸 id → 쪽) */ on_break_pages?: (pages: Record<string, number>) => void }) {
  const space_cut = useRef(on_space_cut);
  const break_pages = useRef(on_break_pages);
  useEffect(() => {
    space_cut.current = on_space_cut;
    break_pages.current = on_break_pages;
  });
  // 줄 수가 바뀌는 고침(칸 사이 빈 줄·쪽 나누기, 글 칸 안의 Enter·줄 지우기, 칸 넣고 빼기)은 바로 다시 재서 쪽 선이 줄과 함께 움직이게 하고
  // (2026-12-12 담당자 요청 — 0.5초 늦게 따라와 줄과 선이 따로 놀았음), 글자만 고칠 때는 전처럼 0.5초 쉬었다가 잰다
  const shape = blocks.map((block) => `${block.id}:${block.space_before ?? 0}:${block.page_break_before ? 1 : 0}:${block.kind === "table" ? block.rows.length : block.target.split("\n").length}`).join("|");
  const last_shape = useRef(shape);
  useEffect(() => {
    let live = true;
    const quick = last_shape.current !== shape;
    last_shape.current = shape;
    const timer = window.setTimeout(() => {
      void page_cuts(blocks, lang).then((next) => {
        if (!live) return;
        break_pages.current?.(Object.fromEntries(next.filter((cut) => cut.forced).map((cut) => [cut.id, cut.page])));
        const ids = next.filter((cut) => cut.in_space && !cut.forced).map((cut) => cut.id);
        if (ids.length) space_cut.current?.(ids);
      });
    }, quick ? 30 : 500);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [blocks, lang, shape]);
  return null;
}

/**
 * 칸 사이 빈 줄 (2026-12-10 담당자 요청 — 칸 안에서 Enter를 여러 번 치지 않고 칸 사이를 띄우기).
 * 칸 사이를 누르면 깜빡이는 커서가 뜨고, Enter = 한 줄 띄우기, Backspace·Delete = 한 줄 줄이기, ↑·↓ = 위·아래 칸 글로, Esc = 나가기.
 * 띄운 줄은 아래 칸의 space_before로 저장해 Word(빈 단락)·PDF(같은 높이)에 똑같이 나온다
 */
function SpaceGap({ lines, shown_lines, above = 0, break_text, on_lines, page_break, on_break, rule, on_rule, on_blocked }: { /** 있으면 빈 줄을 늘리거나 줄이지 않고 쪽 나누기도 넣지 않는다 — 대신 이것을 부른다 (2026-12-13 담당자 결정: [번역문 수정]에서는 글자만, 자리는 문서 화면에서). 이미 있는 쪽 나누기·가로선 빼기와 가로선 넣기는 그대로 (문서 화면에 그 기능이 없다) */ on_blocked?: () => void; lines: number; /** 화면에 띄울 줄 수 (쪽 나누기 아래 칸의 서명 그림 자리 때문에 저장된 줄 수보다 클 수 있다) */ shown_lines?: number; /** 쪽 나누기 선 위에 남겨 둔 빈 줄 */ above?: number; /** 쪽 나누기 선의 글 ('쪽 나누기 · 아래부터 3쪽') */ break_text?: string; on_lines: (next: number) => void; page_break: boolean; on_break: (on: boolean) => void; /** 원본의 가로 구분선 (2026-12-10) */ rule: boolean; on_rule: (on: boolean) => void }) {
  const move = (gap: HTMLElement, up: boolean) => {
    // 쪽 구분선·다른 빈 줄은 건너뛰고 글 칸이 있는 이웃까지
    let block = up ? gap.previousElementSibling : gap.nextElementSibling;
    while (block && !block.querySelector("textarea")) block = up ? block.previousElementSibling : block.nextElementSibling;
    const areas = block ? [...block.querySelectorAll<HTMLTextAreaElement>("textarea")] : [];
    const area = up ? areas[areas.length - 1] : areas[0];
    if (!area) return;
    area.focus();
    const at = up ? area.value.length : 0;
    area.setSelectionRange(at, at);
  };
  // Enter·Backspace로 줄이 바뀌면 화면이 아래 칸(밀려 내려간 문장)을 따라간다 (2026-12-12 담당자 요청 — 아래 문장이 화면 밖으로 나가 안 보였음).
  // 이 칸 사이에 커서가 있을 때만, 이미 보이면 움직이지 않는다
  const gap_ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const gap = gap_ref.current;
    if (!gap || document.activeElement !== gap) return;
    let below = gap.nextElementSibling;
    while (below && !below.querySelector("textarea")) below = below.nextElementSibling;
    (below ?? gap).scrollIntoView({ block: "nearest" });
  }, [lines, above, page_break]);
  return (
    <div
      ref={gap_ref}
      className={styles.space_gap}
      data-lines={lines || undefined}
      data-break={page_break || undefined}
      data-rule={rule || undefined}
      // 선 위 빈 줄은 한 줄 덜 그린다: 쪽 나누기 표시 줄(2.9em ≈ 두 줄)이 넘친 한 줄과 그 앞 한 줄 자리를 대신해, 쪽 나누기로 바뀔 때 아래 칸이 제자리에 있게
      style={{ ["--space_lines" as string]: shown_lines ?? lines, ["--space_above" as string]: Math.max(0, above - 1) }}
      tabIndex={0}
      role="button"
      aria-label={`칸 사이 빈 줄 ${lines}줄${page_break ? " · 쪽 나누기" : ""}${rule ? " · 가로선" : ""} — ${on_blocked ? "빈 줄은 문서 화면에서, Backspace 쪽 나누기·가로선 빼기" : "Enter 늘리기, Backspace 줄이기"}, - 가로선`}
      onMouseDown={(event) => {
        event.preventDefault();
        event.currentTarget.focus();
      }}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        // Ctrl+Enter 쪽 나누기는 뺐다 (2026-12-11 담당자 요청). 빈 줄도 늘리지 않는다
        if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
          event.preventDefault();
        } else if (event.key === "Enter") {
          event.preventDefault();
          // 최대 줄 수에서 Enter는 쪽 나누기로 (set_space가 바꿈). 쪽 나누기 자리에서는 빈 줄이 쪽 나누기 선 아래(새 쪽 맨 위)에 생긴다 (2026-12-11)
          if (on_blocked) on_blocked();
          else if (!page_break || lines < space_lines_max) on_lines(lines + 1);
        } else if ((event.key === "Backspace" || event.key === "Delete") && on_blocked) {
          event.preventDefault();
          if (page_break) on_break(false);
          else if (rule) on_rule(false);
          else on_blocked();
        } else if (event.key === "Backspace" || event.key === "Delete") {
          // 커서 바로 위(빈 줄)부터 지우고, 빈 줄이 없으면 쪽 나누기를 뺀다
          event.preventDefault();
          if (lines > 0) on_lines(lines - 1);
          else if (page_break) on_break(false);
          else if (rule) on_rule(false);
        } else if (event.key === "-" && !event.ctrlKey && !event.metaKey && !event.altKey) {
          // 가로선 넣기 (원본에 있는데 AI가 빠뜨린 선)
          event.preventDefault();
          if (!rule) on_rule(true);
        } else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
          event.preventDefault();
          move(event.currentTarget, event.key === "ArrowUp");
        } else if (event.key === "Escape") {
          event.currentTarget.blur();
        }
      }}
    >
      {page_break && (
        <span className={styles.page_break_mark} aria-hidden="true">
          <span>{break_text ?? "쪽 나누기 · 아래부터 다음 쪽"}</span>
        </span>
      )}
      {rule && <span className={styles.rule_mark} aria-hidden="true" />}
      <span className={styles.space_caret} aria-hidden="true" />
    </div>
  );
}

function unalign_on_backspace(area: HTMLTextAreaElement, align: "center" | "right") {
  const text = area.value;
  if (!text || text.includes("\n") || area.selectionStart !== 0 || area.selectionEnd !== 0) return null;
  const style = getComputedStyle(area);
  measure_context ??= document.createElement("canvas").getContext("2d");
  if (!measure_context) return null;
  measure_context.font = style.font;
  const width = measure_context.measureText(text).width;
  const space = measure_context.measureText(" ").width;
  const room = area.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  if (width >= room || space <= 0) return null;
  const gap = align === "center" ? (room - width) / 2 : room - width;
  const spaces = Math.round(gap / space);
  if (spaces < 1) return null;
  return { value: " ".repeat(spaces - 1) + text, caret: spaces - 1 };
}

/** 고치기 전보다 '[원문 확인 필요]'가 늘었으면, 바뀐 자리에 걸친 표시를 빼고 그 자리에 커서. 늘지 않았으면 null */
function without_added_marks(before: string, after: string): { value: string; caret: number } | null {
  const count = (text: string) => text.split(unclear_mark).length - 1;
  if (count(after) <= count(before)) return null;
  // 바뀐 자리 = 앞뒤로 같은 글을 뺀 가운데
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start += 1;
  let tail = 0;
  while (tail < before.length - start && tail < after.length - start && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail += 1;
  const end = after.length - tail;
  let value = after;
  let caret = end;
  let removed = 0;
  // 뒤에서부터 빼야 앞 표시 위치가 그대로
  const spots: number[] = [];
  for (let at = after.indexOf(unclear_mark); at >= 0; at = after.indexOf(unclear_mark, at + 1)) spots.push(at);
  for (const at of spots.reverse()) {
    if (count(value) <= count(before)) break;
    if (at > end || at + unclear_mark.length < start) continue;
    value = value.slice(0, at) + value.slice(at + unclear_mark.length);
    if (at < caret) caret = Math.max(at, caret - unclear_mark.length);
    removed += 1;
  }
  return removed ? { value, caret: Math.min(caret, value.length) } : null;
}

function EditText({ bold_head, ...props }: Parameters<typeof PlainEditText>[0] & { /** 앞 몇 글자(이름 부분)만 굵게 보이기 */ bold_head?: number }) {
  // 오른쪽 끝 줄은 탭 폭을 글 칸에서 따로 재므로 겹친 글과 어긋난다 — 그때는 굵게 겹치기를 쓰지 않는다
  if (!bold_head || props.right_tab) return <PlainEditText {...props} />;
  // 글 칸(textarea)은 일부만 굵게 할 수 없어, 같은 자리에 같은 글을 투명하게 겹쳐 이름 부분 글자에만 테두리를 덧그린다
  // (2026-12-10 담당자 요청 — PDF에선 'Nom du produit'가 굵은데 번역문 화면에선 보통 굵기였음). 글자 폭은 그대로라 커서·선택 자리가 어긋나지 않는다
  return (
    <div className={styles.bold_head_wrap}>
      <PlainEditText {...props} />
      <div className={styles.bold_head_mirror} style={props.style} aria-hidden="true">
        <span className={styles.bold_head_text}>{props.value.slice(0, bold_head)}</span>
        <span className={styles.bold_head_rest}>{props.value.slice(bold_head)}</span>
      </div>
    </div>
  );
}

function PlainEditText({ value, on_change, label, align, on_unalign, style, on_remove, right_tab }: { value: string; on_change: (value: string) => void; label: string; align?: "center" | "right" | null; on_unalign?: (value: string) => void; style?: CSSProperties; /** 빈 칸에서 Backspace·Delete를 누르면 그 칸(문단)을 지운다 */ on_remove?: () => void; /** 마지막 탭 뒤 글을 칸 오른쪽 끝에 */ right_tab?: boolean }) {
  const area_ref = useRef<HTMLTextAreaElement>(null);
  // 오른쪽 끝 줄 (2026-12-10 담당자 요청 — 원본은 첫 줄 왼쪽·오른쪽 끝에 나뉘어 있는데 번역문은 붙어 있었음):
  // 글 칸에는 '오른쪽 탭'이 없어, 탭 폭을 '칸 안쪽 폭 − 탭 뒤 글 폭'으로 맞춰 탭 뒤 글이 오른쪽 끝에서 끝나게 한다. 칸 폭·글이 바뀌면 다시 잰다
  useLayoutEffect(() => {
    const area = area_ref.current;
    // 오른쪽 끝 줄이 아니면 손대지 않는다 (style로 받은 이름·값 열 맞추기 탭 폭을 지우지 않게)
    if (!area || !right_tab || !value.includes("\t")) return;
    const before = style?.tabSize;
    const fit = () => {
      const css = getComputedStyle(area);
      measure_context ??= document.createElement("canvas").getContext("2d");
      if (!measure_context) return;
      measure_context.font = css.font;
      const at = value.lastIndexOf("\t");
      const left = measure_context.measureText(value.slice(0, at)).width;
      const right = measure_context.measureText(value.slice(at + 1)).width;
      const room = area.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight);
      const stop = room - right - 2;
      area.style.tabSize = stop > left + 8 ? `${stop}px` : "";
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(area);
    return () => {
      observer.disconnect();
      area.style.tabSize = before === undefined ? "" : String(before);
    };
  }, [right_tab, value, style?.tabSize]);
  return (
    <textarea
      ref={area_ref}
      className={styles.edit_text}
      style={style}
      rows={1}
      value={value}
      aria-label={label}
      onChange={(event) => {
        // 사람이 쳐 넣거나 끌어다 놓아 '[원문 확인 필요]'가 늘면 늘어난 표시를 뺀다 (2026-12-08 담당자 요청) — 이 표시는 AI가 못 읽은 자리에만
        const area = event.currentTarget;
        // 가운데·오른쪽 정렬 줄의 글을 다 지우면 정렬을 풀어 커서가 왼쪽에 오게 한다 (2026-12-12 담당자 지적 — 오른쪽 정렬 줄을 다 지운 뒤
        // 왼쪽을 눌러도 커서가 오른쪽 끝에 그대로 있었음: 빈 줄의 커서는 정렬 자리에만 선다)
        if (!area.value && align && on_unalign) return on_unalign("");
        const kept = without_added_marks(value, area.value);
        if (!kept) return on_change(area.value);
        on_change(kept.value);
        requestAnimationFrame(() => area.setSelectionRange(kept.caret, kept.caret));
      }}
      // 붙여넣기는 미리 표시를 빼고 나머지 글만 넣는다 (2026-12-08 담당자 요청: 그 칸 글을 복사해 다른 칸에 붙이면
      // 표시까지 따라가 그 칸에도 주황 'AI가 못 읽음'이 떴다). 브라우저 입력으로 넣어 Ctrl+Z로 되돌릴 수 있게
      onPaste={(event) => {
        const text = event.clipboardData.getData("text/plain");
        if (!text.includes(unclear_mark)) return;
        event.preventDefault();
        const clean = text.replaceAll(unclear_mark, "").replace(/[ 	]{2,}/g, " ").trim();
        if (!clean) return;
        const area = event.currentTarget;
        if (!document.execCommand("insertText", false, clean)) {
          area.setRangeText(clean, area.selectionStart, area.selectionEnd, "end");
          on_change(area.value);
        }
      }}
      onKeyDown={(event) => {
        // 빈 문단에서 Backspace·Delete: 그 칸을 지우고 앞 칸 끝으로 커서 (2026-12-08 담당자 요청 — Word의 빈 줄 지우기처럼).
        // 길게 눌러 글을 지우다 빈 칸이 된 것은 지우지 않는다(키를 새로 눌러야) — 이어서 앞 칸 글까지 지워지지 않게
        if ((event.key === "Backspace" || event.key === "Delete") && on_remove && !value && !event.repeat && !event.nativeEvent.isComposing) {
          event.preventDefault();
          const area = event.currentTarget;
          const all = [...(area.closest("[data-doc]")?.querySelectorAll<HTMLTextAreaElement>("textarea") ?? [])];
          const at = all.indexOf(area);
          const next = event.key === "Backspace" ? (all[at - 1] ?? all[at + 1]) : (all[at + 1] ?? all[at - 1]);
          on_remove();
          requestAnimationFrame(() => {
            if (!next?.isConnected) return;
            next.focus();
            const caret = event.key === "Backspace" ? next.value.length : 0;
            next.setSelectionRange(caret, caret);
          });
          return;
        }
        if (event.key !== "Backspace" || !align || !on_unalign || event.nativeEvent.isComposing) return;
        const area = event.currentTarget;
        const next = unalign_on_backspace(area, align);
        if (!next) return;
        event.preventDefault();
        on_unalign(next.value);
        requestAnimationFrame(() => area.setSelectionRange(next.caret, next.caret));
      }}
      spellCheck={false}
    />
  );
}

/** 표 칸의 글 칸 밖 빈 곳(칸 여백·원문 줄 옆)을 누르면 그 칸 번역 글 끝에 커서 (단추·글 칸·경고 줄을 누른 것은 그대로) */
function focus_cell_text(event: ReactMouseEvent<HTMLElement>) {
  const target = event.target as HTMLElement;
  if (target.closest("textarea, button, a, input, select, [role='button'], [data-movable]")) return;
  if (target !== event.currentTarget && !target.closest("[data-ink-cell]")) return;
  const area = event.currentTarget.querySelector<HTMLTextAreaElement>("textarea");
  if (!area) return;
  event.preventDefault();
  area.focus();
  area.setSelectionRange(area.value.length, area.value.length);
}

/** 번역본의 그 칸으로 스크롤하고 잠깐 강조한다 (크게 보기 창이 열려 있으면 보이는 쪽) */
const jump_missed = "coa:jump_missed";
function jump_to(key: string, flash = true) {
  const found = [...document.querySelectorAll<HTMLElement>(`[data-loc="${CSS.escape(key)}"]`)].filter((element) => element.offsetParent !== null);
  // 표의 행만 짚은 자리('표:행')는 그 행의 칸들을 강조한다 (전에는 맞는 칸이 없어 아무 효과도 없었음, 2026-12-09)
  const row = found.length ? [] : [...document.querySelectorAll<HTMLElement>(`[data-loc^="${CSS.escape(`${key}:`)}"]`)].filter((element) => element.offsetParent !== null);
  const marks = found.length ? [found.at(-1) as HTMLElement] : row;
  const element = marks[0];
  // 편집 화면이 아니면(문서 미리보기) 그 칸이 화면에 없다 — 번역본 칸이 듣고 편집 화면으로 바꿔 다시 부른다
  if (!element) return void document.dispatchEvent(new CustomEvent(jump_missed, { detail: key }));
  element.scrollIntoView({ behavior: "smooth", block: "center" });
  element.querySelector<HTMLTextAreaElement>("textarea")?.focus({ preventScroll: true });
  if (!flash) return;
  for (const mark of marks) {
    // 강조가 끝나기 전에 같은 칸을 다시 눌러도 처음부터 다시 보이게 (속성을 뗐다가 다시 붙인다)
    window.clearTimeout(Number(mark.dataset.flashTimer));
    mark.removeAttribute("data-flash");
    void mark.offsetWidth;
    mark.setAttribute("data-flash", "");
    mark.dataset.flashTimer = String(window.setTimeout(() => mark.removeAttribute("data-flash"), 1800));
  }
}

type FixItem = { text: string; line: string; at: string | null; /** 원본 대조 값 조각을 합치며 줄어든·늘어난 수 */ extra?: number; /** 원본 대조 밖에서 더한 고칠 곳 수 (바뀐 낱말 등) */ words?: number };
/** 칸 하나의 고칠 곳 중 원본 파일 대조 밖의 것 */
type CellRow = { at: string; line: string; diff: string[]; /** 내가 고쳐서 원문과 달라진 값 (주황) */ mine?: string[]; words: string[] };

const short_text = (value: string, size = 24) => {
  const text = value.replace(/\s+/g, " ").trim();
  return text.length > size ? `${text.slice(0, size - 1)}…` : text;
};

/** 어디인지: 그 칸이 속한 표 줄의 첫 원문 칸(항목 이름), 문단이면 '항목:' 앞부분 (원본 언어 그대로) */
/** 원본 전체 대조에서만 걸린 판정 짝을 칸 아래에 띄울 때의 경고 키 ([이 경고 무시]하면 그 칸 ignored에 들어간다) */
const top_pair_key = "pair:top";
/** 원본 파일 대조에서만 걸린 고칠 곳을 칸 아래에 띄울 때의 경고 키 (작은 원문부터 원본 파일과 다른 칸) */
const file_key = "file:top";
/** 그 자리(표 칸 'id:행:열' 또는 문단 id)에서 담당자가 무시한 경고 키 */
function ignored_at(blocks: DocBlock[], at: string): string[] {
  const [id, r, c] = at.split(":");
  const block = blocks.find((item) => item.id === id);
  if (block?.kind === "table") return block.rows[Number(r)]?.cells[Number(c)]?.ignored ?? [];
  return block?.ignored ?? [];
}

/** 칸(문단)의 원문·지금 번역 글 */
/** 칸마다 처음 번역으로 되돌린 문서·칸 글은 coa_document의 first_version·block_text_at (검수 완료 창과 같이 씀) */
const text_at = block_text_at;

function place_of(blocks: DocBlock[], at: string | null, line: string, max = 18) {
  if (at) {
    const [id, row] = at.split(":");
    const block = blocks.find((item) => item.id === id);
    if (block?.kind === "table" && row !== undefined) {
      const name = block.rows[Number(row)]?.cells.find((cell) => cell.source.trim())?.source;
      if (name) return short_text(name, max);
    }
    if (block && block.kind !== "table" && block.kind !== "signature") return short_text(block.source.split(/[:：]/)[0], max);
  }
  const first = line.split(" | ")[0];
  return short_text(first.split(/[:：]/)[0], max);
}

/** 쪽이 바뀌는 블록 → 그 쪽 번호 (AI가 원본 PDF를 읽어 쪽 번호를 준 번역본만). 첫 블록 앞에는 구분선을 두지 않는다 */
function page_starts(blocks: DocBlock[]) {
  const out = new Map<string, number>();
  blocks.forEach((block, index) => {
    const before = blocks[index - 1]?.page;
    if (index > 0 && block.page && before && block.page !== before) out.set(block.id, block.page);
  });
  return out;
}
const page_loc = (page: number) => `page:${page}`;

// 업로드한 원문 기준 대조 결과 한 줄 + 자세히
// 빨강: 값·단위·날짜가 다르거나 시험명–결과 짝이 바뀜 / 주황: 시험명–결과 짝을 자동으로 판정할 수 없어 직접 확인 필요 / 초록: 모두 확인됨
function SourceCheckLine({
  source_text,
  blocks,
  checks,
  missing_pages,
  strict_columns,
  other_issues = 0,
  cell_rows = [],
  mine_at,
  empty_cells = [],
  check_cells = [],
  cleared_cells = [],
  unjudged_langs = [],
  on_insert,
  no_pages = [],
}: {
  /** 번역본에 없는 원본 쪽 (빨강 '번역본에 없는 쪽') */
  no_pages?: number[];
  /** 빠진 줄의 [줄 넣기]: 원본과 같은 자리에 그 줄의 칸을 만든다 */
  on_insert?: (line: string) => void;
  source_text: string | null;
  blocks: DocBlock[];
  /** 칸별 경고 (같은 칸의 '처음 번역과 다름' 낱말을 고칠 곳에 함께 보이려고) */
  checks: Map<string, VerifyIssue[]>;
  missing_pages?: number[];
  unconfirmed_pages?: number[];
  strict_columns?: boolean;
  /** 같은 줄의 다른 빨강·주황 표시 수 (번역 안 된 칸 등) */
  other_issues?: number;
  /** 칸 [자세히]의 고칠 곳 중 원본 파일 대조 밖의 것: 바뀐 낱말(words), 원본 대조에 안 걸린 칸 단위 값(diff) — 위 '고칠 곳'에 함께 적고 센다 */
  cell_rows?: CellRow[];
  /** 원본 파일 대조에 걸린 칸 가운데 내가 고쳐서 생긴 것 (빨강 '고칠 곳'이 아니라 주황으로) */
  mine_at?: Set<string>;
  /** 번역이 빈 칸 (위 '직접 확인'에 함께 세고 [자세히]에 칸마다) */
  empty_cells?: { at: string; line: string }[];
  /** 칸별 직접 확인 (원본 글자를 읽지 못한 원본에서 위 '직접 확인 [자세히]'에 칸마다 보인다) */
  check_cells?: { at: string; line: string; count: number; what: string[] }[];
  /** [원문 확인 필요]만 지우고 값을 채우지 않은 칸 (위 '직접 확인 — AI가 못 읽음'에 함께) */
  cleared_cells?: { at: string; line: string }[];
  /** 판정 낱말을 자동 대조하지 못하는 원본·번역 언어 이름 (있으면 '직접 확인 — 판정' 한 줄) */
  unjudged_langs?: string[];
}) {
  const [open, set_open] = useState(false);
  const check = useMemo(() => {
    const found = without_judgement_words(unjudged_langs.length > 0, () => check_against_source(source_text, blocks, Boolean(missing_pages?.length), strict_columns));
    // 칸 아래에서 [이 경고 무시]한 판정 짝은 위에서도 뺀다
    return { ...found, result_unverified: found.result_unverified.filter((item) => !item.at || !ignored_at(blocks, item.at).includes(top_pair_key)) };
  }, [source_text, blocks, missing_pages, strict_columns, unjudged_langs.length]);
  // 고칠 곳: '번역의 글자 → 원문대로 고친 글자'. 같은 자리(표 행·문단 줄)에서 바뀐 값만 짝짓는다 (coa_document의 source_fixes)
  // AI가 못 읽은 칸([원문 확인 필요])의 빠진 값은 'AI가 못 읽은 곳'에서 채울 값으로 보여 주고, '원본 파일과 다른 값'에서는 뺀다
  const split = useMemo(() => split_unread(check, blocks), [check, blocks]);
  // 같은 칸에 처음 번역(또는 저장된 번역)에서 바뀐 낱말(예: prokduit → produit)도 있으면, 칸의 '원문과 다름 [자세히]'처럼
  // 그 칸의 고칠 곳 줄에 함께 적고 위 수에도 센다 (칸에는 2곳인데 위에는 1이라 헷갈리지 않게)
  // 칸 [자세히]의 '원문과 다름'과 같은 고칠 곳 (split_fixes의 diff: 한 글자 오타는 낱말 고침 하나로). 한 칸 = 한 줄, 수는 그 줄의 고침 수.
  // 그 밖의 바뀐 낱말은 '처음 번역과 다른 곳'으로 따로 센다
  const fix_items: FixItem[] = useMemo(() => {
    const done = new Set<string>();
    return split.fixes.flatMap((item) => {
      if (item.at === null) return [item];
      const at = item.at;
      if (done.has(at)) return [];
      done.add(at);
      const edited = (checks.get(at) ?? []).filter((issue) => issue.kind === "edited");
      const values = split.fixes.filter((fix) => fix.at === at).map((fix) => fix.text);
      // 번역에서 붙어 있는 값(451.0 %1)은 칸 [자세히]처럼 한 고침으로 묶는다 ('451.0 %1 → 45.0 %' = 1곳, 2026-12-09: 위는 2·칸은 1로 달랐음)
      const folded = join_adjacent_fixes(edited.length ? split_fixes(values, edited).diff : unique_fixes(values), text_at(blocks, at, "source") || item.line, text_at(blocks, at, "target"));
      return [{ ...item, text: folded.join("\n"), extra: folded.length - values.length, words: 0 }];
    });
  }, [split, checks, blocks]);
  // 원본 대조에 걸린 줄이 없는 칸의 고칠 곳(바뀐 낱말 등)도 한 칸 한 줄로 더한다
  // 내가 고쳐서 원문과 달라진 값은 주황 '직접 확인'으로 (빨강은 AI가 틀린 것, 2026-12-09 담당자 요청)
  const is_mine = (at: string | null) => at !== null && !!mine_at?.has(at);
  const mine_fix = fix_items.filter((item) => is_mine(item.at));
  const raw_mine = split.fixes.filter((fix) => is_mine(fix.at)).length;
  const file_red = split.count - raw_mine;
  const mine_rows = [
    ...mine_fix.map((item) => ({ at: item.at as string, line: item.line, lines: item.text.split("\n").map(flip_fix) })),
    ...cell_rows.filter((row) => (row.mine?.length ?? 0) > 0 && !fix_items.some((item) => item.at === row.at)).map((row) => ({ at: row.at, line: row.line, lines: (row.mine ?? []).map(flip_fix) })),
  ];
  const mine_total = mine_rows.reduce((sum, row) => sum + row.lines.length, 0);
  const all_items: FixItem[] = [
    ...fix_items.filter((item) => !is_mine(item.at)),
    ...cell_rows
      .filter((row) => !fix_items.some((item) => item.at === row.at) && row.diff.length > 0)
      .map((row) => ({ text: row.diff.join("\n"), line: row.line, at: row.at, extra: 0, words: row.diff.length })),
  ];
  // 바뀐 낱말은 주황 '직접 확인'으로 센다 (칸 아래 표시와 같게, 2026-12-09 담당자 요청)
  const word_rows = cell_rows.filter((row) => row.words.length > 0);
  const word_total = word_rows.reduce((sum, row) => sum + row.words.length, 0);
  const word_count = all_items.reduce((sum, item) => sum + (item.extra ?? 0), 0);
  const added = all_items.reduce((sum, item) => sum + (item.words ?? 0), 0);
  const go = (at: string | null) =>
    at ? (
      <button type="button" className={styles.jump_link} onClick={() => jump_to(at)}>
        바로 가기
      </button>
    ) : null;
  // 한 줄 = [어디] [무엇을 어떻게 고칠지] [바로 가기]. 그 자리의 원문·번역본 줄은 마우스를 올리면 보인다
  type Row = { where: string; what: string; full: string; at: string | null };
  const rows = (items: Row[], unit = "곳") => (
    <ul className={styles.fix_rows}>
      {items.slice(0, 10).map((item, index) => (
        <li key={index}>
          <span className={styles.fix_where}>{item.where || "-"}</span>
          {/* 한 칸에 고칠 곳이 여럿이면 한 줄에 하나씩 (2026-12-09 담당자 요청: '고칠 곳 2'인데 쉼표로 이은 한 줄이라 몇 곳인지 헷갈림) */}
          <strong className={styles.fix_what}>
            {item.what.includes("\n") ? item.what.split("\n").map((line, at) => <span key={at} className={styles.fix_line}>{line}</span>) : item.what}
          </strong>
          <span className={styles.fix_go}>{go(item.at)}</span>
        </li>
      ))}
      {items.length > 10 && <li className={styles.fix_more}>… 외 {items.length - 10}{unit}</li>}
    </ul>
  );
  // 내가 고친 것은 값이든 낱말이든 한 구역·한 모양으로 (2026-12-09 담당자 요청: 표기를 통일해야 이해하기 쉽다). 한 칸 = 한 줄 묶음
  const edit_rows = [...mine_rows, ...word_rows.map((row) => ({ at: row.at, line: row.line, lines: row.words.map(flip_fix) }))].reduce<{ at: string; line: string; lines: string[] }[]>((out, row) => {
    const same = out.find((item) => item.at === row.at);
    if (same) same.lines.push(...row.lines);
    else out.push({ at: row.at, line: row.line, lines: [...row.lines] });
    return out;
  }, []);
  const mine_group =
    edit_rows.length > 0 ? (
      // 읽는 법 줄은 두지 않는다('chimique → chimiq4ue'만으로 읽힘). 자리 이름은 잘리지 않게 길게 (2026-12-09 담당자 요청)
      <span className={styles.source_amber} data-mine="">
        <b>내가 고친 곳 — 실수인지 확인</b>
        {rows(edit_rows.map((row) => ({ where: place_of(blocks, row.at, row.line, 60), what: row.lines.join("\n"), full: row.line, at: row.at })), "칸")}
      </span>
    ) : null;
  // 같은 시험 줄에 고칠 칸이 둘 이상이면 어느 칸인지 열 이름을 붙인다 ('Moisture · Result')
  const row_of = (at: string | null) => (at ? at.split(":").slice(0, 2).join(":") : "");
  const column_of = (at: string | null) => {
    if (!at) return "";
    const [id, , col] = at.split(":");
    const block = blocks.find((entry) => entry.id === id);
    const head = block?.kind === "table" && col !== undefined ? block.rows[0]?.cells[Number(col)] : undefined;
    return head ? short_text((head.target.trim() || head.source.trim()), 14) : "";
  };
  const fix_rows = (items: FixItem[]) =>
    rows(
      items.map((item) => {
        const shared = item.at !== null && items.filter((other) => row_of(other.at) === row_of(item.at)).length > 1;
        const column = shared ? column_of(item.at) : "";
        return { where: place_of(blocks, item.at, item.line) + (column ? ` · ${column}` : ""), what: item.text, full: item.line, at: item.at };
      }),
    );
  // '고칠 곳'에 이미 값으로 나온 칸은 아래 구역(다른 칸에 들어간 값 등)에서 다시 보이지 않는다:
  // 같은 칸이 여러 구역에 되풀이되면 무엇을 고칠지 알기 어렵다 (2026-12-09 담당자 요청)
  const fixed_at = [...all_items.flatMap((item) => (item.at ? [item.at] : [])), ...mine_rows.map((row) => row.at)];
  const covered = (at: string | null) => at !== null && fixed_at.some((fixed) => fixed === at || fixed.startsWith(`${at}:`) || at.startsWith(`${fixed}:`));
  const column_rest = check.column_mismatch.filter((item) => !covered(item.at ?? locate(blocks, "", "target", item.target)));
  const column_unsure_rest = check.column_unsure.filter((item) => !covered(item.at ?? locate(blocks, "", "target", item.target)));
  // 낱말 목록으로 읽은 것이 원문과 다름(판정 낱말·낱말 비교 표현·시험명과 결과의 짝): 주황 한 구역. 칸에 붙은 것은 칸 표시(checks)에서,
  // 칸을 짚지 못한 것만 원본 대조 결과에서 가져온다 (2026-12-09 담당자 요청: 빨강은 글자가 다른 것만)
  const soft_cells = [...checks.entries()].filter(([, issues]) => issues.some((issue) => issue.soft)).map(([at, issues]) => ({ at: at as string | null, line: text_at(blocks, at, "source"), lines: soft_lines(issues) }));
  const soft_loose = [
    ...check.soft_fixes.filter((fix) => !fix.at).map((fix) => ({ at: null as string | null, line: fix.line, lines: [fix.text] })),
    ...check.pair_mismatch.filter((item) => !(item.at ?? locate(blocks, "", "target", item.target))).map((item) => ({ at: null as string | null, line: item.target, lines: ["다른 시험 줄에 붙은 결과"] })),
  ];
  const soft_all = [...soft_cells, ...soft_loose];
  const soft_total = soft_all.reduce((sum, row) => sum + row.lines.length, 0);
  const ai_rest = check.ai_source.filter((item) => !covered(item.at ?? locate(blocks, item.value, "source", item.line) ?? locate(blocks, "", "source", item.line)));
  const value_rows = (items: SourceItem[], side: "source" | "target") =>
    rows(
      items.map((item) => {
        const at = item.at ?? locate(blocks, item.value, side, item.line) ?? locate(blocks, "", side, item.line);
        return { where: place_of(blocks, at, item.line), what: item.value, full: item.line, at };
      }),
      "개",
    );
  const pair_rows = (items: PairIssue[]) =>
    rows(
      items.map((item) => {
        // 같은 내용의 줄이 여럿이면 글자로 찾을 때 첫 줄로 가므로, 대조에서 정한 실제 줄(at)을 먼저 쓴다
        const at = item.at ?? locate(blocks, "", "target", item.target);
        return { where: place_of(blocks, at, item.source), what: item.target, full: `원문: ${item.source}\n번역: ${item.target}`, at };
      }),
      "개",
    );
  // 원본 일부 쪽의 결과표가 그림이라 글자로 읽지 못했으면: 그 쪽은 자동 대조에서 빠진다. 짧게 쓰고 자세한 뜻은 마우스를 올리면 보인다
  // ([AI 번역]은 이런 원본이면 자동으로 원본 파일을 AI에게 보낸다 — 별도 '원본 PDF로 다시 번역' 버튼은 겹쳐서 뺐다)
  // 2026-12-08 담당자 요청: 전체가 이미지인 원본(회색 '이미지 원본: …')과 같게 회색 한 줄로 통일. 주황 '직접 확인' 수에는 세지 않는다
  // (주황은 프로그램이 칸을 보고 확인이 필요하다고 짚은 곳만, 회색은 자동 대조 범위 밖이라 직접 보는 곳)
  const pages = missing_pages ?? [];
  // 초록 '모두 일치'·빨강·주황 어느 줄과도 함께 보인다 (초록만 보고 이 쪽을 놓치지 않게)
  const pages_scope = pages.length ? (
    <span className={styles.check_scope}>
      {pages.join("·")}쪽 이미지: 숫자·결과는 원본과 직접 대조
    </span>
  ) : null;
  // 판정 낱말을 대조하지 못하는 언어(폴란드어 등): 판정은 자동 대조 범위 밖이라는 것을 회색 한 줄로 알린다.
  // 2026-12-09 담당자 요청: 주황 '직접 확인 1'로 세면 문제가 있는 것처럼 보여, 이미지 원본 안내와 같게 회색으로 (주황 수에 세지 않음)
  // 낱말 기준 표시를 끈 동안(word_checks_enabled = false)은 모든 언어에서 판정을 자동 대조하지 않으므로 언어별 안내는 띄우지 않는다 (ⓘ 설명에 적음)
  const lang_scope = word_checks_enabled && unjudged_langs.length ? (
    <span
      className={styles.check_scope}
    >
      {unjudged_langs.join("·")}: 판정(음성·적합 등)은 원본과 직접 대조
    </span>
  ) : null;
  const partial =
    pages_scope || lang_scope ? (
      <>
        {pages_scope}
        {lang_scope}
      </>
    ) : null;
  // 쪽이 통째로 빠짐: AI가 원본 PDF의 그 쪽을 번역하지 않았다 (성적서가 아닌 쪽을 건너뛰는 일이 있음, 2026-12-09). 글자 원본·그림 원본 모두에서 보인다
  const no_pages_section = no_pages.length > 0 && (
        <span data-no-pages="">
          <b>번역본에 없는 쪽 — 원본의 그 쪽과 비교해 확인</b>
          <small className={styles.fix_hint}>AI가 이 쪽을 건너뛰었을 가능성 · 글자가 있는 쪽이면 [AI 번역] 다시 하기 또는 넣을 자리의 윗칸을 누르고 [＋]로 직접 추가</small>
          <ul className={styles.fix_rows}>
            <li>
              <strong className={styles.fix_what} style={{ gridColumn: "1 / -1" }}>{no_pages.map((page) => `${page}쪽`).join(", ")}</strong>
            </li>
          </ul>
        </span>
  );
  // 낱말로 읽은 판정·비교 표현이 원문과 다르게 읽힌 것도 '판정 확인' 구역 하나에 함께 보인다 (2026-12-09 담당자 요청: 구역이 따로라 화면이 복잡했음)
  const judge_title = "판정 확인 — 원문과 같은지 읽어 보기";
  const soft_rows = soft_all.map((row) => ({ where: place_of(blocks, row.at, row.line), what: row.lines.join("\n"), full: row.line, at: row.at }));
  if (!check.available) {
    // 원본 글자를 읽지 못한 원본(그림·스캔 PDF): 원본 파일과는 비교하지 못하므로 칸 [자세히]의 고칠 곳·직접 확인을 모아
    // 글자 원본과 같은 모양('고칠 곳 N [자세히]' → 칸마다 한 줄 + [바로 가기])으로 보인다
    const cell_red = cell_rows.reduce((sum, row) => sum + row.diff.length, 0) + no_pages.length;
    const cell_amber = check_cells.reduce((sum, cell) => sum + cell.count, 0) + word_total + mine_total + soft_total;
    // 원본 파일과 비교하지 못했다는 것을 회색 한 줄로 늘 알린다: 표시가 없으면 '문제 없음'으로 오해할 수 있어서 (빨강·주황이 아니라 오류로 보이지 않게)
    const scope = (
      <span className={styles.check_scope}>
        이미지 원본: 숫자·결과는 원본과 직접 대조
      </span>
    );
    if (!cell_red && !cell_amber)
      return (
        <>
          {scope}
          {lang_scope}
        </>
      );
    const red_rows = cell_rows.filter((row) => row.diff.length > 0);
    return (
      <span className={styles.source_check}>
        {/* 표시 줄: '고칠 곳 N · 직접 확인 N [자세히]' 바로 옆에 회색 범위 안내 (자리가 모자라면 아랫줄로) */}
        <span className={styles.source_head}>
        <button type="button" className={styles.issue_text} data-tone={cell_red ? undefined : "amber"} aria-expanded={open} onClick={() => set_open((value) => !value)}>
          {cell_red > 0 && <span className={styles.check_bad}>불일치 {cell_red}</span>}
          {cell_red > 0 && cell_amber > 0 && " · "}
          {cell_amber > 0 && <span className={styles.check_warn}>직접 확인 {cell_amber}</span>}{" "}
          <span className={styles.issue_more}>{open ? "접기" : "자세히"}</span>
        </button>
        {scope}
        {lang_scope}
        </span>
        {open && (
          <span className={styles.source_detail}>
            {no_pages_section}
            {red_rows.length > 0 && (
              <span>
                <b>불일치</b>
                {rows(red_rows.map((row) => ({ where: place_of(blocks, row.at, row.line), what: row.diff.join("\n"), full: row.line, at: row.at })))}
              </span>
            )}
            {mine_group}
            {/* 직접 확인: 같은 이유의 칸은 이유를 제목으로 한 번만 쓰고, 아래에는 칸 이름과 [바로 가기]만 (2026-12-09 담당자 요청) */}
            {[...new Set([...check_cells.map((cell) => cell.what.join(", ")), ...(soft_rows.length ? [judge_title] : [])])].map((what) => {
              const with_soft = what === judge_title ? soft_rows : [];
              const cells = check_cells.filter((cell) => cell.what.join(", ") === what && !with_soft.some((row) => row.at === cell.at));
              return (
                <span key={what} className={styles.source_amber} data-soft={with_soft.length ? "" : undefined}>
                  <b>{what}</b>
                  {rows([...with_soft, ...cells.map((cell) => ({ where: place_of(blocks, cell.at, cell.line), what: "", full: cell.line, at: cell.at }))], "칸")}
                </span>
              );
            })}
          </span>
        )}
      </span>
    );
  }
  // 원본 대조로 걸린 값(core)과, 그 밖의 고칠 곳(바뀐 낱말 등)을 모두 '고칠 곳'으로 센다
  const core_red = file_red + word_count + check.ai_source.length;
  const unverified = check.pair_unverified.length;
  // 원본 파일에만 있는 줄: 그 시험 줄이 이미 '고칠 곳'에 값으로 나왔으면 다시 보이지 않는다
  // (값이 틀려 줄을 못 찾은 것이라 고치면 함께 사라진다. 같은 줄이 빨강·주황에 두 번 나와 헷갈렸음, 2026-12-09 담당자 요청)
  const fixed_names = new Set(
    fixed_at.flatMap((at) => {
      const [id, row] = at.split(":");
      const block = blocks.find((entry) => entry.id === id);
      const name = block?.kind === "table" && row !== undefined ? block.rows[Number(row)]?.cells.find((cell) => cell.source.trim())?.source.trim() : undefined;
      return name ? [name] : [];
    }),
  );
  const lost_lines = check.missing_lines.filter((line) => !fixed_names.has(line.split(" | ")[0].trim()));
  // 빠진 줄은 값이 있든(lost_rows) 글만 있든(lost_lines) 빨강 '번역본에 빠진 줄' 한 구역: 이용자에게는 같은 일이고 AI가 줄을 건너뛴 오류 (2026-12-09 담당자 요청)
  const lost_all = [...check.lost_rows, ...lost_lines];
  const lost = lost_lines.length;
  const red = core_red + added + lost + no_pages.length;
  const manual = check.result_unverified.length;
  const unread = split.places.length;
  // 판정 직접 확인(result_unverified)을 이유별로 묶는다. 이유와 보여 줄 글은 그 자리 칸의 '직접 확인'(pair_check)에서 찾는다
  // 판정 직접 확인(시험명·부정 표현·판정 여럿)은 한 구역으로 묶는다 (2026-12-09 담당자 요청)
  const manual_kind = { title: judge_title, help: "오류 표시가 아닙니다. 프로그램이 판정(검출·음성·적합 등)이 원문과 같은지 가리지 못한 칸입니다. 번역문의 뜻은 [한국어 뜻]로 볼 수 있고, 원문과 같으면 칸의 [자세히]에서 [이 경고 무시]를 누르세요." };
  // 칸을 짚지 못한 행은 첫 칸(시험명, 왼쪽 '어디'에 이미 보임)을 빼고 나머지 칸만
  const rest_of = (line: string) => (line.includes(" | ") ? line.split(" | ").slice(1).join(" | ") : line);
  const manual_groups = [
    {
      ...manual_kind,
      items: check.result_unverified.flatMap((item) => {
        const at = item.at ?? locate(blocks, "", "target", item.target);
        // 그 자리(칸 또는 그 행의 칸) 가운데 판정 직접 확인이 걸린 칸
        const hit = at ? [...checks.entries()].find(([key, issues]) => (key === at || key.startsWith(`${at}:`)) && issues.some((issue) => issue.kind === "pair_check")) : undefined;
        const [id, r, c] = (hit?.[0] ?? "").split(":");
        const block = blocks.find((entry) => entry.id === id);
        const text = block?.kind === "table" ? block.rows[Number(r)]?.cells[Number(c)]?.target : block && block.kind !== "signature" ? block.target : undefined;
        return [{ where: place_of(blocks, at, item.source), what: short_text(text?.trim() || rest_of(item.target), 60), full: `원문: ${item.source}
번역: ${item.target}`, at: hit?.[0] ?? at }];
      }),
    },
  ]
    // 다르게 읽힌 곳(읽은 차이가 붙은 줄)을 먼저, 같은 칸의 판정 확인 줄은 겹치지 않게 뺀다
    .map((group) => ({ ...group, items: [...soft_rows, ...group.items.filter((item) => !soft_rows.some((row) => row.at !== null && row.at === item.at))] }))
    .filter((group) => group.items.length > 0);
  const empty = empty_cells.length;
  const cleared = cleared_cells.filter((cell) => !split.places.includes(cell.at));
  const amber = unverified + manual + unread + cleared.length + empty + word_total + mine_total + soft_total + column_unsure_rest.length;
  // AI가 못 읽은 곳 한 줄 = 한 칸: [어디] [채울 값(원본 대조의 빠진 값), 없으면 원본을 보고 적기] [바로 가기]
  const unread_rows = rows(
    split.places.map((at) => {
      const line = split.unread_fixes.find((fix) => fix.at === at)?.line ?? "";
      const fill = join_adjacent_fixes(split.unread_fixes.filter((fix) => fix.at === at).map((fix) => fix.text), line);
      return { where: place_of(blocks, at, line), what: fill.length ? `채울 값 ${fill.join(", ")}` : "", full: line, at };
    }),
  );
  if (!red && !amber) {
    // 원본 대조는 숫자·판정 같은 값만 본다. 같은 줄에 다른 경고(처음 번역과 다름 등)가 있으면 '모두 일치'(초록)가 '문제 없음'으로 읽혀
    // 헷갈리므로, 그때는 대조한 범위만 회색으로 알린다
    if (other_issues > 0) {
      return (
        <>
          <span className={styles.check_scope}>숫자·결과(검출·적합 등)는 원본과 일치</span>
          {partial}
        </>
      );
    }
    return (
      <>
        <span className={styles.check_ok}>모두 일치</span>
        {partial}
      </>
    );
  }
  return (
    <span className={styles.source_check}>
      <span className={styles.source_head}>
      <button type="button" className={styles.issue_text} data-tone={red ? undefined : "amber"} aria-expanded={open} onClick={() => set_open((value) => !value)}>
        {/* 한 줄에 묶여도 문구마다 제 색: 빨강은 '원문과 다른 곳'만, 나머지는 주황 */}
        {[
          // 빨강은 '고칠 곳' 하나 (원문과 다른 값 + 처음 번역에서 바뀐 낱말). 칸 아래 '고칠 곳 N'과 같은 말
          red ? { text: `불일치 ${file_red + word_count + added + lost + no_pages.length + (file_red ? 0 : check.ai_source.length)}`, red: true } : null,
          // 주황은 '직접 확인' 하나 (AI가 못 읽음·판정·빈 칸·그림 쪽). 무엇을 볼지는 [자세히]에 이유별로
          amber ? { text: `직접 확인 ${amber}`, red: false } : null,
        ]
          .filter((part): part is { text: string; red: boolean } => part !== null)
          .map((part, index) => (
            <span key={part.text}>
              {index > 0 && " · "}
              <span className={part.red ? styles.check_bad : styles.check_warn}>{part.text}</span>
            </span>
          ))}{" "}
        <span className={styles.issue_more}>{open ? "접기" : "자세히"}</span>
      </button>
      {/* 원본 대조 값은 맞고 바뀐 낱말만 있을 때 붙이던 회색 '숫자·결과(검출·적합 등)는 원본과 일치'는 뺐다(2026-12-04 담당자 요청):
          '고칠 곳 N'과 함께 보이면 줄이 둘이라 복잡하고, 무엇을 고칠지는 [자세히]에 나온다 */}
      {partial}
      </span>
      {open && (
        <span className={styles.source_detail}>
          {all_items.length > 0 && (
            // 읽는 법 줄은 두지 않는다 (2026-12-11 담당자 요청 — 'a → b'만으로 읽힘, 내가 고친 곳과 같게). 설명은 마우스를 올리면
            <span>
              <b>불일치</b>
              {fix_rows(all_items)}
            </span>
          )}
          {no_pages_section}
          {/* 줄이 번역본에서 통째로 빠짐: 갈 칸이 없어 '(빠짐) → 값' 대신 줄을 그대로 보여 준다 (2026-12-09 담당자 요청) */}
          {lost_all.length > 0 && (
            <span>
              <b>{on_insert ? "번역본에 빠진 줄 — [줄 넣기]를 누르고 번역을 적으세요" : "번역본에 빠진 줄 — 줄을 새로 넣으세요"}</b>
              <ul className={styles.fix_rows}>
                {lost_all.slice(0, 10).map((line) => (
                  <li key={line}>
                    <strong className={styles.fix_what} style={{ gridColumn: on_insert ? "1 / 3" : "1 / -1" }}>{line}</strong>
                    {on_insert && (
                      <span className={styles.fix_go}>
                        <button type="button" className={styles.jump_link} onClick={() => on_insert(line)}>
                          줄 넣기
                        </button>
                      </span>
                    )}
                  </li>
                ))}
                {lost_all.length > 10 && <li className={styles.fix_more}>… 외 {lost_all.length - 10}줄</li>}
              </ul>
            </span>
          )}
          {column_rest.length > 0 && (
            <span>
              <b>다른 칸에 들어간 값</b>
              {pair_rows(column_rest)}
            </span>
          )}
          {ai_rest.length > 0 && (
            <span>
              <b>AI가 적은 원문이 원본 파일과 다른 값 — 원본 파일을 보고 확인</b>
              {value_rows(ai_rest, "source")}
            </span>
          )}
          {/* 빨강(고칠 곳) 묶음을 먼저, 주황(직접 확인) 묶음을 그 아래에 */}
          {unread + cleared.length > 0 && (
            <span className={styles.source_amber}>
              <b>AI가 못 읽음 — 원본을 보고 값 채우기</b>
              {unread_rows}
              {cleared.length > 0 && rows(cleared.map((cell) => ({ where: place_of(blocks, cell.at, cell.line), what: "[원문 확인 필요]만 지움", full: cell.line, at: cell.at })), "칸")}
            </span>
          )}
          {/* 판정 직접 확인: 이유(시험명·부정 범위·판정 짝)마다 묶고, 제목에 무엇을 볼지, 줄에는 그 칸의 번역 글만 (2026-12-09 담당자 요청 —
              전에는 '판정' 제목 아래 그 행 전체 번역을 ' | '로 이어 보여, 어디의 무엇을 보라는 것인지 알기 어려웠음) */}
          {manual_groups.map((group) => (
            <span key={group.title} className={styles.source_amber} data-soft={soft_rows.length ? "" : undefined}>
              <b>{group.title}</b>
              {rows(group.items, "개")}
            </span>
          ))}
          {mine_group}
          {column_unsure_rest.length > 0 && (
            <span className={styles.source_amber}>
              <b>{column_unsure_title}</b>
              {pair_rows(column_unsure_rest)}
            </span>
          )}
          {unverified > 0 && (
            <span className={styles.source_amber}>
              <b>시험명 — 결과로 옮기지 않았는지 확인</b>
              {pair_rows(check.pair_unverified)}
            </span>
          )}
          {empty > 0 && (
            <span className={styles.source_amber}>
              <b>번역이 빈 칸 — 번역을 적어 넣기</b>
              {rows(empty_cells.map((cell) => ({ where: place_of(blocks, cell.at, cell.line), what: "", full: cell.line, at: cell.at })), "칸")}
            </span>
          )}
        </span>
      )}
    </span>
  );
}

export function TranslationPane({
  blocks: stored_blocks,
  source_text,
  missing_pages,
  unconfirmed_pages,
  strict_columns,
  unjudged_langs,
  on_output_fix,
  on_change: on_stored_change,
  header,
  bar,
  empty,
  working,
  target_lang,
  can_undo = false,
  on_undo,
  total_pages,
}: {
  /** 원본 파일의 쪽수 (번역본에 없는 쪽을 찾는 데 쓴다) */
  total_pages?: number | null;
  blocks: DocBlock[];
  /** 업로드한 원본에서 읽어 낸 글자 (원문 기준 대조에 쓴다) */
  source_text: string | null;
  missing_pages?: number[];
  /** 원본의 확인 필요 쪽 중 담당자가 아직 대조 확인하지 않은 쪽 */
  unconfirmed_pages?: number[];
  /** 원문 칸 구조가 확실한 원본(CSV·엑셀·Word)인지 — 칸 수가 달라도 같은 칸끼리 비교 */
  strict_columns?: boolean;
  /** 판정 낱말을 자동 대조하지 못하는 원본·번역 언어 이름 */
  unjudged_langs?: string[];
  /** 미리보기가 계산한 '출력에만 쓰는 그림 자리' (문서는 그대로) */
  on_output_fix?: (fix: ImageFix) => void;
  /** merge: 같은 칸 글을 이어 치는 것처럼 되돌리기 한 번에 묶을 변경의 이름 (글 칸 id 등). 없으면 변경마다 되돌리기 한 단계 */
  on_change: (blocks: DocBlock[], merge?: string) => void;
  header: ReactNode;
  /** 문서 전체 되돌리기 (Ctrl+Z와 같음 — 펜 도구 줄의 되돌리기 버튼도 이것) */
  can_undo?: boolean;
  on_undo?: () => void;
  /** 머리줄 아래 작업 줄 (사용 국가 · 임시 저장 · 검수 완료 · 내보내기) */
  bar?: ReactNode;
  empty: ReactNode;
  /** AI 번역 중 안내: 번역본이 없으면 빈 칸 안내 대신, 있으면 지금 번역문 위에 겹쳐 가운데에 */
  working?: ReactNode;
  /** 번역 언어 (서명 칸 글을 그 언어로) */
  target_lang: string;
}) {
  // 2026-12-13 담당자 결정: 문서 화면의 위치 조정(띄어쓰기·줄 나눔)은 번역문 검수 화면에 보이지 않는다.
  // 이 칸의 검수 화면·검사·단추의 점은 모두 '글자만 있는 글'(plain_view)을 보고, 문서 화면(PrintPreview)만 저장된 글(위치를 입힌 글)을 본다.
  // 검수 화면에서 고친 것은 with_layout이 저장할 문서로 되돌린다 (손대지 않은 칸의 위치 조정은 그대로, 글자를 고친 칸은 다시 입힘)
  const blocks = useMemo(() => plain_view(stored_blocks), [stored_blocks]);
  const stored_now = useRef(stored_blocks);
  useEffect(() => {
    stored_now.current = stored_blocks;
  }, [stored_blocks]);
  const on_change = useCallback((next: DocBlock[], merge?: string) => on_stored_change(with_layout(stored_now.current, next), merge), [on_stored_change]);
  const zoom = useZoom();
  // 칸 폭에 맞춘 배율 (2026-12-10 담당자: 사이드바를 접으면 원본은 칸 폭만큼 커지는데 번역본 글자는 그대로였음).
  // 원본(칸 폭에 맞춰 그림)처럼 번역본도 칸 폭에 비례해 커지고 작아진다. 기준 폭 596px = 100%. 크게 보기에서는 쓰지 않는다
  const [pane_el, set_pane_el] = useState<Element | null>(null);
  const doc_ref = useCallback((node: HTMLDivElement | null) => set_pane_el(node?.closest("section") ?? null), []);
  // 번역문은 칸 폭을 채우는 보통 글자 크기 (2026-12-11 담당자 요청 — A4 종이 모양은 너무 작아 고치고 대조하기 어려워 되돌림. 정확한 쪽 모양은 [문서 미리보기])
  const doc_zoom = zoom.zoom;
  // 원문 줄은 처음에 꺼 둔다 (2026-12-12 담당자 요청 — 번역하면 번역문만 먼저 보이게. 대조할 때 [원문]을 켬)
  const [show_source, set_show_source] = useState(false);
  // 문서 미리보기(내려받을 PDF 모양)가 첫 화면 (2026-12-13 담당자 결정 — 번역하면 미리보기가 먼저 뜨고 거기서는 자리만 옮긴다.
  // 글·대조·쪽 나누기·펜은 머리줄 [번역문 수정]의 편집 화면에서). 번역본이 새로 생기면(빈 칸 → 번역본) 다시 미리보기부터
  const [preview, set_preview] = useState(true);
  const [had_blocks, set_had_blocks] = useState(blocks.length > 0);
  if (had_blocks !== blocks.length > 0) {
    set_had_blocks(blocks.length > 0);
    if (blocks.length > 0) set_preview(true);
  }
  // 미리보기에서 [바로 가기]·줄 두 번 누르기: 편집 화면으로 바꾼 뒤 그 칸으로 (편집 화면이 그려질 틈을 준다)
  const open_in_edit = useCallback((key: string) => {
    set_preview(false);
    window.setTimeout(() => jump_to(key), 120);
  }, []);
  useEffect(() => {
    if (!preview) return;
    const on_jump = (event: Event) => {
      const key = (event as CustomEvent<string>).detail;
      if (typeof key === "string" && key) open_in_edit(key);
    };
    document.addEventListener(jump_missed, on_jump);
    return () => document.removeEventListener(jump_missed, on_jump);
  }, [preview, open_in_edit]);
  // [한국어 뜻 표시] (2026-12-08 담당자 요청): 번역문 아래에 한국어 뜻(AI, 참고용). 번역본·내보낸 파일에는 넣지 않는다
  // 번역 언어가 한국어가 아니면 원본이 한국어여도 보인다 (2026-12-12 담당자 요청 — 한국어 원본을 영어로 옮긴 번역본에서 체크가 없었음)
  const gloss_ok = target_lang !== "ko";
  const [show_gloss, set_show_gloss] = useState(false);
  // 크게 보기에서도 [한국어 뜻]을 켜고 끌 수 있다 (2026-12-12 담당자 요청 — 12-08에는 크게 보기에서 숨겼으나 볼 단추가 없어 불편)
  const gloss_on = gloss_ok && show_gloss;
  const [gloss, set_gloss] = useState<GlossMap>({});
  const [gloss_busy, set_gloss_busy] = useState(false);
  const [gloss_error, set_gloss_error] = useState("");
  const gloss_abort = useRef<AbortController | null>(null);
  useEffect(() => () => gloss_abort.current?.abort(), []);
  const gloss_texts = useMemo(() => {
    const out = new Set<string>();
    for (const block of blocks) {
      const texts = block.kind === "table" ? block.rows.flatMap((row) => row.cells.map((cell) => cell.target)) : [block.kind === "signature" ? signature_text(block.target, target_lang) : block.target];
      for (const text of texts) if (needs_gloss(text)) out.add(text.trim());
    }
    return [...out];
  }, [blocks, target_lang]);
  const gloss_missing = gloss_texts.filter((text) => gloss[gloss_key_of(target_lang, text)] === undefined);
  /** 뜻이 없는 번역문만 AI에 묻는다 (한 번에 너무 많으면 나눠서) */
  async function make_gloss(known: GlossMap) {
    const todo = gloss_texts.filter((text) => known[gloss_key_of(target_lang, text)] === undefined);
    const lang = target_lang;
    if (!todo.length) return;
    gloss_abort.current?.abort();
    const controller = new AbortController();
    gloss_abort.current = controller;
    set_gloss_busy(true);
    set_gloss_error("");
    let current = known;
    try {
      for (let start = 0; start < todo.length; ) {
        const chunk: string[] = [];
        let chars = 0;
        while (start < todo.length && chunk.length < 300 && chars + todo[start].length <= 60_000) {
          chars += todo[start].length;
          chunk.push(todo[start++]);
        }
        if (!chunk.length) chunk.push(todo[start++].slice(0, 60_000));
        const korean = await fetch_gloss(chunk, lang, controller.signal);
        const added: GlossMap = {};
        chunk.forEach((text, index) => {
          if (korean[index]) added[gloss_key_of(lang, text)] = korean[index];
        });
        current = save_gloss(current, added);
        set_gloss(current);
      }
    } catch (failure) {
      if (!controller.signal.aborted) set_gloss_error(failure instanceof Error ? failure.message : "한국어 뜻을 받지 못했습니다.");
    } finally {
      if (gloss_abort.current === controller) {
        gloss_abort.current = null;
        set_gloss_busy(false);
      }
    }
  }
  function toggle_gloss(on: boolean) {
    set_show_gloss(on);
    if (!on) return;
    const known = load_gloss();
    set_gloss(known);
    void make_gloss(known);
  }
  /** 번역문 아래 한국어 뜻 한 줄 (뜻이 필요 없는 숫자·코드 칸은 비움) */
  // '이름<탭>값' 줄 묶음의 값 자리 (2026-12-10 담당자 요청 — 원본처럼 값이 한 열로). 원문·한국어 뜻 줄(글자 0.86배)도 같은 자리에 맞춘다
  const tab_stops = useMemo(() => {
    const family = typeof document === "undefined" ? "Pretendard" : getComputedStyle(document.body).fontFamily;
    return label_tab_stops(blocks, family, (block) => {
      if (block.kind === "table") return [];
      const korean = gloss_on ? gloss[gloss_key_of(target_lang, block.target)] : undefined;
      return [...(show_source ? [{ text: block.source, scale: hint_scale }] : []), ...(korean ? [{ text: tidy_label_gap(korean), scale: hint_scale }] : [])];
    });
  }, [blocks, gloss, gloss_on, show_source, target_lang]);
  // 원본 글 굵기·크기 (AI가 원본을 보고 알려 준 것, 2026-12-10 담당자 요청). '이름만 굵게'는 EditText의 bold_head로 이름 글자에 테두리를 덧그려 보인다
  const look_style = (block: DocBlock): CSSProperties => {
    if (block.kind === "table") return {};
    // 원본 줄 정렬·글자 크기(pt, 2026-12-10 담당자 요청): 종이 본문 9.5pt에 대한 비율로 (확대·축소해도 같은 비율)
    const align = text_align_of(block);
    const pt = font_pt_of(block);
    return { ...(shown_bold(block) === "all" ? { fontWeight: 700 } : {}), ...(pt ? { fontSize: `${Math.round((pt / body_pt) * 1000) / 1000}em` } : block.size ? { fontSize: `${text_size_scale[block.size]}em` } : {}), ...(align ? { textAlign: align } : {}) };
  };
  // 자리는 본문 글자 크기 기준: 번역 줄은 자기 글자 크기(원본 크기를 옮긴 줄은 본문과 다름), 원문·한국어 뜻 줄은 0.86배로 나눠 같은 자리에 맞춘다
  const tab_style = (id: string, hint = false): CSSProperties | undefined => {
    const stop = tab_stops.get(id);
    const block = hint ? undefined : blocks.find((item) => item.id === id);
    return stop ? { tabSize: `${Math.round((hint ? stop / hint_scale : stop / (block ? text_scale_of(block) : 1)) * 1000) / 1000}em` } : undefined;
  };
  const gloss_line = (text: string, id?: string) => {
    if (!gloss_on || !text.trim()) return null;
    // 숫자·기호뿐인 칸(≤ 5.0 %)은 뜻이 같으므로 AI에 묻지 않고 같은 글을 그대로 (2026-12-10 담당자 요청 — 'mg KOH/g' 칸은 뜻 줄이 있고 '%' 칸만 비어 들쭉날쭉했음)
    if (!needs_gloss(text)) return <div className={styles.gloss_hint}>{text.trim()}</div>;
    const korean = gloss[gloss_key_of(target_lang, text)];
    if (korean !== undefined) return <div className={styles.gloss_hint} style={id ? tab_style(id, true) : undefined}>{id && tab_stops.has(id) ? tidy_label_gap(korean) : korean}</div>;
    if (gloss_busy) return null;
    return <div className={`${styles.gloss_hint} ${styles.gloss_missing}`}>한국어 뜻 없음 (고친 글은 위 [한국어 뜻 만들기])</div>;
  };
  // 판정 낱말을 읽지 못하는 언어(폴란드어 등)면 판정 낱말은 대조하지 않는다 (맞는 번역에 빨강이 뜨지 않게)
  const no_judge = (unjudged_langs?.length ?? 0) > 0;
  const source_check = useMemo(
    () => without_judgement_words(no_judge, () => check_against_source(source_text, blocks, Boolean(missing_pages?.length), strict_columns)),
    [source_text, blocks, missing_pages, strict_columns, no_judge],
  );
  // 칸 경고 + 원본 전체 대조에서만 걸린 '판정 직접 확인'(한 칸에 판정이 여럿 — 판정 짝)도 그 칸 아래에 띄운다
  // (2026-12-09 담당자 요청: 위 [바로 가기]로 간 칸에 아무 표시가 없어, 무엇을 보라는 것인지 알 수 없었음)
  // 처음 번역(없으면 번역본을 열 때의 글)으로 되돌린 문서: 지금 걸린 값 경고가 AI가 처음부터 틀린 것인지, 내가 고쳐서 생긴 것인지 가린다
  const first_blocks = useMemo(() => first_version(blocks), [blocks]);
  const first_checks = useMemo(() => without_judgement_words(no_judge, () => verify_blocks(first_blocks, target_lang)), [first_blocks, target_lang, no_judge]);
  const first_source = useMemo(
    () => (source_check.available ? without_judgement_words(no_judge, () => check_against_source(source_text, first_blocks, Boolean(missing_pages?.length), strict_columns)) : null),
    [source_check.available, source_text, first_blocks, missing_pages, strict_columns, no_judge],
  );
  const base_checks = useMemo(() => {
    // 처음 번역에서는 같은 종류의 경고가 없었고 그 칸의 글이 바뀌었으면 '내가 고친 것'(mine). 처음 번역부터 원본 파일과 달랐던 칸은 AI가 틀린 것
    const out = mark_my_edits(without_judgement_words(no_judge, () => verify_blocks(blocks, target_lang)), blocks, first_blocks, first_checks, first_source);
    // 처음 번역에는 없던 '다르게 읽힌 판정·비교 표현'(soft)이 내가 고쳐서 생겼으면 따로 '직접 확인'으로 띄우지 않는다:
    // 그 칸은 이미 주황 '내가 고친 곳'(처음 → 지금)으로 뜨므로, 고친 것은 무엇이든 같은 모양으로 보인다 (2026-12-09 담당자 요청).
    // [이 변경 맞음]으로 고친 것을 확정하면(edited 경고가 없어지면) 다시 판정 확인으로 뜬다 — 판정이 뒤집힌 채 표시 없이 남지 않게
    const first_soft = new Set([
      ...[...first_checks.entries()].filter(([, issues]) => issues.some((issue) => issue.soft)).map(([at]) => at),
      ...(first_source ? [...first_source.soft_fixes.map((fix) => fix.at), ...first_source.pair_mismatch.map((item) => item.at)] : []),
    ]);
    const my_soft = (at: string) => !first_soft.has(at) && (out.get(at) ?? []).some((issue) => issue.kind === "edited") && text_at(blocks, at, "target") !== text_at(first_blocks, at, "target");
    for (const [at, issues] of out) if (issues.some((issue) => issue.soft) && my_soft(at)) out.set(at, issues.filter((issue) => !issue.soft));
    // 칸 수가 원본과 다른 행(주황): 그 칸의 '직접 확인'으로 붙인다. [이 경고 무시]하면 file_column_key가 칸에 적혀 원본 대조에서도 빠진다
    for (const item of source_check.column_unsure) {
      if (!item.at) continue;
      const list = out.get(item.at) ?? [];
      if (!list.some((issue) => issue.key === file_column_key)) out.set(item.at, [...list, { kind: "pair_check", message: item.target, key: file_column_key }]);
    }
    for (const item of source_check.result_unverified) {
      if (!item.at || ignored_at(blocks, item.at).includes(top_pair_key)) continue;
      const list = out.get(item.at) ?? [];
      if (!list.some((issue) => issue.kind === "pair_check")) out.set(item.at, [...list, { kind: "pair_check", message: "판정 짝 직접 확인", key: top_pair_key }]);
    }
    // 원본 파일 대조에서 낱말 목록으로 읽은 것이 다름(판정·낱말 비교 표현·시험명과 결과의 짝): 그 칸의 주황 '직접 확인'으로 붙인다.
    // 칸 검사가 이미 같은 종류를 알린 칸은 겹쳐 붙이지 않는다. 칸의 [이 경고 무시]로 숨길 수 있다
    const add_soft = (at: string | null | undefined, text: string) => {
      const key = `soft_file:${text}`;
      if (!at || my_soft(at)) return;
      // 칸 검사가 알린 같은 것을 [이 경고 무시]했으면(키: 'result:적합|부적합', 'pair:…') 원본 대조 쪽도 다시 붙이지 않는다
      const [from = "", to = ""] = text.split(" → ").map((part) => (part === "(빠짐)" || part === "(지우기)" ? "" : part));
      if (ignored_at(blocks, at).some((one) => one === key || one.endsWith(`:${to}|${from}`) || one.includes(text))) return;
      const list = out.get(at) ?? [];
      if (list.some((issue) => issue.soft && (!issue.key.startsWith("soft_file:") || issue.key === key))) return;
      out.set(at, [...list, { kind: "result", soft: true, message: text, key, fixes: [text] }]);
    };
    for (const fix of source_check.soft_fixes) add_soft(fix.at, fix.text);
    for (const item of source_check.pair_mismatch) add_soft(item.at ?? locate(blocks, "", "target", item.target), "다른 시험 줄에 붙은 결과");
    return out;
  }, [blocks, target_lang, source_check, no_judge, first_blocks, first_checks, first_source]);
  // 원본 파일 대조에 걸린 칸 가운데 내가 고쳐서 생긴 것 (처음 번역은 원본 파일과 같았고, 칸 검사에도 AI가 틀린 값이 없음)
  const mine_at = useMemo(() => my_edit_places(source_check, first_source, blocks, first_blocks, base_checks), [first_source, source_check, blocks, first_blocks, base_checks]);
  // 원본 파일 대조에서만 걸린 고칠 곳(칸 안에서는 작은 원문과 번역이 같아 칸 검사에 안 걸림: 옆 칸에 들어간 값·다른 시험 줄의 결과·
  // AI가 잘못 옮겨 적은 원문)도 그 칸 아래에 다른 고칠 곳과 같게 '고칠 곳 N [자세히]'로 알린다. 수는 맨 위 줄이 원본 대조로 센다 (칸 표시는 겹쳐 세지 않음)
  // (2026-12-09 담당자 요청: 맨 위 [자세히]에만 뜨면 어느 칸이 잘못됐는지 알 수 없음)
  const top_notes = useMemo(() => {
    const out = new Map<string, string[]>();
    if (!source_check.available) return out;
    // 한 칸에 한 가지만: 고칠 값('0.2 → 0.02')이 있으면 그것만, 없으면 이유(자리·시험 줄·작은 원문) 하나
    const fixes = new Map<string, string[]>();
    const labels = new Map<string, string>();
    for (const fix of split_unread(source_check, blocks).fixes) if (fix.at) fixes.set(fix.at, [...(fixes.get(fix.at) ?? []), fix.text]);
    const label = (at: string | null | undefined, text: string) => {
      if (at && !labels.has(at)) labels.set(at, text);
    };
    for (const item of source_check.column_mismatch) label(item.at ?? locate(blocks, "", "target", item.target), "다른 칸에 들어간 값");
    for (const item of source_check.ai_source) label(item.at ?? locate(blocks, item.value, "source", item.line) ?? locate(blocks, "", "source", item.line), "작은 원문이 원본과 다름");
    for (const [at, list] of fixes) out.set(at, join_adjacent_fixes(unique_fixes(list), text_at(blocks, at, "source"), text_at(blocks, at, "target")));
    for (const [at, text] of labels) if (!out.has(at)) out.set(at, [text]);
    // 칸 검사에서 이미 값 경고(고칠 곳·내가 고친 값)가 뜬 칸은 같은 일을 두 번 알리지 않는다
    for (const at of [...out.keys()]) {
      if ((base_checks.get(at) ?? []).some(is_value)) out.delete(at);
    }
    return out;
  }, [source_check, blocks, base_checks]);
  // 칸 표시에 더한다: 작은 원문부터 원본 파일과 다른 칸 (IssueNotes가 file_key로 알아보고 안내·버튼을 바꾼다)
  const checks = useMemo(() => {
    if (!top_notes.size) return base_checks;
    const out = new Map(base_checks);
    for (const [at, fixes] of top_notes) out.set(at, [...(out.get(at) ?? []), { kind: "number", message: `원본 파일과 다름 — ${fixes.join(", ")}`, key: file_key, fixes, mine: mine_at.has(at) || undefined }]);
    return out;
  }, [base_checks, top_notes, mine_at]);
  // 문서 화면의 [번역문 수정] 단추에 붙일 점 (2026-12-13 담당자 제안 — 문서 화면에서 대조 줄·색을 뺀 뒤 고칠 곳이 있는지 알 길이 없었음):
  // 표시가 있는 칸이 하나라도 있으면 점, 빨강(고칠 곳)이 하나라도 있으면 빨강, 주황(직접 확인·내가 고친 곳)뿐이면 주황. 수정 화면의 칸 색과 같은 판정
  const edit_alert = useMemo(() => {
    let tone: "red" | "amber" | null = null;
    for (const [, issues] of checks) {
      if (!issues.length) continue;
      if (issue_tone(issues) !== "amber") return "red" as const;
      tone = "amber";
    }
    return tone;
  }, [checks]);
  // 위 대조 줄 수: 칸 수가 아니라 칸 [자세히]의 고칠 곳 수를 더한다
  // '원문과 다른 곳 N' = 칸의 '원문과 다름' 고칠 곳 (AI가 못 읽은 칸은 'AI가 못 읽은 곳'으로 따로), '처음 번역과 다른 곳 N' = 칸의 '처음 번역과 다름' 고칠 곳
  const cell_list = useMemo(() => {
    const out: (CellRow & { has_value: boolean })[] = [];
    const add = (key: string, source: string, target: string) => {
      const issues = checks.get(key) ?? [];
      const fixes = cell_parts(issues, source, target);
      // AI가 못 읽은 칸의 값은 'AI가 못 읽은 곳'(주황)으로 따로 센다
      const unread = issues.some((issue) => issue.kind === "unclear");
      const my_values = !unread && mine_cell(issues);
      const has_value = !unread && issues.some(is_value) && !my_values;
      const diff = has_value ? (fixes.diff.length ? fixes.diff : ["원문과 다른 값 — 칸에서 확인"]) : [];
      const mine = my_values ? (fixes.mine.length ? fixes.mine : ["값이 바뀜 — 칸에서 확인"]) : [];
      if (diff.length || mine.length || fixes.words.length) out.push({ at: key, line: source, diff, mine, words: fixes.words, has_value });
    };
    for (const block of blocks) {
      if (block.kind === "table") block.rows.forEach((row, r) => row.cells.forEach((cell, c) => add(cell_key(block.id, r, c), cell.source, cell.target)));
      else if (block.kind !== "signature") add(block.id, block.source, block.target);
      else add(block.id, block.source, signature_text(block.target, target_lang));
    }
    return out;
  }, [blocks, checks, target_lang]);
  // 칸별 '직접 확인' 수 (칸 아래 '직접 확인 N'과 같은 셈: AI가 못 읽음 + 시험명·부정 범위·판정 짝) + 번역이 빈 칸
  const check_list = useMemo(() => {
    const out: { at: string; line: string; count: number; empty: boolean; cleared: boolean; what: string[] }[] = [];
    const add = (key: string, source: string) => {
      const issues = checks.get(key) ?? [];
      const count = issues.filter((issue) => issue.kind === "unclear" || issue.kind === "pair_check").length;
      const empty = issues.some((issue) => issue.kind === "empty");
      // 칸 [자세히] '직접 확인'의 이유와 같은 말
      const what = [
        ...issues.filter((issue) => issue.kind === "unclear").map(() => "AI가 못 읽음 — 원본을 보고 값 채우기"),
        ...issues
          .filter((issue) => issue.kind === "pair_check")
          .map((issue) => (issue.key === file_column_key ? column_unsure_title : "판정 확인 — 원문과 같은지 읽어 보기")),
        ...(empty ? [source.includes(unclear_mark) ? "AI가 못 읽음 — 원본을 보고 값 채우기" : "번역을 적어 넣기"] : []),
      ];
      const cleared = issues.some((issue) => issue.key === "unclear_cleared");
      if (count || empty) out.push({ at: key, line: source, count: count + (empty ? 1 : 0), empty, cleared, what });
    };
    for (const block of blocks) {
      if (block.kind === "table") block.rows.forEach((row, r) => row.cells.forEach((cell, c) => add(cell_key(block.id, r, c), cell.source)));
      else if (block.kind !== "signature") add(block.id, block.source);
    }
    return out;
  }, [blocks, checks]);

  // 가운데·오른쪽 정렬 줄(원본 모양)의 글을 다 지우면 정렬도 풀어 커서가 왼쪽에 오게 한다 (2026-12-12 담당자 지적 — 오른쪽 정렬 'Page 2/2' 줄을 다 지운 뒤
  // 왼쪽을 눌러도 커서가 오른쪽 끝에 그대로 있었음: 빈 줄의 커서는 정렬 자리에만 선다). 제목의 기본 가운데 정렬은 그대로
  // 가운데·오른쪽 정렬 줄의 글 맨 앞에서 Backspace: 정렬을 풀고, 보이던 앞 여백만큼 빈칸을 넣은 글로 바꾼다(한 칸 줄여서) — 표 칸과 같게
  // (2026-12-13 담당자 화면 — 오른쪽 정렬된 서명 줄 맨 앞에서 Backspace가 듣지 않았음: 지울 빈칸이 없는 정렬 줄이었다). 제목은 기본이 가운데라 왼쪽으로 적어 둔다
  const unalign_text = (id: string, value: string) =>
    on_change(
      blocks.map((block) => {
        if (block.id !== id || block.kind === "table") return block;
        const next = { ...block, target: value };
        if (block.kind === "title") next.align = "left";
        else delete next.align;
        return next;
      }),
      `text:${id}`,
    );
  const set_text = (id: string, value: string) =>
    on_change(
      blocks.map((block) => {
        if (block.id !== id || block.kind === "table") return block;
        const next = { ...block, target: value };
        if (!value && text_align_of(block)) {
          delete next.align;
          delete next.tab_right;
        }
        return next;
      }),
      `text:${id}`,
    );
  // 칸 이미지 넣기·빼기 (빼면 image 항목을 없앤다)
  // 펜으로 직접 그리기 (2026-12-08): null이면 꺼짐. 되돌리기는 이번에 그리고 지운 것만
  const [pen, set_pen] = useState<PenState | null>(null);
  // 펜 되돌리기는 문서 전체 되돌리기(on_undo)로 한다 (2026-12-10 담당자 요청 — Ctrl+Z가 모든 변경에). 획 하나·지우개 한 번이 한 단계
  // 빠르게 이어지는 획·지우개에도 마지막 칸 상태를 쓰게
  const latest_blocks = useRef(blocks);
  useEffect(() => {
    latest_blocks.current = blocks;
  }, [blocks]);
  useEffect(() => {
    if (!pen) return;
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") set_pen(null);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [pen]);
  // 맨 위 [✎ 펜]·[+ 이미지] (2026-12-09 담당자 요청): 칸 아래 도구는 서명 칸에만 뜨므로, AI가 서명 칸을 만들지 않은 문서에서는
  // 펜·이미지를 시작할 곳이 없었다. 맨 위에서 켜고, 이미지는 마지막으로 누른 칸(표는 그 표)에 넣는다 — 넣은 뒤 끌어서 옮긴다
  const last_at = useRef<string | null>(null);
  // 이미지를 넣을 칸과 그 칸 왼쪽 위에서 잰 화면 가운데 자리(mm) — 칸은 담당자가 고르지 않고 화면 가운데 칸
  // 이미지는 문서 미리보기에서만 넣고 옮긴다 (2026-12-11 담당자 요청): [+ 이미지]·붙여넣기·끌어 놓기 모두 미리보기 안에서만, 보이는 쪽 가운데에.
  // 편집 화면에는 [+ 이미지]가 없고 붙여넣기·끌어 놓기는 안내만 한다
  const [image_dialog, set_image_dialog] = useState(false);
  const [pending_image, set_pending_image] = useState<SignatureImage | null>(null);
  const [tool_note, set_tool_note] = useState("");
  useEffect(() => {
    if (!tool_note) return;
    const timer = window.setTimeout(() => set_tool_note(""), 4000);
    return () => window.clearTimeout(timer);
  }, [tool_note]);
  // 맨 위 [굵게] 단추는 2026-12-11 담당자 요청으로 뺌 (같은 날 넣었던 것). AI가 정한 줄 굵기 표시·Word·PDF 출력은 그대로
  // 맨 위 [+ 이미지] (2026-12-10 담당자 요청 — 칸을 고르지 않고): 번역본 화면 가운데에 떠 있는 이미지로 넣고, 끌어서 아무 데나 옮긴다
  const gap_in_preview_note = "빈 줄·쪽 나누기는 [문서로 돌아가기]를 눌러 문서 화면에서 넣습니다";
  const enter_in_preview_note = "글자 수정 전용 · 위치 조정은 [문서로 돌아가기]";
  const image_in_preview_note = "서명·직인은 [문서로 돌아가기]를 눌러 문서 화면에서 넣을 수 있습니다";
  const top_image = () => {
    set_tool_note("");
    set_image_dialog(true);
  };
  const write_ink = (id: string, strokes: InkStroke[]) => {
    const next = latest_blocks.current.map((block) => {
      if (block.id !== id) return block;
      if (strokes.length) return { ...block, ink: strokes };
      const rest = { ...block };
      delete rest.ink;
      return rest;
    });
    latest_blocks.current = next;
    on_change(next);
  };
  const ink_of = (id: string) => {
    const block = latest_blocks.current.find((item) => item.id === id);
    return block ? block_ink_of(block) : [];
  };
  const has_ink = blocks.some((block) => block.ink?.length);
  const clear_ink = () => {
    if (!window.confirm("번역본에 펜으로 그린 것을 모두 지울까요?")) return;
    const next = blocks.map((block) => {
      if (!block.ink) return block;
      const rest = { ...block };
      delete rest.ink;
      return rest;
    });
    latest_blocks.current = next;
    on_change(next);
  };

  // 그림 자리(rect)와 세로로 가장 많이 겹치는 칸(펜 획이 붙는 상자 [data-ink], 표는 표 전체), 겹치는 칸이 없으면 그림 가운데에 가장 가까운 칸,
  // 그리고 그 칸 글이 시작하는 자리(text_origin)에서 그림 왼쪽 위까지 잰 mm.
  // 예전에는 그림 왼쪽 위 점 아래 칸에 붙여, 서명 줄에 걸친 서명이 위 칸(날짜 줄)에 붙으면 칸 사이 간격이 다른 PDF에서 자리가 달라졌다 (2026-12-10 담당자 지적)
  // 칸마다 이미지는 하나라, 그 칸에 다른 이미지가 있으면 다음 칸에 붙인다 (자리는 화면에서 놓은 그대로)
  const spot_at = (rect: DOMRect, own: string | null) => {
    const x = rect.left;
    const middle = (rect.top + rect.bottom) / 2;
    const doc = pane_el?.querySelector<HTMLElement>("[data-doc]");
    if (!doc) return null;
    const px_per_mm = (96 / 25.4) * doc_zoom;
    const hosts = [...doc.querySelectorAll<HTMLElement>("[data-ink]:not([data-ink-cell])")]
      .map((el) => ({ el, id: el.dataset.ink ?? "", rect: el.getBoundingClientRect() }))
      .filter((host) => host.id && (host.id === own || !block_image_of(blocks.find((block) => block.id === host.id) ?? { id: "", kind: "paragraph", source: "", target: "" })))
      .map((host) => ({
        ...host,
        overlap: Math.max(0, Math.min(rect.bottom, host.rect.bottom) - Math.max(rect.top, host.rect.top)),
        gap: middle < host.rect.top ? host.rect.top - middle : middle > host.rect.bottom ? middle - host.rect.bottom : 0,
      }))
      .sort((a, b) => b.overlap - a.overlap || a.gap - b.gap);
    for (const host of hosts) {
      const origin = text_origin(host.el);
      const x_mm = Math.round(((x - host.rect.left - origin.x) / px_per_mm) * 2) / 2;
      // 한국어 뜻 줄 등 편집 화면 전용 줄이 기준점과 그림 가운데 사이에 끼었으면 그 높이는 빼고 저장 (PDF에는 그 줄이 없다, 2026-12-11)
      const origin_y = host.rect.top + origin.y;
      const half = (rect.bottom - rect.top) / 2;
      // PDF 칸 자리를 알면 PDF와 같은 줄 위가 되게 (2026-12-11), 모르면 편집 화면 전용 줄 높이만 빼고
      const pdf = pdf_spot(host.el, host.id, rect);
      if (pdf) {
        const px = Math.round(pdf.x_mm * 2) / 2;
        const py = Math.round(pdf.y_mm * 2) / 2;
        if (Math.abs(px) <= image_offset_limit_mm && Math.abs(py) <= image_offset_limit_mm) return { id: host.id, x_mm: px, y_mm: py };
        continue;
      }
      const y_mm = Math.round(((view_only_plain(host.el, origin_y, middle) - half) / px_per_mm) * 2) / 2;
      if (Math.abs(x_mm) <= image_offset_limit_mm && Math.abs(y_mm) <= image_offset_limit_mm) {
        // 놓은 자리 그대로 보이게: 저장 자리로 다시 그렸을 때와의 차이를 화면에만 기억 (0.5mm 반올림·편집 화면 전용 줄 안에 놓은 것)
        remember_view_nudge(host.el, host.id, origin_y, y_mm * px_per_mm + half, middle);
        return { id: host.id, x_mm, y_mm };
      }
    }
    return null;
  };
  // 이미지를 끌어 놓거나 크기를 바꾼 뒤: 놓은 자리(그림 왼쪽 위) 아래 칸에 떠 있는 이미지로 다시 붙인다 (칸에 매이지 않음, 2026-12-10)
  const drop_image = (from: string, image: SignatureImage, rect: DOMRect, size: ImageSize | null) => {
    const spot = spot_at(rect, from);
    if (!spot) return;
    const next: SignatureImage = { ...image, ...(size ? { width_mm: size.width_mm, ...(size.height_mm !== undefined ? { height_mm: size.height_mm } : {}) } : {}), position: "free" };
    delete next.align;
    delete next.offset_x_mm;
    delete next.offset_y_mm;
    if (spot.x_mm) next.offset_x_mm = spot.x_mm;
    if (spot.y_mm) next.offset_y_mm = spot.y_mm;
    on_change(
      blocks.map((block) => {
        if (block.id === spot.id) return { ...block, image: next };
        if (block.id !== from) return block;
        const rest = { ...block };
        delete rest.image;
        return rest;
      }),
    );
  };
  // (미리보기에서) 붙여 넣거나 끌어 놓은 이미지 파일 → 보이는 쪽 가운데에 떠 있는 이미지로
  // (이미지 창 올리기와 같은 처리: 긴 변 600px로 줄임. '자주 쓰는 이미지'에는 등록하지 않음)
  // clear_white: 흰 배경을 투명하게. Ctrl+V는 원본 그대로(2026-12-11 담당자 요청 — 캡처 그림의 흰 바탕까지 지워져서), 끌어 놓기도 원본 그대로(같은 날 담당자 요청 — '흰 배경 투명하게'를 빼고 배경 지우기는 [서명만 남기기] 하나로)
  const paste_image = async (file: File, clear_white: boolean) => {
    let picked: SignatureImage;
    try {
      picked = await read_seal_image(file, { clear_white });
    } catch (failure) {
      return set_tool_note(failure instanceof SealError ? failure.message : "이미지를 넣지 못했습니다.");
    }
    set_tool_note("");
    set_pending_image({ ...picked, position: "free" });
  };
  const drop_file = (data: DataTransfer) => {
    const file = image_file_of(data);
    if (!file) return set_tool_note("PNG·JPG·WEBP 이미지만 넣을 수 있습니다.");
    void paste_image(file, false);
  };
  // 미리보기에서는 어디를 누른 상태든 Ctrl+V로 받는다 (미리보기에는 글 칸이 없어 초점이 문서 밖에 있음). 이미지 창이 열려 있으면 창이 받는다
  const paste_ref = useRef(paste_image);
  useLayoutEffect(() => {
    paste_ref.current = paste_image;
  });
  useEffect(() => {
    if (!preview || image_dialog) return;
    const on_paste = (event: ClipboardEvent) => {
      if (event.defaultPrevented || (event.target as HTMLElement | null)?.closest?.("input, textarea, [contenteditable]")) return;
      const file = image_file_of(event.clipboardData);
      if (!file) return;
      event.preventDefault();
      void paste_ref.current(file, false);
    };
    document.addEventListener("paste", on_paste);
    return () => document.removeEventListener("paste", on_paste);
  }, [preview, image_dialog]);
  const set_image = (id: string, image: SignatureImage | null) =>
    on_change(
      blocks.map((block) => {
        if (block.id !== id) return block;
        if (image) return { ...block, image };
        const rest = { ...block };
        delete rest.image;
        return rest;
      }),
    );
  // '이 경고 무시': 그 칸(문단)에 경고 키를 기록한다. 같은 불일치일 때만 숨고, 내용이 바뀌어 다른 불일치가 생기면 다시 보인다
  // 값 경고(고칠 곳·내가 고친 값)를 무시하면 같은 칸의 원본 파일 대조 경고도 함께 무시한다: 맨 위 줄 수와 검수 완료 창에서도 빠지게
  const file_keys_at = (at: string, keys: string[]) => {
    const issues = checks.get(at) ?? [];
    if (!keys.some((key) => key === file_key || issues.some((issue) => issue.key === key && is_value(issue)))) return [];
    return [
      ...source_check.fixes.filter((fix) => fix.at === at).map((fix) => file_fix_key(fix.text)),
      ...(source_check.column_mismatch.some((item) => item.at === at) ? [file_column_key] : []),
      ...source_check.ai_source.filter((item) => item.at === at).map((item) => file_fix_key(`ai:${item.value}`)),
    ];
  };
  const ignore_text = (id: string, all_keys: string[]) => {
    const keys = [...all_keys, ...file_keys_at(id, all_keys)];
    on_change(blocks.map((block) => (block.id === id && block.kind !== "table" ? { ...block, ignored: [...(block.ignored ?? []), ...keys] } : block)));
  };
  const ignore_cell = (id: string, r: number, c: number, all_keys: string[]) => {
    const keys = [...all_keys, ...file_keys_at(cell_key(id, r, c), all_keys)];
    on_change(
      blocks.map((block) =>
        block.id === id && block.kind === "table"
          ? { ...block, rows: block.rows.map((row, ri) => (ri === r ? { ...row, cells: row.cells.map((cell, ci) => (ci === c ? { ...cell, ignored: [...(cell.ignored ?? []), ...keys] } : cell)) } : row)) }
          : block,
      ),
    );
  };
  // 줄 넣기 (2026-12-09 담당자 요청): 빠진 줄의 [줄 넣기], 칸을 눌렀을 때의 [＋](아래에 줄 추가), 빈 표 행의 [✕].
  // 표 행을 넣고 빼면 펜 획의 행 번호가 바뀌므로 펜 되돌리기 기록은 비운다
  const go_new = (key: string) => window.setTimeout(() => jump_to(key, false), 80);
  const add_below = (id: string) => {
    const new_id = new_block_id(blocks);
    const index = blocks.findIndex((block) => block.id === id) + 1;
    on_change([...blocks.slice(0, index), { id: new_id, kind: "paragraph", source: "", target: "", added: true }, ...blocks.slice(index)]);
    go_new(new_id);
  };
  // 칸 위 빈 줄 (0이면 기록에서 뺀다)
  // 칸 위 빈 줄·쪽 나누기 (쪽 나누기 = 이 칸부터 다음 쪽). 0줄·끔은 기록에서 지운다
  const set_gap = (id: string, next: { lines?: number; page_break?: boolean; rule?: boolean; /** 쪽 나누기 선 위에 남길 빈 줄 (쪽 나누기를 넣을 때만) */ above?: number }, from = blocks) =>
    on_change(
      from.map((block) => {
        if (block.id !== id) return block;
        const rest = { ...block };
        // 쪽 나누기를 넣거나 뺄 때는 그 칸 위 빈 줄도 지운다 (2026-12-11 — 빈 줄이 쪽 끝을 넘어 쪽 나누기로 바뀔 때 새 쪽 맨 위에 빈 줄이 남지 않게)
        if (next.lines !== undefined || next.page_break !== undefined) delete rest.space_before;
        if (next.page_break !== undefined) {
          delete rest.page_break_before;
          delete rest.break_by_hand;
          delete rest.space_above_break;
        }
        if (next.rule !== undefined) delete rest.rule_above;
        return {
          ...rest,
          ...(next.rule ?? block.rule_above ? { rule_above: true } : {}),
          ...(next.lines ? { space_before: next.lines } : {}),
          ...(next.page_break ? { page_break_before: true, break_by_hand: true } : {}),
          ...(next.page_break && next.above ? { space_above_break: next.above } : {}),
        };
      }),
    );
  // Enter로 띄운 빈 줄이 쪽 끝을 넘으면(아래 칸이 다음 쪽으로 밀리면) 빈 줄 대신 쪽 나누기로 바꾼다
  // (2026-12-10 담당자 요청 — 1쪽 끝에서 Enter가 더 안 내려가는 것 같았음. 빈 줄은 최대 30줄이고, PDF에선 다음 쪽 맨 위에 빈자리가 남았다)
  const space_typed = useRef<{ id: string; lines: number } | null>(null);
  // 손으로 넣은 쪽 나누기 선에 '아래부터 N쪽'을 적는다 (2026-12-12 담당자 질문 — 저절로 넘어가는 선 'PDF 2쪽'과 쪽 나누기 선이 함께 보일 때 둘 다 1쪽 끝처럼 보였음)
  const [break_pages, set_break_pages] = useState<Record<string, number>>({});
  const break_text = (id: string) => `쪽 나누기 · 아래부터 ${break_pages[id] ? `${break_pages[id]}쪽` : "다음 쪽"}`;
  const set_space = (id: string, lines: number) => {
    const before = space_lines(blocks.find((block) => block.id === id) ?? ({} as DocBlock));
    space_typed.current = lines > before ? { id, lines } : null;
    if (lines > space_lines_max) return set_gap(id, { lines: image_lines_above(blocks.find((block) => block.id === id) ?? ({} as DocBlock)), page_break: true, above: space_lines_max });
    set_gap(id, { lines });
  };
  // 쪽 나누기를 빼면 선 위에 남겨 둔 빈 줄(쪽 끝까지 띄운 줄)로 돌아간다 — Enter 한 번 ↔ Backspace 한 번 (2026-12-12 담당자 요청:
  // Backspace 한 번에 아래 칸이 맨 위까지 올라가 한 칸 지운 느낌이 없었음)
  const set_break = (id: string, on: boolean) => {
    const above = on ? 0 : lines_above_break(blocks.find((block) => block.id === id) ?? ({} as DocBlock));
    space_typed.current = null;
    set_gap(id, above ? { page_break: false, lines: above } : { page_break: on });
  };
  const blocks_now = useRef(blocks);
  useEffect(() => {
    blocks_now.current = blocks;
  });
  const space_cut = (ids: string[]) => {
    const typed = space_typed.current;
    if (!typed || !ids.includes(typed.id)) return;
    space_typed.current = null;
    const from = blocks_now.current;
    const index = from.findIndex((block) => block.id === typed.id);
    // 그 뒤 빈 줄을 다시 줄였거나 이미 쪽 나누기면 그대로
    if (index <= 0 || breaks_before(from, index) || space_lines(from[index]) !== typed.lines) return;
    // 넘친 한 줄만 쪽 나누기로 바꾸고, 그 앞 줄들은 선 위에 그대로 둔다 (아래 칸이 한 줄만큼만 내려가 보이게)
    // 그 칸의 서명 그림이 칸 위로 올라가 있으면 새 쪽 맨 위에 그 높이만큼 빈 줄을 둔다 (그림이 쪽 위로 넘어가지 않게)
    set_gap(typed.id, { lines: image_lines_above(from[index]), page_break: true, above: typed.lines - 1 }, from);
  };
  const add_row_below = (id: string, r: number, count: number) => {
    on_change(insert_row(blocks, id, r + 1, Array.from({ length: count }, () => ({ source: "", target: "" })), true));
    go_new(cell_key(id, r + 1, 0));
  };
  const drop_row = (id: string, r: number) => {
    on_change(remove_row(blocks, id, r));
  };
  const insert_lost = (line: string) => {
    const out = source_text ? insert_lost_line(source_text, blocks, line) : null;
    if (!out) return;
    on_change(out.blocks);
    window.setTimeout(() => jump_to(out.at), 80); // 맨 위 [줄 넣기]는 멀리 있는 자리로 가므로 강조를 둔다
  };
  const set_cell = (id: string, r: number, c: number, value: string, align?: "left") =>
    on_change(
      blocks.map((block) =>
        block.id === id && block.kind === "table"
          ? { ...block, rows: block.rows.map((row, ri) => (ri === r ? { ...row, cells: row.cells.map((cell, ci) => (ci === c ? { ...cell, target: value, ...(align ? { align } : {}) } : cell)) } : row)) }
          : block,
      ),
      `cell:${id}:${r}:${c}`,
    );

  // 원본 파일과 비교해 다른 곳이 있는지 (있으면 칸 단위 '숫자가 바뀐 칸' 표시는 겹치므로 줄에 따로 세지 않는다)
  const source_red = source_check.available && split_unread(source_check, blocks).count + source_check.ai_source.length > 0;
  // 위 '고칠 곳 N' = 칸 [자세히] '고칠 곳'의 합. 원본 파일 대조에 걸린 값이 있으면 칸 단위 값은 그쪽과 겹치므로 빼고, 바뀐 낱말은 늘 센다
  const cell_rows: CellRow[] = cell_list.map((row) => ({ ...row, diff: source_red ? [] : row.diff }));

  // 색 뜻은 '번역본' 제목 오른쪽 ⓘ에 마우스를 올리거나 초점을 두면 보인다.
  // 2026-12-11 담당자 요청 — 브라우저 기본 말풍선(긴 글 10줄)이 복잡해 보임: 화면과 같은 색 이름표 + 짧은 한 줄('프로그램' 같은 말 없이)
  // 2026-12-12 담당자 요청 — 사진·스캔 원본도 같은 모양으로("자동 비교를 못 했어요"는 번역이 잘못된 것처럼 읽힘),
  // 글자 원본에서는 회색 줄을 뺀다(회색 안내가 뜨지 않음). 일부 쪽만 그림인 원본은 회색 'N쪽 이미지' 안내가 뜨므로 그때만 남긴다
  const has_source = Boolean(source_text?.trim());
  const gray_help = !has_source ? "사진·스캔 원본 — 직접 대조" : missing_pages?.length ? "원본이 그림·스캔인 쪽 (직접 대조)" : "";
  const info = (
    <span className={styles.check_help} tabIndex={0} aria-label="표시 색의 뜻" aria-describedby="coa_check_help">
      ⓘ
      <span className={styles.check_help_pop} role="tooltip" id="coa_check_help">
        <span className={styles.check_help_row}>
          <b data-tone="red">불일치</b>AI가 잘못 번역한 곳
        </span>
        <span className={styles.check_help_row}>
          <b data-tone="amber">직접 확인</b>원본을 보고 확인할 곳
        </span>
        {has_source ? (
          <span className={styles.check_help_row}>
            <b data-tone="green">모두 일치</b>원본과 값이 모두 같음
          </span>
        ) : null}
        {gray_help ? (
          <span className={styles.check_help_row}>
            <b data-tone="gray">대조 불가</b>
            {gray_help}
          </span>
        ) : null}
        <span className={styles.check_help_foot}>판정(음성·적합 등)은 [한국어 뜻]으로 직접 확인</span>
      </span>
    </span>
  );

  const starts = page_starts(blocks);
  const no_pages = absent_pages(blocks, total_pages);
  const render_block = (block: DocBlock) => {
    if (block.kind === "table") {
      const columns = Math.max(1, ...block.rows.map((row) => row.cells.length));
      const image = block_image_of(block);
      const strokes = block_ink_of(block);
      // 원본 표 모양 (2026-12-10 담당자 요청): 선 모양·열 넓이·합친 칸·글자 크기
      const widths = col_widths_of(block);
      // 이름표 열의 칸은 머리 행과 같은 바탕·굵기 (2026-12-13 담당자 요청)
      const labels = label_cols_of(block);
      const spans = table_spans(block);
      const table_pt = font_pt_of(block);
      return (
        <BlockImageEditor key={block.id} image={image} place={image ? image_place(block, image) : "below"} signature={false} ink_id={block.id} ink={ink_at(strokes, "")} on_change={(next) => set_image(block.id, next)} on_drop={(rect, size) => image && drop_image(block.id, image, rect, size)}>
        {/* 표 글 정렬은 AI가 원본을 보고 정한 대로 (2026-12-08) */}
        <table
          className={`${styles.doc_table} ${styles.edit_table}`}
          data-align={table_align_of(block) ?? undefined}
          data-plain={block.plain || undefined}
          data-borders={!block.plain && block.borders ? block.borders : undefined}
          data-sized={table_pt ? "" : undefined}
          style={{ ...(widths ? { tableLayout: "fixed" } : {}), ...(table_pt ? { ["--cell_em" as string]: `${Math.round((table_pt / body_pt) * 1000) / 1000}em` } : {}) }}
        >
          {widths && (
            <colgroup>
              {widths.map((width, i) => (
                <col key={i} style={{ width: `${width.toFixed(2)}%` }} />
              ))}
            </colgroup>
          )}
          <tbody>
            {block.rows.map((row, r) => (
              <tr key={r} className={styles.edit_row}>
                {Array.from({ length: columns }, (_, c) => {
                  const cell = row.cells[c];
                  const Cell = row.header ? "th" : "td";
                  // 합친 칸에 가려진 칸은 그리지 않는다
                  if (spans.hidden.has(`${r}:${c}`)) return null;
                  const span = spans.spans.get(`${r}:${c}`);
                  const label = !row.header && labels?.[c] ? "" : undefined;
                  if (!cell) return <Cell key={c} data-label={label} />;
                  const issues = shown_issues(checks.get(cell_key(block.id, r, c)));
                  // 행의 마지막 칸에 [＋](아래에 행 추가), 번역이 모두 빈 행에는 [✕](행 지우기). 그 행의 칸을 눌렀을 때만 보인다
                  // (마지막 칸이 합친 칸에 가려졌으면 보이는 칸 중 마지막에)
                  let last_shown = row.cells.length - 1;
                  while (last_shown > 0 && spans.hidden.has(`${r}:${last_shown}`)) last_shown -= 1;
                  const last = c === last_shown;
                  const row_empty = !row.header && block.rows.length > 1 && row.cells.every((one) => !one.target) && !strokes.some((stroke) => stroke.cell?.[0] === r);
                  // 이 칸만 정렬을 바꾼 경우(앞 여백을 Backspace로 지움)는 그 칸 번역 글만 그 정렬로 (원문 줄·한국어 뜻 줄은 표 정렬 그대로 — 담당자 요청)
                  const align = cell_align_of(block, cell);
                  const own_align = cell.align ? { textAlign: align ?? "left" } as const : undefined;
                  // 원문 줄: 원본의 열 정렬(그 열 본문 칸이 모두 같은 정렬)이면 그 정렬 (2026-12-11 담당자 지적)
                  const column_align = column_source_align(block, r, c);
                  return (
                    <Cell key={c} colSpan={span && span.cols > 1 ? span.cols : undefined} rowSpan={span && span.rows > 1 ? span.rows : undefined} data-label={label} data-loc={cell_key(block.id, r, c)} data-issue={issues.length ? issue_tone(issues) : undefined} onMouseDown={focus_cell_text}>
                      {last && !pen && (
                        <span className={styles.row_tools}>
                          {row_empty && (
                            <button type="button" className={styles.row_tool} data-remove="" onMouseDown={(event) => event.preventDefault()} onClick={() => drop_row(block.id, r)} aria-label="빈 행 지우기">
                              ✕
                            </button>
                          )}
                          <button type="button" className={styles.row_tool} onMouseDown={(event) => event.preventDefault()} onClick={() => add_row_below(block.id, r, row.cells.length)} aria-label="아래에 행 추가">
                            ＋
                          </button>
                        </span>
                      )}
                      {show_source && row.added && c === 0 && <div className={styles.source_hint}>직접 넣은 줄 · 원본과 비교하지 않음</div>}
                      {show_source && cell.source && (
                        <div className={styles.source_hint} style={column_align ? { textAlign: column_align } : undefined} data-wrong={top_notes.has(cell_key(block.id, r, c)) || undefined}>
                          {cell.source}
                        </div>
                      )}
                      {/* 펜 획은 이 표 칸 번역 글 왼쪽 위 기준 (원문·한국어 뜻·경고 줄이 있어도 인쇄·Word와 같은 칸에 남게, PR #44 리뷰) */}
                      <div className={styles.ink_cell} data-ink={block.id} data-ink-cell={`${r}:${c}`}>
                        <InkLayer strokes={ink_at(strokes, `${r}:${c}`)} />
                        <EditText value={cell.target} on_change={(value) => set_cell(block.id, r, c, value)} label={`표 ${r + 1}행 ${c + 1}열 번역`} align={align} on_unalign={(value) => set_cell(block.id, r, c, value, "left")} style={own_align} />
                      </div>
                      {/* 한국어 뜻 줄도 원문 줄과 같은 정렬 */}
                      {column_align ? <div style={{ textAlign: column_align }}>{gloss_line(cell.target)}</div> : gloss_line(cell.target)}
                      {issues.length > 0 && (
                        <IssueNotes
                          issues={issues}
                          source={cell.source}
                          target={cell.target}
                          base_target={cell.ai_target ?? cell.saved_target}
                          on_ignore={(keys) => ignore_cell(block.id, r, c, keys)}
                          on_restore={() => set_cell(block.id, r, c, cell.ai_target ?? cell.saved_target ?? cell.target)}
                        />
                      )}
                    </Cell>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        </BlockImageEditor>
      );
    }
    const issues = shown_issues(checks.get(block.id));
    const image = block_image_of(block);
    // 빈 문단 지우기: 이미지·펜 획이 없는 빈 문단(서명 칸 제외)만. 누르면 오른쪽에 [✕], 키로는 Backspace·Delete (2026-12-08 담당자 요청)
    const removable = block.kind !== "signature" && !block.target && !image && !block_ink_of(block).length;
    const remove = () => on_change(blocks.filter((item) => item.id !== block.id));
    // 문서 미리보기에서 띄워 둔 이미지만 붙은 빈 칸(이미지를 다른 쪽으로 넘길 때 생기는 칸 등)도 [✕]로 지울 수 있다 — 편집 화면에서는 그 이미지가 보이지 않아
    // 빈 칸인데 [✕]가 뜨지 않았음 (2026-12-12 담당자 화면). 이미지도 함께 지워지므로 알린다. 키(Backspace·Delete)로는 전처럼 지우지 않는다
    const holds_free_image = block.kind !== "signature" && !block.target.trim() && image?.position === "free" && !block_ink_of(block).length;
    // Enter로 줄만 띄운 칸(글자가 없음)과 담당자가 [+]로 넣은 줄(원문 없음)에도 [✕] (2026-12-12 담당자 화면 — Enter를 누르면 [✕]가 사라졌음).
    // 넣은 줄에 글이 있으면 지우기 전에 한 번 묻는다 (지운 칸은 되살리지 못함). 키로 지우는 것은 전처럼 글자가 하나도 없는 칸만
    const plain_block = block.kind !== "signature" && !image && !block_ink_of(block).length;
    const blank_lines = plain_block && !!block.target && !block.target.trim();
    const own_line = plain_block && block.added === true && !block.source.trim() && !!block.target.trim();
    const remove_own = () => {
      if (window.confirm("직접 넣은 이 줄을 글과 함께 지울까요?")) remove();
    };
    const remove_with_image = () => {
      remove();
    };
    const kind_class = block.kind === "title" ? styles.edit_title : block.kind === "heading" ? styles.edit_heading : "";
    return (
      <div key={block.id} className={`${styles.edit_block} ${kind_class}`} data-loc={block.id} data-issue={issues.length ? issue_tone(issues) : undefined}>
        {/* 빈 칸을 누르면 오른쪽에 ✕ (누를 때 글 칸 선택이 풀리지 않게 mousedown은 막는다) */}
        {(removable || blank_lines || own_line || holds_free_image) && !pen && (
          <button type="button" className={styles.block_remove} onMouseDown={(event) => event.preventDefault()} onClick={removable || blank_lines ? remove : own_line ? remove_own : remove_with_image} aria-label={own_line ? "넣은 줄 지우기" : "빈 칸 지우기"}>
            ✕
          </button>
        )}
        {!pen && (
          <button type="button" className={styles.block_add} onMouseDown={(event) => event.preventDefault()} onClick={() => add_below(block.id)} aria-label="아래에 줄 추가">
            ＋
          </button>
        )}
        {show_source && block.added && <div className={styles.source_hint} data-view-only>직접 넣은 줄 · 원본과 비교하지 않음</div>}
        {show_source && block.source && <div className={styles.source_hint} data-view-only style={tab_style(block.id, true)}>{block.kind === "bullet" ? `• ${block.source}` : block.source}</div>}
        {/* 서명 칸: 처음에는 번역 언어의 '서명·직인: ____' 빈 자리, 담당자가 고칠 수 있다. 내보낸 파일에 그대로 들어간다.
            칸마다 이미지(서명 칸은 직인·서명, 다른 칸은 로고·인증 마크 등)를 하나 넣을 수 있다 */}
        <BlockImageEditor
          image={image}
          place={image ? image_place(block, image) : block.kind === "signature" ? "line" : "below"}
          signature={block.kind === "signature"}
          ink_id={block.id}
          ink={block_ink_of(block)}
          text={block.kind === "signature" ? signature_text(block.target, target_lang) : block.target}
          on_change={(next) => set_image(block.id, next)}
          on_drop={(rect, size) => image && drop_image(block.id, image, rect, size)}
        >
          {block.kind === "signature" ? (
            <EditText value={signature_text(block.target, target_lang)} on_change={(value) => set_text(block.id, value)} label="서명 칸" />
          ) : (
            <EditText
              value={block.target}
              on_change={(value) => set_text(block.id, value)}
              label="번역문"
              style={{ ...tab_style(block.id), ...look_style(block) }}
              bold_head={shown_bold(block) === "label" ? bold_label_split(block.target)?.[0].length : undefined}
              right_tab={block.tab_right}
              align={(() => { const a = text_align_of(block); return a === "center" || a === "right" ? a : null; })()}
              on_unalign={(value) => unalign_text(block.id, value)}
              // 이미지·펜 획이 없는 빈 문단만 지울 수 있다 (넣은 것을 Backspace로 잃지 않게)
              on_remove={removable ? remove : undefined}
            />
          )}
        </BlockImageEditor>
        {/* data-view-only: 편집 화면에만 있는 줄 — 떠 있는 그림 자리를 이 줄들이 없는 PDF와 같게 맞출 때 뺀다 (2026-12-11) */}
        <div data-view-only>{gloss_line(block.kind === "signature" ? signature_text(block.target, target_lang) : block.target, block.id)}</div>
        {issues.length > 0 && (
          <div data-view-only>
          <IssueNotes
            issues={issues}
            source={block.source}
            target={block.kind === "signature" ? signature_text(block.target, target_lang) : block.target}
            base_target={block.kind === "signature" && block.ai_target === undefined ? signature_text(signature_note, target_lang) : (block.ai_target ?? block.saved_target)}
            on_ignore={(keys) => ignore_text(block.id, keys)}
            // 서명 칸의 처음 글은 저장된 표시(보일 때 번역 언어의 빈 자리 글)
            on_restore={() => set_text(block.id, block.kind === "signature" && block.ai_target === undefined ? signature_note : (block.ai_target ?? block.saved_target ?? block.target))}
          />
          </div>
        )}
      </div>
    );
  };
  // 대조 줄의 내용 (편집 화면·문서 미리보기 공통)
  const check_line = (
    <SourceCheckLine source_text={source_text} blocks={blocks} checks={checks} missing_pages={missing_pages} unconfirmed_pages={unconfirmed_pages} strict_columns={strict_columns}
      other_issues={0}
      cell_rows={cell_rows}
      mine_at={mine_at}
      empty_cells={check_list.filter((item) => item.empty)}
      check_cells={check_list}
      cleared_cells={check_list.filter((item) => item.cleared)}
      unjudged_langs={unjudged_langs}
      on_insert={source_text ? insert_lost : undefined}
      no_pages={no_pages}
    />
  );
  return (
    <Pane
      title={
        blocks.length ? (
          <span className={styles.title_with_info}>
            {header}
            {info}
          </span>
        ) : (
          header
        )
      }
      bar={bar}
      extra={
        blocks.length ? (
          <>
            {/* 편집 화면에는 [문서 미리보기]만, [+ 이미지]는 미리보기 안에서만 (2026-12-11 담당자 요청 — 편집 화면에서는 이미지를 못 넣게) */}
            {/* 안내는 버튼 아래에 띄운다: 머리줄 안에 글로 넣으면 줄이 넘쳐 [원문 표시] 등이 세로로 꺾였다 (2026-12-09 담당자 요청) */}
            <span className={styles.tool_anchor}>
              <button
                type="button"
                className={styles.preview_toggle}
                data-back={preview ? "" : undefined}
                title={preview && edit_alert ? (edit_alert === "red" ? "원문과 다른 곳이 있습니다 — 눌러서 확인" : "직접 확인할 곳이 있습니다 — 눌러서 확인") : undefined}
                onClick={() => {
                  set_pen(null);
                  set_tool_note("");
                  set_image_dialog(false);
                  set_pending_image(null);
                  set_preview((value) => !value);
                }}
              >
                {/* 이름은 누르면 가는 곳: 편집 화면에서는 '문서 미리보기', 미리보기에서는 '번역문 수정'(2026-12-13 담당자 요청 — 미리보기가 첫 화면이 되어 '← 편집으로'의 돌아간다는 뜻이 맞지 않음. 그 전 이름은 2026-12-12 담당자 요청 — 미리보기에서 돌아가는 단추임이 보이게.
                    전에는 켜져 있어도 '문서 미리보기'에 눌린 모양이었음). 아래 안내 띠는 없음 (2026-12-10) */}
                {/* 편집 화면에서는 뒤에 '· 서명·직인 넣기'(회색 글), 들어가 있으면 초록 이름표 '✓ 서명·직인 N'을 붙인다 (세로선으로 나누면 탭 두 개처럼 보여 뺌) (2026-12-11 담당자 요청 — 어디서 넣는지,
                    들어가 있는지가 이름만으로 보이게. 편집 화면에는 서명·직인 이미지를 그리지 않음). 미리보기에서는 옆에 [+ 서명·직인]이 있어 붙이지 않는다 */}
                {/* 편집 화면의 이름은 할 일을 앞에: '서명·직인 넣기 · 문서 미리보기' (2026-12-12 담당자 요청 — '문서 미리보기'가 앞이면 구경만 하는 화면처럼 읽혀
                    서명을 넣는 곳임이 약했음). 들어가 있으면 앞이 초록 이름표 '✓ 서명·직인 N' */}
                {/* 2026-12-13 담당자 결정: 편집 화면의 단추는 '문서로 돌아가기'만(처음 '문서 미리보기'였다가 같은 날 담당자 결정으로 바꿈 — 미리보기가 첫 화면이라 들어갔다 나오는 구조) — 미리보기가 첫 화면이라 서명·직인을 거기서 바로 보고 넣으므로 앞의 '서명·직인 넣기'·'✓ 서명·직인 N'을 뺌 (위 설명은 그 전 이름의 내력) */}
                {/* 2026-12-13 담당자 결정: 단추 이름 '번역문 수정' → '번역문 검수' (확인하고 고치는 화면 — 저장의 '검수 완료'와 이어짐). 주석·기록의 '번역문 수정'은 이 화면을 가리킨다 */}
                {preview ? "번역문 검수" : "문서로 돌아가기"}
                {preview && edit_alert && <span className={styles.edit_alert} data-tone={edit_alert} role="img" aria-label={edit_alert === "red" ? "고칠 곳 있음" : "직접 확인할 곳 있음"} />}
              </button>
              {!preview && tool_note && <span className={styles.tool_note} role="status">{tool_note}</span>}
            </span>
            {preview && (
              <span className={styles.tool_anchor}>
                <button type="button" className={styles.preview_toggle} data-pair="" onClick={top_image}>
                  + 서명·직인
                </button>
              </span>
            )}
            {image_dialog && (
              <SealDialog
                signature={false}
                on_close={() => set_image_dialog(false)}
                on_pick={(picked) => {
                  set_image_dialog(false);
                  set_pending_image({ ...picked, position: "free" });
                }}
              />
            )}
            {!preview && (<>
            <label className={styles.check_label}>
              <input type="checkbox" checked={show_source} onChange={(event) => set_show_source(event.target.checked)} />
              원문
            </label>
            {gloss_ok && (
              <label className={styles.check_label}>
                <input type="checkbox" checked={show_gloss} onChange={(event) => toggle_gloss(event.target.checked)} />
                한국어 뜻
              </label>
            )}
            </>)}
          </>
        ) : null
      }
      tools={<ZoomTools zoom={zoom} />}
      on_expanded={zoom.on_expanded}
      on_wheel_zoom={(direction) => (direction > 0 ? zoom.in() : zoom.out())}
      cover={blocks.length ? working : undefined}
    >
      {!blocks.length ? (
        <div className={styles.empty_pane}>{working ?? empty}</div>
      ) : preview ? (
        <>
        {/* 미리보기에서도 대조 줄은 보인다 (2026-12-13 — 미리보기가 첫 화면이라 고칠 곳이 있는지 여기서 알아야 한다). [바로 가기]는 편집 화면의 그 칸으로 */}
        {/* 2026-12-13 담당자 화면: 대조 줄이 한 줄을 차지해 번역본 종이가 원문보다 아래에서 시작했음 → 높이를 차지하지 않게 종이 위 회색 여백(12px)에 얹는다 (.notice_float). 문서를 내리면 함께 올라간다 */}
        {/* 2026-12-13 담당자 결정(위 두 설명 뒤): 문서 화면에는 대조 줄도 줄 색도 두지 않는다 — 표시 없는 문서만. 고칠 곳은 [번역문 수정]에서 본다. 자리 안내만 여기에 뜬다 */}
        <div className={styles.notice_float}>
          {/* 미리보기의 안내는 대조 줄 아래에 한 줄로 (2026-12-13 담당자 화면 — 머리줄 단추 아래 풍선은 긴 안내가 칸 오른쪽 밖으로 잘렸음). 칸 폭에서 줄바꿈된다 */}
          {tool_note && <div className={styles.preview_note} role="status">{tool_note}</div>}
        </div>
        {/* 이미지 파일을 끌어 놓으면(원본 그대로) 보이는 쪽 가운데에 넣는다. 붙여넣기는 위 paste 처리. 이미지 창이 열려 있으면 창이 받는다 */}
        <div
          className={styles.preview_drop}
          onDragOver={(event) => {
            if (image_dialog || !event.dataTransfer.types.includes("Files")) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = "copy";
          }}
          onDrop={(event) => {
            if (image_dialog || !event.dataTransfer.types.includes("Files")) return;
            event.preventDefault();
            drop_file(event.dataTransfer);
          }}
        >
          <PrintPreview
            blocks={stored_blocks}
            lang={target_lang}
            zoom={zoom.zoom}
            on_change={(next, merge) => {
              // 문서 화면이 낸 문서는 저장된 글 그대로다 (위치 조정은 apply_preview_edit가 따로 적는다) — with_layout을 거치지 않는다
              stored_now.current = next;
              latest_blocks.current = plain_view(next);
              on_stored_change(next, merge);
            }}
            on_drop_data={(data) => {
              if (!image_dialog) drop_file(data);
            }}
            pending={image_dialog ? null : pending_image}
            on_placed={() => set_pending_image(null)}
            on_note={set_tool_note}
            on_output_fix={on_output_fix}
            move_only
          />
        </div>
        </>
      ) : (
        <>
          {/* 대조 줄: 보여 줄 표시가 있을 때만 (원본 글자를 읽지 못했고 칸 경고도 없으면 줄을 비워 두지 않는다) */}
          {/* 대조 줄은 늘 보인다: 글자 원본은 초록·빨강·주황, 그림 원본은 회색 '원본 파일과 비교하지 못함' */}
          {/* 대조 줄과 펜 도구 줄을 한 묶음으로 번역본 칸 위쪽에 붙인다 (2026-12-10 담당자 요청 — 펜 도구 줄도 위에 고정, 따로 붙이면 둘이 겹침) */}
          <div className={styles.notice_stack}>
          <div className={styles.notice_bar} style={{ borderRadius: 0 }}>
            <span className={styles.check_bar}>
              {/* 같은 실수를 두 번 세지 않게: 원본 파일과 비교한 결과에 다른 곳이 있으면 그 표시('원본 파일과 다른 값')만 보여 주고,
                  원본 파일 비교가 불가능하거나(사진 원본) 거기서 다른 곳이 없을 때만 칸 단위 표시를 보여 준다. 표 안의 빨간 칸 표시는 그대로 */}
              {/* 같은 실수가 상황마다 '숫자가 바뀐 칸'·'원본 파일과 다른 값'으로 이름이 달라 헷갈려서, 칸의 '원문과 다름'에 맞춰 '원문과 다른 곳'으로 통일 */}
              {/* 빨강은 '고칠 곳' 하나 (원문과 다른 값 + 처음 번역에서 바뀐 낱말). 원본 파일과 대조할 수 있으면 그 줄(SourceCheckLine)이 고칠 곳 목록과 함께 보인다 */}
              {/* 빨강 '고칠 곳'·주황 '직접 확인'은 원본 글자를 읽을 수 있든 없든 SourceCheckLine 한 줄로 ([자세히]에 칸마다 [바로 가기]) */}
              {check_line}
            </span>
              {/* 한국어 뜻 상태·[뜻 만들기]는 대조 줄 오른쪽에 (2026-12-10 담당자 요청 — 머리줄에 두면 버튼이 생길 때 도구 줄이 넘쳐 제목 아랫줄로 내려감).
                  머리줄의 [한국어 뜻] 체크와 떨어져 있으므로 글에 '한국어 뜻'을 붙인다 */}
              {gloss_on && (gloss_busy || gloss_error || gloss_missing.length > 0) && (
                <span className={styles.gloss_side}>
                  {gloss_busy && <span className={styles.gloss_status}>한국어 뜻 생성 중…</span>}
                  {!gloss_busy && gloss_error && (
                    <span className={`${styles.gloss_status} ${styles.gloss_error}`} role="alert">
                      한국어 뜻 실패
                    </span>
                  )}
                  {!gloss_busy && gloss_missing.length > 0 && (
                    <button type="button" className={styles.gloss_make} onClick={() => void make_gloss(gloss)}>
                      {gloss_error ? "다시 시도" : `한국어 뜻 만들기 (${gloss_missing.length})`}
                    </button>
                  )}
                </span>
              )}
          </div>
          {pen && <PenBar pen={pen} on_pen={set_pen} can_undo={can_undo} on_undo={() => on_undo?.()} has_ink={has_ink} on_clear={clear_ink} on_close={() => set_pen(null)} />}
          </div>
          <div
            className={`${styles.doc} ${styles.doc_sheet}${pen ? ` ${styles.doc_pen}` : ""}`}
            data-doc=""
            data-undo-doc=""
            ref={doc_ref}
            style={{ ["--zoom" as string]: doc_zoom }}
            // 번역문 검수 화면의 글 칸에서는 Enter로 줄을 나누지 않는다 (2026-12-13 담당자 요청 — 여기서 나눈 줄이 문서 화면에 그대로 나갔음.
            // 줄 나눔·빈 줄 같은 위치 조정은 문서 화면에서만). 한글 조합 중 Enter는 조합 끝내기라 그대로 둔다
            onKeyDownCapture={(event) => {
              if (event.key !== "Enter" || event.nativeEvent.isComposing || !(event.target instanceof HTMLTextAreaElement)) return;
              event.preventDefault();
              set_tool_note(enter_in_preview_note);
            }}
            // Ctrl+Enter 쪽 나누기는 2026-12-11 담당자 요청으로 뺐다 (내용이 넘치면 PDF·Word가 저절로 다음 쪽, 원본 쪽이 바뀌는 곳은 자동 쪽 나누기)
            // 이미지 바로 넣기 (2026-12-11 담당자 요청 — 메일·카톡으로 받은 서명 이미지를 파일로 저장하지 않고):
            // 줄을 누른 채 Ctrl+V → 이미지만 복사돼 있으면 그 줄 왼쪽 위에, 파일을 끌어 놓으면 놓은 자리에 떠 있는 이미지로.
            // 글이 같이 복사돼 있으면(Word·엑셀에서 글을 복사하면 글 모양 그림도 같이 들어감) 지금처럼 글로 붙인다
            onPaste={(event) => {
              if (pen || event.defaultPrevented || event.clipboardData.getData("text/plain").trim()) return;
              const file = image_file_of(event.clipboardData);
              if (!file) return;
              event.preventDefault();
              set_tool_note(image_in_preview_note);
            }}
            onDragOver={(event) => {
              if (pen || !event.dataTransfer.types.includes("Files")) return;
              event.preventDefault();
              event.dataTransfer.dropEffect = "copy";
            }}
            onDrop={(event) => {
              if (pen || !event.dataTransfer.types.includes("Files")) return;
              event.preventDefault();
              const file = image_file_of(event.dataTransfer);
              set_tool_note(file ? image_in_preview_note : "PNG·JPG·WEBP 이미지만 넣을 수 있습니다.");
            }}
            onFocusCapture={(event) => {
              // 마지막으로 누른 칸 (표 칸은 그 표): 맨 위 [+ 이미지]가 넣을 자리
              const loc = (event.target as HTMLElement).closest<HTMLElement>("[data-loc]")?.dataset.loc;
              if (loc && !loc.startsWith("page:")) last_at.current = loc.split(":")[0];
            }}
          >
            {blocks.length > 0 && <PageLines blocks={blocks} lang={target_lang} on_space_cut={space_cut} on_break_pages={(pages) => set_break_pages((now) => (JSON.stringify(now) === JSON.stringify(pages) ? now : pages))} />}
            {pen && (
              <PenOverlay
                pen={pen}
                ink_of={ink_of}
                on_ink={(id, strokes) => write_ink(id, strokes)}
              />
            )}
            {(() => {
            // 칸 하나 앞에 붙는 것: 원본 쪽 표시와 칸 사이(빈 줄·쪽 나누기·구분선)
            const pre = (block: DocBlock, index: number) => {
              // 원본이 그림으로 된 쪽(missing_pages)이 시작하는 곳에만 회색 구분선 '이미지 쪽: 숫자·결과는 원본과 직접 대조'.
              // 보통 쪽의 '2쪽' 표시는 뺌 (2026-12-12 담당자 결정 — 원본이 몇 쪽인지는 몰라도 되고 'PDF 2쪽' 선과 헷갈림. 중요한 것은 내보내는 쪽) (내보낸 파일에는 넣지 않음, 2026-12-08 주황 → 회색)
              const page = starts.get(block.id);
              // 쪽 나누기 칸의 빈 줄은 쪽 나누기 선 아래(새 쪽 맨 위)에 보이고 PDF·Word에도 새 쪽 맨 위에 들어간다 (2026-12-11 담당자 요청)
              const gap_lines = space_lines(block);
              const image_page = page !== undefined && (missing_pages ?? []).includes(page);
              const mark = page !== undefined && image_page && (
                <div className={styles.page_mark} data-loc={page_loc(page)} data-image="">
                  <span>이미지 쪽: 숫자·결과는 원본과 직접 대조</span>
                </div>
              );
              return (
                <>
                  {mark}
                  {/* 칸 사이(첫 칸 위는 빼고): 눌러서 Enter로 띄운다. 펜을 쓰는 동안은 띄운 높이만 */}
                  {index > 0 &&
                    (pen ? (
                      (gap_lines > 0 || breaks_before(blocks, index) || block.rule_above) && (
                        <div className={styles.space_gap} data-break={breaks_before(blocks, index) || undefined} data-rule={block.rule_above || undefined} style={{ ["--space_lines" as string]: gap_lines, ["--space_above" as string]: Math.max(0, lines_above_break(block) - 1) }} aria-hidden="true">
                          {breaks_before(blocks, index) && (
                            <span className={styles.page_break_mark}>
                              <span>{break_text(block.id)}</span>
                            </span>
                          )}
                          {block.rule_above && <span className={styles.rule_mark} />}
                        </div>
                      )
                    ) : (
                      <SpaceGap lines={gap_lines} shown_lines={breaks_before(blocks, index) ? Math.max(gap_lines, image_lines_above(block)) : gap_lines} above={lines_above_break(block)} break_text={break_text(block.id)} on_lines={(next) => set_space(block.id, next)} page_break={breaks_before(blocks, index)} on_break={(on) => set_break(block.id, on)} rule={block.rule_above === true} on_rule={(on) => set_gap(block.id, { rule: on })} on_blocked={() => set_tool_note(gap_in_preview_note)} />
                    ))}
                </>
              );
            };
            // 원본 테두리 상자 (2026-12-11 담당자 요청): 이어진 칸을 한 상자로 그린다. 첫 칸 위 칸 사이는 상자 밖, [×]로 상자만 뺀다(글은 그대로)
            const runs = new Map(frame_runs(blocks).map((run) => [run.start, run]));
            const out: ReactNode[] = [];
            for (let index = 0; index < blocks.length; index += 1) {
              const block = blocks[index];
              const run = runs.get(index);
              if (!run) {
                out.push(
                  <Fragment key={block.id}>
                    {pre(block, index)}
                    {render_block(block)}
                  </Fragment>,
                );
                continue;
              }
              const inside = blocks.slice(run.start, run.end + 1);
              out.push(
                <Fragment key={block.id}>
                  {pre(block, index)}
                  <div className={styles.frame_box} data-fill={run.fill || undefined}>
                    {!pen && (
                      <button
                        type="button"
                        className={styles.frame_remove}
                        aria-label="상자 빼기"
                        onClick={() => {
                          const latest = latest_blocks.current;
                          on_change(without_frame(latest, latest.findIndex((item) => item.id === block.id)));
                        }}
                      >
                        {/* 글자 '×'는 글꼴마다 위아래 자리가 달라 원 가운데에서 어긋나므로 선 두 개로 그린다 (2026-12-11 담당자 요청) */}
                        <svg width="8" height="8" viewBox="0 0 8 8" aria-hidden="true">
                          <path d="M1 1l6 6M7 1L1 7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                        </svg>
                      </button>
                    )}
                    {inside.map((item, at) => (
                      <Fragment key={item.id}>
                        {at > 0 && pre(item, run.start + at)}
                        {render_block(item)}
                      </Fragment>
                    ))}
                  </div>
                </Fragment>,
              );
              index = run.end;
            }
            return out;
            })()}
            {/* 맨 아래 빈 곳 (2026-12-12 담당자 요청 — 마지막 칸 아래도 눌러서 Enter): 누르면 커서, Enter = 맨 아래에 새 빈 줄(칸)을 넣고 그 칸으로.
                ↑ = 마지막 칸 글 끝으로, Esc = 나가기. 펜을 쓰는 동안은 없음 */}
            {!pen && blocks.length > 0 && (
              <div
                className={`${styles.space_gap} ${styles.space_tail}`}
                tabIndex={0}
                role="button"
                aria-label="맨 아래 — Enter로 새 줄 넣기"
                onMouseDown={(event) => {
                  event.preventDefault();
                  event.currentTarget.focus();
                }}
                onKeyDown={(event) => {
                  if (event.nativeEvent.isComposing) return;
                  if (event.key === "Enter") {
                    event.preventDefault();
                    add_below(blocks[blocks.length - 1].id);
                  } else if (event.key === "ArrowUp") {
                    event.preventDefault();
                    const areas = event.currentTarget.closest("[data-doc]")?.querySelectorAll<HTMLTextAreaElement>("textarea");
                    const area = areas?.[areas.length - 1];
                    area?.focus();
                    area?.setSelectionRange(area.value.length, area.value.length);
                  } else if (event.key === "Escape") event.currentTarget.blur();
                }}
              >
                <span className={styles.space_caret} aria-hidden="true" />
              </div>
            )}
          </div>
        </>
      )}
    </Pane>
  );
}
