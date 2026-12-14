"use client";
// CI/PL 입력 칸 (Claude, 11/30). 입력 중에는 칸 안에만 두고, 칸을 벗어나거나 Enter를 누르면 반영한다 (데모의 onchange와 같음).
// 바깥 값이 바뀌면(PI 채우기·초안 불러오기) 칸도 새 값을 따른다.
// 비어 있는 칸은 필수·선택 구분 없이 모두 빨간 테두리로 보인다 (12/07 요청). 표시만 하고 저장·내보내기를 막지는 않는다.
// 단, 처음 열었을 때는 빨간 표시를 하지 않는다: PI를 반영하거나 [누락 확인]을 누른 뒤부터 (MarkMissing, 12/07 요청).
// 값이 있는데 형식이 틀린 칸(전화·우편번호 등)과 숫자 입력 오류는 그 전에도 보인다.
import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";
import s from "../cipl.module.css";

/** 빈 칸을 빨갛게 표시할지 (CI/PL 화면이 송장의 review_on으로 정한다) */
export const MarkMissing = createContext(true);

function useDraft<T>(value: T) {
  const [draft, set_draft] = useState(value);
  const [seen, set_seen] = useState(value);
  if (!Object.is(seen, value)) { set_seen(value); set_draft(value); }
  return [draft, set_draft] as const;
}

type TextProps = {
  label: ReactNode; value: string; onCommit: (v: string) => void;
  placeholder?: string; type?: "text" | "date" | "email" | "tel"; error?: string; showErrorBadge?: boolean; disabled?: boolean;
  prefix?: string; prefix_title?: string;   // 칸 안 왼쪽에 고정으로 보이는 회색 글자 (예: 전화 국가번호 +33). 값에는 들어가지 않음
  // 입력하는 대로 칸 아래에 뜨는 후보 (12/08 Final Destination·Port of Discharge, 12/12 앱 모양 목록). 후보를 고르면 바로 반영, 후보에 없는 값도 그대로 입력된다
  suggest?: (typed: string) => { value: string; label?: string }[];
};

export function TextField(props: TextProps) {
  return props.suggest ? <SuggestField {...props} suggest={props.suggest} /> : <PlainField {...props} />;
}

/**
 * 후보가 뜨는 칸 (12/12 요청: 브라우저 기본 목록은 칸 옆에 뜨고 모양을 바꿀 수 없어 앱 모양 목록으로).
 * 목록은 항상 칸 바로 아래. 칸을 누르면 열리고, 입력하는 대로 좁혀진다. 이미 고른 값이면 처음 후보(유명한 곳)부터 보여 준다.
 * ↑↓로 움직이고 Enter로 고른다. Esc·바깥 누르기로 닫는다. 후보에 없는 값도 그대로 입력된다.
 */
function SuggestField({ label, value, onCommit, placeholder, error, showErrorBadge, disabled, suggest }: TextProps & { suggest: NonNullable<TextProps["suggest"]> }) {
  const [draft, set_draft] = useDraft(value);
  const id = useId();
  const wrap = useRef<HTMLDivElement>(null);
  const list_ref = useRef<HTMLUListElement>(null);
  const [open, set_open] = useState(false);
  const [active, set_active] = useState(-1);
  const empty = !disabled && !draft.trim();
  const mark = useContext(MarkMissing);
  const bad = mark ? !!error || empty : !!error && !empty;
  const options = open ? suggest(draft === value ? "" : draft) : [];
  const commit = () => { if (draft !== value) onCommit(draft); };
  const choose = (v: string) => { set_draft(v); set_open(false); set_active(-1); if (v !== value) onCommit(v); };

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!wrap.current?.contains(e.target as Node)) set_open(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  // 키보드로 움직인 후보가 목록 밖이면 보이게 스크롤
  useEffect(() => { list_ref.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" }); }, [active]);

  return (
    <div className={s.field}>
      <label htmlFor={id}>
        {label}
      </label>
      <div className={s.combo} ref={wrap}>
        <input
          id={id} className={`${s.input} ${s.combo_input} ${bad ? s.missing : ""}`} value={draft} placeholder={placeholder} disabled={disabled} autoComplete="off"
          aria-invalid={bad && error ? true : undefined}
          role="combobox" aria-expanded={open && options.length > 0} aria-controls={`${id}_list`} aria-autocomplete="list"
          aria-activedescendant={open && active >= 0 ? `${id}_o${active}` : undefined}
          onChange={(e) => { set_draft(e.target.value); set_open(true); set_active(-1); }}
          onClick={() => set_open(true)} onFocus={() => set_open(true)}
          onBlur={() => { commit(); set_open(false); }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); if (!open) set_open(true); else set_active((a) => Math.min(a + 1, options.length - 1)); }
            else if (e.key === "ArrowUp") { e.preventDefault(); set_active((a) => Math.max(a - 1, 0)); }
            else if (e.key === "Enter") { e.preventDefault(); if (open && active >= 0 && options[active]) choose(options[active].value); else { commit(); set_open(false); } }
            else if (e.key === "Escape" && open) { e.stopPropagation(); set_open(false); }
          }}
        />
        <button type="button" className={s.combo_icon} tabIndex={-1} aria-label={`${typeof label === "string" ? label : ""} 후보 ${open ? "닫기" : "열기"}`} disabled={disabled}
          onMouseDown={(e) => e.preventDefault()} onClick={() => { set_open((o) => !o); document.getElementById(id)?.focus(); }}>
          <svg width="10" height="6" viewBox="0 0 10 6" aria-hidden="true" style={{ transform: open ? "rotate(180deg)" : undefined }}><path d="M1 1l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
        {open && options.length > 0 && (
          <ul id={`${id}_list`} ref={list_ref} className={s.combo_list} role="listbox" onMouseDown={(e) => e.preventDefault()}>
            {options.map((o, i) => (
              <li key={`${o.value}_${i}`} id={`${id}_o${i}`} data-i={i} role="option" aria-selected={i === active || o.value === value}
                className={`${s.combo_option} ${i === active ? s.combo_active : ""} ${o.value === value ? s.combo_on : ""}`}
                onMouseEnter={() => set_active(i)} onClick={() => choose(o.value)}>
                <span className={s.combo_name}>{o.value}</span>
                {o.label && <span className={s.combo_tag}>{o.label}</span>}
              </li>
            ))}
          </ul>
        )}
      </div>
      {bad && error && showErrorBadge && <div className={s.field_err} role="alert">{error}</div>}
    </div>
  );
}

function PlainField({ label, value, onCommit, placeholder, type = "text", error, showErrorBadge, disabled, prefix, prefix_title }: TextProps) {
  const [draft, set_draft] = useDraft(value);
  const id = useId();
  const commit = () => { if (draft !== value) onCommit(draft); };
  const empty = !disabled && !draft.trim();
  const mark = useContext(MarkMissing);
  const bad = mark ? !!error || empty : !!error && !empty;   // 표시 전에는 빈 칸의 "미입력"은 숨기고 값의 형식 오류만
  return (
    <div className={s.field}>
      <label htmlFor={id}>
        {label}
      </label>
      {(() => {
        const input = (
          <input
            id={id} className={`${s.input} ${bad ? s.missing : ""} ${prefix ? s.affix_input : ""}`} type={type} value={draft} placeholder={placeholder} disabled={disabled}
            aria-invalid={bad && error ? true : undefined}
            onChange={(e) => set_draft(e.target.value)}
            onBlur={commit} onKeyDown={(e) => { if (e.key === "Enter") commit(); }}
          />
        );
        return prefix ? <div className={s.affix}><label htmlFor={id} className={s.affix_pre} title={prefix_title}>{prefix}</label>{input}</div> : input;
      })()}
      {/* 12/14 26차: 형식 오류는 칸 아래 한 줄로 (제목 옆 빨간 알약·마우스 올림 풍선 대신) */}
      {bad && error && showErrorBadge && <div className={s.field_err} role="alert">{error}</div>}
    </div>
  );
}

export function TextArea({ label, value, onCommit, placeholder }: { label: ReactNode; value: string; onCommit: (v: string) => void; placeholder?: string }) {
  const [draft, set_draft] = useDraft(value);
  const id = useId();
  const mark = useContext(MarkMissing);
  return (
    <div className={s.field}>
      <label htmlFor={id}>{label}</label>
      <textarea id={id} className={`${s.textarea} ${mark && !draft.trim() ? s.missing : ""}`} rows={2} value={draft} placeholder={placeholder}
        onChange={(e) => set_draft(e.target.value)} onBlur={() => { if (draft !== value) onCommit(draft); }} />
    </div>
  );
}

type NumProps = {
  value: number | null; onCommit: (v: number | null) => void; step?: string; width?: number; label: string; prefix?: string; suffix?: string;
  max_dp?: number;   // 소수 자릿수 상한 (단가 4: 서류에 보이는 단가 × 수량 = 금액이 되게). 넘으면 반영하지 않고 안내
};
const num_text = (v: number | null) => (v == null ? "" : String(Number(v.toFixed(6))));
/** 숫자 칸: 음수·자릿수 초과는 0이나 반올림으로 바꾸지 않고 이전 값을 유지한 채 칸 아래에 안내 (예: 단가 -1이 0 = 무상으로 바뀌던 문제) */
export function NumField({ value, onCommit, step = "1", width = 84, label, prefix, suffix, max_dp }: NumProps) {
  const shown = num_text(value);
  const [draft, set_draft] = useDraft(shown);
  const [err, set_err] = useState("");
  const mark = useContext(MarkMissing);
  const reject = (msg: string) => { set_err(`${msg} (${draft} 미반영)`); set_draft(shown); };
  const commit = () => {
    if (draft === shown) { set_err(""); return; }   // 보이는 값 그대로면 원값(반올림 전)을 유지
    if (draft.trim() === "") { set_err(""); if (value !== null) onCommit(null); return; }
    const next = Number(draft);
    if (!Number.isFinite(next)) return reject("숫자로 입력");
    if (next < 0) return reject("0 이상으로 입력");
    if (max_dp != null && Math.abs(next * 10 ** max_dp - Math.round(next * 10 ** max_dp)) > 1e-6) return reject(`소수 ${max_dp}자리까지 입력`);
    set_err("");
    if (next !== value) onCommit(next);
  };
  return (
    <>
      <span className={s.row} style={{ justifyContent: "flex-end", flexWrap: "nowrap", gap: 4 }}>
        {prefix && <span className={s.muted}>{prefix}</span>}
        <input className={`${s.input} ${s.num_input} ${err || (mark && !draft.trim()) ? s.missing : ""}`} style={{ width }} type="number" min="0" step={step} inputMode="decimal"
          aria-label={label} aria-invalid={err ? true : undefined} value={draft} onChange={(e) => set_draft(e.target.value)} onBlur={commit}
          onKeyDown={(e) => { if (e.key === "Enter") commit(); }} />
        {suffix && <span className={s.muted}>{suffix}</span>}
      </span>
      {err && <div className={s.sub_name_fail} role="alert">{err}</div>}
    </>
  );
}

// ---------- 날짜 칸 (12/04: 브라우저 기본 달력 대신 앱 모양 달력) ----------
const pad2 = (n: number) => String(n).padStart(2, "0");
const to_iso = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const WEEK = ["일", "월", "화", "수", "목", "금", "토"];
/** "2026-12-04" → Date (없거나 틀리면 null) */
function from_iso(v: string): Date | null {
  const m = String(v || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.getMonth() === Number(m[2]) - 1 ? d : null;
}
/** 직접 입력: 2026-12-04 · 2026.12.4 · 2026/12/04 · 2026년 12월 4일 · 20261204 */
function parse_typed(s: string): Date | null {
  const t = s.trim().replace(/\([^)]*\)/g, "").trim();
  const m = t.match(/^(\d{4})\s*[-./년]?\s*(\d{1,2})\s*[-./월]?\s*(\d{1,2})\s*일?\.?$/);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.getMonth() === Number(m[2]) - 1 && d.getDate() === Number(m[3]) ? d : null;
}
// 칸 표시는 요일 없이 "2026. 12. 05" (12/04 요청)
const show_date = (d: Date | null) => (d ? `${d.getFullYear()}. ${pad2(d.getMonth() + 1)}. ${pad2(d.getDate())}` : "");

/** 날짜 칸: 값은 "YYYY-MM-DD". 칸·달력 아이콘을 누르면 달력, 직접 입력도 받는다 */
export function DateField({ label, value, onCommit }: { label: ReactNode; value: string; onCommit: (v: string) => void }) {
  const id = useId();
  const wrap = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const picked = from_iso(value);
  const shown = show_date(picked);
  const [draft, set_draft] = useDraft(shown);
  const [err, set_err] = useState("");
  const mark = useContext(MarkMissing);
  const [open, set_open] = useState(false);
  const [right, set_right] = useState(false);   // 화면 오른쪽 끝 칸이면 달력을 오른쪽에 맞춰 연다
  const [up, set_up] = useState(false);   // 12/14 37차: 화면 아래쪽 칸이면 달력을 위로 연다(아래가 화면 밖으로 잘리지 않게)
  const [month, set_month] = useState(() => { const d = picked ?? new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });

  const show_at = (d: Date | null) => { const x = d ?? new Date(); set_month(new Date(x.getFullYear(), x.getMonth(), 1)); };
  const open_cal = () => {
    if (open) return;
    const r = wrap.current?.getBoundingClientRect();
    set_right(!!r && r.left + 280 > window.innerWidth - 8);
    set_up(!!r && r.bottom + 340 > window.innerHeight && r.top > 340);
    show_at(picked);
    set_open(true);
  };
  const pick = (d: Date | null) => {
    set_err(""); set_open(false);
    const v = d ? to_iso(d) : "";
    set_draft(show_date(d));
    if (v !== value) onCommit(v);
    input.current?.focus();
  };
  const commit_typed = () => {
    if (draft === shown) { set_err(""); return; }
    if (!draft.trim()) { pick(null); return; }
    const d = parse_typed(draft);
    if (!d) { set_err("날짜 형식 확인 · 예: 2026-12-04"); set_draft(shown); return; }
    set_err(""); set_draft(show_date(d));
    if (to_iso(d) !== value) onCommit(to_iso(d));
  };

  // 달력 바깥을 누르면 닫기
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!wrap.current?.contains(e.target as Node)) set_open(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const today = new Date();
  const same = (a: Date | null, b: Date) => !!a && a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  const first = new Date(month.getFullYear(), month.getMonth(), 1 - month.getDay());   // 달력 첫 칸 (그 주 일요일)
  const days = Array.from({ length: 42 }, (_, i) => new Date(first.getFullYear(), first.getMonth(), first.getDate() + i));
  const move = (n: number) => set_month((m) => new Date(m.getFullYear(), m.getMonth() + n, 1));

  return (
    <div className={s.field}>
      <label htmlFor={id}>{label}</label>
      <div className={s.date_wrap} ref={wrap} onKeyDown={(e) => { if (e.key === "Escape" && open) { e.stopPropagation(); set_open(false); input.current?.focus(); } }}>
        <input id={id} ref={input} className={`${s.input} ${s.date_input} ${err || (mark && !draft.trim()) ? s.missing : ""}`} value={draft} autoComplete="off"
          aria-invalid={err ? true : undefined} role="combobox" aria-haspopup="dialog" aria-expanded={open} aria-controls={`${id}_cal`}
          onChange={(e) => set_draft(e.target.value)} onClick={open_cal} onBlur={commit_typed}
          onKeyDown={(e) => { if (e.key === "Enter") { commit_typed(); set_open(false); } if (e.key === "ArrowDown" && !open) { e.preventDefault(); open_cal(); } }} />
        <button type="button" className={s.date_icon} aria-label={`${typeof label === "string" ? label : "날짜"} 달력 열기`} tabIndex={-1}
          onMouseDown={(e) => e.preventDefault()} onClick={() => (open ? set_open(false) : open_cal())}>
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="3" width="12" height="11" rx="2" fill="none" stroke="currentColor" strokeWidth="1.4" /><path d="M2 6.5h12M5.5 1.5v3M10.5 1.5v3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /></svg>
        </button>
        {open && (
          <div id={`${id}_cal`} className={`${s.cal} ${right ? s.cal_right : ""} ${up ? s.cal_up : ""}`} role="dialog" aria-label="날짜 선택" onMouseDown={(e) => e.preventDefault()}>
            <div className={s.cal_head}>
              <button type="button" className={s.cal_nav} aria-label="이전 달" onClick={() => move(-1)}>‹</button>
              <b>{month.getFullYear()}년 {month.getMonth() + 1}월</b>
              <button type="button" className={s.cal_nav} aria-label="다음 달" onClick={() => move(1)}>›</button>
            </div>
            <div className={s.cal_grid}>
              {WEEK.map((w, i) => <span key={w} className={`${s.cal_week} ${i === 0 ? s.cal_sun : i === 6 ? s.cal_sat : ""}`}>{w}</span>)}
              {days.map((d) => {
                const out = d.getMonth() !== month.getMonth();
                const cls = [s.cal_day, out ? s.cal_out : "", d.getDay() === 0 ? s.cal_sun : d.getDay() === 6 ? s.cal_sat : "", same(today, d) ? s.cal_today : "", same(picked, d) ? s.cal_on : ""].filter(Boolean).join(" ");
                return (
                  <button key={to_iso(d)} type="button" className={cls} aria-pressed={same(picked, d)}
                    aria-label={`${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일 ${WEEK[d.getDay()]}요일`} onClick={() => pick(d)}>{d.getDate()}</button>
                );
              })}
            </div>
            <div className={s.cal_foot}>
              <button type="button" className={s.cal_link} onClick={() => pick(today)}>오늘</button>
              <button type="button" className={s.cal_link} onClick={() => pick(null)}>지우기</button>
            </div>
          </div>
        )}
      </div>
      {err && <div className={s.field_err} role="alert">{err}</div>}
    </div>
  );
}

/** ⓘ 설명 (12/14 26차: 칸에 마우스를 올리면 뜨던 브라우저 기본 풍선 대신, 눌러도·올려도 보이는 앱 모양 설명) */
// 12/14 27차(채채: 안내 상자가 좁고 줄바꿈이 어색함): 글을 배열로 주면 한 줄씩 점 목록으로
export function InfoTip({ text, label = "설명", align = "left" }: { text: ReactNode | string[]; label?: string; align?: "left" | "right" }) {
  return (
    <span className={`${s.info} ${align === "right" ? s.info_right : ""}`}>
      <button type="button" className={s.info_mark} aria-label={label}>i</button>
      <span role="tooltip" className={s.info_tip}>
        {Array.isArray(text) ? text.map((x) => <span key={x} className={s.info_line}>{x}</span>) : text}
      </span>
    </span>
  );
}
