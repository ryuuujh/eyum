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
import { image_offset, image_offset_limit_mm, signature_height_range, signature_image_mm, signature_line_drop_mm, signature_width_range, split_signature_blank, type ImagePlace, type InkStroke, type SignatureImage } from "./coa_document";
import { InkLayer } from "./coa_ink";
import { add_seal, list_seals, max_seals, read_seal_image, remove_seal, seal_accept, SealError, type Seal } from "./coa_seal";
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

export function DocImage({ image, signature = false, extra, style, on_resize, on_move, on_remove }: { image: SignatureImage; signature?: boolean; extra?: string; style?: object; on_resize?: (size: ImageSize) => void; on_move?: (x_mm: number, y_mm: number) => void; on_remove?: () => void }) {
  const mm = signature_image_mm(image);
  const offset = image_offset(image);
  const img_ref = useRef<HTMLImageElement>(null);
  const wrap_ref = useRef<HTMLSpanElement>(null);
  const [live, set_live] = useState<ImageSize | null>(null);
  // 크기를 바꾸는 동안 그 자리에 둘 변(왼쪽·오른쪽, 위·아래)의 화면 좌표 (2026-12-08 담당자 요청 — 왼쪽 위를 끌면 아래가, 왼쪽 아래를 끌면 위가 고정)
  const anchor_ref = useRef<{ x_side: "left" | "right" | null; y_side: "top" | "bottom" | null; x: number; y: number; scale: number } | null>(null);
  const live_ref = useRef<ImageSize | null>(null);
  const [moving, set_moving] = useState<{ x: number; y: number } | null>(null);
  const [selected, set_selected] = useState(false);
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
      anchor_ref.current = null;
      set_live(null);
      if (done && next) next = { ...next, offset_x_mm: done.offset_x_mm, offset_y_mm: done.offset_y_mm };
      if (next && (next.width_mm !== Math.round(mm.width) || (next.height_mm !== undefined && next.height_mm !== Math.round(mm.height)))) on_resize(next);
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
    const move = (e: PointerEvent) => {
      const dx = e.clientX - start_x;
      const dy = e.clientY - start_y;
      if (!next && Math.hypot(dx, dy) < 2) return;
      next = { x: clamp(offset.x + dx / scale), y: clamp(offset.y + dy / scale) };
      set_moving(next);
    };
    const up = () => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", up);
      target.removeEventListener("pointercancel", up);
      set_moving(null);
      if (next && (next.x !== offset.x || next.y !== offset.y)) on_move(next.x, next.y);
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
  const place = image.position === "above" || image.position === "below" || image.position === "inline" ? image.position : "line";
  if (place === "inline")
    return (
      <p className={className}>
        {text} <DocImage image={image} signature extra={styles.image_inline} />
      </p>
    );
  if (place === "above") return <><DocImage image={image} signature /><p className={className}>{text}</p></>;
  if (place === "below") return <><p className={className}>{text}</p><DocImage image={image} signature /></>;
  const mm = signature_image_mm(image);
  const { before, blank, after } = split_signature_blank(text);
  return (
    <p className={`${className} ${styles.signature_on_line}`} style={{ paddingTop: zoom_mm(Math.max(0, mm.height - 3.5)) }}>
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
function OnLineBox({ text, image, on_resize, on_move, on_remove, children }: { text: string; image: SignatureImage; on_resize: (size: ImageSize) => void; on_move: (x_mm: number, y_mm: number) => void; on_remove: () => void; children: ReactNode }) {
  const mm = signature_image_mm(image);
  const { before, blank, after } = split_signature_blank(text);
  return (
    <div
      className={styles.signature_edit}
      style={{ paddingTop: zoom_mm(Math.max(0, mm.height - 3.5)) }}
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
            <DocImage image={image} signature extra={styles.signature_overlay} style={{ bottom: zoom_mm(-(signature_line_drop_mm - 0.9)) }} on_resize={on_resize} on_move={on_move} on_remove={on_remove} />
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
export function BlockImageEditor({ image, place, signature, text = "", ink_id, ink, on_pen, on_change, children }: { image: SignatureImage | null; place: ImagePlace; signature: boolean; text?: string; ink_id?: string; ink?: InkStroke[]; on_pen?: () => void; on_change: (image: SignatureImage | null) => void; children: ReactNode }) {
  const [open, set_open] = useState(false);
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
    on_change(next);
  };
  // 처음 자리(서명 칸은 밑줄 위, 다른 칸은 칸 아래·왼쪽)에서 바뀐 것이 있는지 — 옮긴 거리·예전에 고른 자리·정렬
  // [원래대로]: 옮긴 거리·예전에 고른 자리·정렬·크기·비율을 모두 처음 넣었을 때로 (2026-12-08 담당자 요청 — 원래 자리로·원래 비율·기본 크기를 하나로)
  const changed = Boolean(image && (image.offset_x_mm !== undefined || image.offset_y_mm !== undefined || image.position || image.align || image.width_mm !== undefined || image.height_mm !== undefined));
  const reset_image = () => {
    if (!image) return;
    const rest = { ...image };
    delete rest.offset_x_mm;
    delete rest.offset_y_mm;
    delete rest.position;
    delete rest.align;
    delete rest.width_mm;
    delete rest.height_mm;
    on_change(rest);
  };
  // 끌어 옮긴 거리 (0이면 지움)
  const set_offset = (x: number, y: number) => {
    if (!image) return;
    const rest = { ...image };
    delete rest.offset_x_mm;
    delete rest.offset_y_mm;
    on_change({ ...rest, ...(x ? { offset_x_mm: x } : {}), ...(y ? { offset_y_mm: y } : {}) });
  };
  const picture = image && <DocImage image={image} signature={signature} on_resize={set_size} on_move={set_offset} on_remove={() => on_change(null)} />;
  const pick = () => set_open(true);
  return (
    // data-ink: 펜으로 그린 획이 붙는 칸 (획 자리는 이 상자 왼쪽 위 기준)
    <div className={styles.block_image} data-ink={ink_id}>
      {ink && <InkLayer strokes={ink} />}
      {image && place === "above" && picture}
      {/* 문장 끝에: 글 칸과 이미지를 한 칸(점선 상자) 안에, 글 바로 뒤에 이미지 (아래 끝을 글 줄에 맞춤) */}
      {image && place === "inline" ? (
        <div className={styles.inline_row}>
          {children}
          {picture}
        </div>
      ) : image && place === "line" ? (
        <OnLineBox text={text} image={image} on_resize={set_size} on_move={set_offset} on_remove={() => on_change(null)}>
          {children}
        </OnLineBox>
      ) : (
        children
      )}
      {image && place === "below" && picture}
      {/* 칸 오른쪽 아래 (마우스를 올리거나 고칠 때): [✎ 펜] 번역본 위에 펜으로 그리기 켜기(2026-12-08), [+ 이미지] */}
      {/* 칸 오른쪽 아래 도구 (칸에 마우스를 올리거나 고칠 때, 이미지를 선택했을 때만 보임 — 평소에는 이미지·펜 그림만 보이게, 2026-12-08)
          [✎ 펜] 번역본 위에 펜으로 그리기, 이미지가 없으면 [+ 이미지], 있으면 [이미지 바꾸기]·[이미지 빼기]·[원래대로](옮겼거나 크기를 바꿨을 때) */}
      {/* 2026-12-08 담당자 요청: 마우스를 올리면 나오는 [✎ 펜]·[+ 이미지]는 서명 칸에만. 다른 칸은 이미 넣은 이미지가 있을 때 그 이미지를 눌러 선택한 동안만 도구가 보임 */}
      {/* 2026-12-09 담당자 요청: 서명 칸 아래의 [✎ 펜]·[+ 이미지]도 없앰 — 번역본 맨 위 버튼으로 시작한다. 이 줄은 이미지가 있는 칸의 도구만 */}
      {image && (
      <span className={`${styles.block_tools}${signature ? "" : ` ${styles.block_tools_selected_only}`}`} data-image-tools="">
        {on_pen && (
          <button type="button" className={`${styles.block_image_add} ${styles.block_pen}`} onClick={on_pen} title="번역문 위 어디든 펜으로 그리기 (내보낸 Word·PDF에도 같은 자리에)">
            ✎ 펜
          </button>
        )}
        {!image ? (
          <button type="button" className={styles.block_image_add} onClick={pick} title={signature ? "서명 칸에 이미지 넣기 — 직인·서명(밑줄 위에 겹침)" : "이 칸 아래(또는 위)에 이미지 넣기 — 로고·인증 마크·제품 사진 등"}>
            + 이미지
          </button>
        ) : (
          <>
            <button type="button" className={styles.block_image_add} onClick={pick}>
              이미지 바꾸기
            </button>
            <button type="button" className={styles.block_image_add} onClick={() => on_change(null)}>
              이미지 빼기
            </button>
            {changed && (
              <button type="button" className={styles.block_image_add} onClick={reset_image} title={place === "line" && !split_signature_blank(text).blank ? "처음 자리·크기로 (글에 밑줄(___)이 없어 글 끝에 붙습니다)" : "끌어 옮긴 자리·바꾼 크기·비율을 처음 넣었을 때로"}>
                원래대로
              </button>
            )}
          </>
        )}
      </span>
      )}
      {open && (
        <SealDialog
          signature={signature}
          on_close={() => set_open(false)}
          on_pick={(picked) => {
            // 바꿀 때는 자리·정렬은 그대로 (크기는 새 이미지 비율이 달라 기본으로)
            on_change({ ...picked, ...(image?.position ? { position: image.position } : {}), ...(image?.align ? { align: image.align } : {}) });
            set_open(false);
          }}
        />
      )}
    </div>
  );
}

export function SealDialog({ signature, on_close, on_pick }: { signature: boolean; on_close: () => void; on_pick: (image: SignatureImage) => void }) {
  const [seals, set_seals] = useState<Seal[]>(() => list_seals());
  const [register, set_register] = useState(true);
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

  async function upload(file: File) {
    set_error("");
    set_busy(true);
    try {
      finish(await read_seal_image(file));
    } catch (failure) {
      set_error(failure instanceof SealError ? failure.message : "이미지를 넣지 못했습니다.");
    } finally {
      set_busy(false);
      if (file_ref.current) file_ref.current.value = "";
    }
  }

  return (
    <CoaDialog title={signature ? "서명 칸 이미지" : "이미지 넣기"} on_close={on_close}>
      <p className={styles.hint}>
        {signature
          ? "서명 칸 글 끝 기본 배치(글 위·아래로 이동 가능) 및 Word·PDF 내보내기 시 포함. 번역본 직인 사용 전 회사 규정 확인 필요."
          : "넣은 이미지는 처음에 이 칸 아래에 들어가고(칸 위로, 가운데·오른쪽 정렬로 바꿀 수 있음), 내보낸 Word·PDF에도 같은 자리에 들어갑니다. 원본에 없는 인증 마크 등을 넣을 때는 회사 규정을 확인해 주세요."}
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
        <p className={styles.hint}>등록한 이미지가 없습니다. 아래에서 이미지를 올리면 다음부터 여기서 고를 수 있습니다.</p>
      )}
      <div className={styles.seal_upload}>
        <input
          ref={file_ref}
          type="file"
          accept={seal_accept}
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void upload(file);
          }}
        />
        <button type="button" className={styles.button} disabled={busy} onClick={() => file_ref.current?.click()}>
          {busy ? "이미지 읽는 중…" : "새 이미지 올리기"}
        </button>
        <label className={styles.seal_register}>
          <input type="checkbox" checked={register} onChange={(event) => set_register(event.target.checked)} />
          자주 쓰는 이미지로 등록해 다음에도 쓰기 (회사 직인·로고 등, 최대 {max_seals}개)
        </label>
      </div>
      {error && (
        <p className={styles.alert} role="alert">
          {error}
        </p>
      )}
    </CoaDialog>
  );
}
