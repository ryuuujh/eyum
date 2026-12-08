"use client";

// 언어 목록 (원본 언어 칸·번역 언어 칸·보관함 '모든 언어' 필터가 같은 목록을 쓴다).
// 처음에는 기본 언어(target_languages)가 보이고, 맨 아래 [+ 언어 추가]로 넣고 [✎ 목록 편집]으로 뺀다.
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
const edit_value = "__edit_langs__";
const default_codes = target_languages.map((language) => language.code);
/** 목록의 언어 또는 직접 적은 언어를 화면용으로 */
const option_of = (code: string): LanguageOption | null =>
  all_languages.find((language) => language.code === code) ?? (code.startsWith(custom_language_prefix) && is_known_language(code) ? { code, label: language_label(code), english: language_label(code) } : null);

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
  /** add: [+ 언어 추가] — 검색해 넣고 고른 언어로 바로 바꾼다 / edit: [✎ 목록 편집] — 보이는 언어 빼기만 */
  const [mode, set_mode] = useState<"add" | "edit">("edit");
  const [query, set_query] = useState("");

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
    element.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - 260))}px`;
  }

  useEffect(() => {
    const element = panel.current;
    if (!element) return;
    let frame = 0;
    const follow = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(place_panel);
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

  function open_panel(next: "add" | "edit") {
    const element = panel.current;
    if (!element || !select.current) return;
    set_mode(next);
    set_query("");
    place_panel();
    element.showPopover();
    // 검색 칸은 [+ 언어 추가]일 때만 그려지므로 그린 뒤에 커서를 둔다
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

  return (
    <>
      <select
        ref={select}
        className={className}
        aria-label={aria_label}
        value={value}
        onChange={(event) => {
          if (event.target.value === add_value) open_panel("add");
          else if (event.target.value === edit_value) open_panel("edit");
          else on_change(event.target.value);
        }}
      >
        {value === "unknown" && unknown_label && <option value="unknown">{unknown_label}</option>}
        {options.map((language) => (
          <option key={language.code} value={language.code}>
            {language.label}
          </option>
        ))}
        <option value={add_value}>+ 언어 추가</option>
        <option value={edit_value}>✎ 목록 편집</option>
      </select>
      <div ref={panel} popover="auto" className={styles.lang_add_panel} role="dialog" aria-label={mode === "add" ? `${aria_label} 추가` : "언어 목록 편집"}>
        {mode === "edit" && (
          <>
            <p className={styles.lang_add_title}>목록 편집</p>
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
        {/* 언어 넣기는 [+ 언어 추가]에서만 (목록 편집에는 빼기만) */}
        {mode === "add" && (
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
            <div className={styles.lang_results} role="list">
              {results.map((language) => (
                <button key={language.code} type="button" role="listitem" className={styles.lang_add_option} onClick={() => add(language.code)} title={language.english}>
                  {language.label}
                </button>
              ))}
              {can_add_typed && (
                <button type="button" role="listitem" className={`${styles.lang_add_option} ${styles.lang_add_typed}`} onClick={() => add(typed_code)} title="목록에 없는 언어 — 적은 이름 그대로 AI에 전합니다">
                  ‘{typed}’ 직접 추가
                </button>
              )}
              {!results.length && !can_add_typed && <p className={styles.lang_add_empty}>{typed ? "찾는 언어가 없습니다." : "더 추가할 수 있는 언어가 없습니다."}</p>}
            </div>
          </>
        )}
      </div>
    </>
  );
}
