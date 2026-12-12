// [공용] 화면 머리 B안 (12/11 UI 통일)
// 왼쪽: 제목 22 + 설명 13. 오른쪽: 선택 칸(수출국·검토 제품, 이름표 없이) → 구분선 → 버튼(주 버튼은 맨 끝).
// 상세 화면: back(← 돌아가기), 제목 옆 chip, 버튼 3개까지(넘으면 ⋯).
import Link from 'next/link';
import type { ReactNode } from 'react';
import s from './kit.module.css';

export function PageHead({ title, desc, back, before, chip, pickers, actions }: {
  title: ReactNode; desc?: ReactNode; back?: { href: string; label: string };
  /** 제목 왼쪽에 붙일 것 (예: 제품 상세의 수출 대상 체크) */
  before?: ReactNode;
  chip?: ReactNode;
  /** 수출국 · 검토 제품 <Select> */
  pickers?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div>
      {back && <Link href={back.href} className={s.back}>← {back.label}</Link>}
      <div className={s.head}>
        <div>
          <div className={s.title_row}>{before}<h1 className={s.title}>{title}</h1>{chip}</div>
          {desc && <p className={s.desc}>{desc}</p>}
        </div>
        {(pickers || actions) && (
          <div className={s.head_right}>
            {pickers}
            {pickers && actions && <span className={s.divider} aria-hidden="true" />}
            {actions}
          </div>
        )}
      </div>
    </div>
  );
}

/** 머리 오른쪽 선택 칸 너비용 클래스 (Select에 className으로) */
export const kit_picker_class = s.picker;
