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
import { confirm_field, confirm_source_fields, set_wait_reason } from '@/features/products/save';
import { can_confirm_with_source, review_evidence_display, review_snapshot, review_source, review_value } from '@/features/products/check_sources';
import styles from './todo_box.module.css';
import { mark_differences, type Piece } from '@/features/products/value_diff';

/** 다른 부분은 노란 형광펜 (12/9 채채) */
const Marked = ({ pieces }: { pieces: Piece[] }) => <>{pieces.map((p, i) => (p.diff ? <mark key={i} className={styles.diff}>{p.text}</mark> : <span key={i}>{p.text}</span>))}</>;
import { ANSWER_LABEL, type Answer } from '@/features/products/form';

const SHOWN = 3;
const tab_of = (t: TodoItem) => { const [entity, , key] = t.key.split(':'); return form_tab_of(entity, key); };
const row_cls = 'grid gap-3 border-t border-slate-100 py-2.5 text-sm sm:grid-cols-[96px_minmax(0,1fr)_auto] sm:items-center';
const excluded = (t: TodoItem) => Boolean(t.row?.note?.startsWith('자료에 있었으나 제외 · '));
const plain = (items: TodoItem[]) => items.filter((t) => !excluded(t));
const kind_cls = 'k_chip w-max';   // 12/11 화면 규격: 상태 칩 모서리 6, 12/600

function Upload({ code }: { code: string }) {
  return <Link href={`/products/${code}/edit?upload=1`} className={cx(ui.btnSmallPrimary)}>자료 올리기</Link>;
}

/** 11/29: 한 줄에 버튼이 너무 많아 [자료 올리기] 옆 메뉴 하나로 묶음 — 직접 입력(탭별) · 바로 못 모읍니다(이유 고르면 "기다리는 중", 해당 없음이면 할 일에서 빠짐) */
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
    if (!r?.ok) { set_error(r?.errors.join(' ') || '변경 사항 저장 실패'); return; }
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
          const r = await account_access_token().then((token) => confirm_field(code, item.key, review_snapshot(item), token)).catch(() => null);
          if (r?.ok) router.refresh(); else setErr(r?.errors.join(' ') || '확정 상태 저장 실패');
        })}>{busy ? '저장 중…' : '확정'}</button>
      {err && <span className={cx("text-xs text-rose-700")}>{err}</span>}
    </>
  );
}

function SourceReview({ code, file, items }: { code: string; file: string; items: TodoItem[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [checked, setChecked] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [busy, start] = useTransition();
  const eligible = items.filter(can_confirm_with_source);
  const selected = eligible.filter((item) => checked.includes(item.key));
  const all = eligible.length > 0 && selected.length === eligible.length;
  const confirm = () => start(async () => {
    setError('');
    const result = await account_access_token()
      .then((token) => confirm_source_fields(code, file, selected.map(review_snapshot), token)).catch(() => null);
    if (!result?.ok) { setError(result?.errors.join(' ') || '확정 상태 저장 실패'); return; }
    setChecked([]);
    router.refresh();
  });

  return (
    <div className={cx("border-t border-slate-100 py-2.5 text-sm")}>
      <div className={cx("flex flex-wrap items-center justify-between gap-2")}>
        <div><b>{file}</b> <span className={cx("ml-1 text-slate-600")}>· 확인 필요 {items.length}개</span></div>
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={cx(ui.btnSmallSecondary)}>{open ? '접기' : '값과 근거 비교'}</button>
      </div>
      {open && (
        <div className={cx("mt-2 rounded-lg border border-amber-200 bg-white p-2")}>
          <p className={cx("px-2 pb-2 pt-1 text-xs text-slate-600")}><mark className={styles.diff}>노란색</mark> = 등록한 값 중 자료와 다른 부분. 값을 보고 맞으면 체크, 다 본 뒤 아래 단추로 한 번에 확정.</p>
          {items.map((item, index) => {
            const { evidence, needs_original } = review_evidence_display(item);
            const available = can_confirm_with_source(item);
            const value = review_value(item);
            const marks = needs_original   // 원문이 없거나 원본과 따로 대조해야 하는 칸은 표시하지 않음
              ? { value: [{ text: String(value ?? ''), diff: false }], only_in_evidence: [] as string[], count: 0 }
              : mark_differences(String(value ?? ''), String(evidence ?? ''), [item.scope, item.def.label]);
            return (
              <div key={item.key} className={cx("border-t border-slate-200 px-2 py-2.5")}>
                {(index === 0 || items[index - 1].scope !== item.scope) && <p className={cx("mb-1 text-xs text-slate-600")}>{item.scope}</p>}
                <div className={cx("flex flex-wrap items-center justify-between gap-2")}>
                  <label className={cx("flex items-center gap-2 font-semibold")}>
                    {available && <input type="checkbox" aria-label={`${item.scope} ${item.def.label} 선택`} disabled={busy} checked={checked.includes(item.key)} onChange={() => setChecked((keys) => keys.includes(item.key) ? keys.filter((key) => key !== item.key) : [...keys, item.key])} />}
                    {item.def.label}
                    {marks.count > 0 && <span className={cx("text-xs font-normal text-amber-800")}>· 다른 부분 있음</span>}
                  </label>
                  <div className={cx("flex items-center gap-1.5")}>
                    {!available && <ConfirmButton code={code} item={item} />}
                    <Link href={`/products/${code}/edit?tab=${tab_of(item)}`} className={cx(ui.btnSmallSecondary)}>수정</Link>
                  </div>
                </div>
                <dl className={styles.comparison}>
                  <div className={styles.registered_value}><dt>등록한 값</dt><dd><Marked pieces={marks.value} /></dd></div>
                  <div className={styles.source_evidence}><dt>자료에서 읽은 부분</dt><dd>{evidence}</dd></div>
                </dl>
                {marks.only_in_evidence.length > 0 && <p className={styles.only_note}>자료에만 있음: {marks.only_in_evidence.join(', ')}</p>}
                {needs_original && <p className={cx("mt-1 text-xs text-amber-800")}>
                  {item.def.key === 'unit_price'
                    ? <>등록 단가만 있음. <Link href={`/products/${code}/edit?upload=1`} className={cx("font-semibold underline")}>원본 파일 다시 올리기</Link>에서 단가를 선택해 저장하면 원문 금액 표시.</>
                    : '원본 파일과 대조 후 개별 확정'}
                </p>}
              </div>
            );
          })}
          {/* 12/9 채채: 맨 위 '모두 선택'은 값을 다 보고 다시 올라가야 해서 → 모두 선택 · 확정 줄을 상자 아래에 붙여 둠(스크롤해도 보임) */}
          <div className={styles.confirm_bar}>
            <label className={cx("flex items-center gap-2 text-xs")}>
              {eligible.length > 0 && <input type="checkbox" disabled={busy} checked={all} onChange={() => setChecked(all ? [] : eligible.map((item) => item.key))} />}
              <span aria-live="polite">{selected.length ? `${selected.length}개 선택됨` : eligible.length ? `한 번에 확정 가능 ${eligible.length}개 모두 선택` : '근거 확인한 항목 선택'}</span>
            </label>
            <button type="button" disabled={busy || !selected.length} onClick={confirm} className={cx(ui.btnSmallPrimary, "disabled:opacity-60")}>{busy ? '저장 중…' : selected.length ? `선택한 ${selected.length}개 확정` : '선택 항목 확정'}</button>
          </div>
          {error && <p role="alert" className={cx("mt-1 text-xs text-rose-700")}>{error}</p>}
        </div>
      )}
    </div>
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
                <span className={cx("text-xs text-slate-500")}>빈 칸 {r.items.length}개</span>
                <button type="button" aria-label="어떤 자료에 있는지 보기" aria-expanded={open === r.title} onClick={() => setOpen(open === r.title ? null : r.title)}
                  className={cx(`mt-0.5 flex h-4 w-4 flex-none items-center justify-center rounded-full border text-[10px] font-bold leading-none ${open === r.title ? 'border-primary bg-primary text-white' : 'border-slate-400 text-slate-500 hover:border-primary hover:text-primary'}`)}>i</button>
              </div>
              {/* 12/12 채채: 빈 칸이 많은 제품은 칸마다 한 줄씩 '자료 미확인'이 붙어 상자가 화면을 다 차지했다 → 칸 이름은 한 문단으로 잇고, 사유가 따로 있는 칸만 줄을 나눈다 */}
              {plain(r.items).length > 0 && <p className={cx("mt-0.5 text-xs leading-relaxed text-slate-600")}>{plain(r.items).map((item) => item.def.label).join(' · ')}</p>}
              {r.items.filter(excluded).length > 0 && <ul className={cx("mt-0.5 text-xs text-slate-600")}>
                {r.items.filter(excluded).map((item) => <li key={item.key}>{item.def.label} · {item.row!.note}</li>)}
              </ul>}
              <span className={cx("text-xs")}><Uses uses={r.uses} /></span>
              {open === r.title && <p className={cx("mt-1.5 rounded bg-white px-2 py-1.5 text-xs leading-relaxed text-slate-600")}>해당 자료 (예시): {r.where}</p>}
            </div>
            <div className={cx("flex flex-wrap gap-1.5")}>
              <Upload code={code} />
              <MoreMenu code={code} keys={r.items.map((t) => t.key)} tabs={tabs} />
            </div>
          </div>
        );
      });
  const by_file = new Map<string, TodoItem[]>();
  const individual = view.checks.filter((item) => {
    const source = review_source(item);
    if (!source) return true;
    const items = by_file.get(source.group) ?? [];
    items.push(item);
    by_file.set(source.group, items);
    return false;
  });
  const check_rows = individual.map((t) => (
        <div key={t.key} className={cx(row_cls)}>
          <span className={cx(`${kind_cls} bg-amber-200 text-amber-900`)}>확인 필요</span>
          <div>
            <div><span className={cx("text-slate-600")}>{t.scope} · </span><b>{t.def.label}</b> <span className={cx("ml-1")}>{t.value}</span></div>
            <div className={cx("mt-0.5 text-slate-600")}>{t.row?.note ?? '값 확인 필요'} <span className={cx("ml-1 text-xs")}><Uses uses={t.def.uses} /></span></div>
            {t.row?.status === 'needs_check' && <p className={cx("mt-0.5 text-xs text-amber-800") + ' m_hide'}>{['hs6', 'hsk10'].includes(t.def.key)
              ? 'HS 코드는 개별 확인 필요' : '읽은 자료를 알 수 없음. 개별 확인 필요'}</p>}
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
              {[t.row?.wait_reason && WAIT_REASON_LABEL[t.row.wait_reason], t.row?.wait_who, t.row?.requested_at && `${t.row.requested_at} ${t.row.wait_reason === 'unknown' ? '표시' : '요청'}`].filter(Boolean).join(' · ') || '답을 기다리는 중'}
            </div>
          </div>
          <div className={cx("flex flex-wrap gap-1.5")}><Upload code={code} /></div>
        </div>
      ));
  // 금방 끝나는 일부터: 확인(누르면 끝) → 모아야 할 자료 → 기다리는 중. 처음엔 SHOWN줄만 보이고 나머지는 펼친다.
  const rows = [...[...by_file].map(([file, items]) => <SourceReview key={`source:${file}`} code={code} file={file} items={items} />),
    ...check_rows, ...req_rows, ...wait_rows];
  const hidden = rows.length - SHOWN;

  return (
    <section className={cx("k_card k_card_todo mb-6")} data-testid="todo-box">
      <div className={cx("flex flex-wrap items-baseline justify-between gap-2 pb-2")}>
        <h2 className={cx("text-base font-bold")}>남은 할 일 {view.total}개</h2>
        <span className={cx("text-sm text-slate-600")}>{parts.map(([k, n]) => `${k} ${n}`).join(' · ')}</span>
      </div>

      {more ? rows : rows.slice(0, SHOWN)}
      {hidden > 0 && (
        <button type="button" aria-expanded={more} onClick={() => setMore(!more)} className={cx("w-full border-t border-slate-100 pt-3 text-center text-sm font-semibold text-primary hover:underline")}>
          {more ? '접기' : `나머지 ${hidden}줄 더 보기`}
        </button>
      )}
      {view.waiting.length > 0 && (more || hidden <= 0) && <p className={cx("border-t border-slate-100 pt-2 text-xs text-slate-500")}>기다리는 중인 칸은 요청한 지 7일이 지나면 &ldquo;모아야 할 자료&rdquo;로 다시 올라옴.</p>}
    </section>
  );
}
