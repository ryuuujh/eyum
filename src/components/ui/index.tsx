// [공용] 화면 기본 부품 (Claude). 제품 관리 · 부속물품 · HS 화면이 같이 쓴다.
// 새 모양이 필요하면 여기에 더하고 [공용] PR로 알린다. 화면 파일 안에서 같은 모양을 다시 만들지 않는다.
import Link from 'next/link';
import type { ComponentProps, ReactNode } from 'react';
import { STATUS_LABEL, type FieldStatusValue } from '@/features/products/types';
import styles from './ui.module.css';

// ---- 클래스 이름 → CSS 모듈 ----
// 팀 저장소엔 Tailwind가 없다. 화면 코드는 'text-sm text-slate-500'처럼 이름을 그대로 쓰고,
// cx()가 ui.module.css(팀 색 변수 사용)의 클래스로 바꾼다. 새 이름을 쓰면 scripts/build_products_ui_css.py를 다시 돌린다.
const css_key = (t: string) => t.replace(/:/g, '__').replace(/\[/g, '_').replace(/[\]#()]/g, '').replace(/\./g, '_d').replace(/\//g, '_s').replace(/,/g, '_c');
export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ').split(/\s+/).filter(Boolean).map((t) => styles[css_key(t)] ?? t).join(' ');
}

// ---- 색 · 글자 · 모양 ----
export const BRAND = 'var(--color_primary)';
export const ui = {
  page: 'block',                                                // 화면 바깥 틀은 팀 틀(FeatureScreen)이 맡는다
  h1: 'text-xl font-bold',                                      // 화면 제목 (팀 틀 제목 카드 아래)
  sub: 'mt-1 text-sm text-slate-500',                           // 제목 아래 한 줄 요약
  back: 'text-sm text-slate-500 hover:underline',               // ← 돌아가기 링크
  card: 'k_card rounded-lg bg-white p-5 ring-1 ring-slate-200',        // 입력 칸을 담는 흰 상자
  note: 'rounded-lg bg-white px-4 py-3 text-sm ring-1 ring-slate-200',  // 한 줄 요약 상자
  btnPrimary: 'k_btn k_btn_pri rounded-md bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary_dark disabled:opacity-60',
  btnSecondary: 'k_btn k_btn_sec rounded-md border border-slate-300 bg-white px-4 py-2 text-sm text-slate-700 hover:bg-slate-50',
  btnSmall: 'k_btn_sm whitespace-nowrap rounded-md border px-2.5 py-1 text-xs font-medium',   // 표 안 버튼 (테두리 색은 따로)
  btnSmallPrimary: 'k_btn_sm whitespace-nowrap rounded-md border border-primary px-2.5 py-1 text-xs font-medium text-primary hover:bg-primary_tint',
  btnSmallSecondary: 'k_btn_sm whitespace-nowrap rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50',
  input: 'k_input w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-primary focus:ring-1 focus:ring-primary',
  label: 'mb-1 text-sm font-medium text-slate-700',
  hint: 'mt-1.5 text-xs text-slate-500',
  error: 'rounded-md bg-rose-50 px-4 py-3 text-sm text-rose-700',
  warn: 'rounded-md bg-amber-50 px-4 py-3 text-sm text-amber-800',
  th: 'px-4 py-2.5 text-left font-medium text-slate-500',
  td: 'px-4 py-3 align-top',
  tr: 'border-t border-slate-100',
  formGrid: 'grid gap-5 sm:grid-cols-3',                        // 입력 칸은 3열 격자
} as const;

// ---- 화면 머리 ----
export function PageHeader({ back, title, sub, actions, titleAction, titleBefore }: {
  back?: { href: string; label: string; onNavigate?: ComponentProps<typeof Link>['onNavigate'] };
  title: string; sub?: ReactNode; actions?: ReactNode; titleAction?: ReactNode;
  /** 제목 왼쪽에 붙일 것(예: 제품 상세의 수출 대상 체크) */
  titleBefore?: ReactNode;
}) {
  return (
    <div className={cx('mb-6')}>
      {back && <Link href={back.href} onNavigate={back.onNavigate} className={cx(ui.back)}>← {back.label}</Link>}
      <div className={cx(`${back ? 'mt-2' : ''} flex flex-wrap items-end justify-between gap-3`)}>
        <div>
          <div className={cx('flex flex-wrap items-center gap-3')}>
            {titleBefore}
            <h1 className={cx(ui.h1)}>{title}</h1>
            {titleAction}
          </div>
          {sub && <p className={cx(ui.sub)}>{sub}</p>}
        </div>
        {actions && <div className={cx("flex gap-2")}>{actions}</div>}
      </div>
    </div>
  );
}

// ---- 가로 탭 (밑줄형). count가 있으면 이름 옆에 작게 ----
// stack_on_mobile: 좁은 화면(800px 이하)에서 옆으로 넘기지 않고 위아래 목록으로 (반응형 12/14, 제품 등록 탭 5개)
export function TabBar<K extends string>({ tabs, value, onChange, className = 'mt-6', stack_on_mobile = false }: { tabs: { key: K; label: string; count?: string }[]; value: K; onChange: (k: K) => void; className?: string; stack_on_mobile?: boolean }) {
  return (
    <div className={`${cx(`${className} flex gap-6 overflow-x-auto border-b border-slate-200 text-sm`)}${stack_on_mobile ? ' m_tab_stack' : ''}`}>
      {tabs.map((t) => (
        <button key={t.key} type="button" onClick={() => onChange(t.key)} aria-current={value === t.key ? 'true' : undefined}
          className={cx(`-mb-px whitespace-nowrap border-b-2 pb-2.5 font-semibold ${value === t.key ? 'border-primary text-primary' : 'border-transparent text-slate-500'}`)}>
          {t.label}{t.count && <span className={cx(`ml-2 inline-block rounded-full px-2 py-0.5 text-xs font-medium ${value === t.key ? 'bg-primary_tint text-primary' : 'bg-slate-100 text-slate-500'}`)}>{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

// ---- 구역 제목: [먼저] 모아야 할 자료 3개 ----
export function Section({ step, title, count, children }: { step?: string; title: string; count?: number; children: ReactNode }) {
  return (
    <section className={cx("mt-8")}>
      <h2 className={cx("mb-3 flex items-center gap-2 text-base font-bold")}>
        {step && <span className={cx('rounded bg-primary_tint px-1.5 py-0.5 text-xs font-semibold text-primary')}>{step}</span>}
        <span>{title}</span>{count != null && <span className={cx('k_tag ml-1 inline-block rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600')}>{count}개</span>}
      </h2>
      {children}
    </section>
  );
}

// ---- 표: 흰 바탕 · 회색 머리 · 줄 사이 옅은 선 ----
export function Table({ head, children }: { head: string[]; children: ReactNode }) {
  return (
    <div className={cx("k_table overflow-x-auto rounded-lg border border-slate-200 bg-white")}>
      <table className={cx("w-full min-w-[560px] text-sm")}>
        <thead className={cx("bg-slate-50")}><tr>{head.map((h, i) => <th key={h + i} className={cx(ui.th)}>{h}</th>)}</tr></thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

// ---- 입력 칸 묶음: 이름 + (선택) + 입력 + 아래 안내 ----
export function Field({ label, children, span = 1, optional }: { label: string; children: ReactNode; span?: 1 | 2 | 3 | 4; optional?: boolean }) {
  // span 4 = 4열 칸 전체 (좁은 화면 2열에서는 2칸)
  return (
    <div className={cx(span === 4 ? 'sm:col-span-2 lg:col-span-4' : span === 3 ? 'sm:col-span-3' : span === 2 ? 'sm:col-span-2' : '')}>
      <div className={cx(ui.label)}>{label}{optional && <span className={cx("ml-1 font-normal text-slate-400")}>(선택)</span>}</div>
      {children}
    </div>
  );
}

// ---- 확인 상태 글자 (칩 · 배경 없이 글자색만) ----
export const STATUS_COLOR: Record<FieldStatusValue, string> = {
  confirmed: 'text-emerald-700', needs_check: 'text-amber-700', missing: 'text-amber-700', on_hold: 'text-amber-700', not_applicable: 'text-slate-400',
};
export function StatusText({ status }: { status: FieldStatusValue }) {
  return <span className={cx(`k_chip k_s_${status} whitespace-nowrap ${STATUS_COLOR[status]}`)}>{STATUS_LABEL[status]}</span>;
}

// ---- 필요한 탭 표시: 규제 · 라벨 · 서류 (글자색만) ----
export const USE_TAB_COLOR: Record<string, string> = { 규제: 'text-rose-700', 라벨: 'text-amber-700', 서류: 'text-sky-700' };
export function UseTabs({ uses }: { uses: string[] }) {
  return <span className={cx("whitespace-nowrap")}>{uses.map((u, i) => <span key={u} className={cx(USE_TAB_COLOR[u])}>{i ? ' · ' : ''}{u}</span>)}</span>;
}

// ---- 빈 값 ----
export const Empty = () => <span className={cx("text-slate-400")}>—</span>;
