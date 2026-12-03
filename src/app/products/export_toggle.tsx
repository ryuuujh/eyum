'use client';
// "수출할 제품" 체크 (Claude): 체크한 제품만 서류 탭 등에서 고를 수 있어요 (GET /api/products?selected=1)
import { useState, useTransition } from 'react';
import { account_access_token } from '@/features/login_management/account_session';
import { toggle_export_selected } from '@/features/products/save';
import { cx } from '@/components/ui';

export function ExportToggle({ code, selected, label = false }: { code: string; selected: boolean; label?: boolean }) {
  const [on, set_on] = useState(selected);
  const [pending, start] = useTransition();
  const [failed, set_failed] = useState(false);
  return (
    <label className={cx("inline-flex cursor-pointer items-center gap-2 text-sm")} title="체크하면 서류 탭 등 다른 탭에서 이 제품을 고를 수 있어요">
      <input
        type="checkbox" checked={on} disabled={pending}
        onChange={(e) => {
          const v = e.target.checked;
          set_on(v); set_failed(false);
          start(async () => {
            try { await toggle_export_selected(code, v, await account_access_token()); }
            catch { set_on(!v); set_failed(true); }
          });
        }}
      />
      {label && <span>{on ? '수출 대상 선택됨' : '수출 대상으로 선택'}</span>}
      {failed && <span role="alert" className={cx("text-xs text-rose-700")}>수출 대상 변경을 저장하지 못했어요.</span>}
    </label>
  );
}
