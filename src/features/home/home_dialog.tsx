"use client";

// HOME 팝업. 브라우저 기본 <dialog>를 써서 Esc 닫기, 바깥 클릭 닫기, 닫은 뒤 원래 버튼으로 초점 복귀를 처리한다.
import { CloseGlyph } from "./glyph_icons";
import { useEffect, useId, useRef, type ReactNode, type RefObject } from "react";
import styles from "../../app/home.module.css";

export function HomeDialog({
  title,
  on_close,
  children,
  footer,
  wide = false,
  compact = false,
  class_name = "",
  anchor,
  hide_close = false,
}: {
  title: string;
  on_close: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
  // 작은 창: 좁은 폭, 여백·제목·아래 버튼 줄을 줄인다 (국가 추가)
  compact?: boolean;
  // 창마다 크기를 따로 정할 때 (환율 상세 창 등)
  class_name?: string;
  // 주면 화면 가운데가 아니라 이 요소 바로 아래(오른쪽 끝 맞춤)에 붙여서 연다. 좁은 화면이나 자리가 모자라면 가운데
  anchor?: RefObject<HTMLElement | null>;
  // 제목 줄 오른쪽 ×를 두지 않는다 (아래 [닫기]가 있는 작은 창: 통화·국가 추가). Esc·바깥 클릭으로도 닫힘
  hide_close?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const close_ref = useRef(on_close);
  const anchor_ref = useRef(anchor);
  const heading_id = useId();

  useEffect(() => {
    close_ref.current = on_close;
    anchor_ref.current = anchor;
  }, [on_close, anchor]);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!dialog.open) dialog.showModal();
    // 창 안에서 처음 입력할 칸(data-autofocus)에 커서를 둔다.
    // React autoFocus는 창이 열리기 전에 실행돼 커서가 들어가지 않는다(창을 연 버튼·선택 칸에 그대로 남음)
    const first_input = dialog.querySelector<HTMLElement>("[data-autofocus]");
    if (first_input) first_input.focus();
    else {
      // 입력 칸이 없는 창(목록·상세)은 브라우저가 × 버튼에 초점을 두어 열자마자 굵은 테두리가 보인다.
      // 창 자체에 초점을 두면 테두리 없이 열리고, Tab을 누르면 ×부터 차례로 간다 (2026-12-10 창 점검)
      dialog.tabIndex = -1;
      dialog.focus();
    }
    const on_cancel = (event: Event) => {
      event.preventDefault();
      close_ref.current();
    };
    dialog.addEventListener("cancel", on_cancel);
    // 칸의 이름표(글자 오른쪽 빈 곳, 칸 바로 위 포함)를 눌러도 칸이 선택되거나 목록·달력이 열리지 않게 한다 (2026-12-10 담당자).
    // 이름표가 클릭을 칸으로 전달해, 빈 곳을 눌러 닫은 드롭다운이 도로 열리고 칸 밖을 눌렀는데도 파란 테두리가 생겼다.
    // 체크 칸의 이름표('종일 일정' 등)만 그대로(누르면 체크). 화면 읽기 프로그램의 이름표 연결(for)은 바뀌지 않는다
    const on_label_click = (event: MouseEvent) => {
      if (!(event.target instanceof Element)) return;
      const control = event.target.closest("label")?.control;
      if (!control || control.contains(event.target)) return;
      if (control instanceof HTMLInputElement && (control.type === "checkbox" || control.type === "radio")) return;
      event.preventDefault();
    };
    dialog.addEventListener("click", on_label_click, true);
    const place = () => place_dialog(dialog, anchor_ref.current?.current);
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      dialog.removeEventListener("cancel", on_cancel);
      dialog.removeEventListener("click", on_label_click, true);
      if (dialog.open) dialog.close();
      if (opener?.isConnected) opener.focus();
    };
  }, []);

  return (
    <dialog
      ref={ref}
      className={`${styles.dialog} ${wide ? styles.dialog_wide : ""} ${compact ? styles.dialog_compact : ""} ${class_name}`}
      aria-labelledby={heading_id}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) close_ref.current();
      }}
    >
      <div className={styles.dialog_head}>
        <h2 id={heading_id}>{title}</h2>
        {!hide_close && (
          <button type="button" className={styles.icon_button} onClick={() => close_ref.current()} aria-label="닫기">
            <CloseGlyph size={14} />
          </button>
        )}
      </div>
      <div className={styles.dialog_body}>{children}</div>
      {footer && <div className={styles.dialog_foot}>{footer}</div>}
    </dialog>
  );
}

const anchor_gap = 8;
const edge = 16;
const min_width = 768;
const min_height = 320;

function place_dialog(dialog: HTMLDialogElement, anchor: HTMLElement | null | undefined) {
  const clear = () => {
    delete dialog.dataset.anchored;
    for (const key of ["top", "right", "left", "bottom", "margin", "max-height"]) dialog.style.removeProperty(key);
  };
  // 스크롤바 폭을 빼고 계산해야 카드 오른쪽 끝과 딱 맞는다
  const view_width = document.documentElement.clientWidth;
  if (!anchor || view_width < min_width) return clear();
  const rect = anchor.getBoundingClientRect();
  const top = rect.bottom + anchor_gap;
  const room = window.innerHeight - top - edge;
  if (room < min_height) return clear();
  dialog.dataset.anchored = "";
  dialog.style.margin = "0";
  dialog.style.top = `${top}px`;
  dialog.style.bottom = "auto";
  dialog.style.left = "auto";
  dialog.style.right = `${Math.max(edge, view_width - rect.right)}px`;
  dialog.style.maxHeight = `${room}px`;
}
