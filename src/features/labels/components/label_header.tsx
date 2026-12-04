'use client';
// 12/3 화면 개편: 미리보기 카드 바로 위 버튼 줄(포장 구분)과, 수출 대상 제품이 여러 개일 때의 제품 탭.
// 화면 표시만 맡고 조회·생성 로직은 label_workspace가 가진다.
import { useState } from 'react';
import type { ProductOption } from '../adapters/product_api';
import styles from '../../../app/labels/labels.module.css';

type Pack = 'unit' | 'outer';

// 12/3 PM 결정: [라벨 초안 생성·초안 다시 생성] 버튼을 없앴다. 제품과 포장을 고르면 초안이 자동으로 만들어진다.
// 12/3 PM: 오른쪽 끝에 [내보내기 ▾] 하나. 누르면 엑셀·PDF 중에서 고른다. 지금 보이는 라벨 미리보기 내용을 내보낸다.
export function LabelHeader({ pack, on_pack, can_export, exporting, on_excel, on_pdf }: {
  pack: Pack; on_pack: (pack: Pack) => void; can_export: boolean; exporting: boolean; on_excel: () => void; on_pdf: () => void;
}) {
  const [open, set_open] = useState(false);
  const pick = (run: () => void) => { set_open(false); run(); };
  return <div className={styles.toolbar}>
    <div className={styles.segment} role="group" aria-label="포장 구분">
      <button type="button" aria-pressed={pack === 'unit'} onClick={() => on_pack('unit')}>개별포장 (EA)</button>
      <button type="button" aria-pressed={pack === 'outer'} onClick={() => on_pack('outer')}>외박스 (OUTER BOX)</button>
    </div>
    <div className={styles.menu_wrap} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) set_open(false); }} onKeyDown={e => { if (e.key === 'Escape') set_open(false); }}>
      <button type="button" className={styles.btn_outline} aria-haspopup="menu" aria-expanded={open} disabled={!can_export || exporting} onClick={() => set_open(v => !v)}>내보내기 ▾</button>
      {open && can_export && <div role="menu" aria-label="내보내기 형식" className={styles.menu}>
        <button type="button" role="menuitem" className={styles.menu_item} onClick={() => pick(on_excel)}>엑셀 (.xlsx)</button>
        <button type="button" role="menuitem" className={styles.menu_item} onClick={() => pick(on_pdf)}>PDF (인쇄 창에서 저장)</button>
      </div>}
    </div>
  </div>;
}

// 수출 대상 제품이 여러 개일 때 탭으로 보여 준다. 탭을 누르면 바로 조회하고, 조회된 탭에는 제품 관리 미확인 항목 수를 붙인다.
export function ProductTabs({ options, list_error, code, loaded_code, missing_count, busy, on_select, on_retry }: {
  options: ProductOption[] | null; list_error: string; code: string; loaded_code: string | null; missing_count: number; busy: boolean;
  on_select: (code: string) => void; on_retry: () => void;
}) {
  if (list_error) return <p role="alert" className={styles.warn}>{list_error} <button type="button" className={styles.btn_small} disabled={busy} onClick={on_retry}>목록 다시 불러오기</button></p>;
  if (options === null) return <p className={styles.muted}>제품 목록 조회 중…</p>;
  if (!options.length) return <p className={styles.muted}>제품 관리에서 수출 대상으로 선택한 제품이 없습니다.</p>;
  return <div className={styles.tabs} role="group" aria-label="등록 제품">
    {options.map(row => {
      const active = row.code === code;
      return <button key={row.code} type="button" className={styles.tab} aria-pressed={active} disabled={busy} onClick={() => on_select(row.code)}>
        {row.name_ko}
        {row.code === loaded_code && missing_count > 0 && <span className={styles.tab_badge} aria-label={`미확인 항목 ${missing_count}개`}>{missing_count}</span>}
        {busy && active && <span className={styles.muted}>조회 중…</span>}
      </button>;
    })}
  </div>;
}
