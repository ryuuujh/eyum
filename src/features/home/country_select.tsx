"use client";

// HOME 국가 선택 칸 (캘린더 일정 국가, 일정·메모의 관련 국가, 메모 국가 필터).
// 국가 목록은 따로 저장·편집하지 않고 실제로 쓰인 국가를 따라간다 (2026-12-09, [✎ 목록 편집]과 저장 목록을 없앰):
// - 걸러 보는 칸(only): 그 자료에 쓰인 국가만. 캘린더 일정 국가 = 일정이 있는 국가, 메모 국가 필터 = 메모가 있는 국가. [+ 국가 추가] 없음.
// - 작성 창의 칸(from): 그 자료에 쓰인 국가만 (일정 창 = 일정에 쓰인 국가, 메모 창 = 메모에 쓰인 국가. 2026-12-10 담당자: 일정·메모 국가를 따로).
//   늘 보이는 기본 국가 없음, 맨 아래 [+ 국가 추가]로 전 세계 국가 검색.
//   검색해 고른 국가는 그 칸에만 들어가고, 일정·메모를 저장하면 '쓰인 국가'가 되어 같은 자료(일정끼리, 메모끼리)의 다른 칸에도 보인다. 저장하지 않으면 남지 않는다.
// - 일정·메모를 지우거나 국가를 바꿔 그 국가가 더 쓰이지 않으면 목록에서도 사라진다.
// - 일정 등록 창의 칸(removable): 목록 줄에 마우스를 올리면 오른쪽에 ×, 누르면 그 창 목록에서만 뺀다 (2026-12-10 담당자 요청).
//   캘린더 [국가] 필터(only="events")에는 그대로 남고, [+ 국가 추가]에서 다시 고르면 되살아난다. 뺀 국가는 HOME 화면 설정(hidden_event_countries).
//   ×는 꾸밀 수 있는 선택 칸(appearance: base-select)을 지원하는 브라우저에서만 보인다 (아니면 목록 줄에 '×' 글자가 섞이므로 두지 않음).
// 창은 브라우저 popover(맨 위 층)로 띄워 대화 상자 안에서도 잘리지 않는다.
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import styles from "../../app/home.module.css";
import { country_name } from "./home_constants";
import { save_prefs, useHomeEvents, useHomePrefs } from "./home_store";
import { useHomeNotes } from "./notes_store";
import { open_after_pick } from "./editable_list_select";
import { focus_first_option, PickList } from "./pick_list";
import { search_countries } from "./world_countries";

const add_value = "__add_country__";
const no_subscribe = () => () => {};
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
  only,
  from,
  panel_align,
  removable = false,
  className,
  title,
  aria_label,
}: {
  id?: string;
  value: string;
  on_change: (value: string) => void;
  /** 값 없음('') 선택지 이름 (전체, 공통 등) */
  empty_label: string;
  /** 값 없음 다음에 놓을 선택지 (메모 필터의 '공통' 등) */
  extra_options?: { value: string; label: string }[];
  /** 걸러 보는 칸: 그 자료(일정·메모)에 쓰인 국가만 보이고 [+ 국가 추가]가 없다. 없으면 작성 창의 칸 */
  only?: "events" | "notes";
  /** 작성 창의 칸: 그 자료(일정·메모)에 쓰인 국가만 보이고 [+ 국가 추가]는 그대로 있다 */
  from?: "events" | "notes";
  /** [+ 국가 추가] 창의 가로 자리: 칸이 창(140px)보다 좁을 때 기본은 오른쪽 끝을 칸에 맞추고, "left"면 왼쪽 끝을 맞춘다 (각 탭 메모 창: 창 밖 왼쪽으로 튀어나오지 않게) */
  panel_align?: "left";
  /** 목록 줄의 ×로 이 칸 목록에서만 국가를 뺄 수 있다 (일정 등록 창의 관련 국가) */
  removable?: boolean;
  className?: string;
  title?: string;
  aria_label?: string;
}) {
  const events = useHomeEvents();
  const notes = useHomeNotes();
  const prefs = useHomePrefs();
  // 일정 창과 메모 창은 뺀 국가를 따로 저장한다 (메모에서 빼도 일정 창 목록은 그대로, 2026-12-11)
  const hidden_key = from === "notes" ? "hidden_note_countries" : "hidden_event_countries";
  const hidden_all = prefs.value[hidden_key];
  const hidden = useMemo(() => (removable ? hidden_all : []), [removable, hidden_all]);
  // ×를 보일 수 있는 브라우저인지 (꾸밀 수 있는 선택 칸). 서버 그림에는 없음(false)으로 그리고 브라우저에서 확인한다
  const can_remove = useSyncExternalStore(no_subscribe, () => removable && CSS.supports("appearance", "base-select"), () => false);
  const select_ref = useRef<HTMLSelectElement>(null);
  const panel_ref = useRef<HTMLDivElement>(null);
  const search_ref = useRef<HTMLInputElement>(null);
  const list_ref = useRef<HTMLUListElement>(null);
  const [open, set_open] = useState(false);
  const [query, set_query] = useState("");
  // 창이 좁으면(일정 국가 칸 140px) 검색 칸 안내를 '국가 검색'만
  const [wide, set_wide] = useState(true);
  const listed = useMemo(() => {
    const of = (rows: { country_code: string | null }[]) => rows.flatMap((row) => (row.country_code ? [row.country_code] : []));
    const source = only ?? from;
    const used = [...new Set(source === "events" ? of(events.value) : source === "notes" ? of(notes.value) : [...of(events.value), ...of(notes.value)])];
    // 이름순 (쓰인 순서에 따라 자리가 바뀌지 않게). 늘 보이는 기본 국가는 두지 않는다 (2026-12-09 담당자: 싱가포르·프랑스를 기본으로 하지 않음)
    return used.filter((code) => !hidden.includes(code)).sort((a, b) => country_name(a).localeCompare(country_name(b), "ko"));
  }, [events.value, notes.value, only, from, hidden]);
  // 지금 고른 국가가 목록에 없으면(방금 검색해 고른 국가, 일정이 없어진 국가 등) 그 국가도 보여 준다
  const shown = value && !listed.includes(value) && !extra_options.some((option) => option.value === value) ? [...listed, value] : listed;

  // 검색어를 쳐야 결과가 나온다 (처음에는 검색 칸만. 현지 시각·통화 추가 창과 같은 방식, 2026-12-09)
  const typed = query.trim() !== "";
  const matches = useMemo(() => (typed ? search_countries(query) : []), [query, typed]);

  // 목록 줄의 ×: 누르면 그 줄을 고르지 않고(선택 칸의 기본 동작을 막음) 목록에서만 뺀다. 목록은 열린 채로 둔다
  const hidden_ref = useRef(hidden);
  const hidden_key_ref = useRef(hidden_key);
  useEffect(() => {
    hidden_ref.current = hidden;
    hidden_key_ref.current = hidden_key;
  }, [hidden, hidden_key]);
  useEffect(() => {
    const select = select_ref.current;
    if (!select || !can_remove) return;
    const on_event = (event: Event) => {
      const x = (event.target as Element | null)?.closest?.("[data-hide]");
      if (!(x instanceof HTMLElement)) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.type !== "click") return;
      const code = x.dataset.hide;
      if (code && !hidden_ref.current.includes(code)) save_prefs({ [hidden_key_ref.current]: [...hidden_ref.current, code] });
    };
    const types = ["pointerdown", "mousedown", "pointerup", "mouseup", "click"];
    for (const type of types) select.addEventListener(type, on_event, true);
    return () => {
      for (const type of types) select.removeEventListener(type, on_event, true);
    };
  }, [can_remove]);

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
    // 선택 칸 바로 아래에 칸과 같은 폭으로 붙인다 (칸이 140px보다 좁을 때만 140px로 하고 오른쪽 끝을 칸에 맞춤)
    const width = Math.max(rect.width, panel_width);
    const left = Math.min(Math.max(8, panel_align === "left" ? rect.left : rect.right - width), window.innerWidth - width - 8);
    panel.style.width = `${width}px`;
    set_wide(width >= 200);
    // 좁은 창(일정 국가 칸 140px)은 글자·배지를 줄여 이름이 잘리지 않고 더 많은 줄이 보이게 (home.module.css)
    if (width < 200) panel.dataset.narrow = "";
    else delete panel.dataset.narrow;
    panel.style.left = `${left}px`;
    // 좁은 창은 세로도 짧게(216px, 약 6줄) 열어 아래 화면을 덜 가린다
    const dialog = anchor.closest("dialog");
    const short = Boolean(dialog);
    if (short) panel.style.height = `${dialog_panel_height}px`;
    else panel.style.removeProperty("height");
    // 늘 칸 바로 아래에 연다 (선택 칸 목록과 같은 방향, 2026-12-09). 아래 자리가 좁으면 그 자리만큼만 열고 결과 목록 안에서 스크롤
    const space_below = window.innerHeight - rect.bottom - 12;
    const limit = width < 200 ? narrow_panel_height : short ? dialog_panel_height : panel_height;
    // 아래 자리가 거의 없고(160px 미만) 위가 더 넓으면 칸 위로 연다 — 화면 아래쪽에 있는 각 탭 메모 창의 국가 칸 (2026-12-10).
    // 그 밖에는 전처럼 칸 바로 아래
    const space_above = rect.top - 12;
    if (space_below < 160 && space_above > space_below) {
      panel.style.top = "auto";
      panel.style.bottom = `${window.innerHeight - rect.top + 4}px`;
      panel.style.maxHeight = `${Math.max(120, Math.min(space_above, limit))}px`;
    } else {
      panel.style.bottom = "auto";
      panel.style.top = `${rect.bottom + 4}px`;
      panel.style.maxHeight = `${Math.max(120, Math.min(space_below, limit))}px`;
    }
    // 등록 창 안에서 아래로 열면 창 아래 버튼([저장] 등)을 덮지 않게 그 위 8px에서 끝낸다 (2026-12-07).
    // 창이 버튼과 가로로 겹치지 않으면(메모 작성 창의 왼쪽 국가 칸) 버튼 줄 위로 내려와도 된다
    const foot = dialog?.querySelector<HTMLElement>(`.${styles.dialog_foot}`);
    const covers_button = [...(foot?.querySelectorAll("button") ?? [])].some((button) => {
      const box = button.getBoundingClientRect();
      return box.left < left + width && box.right > left;
    });
    if (foot && covers_button) {
      const room = foot.getBoundingClientRect().top - (rect.bottom + 4) - 8;
      if (room >= 160) panel.style.maxHeight = `${Math.min(parseFloat(panel.style.maxHeight) || room, room)}px`;
    }
    set_query("");
    panel.showPopover();
  }

  /** 검색해 고른 국가를 이 칸에 넣는다 (목록에는 일정·메모를 저장할 때 자동으로 생김) */
  function choose(code: string) {
    // ×로 뺐던 국가를 다시 고르면 일정 창 목록에 되살린다
    if (hidden.includes(code)) save_prefs({ [hidden_key]: hidden.filter((item) => item !== code) });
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
          if (e.target.value === add_value) open_after_pick(open_panel);
          else on_change(e.target.value);
        }}
      >
        <option value="">{empty_label}</option>
        {extra_options.map((option) => (
          <option key={option.value} value={option.value}>{option.label}</option>
        ))}
        {shown.map((code) => (
          // label을 붙이면 Chrome이 줄 안 내용(×) 대신 label만 그리므로 두지 않는다. 고른 줄에는 ×가 없어 선택 칸 글에 ×가 섞이지 않는다
          <option key={code} value={code}>
            {country_name(code)}
            {can_remove && code !== value && (
              <span className={styles.option_remove} data-hide={code} title="이 목록에서 빼기 (캘린더 국가 목록은 그대로)" aria-hidden="true">
                ×
              </span>
            )}
          </option>
        ))}
        {!only && <option value={add_value}>+ 국가 추가</option>}
      </select>
      <div ref={panel_ref} popover="auto" className={styles.country_panel} role="dialog" aria-label="국가 추가" data-fit>
        {open && (
          <>
            <input
              ref={search_ref}
              type="search"
              className={styles.country_search}
              value={query}
              onChange={(e) => set_query(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown" && typed) {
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
            {typed && (
              <PickList
                compact
                list_ref={list_ref}
                input_ref={search_ref}
                label="국가 검색 결과"
                current={value}
                on_pick={choose}
                items={matches.map((country) => ({ key: country.code, code: country.code, name: country.name }))}
              />
            )}
          </>
        )}
      </div>
    </>
  );
}
