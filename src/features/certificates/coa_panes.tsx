"use client";

// 원본·번역본 비교 칸. 왼쪽: 원본 미리보기(PDF·이미지는 파일 그대로, 문서 파일은 읽어 낸 글자). 오른쪽: 번역본 편집.
// 원본·번역본은 같은 높이의 칸 안에서 각각 스크롤한다. 확대·축소(PDF 포함)와 크게 보기를 지원하며 원본은 수정하지 않는다.
import { createContext, Fragment, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent, type ReactNode, type RefObject } from "react";
import { block_ink_of, cell_align_of, ink_at, table_align_of, blocks_from_text, cell_key, check_against_source, join_adjacent_fixes, locate, block_image_of, image_place, signature_note, signature_text, split_unread, split_fixes, verify_blocks, type DocBlock, type InkStroke, type PairIssue, type SignatureImage, type SourceItem, type VerifyIssue } from "./coa_document";
import { BlockImageEditor, DocImage, SignatureLine } from "./coa_seal_picker";
import { InkLayer, PenBar, PenOverlay, pen_colors, pen_widths, type InkUndo, type PenState } from "./coa_ink";
import { is_image_mime } from "./coa_files";
import { fetch_gloss, gloss_key_of, load_gloss, needs_gloss, save_gloss, type GlossMap } from "./coa_gloss";
import { open_pdf, pdf_max_pages, render_pdf_page, type PdfDoc } from "./coa_pdf_render";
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
    const on_wheel = (event: WheelEvent) => {
      if (!event.ctrlKey || !wheel_zoom.current) return;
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
              title={expanded ? "작게 보기 (Esc)" : "크게 보기"}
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
      <button type="button" className={styles.zoom_button} onClick={zoom.out} aria-label="축소" title="축소">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5M8 11h6" />
        </svg>
      </button>
      <button type="button" className={styles.zoom_value} onClick={zoom.reset} title="100%로">
        {Math.round(zoom.zoom * 100)}%
      </button>
      <button type="button" className={styles.zoom_button} onClick={zoom.in} aria-label="확대" title="확대">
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
      return (
        <table className={styles.doc_table}>
          <tbody>
            {block.rows.map((row, r) => (
              <tr key={r}>
                {Array.from({ length: columns }, (_, c) => {
                  const Cell = row.header ? "th" : "td";
                  return <Cell key={c}>{row.cells[c] ? text(row.cells[c]) : ""}</Cell>;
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
    if (block.kind === "title") return <p className={styles.doc_title}>{value}{tail}</p>;
    if (block.kind === "heading") return <p className={styles.doc_heading}>{value}{tail}</p>;
    if (block.kind === "bullet") return <p className={styles.doc_bullet}>• {value}{tail}</p>;
    return <p className={styles.doc_para}>{value}{tail}</p>;
  };
  return (
    <>
      {blocks.map((block) => {
        // 이미지(직인·로고 등)는 번역본 쪽에서만, 고른 자리에
        const image = side === "target" ? block_image_of(block) : null;
        if (block.kind === "signature") return <SignatureLine key={block.id} text={text(block)} image={image} className={styles.doc_signature} />;
        const place = image ? image_place(block, image) : null;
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

// PDF 미리보기: 칸 폭에 맞춰(번역본과 나란히 읽기) 쪽수만큼 높이를 잡고, 칸 안에서 스크롤한다. 확대하면 커진다.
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
  // 칸 크기를 잰 뒤 늦게 열리는 PDF 미리보기가 이미 해제된 주소를 받지 않게 한다.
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
  const blocks = useMemo(() => (source_text ? blocks_from_text(source_text) : []), [source_text]);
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
          <span title={title}>원본</span>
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

const shown_issues = (issues: VerifyIssue[] | undefined) => (issues ?? []).filter((issue) => issue.kind !== "empty");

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
  const red = issues.some((issue) => issue.kind === "edited" || (!unread && issue.kind !== "empty" && issue.kind !== "unclear" && issue.kind !== "pair_check"));
  return red ? "" : "amber";
}

/** 칸의 '원문과 다름' 고칠 곳 (칸 [자세히]와 위 대조 줄 수가 같은 계산을 쓴다) */
function cell_fixes(issues: VerifyIssue[], source: string, target: string) {
  const values = issues.filter((issue) => issue.kind !== "empty" && issue.kind !== "unclear" && issue.kind !== "pair_check" && issue.kind !== "edited").flatMap((issue) => issue.fixes ?? []);
  const edited = issues.filter((issue) => issue.kind === "edited");
  // 원문과 다른 값(diff)과 그 밖의 바뀐 낱말(words)을 나눠, 고침을 더 해도 앞 표시 이름이 바뀌지 않게 한다.
  // 같은 오타를 값 조각과 낱말로 두 번 세지 않고(split_fixes), 원문에서 붙어 있는 숫자·단위(471 + mg)는 한 고침으로
  const { diff, words } = edited.length ? split_fixes(values, edited) : { diff: unique_fixes(values), words: [] as string[] };
  return { diff: join_adjacent_fixes(diff, source, target), words };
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
function make_excerpt(text: string, terms: string[], ratio: number | null, cut = true): Excerpt {
  const hits = terms.flatMap((term) => {
    const out: { at: number; end: number }[] = [];
    for (let at = text.indexOf(term); at >= 0; at = text.indexOf(term, at + term.length)) out.push({ at, end: at + term.length });
    return out;
  }).sort((a, b) => a.at - b.at);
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
  // 버튼 아래(자리가 없으면 위)에, 화면 좌우 끝을 넘지 않게 놓고, 창을 스크롤하거나 크기를 바꾸면 닫는다
  const [anchor, set_anchor] = useState<DOMRect | null>(null);
  const [place, set_place] = useState<{ left: number; top: number } | null>(null);
  const detail_ref = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const box = detail_ref.current;
    if (!open || !anchor || !box) return set_place(null);
    const gap = 12;
    // 화면 너비·높이는 브라우저 스크롤 막대를 뺀 크기(clientWidth)로 잰다 — innerWidth는 스크롤 막대를 포함해 창 오른쪽 끝이 막대 밑으로 들어간다
    const view_width = document.documentElement.clientWidth;
    const view_height = document.documentElement.clientHeight;
    const width = box.offsetWidth;
    const height = box.offsetHeight;
    const left = Math.max(gap, Math.min(anchor.left, view_width - width - gap));
    const below = anchor.bottom + 4;
    const top = below + height <= view_height - gap ? below : Math.max(gap, anchor.top - height - 4);
    set_place({ left, top });
  }, [open, anchor]);
  useEffect(() => {
    if (!open) return;
    const close = (event: Event) => {
      if (event.target instanceof Node && detail_ref.current?.contains(event.target)) return;
      set_open(null);
    };
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [open]);
  const value_issues = issues.filter((issue) => issue.kind !== "empty" && issue.kind !== "unclear" && issue.kind !== "pair_check" && issue.kind !== "edited");
  const edited_issues = issues.filter((issue) => issue.kind === "edited");
  // 원문과 다른 값(diff)과 그 밖의 바뀐 낱말(words)로 나눈 고칠 곳 (같은 고침은 한쪽에만)
  const fixes = cell_fixes(issues, source, target);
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
  const diff_items: Fix[] = fixes.diff.map((text) => ({ text, why: fixes.words.length ? "원문과 다름" : undefined }));
  const word_items: Fix[] = fixes.words.map((text) => ({ text, why: fixes.diff.length || value_issues.length ? base_why : undefined }));
  const fix_items: Fix[] = with_unclear ? word_items : [...diff_items, ...word_items];
  const fix_count = with_unclear ? word_items.length : Math.max(fixes.diff.length, value_issues.length ? 1 : 0) + word_items.length;
  // 직접 확인 줄: [무엇을 확인할지] (이유)
  const pair_checks = issues.filter((issue) => issue.kind === "pair_check");
  const check_items: Fix[] = [
    ...unclear_issues.map(() => ({ text: with_unclear && fixes.diff.length ? `채울 값 ${fixes.diff.join(", ")}` : "원본을 보고 값 채우기", why: "AI가 못 읽음" })),
    ...pair_checks.map((issue) =>
      issue.key.startsWith("name_check:")
        ? { text: "시험명을 결과(검출되었다 등)로 옮기지 않았는지", why: "시험명" }
        : issue.key.startsWith("neg_check:")
          ? { text: "No·not이 뒤의 판정까지 걸리는지", why: "부정 범위" }
          : { text: "시험마다 원문과 같은 판정이 붙었는지", why: "판정 짝" },
    ),
  ];
  const check_keys = [...unclear_issues, ...(with_unclear ? value_issues : []), ...pair_checks].map((issue) => issue.key);
  const groups = [
    ...(fix_count > 0
      ? [
          {
            id: "fix",
            label: `고칠 곳 ${fix_count}`,
            title: "고칠 곳",
            keys: [...(with_unclear ? [] : value_issues), ...edited_issues].map((issue) => issue.key),
            fixes: fix_items,
            manual: false,
            // 바뀐 낱말만 있으면 [이 변경 맞음], 원문과 다른 값이 있으면 [이 경고 무시]
            edited: !fixes.diff.length && !(value_issues.length && !with_unclear) && word_items.length > 0,
            with_ai: edited_issues.length > 0,
            unclear: false,
          },
        ]
      : []),
    // 주황은 '직접 확인' 하나로: 프로그램이 맞는지 가릴 수 없어 사람이 볼 곳. 줄마다 무엇을 확인할지와 이유를 붙인다
    ...(check_items.length
      ? [{ id: "check", label: `직접 확인 ${check_items.length}`, title: "직접 확인", keys: check_keys, fixes: check_items, manual: true, edited: false, with_ai: false, unclear: unclear_issues.length > 0 }]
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
              data-tone={group.unclear || group.manual ? "amber" : undefined}
              aria-expanded={is_open}
              onClick={(event) => {
                set_anchor(event.currentTarget.getBoundingClientRect());
                set_open(is_open ? null : group.id);
                set_full(false);
              }}
              title="눌러서 자세히 보기"
            >
              {group.label} <span className={styles.issue_more}>{is_open ? "닫기" : "자세히"}</span>
            </button>
            {is_open && (
              <div
                ref={detail_ref}
                className={styles.issue_detail}
                data-tone={group.unclear || group.manual ? "amber" : undefined}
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
                  const now = make_excerpt(target, fix_terms(texts, "now"), null, short);
                  const was = make_excerpt(base_target ?? "", fix_terms(texts, "was"), now.ratio, short);
                  const src = make_excerpt(source, fix_terms(texts, "was"), now.ratio ?? was.ratio, short);
                  const show = (text: string, cut: Excerpt) => (text ? <ExcerptText excerpt={cut} /> : "-");
                  return (
                    <>
                      <dl>
                        <dt>원문</dt>
                        <dd>{show(source, src)}</dd>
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
                  {group.fixes.length > 0 && (
                    <>
                      <dt>{group.manual ? "확인할 것" : "고칠 곳"}</dt>
                      <dd className={styles.issue_values}>
                        {group.fixes.some((fix) => fix.why) ? (
                          // 줄마다 한 고침. 빨강(고칠 곳)은 이유(원문과 다름 / 처음 번역과 다름)를 붙이지 않는다: 어느 쪽이든 할 일은 원문과 같게 고치기라
                          // 이유 이름이 늘수록 헷갈려서. 주황(직접 확인)은 확인하는 법이 이유마다 달라 이유를 붙인다
                          <ul className={styles.issue_fix_list}>
                            {group.fixes.map((fix) => (
                              <li key={fix.text}>
                                {fix.text} {group.manual && fix.why && <small className={styles.issue_why}>({fix.why})</small>}
                              </li>
                            ))}
                          </ul>
                        ) : (
                          group.fixes.map((fix) => fix.text).join(", ")
                        )}
                      </dd>
                    </>
                  )}
                </dl>
                {group.edited ? (
                  <p>
                    <b>{from_saved ? "번역본을 열 때의 낱말이 바뀌었습니다." : "AI가 처음 번역한 낱말이 바뀌었습니다."}</b> 실수로 바뀌었다면 [{base_name}으로]를, 일부러 고쳤다면 [이 변경 맞음]을 누르세요.
                  </p>
                ) : group.manual ? (
                  // 직접 확인: 들어 있는 이유마다 확인하는 법
                  <>
                    {group.fixes.some((fix) => fix.why === "AI가 못 읽음") && (
                      <p>
                        <b>AI가 원문의 이 부분을 읽지 못해 [원문 확인 필요]로 남겼습니다.</b> 원본 파일을 보고 맞는 값을 적어 넣으세요.
                      </p>
                    )}
                    {group.fixes.some((fix) => fix.why === "시험명") && (
                      <p>
                        <b>원문은 시험명(예: Detection of Salmonella)인데 번역은 ‘검출되었다·a été détectée·was detected’처럼 결과를 단정합니다.</b> 시험명이면 시험명으로 옮기세요(살모넬라 검출 시험·Détection de Salmonella).
                      </p>
                    )}
                    {group.fixes.some((fix) => fix.why === "부정 범위") && (
                      <p>
                        <b>검출·불검출이 원문과 같은지 확인하세요.</b> 원문의 부정어(No·not 등)가 앞 구절에만 해당하는지 뒤의 판정까지 해당하는지 자동으로 가릴 수 없습니다.
                      </p>
                    )}
                    {group.fixes.some((fix) => fix.why === "판정 짝") && (
                      <p>
                        <b>시험마다 원문과 같은 판정(음성·양성 등)이 붙었는지 확인하세요.</b> 한 칸에 여러 시험의 판정이 있어 어느 판정이 어느 시험의 것인지 자동으로 가릴 수 없습니다.
                      </p>
                    )}
                    <p>확인해 보니 문제가 없다면 [이 경고 무시]를 누르세요.</p>
                  </>
                ) : group.with_ai && group.fixes.some((fix) => fix.why === base_why) ? (
                  <p>
                    <b>원문과 같게 고치세요.</b> 이 중 몇 곳은 {from_saved ? "번역본을 열 때의" : "AI가 처음 번역한"} 낱말이 바뀐 곳입니다. 실수라면 [{base_name}으로]를 누르세요. 확인해 보니 문제가 없다면 [이 경고 무시]를 누르세요.
                  </p>
                ) : (
                  <p><b>원문과 같게 고치세요.</b> 확인해 보니 문제가 없다면 [이 경고 무시]를 누르세요.</p>
                )}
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

function EditText({ value, on_change, label, align, on_unalign, style }: { value: string; on_change: (value: string) => void; label: string; align?: "center" | "right" | null; on_unalign?: (value: string) => void; style?: CSSProperties }) {
  return (
    <textarea
      className={styles.edit_text}
      style={style}
      rows={1}
      value={value}
      aria-label={label}
      onChange={(event) => on_change(event.target.value)}
      onKeyDown={(event) => {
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
function jump_to(key: string) {
  const found = [...document.querySelectorAll<HTMLElement>(`[data-loc="${CSS.escape(key)}"]`)].filter((element) => element.offsetParent !== null);
  const element = found.at(-1);
  if (!element) return;
  element.scrollIntoView({ behavior: "smooth", block: "center" });
  element.querySelector<HTMLTextAreaElement>("textarea")?.focus({ preventScroll: true });
  element.setAttribute("data-flash", "");
  window.setTimeout(() => element.removeAttribute("data-flash"), 1800);
}

type FixItem = { text: string; line: string; at: string | null; /** 원본 대조 값 조각을 합치며 줄어든·늘어난 수 */ extra?: number; /** 원본 대조 밖에서 더한 고칠 곳 수 (바뀐 낱말 등) */ words?: number };
/** 칸 하나의 고칠 곳 중 원본 파일 대조 밖의 것 */
type CellRow = { at: string; line: string; diff: string[]; words: string[] };

const short_text = (value: string, size = 24) => {
  const text = value.replace(/\s+/g, " ").trim();
  return text.length > size ? `${text.slice(0, size - 1)}…` : text;
};

/** 어디인지: 그 칸이 속한 표 줄의 첫 원문 칸(항목 이름), 문단이면 '항목:' 앞부분 (원본 언어 그대로) */
function place_of(blocks: DocBlock[], at: string | null, line: string) {
  if (at) {
    const [id, row] = at.split(":");
    const block = blocks.find((item) => item.id === id);
    if (block?.kind === "table" && row !== undefined) {
      const name = block.rows[Number(row)]?.cells.find((cell) => cell.source.trim())?.source;
      if (name) return short_text(name, 18);
    }
    if (block && block.kind !== "table" && block.kind !== "signature") return short_text(block.source.split(/[:：]/)[0], 18);
  }
  const first = line.split(" | ")[0];
  return short_text(first.split(/[:：]/)[0], 18);
}

/** 마우스 설명: 그 자리의 원문 줄과 번역본 줄을 함께 (2026-12-05 담당자 요청). 자리를 모르면 대조에서 받은 줄 그대로 */
function lines_of(blocks: DocBlock[], at: string | null, line: string) {
  if (at) {
    const [id, row] = at.split(":");
    const block = blocks.find((item) => item.id === id);
    const cells = block?.kind === "table" && row !== undefined ? block.rows[Number(row)]?.cells : undefined;
    if (cells) {
      const show = (side: "source" | "target") => short_text(cells.map((cell) => cell[side].trim() || "(빈칸)").join(" | "), 200);
      return `원문: ${show("source")}
번역본: ${show("target")}`;
    }
    if (block && block.kind !== "table" && block.kind !== "signature") return `원문: ${short_text(block.source, 200)}
번역본: ${short_text(block.target, 200) || "(빈칸)"}`;
  }
  return line;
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
  unconfirmed_pages,
  strict_columns,
  other_issues = 0,
  cell_rows = [],
  empty_cells = [],
  check_cells = [],
  cleared_cells = [],
  unjudged_langs = [],
}: {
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
  const check = useMemo(() => check_against_source(source_text, blocks, Boolean(missing_pages?.length), strict_columns), [source_text, blocks, missing_pages, strict_columns]);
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
      const folded = join_adjacent_fixes(edited.length ? split_fixes(values, edited).diff : unique_fixes(values), item.line);
      const words = cell_rows.find((row) => row.at === at)?.words ?? [];
      return [{ ...item, text: [...folded, ...words].join(", "), extra: folded.length - values.length, words: words.length }];
    });
  }, [split, checks, cell_rows]);
  // 원본 대조에 걸린 줄이 없는 칸의 고칠 곳(바뀐 낱말 등)도 한 칸 한 줄로 더한다
  const all_items: FixItem[] = [
    ...fix_items,
    ...cell_rows
      .filter((row) => !fix_items.some((item) => item.at === row.at) && row.diff.length + row.words.length > 0)
      .map((row) => ({ text: [...row.diff, ...row.words].join(", "), line: row.line, at: row.at, extra: 0, words: row.diff.length + row.words.length })),
  ];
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
          <span className={styles.fix_where} title={lines_of(blocks, item.at, item.full)}>{item.where || "-"}</span>
          <strong className={styles.fix_what} title={lines_of(blocks, item.at, item.full)}>{item.what}</strong>
          <span className={styles.fix_go}>{go(item.at)}</span>
        </li>
      ))}
      {items.length > 10 && <li className={styles.fix_more}>… 외 {items.length - 10}{unit}</li>}
    </ul>
  );
  const fix_rows = (items: FixItem[]) => rows(items.map((item) => ({ where: place_of(blocks, item.at, item.line), what: item.text, full: item.line, at: item.at })));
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
  const pages_note = `결과표가 그림이라 글자로 읽지 못했을 수 있어, 그 쪽 값은 자동 대조에서 빠집니다. 원본과 직접 비교해 주세요.${unconfirmed_pages?.length ? " 검수 완료 때 이 쪽을 원본과 대조했다고 확인하기 전까지 Word·PDF에 경고가 남습니다." : ""}`;
  // 초록 '모두 일치'·빨강·주황 어느 줄과도 함께 보인다 (초록만 보고 이 쪽을 놓치지 않게)
  const partial = pages.length ? (
    <span className={styles.check_scope} title={pages_note}>
      {pages.join("·")}쪽 이미지: 숫자·결과는 원본과 직접 확인
    </span>
  ) : null;
  // 원본 글자를 읽지 못한 원본(사진·스캔 PDF, 보안 설정 PDF)은 자동 비교를 하지 않는다.
  // 고칠 곳이 없는데 문구가 늘 떠 있어 오류처럼 보인다는 요청으로 줄에는 표시하지 않고, ⓘ 설명에만 남긴다 (TranslationPane)
  // 판정 낱말을 대조하지 못하는 언어: 검출·불검출이 바뀌어도 잡지 못하므로 '모두 일치' 대신 직접 확인 한 줄
  const lang_note = unjudged_langs.length ? 1 : 0;
  const lang_full = `${unjudged_langs.join("·")}는 검출·불검출·적합·음성 같은 판정 낱말을 프로그램이 읽지 못해, 판정이 원문과 바뀌어도 자동으로 잡지 못합니다. 결과 칸마다 원본과 같은 판정인지 직접 확인해 주세요.`;
  const lang_section =
    lang_note > 0 ? (
      <span className={styles.source_amber} title={lang_full}>
        <b>직접 확인 — 판정 (자동 대조가 안 되는 언어)</b>
        {rows([{ where: unjudged_langs.join("·"), what: "검출·불검출·적합 등 결과가 원본과 같은지 확인", full: lang_full, at: null }], "줄")}
      </span>
    ) : null;
  if (!check.available) {
    // 원본 글자를 읽지 못한 원본(그림·스캔 PDF): 원본 파일과는 비교하지 못하므로 칸 [자세히]의 고칠 곳·직접 확인을 모아
    // 글자 원본과 같은 모양('고칠 곳 N [자세히]' → 칸마다 한 줄 + [바로 가기])으로 보인다
    const cell_red = cell_rows.reduce((sum, row) => sum + row.diff.length + row.words.length, 0);
    const cell_amber = check_cells.reduce((sum, cell) => sum + cell.count, 0) + lang_note;
    // 원본 파일과 비교하지 못했다는 것을 회색 한 줄로 늘 알린다: 표시가 없으면 '문제 없음'으로 오해할 수 있어서 (빨강·주황이 아니라 오류로 보이지 않게)
    const scope = (
      <span className={styles.check_scope} title="사진·스캔 PDF(또는 보안이 걸린 PDF)라 원본 글자를 읽지 못해 원본 파일과는 비교하지 않았습니다. 숫자·단위·LOT·결과는 원본을 보고 직접 확인해 주세요.">
        이미지 원본: 숫자·결과는 원본과 직접 확인
      </span>
    );
    if (!cell_red && !cell_amber) return scope;
    const red_rows = cell_rows.filter((row) => row.diff.length + row.words.length > 0);
    return (
      <span className={styles.source_check}>
        <button type="button" className={styles.issue_text} data-tone={cell_red ? undefined : "amber"} aria-expanded={open} onClick={() => set_open((value) => !value)}>
          {cell_red > 0 && <span className={styles.check_bad}>고칠 곳 {cell_red}</span>}
          {cell_red > 0 && cell_amber > 0 && " · "}
          {cell_amber > 0 && <span className={styles.check_warn}>직접 확인 {cell_amber}</span>}{" "}
          <span className={styles.issue_more}>{open ? "닫기" : "자세히"}</span>
        </button>{" "}
        {scope}
        {open && (
          <span className={styles.source_detail}>
            {red_rows.length > 0 && (
              <span>
                <b>고칠 곳</b>
                {rows(red_rows.map((row) => ({ where: place_of(blocks, row.at, row.line), what: [...row.diff, ...row.words].join(", "), full: row.line, at: row.at })))}
              </span>
            )}
            {check_cells.length > 0 && (
              <span className={styles.source_amber}>
                <b>직접 확인</b>
                {rows(check_cells.map((cell) => ({ where: place_of(blocks, cell.at, cell.line), what: cell.what.join(", "), full: cell.line, at: cell.at })), "칸")}
              </span>
            )}
            {lang_section}
          </span>
        )}
      </span>
    );
  }
  // 원본 대조로 걸린 값(core)과, 그 밖의 고칠 곳(바뀐 낱말 등)을 모두 '고칠 곳'으로 센다
  const core_red = split.count + word_count + check.ai_source.length;
  const red = core_red + added;
  const unverified = check.pair_unverified.length;
  const lost = check.missing_lines.length;
  const manual = check.result_unverified.length;
  const unread = split.places.length;
  const empty = empty_cells.length;
  const cleared = cleared_cells.filter((cell) => !split.places.includes(cell.at));
  const amber = unverified + lost + manual + unread + cleared.length + empty + lang_note;
  // AI가 못 읽은 곳 한 줄 = 한 칸: [어디] [채울 값(원본 대조의 빠진 값), 없으면 원본을 보고 적기] [바로 가기]
  const unread_rows = rows(
    split.places.map((at) => {
      const line = split.unread_fixes.find((fix) => fix.at === at)?.line ?? "";
      const fill = join_adjacent_fixes(split.unread_fixes.filter((fix) => fix.at === at).map((fix) => fix.text), line);
      return { where: place_of(blocks, at, line), what: fill.length ? fill.join(", ") : "원본 파일을 보고 값을 적어 넣기", full: line, at };
    }),
  );
  if (!red && !amber) {
    // 원본 대조는 숫자·판정 같은 값만 본다. 같은 줄에 다른 경고(처음 번역과 다름 등)가 있으면 '모두 일치'(초록)가 '문제 없음'으로 읽혀
    // 헷갈리므로, 그때는 대조한 범위만 회색으로 알린다
    if (other_issues > 0) {
      return (
        <>
          <span className={styles.check_scope} title="숫자·단위·날짜·부등호·LOT, 시험 결과(검출·불검출·적합·음성 등), 칸 위치, 시험명–결과 짝은 업로드한 원본 파일과 같습니다. 낱말·철자는 원본 대조로 가릴 수 없어, 앞의 빨강·주황 표시를 따로 확인해 주세요.">숫자·결과(검출·적합 등)는 원본과 일치</span>
          {partial}
        </>
      );
    }
    return (
      <>
        <span className={styles.check_ok} title="숫자·단위·날짜·부등호·판정·LOT, 칸 위치, 시험명–결과 짝이 모두 업로드한 원본 파일과 같습니다.">원본 파일과 모두 일치</span>
        {partial}
      </>
    );
  }
  return (
    <span className={styles.source_check}>
      <button type="button" className={styles.issue_text} data-tone={red ? undefined : "amber"} aria-expanded={open} onClick={() => set_open((value) => !value)}>
        {/* 한 줄에 묶여도 문구마다 제 색: 빨강은 '원문과 다른 곳'만, 나머지는 주황 */}
        {[
          // 빨강은 '고칠 곳' 하나 (원문과 다른 값 + 처음 번역에서 바뀐 낱말). 칸 아래 '고칠 곳 N'과 같은 말
          red ? { text: `고칠 곳 ${split.count + word_count + added + (split.count ? 0 : check.ai_source.length)}`, red: true } : null,
          // 주황은 '직접 확인' 하나 (AI가 못 읽음·판정·빠진 줄·빈 칸·그림 쪽). 무엇을 볼지는 [자세히]에 이유별로
          amber ? { text: `직접 확인 ${amber}`, red: false } : null,
        ]
          .filter((part): part is { text: string; red: boolean } => part !== null)
          .map((part, index) => (
            <span key={part.text}>
              {index > 0 && " · "}
              <span className={part.red ? styles.check_bad : styles.check_warn}>{part.text}</span>
            </span>
          ))}{" "}
        <span className={styles.issue_more}>{open ? "닫기" : "자세히"}</span>
      </button>
      {/* 원본 대조 값은 맞고 바뀐 낱말만 있을 때 붙이던 회색 '숫자·결과(검출·적합 등)는 원본과 일치'는 뺐다(2026-12-04 담당자 요청):
          '고칠 곳 N'과 함께 보이면 줄이 둘이라 복잡하고, 무엇을 고칠지는 [자세히]에 나온다 */}
      {partial}
      {open && (
        <span className={styles.source_detail}>
          {unread + cleared.length > 0 && (
            <span className={styles.source_amber} title="AI가 원본의 이 부분을 읽지 못해 [원문 확인 필요]로 남긴 곳입니다. 원본 파일을 보고 채울 값을 적어 넣으세요.">
              <b>직접 확인 — AI가 못 읽음 (채울 값)</b>
              {unread_rows}
              {cleared.length > 0 && rows(cleared.map((cell) => ({ where: place_of(blocks, cell.at, cell.line), what: "[원문 확인 필요]만 지움 — 원본을 보고 값 채우기", full: cell.line, at: cell.at })), "칸")}
            </span>
          )}
          {all_items.length > 0 && (
            <span>
              <b>고칠 곳</b>
              {fix_rows(all_items)}
            </span>
          )}
          {check.column_mismatch.length > 0 && (
            <span>
              <b>다른 칸에 들어간 값</b>
              {pair_rows(check.column_mismatch)}
            </span>
          )}
          {check.pair_mismatch.length > 0 && (
            <span>
              <b>다른 시험명에 붙은 결과</b>
              {pair_rows(check.pair_mismatch)}
            </span>
          )}
          {check.ai_source.length > 0 && (
            <span>
              <b>AI가 원문을 다르게 옮겨 적은 값</b>
              {value_rows(check.ai_source, "source")}
            </span>
          )}
          {manual > 0 && (
            <span className={styles.source_amber} title="한 칸(문단)에 여러 시험의 판정이 있어 어느 판정이 어느 시험의 것인지, 또는 원문의 부정어(No·not 등)가 뒤의 판정까지 해당하는지 자동으로 가릴 수 없습니다. 원본과 같은 판정(검출·불검출·음성·양성 등)이 붙었는지 직접 확인해 주세요.">
              <b>직접 확인 — 판정</b>
              {pair_rows(check.result_unverified)}
            </span>
          )}
          {lost > 0 && (
            <span className={styles.source_amber}>
              <b>직접 확인 — 번역에 없는 원본 줄</b>
              {rows(check.missing_lines.map((line) => ({ where: "", what: line, full: line, at: null })), "줄")}
            </span>
          )}
          {unverified > 0 && (
            <span className={styles.source_amber}>
              <b>직접 확인 — 시험명</b>
              {pair_rows(check.pair_unverified)}
            </span>
          )}
          {empty > 0 && (
            <span className={styles.source_amber}>
              <b>직접 확인 — 번역이 빈 칸</b>
              {rows(empty_cells.map((cell) => ({ where: place_of(blocks, cell.at, cell.line), what: "번역을 적어 넣기", full: cell.line, at: cell.at })), "칸")}
            </span>
          )}
          {lang_section}
        </span>
      )}
    </span>
  );
}

export function TranslationPane({
  blocks,
  source_text,
  missing_pages,
  unconfirmed_pages,
  strict_columns,
  unjudged_langs,
  on_change,
  header,
  bar,
  empty,
  working,
  target_lang,
  source_lang,
  doc_gen = 0,
}: {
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
  on_change: (blocks: DocBlock[]) => void;
  header: ReactNode;
  /** 머리줄 아래 작업 줄 (사용 국가 · 임시 저장 · 검수 완료 · 내보내기) */
  bar?: ReactNode;
  empty: ReactNode;
  /** AI 번역 중 안내: 번역본이 없으면 빈 칸 안내 대신, 있으면 지금 번역문 위에 겹쳐 가운데에 */
  working?: ReactNode;
  /** 번역 언어 (서명 칸 글을 그 언어로) */
  target_lang: string;
  /** 원본 언어 (한국어 원본이면 [한국어 함께]를 숨긴다 — 원문이 이미 한국어) */
  source_lang?: string;
  /** 번역문이 통째로 바뀔 때(AI 다시 번역·다른 번역본 열기·삭제) 늘어나는 수. 바뀌면 펜 되돌리기 기록을 비운다 */
  doc_gen?: number;
}) {
  const zoom = useZoom();
  const [show_source, set_show_source] = useState(true);
  // [한국어 함께] (2026-12-08 담당자 요청): 번역문 아래에 한국어 뜻(AI, 참고용). 번역본·내보낸 파일에는 넣지 않는다
  const gloss_ok = target_lang !== "ko" && source_lang !== "ko";
  const [show_gloss, set_show_gloss] = useState(false);
  // 크게 보기에서는 한국어 뜻 줄·[한국어 함께]를 숨긴다 (2026-12-08 담당자 요청). 체크 상태는 그대로라 작게 보면 다시 보임
  const gloss_on = gloss_ok && show_gloss && !zoom.expanded;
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
  const gloss_line = (text: string) => {
    if (!gloss_on || !needs_gloss(text)) return null;
    const korean = gloss[gloss_key_of(target_lang, text)];
    if (korean !== undefined) return <div className={styles.gloss_hint}>{korean}</div>;
    if (gloss_busy) return null;
    return <div className={`${styles.gloss_hint} ${styles.gloss_missing}`}>한국어 뜻 없음 (고친 글은 위 [한국어 뜻 만들기])</div>;
  };
  const checks = useMemo(() => verify_blocks(blocks, target_lang), [blocks, target_lang]);
  // 위 대조 줄 수: 칸 수가 아니라 칸 [자세히]의 고칠 곳 수를 더한다
  // '원문과 다른 곳 N' = 칸의 '원문과 다름' 고칠 곳 (AI가 못 읽은 칸은 'AI가 못 읽은 곳'으로 따로), '처음 번역과 다른 곳 N' = 칸의 '처음 번역과 다름' 고칠 곳
  const cell_list = useMemo(() => {
    const out: (CellRow & { has_value: boolean })[] = [];
    const add = (key: string, source: string, target: string) => {
      const issues = checks.get(key) ?? [];
      const fixes = cell_fixes(issues, source, target);
      // AI가 못 읽은 칸의 값은 'AI가 못 읽은 곳'(주황)으로 따로 센다
      const unread = issues.some((issue) => issue.kind === "unclear");
      const has_value = !unread && issues.some((issue) => issue.kind !== "empty" && issue.kind !== "unclear" && issue.kind !== "pair_check" && issue.kind !== "edited");
      const diff = has_value ? (fixes.diff.length ? fixes.diff : ["원문과 다른 값 — 칸에서 확인"]) : [];
      if (diff.length || fixes.words.length) out.push({ at: key, line: source, diff, words: fixes.words, has_value });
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
          .map((issue) => (issue.key.startsWith("name_check:") ? "시험명" : issue.key.startsWith("neg_check:") ? "부정 범위" : "판정 짝")),
        ...(empty ? ["번역을 적어 넣기"] : []),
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

  const set_text = (id: string, value: string) => on_change(blocks.map((block) => (block.id === id && block.kind !== "table" ? { ...block, target: value } : block)));
  // 칸 이미지 넣기·빼기 (빼면 image 항목을 없앤다)
  // 펜으로 직접 그리기 (2026-12-08): null이면 꺼짐. 되돌리기는 이번에 그리고 지운 것만
  const [pen, set_pen] = useState<PenState | null>(null);
  // 되돌리기 기록은 그 기록을 만든 번역문(doc_gen)에서만 쓴다 (PR #44 리뷰: 다시 번역한 뒤 되돌리기를 누르면
  // 앞 번역문에서 지운 서명 획이 새 번역문에 되살아났다. 칸 id(b1, b2…)가 새 번역에서도 같아서)
  const [undo_box, set_undo_box] = useState<{ gen: number; list: InkUndo[] }>({ gen: doc_gen, list: [] });
  const undo = undo_box.gen === doc_gen ? undo_box.list : [];
  const set_undo = (list: InkUndo[]) => set_undo_box({ gen: doc_gen, list });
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
  // 칸 오른쪽 아래 [✎ 펜]으로 켠다 (2026-12-08 담당자 요청 — 맨 위 대신 [+ 이미지] 옆에)
  // 펜 도구 줄은 [✎ 펜]을 누른 칸 바로 아래에 (2026-12-08 담당자 요청), 그 칸이 화면 아래로 벗어나면 번역본 칸 아래쪽에 붙어 계속 보임
  const [pen_at, set_pen_at] = useState<string | null>(null);
  const start_pen = (id: string) => {
    set_pen_at(id);
    set_pen((current) => current ?? { tool: "pen", color: pen_colors[0].value, width: pen_widths[1].value });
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
  const undo_ink = () => {
    const last = undo.at(-1);
    if (!last) return;
    set_undo(undo.slice(0, -1));
    const strokes = ink_of(last.id);
    // 그린 획 되돌리기: 그 칸의 마지막 획이 그때 그린 획일 때만 뺀다 (다른 경로로 칸이 바뀌었으면 건드리지 않음)
    if (last.kind === "add") {
      const top = strokes.at(-1);
      if (top && JSON.stringify(top) === JSON.stringify(last.stroke)) write_ink(last.id, strokes.slice(0, -1));
    } else write_ink(last.id, [...strokes.slice(0, last.index), last.stroke, ...strokes.slice(last.index)]);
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
    set_undo([]);
    on_change(next);
  };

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
  const ignore_text = (id: string, keys: string[]) =>
    on_change(blocks.map((block) => (block.id === id && block.kind !== "table" ? { ...block, ignored: [...(block.ignored ?? []), ...keys] } : block)));
  const ignore_cell = (id: string, r: number, c: number, keys: string[]) =>
    on_change(
      blocks.map((block) =>
        block.id === id && block.kind === "table"
          ? { ...block, rows: block.rows.map((row, ri) => (ri === r ? { ...row, cells: row.cells.map((cell, ci) => (ci === c ? { ...cell, ignored: [...(cell.ignored ?? []), ...keys] } : cell)) } : row)) }
          : block,
      ),
    );
  const set_cell = (id: string, r: number, c: number, value: string, align?: "left") =>
    on_change(
      blocks.map((block) =>
        block.id === id && block.kind === "table"
          ? { ...block, rows: block.rows.map((row, ri) => (ri === r ? { ...row, cells: row.cells.map((cell, ci) => (ci === c ? { ...cell, target: value, ...(align ? { align } : {}) } : cell)) } : row)) }
          : block,
      ),
    );

  // 원본 파일과 비교해 다른 곳이 있는지 (있으면 칸 단위 '숫자가 바뀐 칸' 표시는 겹치므로 줄에 따로 세지 않는다)
  const source_check = useMemo(() => check_against_source(source_text, blocks, Boolean(missing_pages?.length), strict_columns), [source_text, blocks, missing_pages, strict_columns]);
  const source_red = source_check.available && split_unread(source_check, blocks).count + source_check.ai_source.length > 0;
  // 위 '고칠 곳 N' = 칸 [자세히] '고칠 곳'의 합. 원본 파일 대조에 걸린 값이 있으면 칸 단위 값은 그쪽과 겹치므로 빼고, 바뀐 낱말은 늘 센다
  const cell_rows: CellRow[] = cell_list.map((row) => ({ ...row, diff: source_red ? [] : row.diff }));

  // 색 뜻(원본 글자를 읽지 못했으면 자동 비교를 하지 않은 이유)은 '번역본' 제목 오른쪽 ⓘ에 마우스를 올리면 보인다
  const info = (
    <span
      className={styles.check_help}
      tabIndex={0}
      title={
        source_text?.trim()
          ? [
              "빨강 '고칠 곳' — 원본과 다르게 옮긴 곳입니다.",
              "   숫자·단위·날짜·LOT·이하/이상·결과(합격·음성·불검출 등)가 원본과 다르거나,",
              "   AI 번역의 글자가 바뀐 곳입니다. 원본과 같게 고쳐 주세요.",
              "주황 '직접 확인' — 프로그램이 맞는지 정할 수 없는 곳입니다.",
              "   원본을 보고 맞는지 확인해 주세요. 틀렸다는 뜻은 아닙니다.",
              "초록 '원본 파일과 모두 일치' — 숫자·결과 등이 원본과 모두 같습니다.",
              "",
              "[자세히]: 어디를 어떻게 고칠지 보기 · [바로 가기]: 그 칸으로 이동",
              "문제가 없으면 칸의 [이 경고 무시]를 누르세요.",
            ].join("\n")
          : [
              "이 원본은 사진·스캔 PDF(또는 보안이 걸린 PDF)라 원본 글자를 읽지 못해, 원본 파일과는 비교하지 않았습니다.",
              "그래서 초록 '모두 일치'는 나오지 않습니다.",
              "",
              "빨강 '고칠 곳'·주황 '직접 확인'은 AI가 읽은 원문과 번역을 비교한 결과입니다.",
              "표시가 없어도 원본과 맞다는 뜻은 아닙니다. 숫자·단위·LOT·결과는 원본을 보고 직접 확인해 주세요.",
            ].join("\n")
      }
      aria-label={source_text?.trim() ? "표시 색의 뜻" : "자동 비교를 하지 않은 이유"}
    >
      ⓘ
    </span>
  );

  const starts = page_starts(blocks);
  const render_block = (block: DocBlock) => {
    if (block.kind === "table") {
      const columns = Math.max(1, ...block.rows.map((row) => row.cells.length));
      const image = block_image_of(block);
      const strokes = block_ink_of(block);
      return (
        <BlockImageEditor key={block.id} image={image} place={image ? image_place(block, image) : "below"} signature={false} ink_id={block.id} ink={ink_at(strokes, "")} on_pen={() => start_pen(block.id)} on_change={(next) => set_image(block.id, next)}>
        {/* 표 글 정렬은 AI가 원본을 보고 정한 대로 (2026-12-08) */}
        <table className={`${styles.doc_table} ${styles.edit_table}`} data-align={table_align_of(block) ?? undefined}>
          <tbody>
            {block.rows.map((row, r) => (
              <tr key={r}>
                {Array.from({ length: columns }, (_, c) => {
                  const cell = row.cells[c];
                  const Cell = row.header ? "th" : "td";
                  if (!cell) return <Cell key={c} />;
                  const issues = shown_issues(checks.get(cell_key(block.id, r, c)));
                  // 이 칸만 정렬을 바꾼 경우(앞 여백을 Backspace로 지움)는 그 칸 번역 글만 그 정렬로 (원문 줄·한국어 뜻 줄은 표 정렬 그대로 — 담당자 요청)
                  const align = cell_align_of(block, cell);
                  const own_align = cell.align ? { textAlign: align ?? "left" } as const : undefined;
                  return (
                    <Cell key={c} data-loc={cell_key(block.id, r, c)} data-issue={issues.length ? issue_tone(issues) : undefined} onMouseDown={focus_cell_text}>
                      {show_source && cell.source && <div className={styles.source_hint}>{cell.source}</div>}
                      {/* 펜 획은 이 표 칸 번역 글 왼쪽 위 기준 (원문·한국어 뜻·경고 줄이 있어도 인쇄·Word와 같은 칸에 남게, PR #44 리뷰) */}
                      <div className={styles.ink_cell} data-ink={block.id} data-ink-cell={`${r}:${c}`}>
                        <InkLayer strokes={ink_at(strokes, `${r}:${c}`)} />
                        <EditText value={cell.target} on_change={(value) => set_cell(block.id, r, c, value)} label={`표 ${r + 1}행 ${c + 1}열 번역`} align={align} on_unalign={(value) => set_cell(block.id, r, c, value, "left")} style={own_align} />
                      </div>
                      {gloss_line(cell.target)}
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
    const kind_class = block.kind === "title" ? styles.edit_title : block.kind === "heading" ? styles.edit_heading : "";
    return (
      <div key={block.id} className={`${styles.edit_block} ${kind_class}`} data-loc={block.id} data-issue={issues.length ? issue_tone(issues) : undefined}>
        {show_source && block.source && <div className={styles.source_hint}>{block.kind === "bullet" ? `• ${block.source}` : block.source}</div>}
        {/* 서명 칸: 처음에는 번역 언어의 '서명·직인: ____' 빈 자리, 담당자가 고칠 수 있다. 내보낸 파일에 그대로 들어간다.
            칸마다 이미지(서명 칸은 직인·서명, 다른 칸은 로고·인증 마크 등)를 하나 넣을 수 있다 */}
        <BlockImageEditor
          image={image}
          place={image ? image_place(block, image) : block.kind === "signature" ? "line" : "below"}
          signature={block.kind === "signature"}
          ink_id={block.id}
          ink={block_ink_of(block)}
          on_pen={() => start_pen(block.id)}
          text={block.kind === "signature" ? signature_text(block.target, target_lang) : block.target}
          on_change={(next) => set_image(block.id, next)}
        >
          {block.kind === "signature" ? (
            <EditText value={signature_text(block.target, target_lang)} on_change={(value) => set_text(block.id, value)} label="서명 칸" />
          ) : (
            <EditText value={block.target} on_change={(value) => set_text(block.id, value)} label="번역문" />
          )}
        </BlockImageEditor>
        {gloss_line(block.kind === "signature" ? signature_text(block.target, target_lang) : block.target)}
        {issues.length > 0 && (
          <IssueNotes
            issues={issues}
            source={block.source}
            target={block.kind === "signature" ? signature_text(block.target, target_lang) : block.target}
            base_target={block.kind === "signature" && block.ai_target === undefined ? signature_text(signature_note, target_lang) : (block.ai_target ?? block.saved_target)}
            on_ignore={(keys) => ignore_text(block.id, keys)}
            // 서명 칸의 처음 글은 저장된 표시(보일 때 번역 언어의 빈 자리 글)
            on_restore={() => set_text(block.id, block.kind === "signature" && block.ai_target === undefined ? signature_note : (block.ai_target ?? block.saved_target ?? block.target))}
          />
        )}
      </div>
    );
  };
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
            <label className={styles.check_label} title="번역문 위에 원문을 작게 보여 줍니다">
              <input type="checkbox" checked={show_source} onChange={(event) => set_show_source(event.target.checked)} />
              원문 함께
            </label>
            {gloss_ok && !zoom.expanded && (
              <label className={styles.check_label} title={"번역문 아래에 한국어 뜻을 작게 보여 줍니다 (AI가 옮긴 참고용).\n처음 켤 때 AI를 한 번 부르고, 뜻은 이 브라우저에만 저장됩니다. 번역본·내보낸 파일에는 들어가지 않습니다."}>
                <input type="checkbox" checked={show_gloss} onChange={(event) => toggle_gloss(event.target.checked)} />
                한국어 함께
              </label>
            )}
            {gloss_on && gloss_busy && <span className={styles.gloss_status}>한국어 뜻 만드는 중…</span>}
            {gloss_on && !gloss_busy && gloss_error && (
              <span className={`${styles.gloss_status} ${styles.gloss_error}`} title={gloss_error} role="alert">
                한국어 뜻 실패
              </span>
            )}
            {gloss_on && !gloss_busy && gloss_missing.length > 0 && (
              <button type="button" className={styles.gloss_make} onClick={() => void make_gloss(gloss)} title={gloss_error || "뜻이 없는 칸(고친 글 등)만 AI로 한국어 뜻을 만듭니다"}>
                {gloss_error ? "한국어 뜻 다시 시도" : `한국어 뜻 만들기 (${gloss_missing.length})`}
              </button>
            )}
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
      ) : (
        <>
          {/* 대조 줄: 보여 줄 표시가 있을 때만 (원본 글자를 읽지 못했고 칸 경고도 없으면 줄을 비워 두지 않는다) */}
          {/* 대조 줄은 늘 보인다: 글자 원본은 초록·빨강·주황, 그림 원본은 회색 '원본 파일과 비교하지 못함' */}
          {(

          <div className={styles.notice_bar} style={{ borderRadius: 0, position: "sticky", top: 0, zIndex: 6 }}>
            <span className={styles.check_bar}>
              {/* 같은 실수를 두 번 세지 않게: 원본 파일과 비교한 결과에 다른 곳이 있으면 그 표시('원본 파일과 다른 값')만 보여 주고,
                  원본 파일 비교가 불가능하거나(사진 원본) 거기서 다른 곳이 없을 때만 칸 단위 표시를 보여 준다. 표 안의 빨간 칸 표시는 그대로 */}
              {/* 같은 실수가 상황마다 '숫자가 바뀐 칸'·'원본 파일과 다른 값'으로 이름이 달라 헷갈려서, 칸의 '원문과 다름'에 맞춰 '원문과 다른 곳'으로 통일 */}
              {/* 빨강은 '고칠 곳' 하나 (원문과 다른 값 + 처음 번역에서 바뀐 낱말). 원본 파일과 대조할 수 있으면 그 줄(SourceCheckLine)이 고칠 곳 목록과 함께 보인다 */}
              {/* 빨강 '고칠 곳'·주황 '직접 확인'은 원본 글자를 읽을 수 있든 없든 SourceCheckLine 한 줄로 ([자세히]에 칸마다 [바로 가기]) */}
              <SourceCheckLine source_text={source_text} blocks={blocks} checks={checks} missing_pages={missing_pages} unconfirmed_pages={unconfirmed_pages} strict_columns={strict_columns}
                other_issues={0}
                cell_rows={cell_rows}
                empty_cells={check_list.filter((item) => item.empty)}
                check_cells={check_list}
                cleared_cells={check_list.filter((item) => item.cleared)}
                unjudged_langs={unjudged_langs}
              />
            </span>
          </div>
          )}
          <div className={`${styles.doc}${pen ? ` ${styles.doc_pen}` : ""}`} style={{ ["--zoom" as string]: zoom.zoom }}>
            {pen && (
              <PenOverlay
                pen={pen}
                ink_of={ink_of}
                on_ink={(id, strokes, step) => {
                  write_ink(id, strokes);
                  set_undo_box((box) => ({ gen: doc_gen, list: [...(box.gen === doc_gen ? box.list : []), step].slice(-200) }));
                }}
              />
            )}
            {blocks.map((block) => {
              // 원본 쪽이 바뀌는 곳에 '2쪽' 구분선. 그림으로 된 쪽(missing_pages)이면 회색 '이미지 쪽: 숫자·결과는 원본과 직접 확인' (내보낸 파일에는 넣지 않음, 2026-12-08 주황 → 회색)
              const page = starts.get(block.id);
              const image_page = page !== undefined && (missing_pages ?? []).includes(page);
              const mark = page !== undefined && (
                <div className={styles.page_mark} data-loc={page_loc(page)} data-image={image_page ? "" : undefined} title={image_page ? "원본에서 결과표가 그림으로 된 쪽입니다. 이 쪽 값은 자동 대조에서 빠지니 원본과 눈으로 비교해 주세요." : undefined}>
                  <span>{page}쪽{image_page ? " · 이미지 쪽: 숫자·결과는 원본과 직접 확인" : ""}</span>
                </div>
              );
              const bar_here = pen && (pen_at === block.id || (!blocks.some((item) => item.id === pen_at) && block === blocks.at(-1)));
              return (
                <Fragment key={block.id}>
                  {mark}
                  {render_block(block)}
                  {bar_here && <PenBar pen={pen} on_pen={set_pen} can_undo={undo.length > 0} on_undo={undo_ink} has_ink={has_ink} on_clear={clear_ink} on_close={() => set_pen(null)} />}
                </Fragment>
              );
            })}
          </div>
        </>
      )}
    </Pane>
  );
}
