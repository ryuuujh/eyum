'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { cx } from '@/components/ui';
import { account_access_token } from '@/features/login_management/account_session';
import { toggle_products_export_selected } from '@/features/products/save';
import { update_accessory_selection } from '@/features/accessories/export_selection_checkbox';

// 12/10 채채: 버튼 대신 표 머리 첫 칸의 체크 상자(전체 선택). 일부만 고르면 '-' 표시
export function ExportSelectionBulk({ kind, rows, label }: { kind: 'product' | 'accessory'; rows: { id: string; selected: boolean }[]; label: string }) {
  const box = useRef<HTMLInputElement | null>(null);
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
  const all_selected = rows.length > 0 && rows.every((row) => row.selected);
  const some = rows.some((row) => row.selected) && !all_selected;
  useEffect(() => { if (box.current) box.current.indeterminate = some; }, [some]);
  if (!rows.length) return <>{label}</>;
  return <label className={cx("inline-flex cursor-pointer items-center gap-2")} title={all_selected ? '모두 선택 해제' : '모두 선택'}>
    <input ref={box} type="checkbox" aria-label={all_selected ? '모두 선택 해제' : '모두 선택'} checked={all_selected} disabled={pending} onChange={() => apply(!all_selected)}
      style={{ accentColor: 'var(--color_primary)' }} />
    {label}
    {message && <span role="alert" className={cx("text-xs text-rose-700")}>{message}</span>}
  </label>;
}
