// [공용] 상태 칩. 색(tone)은 5가지로 고정, 문구는 각 탭이 넘긴다 (12/11 정현님 요청).
// 권장 문구: done 확인됨·저장됨·완료 / warn 확인 필요·기다리는 중·임시저장 / error 빠짐·저장 막힘·실패 / info 참고·자동 감지 / none 해당 없음·보관됨
import type { ReactNode } from 'react';
import { kit_tone, type KitTone } from './tokens';
import s from './kit.module.css';

export function StatusChip({ tone, children, count }: { tone: KitTone; children: ReactNode; count?: number }) {
  const c = kit_tone[tone];
  return (
    <span className={s.chip} style={{ background: c.bg, color: c.fg }}>
      {children}{count !== undefined && <span style={{ fontVariantNumeric: 'tabular-nums' }}>{count.toLocaleString('ko-KR')}</span>}
    </span>
  );
}

/** 제목 옆 개수 알약 (예: 제품 4개) */
export function CountPill({ children }: { children: ReactNode }) {
  return <span className={s.count}>{children}</span>;
}
