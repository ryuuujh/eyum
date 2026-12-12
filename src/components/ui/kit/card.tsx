// [공용] 흰 카드 · 빈 화면 · 불러오는 중 (12/11 UI 통일). 카드 모서리 24, 여백 18/20, 카드 사이 18.
import type { ReactNode } from 'react';
import { CountPill } from './status_chip';
import s from './kit.module.css';

export function Card({ title, count, actions, children }: { title?: ReactNode; count?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return (
    <section className={s.card}>
      {(title || actions) && (
        <div className={s.card_head}>
          {title && <h2 className={s.card_title}>{title}</h2>}
          {count !== undefined && <CountPill>{count}</CountPill>}
          {actions && <div className={s.card_actions}>{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

/** 빈 화면: 그림(선택) + 한 줄 제목 + 설명 + 할 일 버튼 하나 */
export function Empty({ picture, title, desc, action }: { picture?: ReactNode; title: ReactNode; desc?: ReactNode; action?: ReactNode }) {
  return (
    <div className={s.empty}>
      {picture}
      <div className={s.empty_title}>{title}</div>
      {desc && <div className={s.empty_desc}>{desc}</div>}
      {action}
    </div>
  );
}

/** 불러오는 중: 회색 막대 (빙글 도는 표시 없음). 오래 걸리면 progress에 '자료 읽는 중 2/4' */
export function Skeleton({ lines = 4, progress }: { lines?: number; progress?: ReactNode }) {
  const widths = ['90%', '70%', '82%', '55%'];
  return (
    <div className={s.skeleton} aria-busy="true">
      {Array.from({ length: lines }, (_, i) => <span key={i} style={{ width: widths[i % widths.length] }} />)}
      {progress && <div className={s.progress}>{progress}</div>}
    </div>
  );
}
