'use client';
// 휴지통 표 (Claude, 12/13 채채: 줄마다 단추 대신 제품을 체크로 고른 뒤 위의 [영구 삭제] · [되살리기] 한 번으로)
// 체크한 제품을 차례로 처리하고, 안 된 제품은 이름과 이유를 창에 남긴다. 되살리기를 하나만 했으면 그 제품 상세로 간다.
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { cx, ui } from '@/components/ui';
import { kit_button_class } from '@/components/ui/kit';
import { Modal } from '@/components/ui/modal';
import { account_access_token } from '@/features/login_management/account_session';

export type TrashRow = { code: string; name: string; trashed_at: string; trashed_by: string; days_left: number };
type Action = (code: string, token?: string) => Promise<{ ok: boolean; errors?: string[] }>;
type Kind = 'purge' | 'restore';

const TEXT: Record<Kind, { label: string; lines: string[] }> = {
  purge: { label: '영구 삭제', lines: ['지금 바로 완전히 지워지고 되살릴 수 없음.', '이 제품에만 쓰인 구성품과 변경 기록도 함께 삭제.', '다른 제품과 같이 쓰는 구성품은 남음.'] },
  restore: { label: '되살리기', lines: ['지우기 전 값과 확인 상태 그대로 제품 목록에 돌아옴.', '수출 체크는 풀린 채로 돌아옴. 필요하면 다시 체크.'] },
};

export function TrashTable({ rows, purge, restore }: { rows: TrashRow[]; purge: Action; restore: Action }) {
  const router = useRouter();
  const [picked, set_picked] = useState<string[]>([]);
  const [ask, set_ask] = useState<Kind | null>(null);
  const [errors, set_errors] = useState<string[]>([]);
  const [pending, start] = useTransition();
  // 처리 뒤 목록에서 사라진 제품은 고른 것에서 뺀다
  const chosen = rows.filter((r) => picked.includes(r.code));
  const all = rows.length > 0 && chosen.length === rows.length;
  const toggle = (code: string) => set_picked((p) => (p.includes(code) ? p.filter((x) => x !== code) : [...p, code]));
  const open = (kind: Kind) => { set_errors([]); set_ask(kind); };
  const run = (kind: Kind) => start(async () => {
    const failed: string[] = []; const done: string[] = [];
    try {
      const token = await account_access_token().catch(() => undefined);
      for (const row of chosen) {
        const r = await (kind === 'purge' ? purge : restore)(row.code, token);
        if (r.ok) done.push(row.code); else failed.push(`${row.name}: ${(r.errors ?? []).join(' ') || '실패. 다시 시도'}`);
      }
    } catch { failed.push('실패. 다시 시도'); }
    set_picked((p) => p.filter((code) => !done.includes(code)));
    set_errors(failed);
    if (!failed.length) { set_ask(null); if (kind === 'restore' && done.length === 1) router.push(`/products/${done[0]}`); }
    router.refresh();
  });
  return (
    <>
      <div className={cx("k_table overflow-x-auto rounded-lg border border-slate-200 bg-white")}>
        <div className={cx("flex flex-wrap items-center justify-end gap-2 px-4 pt-3 pb-3 mb-3")}>
          <span className={cx("mr-1 text-xs text-slate-500")} aria-live="polite">{chosen.length > 0 ? `${chosen.length}개 선택` : '제품을 체크해서 선택'}</span>
          {/* 12/14 채채: 영구 삭제는 빨간 단추, 확인 창 실행 단추도 빨강 */}
          <button type="button" className={kit_button_class('danger', 'sm')} disabled={chosen.length === 0} onClick={() => open('purge')}>영구 삭제</button>
          <button type="button" className={kit_button_class('primary', 'sm')} disabled={chosen.length === 0} onClick={() => open('restore')}>되살리기</button>
        </div>
        <table className={cx("w-full min-w-[560px] text-sm")}>
          <thead><tr>
            <th className={cx(`${ui.th} w-10`)}><input type="checkbox" aria-label="전체 선택" checked={all} disabled={rows.length === 0}
              onChange={() => set_picked(all ? [] : rows.map((r) => r.code))} /></th>
            {['제품', '지운 때', '지운 사람', '남은 날'].map((h) => <th key={h} className={cx(ui.th)}>{h}</th>)}
          </tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.code} className={cx("border-t border-slate-100")}>
                <td className={cx("px-4 py-3")}><input type="checkbox" aria-label={`${r.name} 선택`} checked={picked.includes(r.code)} onChange={() => toggle(r.code)} /></td>
                <td className={cx("px-4 py-3 font-semibold")}>{r.name}</td>
                <td className={cx("px-4 py-3 text-slate-600")}>{r.trashed_at}</td>
                <td className={cx("px-4 py-3 text-slate-600")}>{r.trashed_by}</td>
                <td className={cx("px-4 py-3")}>{r.days_left}일</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={5} className={cx("px-4 py-10 text-center text-slate-500")}>휴지통이 비어 있음</td></tr>}
          </tbody>
        </table>
      </div>
      {ask && (
        <Modal title={`제품 ${chosen.length}개 ${TEXT[ask].label}`} onClose={() => !pending && set_ask(null)}>
          <p className={cx("text-sm font-semibold text-slate-800")}>{chosen.map((r) => r.name).join(', ')}</p>
          <ul className={cx("mt-2 list-disc space-y-1 pl-5 text-sm leading-relaxed text-slate-700")}>{TEXT[ask].lines.map((l) => <li key={l}>{l}</li>)}</ul>
          {errors.length > 0 && <ul role="alert" className={cx("mt-2 space-y-1 text-sm text-rose-700")}>{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
          <div className={cx("mt-5 flex justify-end gap-2")}>
            <button type="button" className={kit_button_class('secondary')} disabled={pending} onClick={() => set_ask(null)}>{errors.length ? '닫기' : '취소'}</button>
            <button type="button" className={kit_button_class(ask === 'purge' ? 'danger' : 'primary')} disabled={pending || chosen.length === 0} onClick={() => run(ask)}>{pending ? '처리 중…' : TEXT[ask].label}</button>
          </div>
        </Modal>
      )}
    </>
  );
}
