"use client";

// 캘린더 휴일 [+] 창 (2026-12-09, 2026-12-12 채채 요청으로 '휴일 국가' 편집 창으로 바꿈):
// 칩 줄에 보이는 국가를 한 목록으로 보여 준다. 줄을 누르면 휴일 켜기·끄기(켠 줄은 연한 초록, ✓ 없음), 커서를 올리면 보이는 ×는 칩 줄에서 빼기, 검색으로 국가 넣기.
// 한국은 맨 위 고정 줄(늘 표시). 켜는 수는 한국 포함 holiday_max + 1곳까지. [적용]으로 저장.
// 공휴일 서비스가 제공하는 국가만 검색 결과에 나온다. 제공하지 않는 국가를 찾으면 '말레이시아: 공휴일 정보 미제공' 안내.
// 저장은 HOME 화면 설정(브라우저 저장, eyum_home:prefs:v1 holiday_countries·holiday_chip_extra·holiday_chip_hidden)이다. DB는 쓰지 않는다.
import { CloseGlyph } from "./glyph_icons";
import { useMemo, useRef, useState, type RefObject } from "react";
import styles from "../../app/home.module.css";
import { country_name } from "./home_constants";
import { HomeDialog } from "./home_dialog";
import { HomeStoreError, save_prefs, useHomePrefs } from "./home_store";
import { holiday_home, holiday_max, holiday_supported } from "./holidays";
import { focus_first_option, PickAlert, PickList } from "./pick_list";
import { search_countries } from "./world_countries";

export function HolidayDialog({
  selected,
  chips,
  used,
  following,
  on_close,
}: {
  /** 지금 켜 둔 해외 국가 */
  selected: string[];
  /** 지금 칩 줄에 보이는 해외 국가 (켜 둔 것 + 꺼 둔 것) */
  chips: string[];
  /** 일정에 쓰인 국가 (빼면 숨김 목록에, 아니면 넣은 목록에서 지움) */
  used: string[];
  /** 캘린더에서 일정 국가를 고른 동안이면 그 국가 이름 */
  following?: string;
  on_close: () => void;
  /** 예전엔 + 버튼 아래에 붙여 열었음. 이제 다른 팝업처럼 가운데 (2026-12-12 채채) */
  anchor?: RefObject<HTMLElement | null>;
}) {
  const prefs = useHomePrefs().value;
  const [query, set_query] = useState("");
  const [error, set_error] = useState("");
  const [picked, set_picked] = useState<string[]>(() => selected.slice(0, holiday_max));
  const [list, set_list] = useState<string[]>(chips);
  const input_ref = useRef<HTMLInputElement>(null);
  const list_ref = useRef<HTMLUListElement>(null);
  const typed = query.trim().length > 0;
  const found = useMemo(() => (typed ? search_countries(query).filter((country) => country.code !== holiday_home) : []), [query, typed]);
  const matches = found.filter((country) => holiday_supported.has(country.code));
  const empty_text = found.length ? `${found[0].name}${found.length > 1 ? " 등" : ""}: 공휴일 정보 미제공` : "검색 결과 없음";
  const full = picked.length >= holiday_max;

  function toggle(code: string) {
    if (picked.includes(code)) {
      set_error("");
      return set_picked((current) => current.filter((item) => item !== code));
    }
    if (full) return set_error(`휴일은 한국 포함 ${holiday_max + 1}곳까지 · 켜 둔 국가를 먼저 끄기`);
    set_error("");
    set_picked((current) => [...current, code]);
  }

  /** 검색 결과를 누르면 목록에 넣고, 자리가 있으면 바로 켠다 */
  function add(code: string) {
    set_list((current) => (current.includes(code) ? current : [...current, code]));
    set_query("");
    if (!picked.includes(code) && !full) set_picked((current) => [...current, code]);
    set_error(full && !picked.includes(code) ? `${country_name(code)}는 꺼 둔 채로 넣음 · 켜려면 다른 국가를 먼저 끄기` : "");
    input_ref.current?.focus();
  }

  function remove(code: string) {
    set_list((current) => current.filter((item) => item !== code));
    set_picked((current) => current.filter((item) => item !== code));
    set_error("");
  }

  function submit() {
    const removed = chips.filter((code) => !list.includes(code));
    try {
      save_prefs({
        holiday_countries: picked,
        hide_foreign_holidays: false,
        holiday_chip_extra: list.filter((code) => !used.includes(code)),
        holiday_chip_hidden: [...new Set([...prefs.holiday_chip_hidden.filter((code) => !list.includes(code)), ...removed.filter((code) => used.includes(code))])],
      });
    } catch (caught) {
      return set_error(caught instanceof HomeStoreError ? caught.message : "설정을 저장하지 못했습니다.");
    }
    on_close();
  }

  return (
    <HomeDialog
      title="휴일 국가"
      on_close={on_close}
      class_name={styles.holiday_edit_dialog}
      footer={
        <>
          <button type="button" className={styles.button_secondary} onClick={on_close}>취소</button>
          <button type="button" className={styles.button_primary} onClick={submit}>적용</button>
        </>
      }
    >
      <div className={styles.city_form}>
        <input
          ref={input_ref}
          type="search"
          className={`${styles.input} ${styles.city_country_search}`}
          value={query}
          placeholder="국가 검색해서 넣기 (예: 프랑스)"
          aria-label="국가 검색"
          autoComplete="off"
          onChange={(e) => {
            set_query(e.target.value);
            set_error("");
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              focus_first_option(list_ref.current);
            } else if (e.key === "Enter") {
              e.preventDefault();
              if (typed && matches[0]) add(matches[0].code);
              else if (!typed) submit();
            }
          }}
          data-autofocus
        />
        {following && <p className={`${styles.pick_hint} ${styles.pick_hint_note}`}>지금은 {following}만 표시 중 · 아래는 국가 ‘전체’일 때</p>}
        <p className={`${styles.pick_hint} ${styles.pick_hint_row}`}>
          <span>누르면 켜기·끄기 · 한국은 항상 표시</span>
          <span className={styles.pick_hint_count} data-full={full || undefined} aria-label={`한국 포함 ${holiday_max + 1}곳 중 ${picked.length + 1}곳 켬`}>
            {picked.length + 1}/{holiday_max + 1}곳
          </span>
        </p>
        {typed ? (
          <PickList
            compact
            list_ref={list_ref}
            input_ref={input_ref}
            label="국가 검색 결과"
            on_pick={add}
            checked={list}
            empty={empty_text}
            items={matches.map((country) => ({ key: country.code, code: country.code, name: country.name }))}
          />
        ) : (
          <ul ref={list_ref} className={`${styles.pick_list} ${styles.pick_list_compact} ${styles.holiday_edit_list}`} aria-label="휴일 국가">
            <li>
              <span className={`${styles.pick_option} ${styles.holiday_edit_fixed}`} aria-pressed="true">
                <span className={styles.pick_code}>{holiday_home}</span>
                <span className={styles.pick_name}>{country_name(holiday_home)}</span>
                <span className={styles.pick_sub}>항상</span>
              </span>
            </li>
            {list.map((code) => (
              <li key={code} className={styles.holiday_edit_row}>
                <button type="button" className={styles.pick_option} aria-pressed={picked.includes(code)} onClick={() => toggle(code)}>
                  <span className={styles.pick_code}>{code}</span>
                  <span className={styles.pick_name}>{country_name(code)}</span>
                </button>
                <button type="button" className={styles.holiday_edit_remove} aria-label={`${country_name(code)} 목록에서 빼기`} title="목록에서 빼기" onClick={() => remove(code)}>
                  <CloseGlyph />
                </button>
              </li>
            ))}
          </ul>
        )}
        {error && <PickAlert message={error} />}
      </div>
    </HomeDialog>
  );
}
