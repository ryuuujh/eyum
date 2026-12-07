'use client';

import { useEffect, useState, type Ref } from 'react';
import { cx, ui } from '@/components/ui';
import styles from './material_review_text.module.css';

/** 사진 · 스캔본 원본 미리보기 (12/7): 받아 적은 글과 원본을 나란히 대조. 파일은 브라우저 안에서만 보여 주고 서버에 저장하지 않는다 */
function SourceView({ file }: { file: File }) {
  const [url, setUrl] = useState<string | null>(null);
  const [zoom, setZoom] = useState(false);
  useEffect(() => {
    const next = URL.createObjectURL(file);
    setUrl(next); // eslint-disable-line react-hooks/set-state-in-effect
    return () => URL.revokeObjectURL(next);
  }, [file]);
  if (!url) return <div className={`${styles.text} ${styles.original}`} />;
  if (/\.pdf$/i.test(file.name)) return <iframe src={url} title={`${file.name} 원본`} className={styles.source_pdf} />;
  return <div className={`${styles.source} ${zoom ? styles.source_zoom : ''}`}>
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src={url} alt={`${file.name} 원본`} onClick={() => setZoom(!zoom)} title={zoom ? '눌러서 맞춤 크기로' : '눌러서 원래 크기로'} />
  </div>;
}

export function MaterialReviewText({ original, clean, area, onEdit, onMask, source_file }: {
  original: string; clean: string; area: Ref<HTMLTextAreaElement>;
  onEdit: (value: string) => void; onMask: () => void;
  /** 사진 · 스캔본이면 원본 파일. 있으면 왼쪽에서 원본과 받아 적은 글을 바꿔 볼 수 있다 */
  source_file?: File | null;
}) {
  const token = /(\[(?:이메일|전화|주소|사업자번호|금액|직접 가림)\d{1,3}\])/g;
  const [left, setLeft] = useState<'source' | 'text'>('source');
  const show_source = Boolean(source_file) && left === 'source';
  return <div className={styles.layout}>
    {source_file ? <div className={styles.original_heading}>
      <button type="button" aria-pressed={left === 'source'} onClick={() => setLeft('source')} className={styles.switch}>원본</button>
      <button type="button" aria-pressed={left === 'text'} onClick={() => setLeft('text')} className={styles.switch}>AI가 받아 적은 글</button>
      <span>(이 화면에만 보입니다)</span>
    </div> : <div className={styles.original_heading}>원래 글 <span>(이 화면에만 보입니다)</span></div>}
    {show_source ? <div className={styles.original_box}><SourceView file={source_file!} /></div>
      : <pre className={`${styles.text} ${styles.original}`}>{original}</pre>}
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
