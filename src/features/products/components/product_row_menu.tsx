'use client';
// 12/11 화면 규격: 목록 줄 끝은 버튼 대신 ⋯ 하나. 삭제는 ⋯ 안 빨간 글자 → 확인창(빨간 실행 버튼)
import { useState, useTransition, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { ConfirmDialog, MenuButton } from '@/components/ui/kit';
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
      <MenuButton more items={[{ label: '휴지통으로 옮기기', danger: true, on_select: () => { set_error(''); set_open(true); } }]} />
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
