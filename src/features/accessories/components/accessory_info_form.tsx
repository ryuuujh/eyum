'use client';
// 부속물품 상세 "물품 정보" 저장 폼 (12/8). 팀 DB에서는 담당자 확인에 로그인 토큰이 필요해 저장할 때 access_token 칸에 실어 보낸다.
import type { ReactNode } from 'react';
import { account_access_token } from '@/features/login_management/account_session';

// 12/10 채채: 총중량이 순중량보다 작으면 서버에 보내기 전에 그 칸에서 알린다.
// 서버에서 막히면 화면이 다시 열리며 입력한 값이 사라지므로, 보내지 않고(preventDefault) 입력을 그대로 둔다.
const check_weights = (form: HTMLFormElement) => {
  let first: HTMLInputElement | null = null;
  for (const gross of Array.from(form.querySelectorAll<HTMLInputElement>('input[name^="gross_"]'))) {
    const net = form.querySelector<HTMLInputElement>(`input[name="net_${gross.name.slice('gross_'.length)}"]`);
    const bad = !!net && net.value.trim() !== '' && gross.value.trim() !== '' && Number(gross.value) < Number(net.value);
    gross.setCustomValidity(bad ? `총중량은 순중량(${net!.value} kg)보다 작을 수 없습니다.` : '');
    if (bad && !first) first = gross;
  }
  return first;
};

// 12/10 채채: 확정한 HS가 있는데 물품 이름 · 재질 · 용도를 바꿔 저장하면 HS가 'HS 다시 확인'으로 바뀐다 → 저장 전에 한 번 알린다.
// 화면을 연 때의 값(base_… 칸)과 지금 입력을 견준다. 영문 이름 · 설명 · 입수 · 중량은 HS와 상관없어 묻지 않는다.
const HS_FIELDS: [string, string][] = [['name', '물품 이름'], ['material', '재질'], ['purpose', '용도']];
const hs_changes = (form: HTMLFormElement) => HS_FIELDS.filter(([key]) => {
  const now = form.querySelector<HTMLInputElement>(`[name="${key}"]`);
  const base = form.querySelector<HTMLInputElement>(`input[name="base_${key}"]`);
  return !!now && !!base && now.value.trim() !== base.value.trim();
}).map(([, label]) => label);

export function AccessoryInfoForm({ action, className, children, hs_locked = false }: { action: (f: FormData) => Promise<void>; className?: string; children: ReactNode; hs_locked?: boolean }) {
  return (
    <form className={className}
      onInput={(e) => { const t = e.target as HTMLInputElement; if (t.name?.startsWith('gross_') || t.name?.startsWith('net_')) check_weights(e.currentTarget); }}
      onSubmit={(e) => {
        const bad = check_weights(e.currentTarget);
        if (bad) { e.preventDefault(); bad.reportValidity(); bad.focus(); return; }
        const changed = hs_locked ? hs_changes(e.currentTarget) : [];
        if (changed.length && !window.confirm(`바꾼 칸: ${changed.join(', ')}\n확정한 HS를 다시 확인해야 합니다. 저장할까요?`)) e.preventDefault();
      }}
      action={async (f) => {
      f.set('access_token', (await account_access_token().catch(() => undefined)) ?? '');
      await action(f);
    }}>{children}</form>
  );
}
