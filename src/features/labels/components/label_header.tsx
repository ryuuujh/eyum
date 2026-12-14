'use client';
// 12/3 화면 개편: 미리보기 카드 바로 위 버튼 줄(포장 구분)과, 수출 대상 제품이 여러 개일 때의 제품 탭.
// 화면 표시만 맡고 조회·생성 로직은 label_workspace가 가진다.
import { useState } from 'react';
import type { ProductOption } from '../adapters/product_api';
import type { LabelPart } from '../services/label_export';
import styles from '../../../app/labels/labels.module.css';

type Pack = 'unit' | 'outer';

// 12/3 PM 결정: [라벨 초안 생성·초안 다시 생성] 버튼을 없앴다. 제품과 포장을 고르면 초안이 자동으로 만들어진다.
// 12/3 PM: 오른쪽 끝에 [내보내기 ▾] 하나. 누르면 PDF(A+B·A·B)를 고른다(엑셀은 12/7 기업 의견으로 뺌). 지금 보이는 라벨 미리보기 내용을 내보낸다.
// 2026-12-10 최유진(3단계): 아래쪽에 "실제 부착용 PDF"(워터마크 없음) 3종을 더했다. 누르면 바로 인쇄하지 않고 화면의 출력 확인 칸(담당자·문구 대조·분리 부착 확인)을 연다.
// 2026-12-11 최유진(담당자 결정): 정보용(워터마크 DRAFT) PDF 3종을 메뉴에서 빼고 실제 부착용만 남겼다. 하나뿐이라 "실제 부착용" 문구도 뺐다(PDF A+B·A·B).
// 2026-12-13 최유진(담당자 결정): 메뉴 이름에서 A·B를 없애고 [전체 내보내기]·[제품 정보만]·[영양 정보만]으로 바꿨다(출력 내용은 그대로).
export function LabelHeader({ pack, on_pack, can_export, on_pdf_actual }: {
  pack: Pack; on_pack: (pack: Pack) => void; can_export: boolean; on_pdf_actual: (part: LabelPart) => void;
}) {
  const [open, set_open] = useState(false);
  const pick = (run: () => void) => { set_open(false); run(); };
  return <div className={styles.toolbar}>
    <div className={styles.segment} role="group" aria-label="포장 구분">
      <button type="button" aria-pressed={pack === 'unit'} onClick={() => on_pack('unit')}>개별포장 (EA)</button>
      <button type="button" aria-pressed={pack === 'outer'} onClick={() => on_pack('outer')}>외박스 (OUTER BOX)</button>
    </div>
    <div className={styles.menu_wrap} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) set_open(false); }} onKeyDown={e => { if (e.key === 'Escape') set_open(false); }}>
      <button type="button" className={styles.export_btn} aria-haspopup="menu" aria-expanded={open} disabled={!can_export} onClick={() => set_open(v => !v)}>내보내기<svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 4.5 6 7.5 9 4.5"/></svg></button>
      {open && can_export && <div role="menu" aria-label="내보내기 형식" className={styles.menu}>
        {/* 12/7(기업 답변): A(제품 정보)·B(영양정보)·A+B(전체) 중에서 고른다. 모두 인쇄 창에서 "PDF로 저장". */}
        {/* 12/7 실규격 통합: 12/9: 예전 A4 인쇄용 3종은 메뉴에서 뺐다(박진혁). 실규격(입력한 부착 면적 크기의 1페이지)만 남긴다. 엑셀은 복원하지 않는다. */}
        <button type="button" role="menuitem" className={styles.menu_item} onClick={() => pick(() => on_pdf_actual('all'))}>전체 내보내기</button>
        <button type="button" role="menuitem" className={styles.menu_item} onClick={() => pick(() => on_pdf_actual('info'))}>제품 정보만</button>
        <button type="button" role="menuitem" className={styles.menu_item} onClick={() => pick(() => on_pdf_actual('nutrition'))}>영양 정보만</button>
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
  // 12/6(C01): 탭의 빨간 숫자는 "제품 관리 미확인 항목 수"다(집계 기준은 그대로). 라벨 필수 사항(제조일·로트 번호·현지 사업자) 빈칸 수와 다르다는 안내를 숫자 옆 설명과 한 줄 문구로 붙인다.
  return <>
    <div className={styles.tabs} role="group" aria-label="등록 제품">
      {options.map(row => {
        const active = row.code === code;
        return <button key={row.code} type="button" className={styles.tab} aria-pressed={active} disabled={busy} onClick={() => on_select(row.code)}>
          {row.name_ko}
          {row.code === loaded_code && missing_count > 0 && <span className={styles.tab_badge} title="제품 관리 미확인 항목 수 · 제조일·로트 번호·현지 사업자 입력 칸의 빈칸 수와 별개" aria-label={`제품 관리 미확인 항목 ${missing_count}개`}>{missing_count}</span>}
          {busy && active && <span className={styles.muted}>조회 중…</span>}
        </button>;
      })}
    </div>
  </>;
}

// 2026-12-14(채주현, 전체 UI 25차): 제품 고르기를 식품 규제처럼 드롭다운 하나로(화면 제목 줄 #top_bar_tools에 놓음). 고르면 바로 조회하는 동작은 탭과 같다.
// 탭에 붙던 '제품 관리 미확인 항목 수'는 제목 줄에 두지 않는다(12/14 채채). 목록 조회 중·오류·빈 목록 안내는 ProductTabs가 본문에 그대로 보인다.
export function ProductSelect({ options, code, busy, on_select }: {
  options: ProductOption[]; code: string; busy: boolean; on_select: (code: string) => void;
}) {
  return <label className={styles.product_pick}>
    <span className={styles.visually_hidden}>라벨 제품</span>
    <select className={styles.product_select} value={code} disabled={busy} aria-label="등록 제품" onChange={e => on_select(e.currentTarget.value)}>
      {!code && <option value="">제품 선택</option>}
      {options.map(row => <option key={row.code} value={row.code}>{row.name_ko}</option>)}
    </select>
  </label>;
}
