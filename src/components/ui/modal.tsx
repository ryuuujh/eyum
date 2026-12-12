'use client';
// 가운데 팝업 · 삭제 확인 (Claude, 11/28 캔버스 G: 보관 대신 삭제)
import { useEffect, useState, useTransition, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { cx, ui } from '.';
import { account_access_token } from '@/features/login_management/account_session';

export function Modal({ title, onClose, children, wide, expanded }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean; expanded?: boolean }) {
  useEffect(() => {
    const on_key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', on_key);
    return () => window.removeEventListener('keydown', on_key);
  }, [onClose]);
  // 12/9 채채: 노트북 터치패드로 살짝 밀면 팝업이 통째로 사라졌다 — 두 손가락 가로 밀기가 브라우저 '뒤로 가기'로, 끝까지 내린 스크롤이 뒤 화면으로 번졌다
  // → 팝업이 떠 있는 동안 화면 전체의 가로 밀기 이동 · 스크롤 번짐을 끈다
  useEffect(() => {
    const root = document.documentElement, body = document.body;
    const before = [root.style.overscrollBehavior, body.style.overscrollBehavior];
    root.style.overscrollBehavior = 'none'; body.style.overscrollBehavior = 'none';
    return () => { root.style.overscrollBehavior = before[0]; body.style.overscrollBehavior = before[1]; };
  }, []);
  return (
    <div className={cx("fixed inset-0 z-50 flex items-center justify-center bg-overlay px-4")} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-label={title}
        style={{ overscrollBehavior: 'contain', ...(expanded ? { width: 'min(1040px, calc(100vw - 32px))', maxWidth: 'none' } : {}) }}
        className={cx(`k_modal max-h-[85vh] w-full overflow-y-auto rounded-lg bg-white p-6 text-left shadow-xl ${wide ? 'max-w-[720px]' : 'max-w-[480px]'}`)}>
        <div className={cx("mb-4 flex items-start justify-between gap-3")}>
          <h2 className={cx("text-base font-bold")}>{title}</h2>
          <button type="button" onClick={onClose} aria-label="닫기" className={cx("-mr-2 -mt-1 flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border border-transparent bg-transparent text-xl leading-none text-slate-400 hover:bg-slate-100 hover:text-slate-700")}>×</button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** 테두리 있는 작은 [삭제] 버튼 → 무엇이 지워지는지 알려 주는 확인창 → 빨간 [삭제] */
// 12/9: 제품은 휴지통으로 옮기므로 경고 문구(note) · 확인 단추 글(confirm)을 바꿀 수 있게 함 (기본값은 그대로)
export function DeleteButton({ title, lines, action, label = '삭제', after, note = '삭제하면 되돌릴 수 없음.', confirm = '삭제' }: { title: string; lines: ReactNode[]; action: (token?: string) => Promise<unknown>; label?: string; after?: string; note?: ReactNode; confirm?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [error, setError] = useState('');
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}
        className={cx("k_btn_sm whitespace-nowrap rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 hover:border-rose-300 hover:text-rose-600")}>{label}</button>
      {open && (
        <Modal title={title} onClose={() => !pending && setOpen(false)}>
          <ul className={cx("list-disc space-y-1 pl-5 text-sm leading-relaxed text-slate-700")}>{lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
          <p className={cx("mt-3 text-sm font-semibold text-rose-700")}>{note}</p>
          {error && <p className={cx("mt-2 text-sm text-rose-700")}>{error}</p>}
          <div className={cx("mt-5 flex justify-end gap-2")}>
            <button type="button" className={cx(ui.btnSecondary)} disabled={pending} onClick={() => setOpen(false)}>취소</button>
            <button type="button" disabled={pending}
              className={cx("k_btn rounded-md bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-60")}
              onClick={() => start(async () => {
                try {
                  // 12/8: 팀 DB에서는 담당자 확인에 로그인 토큰이 필요해 같이 넘긴다
                  const result = await action(await account_access_token().catch(() => undefined));
                  if (result && typeof result === 'object' && 'ok' in result && result.ok === false) {
                    const errors = (result as { errors?: unknown }).errors;
                    setError(Array.isArray(errors) ? errors.join(' ') : '삭제 실패. 다시 시도'); return;
                  }
                  setOpen(false); if (after) router.push(after); router.refresh(); }
                catch { setError('삭제 실패. 다시 시도'); }
              })}>{pending ? '처리 중…' : confirm}</button>
          </div>
        </Modal>
      )}
    </>
  );
}
