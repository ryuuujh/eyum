// [공용] 표 (12/11 UI 통일). 줄 56, 머리 12/600 바탕 없음, 숫자 오른쪽, 빈 값 —, 체크한 줄 #f3f7f3.
// <table className={kit_table.table}> … <td className={kit_table.num}> … <Blank value={x} />
// 체크한 줄은 <tr aria-selected="true">.
import type { ReactNode } from 'react';
import s from './kit.module.css';

export const kit_table = { table: s.table, num: s.num } as const;

/** 값이 없으면 흐린 — */
export function Blank({ value }: { value: ReactNode }) {
  return value === null || value === undefined || value === '' ? <span className={s.empty_value}>—</span> : <>{value}</>;
}
