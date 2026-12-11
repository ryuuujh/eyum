"use client";

// 캘린더 [해외 공휴일] 창 (2026-12-09): 공휴일을 표시할 해외 국가를 골라 둔다 (최대 holiday_max곳, 한국은 늘 표시).
// 통화 추가 창과 같은 모양: 검색 칸에 치면 결과가 나오고, 줄을 누르면 고르기·빼기(✓), [적용]으로 저장. 하나도 안 고르고 [적용]하면 해외 공휴일을 끈다.
// 공휴일 서비스가 제공하는 국가만 검색 결과에 나온다. 제공하지 않는 국가를 찾으면 목록 대신 '말레이시아: 공휴일 정보 미제공' 안내.
// 저장은 HOME 화면 설정(브라우저 저장, eyum_home:prefs:v1 holiday_countries)이다. DB는 쓰지 않는다.
import { useMemo, useRef, useState, type RefObject } from "react";
import styles from "../../app/home.module.css";
import { country_name } from "./home_constants";
import { HomeDialog } from "./home_dialog";
import { HomeStoreError, save_prefs } from "./home_store";
import { holiday_home, holiday_max, holiday_supported } from "./holidays";
import { focus_first_option, PickAlert, PickList } from "./pick_list";
import { search_countries } from "./world_countries";

export function HolidayDialog({
  selected,
  following,
  on_close,
  anchor,
}: {
  selected: string[];
  /** 캘린더에서 일정 국가를 고른 동안이면 그 국가 이름 (그동안은 그 국가의 공휴일만 보이므로 창에 안내) */
  following?: string;
  on_close: () => void;
  anchor?: RefObject<HTMLElement | null>;
}) {
  const [query, set_query] = useState("");
  const [error, set_error] = useState("");
  const [picked, set_picked] = useState<string[]>(selected);
  const input_ref = useRef<HTMLInputElement>(null);
  const list_ref = useRef<HTMLUListElement>(null);
  const typed = query.trim().length > 0;
  const found = useMemo(() => (typed ? search_countries(query).filter((country) => country.code !== holiday_home) : []), [query, typed]);
  const matches = found.filter((country) => holiday_supported.has(country.code));
  // 찾은 국가가 모두 미제공이면 '검색 결과 없음' 대신 이유를 알려 준다
  const empty_text = found.length ? `${found[0].name}${found.length > 1 ? " 등" : ""}: 공휴일 정보 미제공` : "검색 결과 없음";
  // 검색어가 없으면 골라 둔 국가만 (다시 누르면 빼기)
  const rows = typed ? matches.map((country) => country.code) : picked;

  function toggle(code: string) {
    if (picked.includes(code)) {
      set_error("");
      return set_picked((current) => current.filter((item) => item !== code));
    }
    if (picked.length >= holiday_max) return set_error(`최대 ${holiday_max}곳까지 표시 가능 (고른 국가를 눌러 빼기)`);
    set_error("");
    set_picked((current) => [...current, code]);
  }

  function submit() {
    try {
      save_prefs({ holiday_countries: picked, hide_foreign_holidays: false });
    } catch (caught) {
      return set_error(caught instanceof HomeStoreError ? caught.message : "설정을 저장하지 못했습니다.");
    }
    on_close();
  }

  return (
    <HomeDialog
      title="해외 공휴일"
      on_close={on_close}
      anchor={anchor}
      compact
      class_name={styles.pick_dialog}
      hide_close
      footer={
        <>
          <button type="button" className={styles.button_small} onClick={on_close}>닫기</button>
          <button type="button" className={styles.button_primary_small} onClick={submit}>적용</button>
        </>
      }
    >
      <div className={styles.city_form}>
        <input
          ref={input_ref}
          type="search"
          className={`${styles.input} ${styles.city_country_search}`}
          value={query}
          placeholder="국가 검색 (예: 프랑스)"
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
              // 검색 중이면 첫 결과를 고르고, 아니면 [적용]
              if (typed && matches[0]) toggle(matches[0].code);
              else if (!typed) submit();
            }
          }}
          data-autofocus
        />
        {/* 한 줄: 왼쪽에 안내, 오른쪽에 고른 수 (2026-12-10 담당자: 깔끔하게. '국가 이름 입력'은 검색 칸 안내와 겹쳐 뺌) */}
        {/* 일정 국가를 고른 동안: 지금 보이는 것(그 국가)과 이 창에서 고르는 것('전체'일 때 표시할 국가)을 나눠 알려 준다.
            나누지 않으면 칸에는 SG가 보이는데 창에는 0/3곳이라 어긋나 보인다 (2026-12-10 담당자) */}
        {following && <p className={`${styles.pick_hint} ${styles.pick_hint_note}`}>지금은 {following}만 표시 중</p>}
        <p className={`${styles.pick_hint} ${styles.pick_hint_row}`}>
          <span>{following ? "국가 ‘전체’일 때 표시할 국가" : "한국 공휴일은 항상 표시"}</span>
          <span className={styles.pick_hint_count} data-full={picked.length >= holiday_max || undefined} aria-label={`${holiday_max}곳 중 ${picked.length}곳 선택`}>
            {picked.length}/{holiday_max}곳
          </span>
        </p>
        {(rows.length > 0 || typed) && (
          <PickList
            compact
            list_ref={list_ref}
            input_ref={input_ref}
            label={typed ? "국가 검색 결과" : "고른 국가"}
            on_pick={toggle}
            checked={picked}
            empty={empty_text}
            items={rows.map((code) => ({ key: code, code, name: country_name(code) }))}
          />
        )}
        {error && <PickAlert message={error} />}
      </div>
    </HomeDialog>
  );
}
