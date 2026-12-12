"use client";

// 번역본 이미지 넣기·바꾸기·빼기 (2026-12-07 서명 칸 회사 직인·서명 → 2026-12-08 모든 칸: 로고·인증 마크·제품 사진 등을 문단 사이 아무 곳에).
// 모든 칸(서명 칸도, 2026-12-08)은 마우스를 올리거나 그 칸을 고칠 때 칸 오른쪽 아래에 [+ 이미지]가 나온다.
// 누르면 창이 열려, 등록해 둔 이미지(회사 직인·로고)를 누르거나 새 이미지를 올린다(2026-12-08 [✎ 직접 그리기]는 담당자 요청으로 뺌. 넣을 때 '자주 쓰는 이미지로 등록'이 기본으로 켜짐).
// 넣은 이미지는 고른 자리에 보이고, 내보낸 Word·PDF에도 같은 자리에 들어간다. 저장은 다른 수정처럼 [임시 저장]·[검수 완료]로.
// 자리: 서명 칸은 'Signature: ____'의 밑줄 위(글 고치는 칸 안에서 겹쳐 보임), 다른 칸은 칸 아래에 처음 넣고, 이미지를 눌러 선택한 뒤 끌어서 아무 곳으로 옮긴다.
// 크기: 모서리 손잡이(비율 그대로)·오른쪽 테두리(가로만)·아래 테두리(세로만)를 끌어 바꾼다(가로 2~170mm, 세로 2~250mm). 화면에도 내보낼 크기(mm) 그대로.
// 2026-12-08 담당자 요청으로 '자리'·'정렬'·'크기' 줄은 뺐다(끌어 옮기기·손잡이로 같은 일). 바꾼 것이 있으면 [원래 자리로]·[원래 비율]·[기본 크기]만 보인다.
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { CoaDialog } from "./coa_dialog";
import { image_offset, image_offset_limit_mm, keep_image_spot, signature_room_mm, signature_height_range, signature_image_mm, signature_line_drop_mm, signature_width_range, split_signature_blank, type ImagePlace, type InkStroke, type SignatureImage } from "./coa_document";
import { InkLayer } from "./coa_ink";
import { pdf_geometry } from "./coa_page_lines";
import { add_seal, auto_seal_image, image_file_of, list_seals, max_seals, paste_hint, pasted_kind, read_seal_image, remove_seal, seal_accept, SealError, type Seal, type SealCrop } from "./coa_seal";
import styles from "./coa.module.css";

/** 크기 바꾸기: 가로(mm), 세로를 따로 정하면 height_mm */
export type ImageSize = { width_mm: number; height_mm?: number; offset_x_mm?: number; offset_y_mm?: number };
const image_alt = (image: SignatureImage, signature: boolean) => `${signature ? "서명 칸" : "번역본"} 이미지${image.name ? `: ${image.name}` : ""}`;
const align_class = (image: SignatureImage) => (image.align === "center" ? styles.image_center : image.align === "right" ? styles.image_right : "");

/**
 * 이미지 한 장 (내보낼 크기 mm 그대로, 정렬·옮긴 거리 반영).
 * on_resize가 있으면 Word에 붙인 그림처럼 손잡이를 끌어 크기를 바꾼다(놓을 때 한 번 저장, 2026-12-08): 네 모서리 = 비율 그대로, 좌우 변 = 가로만, 위아래 변 = 세로만 — 누른 쪽의 반대쪽 변은 화면에서 그 자리에 고정
 * on_move가 있으면 누르면 선택(테두리·손잡이가 계속 보임)되고, 이미지를 끌면 자유롭게 옮긴다(원래 자리에서 mm, 놓을 때 저장).
 * 선택된 동안 화살표 키로 1mm(Shift 5mm)씩, Esc나 다른 곳을 누르면 선택 풀림 (2026-12-08 담당자 요청)
 */
/**
 * 화면에 그릴 mm: 번역본 확대·축소(--zoom)에 글과 같이 커지고 작아지게 (2026-12-08 — 100%가 아니면 글만 커져 PDF와 이미지·밑줄 사이가 달라 보였음).
 * 저장·내보내기 값은 그대로 mm.
 */
/** 크기 손잡이 네 모서리 (북서·북동·남서·남동) */
type Corner = "nw" | "ne" | "sw" | "se";
const corners: Corner[] = ["nw", "ne", "sw", "se"];

export const zoom_mm = (value: number) => `calc(${value}mm * var(--zoom, 1))`;

/** on_drop: 끌어 옮기거나 손잡이로 크기를 바꾼 뒤 놓은 그림의 화면 자리(크기를 바꿨으면 size도) — 칸에 매이지 않게 놓은 자리로 다시 붙인다 (2026-12-10) */
export type ImageDrop = (rect: DOMRect, size: ImageSize | null) => void;

// 끌어 놓은 이미지가 다른 칸으로 옮겨 붙으면 새로 그려져 선택이 풀린다 → 놓은 그림을 적어 두었다가 새로 그릴 때 다시 선택 (2026-12-10)
let reselect_after_drop: string | null = null;

/**
 * 떠 있는 이미지 기준점: 칸 상자([data-ink]) 왼쪽 위에서 칸 글이 시작하는 자리까지(px).
 * PDF·Word는 글(단락) 왼쪽 위가 기준인데 편집 화면은 글 칸 테두리·안쪽 여백만큼 안에서 글이 시작해 그만큼(약 1mm) 어긋났다 (2026-12-10 담당자 지적).
 * 표 칸은 0 (표 전체가 기준)
 */
export function text_origin(host: HTMLElement): { x: number; y: number } {
  if (host.querySelector("table")) return { x: 0, y: 0 };
  const area = host.querySelector("textarea");
  if (!area) return { x: 0, y: 0 };
  const box = host.getBoundingClientRect();
  const rect = area.getBoundingClientRect();
  const style = getComputedStyle(area);
  // 밑줄 위 이미지가 칸 위에 비워 둔 자리는 뺀다: 그 이미지를 끌어 떠 있는 이미지로 바꾸면 빈자리가 없어져 글이 올라가는데, 그만큼 이미지가 같이 튀지 않게
  const room = area.closest<HTMLElement>("[data-image-room]");
  const room_px = room && host.contains(room) ? parseFloat(getComputedStyle(room).paddingTop) || 0 : 0;
  return {
    x: rect.left - box.left + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft),
    y: rect.top - box.top + parseFloat(style.borderTopWidth) + parseFloat(style.paddingTop) - room_px,
  };
}

/**
 * 편집 화면에만 있는 줄(한국어 뜻·원문 줄·경고 상자, [data-view-only])이 차지한 세로 자리 (2026-12-11 담당자 지적 — 한국어 뜻을 켜고 끌 때
 * 떠 있는 서명 그림이 날짜·서명 줄과 다른 자리에 보였음. PDF에는 이 줄들이 없어 늘 같았다).
 * 그림 자리(offset)는 이 줄들이 없는 것으로 치고 저장하고, 화면에 그릴 때 그 사이에 낀 줄 높이만큼 더한다
 */
function view_only_boxes(from: HTMLElement) {
  const doc = from.closest<HTMLElement>("[data-doc]");
  if (!doc) return [];
  return [...doc.querySelectorAll<HTMLElement>("[data-view-only]")]
    .map((el) => {
      const rect = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return { top: rect.top, height: rect.height + (parseFloat(style.marginTop) || 0) + (parseFloat(style.marginBottom) || 0) };
    })
    .filter((box) => box.height > 0.5)
    .sort((a, b) => a.top - b.top);
}
/** 편집 화면 전용 줄 높이 합 (그 줄들을 켜고 끄거나 배율을 바꾸면 달라진다) — 놓을 때 남긴 화면 보정이 아직 맞는지 보는 데 쓴다 */
function view_only_sign(from: HTMLElement) {
  const boxes = view_only_boxes(from);
  return `${boxes.length}:${Math.round(boxes.reduce((sum, box) => sum + box.height, 0))}`;
}
/**
 * 화면 자리 → 저장 자리: 기준점(origin_y)에서 화면 screen_y까지를 편집 화면 전용 줄을 뺀 거리(px)로.
 * 그림 가운데가 그런 줄 안에 있으면 그 줄의 기준점 쪽 끝으로 본다(PDF에는 없는 줄이라 그 줄 전체가 한 점) — 아래 view_only_shift와 짝
 */
export function view_only_plain(from: HTMLElement, origin_y: number, screen_y: number) {
  const boxes = view_only_boxes(from);
  let shift = 0;
  if (screen_y >= origin_y) {
    for (const box of boxes) {
      if (box.top < origin_y) continue;
      if (box.top >= screen_y) break;
      if (box.top + box.height > screen_y) return box.top - origin_y - shift;
      shift += box.height;
    }
    return screen_y - origin_y - shift;
  }
  for (const box of boxes.reverse()) {
    if (box.top >= origin_y) continue;
    if (box.top + box.height <= screen_y) break;
    if (box.top < screen_y) return box.top + box.height - origin_y - shift;
    shift -= box.height;
  }
  return screen_y - origin_y - shift;
}
/** 저장 자리(편집 화면 전용 줄이 없을 때 기준점에서 plain_dy px) → 그릴 때 더할 높이. 줄이 그 자리에 딱 붙으면 기준점 쪽 끝에 (더하지 않음) */
function view_only_shift(from: HTMLElement, origin_y: number, plain_dy: number) {
  const boxes = view_only_boxes(from);
  let shift = 0;
  if (plain_dy >= 0) {
    for (const box of boxes) {
      if (box.top < origin_y) continue;
      if (box.top - origin_y - shift >= plain_dy) break;
      shift += box.height;
    }
    return shift;
  }
  for (const box of boxes.reverse()) {
    if (box.top >= origin_y) continue;
    if (box.top + box.height - origin_y - shift <= plain_dy) break;
    shift -= box.height;
  }
  return shift;
}
/**
 * 놓은 그대로 보이게 하는 화면 보정 (2026-12-11 담당자 지적 — 그림 가운데가 한국어 뜻·원문 줄 위에 걸친 채 놓으면 그 줄 높이만큼 아래로 튀었음).
 * 저장 자리는 PDF 기준이라 그런 줄 안의 자리를 나타낼 수 없어, 놓은 자리와 다시 그린 자리의 차이(px)를 칸마다 기억해 둔다.
 * 저장하지 않고, 편집 화면 전용 줄이 바뀌면(한국어 뜻·원문 켜고 끄기, 배율) 버린다
 */
const view_nudge = new Map<string, { px: number; sign: string }>();
export function remember_view_nudge(host: HTMLElement, id: string, origin_y: number, plain_mid: number, shown_mid: number) {
  const px = shown_mid - (origin_y + plain_mid + view_only_shift(host, origin_y, plain_mid));
  if (Math.abs(px) < 0.5) view_nudge.delete(id);
  else view_nudge.set(id, { px, sign: view_only_sign(host) });
}
function nudge_of(host: HTMLElement, id: string) {
  const nudge = view_nudge.get(id);
  if (!nudge) return 0;
  if (nudge.sign === view_only_sign(host)) return nudge.px;
  view_nudge.delete(id);
  return 0;
}

/**
 * 떠 있는 그림을 PDF와 같은 줄 위에 (2026-12-11 담당자 지적 — 편집창과 PDF 미리보기의 서명 자리가 달랐음).
 * 편집창은 칸 사이·줄 간격·글자 크기가 PDF와 조금 달라, 같은 mm에 그리면 줄과의 관계가 어긋났다.
 * PDF 칸 자리(coa_page_lines의 pdf_geometry: 칸마다 글 시작·끝 높이)와 편집창 칸 자리(글 시작·끝)를 마디로 짝지어,
 * 그림 가운데 높이를 마디 사이에서 비례로 옮긴다(칸 안은 칸 안끼리, 칸 사이는 칸 사이끼리 — 한국어 뜻·원문 줄도 칸 사이에 들어감).
 * 가로는 글자 크기 비율만큼. 저장 자리(mm)는 PDF 기준이고, 화면→저장·저장→화면이 같은 마디를 써서 놓은 자리가 튀지 않는다
 */
const pdf_px_per_mm = 96 / 25.4;
type Knot = { pdf: number; edit: number };
function knots_of(host: HTMLElement) {
  const geo = pdf_geometry();
  const doc = host.closest<HTMLElement>("[data-doc]");
  if (!geo || !doc) return null;
  const zoom = parseFloat(getComputedStyle(doc).getPropertyValue("--zoom")) || 1;
  const knots: Knot[] = [];
  const add = (pdf: number, edit: number) => {
    const last = knots[knots.length - 1];
    if (!last || (pdf > last.pdf + 0.1 && edit > last.edit + 0.1)) knots.push({ pdf, edit });
  };
  for (const element of Array.from(doc.querySelectorAll<HTMLElement>("[data-ink]:not([data-ink-cell])"))) {
    const spot = geo.get(element.dataset.ink ?? "");
    if (!spot) continue;
    const rect = element.getBoundingClientRect();
    add(spot.top, rect.top + text_origin(element).y);
    // 표는 행마다 마디 (편집창은 행마다 원문·한국어 뜻 줄이 달리 끼어 표 전체 비율로는 다른 행에 갈 수 있음)
    const rows = element.querySelector("table")?.rows;
    if (spot.rows && rows && rows.length === spot.rows.length) spot.rows.forEach((top, index) => add(top, rows[index].getBoundingClientRect().top));
    // 글 칸은 안쪽 여백·테두리를 뺀 글 끝 (PDF 단락 끝과 같은 자리)
    const area = element.querySelector("textarea");
    const end = area && !element.querySelector("table") ? area.getBoundingClientRect().bottom - (parseFloat(getComputedStyle(area).paddingBottom) || 0) - (parseFloat(getComputedStyle(area).borderBottomWidth) || 0) : rect.bottom;
    add(spot.bottom, end);
  }
  return knots.length ? { knots, zoom, geo } : null;
}
function map_between(knots: Knot[], value: number, from_pdf: boolean, zoom: number) {
  const a = (knot: Knot) => (from_pdf ? knot.pdf : knot.edit);
  const b = (knot: Knot) => (from_pdf ? knot.edit : knot.pdf);
  const slope = from_pdf ? zoom : 1 / zoom;
  if (value <= a(knots[0])) return b(knots[0]) + (value - a(knots[0])) * slope;
  for (let index = 0; index + 1 < knots.length; index += 1) {
    const low = knots[index];
    const high = knots[index + 1];
    if (value <= a(high)) return b(low) + ((value - a(low)) * (b(high) - b(low))) / (a(high) - a(low));
  }
  const last = knots[knots.length - 1];
  return b(last) + (value - a(last)) * slope;
}
/** 편집창 글자(px)가 PDF 글자(px × 배율)보다 큰 비율 — 가로 자리를 글 길이에 맞춘다 */
function font_ratio(host: HTMLElement, pdf_font: number, zoom: number) {
  const text = host.querySelector("textarea, td, th") ?? host;
  const edit_font = parseFloat(getComputedStyle(text).fontSize);
  const ratio = edit_font / (pdf_font * zoom);
  return Number.isFinite(ratio) && ratio > 0.5 && ratio < 2 ? ratio : 1;
}
/** 화면에 놓은 그림 자리(rect) → PDF 기준 저장 자리(mm). PDF 칸 자리를 아직 모르면 null */
export function pdf_spot(host: HTMLElement, id: string, rect: { left: number; top: number; bottom: number }) {
  const map = knots_of(host);
  const spot = map?.geo.get(id);
  if (!map || !spot) return null;
  const origin = text_origin(host);
  const box = host.getBoundingClientRect();
  const unit = pdf_px_per_mm * map.zoom;
  const pdf_mid = map_between(map.knots, (rect.top + rect.bottom) / 2, false, map.zoom);
  return {
    x_mm: (rect.left - box.left - origin.x) / (unit * font_ratio(host, spot.font, map.zoom)),
    y_mm: (pdf_mid - spot.top) / pdf_px_per_mm - (rect.bottom - rect.top) / unit / 2,
  };
}
/** 저장 자리 → 편집창 그림 층을 옮길 거리(px): 층을 글 시작 자리에 둔 채 잰 그림(shown)에서 */
function pdf_layer_shift(host: HTMLElement, id: string, image: SignatureImage, shown: DOMRect) {
  const map = knots_of(host);
  const spot = map?.geo.get(id);
  if (!map || !spot) return null;
  const offset = image_offset(image);
  const pdf_mid = spot.top + (offset.y + (shown.height / (pdf_px_per_mm * map.zoom)) / 2) * pdf_px_per_mm;
  const edit_mid = map_between(map.knots, pdf_mid, true, map.zoom);
  return { x: offset.x * pdf_px_per_mm * map.zoom * (font_ratio(host, spot.font, map.zoom) - 1), y: edit_mid - (shown.top + shown.height / 2) };
}

/** 이 요소를 감싼 스크롤 상자 (없으면 문서) */
function scroll_parent(element: HTMLElement): HTMLElement {
  for (let node = element.parentElement; node; node = node.parentElement) {
    const overflow = getComputedStyle(node).overflowY;
    if ((overflow === "auto" || overflow === "scroll") && node.scrollHeight > node.clientHeight) return node;
  }
  return (document.scrollingElement as HTMLElement | null) ?? document.documentElement;
}

export function DocImage({ image, signature = false, extra, style, on_resize, on_move, on_remove, on_drop }: { image: SignatureImage; signature?: boolean; extra?: string; style?: object; on_resize?: (size: ImageSize) => void; on_move?: (x_mm: number, y_mm: number) => void; on_remove?: () => void; on_drop?: ImageDrop }) {
  const mm = signature_image_mm(image);
  const offset = image_offset(image);
  const img_ref = useRef<HTMLImageElement>(null);
  const wrap_ref = useRef<HTMLSpanElement>(null);
  const [live, set_live] = useState<ImageSize | null>(null);
  // 크기를 바꾸는 동안 그 자리에 둘 변(왼쪽·오른쪽, 위·아래)의 화면 좌표 (2026-12-08 담당자 요청 — 왼쪽 위를 끌면 아래가, 왼쪽 아래를 끌면 위가 고정)
  const anchor_ref = useRef<{ x_side: "left" | "right" | null; y_side: "top" | "bottom" | null; x: number; y: number; scale: number } | null>(null);
  const live_ref = useRef<ImageSize | null>(null);
  const [moving, set_moving] = useState<{ x: number; y: number } | null>(null);
  const [selected, set_selected] = useState(() => reselect_after_drop !== null && reselect_after_drop === image.data_url);
  // 다시 선택해 그렸으면 키(Delete·화살표)도 먹게 포커스, 표시는 지움
  useEffect(() => {
    if (reselect_after_drop === null || reselect_after_drop !== image.data_url) return;
    reselect_after_drop = null;
    wrap_ref.current?.focus({ preventScroll: true });
  }, [image.data_url]);
  const shown = live === null ? mm : signature_image_mm({ ...image, width_mm: live.width_mm, ...(live.height_mm !== undefined ? { height_mm: live.height_mm } : {}) });
  const at = moving ?? (live ? { x: live.offset_x_mm ?? offset.x, y: live.offset_y_mm ?? offset.y } : offset);
  const shift = at.x || at.y ? `${zoom_mm(at.x)} ${zoom_mm(at.y)}` : undefined;
  // 다른 곳을 누르면 선택 풀림
  useEffect(() => {
    if (!selected) return;
    const away = (event: PointerEvent) => {
      // 칸 도구([이미지 바꾸기] 등)를 누를 때는 선택을 유지
      const target = event.target as HTMLElement;
      if (!wrap_ref.current?.contains(target) && !target.closest?.("[data-image-tools]")) set_selected(false);
    };
    document.addEventListener("pointerdown", away, true);
    return () => document.removeEventListener("pointerdown", away, true);
  }, [selected]);
  // 정렬(가운데·오른쪽)이나 밑줄 위 겹침(아래 끝 기준)에 따라 이미지가 커지는 방향이 달라서, 그린 뒤 실제 자리를 재어
  // 고정할 변이 처음 자리에서 벗어난 만큼 옮긴 거리로 되돌린다 (0.5mm 단위라 한두 번이면 멈춤)
  useLayoutEffect(() => {
    live_ref.current = live;
    const anchor = anchor_ref.current;
    const img = img_ref.current;
    if (!live || !anchor || !img) return;
    const rect = img.getBoundingClientRect();
    const error_x = anchor.x_side === "left" ? rect.left - anchor.x : anchor.x_side === "right" ? rect.right - anchor.x : 0;
    const error_y = anchor.y_side === "top" ? rect.top - anchor.y : anchor.y_side === "bottom" ? rect.bottom - anchor.y : 0;
    const current_x = live.offset_x_mm ?? offset.x;
    const current_y = live.offset_y_mm ?? offset.y;
    const limit = (value: number) => Math.max(-image_offset_limit_mm, Math.min(image_offset_limit_mm, Math.round(value * 2) / 2));
    const next_x = limit(current_x - error_x / anchor.scale);
    const next_y = limit(current_y - error_y / anchor.scale);
    if (next_x !== current_x || next_y !== current_y) set_live({ ...live, offset_x_mm: next_x, offset_y_mm: next_y });
  }, [live, offset.x, offset.y]);
  const picture = (
    // eslint-disable-next-line @next/next/no-img-element -- 브라우저에 저장한 data URL 이미지라 next/image 최적화를 쓰지 않는다
    <img
      ref={img_ref}
      className={on_resize ? styles.signature_image : [styles.signature_image, extra ?? align_class(image)].filter(Boolean).join(" ")}
      src={image.data_url}
      alt={image_alt(image, signature)}
      draggable={false}
      style={{ width: zoom_mm(shown.width), height: zoom_mm(shown.height), ...(on_resize ? {} : { ...style, ...(shift ? { translate: shift } : {}) }) }}
    />
  );
  if (!on_resize) return picture;
  const px_per_mm = () => {
    const width = img_ref.current?.getBoundingClientRect().width ?? 0;
    return width > 0 ? width / shown.width : 96 / 25.4;
  };
  const clamp = (value: number) => Math.max(-image_offset_limit_mm, Math.min(image_offset_limit_mm, Math.round(value * 2) / 2));
  // 손잡이 끌기: 모서리 = 비율 그대로(세로를 따로 정했으면 둘 다 같은 배율), 좌우 변 = 가로만, 위아래 변 = 세로만 (2026-12-08)
  const start_drag = (kind: Corner | "right" | "bottom" | "left" | "top", event: ReactPointerEvent<HTMLSpanElement>) => {
    if (event.button !== 0 && event.pointerType === "mouse") return;
    const img = img_ref.current;
    if (!img) return;
    event.preventDefault();
    event.stopPropagation();
    set_selected(true);
    // 손잡이로 고른 뒤에도 키(Delete·화살표)가 먹게 이미지 쪽에 포커스
    event.currentTarget.parentElement?.focus({ preventScroll: true });
    const handle = event.currentTarget;
    handle.setPointerCapture(event.pointerId);
    const start_x = event.clientX;
    const start_y = event.clientY;
    const rect = img.getBoundingClientRect();
    const scale = rect.width / mm.width;
    const free = image.height_mm !== undefined;
    const clamp_w = (value: number) => Math.min(signature_width_range.max, Math.max(signature_width_range.min, Math.round(value)));
    const clamp_h = (value: number) => Math.min(signature_height_range.max, Math.max(signature_height_range.min, Math.round(value)));
    // 누른 손잡이의 반대쪽 변을 고정: 왼쪽 위 → 오른쪽·아래, 왼쪽 아래 → 오른쪽·위, 왼쪽 테두리 → 오른쪽, 위 테두리 → 아래
    const west = kind === "nw" || kind === "sw" || kind === "left";
    const east = kind === "ne" || kind === "se" || kind === "right";
    const north = kind === "nw" || kind === "ne" || kind === "top";
    const south = kind === "sw" || kind === "se" || kind === "bottom";
    const x_side = west ? "right" : east ? "left" : null;
    const y_side = north ? "bottom" : south ? "top" : null;
    anchor_ref.current = { x_side, y_side, x: x_side === "right" ? rect.right : rect.left, y: y_side === "bottom" ? rect.bottom : rect.top, scale };
    let next: ImageSize | null = null;
    const move = (e: PointerEvent) => {
      const dx = (e.clientX - start_x) / scale;
      const dy = (e.clientY - start_y) / scale;
      let size: ImageSize;
      if (kind === "left" || kind === "right") size = { width_mm: clamp_w(mm.width + (west ? -dx : dx)), height_mm: clamp_h(mm.height) };
      else if (kind === "top" || kind === "bottom") size = { width_mm: clamp_w(mm.width), height_mm: clamp_h(mm.height + (north ? -dy : dy)) };
      else {
        // 네 모서리: 비율 그대로
        const grow = west ? -dx : dx;
        if (free) {
          const factor = Math.max(signature_width_range.min / mm.width, (mm.width + grow) / mm.width);
          size = { width_mm: clamp_w(mm.width * factor), height_mm: clamp_h(mm.height * factor) };
        } else size = { width_mm: clamp_w(mm.width + grow) };
      }
      // 옮긴 거리는 직전에 맞춘 값에서 시작 (그린 뒤 useLayoutEffect가 고정할 변에 맞춰 고침)
      const last = live_ref.current;
      next = { ...size, offset_x_mm: last?.offset_x_mm ?? offset.x, offset_y_mm: last?.offset_y_mm ?? offset.y };
      set_live(next);
    };
    const up = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", up);
      handle.removeEventListener("pointercancel", up);
      // 마지막으로 맞춘 옮긴 거리까지 저장
      const done = live_ref.current ?? next;
      const rect = img_ref.current?.getBoundingClientRect();
      anchor_ref.current = null;
      set_live(null);
      if (done && next) next = { ...next, offset_x_mm: done.offset_x_mm, offset_y_mm: done.offset_y_mm };
      if (next && (next.width_mm !== Math.round(mm.width) || (next.height_mm !== undefined && next.height_mm !== Math.round(mm.height)))) {
        if (on_drop && rect) {
          reselect_after_drop = image.data_url;
          on_drop(rect, next);
          // 같은 칸에 남으면 새로 그리지 않으므로 표시를 곧 지운다
          requestAnimationFrame(() => requestAnimationFrame(() => (reselect_after_drop = null)));
        } else on_resize(next);
      }
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
    handle.addEventListener("pointercancel", up);
  };
  // 이미지 몸통을 끌면 옮기기 (2px 넘게 움직였을 때만 — 그냥 누르면 선택만)
  const start_move = (event: ReactPointerEvent<HTMLSpanElement>) => {
    if (!on_move || (event.button !== 0 && event.pointerType === "mouse")) return;
    event.preventDefault();
    event.stopPropagation();
    set_selected(true);
    event.currentTarget.focus({ preventScroll: true });
    const target = event.currentTarget;
    target.setPointerCapture(event.pointerId);
    const start_x = event.clientX;
    const start_y = event.clientY;
    const scale = px_per_mm();
    let next: { x: number; y: number } | null = null;
    // 끄는 동안 화면(번역본 상자) 위·아래 끝에 가까이 가면 그쪽으로 스크롤하고, 스크롤한 만큼 이미지도 따라 내려가 마우스 아래에 그대로 (2026-12-10 담당자 요청)
    const scroller = scroll_parent(target);
    const start_scroll = scroller.scrollTop;
    let pointer = { x: start_x, y: start_y };
    /** 마지막으로 끈 방향 (-1 위, 1 아래, 0 아직) */
    let heading = 0;
    let frame = 0;
    const place = () => {
      const dx = pointer.x - start_x;
      const dy = pointer.y - start_y + (scroller.scrollTop - start_scroll);
      if (!next && Math.hypot(dx, dy) < 2) return;
      next = { x: clamp(offset.x + dx / scale), y: clamp(offset.y + dy / scale) };
      set_moving(next);
    };
    const edge_scroll = () => {
      frame = 0;
      if (!next) return;
      const box = scroller === document.scrollingElement ? { top: 0, bottom: window.innerHeight } : scroller.getBoundingClientRect();
      const top = Math.max(box.top, 0);
      const bottom = Math.min(box.bottom, window.innerHeight);
      const zone = 48;
      // 마우스뿐 아니라 그림의 위·아래 끝이 상자 끝에 닿아도 스크롤한다 (2026-12-11 담당자 요청 — 그림 가운데를 잡고 올리면 그림 절반이 상자 밖으로 나가야 스크롤됐음).
      // 그림 끝은 끄는 쪽(올리면 위 끝, 내리면 아래 끝)만 본다: 처음부터 상자 끝에 붙어 있던 그림이 반대로 끌 때 스크롤되지 않게
      const shown = img_ref.current?.getBoundingClientRect();
      const lead_top = heading < 0 && shown ? Math.min(pointer.y, shown.top) : pointer.y;
      const lead_bottom = heading > 0 && shown ? Math.max(pointer.y, shown.bottom) : pointer.y;
      // 끝에 가까울수록 빠르게 (한 번에 최대 18px)
      const speed = lead_bottom > bottom - zone ? Math.min(18, (lead_bottom - (bottom - zone)) / 2.5) : lead_top < top + zone ? -Math.min(18, (top + zone - lead_top) / 2.5) : 0;
      if (!speed) return;
      const before = scroller.scrollTop;
      scroller.scrollTop += speed;
      if (scroller.scrollTop === before) return;
      place();
      frame = requestAnimationFrame(edge_scroll);
    };
    const move = (e: PointerEvent) => {
      if (e.clientY !== pointer.y) heading = e.clientY < pointer.y ? -1 : 1;
      pointer = { x: e.clientX, y: e.clientY };
      place();
      if (!frame) frame = requestAnimationFrame(edge_scroll);
    };
    const up = () => {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", up);
      target.removeEventListener("pointercancel", up);
      const rect = img_ref.current?.getBoundingClientRect();
      set_moving(null);
      if (!next || (next.x === offset.x && next.y === offset.y)) return;
      if (on_drop && rect) {
        reselect_after_drop = image.data_url;
        on_drop(rect, null);
        requestAnimationFrame(() => requestAnimationFrame(() => (reselect_after_drop = null)));
      } else on_move(next.x, next.y);
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
    target.addEventListener("pointercancel", up);
  };
  const keys = (event: ReactKeyboardEvent<HTMLSpanElement>) => {
    if (!on_move || !selected) return;
    if (event.key === "Escape") {
      set_selected(false);
      return;
    }
    // 선택한 이미지를 Delete·Backspace로 빼기 (2026-12-08 담당자 요청, [이미지 빼기]와 같음)
    if ((event.key === "Delete" || event.key === "Backspace") && on_remove) {
      event.preventDefault();
      event.stopPropagation();
      on_remove();
      return;
    }
    const step = event.shiftKey ? 5 : 1;
    const delta = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key];
    if (!delta) return;
    event.preventDefault();
    event.stopPropagation();
    on_move(clamp(offset.x + delta[0]), clamp(offset.y + delta[1]));
  };
  return (
    <span
      ref={wrap_ref}
      className={[styles.resizable, on_move ? styles.movable : "", selected ? styles.image_selected : "", extra ?? align_class(image)].filter(Boolean).join(" ")}
      style={{ ...style, ...(shift ? { translate: shift } : {}) }}
      data-movable={on_move ? "" : undefined}
      data-dragging={moving || live ? "" : undefined}
      onPointerDown={on_move ? start_move : undefined}
      onKeyDown={on_move ? keys : undefined}
      tabIndex={on_move ? 0 : undefined}
      title={on_move ? "누르면 선택, 끌어서 옮기기 · 모서리로 크기 · 화살표 키로 1mm씩 · Delete로 빼기" : undefined}
    >
      {picture}
      <span className={styles.resize_edge_left} onPointerDown={(event) => start_drag("left", event)} aria-hidden="true" title="테두리를 끌어서 가로만 바꾸기" />
      <span className={styles.resize_edge_top} onPointerDown={(event) => start_drag("top", event)} aria-hidden="true" title="테두리를 끌어서 세로만 바꾸기" />
      <span className={styles.resize_edge_right} onPointerDown={(event) => start_drag("right", event)} aria-hidden="true" title="테두리를 끌어서 가로만 바꾸기" />
      <span className={styles.resize_edge_bottom} onPointerDown={(event) => start_drag("bottom", event)} aria-hidden="true" title="테두리를 끌어서 세로만 바꾸기" />
      {corners.map((corner) => (
        <span
          key={corner}
          className={styles.resize_handle}
          data-corner={corner}
          onPointerDown={(event) => start_drag(corner, event)}
          role="slider"
          aria-label="모서리를 끌어 이미지 크기 바꾸기"
          aria-valuemin={signature_width_range.min}
          aria-valuemax={signature_width_range.max}
          aria-valuenow={Math.round(shown.width)}
          tabIndex={-1}
          title="끌어서 크기 바꾸기 (비율 그대로)"
        />
      ))}
      {/* 끄는 동안 위에 뜨던 검정 수치 표시('N × Nmm'·'→ Nmm · ↓ Nmm')는 뺐다 (2026-12-08 담당자 요청) */}
    </span>
  );
}

/** 서명 글 + 이미지를 내보낼 모양 그대로 (밑줄 위면 첫 밑줄 자리에 겹쳐서). 편집 칸 미리보기와 번역본 보기에서 같이 쓴다 */
export function SignatureLine({ text, image, className, on_resize }: { text: string; image: SignatureImage | null; className: string; on_resize?: (size: ImageSize) => void }) {
  if (!image) return <p className={className}>{text}</p>;
  // 떠 있는 이미지: 글은 그대로, 그림은 칸 왼쪽 위에서 옮긴 만큼 겹쳐
  if (image.position === "free")
    return (
      <div className={styles.block_image}>
        <p className={className}>{text}</p>
        <div className={styles.free_layer}>
          <DocImage image={image} signature extra={styles.free_image} />
        </div>
      </div>
    );
  const place = image.position === "above" || image.position === "below" || image.position === "inline" ? image.position : "line";
  if (place === "inline")
    return (
      <p className={className}>
        {text} <DocImage image={image} signature extra={styles.image_inline} />
      </p>
    );
  if (place === "above") return <><DocImage image={image} signature /><p className={className}>{text}</p></>;
  if (place === "below") return <><p className={className}>{text}</p><DocImage image={image} signature /></>;
  const { before, blank, after } = split_signature_blank(text);
  return (
    <p className={`${className} ${styles.signature_on_line}`} style={{ paddingTop: zoom_mm(signature_room_mm(image)) }}>
      {before}
      <span className={styles.signature_blank}>
        {blank}
        <DocImage image={image} signature extra={styles.signature_overlay} style={{ bottom: zoom_mm(-(signature_line_drop_mm - 0.9)) }} on_resize={on_resize} />
      </span>
      {after}
    </p>
  );
}

/**
 * 서명 칸 '밑줄 위에': 글을 고치는 칸 안에서 밑줄(___) 자리에 서명 이미지를 겹쳐 보인다 (2026-12-08, 따로 있던 '내보낼 모양' 상자 대신).
 * 편집 칸과 같은 글꼴·여백·줄바꿈으로 글을 투명하게 한 번 더 깔아(밑줄 자리 재기용) 그 밑줄 자리에 이미지를 둔다.
 * 겹친 판은 마우스를 통과시켜 글은 그대로 고치고, 이미지 모서리 손잡이만 잡힌다. 위로 올라간 이미지 높이만큼 칸 위를 비운다.
 */
function OnLineBox({ text, image, on_resize, on_move, on_remove, on_drop, children }: { text: string; image: SignatureImage; on_resize: (size: ImageSize) => void; on_move: (x_mm: number, y_mm: number) => void; on_remove: () => void; on_drop?: ImageDrop; children: ReactNode }) {
  const { before, blank, after } = split_signature_blank(text);
  return (
    <div
      className={styles.signature_edit}
      style={{ paddingTop: zoom_mm(signature_room_mm(image)) }}
      data-image-room=""
      // 이미지가 올라간 칸 위 빈자리를 눌러도 글 칸에 커서가 가게 (모서리 손잡이는 제외)
      onMouseDown={(event) => {
        const target = event.target as HTMLElement;
        if (target.tagName === "TEXTAREA" || target.getAttribute("role") === "slider" || target.closest("[data-movable]")) return;
        const area = event.currentTarget.querySelector("textarea");
        if (!area) return;
        event.preventDefault();
        area.focus();
      }}
    >
      <div className={styles.signature_edit_inner}>
        {children}
        <div className={`${styles.signature_on_line} ${styles.signature_mirror}`} aria-hidden="true">
          {before}
          <span className={styles.signature_blank}>
            {blank}
            <DocImage image={image} signature extra={styles.signature_overlay} style={{ bottom: zoom_mm(-(signature_line_drop_mm - 0.9)) }} on_resize={on_resize} on_move={on_move} on_remove={on_remove} on_drop={on_drop} />
          </span>
          {after}
        </div>
      </div>
    </div>
  );
}

/**
 * 칸 이미지 편집. children = 그 칸의 글(편집 칸·표). place는 image_place(block, image)로 계산해 넘긴다.
 * signature: 서명 칸이면 자리에 '밑줄 위에'가 있다. text는 서명 칸 글(밑줄 자리 재기용).
 */
export function BlockImageEditor({ image, place, signature, text = "", ink_id, ink, on_change, on_drop, children }: { image: SignatureImage | null; place: ImagePlace; signature: boolean; text?: string; ink_id?: string; ink?: InkStroke[]; on_change: (image: SignatureImage | null) => void; on_drop?: ImageDrop; children: ReactNode }) {
  // 손잡이로 바꾼 크기 (세로를 따로 정했으면 height_mm도)
  const set_size = (size: ImageSize) => {
    if (!image) return;
    const next: SignatureImage = { ...image, width_mm: size.width_mm, ...(size.height_mm !== undefined ? { height_mm: size.height_mm } : {}) };
    // 왼쪽·위 테두리로 바꾸면 옮긴 거리도 같이 (0이면 지움)
    if (size.offset_x_mm !== undefined) {
      delete next.offset_x_mm;
      if (size.offset_x_mm) next.offset_x_mm = size.offset_x_mm;
    }
    if (size.offset_y_mm !== undefined) {
      delete next.offset_y_mm;
      if (size.offset_y_mm) next.offset_y_mm = size.offset_y_mm;
    }
    on_change(place === "line" ? keep_image_spot(image, next) : next);
  };
  // 끌어 옮긴 거리 (0이면 지움)
  const set_offset = (x: number, y: number) => {
    if (!image) return;
    const rest = { ...image };
    delete rest.offset_x_mm;
    delete rest.offset_y_mm;
    const next = { ...rest, ...(x ? { offset_x_mm: x } : {}), ...(y ? { offset_y_mm: y } : {}) };
    // 밑줄 위 이미지: 옮기면 칸 빈자리가 없어지므로 그만큼 세로 자리를 고쳐 놓은 자리에 그대로
    on_change(place === "line" ? keep_image_spot(image, next) : next);
  };
  // 떠 있는 이미지 층은 칸 글이 시작하는 자리에서 (PDF·Word와 같은 기준)
  const host_ref = useRef<HTMLDivElement>(null);
  const layer_ref = useRef<HTMLDivElement>(null);
  // PDF 칸 자리를 새로 재면 떠 있는 그림 자리를 다시 맞춘다
  const [, set_geometry_tick] = useState(0);
  // 떠 있는 이미지는 편집 화면에 그리지 않으므로(아래) 이 층은 늘 비어 있다 — 예전 화면 계산은 그대로 둠
  const floating = false;
  useEffect(() => {
    if (!floating) return;
    const again = () => set_geometry_tick((tick) => tick + 1);
    window.addEventListener("coa_pdf_geometry", again);
    return () => window.removeEventListener("coa_pdf_geometry", again);
  }, [floating]);
  useLayoutEffect(() => {
    const host = host_ref.current;
    const layer = layer_ref.current;
    if (!host || !layer) return;
    // 그림을 끌거나 크기를 바꾸는 동안에는 층 자리를 다시 잡지 않는다 (2026-12-11 담당자 지적 — "마우스로 자유자재로 잘 안 움직여":
    // 끄는 도중 화면이 다시 그려지면, 끌어 옮긴 그림을 재어 저장된 자리로 되돌려 놓아 그림이 마우스를 따라오지 않고 멈춰 섰음)
    if (layer.querySelector("[data-dragging]")) return;
    const origin = text_origin(host);
    layer.style.left = `${origin.x}px`;
    layer.style.top = `${origin.y}px`;
    // PDF와 같은 줄 위에 (PDF 칸 자리로 옮김). PDF 칸 자리를 아직 모르면 한국어 뜻 줄 등 편집 화면 전용 줄 높이만 보정
    const shown_picture = layer.firstElementChild as HTMLElement | null;
    if (shown_picture && image && ink_id) {
      layer.style.scale = "";
      const rect = shown_picture.getBoundingClientRect();
      const pdf = pdf_layer_shift(host, ink_id, image, rect);
      if (pdf) {
        layer.style.left = `${origin.x + pdf.x}px`;
        layer.style.top = `${origin.y + pdf.y}px`;
      } else {
        const origin_y = host.getBoundingClientRect().top + origin.y;
        const shift = view_only_shift(host, origin_y, rect.top + rect.height / 2 - origin_y) + nudge_of(host, ink_id);
        if (shift) layer.style.top = `${origin.y + shift}px`;
      }
    }
    // 칸보다 넓은 그림(서명과 쪽 오른쪽 끝 직인을 한 장에 담은 것 등)은 편집 화면에서만 칸 폭에 맞게 줄여 보인다
    // (2026-12-10 담당자 요청 — PDF는 쪽 폭 180mm라 직인까지 보이는데, 편집 화면 칸은 그보다 좁아 직인이 가로 스크롤 뒤로 숨었음).
    // PDF·Word 크기는 그대로. 칸 폭보다 좁은 그림은 칸 밖으로 옮겨도 줄이지 않는다
    const fit = () => {
      layer.style.scale = "";
      const picture = layer.firstElementChild as HTMLElement | null;
      if (!picture) return;
      const box = host.getBoundingClientRect();
      const left = layer.getBoundingClientRect().left;
      const shown = picture.getBoundingClientRect();
      const room = box.right - left;
      if (shown.right <= box.right + 1 || shown.width < room * 0.9 || shown.right - left <= 0) return;
      layer.style.transformOrigin = "0 0";
      layer.style.scale = String(Math.max(0.2, room / (shown.right - left)));
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(host);
    return () => observer.disconnect();
  });
  // 떠 있는 이미지는 편집 화면에서 보이기만 한다 (2026-12-11 담당자 요청 — 옮기기·크기·빼기는 PDF 미리보기에서만: 편집 화면은 줄바꿈이 PDF와 달라
  // 여기서 놓은 자리가 PDF에서 어긋났음). 자리는 PDF 칸 자리에 맞춘 대략의 자리이고, 아래 글을 고칠 수 있게 누르기는 통과시킨다
  const picture =
    image &&
    (place === "free" ? (
      <DocImage image={image} signature={signature} extra={styles.free_image} />
    ) : (
      <DocImage image={image} signature={signature} on_resize={set_size} on_move={set_offset} on_remove={() => on_change(null)} on_drop={on_drop} />
    ));
  return (
    // data-ink: 펜으로 그린 획이 붙는 칸 (획 자리는 이 상자 왼쪽 위 기준)
    <div ref={host_ref} className={styles.block_image} data-ink={ink_id}>
      {ink && <InkLayer strokes={ink} />}
      {image && place === "above" && picture}
      {/* 문장 끝에: 글 칸과 이미지를 한 칸(점선 상자) 안에, 글 바로 뒤에 이미지 (아래 끝을 글 줄에 맞춤) */}
      {image && place === "inline" ? (
        <div className={styles.inline_row}>
          {children}
          {picture}
        </div>
      ) : image && place === "line" ? (
        <OnLineBox text={text} image={image} on_resize={set_size} on_move={set_offset} on_remove={() => on_change(null)} on_drop={on_drop}>
          {children}
        </OnLineBox>
      ) : (
        children
      )}
      {image && place === "below" && picture}
      {/* 떠 있는 이미지(서명·직인)는 편집 화면에 그리지 않는다 (2026-12-11 담당자 요청 — 편집 화면은 줄바꿈이 PDF와 달라 어디에 그려도 자리가 애매함).
          들어가 있다는 것은 머리줄 [PDF 미리보기 · 서명·직인 N개]로 알리고, 보기·옮기기·빼기는 PDF 미리보기에서 */}
      {/* 이미지 도구 줄([이미지 바꾸기]·[이미지 빼기]·[원래대로])은 뺐다 (2026-12-10 담당자 요청 — 옮길 때 남아 거슬림).
          빼기는 이미지를 누르고 Delete·Backspace, 바꾸기는 빼고 맨 위 [+ 이미지]로 다시 넣는다 */}
    </div>
  );
}

export function SealDialog({ signature, on_close, on_pick }: { signature: boolean; on_close: () => void; on_pick: (image: SignatureImage) => void }) {
  const [seals, set_seals] = useState<Seal[]>(() => list_seals());
  const [register, set_register] = useState(true);
  // '흰 배경 투명하게' 체크는 뺐다 (2026-12-11 담당자 요청 — [서명만 남기기]와 헷갈림): [넣기]는 올린 그대로(고른 부분만), 배경 지우기는 [서명만 남기기]로
  const [error, set_error] = useState("");
  const [busy, set_busy] = useState(false);
  const file_ref = useRef<HTMLInputElement>(null);
  /** 올린 이미지를 넣는다. '자주 쓰는 이미지로 등록'이 켜져 있으면 먼저 등록 */
  function finish(image: SignatureImage) {
    if (register) {
      try {
        set_seals(add_seal(image));
      } catch (failure) {
        // 창을 닫으면 안내가 사라지므로 넣지 않고 알린다 (등록을 끄면 이번 칸에만 넣을 수 있음)
        set_error(`${failure instanceof SealError ? failure.message : "이미지를 등록하지 못했습니다."} '자주 쓰는 이미지로 등록'을 끄면 이번 칸에만 넣을 수 있습니다.`);
        return;
      }
    }
    on_pick(image);
  }

  // 올린 이미지는 바로 넣지 않고 창 안 미리보기에 먼저 보인다 (2026-12-11 담당자 요청 — 책상 위 공책을 찍은 사진에서 서명만 쓰게):
  // 미리보기에서 서명·직인 부분만 끌어 고르고 [넣기]. 고르지 않으면 전처럼 그림 전체
  const [draft, set_draft] = useState<{ file: File; url: string } | null>(null);
  const [crop, set_crop] = useState<SealCrop | null>(null);
  const crop_start = useRef<{ x: number; y: number } | null>(null);
  // 서명만 남기기 (2026-12-11 담당자 요청 — 한 번 눌러 서명·직인만): 결과를 창 안에서 먼저 보이고, 맞으면 [넣기]. 틀리면 [원본으로] 돌아가 끌어서 고른다
  const [auto, set_auto] = useState<SignatureImage | null>(null);
  useEffect(() => {
    if (!draft) return;
    return () => URL.revokeObjectURL(draft.url);
  }, [draft]);

  function upload(file: File) {
    if (file_ref.current) file_ref.current.value = "";
    if (!seal_accept.split(",").includes(file.type)) return set_error("PNG·JPG·WEBP 이미지만 넣을 수 있습니다.");
    set_error("");
    set_crop(null);
    set_auto(null);
    set_draft({ file, url: URL.createObjectURL(file) });
  }

  async function insert() {
    if (!draft) return;
    set_error("");
    set_busy(true);
    try {
      finish(auto ?? (await read_seal_image(draft.file, { crop })));
    } catch (failure) {
      set_error(failure instanceof SealError ? failure.message : "이미지를 넣지 못했습니다.");
    } finally {
      set_busy(false);
    }
  }

  async function keep_only() {
    if (!draft) return;
    set_error("");
    set_busy(true);
    try {
      set_auto(await auto_seal_image(draft.file, crop));
    } catch (failure) {
      set_error(failure instanceof SealError ? failure.message : "서명만 남기지 못했습니다.");
    } finally {
      set_busy(false);
    }
  }

  /** 미리보기 그림 안에서의 위치(0~1) */
  const spot_of = (event: ReactPointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const unit = (value: number) => Math.min(1, Math.max(0, value));
    return { x: unit((event.clientX - rect.left) / (rect.width || 1)), y: unit((event.clientY - rect.top) / (rect.height || 1)) };
  };
  function crop_down(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || busy || auto) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    crop_start.current = spot_of(event);
    set_crop(null);
  }
  function crop_move(event: ReactPointerEvent<HTMLDivElement>) {
    const start = crop_start.current;
    if (!start) return;
    const now = spot_of(event);
    set_crop({ x: Math.min(start.x, now.x), y: Math.min(start.y, now.y), width: Math.abs(now.x - start.x), height: Math.abs(now.y - start.y) });
  }
  function crop_up() {
    if (!crop_start.current) return;
    crop_start.current = null;
    // 그냥 누르기만 했거나 너무 작게 고르면 선택 없음(그림 전체)
    set_crop((now) => (now && now.width >= 0.03 && now.height >= 0.03 ? now : null));
  }

  // 창이 열린 동안 Ctrl+V·끌어 놓기로도 받는다 (2026-12-11 담당자 요청 — 메일·카톡으로 받은 서명 이미지를 파일로 저장하지 않고 바로).
  // 올리기와 같은 처리(긴 변 600px로 줄임, '자주 쓰는 이미지로 등록' 체크 따름). 이미지가 없으면 무엇이 문제인지 안내
  const upload_ref = useRef(upload);
  useLayoutEffect(() => {
    upload_ref.current = upload;
  });
  const [over, set_over] = useState(false);
  useEffect(() => {
    const take = (data: DataTransfer | null) => {
      const file = image_file_of(data);
      if (file) return upload_ref.current(file);
      const kind = pasted_kind(data);
      set_error(paste_hint[kind === "image" ? "none" : kind]);
    };
    const on_paste = (event: ClipboardEvent) => {
      event.preventDefault();
      take(event.clipboardData);
    };
    const has_files = (event: DragEvent) => Array.from(event.dataTransfer?.types ?? []).includes("Files");
    const on_over = (event: DragEvent) => {
      if (!has_files(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
      set_over(true);
    };
    const on_leave = (event: DragEvent) => {
      if (!event.relatedTarget) set_over(false);
    };
    const on_drop = (event: DragEvent) => {
      if (!has_files(event)) return;
      event.preventDefault();
      set_over(false);
      take(event.dataTransfer);
    };
    document.addEventListener("paste", on_paste);
    document.addEventListener("dragover", on_over);
    document.addEventListener("dragleave", on_leave);
    document.addEventListener("drop", on_drop);
    return () => {
      document.removeEventListener("paste", on_paste);
      document.removeEventListener("dragover", on_over);
      document.removeEventListener("dragleave", on_leave);
      document.removeEventListener("drop", on_drop);
    };
  }, []);

  return (
    <CoaDialog title={signature ? "서명 칸 이미지" : "서명·직인 넣기"} on_close={on_close}>
      {/* 안내는 두 줄: 넣는 방법 / 내보내기·주의 (2026-12-10 담당자: 문장마다 줄을 바꾸되 네 줄은 창이 너무 길어짐) */}
      <ul className={styles.seal_hint}>
        {(signature
          ? ["서명 칸 글 끝 기본 배치(글 위·아래로 이동 가능) · Word·PDF 내보내기 시 포함", "번역본 직인 사용 전 회사 규정 확인 필요"]
          : // 2026-12-10 담당자 요청: 바뀐 동작대로 (칸을 고르지 않고 화면 가운데에 넣어 어디든 옮김, 도구 줄 대신 Delete로 빼기)
            ["넣은 뒤 끌어서 옮기고, 모서리로 크기 조절, Delete로 삭제", "미리보기에 보이는 자리 그대로 PDF·Word에 들어감"]
        ).map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <p className={styles.seal_label}>
        자주 쓰는 이미지 <span>{seals.length}/{max_seals}</span>
      </p>
      {seals.length > 0 ? (
        <div className={styles.seal_grid} role="list" aria-label="자주 쓰는 이미지">
          {seals.map((seal) => (
            <div key={seal.id} className={styles.seal_option} role="listitem">
              <button type="button" className={styles.seal_pick} onClick={() => on_pick({ data_url: seal.data_url, width: seal.width, height: seal.height, name: seal.name })} aria-label={`${seal.name || "이미지"} 넣기`}>
                {/* eslint-disable-next-line @next/next/no-img-element -- 브라우저에 저장한 data URL 이미지 */}
                <img src={seal.data_url} alt="" />
                <span>{seal.name || "이미지"}</span>
              </button>
              <button
                type="button"
                className={styles.seal_remove}
                onClick={() => {
                  try {
                    set_seals(remove_seal(seal.id));
                  } catch (failure) {
                    set_error(failure instanceof SealError ? failure.message : "지우지 못했습니다.");
                  }
                }}
                aria-label={`${seal.name || "이미지"} 등록 지우기`}
                title="등록 지우기 (이미 넣은 번역본의 이미지는 그대로)"
              >
                ×
              </button>
            </div>
          ))}
        </div>
      ) : (
        <p className={styles.seal_empty}>등록한 이미지 없음 — 아래에서 올리면 다음부터 여기서 선택</p>
      )}
      <div className={`${styles.seal_upload}${over ? ` ${styles.seal_upload_over}` : ""}`}>
        <input
          ref={file_ref}
          type="file"
          accept={seal_accept}
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) upload(file);
          }}
        />
        <button type="button" className={styles.button} disabled={busy} onClick={() => file_ref.current?.click()}>
          {draft ? "다른 이미지 올리기" : "새 이미지 올리기"}
        </button>
        <label className={styles.seal_register}>
          <input type="checkbox" checked={register} onChange={(event) => set_register(event.target.checked)} />
          자주 쓰는 이미지로 등록 (회사 직인·로고 등)
        </label>
      </div>
      {draft && (
        <div className={styles.seal_crop}>
          <p className={styles.seal_crop_hint}>
            {auto ? "서명·직인만 남긴 결과 (맞으면 넣기)" : crop ? "고른 부분만 넣음" : "서명·직인 부분만 끌어서 고르기 (고르지 않으면 그림 전체)"}
            {auto ? (
              <button type="button" className={styles.seal_crop_reset} onClick={() => set_auto(null)}>
                원본으로
              </button>
            ) : (
              <button type="button" className={styles.seal_crop_auto} disabled={busy} onClick={() => void keep_only()} title="배경과 서명이 아닌 것(볼펜·그림자 등)을 지우고 서명·직인만 남깁니다. 결과를 보고 넣을 수 있습니다. 이 브라우저 안에서만 처리합니다.">
                {busy ? "찾는 중…" : "서명만 남기기"}
              </button>
            )}
            {crop && !auto && (
              <button type="button" className={styles.seal_crop_reset} onClick={() => set_crop(null)}>
                선택 지우기
              </button>
            )}
          </p>
          <div className={styles.seal_crop_box} data-auto={auto ? "" : undefined} onPointerDown={crop_down} onPointerMove={crop_move} onPointerUp={crop_up} onPointerCancel={crop_up}>
            {/* eslint-disable-next-line @next/next/no-img-element -- 방금 올린 파일의 미리보기(object URL) 또는 서명만 남긴 결과(data URL) */}
            <img src={auto ? auto.data_url : draft.url} alt={auto ? "서명만 남긴 결과" : "올린 이미지 미리보기"} draggable={false} />
            {crop && !auto && <span className={styles.seal_crop_pick} style={{ left: `${crop.x * 100}%`, top: `${crop.y * 100}%`, width: `${crop.width * 100}%`, height: `${crop.height * 100}%` }} />}
          </div>
          <div className={styles.seal_crop_actions}>
            <button type="button" className={styles.button} disabled={busy} onClick={() => { set_auto(null); set_draft(null); }}>
              취소
            </button>
            <button type="button" className={`${styles.button} ${styles.button_primary}`} disabled={busy} onClick={() => void insert()}>
              {busy ? "이미지 읽는 중…" : "넣기"}
            </button>
          </div>
        </div>
      )}
      {error && (
        <p className={styles.alert} role="alert">
          {error}
        </p>
      )}
    </CoaDialog>
  );
}
