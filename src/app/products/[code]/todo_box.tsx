'use client';
// 제품 상세 "남은 할 일" 상자 (Claude, 11/28). 할 일이 있을 때만 보인다.
// 금방 끝나는 일부터 3줄만 보이고 나머지는 펼친다. 줄마다 바로 처리: 모아야 할 자료 → [자료 올리기][다른 방법 ▾], 확인 → [확정][수정], 기다리는 중 → [자료 올리기]
import { useEffect, useRef, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { cx, UseTabs as Uses, ui } from '@/components/ui';
import { FORM_TAB_LABEL, form_tab_of, type FormTab } from '@/features/products/fields';
import { WAIT_REASON_LABEL } from '@/features/products/types';
import type { DetailView, TodoItem } from '@/features/products/view';
import { account_access_token } from '@/features/login_management/account_session';
import { confirm_field, set_wait_reason } from '@/features/products/save';
import { ANSWER_LABEL, type Answer } from '@/features/products/form';

const SHOWN = 3;
const tab_of = (t: TodoItem) => { const [entity, , key] = t.key.split(':'); return form_tab_of(entity, key); };
const row_cls = 'grid gap-3 border-t border-amber-200 py-2.5 text-sm sm:grid-cols-[96px_minmax(0,1fr)_auto] sm:items-center';
const kind_cls = 'inline-block w-max rounded-full px-2.5 py-0.5 text-xs font-semibold';

function Upload({ code }: { code: string }) {
  return <Link href={`/products/${code}/edit?upload=1`} className={cx(ui.btnSmallPrimary)}>자료 올리기</Link>;
}

/** 11/29: 한 줄에 버튼이 너무 많아 [자료 올리기] 옆 메뉴 하나로 묶음 — 직접 입력(탭별) · 바로 못 모아요(이유 고르면 "기다리는 중", 해당 없음이면 할 일에서 빠짐) */
function MoreMenu({ code, keys, tabs }: { code: string; keys: string[]; tabs: FormTab[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, start] = useTransition();
  const [error, set_error] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);
  const pick = (v: Exclude<Answer, '' | 'confirm'>) => start(async () => {
    set_error('');
    const r = await account_access_token().then((token) => set_wait_reason(code, keys, v, token)).catch(() => null);
    if (!r?.ok) { set_error(r?.errors.join(' ') || '변경 사항을 저장하지 못했어요.'); return; }
    setOpen(false);
    router.refresh();
  });
  return (
    <div ref={ref} className={cx("relative")}>
      <button type="button" disabled={busy} aria-expanded={open} onClick={() => setOpen((x) => !x)} className={cx(ui.btnSmallSecondary)}>{busy ? '저장 중…' : '다른 방법 ▾'}</button>
      {error && <p role="alert" className={cx("text-xs text-rose-700")}>{error}</p>}
      {open && (
        <div className={cx("absolute right-0 z-10 mt-1 w-56 rounded-lg border border-slate-200 bg-white p-2 text-left text-sm shadow-lg")}>
          {tabs.map((t) => (
            <Link key={t} href={`/products/${code}/edit?tab=${t}`} className={cx("block rounded px-2.5 py-1.5 hover:bg-slate-50")}>직접 입력{tabs.length > 1 ? ` · ${FORM_TAB_LABEL[t]}` : ''}</Link>
          ))}
          <div className={cx("mt-1 border-t border-slate-100 px-2.5 pb-1 pt-2 text-xs text-slate-500")}>바로 못 모으면 이유 고르기</div>
          {Object.entries(ANSWER_LABEL).map(([v, l]) => (
            <button key={v} type="button" onClick={() => pick(v as Exclude<Answer, '' | 'confirm'>)} className={cx("block w-full rounded px-2.5 py-1.5 text-left hover:bg-slate-50")}>{l}</button>
          ))}
        </div>
      )}
    </div>
  );
}

function ConfirmButton({ code, item }: { code: string; item: TodoItem }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  return (
    <>
      <button type="button" disabled={busy} className={cx(`${ui.btnSmallPrimary} disabled:opacity-60`)}
        onClick={() => start(async () => {
          setErr(null);
          const r = await account_access_token().then((token) => confirm_field(code, item.key, token)).catch(() => null);
          if (r?.ok) router.refresh(); else setErr(r?.errors.join(' ') || '확정 상태를 저장하지 못했어요.');
        })}>{busy ? '저장 중…' : '확정'}</button>
      {err && <span className={cx("text-xs text-rose-700")}>{err}</span>}
    </>
  );
}

export function TodoBox({ code, view }: { code: string; view: DetailView }) {
  const [open, setOpen] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  if (view.total === 0) return null;
  const empty = view.requests.reduce((n, r) => n + r.items.length, 0);
  const parts = ([['모아야 할 자료', empty], ['확인 필요', view.checks.length], ['기다리는 중', view.waiting.length]] as const).filter(([, n]) => n > 0);

  const req_rows = view.requests.map((r) => {
        const tabs = [...new Set(r.items.map(tab_of))] as FormTab[];
        return (
          <div key={r.title} className={cx(row_cls)}>
            <span className={cx(`${kind_cls} bg-white text-amber-800 ring-1 ring-amber-200`)}>모아야 할 자료</span>
            <div>
              <div className={cx("flex items-start gap-1.5")}>
                <b>{r.title}</b>
                <button type="button" aria-label="어떤 자료에 있는지 보기" aria-expanded={open === r.title} onClick={() => setOpen(open === r.title ? null : r.title)}
                  className={cx(`mt-0.5 flex h-4 w-4 flex-none items-center justify-center rounded-full border text-[10px] font-bold leading-none ${open === r.title ? 'border-primary bg-primary text-white' : 'border-slate-400 text-slate-500 hover:border-primary hover:text-primary'}`)}>i</button>
              </div>
              <div className={cx("mt-0.5 text-slate-600")}>{r.fields.join(', ')} <span className={cx("ml-1 text-xs")}><Uses uses={r.uses} /></span></div>
              {open === r.title && <p className={cx("mt-1.5 rounded bg-white px-2 py-1.5 text-xs leading-relaxed text-slate-600")}>이런 자료에 있어요 (예시): {r.where}</p>}
            </div>
            <div className={cx("flex flex-wrap gap-1.5")}>
              <Upload code={code} />
              <MoreMenu code={code} keys={r.items.map((t) => t.key)} tabs={tabs} />
            </div>
          </div>
        );
      });
  const check_rows = view.checks.map((t) => (
        <div key={t.key} className={cx(row_cls)}>
          <span className={cx(`${kind_cls} bg-amber-200 text-amber-900`)}>확인 필요</span>
          <div>
            <div><span className={cx("text-slate-600")}>{t.scope} · </span><b>{t.def.label}</b> <span className={cx("ml-1")}>{t.value}</span></div>
            <div className={cx("mt-0.5 text-slate-600")}>{t.row?.note ?? '값이 맞는지 확인해 주세요'} <span className={cx("ml-1 text-xs")}><Uses uses={t.def.uses} /></span></div>
          </div>
          <div className={cx("flex flex-wrap items-center gap-1.5")}>
            <ConfirmButton code={code} item={t} />
            <Link href={`/products/${code}/edit?tab=${tab_of(t)}`} className={cx(ui.btnSmallSecondary)}>수정</Link>
          </div>
        </div>
      ));
  const wait_rows = view.waiting.map((t) => (
        <div key={t.key} className={cx(row_cls)}>
          <span className={cx(`${kind_cls} border border-dashed border-slate-300 bg-white text-slate-600`)}>기다리는 중</span>
          <div>
            <div><span className={cx("text-slate-600")}>{t.scope} · </span><b>{t.def.label}</b> <span className={cx("ml-1 rounded bg-white px-1.5 py-0.5 text-xs text-slate-600")}>비어 있음</span></div>
            <div className={cx("mt-0.5 text-slate-600")}>
              {[t.row?.wait_reason && WAIT_REASON_LABEL[t.row.wait_reason], t.row?.wait_who, t.row?.requested_at && `${t.row.requested_at} 요청`].filter(Boolean).join(' · ') || '답을 기다리는 중'}
            </div>
          </div>
          <div className={cx("flex flex-wrap gap-1.5")}><Upload code={code} /></div>
        </div>
      ));
  // 금방 끝나는 일부터: 확인(누르면 끝) → 모아야 할 자료 → 기다리는 중. 처음엔 SHOWN줄만 보이고 나머지는 펼친다.
  const rows = [...check_rows, ...req_rows, ...wait_rows];
  const hidden = rows.length - SHOWN;

  return (
    <section className={cx("mb-6 rounded-lg border border-amber-200 bg-amber-50 px-5 py-4")} data-testid="todo-box">
      <div className={cx("flex flex-wrap items-baseline justify-between gap-2 pb-2")}>
        <h2 className={cx("text-base font-bold")}>남은 할 일 {view.total}개</h2>
        <span className={cx("text-sm text-slate-600")}>{parts.map(([k, n]) => `${k} ${n}`).join(' · ')}</span>
      </div>

      {more ? rows : rows.slice(0, SHOWN)}
      {hidden > 0 && (
        <button type="button" aria-expanded={more} onClick={() => setMore(!more)} className={cx("w-full border-t border-amber-200 pt-3 text-center text-sm font-semibold text-amber-800 hover:underline")}>
          {more ? '접기' : `나머지 ${hidden}줄 더 보기`}
        </button>
      )}
      {view.waiting.length > 0 && (more || hidden <= 0) && <p className={cx("border-t border-amber-200 pt-2 text-xs text-slate-500")}>기다리는 중인 칸은 요청한 지 7일이 지나면 &ldquo;모아야 할 자료&rdquo;로 다시 올라와요.</p>}
    </section>
  );
}
