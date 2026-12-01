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
};

export function TextField({ label, value, onCommit, placeholder, type = "text", error, showErrorBadge, disabled }: TextProps) {
  const [draft, set_draft] = useDraft(value);
  const id = useId();
  const commit = () => { if (draft !== value) onCommit(draft); };
  return (
    <div className={s.field}>
      <label htmlFor={id}>
        {label}
        {error && showErrorBadge && <span className={`${s.badge} ${s.badge_fail}`}>{error}</span>}
      </label>
      <input
        id={id} className={`${s.input} ${error ? s.missing : ""}`} type={type} value={draft} placeholder={placeholder} disabled={disabled}
        title={error || undefined} aria-invalid={error ? true : undefined}
        onChange={(e) => set_draft(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === "Enter") commit(); }}
      />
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

type NumProps = { value: number | null; onCommit: (v: number | null) => void; step?: string; width?: number; label: string; prefix?: string; suffix?: string };
const num_text = (v: number | null) => (v == null ? "" : String(Number(v.toFixed(6))));
export function NumField({ value, onCommit, step = "1", width = 84, label, prefix, suffix }: NumProps) {
  const shown = num_text(value);
  const [draft, set_draft] = useDraft(shown);
  const commit = () => {
    if (draft === shown) return;   // 보이는 값 그대로면 원값(반올림 전)을 유지
    const next = draft.trim() === "" ? null : Math.max(0, Number(draft) || 0);
    if (next !== value) onCommit(next);
  };
  return (
    <span className={s.row} style={{ justifyContent: "flex-end", flexWrap: "nowrap", gap: 4 }}>
      {prefix && <span className={s.muted}>{prefix}</span>}
      <input className={`${s.input} ${s.num_input}`} style={{ width }} type="number" min="0" step={step} inputMode="decimal"
        aria-label={label} value={draft} onChange={(e) => set_draft(e.target.value)} onBlur={commit}
        onKeyDown={(e) => { if (e.key === "Enter") commit(); }} />
      {suffix && <span className={s.muted}>{suffix}</span>}
    </span>
  );
}
