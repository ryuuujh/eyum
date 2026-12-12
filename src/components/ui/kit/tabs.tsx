// [공용] 밑줄 탭 + 개수 · 보기 전환 (12/11 UI 통일)
import type { ReactNode } from 'react';
import s from './kit.module.css';

export type TabItem<K extends string> = { key: K; label: ReactNode; count?: number };

/** 카드 안 나눔. 단계면 label에 번호를 붙여 넘긴다 (예: '1 기본 정보') */
export function UnderlineTabs<K extends string>({ items, value, on_change }: { items: TabItem<K>[]; value: K; on_change: (k: K) => void }) {
  return (
    <div role="tablist" className={s.tabs}>
      {items.map((t) => (
        <button key={t.key} type="button" role="tab" aria-selected={t.key === value} className={s.tab} onClick={() => on_change(t.key)}>
          {t.label}{t.count !== undefined && <span className={s.tab_count}>{t.count.toLocaleString('ko-KR')}</span>}
        </button>
      ))}
    </div>
  );
}

/** 보기 전환 (표/카드, 월/주): 회색 상자 안 흰 알약 */
export function Segmented<K extends string>({ items, value, on_change }: { items: { key: K; label: ReactNode }[]; value: K; on_change: (k: K) => void }) {
  return (
    <div className={s.segment} role="group">
      {items.map((t) => (
        <button key={t.key} type="button" aria-pressed={t.key === value} className={s.segment_item} onClick={() => on_change(t.key)}>{t.label}</button>
      ))}
    </div>
  );
}
