// 입력 칸에 붙여 띄우는 목록(날짜 달력·시간 목록)의 자리. 브라우저 맨 위 층(popover)에 띄우므로 창 아래 버튼을 덮을 수 있어,
// 창(dialog) 안이면 아래 버튼 줄([취소]·[저장] 등)을 가리지 않는 자리를 고른다 (PR #37: 종료 날짜 달력이 [저장]을 덮어
// 그 자리를 누르면 날짜가 골라지던 문제).
// 순서: 칸 아래 → 칸 위 → 버튼 줄 왼쪽으로 비켜 아래(위아래 모두 버튼을 덮을 때) → 예전처럼(아래, 넘치면 위).
// 창 밖이거나 버튼 줄이 없으면 예전과 같다(아래, 화면을 넘치면 위).
import styles from "../../app/home.module.css";

const gap = 4;
const margin = 8;

/**
 * below_first: 화면 안에 들어가면 늘 칸 아래 (2026-12-11 담당자 요청 — 종료 시간 휠이 칸 위로 떠서 헷갈림). 시간 휠은 낮아서(116px)
 * 아래 버튼 줄 위쪽 끝만 조금 덮고, 보이는 버튼 부분을 누르면 휠이 닫히며 그 버튼이 눌린다
 */
export function place_popup(input: HTMLElement, size: { width: number; height: number }, left: number, below_first = false) {
  const rect = input.getBoundingClientRect();
  const below = rect.bottom + gap;
  const above = rect.top - gap - size.height;
  const fits_below = below + size.height <= window.innerHeight - margin;
  const fits_above = above >= margin;
  const buttons = [...(input.closest("dialog")?.querySelectorAll<HTMLElement>(`.${styles.dialog_foot} button`) ?? [])]
    .map((button) => button.getBoundingClientRect())
    .filter((box) => box.width > 0 && box.height > 0);
  const covers = (top: number, x: number) =>
    buttons.some((box) => top < box.bottom + margin && top + size.height > box.top - margin && x < box.right + margin && x + size.width > box.left - margin);

  if (fits_below && (below_first || !covers(below, left))) return { top: below, left };
  if (fits_above && !covers(above, left)) return { top: above, left };
  const fallback = fits_below ? below : Math.max(margin, above);
  if (buttons.length) {
    const shifted = Math.min(left, Math.min(...buttons.map((box) => box.left)) - margin - size.width);
    if (shifted >= margin && !covers(fallback, shifted)) return { top: fallback, left: shifted };
  }
  return { top: fallback, left };
}
