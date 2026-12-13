'use client';
// 휴지통 [되살리기] · 변경 기록 [이 때로 되돌리기] 확인 단추 (Claude, 12/9)
import { useState, useTransition, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { cx, ui } from '@/components/ui';
import { Modal } from '@/components/ui/modal';
import { account_access_token } from '@/features/login_management/account_session';

export function ConfirmAction({ label, title, lines, confirm, action, after, primary }: {
  label: string; title: string; lines: ReactNode[]; confirm: string; after?: string; primary?: boolean;
  action: (token?: string) => Promise<{ ok: boolean; errors?: string[]; notice?: string }>;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');   // 성공했지만 알릴 것이 있을 때: 닫기 전에 한 번 보여 준다
  const done = () => { setOpen(false); setNotice(''); if (after) router.push(after); router.refresh(); };
  return (
    <>
      <button type="button" className={cx(primary ? ui.btnSmallPrimary : ui.btnSmallSecondary)} onClick={() => { setError(''); setNotice(''); setOpen(true); }}>{label}</button>
      {open && (
        <Modal title={title} onClose={() => { if (pending) return; if (notice) done(); else setOpen(false); }}>
          {notice ? (
            <>
              <p role="status" className={cx("text-sm leading-relaxed text-slate-700")}>{notice}</p>
              <div className={cx("mt-5 flex justify-end gap-2")}>
                <button type="button" className={cx(ui.btnPrimary)} onClick={done}>확인</button>
              </div>
            </>
          ) : (
            <>
              <ul className={cx("list-disc space-y-1 pl-5 text-sm leading-relaxed text-slate-700")}>{lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
              {error && <p role="alert" className={cx("mt-2 text-sm text-rose-700")}>{error}</p>}
              <div className={cx("mt-5 flex justify-end gap-2")}>
                <button type="button" className={cx(ui.btnSecondary)} disabled={pending} onClick={() => setOpen(false)}>취소</button>
                <button type="button" className={cx(ui.btnPrimary)} disabled={pending} onClick={() => start(async () => {
                  try {
                    const r = await action(await account_access_token().catch(() => undefined));
                    if (!r.ok) { setError((r.errors ?? []).join(' ') || '실패. 다시 시도'); return; }
                    if (r.notice) { setNotice(r.notice); return; }
                    done();
                  } catch { setError('실패. 다시 시도'); }
                })}>{pending ? '처리 중…' : confirm}</button>
              </div>
            </>
          )}
        </Modal>
      )}
    </>
  );
}
