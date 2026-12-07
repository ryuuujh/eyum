"use client";

// [+ 통화 추가]·[+ 국가 추가] 창이 함께 쓰는 고르기 목록과 알림 (같은 모양).
// - 줄: 왼쪽 코드 배지(USD·FR) + 이름 + 옅은 부가 설명(100 단위 등). 누르면 고름
// - 키보드: 검색 칸에서 ↓ → 첫 줄, 목록 안에서 ↑↓ 이동(첫 줄에서 ↑ → 검색 칸), Home/End
import type { KeyboardEvent, RefObject } from "react";
import styles from "../../app/home.module.css";

export type PickItem = { key: string; code: string; name: string; sub?: string };

/** 검색 칸의 ↓: 목록 첫 줄로 */
export function focus_first_option(list: HTMLElement | null) {
  list?.querySelector<HTMLButtonElement>("button")?.focus();
}

export function PickList({ items, on_pick, label, list_ref, input_ref, empty = "검색 결과 없음", current, compact = false, checked }: {
  items: PickItem[];
  /** 지금 고른 항목 (초록 표시) */
  current?: string;
  /** 작은 창(관련 국가 [+ 국가 추가])용: 줄을 조금 낮게, 높이는 창에 맞춤 */
  compact?: boolean;
  /** 여러 개를 골라 두는 목록(통화 추가): 고른 줄은 초록 바탕 + 오른쪽 ✓ */
  checked?: string[];
  on_pick: (key: string) => void;
  label: string;
  list_ref: RefObject<HTMLUListElement | null>;
  input_ref: RefObject<HTMLInputElement | null>;
  empty?: string;
}) {
  function on_key(event: KeyboardEvent<HTMLUListElement>) {
    const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("button")];
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (index < 0) return;
    const next = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: buttons.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    if (next < 0) input_ref.current?.focus();
    else buttons[Math.min(next, buttons.length - 1)]?.focus();
  }

  return (
    <ul ref={list_ref} className={`${styles.pick_list} ${compact ? styles.pick_list_compact : ""}`} aria-label={label} onKeyDown={on_key}>
      {items.map((item) => (
        <li key={item.key}>
          <button
            type="button"
            className={styles.pick_option}
            aria-current={item.key === current || undefined}
            aria-pressed={checked ? checked.includes(item.key) : undefined}
            onClick={() => on_pick(item.key)}
          >
            <span className={styles.pick_code}>{item.code}</span>
            <span className={styles.pick_name}>{item.name}</span>
            {item.sub && <span className={styles.pick_sub}>{item.sub}</span>}
            {checked?.includes(item.key) && (
              <svg className={styles.pick_check} viewBox="0 0 16 16" aria-hidden="true">
                <path d="m3.5 8.5 3 3 6-6.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            )}
          </button>
        </li>
      ))}
      {items.length === 0 && <li className={styles.pick_empty}>{empty}</li>}
    </ul>
  );
}

/** 고를 수 없을 때 목록 아래 알림 (아이콘 + 문구, ' · '로 이어진 문구는 두 줄) */
export function PickAlert({ message }: { message: string }) {
  return (
    <p className={styles.pick_alert} role="alert">
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <path d="M8 4.75v3.75M8 11.1v.15" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
      {/* ' · ' 앞은 무엇이 문제인지, 뒤는 어떻게 하면 되는지: 위아래 두 줄로 나눈다 */}
      <span className={styles.pick_alert_text}>
        {message.split(" · ").map((line, index) => (
          <span key={index} className={index > 0 ? styles.pick_alert_sub : undefined}>{line}</span>
        ))}
      </span>
    </p>
  );
}
