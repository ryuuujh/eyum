'use client';
// 부속물품 상세 "물품 정보" 저장 폼 (12/8). 팀 DB에서는 담당자 확인에 로그인 토큰이 필요해 저장할 때 access_token 칸에 실어 보낸다.
import type { ReactNode } from 'react';
import { account_access_token } from '@/features/login_management/account_session';

export function AccessoryInfoForm({ action, className, children }: { action: (f: FormData) => Promise<void>; className?: string; children: ReactNode }) {
  return (
    <form className={className} action={async (f) => {
      f.set('access_token', (await account_access_token().catch(() => undefined)) ?? '');
      await action(f);
    }}>{children}</form>
  );
}
