'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { cx, ui } from '@/components/ui';
import { account_access_token } from '@/features/login_management/account_session';
import { toggle_products_export_selected } from '@/features/products/save';
import { update_accessory_selection } from '@/features/accessories/export_selection_checkbox';

export function ExportSelectionBulk({ kind, rows }: { kind: 'product' | 'accessory'; rows: { id: string; selected: boolean }[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [message, set_message] = useState('');
  const apply = (selected: boolean) => start(async () => {
    set_message('');
    const ids = rows.filter((row) => row.selected !== selected).map(({ id }) => id);
    if (!ids.length) return;
    try {
      if (kind === 'product') await toggle_products_export_selected(ids, selected, await account_access_token());
      else {
        const results = await Promise.allSettled(ids.map((id) => update_accessory_selection(id, selected)));
        const failed = results.filter(({ status }) => status === 'rejected').length;
        if (failed) set_message(`${ids.length}개 중 ${failed}개를 저장하지 못했습니다. 목록에서 상태를 확인하고 다시 시도해 주세요.`);
      }
    } catch {
      set_message('선택 상태를 저장하지 못했습니다. 저장 연결과 권한을 확인해 주세요.');
    }
    router.refresh();
  });
  if (!rows.length) return null;
  const all_selected = rows.every((row) => row.selected);
  return <div className={cx("flex flex-wrap items-center gap-2")}>
    <button type="button" aria-pressed={all_selected} disabled={pending} onClick={() => apply(!all_selected)}
      className={cx(ui.btnSmallSecondary)} style={all_selected ? { background: 'var(--color_primary)', borderColor: 'var(--color_primary)', color: '#fff' } : undefined}>{all_selected ? '✓ 전체 선택' : '전체 선택'}</button>
    {message && <span role="alert" className={cx("text-xs text-rose-700")}>{message}</span>}
  </div>;
}
