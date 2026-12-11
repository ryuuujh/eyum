"use client";

// 환율·현지 시각 띠: 칸 폭에 들어가는 항목만 한 줄로 보여 주고, 넘치는 항목은 [+N] 버튼으로 묶는다.
// [+N]을 누르면 숨은 항목이 작은 목록으로 펼쳐진다. 좁은 화면(태블릿·휴대폰)에서는 모두 보여 준다.
import { useEffect, useRef, useState, type ReactNode } from "react";
import styles from "../../app/home.module.css";

// 확대·축소해도 100%와 같은 한 줄 배치를 쓰므로 항상 참 (2026-12-09, home.module.css의 `@media (min-width: 0)`와 같게)
const desktop_query = "(min-width: 0)";
const more_width = 50; // [+N] 버튼(42px, +1 ~ +99 같은 폭) + 간격 자리

export function StripFit<K extends string>({
  keys,
  label,
  render_item,
  render_detail,
  more_label,
  pinned = 1,
}: {
  keys: K[];
  /** 앞에서부터 이 개수만큼은 폭과 상관없이 항상 보인다 ([+N]에 들어가지 않음) */
  pinned?: number;
  /** 목록 이름 (스크린 리더) */
  label: string;
  /** 띠에 놓일 항목 (<li>) */
  render_item: (key: K) => ReactNode;
  /** [+N] 목록에 놓일 한 줄 (<li> 안 내용) */
  render_detail: (key: K) => ReactNode;
  /** [+N] 버튼 설명 */
  more_label: string;
}) {
  const box_ref = useRef<HTMLDivElement>(null);
  const measure_ref = useRef<HTMLUListElement>(null);
  const more_ref = useRef<HTMLDivElement>(null);
  const [fit, set_fit] = useState(keys.length);
  const [open, set_open] = useState(false);
  const signature = keys.join("|");

  // 숨긴 복사본으로 항목 폭을 재서 몇 개가 들어가는지 계산한다 (폭·내용이 바뀔 때마다)
  useEffect(() => {
    const box = box_ref.current;
    const measure = measure_ref.current;
    if (!box || !measure) return;
    const observer = new ResizeObserver(() => {
      if (!window.matchMedia(desktop_query).matches) {
        set_fit(Number.POSITIVE_INFINITY);
        return;
      }
      const gap = parseFloat(getComputedStyle(measure).columnGap) || 0;
      // 대시보드를 줄여서 볼 때(home_dashboard.tsx의 useFitZoom)는 getBoundingClientRect가 줄어든 크기를 돌려준다.
      // clientWidth(줄이기 전 단위)와 같은 단위로 맞추려고 그 비율로 되돌린다
      const scale = box.offsetWidth ? box.getBoundingClientRect().width / box.offsetWidth || 1 : 1;
      const widths = [...measure.children].map((item) => item.getBoundingClientRect().width / scale);
      const available = box.clientWidth;
      // 보이는 칸은 폭을 똑같이 나눠 가지므로, 가장 넓은 항목이 한 칸에 들어가는 만큼만 보여 준다.
      // 고정 항목은 폭과 상관없이 항상 보인다 (좁으면 CSS가 칸 안 내용을 줄인다)
      const fixed = Math.max(1, Math.min(pinned, widths.length));
      const fits = (count: number) => {
        const slot = Math.max(...widths.slice(0, count));
        const more = count < widths.length ? more_width : 0; // 다 들어가면 [+N] 자리는 필요 없다
        return slot * count + gap * (count - 1) + more <= available + 0.5;
      };
      let count = fixed;
      while (count < widths.length && fits(count + 1)) count += 1;
      set_fit(count);
    });
    observer.observe(box);
    observer.observe(measure);
    return () => observer.disconnect();
  }, [signature, pinned]);

  const visible = keys.slice(0, fit);
  const hidden = keys.slice(fit);
  const show_list = open && hidden.length > 0;

  // 목록 바깥을 누르거나 Esc를 누르면 닫는다
  useEffect(() => {
    if (!show_list) return;
    const on_down = (event: MouseEvent) => {
      if (!more_ref.current?.contains(event.target as Node)) set_open(false);
    };
    const on_key = (event: KeyboardEvent) => {
      if (event.key === "Escape") set_open(false);
    };
    document.addEventListener("mousedown", on_down);
    document.addEventListener("keydown", on_key);
    return () => {
      document.removeEventListener("mousedown", on_down);
      document.removeEventListener("keydown", on_key);
    };
  }, [show_list]);

  return (
    <div ref={box_ref} className={styles.strip_fit}>
      <ul className={styles.strip_list} aria-label={label}>
        {visible.map((key) => render_item(key))}
      </ul>
      {hidden.length > 0 && (
        <div ref={more_ref} className={styles.more_wrap}>
          <button
            type="button"
            className={styles.more_chip}
            aria-expanded={show_list}
            aria-label={`${more_label} ${hidden.length}개 더 보기`}
            title={`${more_label} ${hidden.length}개 더 보기`}
            onClick={() => set_open((value) => !value)}
          >
            +{hidden.length}
          </button>
          {show_list && (
            <ul className={styles.strip_popover} aria-label={`${label} (더 보기)`}>
              {hidden.map((key) => (
                <li key={key}>{render_detail(key)}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      {/* 폭 측정용 숨은 복사본 (화면·키보드·스크린 리더에서 제외) */}
      <ul ref={measure_ref} className={styles.strip_measure} aria-hidden="true" inert>
        {keys.map((key) => render_item(key))}
      </ul>
    </div>
  );
}
