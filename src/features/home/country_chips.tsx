"use client";

// 일정 등록 창의 관련 국가: 칩 한 줄 (2026-12-12 채채 시안 PopEventNew).
// [공통] + 일정에 쓰인 국가(일정 등록 창 목록에서 뺀 국가 제외, 이름순) + 지금 고른 국가, 끝의 [+]를 누르면 칩 아래에 국가 검색 칸.
// 검색해 고른 국가는 이 창에서 바로 칩이 되고, 일정을 저장하면 '쓰인 국가'가 되어 다음에도 보인다 (지금의 국가 선택 칸과 같은 규칙).
import { PlusGlyph } from "./glyph_icons";
import { useMemo, useRef, useState } from "react";
import styles from "../../app/home.module.css";
import { country_name } from "./home_constants";
import { useHomeEvents, useHomePrefs } from "./home_store";
import { search_countries } from "./world_countries";

export function CountryChips({ value, on_change, empty_label = "공통" }: { value: string; on_change: (code: string) => void; empty_label?: string }) {
  const events = useHomeEvents().value;
  const hidden = useHomePrefs().value.hidden_event_countries;
  const [added, set_added] = useState<string[]>([]);
  const [searching, set_searching] = useState(false);
  const [query, set_query] = useState("");
  const input_ref = useRef<HTMLInputElement>(null);
  const codes = useMemo(() => {
    const used = [...new Set(events.flatMap((event) => (event.country_code ? [event.country_code] : [])))].filter((code) => !hidden.includes(code));
    const all = [...new Set([...used, ...added, ...(value ? [value] : [])])];
    return all.sort((a, b) => a.localeCompare(b));
  }, [events, hidden, added, value]);
  const matches = useMemo(() => (query.trim() ? search_countries(query).slice(0, 6) : []), [query]);

  function pick(code: string) {
    set_added((current) => (current.includes(code) ? current : [...current, code]));
    on_change(code);
    set_searching(false);
    set_query("");
  }

  const chip = (code: string, label: string) => (
    <button key={code || "none"} type="button" role="radio" aria-checked={value === code} className={styles.country_chip} data-on={value === code || undefined} title={code ? country_name(code) : undefined} onClick={() => on_change(code)}>
      {value === code && (
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M5 12l5 5 9-10" />
        </svg>
      )}
      {label}
    </button>
  );

  return (
    <div className={styles.country_chips_wrap}>
      <div className={styles.country_chips} role="radiogroup" aria-label="관련 국가">
        {chip("", empty_label)}
        {codes.map((code) => chip(code, code))}
        <button
          type="button"
          className={styles.country_chip_add}
          aria-label="국가 추가"
          aria-expanded={searching}
          onClick={() => {
            set_searching((now) => !now);
            window.setTimeout(() => input_ref.current?.focus(), 0);
          }}
        >
          <PlusGlyph size={11} />
        </button>
      </div>
      {searching && (
        <div className={styles.country_find}>
          <input
            ref={input_ref}
            className={styles.input}
            value={query}
            placeholder="국가 검색 (예: 베트남, VN)"
            aria-label="국가 검색"
            onChange={(e) => set_query(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                if (matches[0]) pick(matches[0].code);
              }
              if (e.key === "Escape") {
                e.stopPropagation();
                e.preventDefault();
                set_searching(false);
              }
            }}
          />
          {matches.length > 0 && (
            <ul className={styles.country_find_list}>
              {matches.map((item) => (
                <li key={item.code}>
                  <button type="button" onClick={() => pick(item.code)}>
                    <b>{item.code}</b>
                    {item.name}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {query.trim() && matches.length === 0 && <p className={styles.field_hint}>찾는 국가 없음</p>}
        </div>
      )}
    </div>
  );
}
