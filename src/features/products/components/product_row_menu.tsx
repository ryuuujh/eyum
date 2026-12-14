'use client';
// 12/11 화면 규격: 목록 줄 끝은 버튼 대신 아이콘 하나 → 확인창(빨간 실행 버튼). 12/14 채채: ⋯ 메뉴 대신 연한 휴지통 아이콘
import { useState, useTransition, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { ConfirmDialog } from '@/components/ui/kit';
import styles from './product_row_menu.module.css';
import { account_access_token } from '@/features/login_management/account_session';

export function ProductRowMenu({ name, action, lines, note }: { name: string; action: (token?: string) => Promise<unknown>; lines: ReactNode[]; note: ReactNode }) {
  const router = useRouter();
  const [open, set_open] = useState(false);
  const [pending, start] = useTransition();
  const [error, set_error] = useState('');
  const run = () => start(async () => {
    try {
      // 팀 DB에서는 담당자 확인에 로그인 토큰이 필요해 같이 넘긴다
      const result = await action(await account_access_token().catch(() => undefined));
      if (result && typeof result === 'object' && 'ok' in result && result.ok === false) {
        const errors = (result as { errors?: unknown }).errors;
        set_error(Array.isArray(errors) ? errors.join(' ') : '삭제 실패. 다시 시도'); return;
      }
      set_open(false); router.refresh();
    } catch { set_error('삭제 실패. 다시 시도'); }
  });
  return (
    <>
      <button type="button" className={styles.trash} aria-label={`${name} 휴지통으로 옮기기`} title="휴지통으로 옮기기" onClick={() => { set_error(''); set_open(true); }}>
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M4 7h16M9.5 7V5h5v2M6.5 7l.8 12a1.5 1.5 0 0 0 1.5 1.4h6.4a1.5 1.5 0 0 0 1.5-1.4l.8-12M10 11v5.5M14 11v5.5" />
        </svg>
      </button>
      {open && (
        <ConfirmDialog title={`${name} 삭제`} danger busy={pending} confirm_label={pending ? '처리 중…' : '휴지통으로'}
          on_confirm={run} on_close={() => { if (!pending) set_open(false); }}>
          <ul style={{ margin: 0, paddingLeft: 18, listStyle: 'disc' }}>{lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
          <p style={{ margin: '12px 0 0', fontWeight: 600, color: '#a3382c' }}>{note}</p>
          {error && <p role="alert" style={{ margin: '8px 0 0', color: '#a3382c' }}>{error}</p>}
        </ConfirmDialog>
      )}
    </>
  );
}
