// [공용] 입력 칸 · 드롭다운 · 여러 줄 입력 (12/11 UI 통일). 높이 38, 모서리 10, 이름표 12/600 위 6.
import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react';
import s from './kit.module.css';

export const kit_input_class = s.input;

/** 이름표 + 칸 + 안내/오류 한 줄 */
export function Field({ label, required, hint, error, children, htmlFor }: { label?: ReactNode; required?: boolean; hint?: ReactNode; error?: ReactNode; children: ReactNode; htmlFor?: string }) {
  return (
    <div className={s.field}>
      {label && <label className={s.label} htmlFor={htmlFor}>{label}{required && <span className={s.required} aria-hidden="true">*</span>}</label>}
      {children}
      {error ? <span className={s.field_error}>{error}</span> : hint ? <span className={s.hint}>{hint}</span> : null}
    </div>
  );
}

/** unit을 주면 칸 안 오른쪽에 단위(g, mL, cm)를 회색으로. invalid면 필수 빈 칸 색 */
export function TextInput({ unit, invalid, className, ...rest }: InputHTMLAttributes<HTMLInputElement> & { unit?: string; invalid?: boolean }) {
  const input = <input className={[s.input, className ?? ''].join(' ')} aria-invalid={invalid || undefined} {...rest} />;
  if (!unit) return input;
  return <span className={s.unit_wrap}>{input}<span className={s.unit}>{unit}</span></span>;
}

export function Select({ invalid, className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement> & { invalid?: boolean }) {
  return <select className={[s.input, className ?? ''].join(' ')} aria-invalid={invalid || undefined} {...rest}>{children}</select>;
}

export function TextArea({ invalid, className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean }) {
  return <textarea className={[s.input, className ?? ''].join(' ')} aria-invalid={invalid || undefined} {...rest} />;
}
