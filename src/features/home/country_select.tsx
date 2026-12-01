"use client";

// HOME 국가 선택 칸 (캘린더 일정 국가, 일정·메모의 관련 국가, 메모 국가 필터).
// 목록에는 기본 국가(싱가포르·프랑스)와 사용자가 추가한 국가만 보이고, 맨 아래 [+ 국가 추가]를 고르면
// 전 세계 국가 검색 창이 바로 열린다. 고른 국가는 HOME 화면 설정(브라우저 저장)에 남아 모든 국가 선택 칸에 함께 보인다.
// 창은 브라우저 popover(맨 위 층)로 띄워 대화 상자 안에서도 잘리지 않는다.
import { useEffect, useMemo, useRef, useState } from "react";
import styles from "../../app/home.module.css";
import { country_name } from "./home_constants";
import { HomeStoreError, save_prefs, useHomePrefs } from "./home_store";
import { world_countries } from "./world_countries";

const add_value = "__add_country__";
const panel_width = 240; // 최소 폭 (선택 칸이 이보다 넓으면 칸 폭)
const panel_height = 312;

export function CountrySelect({
  id,
  value,
  on_change,
  empty_label,
  extra_options = [],
  className,
  title,
  aria_label,
}: {
  id?: string;
  value: string;
  on_change: (value: string) => void;
  /** 값 없음('') 선택지 이름 (전체, 선택 안 함 등) */
  empty_label: string;
  /** 값 없음 다음에 놓을 선택지 (메모 필터의 '공통' 등) */
  extra_options?: { value: string; label: string }[];
  className?: string;
  title?: string;
  aria_label?: string;
}) {
  const prefs = useHomePrefs();
  const select_ref = useRef<HTMLSelectElement>(null);
  const panel_ref = useRef<HTMLDivElement>(null);
  const search_ref = useRef<HTMLInputElement>(null);
  const [open, set_open] = useState(false);
  const [query, set_query] = useState("");
  const [error, set_error] = useState("");
  const listed = prefs.value.countries;
  // 지금 고른 국가가 목록에 없으면(예전에 저장된 일정 등) 그 국가도 보여 준다
  const shown = value && !listed.includes(value) && !extra_options.some((option) => option.value === value) ? [...listed, value] : listed;

  const matches = useMemo(() => {
    const text = query.trim().toLowerCase();
    if (!text) return world_countries;
    return world_countries.filter((country) => country.name.toLowerCase().includes(text) || country.code.toLowerCase() === text);
  }, [query]);

  // 창이 열리고 닫히는 것(바깥 클릭·Esc 포함)을 따라간다
  useEffect(() => {
    const panel = panel_ref.current;
    if (!panel) return;
    const on_toggle = (event: Event) => set_open((event as ToggleEvent).newState === "open");
    panel.addEventListener("toggle", on_toggle);
    return () => panel.removeEventListener("toggle", on_toggle);
  }, []);

  // 창이 열리면 바로 검색할 수 있게 검색 칸에 커서를 둔다
  useEffect(() => {
    if (open) search_ref.current?.focus();
  }, [open]);

  function open_panel() {
    const panel = panel_ref.current;
    const anchor = select_ref.current;
    if (!panel || !anchor) return;
    const rect = anchor.getBoundingClientRect();
    // 선택 칸 바로 아래, 오른쪽 끝을 칸에 맞춰 붙인다 (칸이 넓으면 칸 폭만큼, 좁으면 최소 폭)
    const width = Math.max(rect.width, panel_width);
    const left = Math.min(Math.max(8, rect.right - width), window.innerWidth - width - 8);
    panel.style.width = `${width}px`;
    const below = rect.bottom + 4;
    const top = below + panel_height > window.innerHeight - 8 ? Math.max(8, rect.top - 4 - panel_height) : below;
    panel.style.left = `${left}px`;
    panel.style.top = `${top}px`;
    set_query("");
    panel.showPopover();
  }

  function choose(code: string) {
    if (!listed.includes(code)) {
      try {
        save_prefs({ countries: [...listed, code] });
        set_error("");
      } catch (caught) {
        set_error(caught instanceof HomeStoreError ? caught.message : "국가를 목록에 저장하지 못했습니다.");
      }
    }
    on_change(code);
    panel_ref.current?.hidePopover();
    select_ref.current?.focus();
  }

  return (
    <>
      <select
        ref={select_ref}
        id={id}
        className={className}
        value={value}
        title={title}
        aria-label={aria_label}
        onChange={(e) => {
          if (e.target.value === add_value) open_panel();
          else on_change(e.target.value);
        }}
      >
        <option value="">{empty_label}</option>
        {extra_options.map((option) => (
          <option key={option.value} value={option.value}>{option.label}</option>
        ))}
        {shown.map((code) => (
          <option key={code} value={code}>{country_name(code)}</option>
        ))}
        <option value={add_value}>+ 국가 추가</option>
      </select>
      {error && <span className={styles.field_error} role="alert">{error}</span>}
      <div ref={panel_ref} popover="auto" className={styles.country_panel} role="dialog" aria-label="국가 추가">
        {open && (
          <>
            <input
              ref={search_ref}
              type="search"
              className={styles.country_search}
              value={query}
              onChange={(e) => set_query(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && matches[0]) {
                  e.preventDefault();
                  choose(matches[0].code);
                }
              }}
              placeholder="국가 검색 (예: 말레이시아)"
              aria-label="국가 이름 검색"
            />
            <ul className={styles.country_list}>
              {matches.map((country) => (
                <li key={country.code}>
                  <button type="button" className={styles.country_option} aria-current={country.code === value || undefined} onClick={() => choose(country.code)}>
                    <span>{country.name}</span>
                    <span className={styles.country_code}>{country.code}</span>
                  </button>
                </li>
              ))}
              {matches.length === 0 && <li className={styles.country_none}>검색 결과가 없습니다.</li>}
            </ul>
            <p className={styles.country_hint}>고른 국가는 목록에 저장돼 다음부터 바로 선택할 수 있어요.</p>
          </>
        )}
      </div>
    </>
  );
}
