'use client';
// 부속물품 상세 "물품 정보" 저장 폼 (12/8). 팀 DB에서는 담당자 확인에 로그인 토큰이 필요해 저장할 때 access_token 칸에 실어 보낸다.
import type { ReactNode } from 'react';
import { account_access_token } from '@/features/login_management/account_session';

// 12/10 채채: 확정한 HS가 있는데 물품 이름 · 재질 · 용도를 바꿔 저장하면 HS가 'HS 다시 확인'으로 바뀐다 → 저장 전에 한 번 알린다.
// 화면을 연 때의 값(base_… 칸)과 지금 입력을 견준다. 영문 이름 · 설명 · 중량 · 원산지는 HS와 상관없어 묻지 않는다.
const HS_FIELDS: [string, string][] = [['name', '물품 이름'], ['material', '재질'], ['purpose', '용도']];
const hs_changes = (form: HTMLFormElement) => HS_FIELDS.filter(([key]) => {
  const now = form.querySelector<HTMLInputElement>(`[name="${key}"]`);
  const base = form.querySelector<HTMLInputElement>(`input[name="base_${key}"]`);
  return !!now && !!base && now.value.trim() !== base.value.trim();
}).map(([, label]) => label);

export function AccessoryInfoForm({ action, className, children, hs_locked = false }: { action: (f: FormData) => Promise<void>; className?: string; children: ReactNode; hs_locked?: boolean }) {
  return (
    <form className={className}
      onSubmit={(e) => {
        const changed = hs_locked ? hs_changes(e.currentTarget) : [];
        if (changed.length && !window.confirm(`바꾼 칸: ${changed.join(', ')}\n확정한 HS를 다시 확인해야 함. 저장?`)) e.preventDefault();
      }}
      action={async (f) => {
      f.set('access_token', (await account_access_token().catch(() => undefined)) ?? '');
      await action(f);
    }}>{children}</form>
  );
}
