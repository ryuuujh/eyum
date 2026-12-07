"use client";

// HOME 국가 선택 칸 (캘린더 일정 국가, 일정·메모의 관련 국가, 메모 국가 필터).
// 목록에는 기본 국가(싱가포르·프랑스)와 사용자가 추가한 국가만 보이고, 맨 아래 [+ 국가 추가]를 고르면
// 전 세계 국가 검색 창이 바로 열린다. 고른 국가는 HOME 화면 설정(브라우저 저장)에 남아 모든 국가 선택 칸에 함께 보인다.
// 맨 아래 [✎ 목록 편집]을 고르면 목록에 있는 국가를 ✕로 뺄 수 있다(기본 국가 싱가포르·프랑스도 뺄 수 있음).
// 목록에서 빼도 그 국가로 저장된 일정·메모의 국가 이름은 그대로 보이고, 다시 [+ 국가 추가]로 넣을 수 있다.
// 창은 브라우저 popover(맨 위 층)로 띄워 대화 상자 안에서도 잘리지 않는다.
import { useEffect, useMemo, useRef, useState } from "react";
import styles from "../../app/home.module.css";
import { country_name, default_countries } from "./home_constants";
import { HomeStoreError, save_prefs, useHomePrefs } from "./home_store";
import { open_after_pick, place_panel } from "./editable_list_select";
import { focus_first_option, PickList } from "./pick_list";
import { search_countries } from "./world_countries";

const add_value = "__add_country__";
const edit_value = "__edit_countries__";
const panel_width = 140; // 최소 폭. 창은 선택 칸 폭에 딱 맞춘다 (일정 국가 칸 140px, 관련 국가 칸 209px 등, 2026-12-07)
const panel_height = 312;
const narrow_panel_height = 216;
// 등록·작성 창(일정·메모) 안의 국가 추가 창: 짧게(약 5줄) 해서 칸 아래로 열리게 (2026-12-07)
const dialog_panel_height = 240;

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
  const list_ref = useRef<HTMLUListElement>(null);
  const [open, set_open] = useState(false);
  // 창 종류: 국가 추가(검색) / 목록 편집(✕로 빼기)
  const [mode, set_mode] = useState<"add" | "edit">("add");
  const [query, set_query] = useState("");
  // 창이 좁으면(일정 국가 칸 140px) 검색 칸 안내를 '국가 검색'만
  const [wide, set_wide] = useState(true);
  const [error, set_error] = useState("");
  const listed = prefs.value.countries;
  // 지금 고른 국가가 목록에 없으면(예전에 저장된 일정 등) 그 국가도 보여 준다
  const shown = value && !listed.includes(value) && !extra_options.some((option) => option.value === value) ? [...listed, value] : listed;

  const matches = useMemo(() => search_countries(query), [query]);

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
    if (open && mode === "add") search_ref.current?.focus();
  }, [open, mode]);

  function open_panel(next_mode: "add" | "edit") {
    const panel = panel_ref.current;
    const anchor = select_ref.current;
    if (!panel || !anchor) return;
    const rect = anchor.getBoundingClientRect();
    // 선택 칸 바로 아래에 칸과 같은 폭으로 붙인다 (칸이 140px보다 좁을 때만 140px로 하고 오른쪽 끝을 칸에 맞춤)
    const width = Math.max(rect.width, panel_width);
    const left = Math.min(Math.max(8, rect.right - width), window.innerWidth - width - 8);
    panel.style.width = `${width}px`;
    set_wide(width >= 200);
    // 좁은 창(일정 국가 칸 140px)은 글자·배지를 줄여 이름이 잘리지 않고 더 많은 줄이 보이게 (home.module.css)
    if (width < 200) panel.dataset.narrow = "";
    else delete panel.dataset.narrow;
    panel.style.left = `${left}px`;
    // 좁은 창은 세로도 짧게(216px, 약 6줄) 열어 아래 화면을 덜 가린다
    const dialog = anchor.closest("dialog");
    const short = dialog && next_mode === "add";
    if (short) panel.style.height = `${dialog_panel_height}px`;
    else panel.style.removeProperty("height");
    place_panel(panel, rect, width < 200 ? narrow_panel_height : short ? dialog_panel_height : panel_height);
    // 등록 창 안에서 아래로 열면 창 아래 버튼([저장] 등)을 덮지 않게 그 위 8px에서 끝낸다 (2026-12-07).
    // 창이 버튼과 가로로 겹치지 않으면(메모 작성 창의 왼쪽 국가 칸) 버튼 줄 위로 내려와도 된다
    const foot = dialog?.querySelector<HTMLElement>(`.${styles.dialog_foot}`);
    const covers_button = [...(foot?.querySelectorAll("button") ?? [])].some((button) => {
      const box = button.getBoundingClientRect();
      return box.left < left + width && box.right > left;
    });
    if (foot && covers_button && panel.style.top !== "auto") {
      const room = foot.getBoundingClientRect().top - (rect.bottom + 4) - 8;
      if (room >= 160) panel.style.maxHeight = `${Math.min(parseFloat(panel.style.maxHeight) || room, room)}px`;
    }
    set_query("");
    set_mode(next_mode);
    set_error("");
    panel.showPopover();
  }

  /** 목록 편집: 국가를 목록에서 뺀다. 기본 국가(싱가포르·프랑스)는 '뺀 기본 국가'로 기억해 다시 생기지 않게 한다 */
  function remove(code: string) {
    try {
      const removed = prefs.value.removed_default_countries;
      save_prefs({
        countries: listed.filter((item) => item !== code),
        ...(default_countries.includes(code) && !removed.includes(code) ? { removed_default_countries: [...removed, code] } : {}),
      });
      set_error("");
    } catch (caught) {
      set_error(caught instanceof HomeStoreError ? caught.message : "국가 목록을 저장하지 못했습니다.");
    }
  }

  function choose(code: string) {
    if (!listed.includes(code)) {
      try {
        // 뺐던 기본 국가를 다시 고르면 '뺀 기본 국가'에서도 지운다
        save_prefs({ countries: [...listed, code], removed_default_countries: prefs.value.removed_default_countries.filter((item) => item !== code) });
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
          // 드롭다운을 닫는 클릭이 끝난 다음에 연다 (바로 열면 일부 브라우저에서 창이 열리자마자 닫힘)
          if (e.target.value === add_value) open_after_pick(() => open_panel("add"));
          else if (e.target.value === edit_value) open_after_pick(() => open_panel("edit"));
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
        <option value={edit_value}>✎ 목록 편집</option>
      </select>
      {error && <span className={styles.field_error} role="alert">{error}</span>}
      <div ref={panel_ref} popover="auto" className={`${styles.country_panel} ${mode === "edit" ? styles.country_panel_edit : ""}`} role="dialog" aria-label={mode === "edit" ? "국가 목록 편집" : "국가 추가"}>
        {open && mode === "edit" && (
          <>
            <p className={styles.type_panel_title}>목록 편집</p>
            <ul className={styles.type_rows}>
              {listed.map((code) => (
                <li key={code} className={styles.type_row} data-current={code === value || undefined}>
                  <span>{country_name(code)}</span>
                  <button type="button" className={styles.type_remove} onClick={() => remove(code)} aria-label={`${country_name(code)} 목록에서 빼기`} title="목록에서 빼기">
                    ✕
                  </button>
                </li>
              ))}
              {listed.length === 0 && <li className={styles.country_none}>목록에 국가가 없습니다.</li>}
            </ul>
            {error && <p className={styles.field_error} role="alert">{error}</p>}
            <button type="button" className={styles.country_edit_add} onClick={() => set_mode("add")}>+ 국가 추가</button>
          </>
        )}
        {open && mode === "add" && (
          <>
            <input
              ref={search_ref}
              type="search"
              className={styles.country_search}
              value={query}
              onChange={(e) => set_query(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  focus_first_option(list_ref.current);
                } else if (e.key === "Enter" && matches[0]) {
                  e.preventDefault();
                  choose(matches[0].code);
                }
              }}
              placeholder={wide ? "국가 검색 (예: 말레이시아)" : "국가 검색"}
              aria-label="국가 이름 검색"
            />
            {/* 현지 시각·통화 [추가] 창과 같은 목록 모양(코드 배지 + 이름), 이 작은 창 크기에 맞춤 (안내 줄은 두지 않음, 2026-12-07) */}
            <PickList
              compact
              list_ref={list_ref}
              input_ref={search_ref}
              label="국가 검색 결과"
              current={value}
              on_pick={choose}
              items={matches.map((country) => ({ key: country.code, code: country.code, name: country.name }))}
            />
          </>
        )}
      </div>
    </>
  );
}
