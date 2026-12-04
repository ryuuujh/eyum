"use client";
// CI/PL 입력 칸 (Claude, 11/30). 입력 중에는 칸 안에만 두고, 칸을 벗어나거나 Enter를 누르면 반영한다 (데모의 onchange와 같음).
// 바깥 값이 바뀌면(PI 채우기·초안 불러오기) 칸도 새 값을 따른다.
import { useId, useState, type ReactNode } from "react";
import s from "../cipl.module.css";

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
};

export function TextField({ label, value, onCommit, placeholder, type = "text", error, showErrorBadge, disabled, prefix, prefix_title }: TextProps) {
  const [draft, set_draft] = useDraft(value);
  const id = useId();
  const commit = () => { if (draft !== value) onCommit(draft); };
  return (
    <div className={s.field}>
      <label htmlFor={id}>
        {label}
        {error && showErrorBadge && <span className={`${s.badge} ${s.badge_fail}`}>{error}</span>}
      </label>
      {(() => {
        const input = (
          <input
            id={id} className={`${s.input} ${error ? s.missing : ""} ${prefix ? s.affix_input : ""}`} type={type} value={draft} placeholder={placeholder} disabled={disabled}
            title={error || undefined} aria-invalid={error ? true : undefined}
            onChange={(e) => set_draft(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === "Enter") commit(); }}
          />
        );
        return prefix ? <div className={s.affix}><label htmlFor={id} className={s.affix_pre} title={prefix_title}>{prefix}</label>{input}</div> : input;
      })()}
    </div>
  );
}

export function TextArea({ label, value, onCommit, placeholder }: { label: ReactNode; value: string; onCommit: (v: string) => void; placeholder?: string }) {
  const [draft, set_draft] = useDraft(value);
  const id = useId();
  return (
    <div className={s.field}>
      <label htmlFor={id}>{label}</label>
      <textarea id={id} className={s.textarea} rows={2} value={draft} placeholder={placeholder}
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
        <input className={`${s.input} ${s.num_input} ${err ? s.missing : ""}`} style={{ width }} type="number" min="0" step={step} inputMode="decimal"
          aria-label={label} aria-invalid={err ? true : undefined} value={draft} onChange={(e) => set_draft(e.target.value)} onBlur={commit}
          onKeyDown={(e) => { if (e.key === "Enter") commit(); }} />
        {suffix && <span className={s.muted}>{suffix}</span>}
      </span>
      {err && <div className={s.sub_name_fail} role="alert">{err}</div>}
    </>
  );
}
