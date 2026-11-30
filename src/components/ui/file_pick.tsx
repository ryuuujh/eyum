'use client';
// [공용] 한국어 파일 고르기 칸 (Claude). 브라우저 기본 "Choose File" 대신 버튼 + 고른 파일 이름을 보여 준다.
import { useState } from 'react';
import { cx, ui } from '@/components/ui';

export function FilePick({ name, accept, label }: { name: string; accept?: string; label: string }) {
  const [file, setFile] = useState('');
  return (
    <label className={cx('flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-slate-300 bg-white px-4 py-3 cursor-pointer hover:border-primary')}>
      <span className={cx('text-sm font-medium')}>{label}</span>
      <span className={cx(ui.btnSmallSecondary)}>파일 고르기</span>
      <span className={cx('text-sm text-slate-500')}>{file || '고른 파일 없음'}</span>
      <input type="file" name={name} accept={accept} className={cx('hidden')} onChange={(e) => setFile(e.target.files?.[0]?.name ?? '')} />
    </label>
  );
}
