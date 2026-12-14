'use client';
// "수출할 제품" 체크 (Claude): 체크한 제품만 서류 탭 등에서 고를 수 있습니다 (GET /api/products?selected=1)
import { useState, useTransition } from 'react';
import { account_access_token } from '@/features/login_management/account_session';
import { toggle_export_selected } from '@/features/products/save';
import { cx, ui } from '@/components/ui';
import { useRouter } from 'next/navigation';

// big: 제품 상세 제목 왼쪽에 둘 때 조금 큰 체크 상자 (12/9 채채)
export function ExportToggle({ code, selected, label = false, big = false }: { code: string; selected: boolean; label?: boolean; big?: boolean }) {
  const router = useRouter();
  const [on, set_on] = useState(selected);
  const [pending, start] = useTransition();
  const [failed, set_failed] = useState(false);
  const change = (v: boolean) => {
    set_on(v); set_failed(false);
    start(async () => {
      try { await toggle_export_selected(code, v, await account_access_token()); router.refresh(); }
      catch { set_on(!v); set_failed(true); }
    });
  };
  // 상세 화면: 체크 상자 대신 누르는 버튼 (선택 전 = 테두리 버튼, 선택됨 = 초록 버튼)
  if (label) {
    return (
      <span className={cx("inline-flex items-center gap-2")}>
        <button type="button" aria-pressed={on} disabled={pending} onClick={() => change(!on)}
          title="선택하면 서류 탭 등에서 고를 수 있음" className={cx(on ? ui.btnPrimary : ui.btnSecondary)}>
          {on ? '✓ 수출 대상 선택됨' : '수출 대상으로 선택'}
        </button>
        {failed && <span role="alert" className={cx("text-xs text-rose-700")}>수출 대상 변경 저장 실패</span>}
      </span>
    );
  }
  return (
    <label className={cx("inline-flex cursor-pointer items-center gap-2 text-sm")} title="체크 시 서류 탭 등에서 선택 가능">
      <input type="checkbox" aria-label="수출 대상으로 선택" checked={on} disabled={pending} onChange={(e) => change(e.target.checked)} style={big ? { width: 16, height: 16, accentColor: 'var(--color_primary)' } : undefined} />
      {failed && <span role="alert" className={cx("text-xs text-rose-700")}>수출 대상 변경 저장 실패</span>}
    </label>
  );
}
