'use client';

import type { Ref } from 'react';
import { cx, ui } from '@/components/ui';
import styles from './material_review_text.module.css';

export function MaterialReviewText({ original, clean, area, onEdit, onMask }: {
  original: string; clean: string; area: Ref<HTMLTextAreaElement>;
  onEdit: (value: string) => void; onMask: () => void;
}) {
  const token = /(\[(?:이메일|전화|주소|사업자번호|금액|직접 가림)\d{1,3}\])/g;
  return <div className={styles.layout}>
    <div className={styles.original_heading}>원래 글 <span>(이 화면에만 보여요)</span></div>
    <pre className={`${styles.text} ${styles.original}`}>{original}</pre>
    <div className={styles.edit_heading}>
      <span>AI로 보낼 글 <span>(수정 가능)</span></span>
      <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={onMask} className={cx(ui.btnSmallSecondary)}>선택한 글 가리기</button>
    </div>
    <div className={styles.edit}>
      <pre aria-hidden="true" className={`${styles.text} ${styles.highlight}`}>
        {clean.split(token).map((part, index) => index % 2 ? <mark key={index}>{part}</mark> : part)}{'\n'}
      </pre>
      <textarea ref={area} className={`${styles.text} ${styles.input}`} aria-label="AI로 보낼 글" value={clean}
        onChange={(event) => onEdit(event.target.value)} onScroll={(event) => {
          const highlight = event.currentTarget.previousElementSibling;
          if (highlight) highlight.scrollTop = event.currentTarget.scrollTop;
        }} />
    </div>
  </div>;
}
