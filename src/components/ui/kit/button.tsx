// [공용] 버튼 다섯 종류 (12/11 UI 통일). 주 버튼은 한 화면에 하나. 삭제(danger)는 확인창 안에서만.
import Link from 'next/link';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import s from './kit.module.css';

export type ButtonKind = 'primary' | 'secondary' | 'soft' | 'text' | 'danger';
const KIND: Record<ButtonKind, string> = { primary: s.pri, secondary: s.sec, soft: s.soft, text: s.text, danger: s.danger };

export function kit_button_class(kind: ButtonKind = 'secondary', size: 'md' | 'sm' = 'md', extra?: string): string {
  return [s.btn, KIND[kind], size === 'sm' ? s.sm : '', extra ?? ''].filter(Boolean).join(' ');
}

export function Caret() {
  return <svg className={s.caret} viewBox="0 0 10 10" aria-hidden="true"><path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>;
}

type Common = { kind?: ButtonKind; size?: 'md' | 'sm'; icon?: ReactNode; caret?: boolean; children: ReactNode };

/** <Button kind="primary">저장</Button> · 메뉴가 열리면 caret (예: 내려받기 ▾) */
export function Button({ kind = 'secondary', size = 'md', icon, caret, children, className, type = 'button', ...rest }: Common & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'>) {
  return (
    <button type={type} className={kit_button_class(kind, size, className)} {...rest}>
      {icon}{children}{caret && <Caret />}
    </button>
  );
}

/** 버튼 모양 링크 (화면 이동) */
export function ButtonLink({ href, kind = 'secondary', size = 'md', icon, caret, children }: Common & { href: string }) {
  return <Link href={href} className={kit_button_class(kind, size)}>{icon}{children}{caret && <Caret />}</Link>;
}
