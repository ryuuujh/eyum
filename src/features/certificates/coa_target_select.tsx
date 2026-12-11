"use client";

// 언어 목록 (원본 언어 칸·번역 언어 칸·보관함 '모든 언어' 필터가 같은 목록을 쓴다).
// 처음에는 기본 언어(target_languages)가 보이고, 맨 아래 [+ 언어 추가]로 넣고 줄 오른쪽 ×로 뺀다 (2026-12-11 담당자 요청 — [✎ 목록 편집] 창을 없앰, HOME 일정 유형 목록과 같은 방식).
// ×는 꾸밀 수 있는 선택 칸(appearance: base-select)을 지원하는 브라우저에서만 보이고, 아니면 [+ 언어 추가] 창 아래 [목록에서 빼기]로 뺀다.
// 언어 추가는 검색: 한국어·영어 이름이나 코드로 목록(all_languages, 약 60개)에서 찾고, 목록에 없으면 적은 이름 그대로 넣는다('x:이름').
// 목록은 이 브라우저에 기억한다(eyum_coa:target_langs:v2, 보이는 언어 순서). 빼도 그 언어로 저장된 원본·번역본은 그대로 남고,
// 지금 고른 언어·그 원본에 번역본이 있는 언어는 목록에서 빼도 칸에 보인다.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { all_languages, custom_language_code, custom_language_prefix, is_known_language, language_label, target_languages, type LanguageOption } from "./coa_languages";
import styles from "./coa.module.css";

const storage_key = "eyum_coa:target_langs:v2";
/** 예전 저장(추가한 언어만) — 읽어서 기본 언어 뒤에 붙인다 */
const old_key = "eyum_coa:target_langs:v1";
const add_value = "__add_lang__";
const default_codes = target_languages.map((language) => language.code);
/** 목록의 언어 또는 직접 적은 언어를 화면용으로 */
const option_of = (code: string): LanguageOption | null =>
  all_languages.find((language) => language.code === code) ?? (code.startsWith(custom_language_prefix) && is_known_language(code) ? { code, label: language_label(code), english: language_label(code) } : null);

/** ×를 그릴 수 있는 브라우저인지는 화면이 떠 있는 동안 바뀌지 않는다 */
const no_subscribe = () => () => undefined;

const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}
const read_raw = () => {
  try {
    return window.localStorage.getItem(storage_key) ?? `old:${window.localStorage.getItem(old_key) ?? "[]"}`;
  } catch {
    return "";
  }
};
function parse(raw: string): string[] {
  const valid = (list: unknown) => (Array.isArray(list) ? [...new Set(list.filter((code): code is string => typeof code === "string" && Boolean(option_of(code))))] : null);
  try {
    if (raw.startsWith("old:")) return [...default_codes, ...(valid(JSON.parse(raw.slice(4))) ?? []).filter((code) => !default_codes.includes(code))];
    return valid(JSON.parse(raw)) ?? default_codes;
  } catch {
    return default_codes;
  }
}
function write(list: string[]) {
  try {
    window.localStorage.setItem(storage_key, JSON.stringify(list));
  } catch {
    // 기억은 못 해도 이번 화면에서는 고를 수 있다
  }
  listeners.forEach((listener) => listener());
}

/** 지금 보이게 둔 언어 (순서대로) */
export function useLanguageList(): LanguageOption[] {
  const codes = parse(useSyncExternalStore(subscribe, read_raw, () => "[]") || "[]");
  return (codes.length ? codes : default_codes).flatMap((code) => option_of(code) ?? []);
}

/** 검색어로 찾기: 한국어 이름·영어 이름·코드 (앞부분이 맞는 언어 먼저) */
function search(list: LanguageOption[], query: string) {
  const q = query.trim().toLowerCase();
  if (!q) return list;
  const hit = (language: LanguageOption) => [language.label, language.english, language.code].map((text) => text.toLowerCase());
  return list
    .filter((language) => hit(language).some((text) => text.includes(q)))
    .sort((a, b) => Number(!hit(a).some((text) => text.startsWith(q))) - Number(!hit(b).some((text) => text.startsWith(q))));
}

export function LanguageSelect({
  value,
  on_change,
  aria_label,
  className,
  exclude,
  keep = [],
  unknown_label,
}: {
  value: string;
  on_change: (code: string) => void;
  aria_label: string;
  className?: string;
  /** 칸에서 뺄 언어 (번역 언어 칸: 원본 언어). 지금 값이면 남긴다 */
  exclude?: string;
  /** 목록에서 뺐어도 칸에 남길 언어 (그 원본에 번역본이 있는 언어 등) */
  keep?: string[];
  /** 값이 'unknown'일 때 보일 선택지 이름 (원본 언어 칸) */
  unknown_label?: string;
}) {
  const shown = useLanguageList();
  const select = useRef<HTMLSelectElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [query, set_query] = useState("");
  // 줄의 ×를 보일 수 있는 브라우저인지. 서버 그림에는 없음(false)으로 그리고 브라우저에서 확인한다
  const can_remove = useSyncExternalStore(no_subscribe, () => CSS.supports("appearance", "base-select"), () => false);

  const shown_codes = shown.map((language) => language.code);
  const kept = [...new Set([...keep, value])].filter((code) => code !== "unknown" && !shown_codes.includes(code)).flatMap((code) => option_of(code) ?? []);
  const options = [...shown, ...kept].filter((language) => language.code !== exclude || language.code === value);
  const results = search(all_languages.filter((language) => !shown_codes.includes(language.code)), query);
  const typed = query.trim().replace(/\s+/g, " ");
  const typed_code = custom_language_code(typed);
  // 목록에서 찾지 못했을 때만 적은 이름 그대로 넣을 수 있게
  const can_add_typed = typed.length > 0 && results.length === 0 && is_known_language(typed_code) && !all_languages.some((language) => [language.label, language.english].some((name) => name.toLowerCase() === typed.toLowerCase())) && !shown_codes.includes(typed_code);

  /** 창을 언어 칸 바로 아래에 붙인다. 열려 있는 동안 화면을 스크롤하거나 창 크기가 바뀌어도 다시 맞춘다 (2026-12-08 담당자 요청) */
  function place_panel() {
    const element = panel.current;
    const anchor = select.current;
    if (!element || !anchor) return;
    const rect = anchor.getBoundingClientRect();
    element.style.top = `${rect.bottom + 4}px`;
    element.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - element.offsetWidth - 8))}px`;
  }

  useEffect(() => {
    const element = panel.current;
    if (!element) return;
    let frame = 0;
    const follow = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => place_panel());
    };
    const on_toggle = (event: Event) => {
      const open = (event as ToggleEvent).newState === "open";
      // 어느 스크롤 영역(화면·번역본 칸)이 움직여도 따라가게 capture로 듣는다
      if (open) {
        window.addEventListener("scroll", follow, true);
        window.addEventListener("resize", follow);
      } else {
        window.removeEventListener("scroll", follow, true);
        window.removeEventListener("resize", follow);
      }
    };
    element.addEventListener("toggle", on_toggle);
    return () => {
      cancelAnimationFrame(frame);
      element.removeEventListener("toggle", on_toggle);
      window.removeEventListener("scroll", follow, true);
      window.removeEventListener("resize", follow);
    };
  }, []);

  function open_panel() {
    const element = panel.current;
    if (!element || !select.current) return;
    set_query("");
    place_panel();
    element.showPopover();
    requestAnimationFrame(() => input.current?.focus());
  }

  function add(code: string) {
    write([...shown_codes.filter((item) => item !== code), code]);
    set_query("");
    panel.current?.hidePopover();
    if (code !== exclude) on_change(code);
  }

  function remove(code: string) {
    if (shown_codes.length <= 1) return;
    write(shown_codes.filter((item) => item !== code));
  }

  // 목록 줄의 ×: 누르면 그 줄을 고르지 않고(선택 칸의 기본 동작을 막음) 목록에서만 뺀다. 목록은 열린 채로 둔다 (HOME 일정 유형 목록과 같음)
  const remove_ref = useRef(remove);
  useEffect(() => {
    remove_ref.current = remove;
  });
  useEffect(() => {
    const element = select.current;
    if (!element || !can_remove) return;
    const on_event = (event: Event) => {
      const x = (event.target as Element | null)?.closest?.("[data-remove]");
      if (!(x instanceof HTMLElement)) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.type !== "click") return;
      const code = x.dataset.remove;
      if (code) remove_ref.current(code);
    };
    const types = ["pointerdown", "mousedown", "pointerup", "mouseup", "click"];
    for (const type of types) element.addEventListener(type, on_event, true);
    return () => {
      for (const type of types) element.removeEventListener(type, on_event, true);
    };
  }, [can_remove]);

  return (
    <>
      <select
        ref={select}
        className={className}
        aria-label={aria_label}
        value={value}
        onChange={(event) => {
          // 꾸민 펼친 목록(appearance: base-select)은 고르는 순간 아직 열려 있어, 그때 창을 열면 목록이 닫히면서 창도 같이 닫혔다
          // (2026-12-10 담당자 지적). 목록이 닫힌 다음 차례에 연다
          if (event.target.value === add_value) window.setTimeout(() => open_panel(), 0);
          else on_change(event.target.value);
        }}
      >
        {value === "unknown" && unknown_label && <option value="unknown">{unknown_label}</option>}
        {options.map((language) => (
          <option key={language.code} value={language.code}>
            {language.label}
            {/* 고른 줄·목록 밖 언어(번역본이 있어 남긴 언어)에는 ×가 없다. 언어는 하나는 남긴다 */}
            {can_remove && language.code !== value && shown_codes.includes(language.code) && shown_codes.length > 1 && (
              <span className={styles.option_remove} data-remove={language.code} title="목록에서 빼기 (저장된 원본·번역본은 지워지지 않습니다)" aria-hidden="true">
                ×
              </span>
            )}
          </option>
        ))}
        <option value={add_value}>+ 언어 추가</option>
      </select>
      <div ref={panel} popover="auto" className={styles.lang_add_panel} data-mode="add" role="dialog" aria-label={`${aria_label} 추가`}>
          <>
            <p className={styles.lang_add_title}>언어 추가</p>
            <input
              ref={input}
              className={styles.lang_search}
              type="search"
              value={query}
              maxLength={40}
              placeholder="언어 검색 (예: 아랍어, Arabic)"
              aria-label="추가할 언어 검색"
              onChange={(event) => set_query(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== "Enter") return;
                event.preventDefault();
                if (results[0]) add(results[0].code);
                else if (can_add_typed) add(typed_code);
              }}
            />
            {/* HOME [+ 국가 추가] 창과 같은 모양 (2026-12-10 담당자 요청): 치기 전에는 검색 칸만, 치면 그 아래에 코드 배지 + 이름 한 줄씩 */}
            {typed && (
              <div className={styles.lang_results} role="list">
                {results.map((language) => (
                  <button key={language.code} type="button" role="listitem" className={styles.lang_add_option} onClick={() => add(language.code)} title={language.english}>
                    <span className={styles.lang_code}>{language.code.toUpperCase()}</span>
                    <span className={styles.lang_name}>{language.label}</span>
                  </button>
                ))}
                {can_add_typed && (
                  <button type="button" role="listitem" className={`${styles.lang_add_option} ${styles.lang_add_typed}`} onClick={() => add(typed_code)} title="목록에 없는 언어 — 적은 이름 그대로 AI에 전합니다">
                    <span className={styles.lang_code}>+</span>
                    <span className={styles.lang_name}>‘{typed}’ 직접 추가</span>
                  </button>
                )}
                {!results.length && !can_add_typed && <p className={styles.lang_add_empty}>찾는 언어가 없습니다.</p>}
              </div>
            )}
            <div className={styles.lang_add_foot}>
              <button type="button" className={styles.lang_foot_button} onClick={() => panel.current?.hidePopover()}>
                닫기
              </button>
              {/* [추가] = 맨 위 결과(없으면 적은 이름) 넣기, Enter와 같음 */}
              <button
                type="button"
                className={`${styles.lang_foot_button} ${styles.lang_foot_primary}`}
                disabled={!(typed && (results[0] || can_add_typed))}
                onClick={() => {
                  if (results[0]) add(results[0].code);
                  else if (can_add_typed) add(typed_code);
                }}
              >
                추가
              </button>
            </div>
            {/* ×를 그릴 수 없는 브라우저: 여기서 뺀다 */}
            {!can_remove && (
              <>
                <p className={styles.lang_add_title}>목록에서 빼기</p>
                <ul className={styles.lang_edit_rows}>
                  {shown.map((language) => (
                    <li key={language.code} className={styles.lang_edit_row} data-current={language.code === value || undefined}>
                      <span>{language.label}</span>
                      <button
                        type="button"
                        className={styles.lang_added_remove}
                        onClick={() => remove(language.code)}
                        disabled={shown_codes.length <= 1}
                        aria-label={`${language.label} 목록에서 빼기`}
                        title={shown_codes.length <= 1 ? "언어가 하나는 있어야 합니다" : "목록에서 빼기 (저장된 원본·번역본은 지워지지 않습니다)"}
                      >
                        ✕
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </>
      </div>
    </>
  );
}
