// 원본 PDF를 화면에서 직접 그린다 (2026-12-08 담당자 요청 — 브라우저 PDF 보기는 쪽을 틀 폭보다 훨씬 작게 그려
// 원본 칸에 작게 보였음. 쪽 크기가 제각각인 스캔 PDF는 가장 큰 쪽 기준으로 맞춰지기도 함).
// 이미 쓰는 unpdf(pdf.js)를 브라우저에서 불러 쪽마다 캔버스에 그린다. 파일은 이 브라우저 안에서만 읽고 서버로 보내지 않는다.
import type { getDocumentProxy } from "unpdf";

type PdfProxy = Awaited<ReturnType<typeof getDocumentProxy>>;
export type PdfPageSize = { width: number; height: number };
export type PdfDoc = { proxy: PdfProxy; sizes: PdfPageSize[] };

/** 화면에 그릴 최대 쪽수 (쪽은 보이는 것만 그려서 많아도 무겁지 않다) */
export const pdf_max_pages = 200;
/** 한 쪽 캔버스 최대 화소 수 (크게 확대해도 메모리가 넘치지 않게) */
const max_canvas_pixels = 16_000_000;

/** PDF를 열고 쪽마다 크기(회전 반영, pt)를 읽는다. 열 수 없으면(암호·깨진 파일) 오류 */
export async function open_pdf(file: Blob): Promise<PdfDoc> {
  const { getDocumentProxy, registerImageDecoders } = await import("unpdf");
  // JPEG2000·JBIG2·CCITT 그림을 푸는 해독기를 등록한다 (PR #44 리뷰: JPEG2000으로 된 스캔 PDF가 흰 쪽으로 나왔음.
  // 등록하지 않으면 pdf.js가 그 그림을 건너뛴다). 해독기는 그런 그림이 처음 나올 때 불러온다
  registerImageDecoders();
  const proxy = await getDocumentProxy(new Uint8Array(await file.arrayBuffer()));
  const sizes: PdfPageSize[] = [];
  const count = Math.min(proxy.numPages, pdf_max_pages);
  for (let number = 1; number <= count; number++) {
    const page = await proxy.getPage(number);
    const viewport = page.getViewport({ scale: 1 });
    sizes.push({ width: viewport.width, height: viewport.height });
  }
  return { proxy, sizes };
}

/**
 * 한 쪽을 캔버스에 그린다. 화면 폭(px) × 기기 배율(최대 2)로 선명하게, 화소 수는 상한까지.
 * 돌려준 cancel()을 부르면 그리던 것을 멈춘다 (확대·축소로 다시 그릴 때)
 */
export function render_pdf_page(doc: PdfDoc, index: number, canvas: HTMLCanvasElement, css_width: number) {
  let task: { cancel: () => void; promise: Promise<void> } | null = null;
  let cancelled = false;
  const done = (async () => {
    const page = await doc.proxy.getPage(index + 1);
    if (cancelled) return;
    const base = page.getViewport({ scale: 1 });
    let scale = (css_width / base.width) * Math.min(window.devicePixelRatio || 1, 2);
    const pixels = base.width * scale * base.height * scale;
    if (pixels > max_canvas_pixels) scale *= Math.sqrt(max_canvas_pixels / pixels);
    const viewport = page.getViewport({ scale });
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    task = page.render({ canvas, viewport });
    await task.promise;
  })().catch(() => {
    // 그리다 멈춘 것(다시 그리기)·그리지 못한 쪽은 빈 흰 쪽으로 둔다
  });
  return {
    done,
    cancel: () => {
      cancelled = true;
      task?.cancel();
    },
  };
}
