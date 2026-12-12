// 제품 관리 화면 오른쪽 위 "공식 HS 코드표" 버전 상자 (Claude, 11/28).
// 늘 지금 쓰는 코드표를 보여 주고, 처리 안 된 새 버전 알림이 있을 때만 [업데이트하기]가 나타나 HS 코드표 화면으로 간다.
import Link from 'next/link';
import { cx, ui } from '@/components/ui';
import { get_hs_data_status, hs_version_label } from './hs_data';

export async function HsVersionBox() {
  const status = await get_hs_data_status().catch(() => null);
  if (!status) return null;   // 코드표를 읽지 못하면(DB 없음 · 팀 DB 마이그레이션 전) 상자를 숨긴다
  const open = status.notices.filter((n) => !n.resolution);
  const has_new = open.some((n) => n.kind === 'metadata_changed');
  const failed = !has_new && open.length > 0;
  const label = status.active ? hs_version_label(status.active) : '아직 없음';
  return (
    <div className={cx(`flex flex-none items-center gap-3 rounded-md px-3 py-1.5 ring-1 ${has_new || failed ? 'bg-amber-50 ring-amber-200' : 'bg-white ring-slate-200'}`)} data-testid="hs-version-box">
      <div className={cx("whitespace-nowrap text-sm leading-none")}>
        <div className={cx("mb-1 text-xs text-slate-500")}>공식 HS 코드표</div>
        <div>
          <b>{label}</b>{' · '}
          {has_new ? <span className={cx("font-semibold text-amber-800")}>새 버전 있음</span>
            : failed ? <span className={cx("font-semibold text-amber-800")}>자동 확인 실패</span>
            : <span className={cx("text-slate-500")}>최신</span>}
        </div>
      </div>
      {(has_new || failed) && <Link href="/products/hs_data" className={cx(ui.btnSmallPrimary)}>{failed ? '확인하기' : '업데이트하기'}</Link>}
    </div>
  );
}
