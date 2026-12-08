// 공식 HS 코드표 (Claude, 11/27 → 11/28 단계 화면으로 개편).
// 단계: ① 새 버전 알림(자동) → ② 새 파일 올리기(직접) → ③ 비교(자동, 올리면 바로) → ④ 확인하고 적용(직접)
// 적용(승인)은 로그인 · 권한이 정해지기 전까지 로컬 DB + 비운영 + HS_REFRESH_DATABASE_URL일 때만 보인다.
import Link from 'next/link';
import type { ReactNode } from 'react';
import { cx, PageHeader, ui } from '@/components/ui';
import { FilePick } from '@/components/ui/file_pick';
import { ProductsScreen } from '@/components/ui/products_screen';
import { format_hs_code } from '@/features/products/hs_format';
import { get_hs_data_status, get_hs_review_items, hs_version_label, HS_DATASET_LABEL, HS_OFFICIAL_LINKS, type HsDataStatus, type HsReviewItem } from '@/features/products/hs_data';
import { approve_hs_update, check_hs_now, mark_hs_notice_no_change } from '@/features/products/hs_data_actions';
import { hs_diff_hash, hs_error_text, hs_refresh_enabled, run_hs_worker, type HsCompare, type HsHistory } from '@/features/products/hs_refresh';

export const dynamic = 'force-dynamic';

const day = (v: string | null | undefined) => (v ? new Date(v).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' }) : '—');
const code = (c: string) => (c.length >= 6 ? format_hs_code(c) : c);
const MSG: Record<string, string> = {
  check_baseline: '처음 확인이라 지금 정보를 기준으로 기록했습니다.',
  check_unchanged: '공식 정보가 그대로입니다. 지금 코드표가 최신입니다.',
  check_changed: '공식 정보가 바뀌었습니다. 새 파일을 받아 올려 주세요.',
  check_failed: '자동 확인에 실패했습니다. 공공데이터포털에서 직접 확인해 주세요.',
  no_change: '지금 쓰는 파일과 같습니다. 바뀐 것이 없습니다.',
  no_change_resolved: '지금 쓰는 파일과 같아서 알림을 "변경 없음"으로 처리했습니다.',
  already_approved: '이미 적용했던 파일입니다.',
};
const STEPS = [['새 버전 알림', '자동'], ['새 파일 올리기', '직접'], ['비교', '자동'], ['확인하고 적용', '직접']] as const;

type Search = Promise<{ msg?: string; error?: string; candidate?: string; count?: string }>;

export default async function HsDataPage({ searchParams }: { searchParams: Search }) {
  const q = await searchParams;
  const s = await get_hs_data_status().catch(() => null);
  const worker = hs_refresh_enabled();
  const history = worker ? await run_hs_worker<HsHistory>({ action: 'history' }).catch(() => null) : null;
  let cmp: HsCompare | null = null;
  let cmp_error: string | null = null;
  if (worker && s?.active && q.candidate) {
    cmp = await run_hs_worker<HsCompare>({ action: 'compare', expected: s.active.id, candidate: q.candidate })
      .catch((e: Error) => { cmp_error = e.message; return null; });
  }
  const open_notices = s?.notices.filter((n) => !n.resolution) ?? [];
  const applied = q.msg === 'approved';
  const review = applied ? await get_hs_review_items().catch(() => null) : null;
  const step = applied ? 0 : cmp ? 4 : open_notices.length > 0 || q.candidate ? 2 : 0;
  const sub = s?.active ? <>HS 찾기에 쓰는 관세청 코드표입니다. 지금 <b>{hs_version_label(s.active)}</b> · 부호 {s.active.hskRows.toLocaleString()}개</> : 'HS 찾기에 쓰는 관세청 코드표입니다.';

  return (
    <ProductsScreen searchParams={searchParams}>
      <PageHeader back={{ href: '/products', label: '제품 관리' }} title="공식 HS 코드표" sub={sub} />
      {!s ? (
        <p className={cx(ui.note)}>로컬 Supabase에 연결했을 때만 표시됩니다. (로그인 기능이 생기기 전 안전장치)</p>
      ) : !s.active ? (
        <p className={cx(ui.warn)}>아직 공식 코드표가 없습니다. HS 찾기를 쓰려면 먼저 넣어야 합니다. (scripts/build_hs_official_sql.py)</p>
      ) : (
        <div className={cx("space-y-4")}>
          {q.error && <p className={cx(ui.error)} role="alert">{q.error}</p>}
          {q.msg && !applied && MSG[q.msg] && <p className={cx(ui.note)} role="status">{MSG[q.msg]}</p>}
          {q.candidate && cmp_error && <p className={cx(ui.error)}>비교하지 못했습니다: {hs_error_text(cmp_error)}</p>}

          {applied ? <Applied s={s} count={Number(q.count ?? 0)} items={review} />
            : step === 0 ? <Latest s={s} worker={worker} history={history} />
            : <>
                <StepStrip cur={step} />
                {!worker ? <p className={cx(ui.note)}>갱신 작업자가 꺼져 있습니다. 로컬 점검 때 .env.local에 HS_REFRESH_DATABASE_URL을 넣으면 켜집니다. (적용 기능은 권한이 정해진 뒤 공개)</p>
                  : step === 2 ? <UploadCard notice={open_notices[0]?.id} datasets={open_notices.map((n) => HS_DATASET_LABEL[n.dataset])} />
                  : cmp && q.candidate && <Compare cmp={cmp} s={s} expected={s.active.id} candidate={q.candidate} notice={open_notices[0]?.id} />}
              </>}

          <History s={s} history={history} />
        </div>
      )}
    </ProductsScreen>
  );
}

function StepStrip({ cur }: { cur: number }) {
  return (
    <ol className={cx("flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg bg-white px-5 py-3.5 ring-1 ring-slate-200")} aria-label="진행 단계">
      {STEPS.map(([title, who], i) => {
        const n = i + 1; const done = n < cur; const on = n === cur;
        return (
          <li key={title} className={cx("flex items-center gap-2")} aria-current={on ? 'step' : undefined}>
            <span className={cx(`flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold ${on ? 'bg-primary text-white' : done ? 'bg-primary_tint text-primary' : 'bg-slate-100 text-slate-400'}`)}>{done ? '✓' : n}</span>
            <span className={cx(`text-sm font-semibold ${on ? '' : done ? 'text-slate-600' : 'text-slate-400'}`)}>{title}</span>
            <span className={cx(`text-xs font-semibold ${who === '자동' ? 'text-emerald-700' : 'text-amber-700'}`)}>{who}</span>
            {n < 4 && <span className={cx("ml-1 hidden h-px w-10 bg-slate-200 sm:block")} />}
          </li>
        );
      })}
    </ol>
  );
}

function Card({ title, right, children }: { title: string; right?: ReactNode; children: ReactNode }) {
  return (
    <section className={cx(ui.card)}>
      <div className={cx("mb-3 flex flex-wrap items-baseline justify-between gap-2")}><h2 className={cx("text-base font-bold")}>{title}</h2>{right}</div>
      {children}
    </section>
  );
}

function Latest({ s, worker, history }: { s: HsDataStatus; worker: boolean; history: HsHistory | null }) {
  const last = history?.checks[0]?.checked_at;
  return (
    <Card title="지금 코드표가 최신입니다">
      <p className={cx("text-sm text-slate-600")}>관세청 공개 정보를 정기적으로 확인합니다. 새 버전이 나오면 제품 관리 화면 오른쪽 위 상자에 [업데이트하기]가 나타납니다.{last && ` 마지막 확인 ${day(last)}.`}</p>
      <p className={cx(ui.hint)}>HS를 넣은 물품: 식품 {s.items.food}개 · 부속물품 옵션 {s.items.accessory}개{s.items.needsReview > 0 && ` · 다시 확인 필요 ${s.items.needsReview}개`}</p>
      {worker && (
        <div className={cx("mt-3 flex flex-wrap gap-2")}>
          {HS_OFFICIAL_LINKS.map((l) => <form key={l.dataset} action={check_hs_now.bind(null, l.dataset)}><button className={cx(ui.btnSmallSecondary)}>지금 확인 · {l.label}</button></form>)}
        </div>
      )}
    </Card>
  );
}

function UploadCard({ notice, datasets }: { notice?: string; datasets: string[] }) {
  return (
    <Card title="새 코드표 파일을 올려 주세요">
      <p className={cx("text-sm leading-relaxed")}>
        {datasets.length > 0 ? <>관세청 <b>{datasets.join(', ')}</b> 정보가 바뀌었습니다.</> : '새 파일을 올려 주세요.'}
        {' '}공공데이터포털에서 엑셀 파일을 받아 아래에 올리면, 지금 코드표와 바로 비교해 드립니다. 올려도 적용하기 전에는 아무것도 바뀌지 않습니다.
      </p>
      <div className={cx("mt-4 grid gap-3 sm:grid-cols-2")}>
        {HS_OFFICIAL_LINKS.map((l) => (
          <div key={l.dataset} className={cx("rounded-lg border border-slate-200 px-4 py-3 text-sm")}>
            <b>{l.label}</b><div className={cx("mt-0.5 text-xs text-slate-500")}>공공데이터포털 · 관세청</div>
            <a href={l.href} target="_blank" rel="noreferrer" className={cx("mt-2 inline-block font-semibold text-primary hover:underline")}>받으러 가기 ↗</a>
          </div>
        ))}
      </div>
      <form action="/products/hs_data/upload" method="post" encType="multipart/form-data" className={cx("mt-4 space-y-3")}>
        <FilePick name="hsk" accept=".xlsx" label="HS부호 단위별 품목명 (.xlsx)" />
        <FilePick name="standard" accept=".xlsx" label="표준품명 (.xlsx)" />
        {notice && <input type="hidden" name="notice" value={notice} />}
        <div className={cx("flex flex-wrap items-center gap-2")}>
          <input name="by" required placeholder="올리는 사람" className={cx(`${ui.input} w-40`)} />
          <button className={cx(ui.btnPrimary)}>올리고 비교하기</button>
          <span className={cx(ui.hint)}>둘 중 하나만 올려도 됩니다. 표준품명 파일은 20초쯤 걸립니다.</span>
        </div>
      </form>
      {notice && (
        <form action={mark_hs_notice_no_change.bind(null, notice)} className={cx("mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3 text-sm text-slate-600")}>
          공식 파일을 보니 바뀐 게 없다면
          <input name="by" required placeholder="확인한 사람" className={cx(`${ui.input} w-32`)} />
          <button className={cx(ui.btnSmallSecondary)}>변경 없음으로 처리</button>
        </form>
      )}
    </Card>
  );
}

function Num({ n, label }: { n: number; label: string }) {
  return <div className={cx("rounded-lg border border-slate-200 px-4 py-3")}><div className={cx("text-xs text-slate-500")}>{label}</div><div className={cx("mt-0.5 text-xl font-bold")}>{n.toLocaleString()}</div></div>;
}

function Compare({ cmp, s, expected, candidate, notice }: { cmp: HsCompare; s: HsDataStatus; expected: string; candidate: string; notice?: string }) {
  const d = cmp.differences;
  const count = (k: 'added' | 'removed' | 'changed') => d.hsk.filter((r) => r.kind === k).length;
  const impacts = cmp.impacts.review_codes;
  const audit = cmp.impacts.standard_link_audit_codes;
  const saved = s.items.food + s.items.accessory;
  return (
    <div className={cx("space-y-4")} data-testid="hs-compare">
      <Card title="비교 결과" right={<span className={cx("text-xs text-slate-500")}>아직 적용 전</span>}>
        <div className={cx("grid gap-3 sm:grid-cols-4")}>
          <Num n={count('added')} label="새로 생긴 부호" /><Num n={count('removed')} label="없어진 부호" />
          <Num n={count('changed')} label="이름이 바뀐 부호" /><Num n={d.standard_names.length} label="표준품명이 바뀐 부호" />
        </div>
        {d.hsk.length > 0 && (
          <details className={cx("mt-3 text-sm")}>
            <summary className={cx("font-semibold text-primary")}>바뀐 부호 보기</summary>
            <p className={cx("mt-2 leading-relaxed text-slate-600")}>{d.hsk.slice(0, 80).map((r) => `${code(r.code)} ${r.kind === 'added' ? '생김' : r.kind === 'removed' ? '없어짐' : '이름 바뀜'}`).join(' · ')}{d.hsk.length > 80 && ` 외 ${d.hsk.length - 80}개`}</p>
          </details>
        )}
      </Card>

      <section className={cx("overflow-hidden rounded-lg bg-white ring-1 ring-slate-200")}>
        <div className={cx("px-5 pb-3 pt-5")}>
          <h2 className={cx("text-base font-bold")}>우리 물품에 미치는 영향</h2>
          <p className={cx("mt-1 text-sm text-slate-600")}>
            {impacts.length === 0 ? `HS를 저장해 둔 물품 ${saved}개 모두 그대로 씁니다.` : <>HS를 저장해 둔 물품 {saved}개 중 <b className={cx("text-amber-700")}>{impacts.length}개</b>를 다시 확인해야 합니다.</>}
          </p>
        </div>
        {impacts.length > 0 && (
          <div className={cx("overflow-x-auto")}><table className={cx("w-full min-w-[640px] text-sm")}>
            <thead className={cx("bg-slate-50")}><tr>{['물품', '지금 HS', '바뀐 부호', '적용하면'].map((h) => <th key={h} className={cx(ui.th)}>{h}</th>)}</tr></thead>
            <tbody>
              {impacts.map((i) => (
                <tr key={i.item_id} className={cx(ui.tr)}>
                  <td className={cx(ui.td)}><b>{i.item_label}</b><div className={cx("text-xs text-slate-500")}>{i.item_type === 'food' ? '제품' : '부속물품'}</div></td>
                  <td className={cx(ui.td)}>{code(i.hsk10 ?? i.hs6)}</td>
                  <td className={cx(ui.td)}>{i.matched_codes.map(code).join(', ')}</td>
                  <td className={cx(ui.td)}><span className={cx("rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800")}>다시 확인 필요</span></td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
        {audit.length > 0 && <p className={cx("px-5 pb-4 text-xs text-slate-500")}>표준품명이 다른 부호로 옮겨진 것 같은 물품 {audit.length}개는 직접 확인해 주세요: {audit.map((i) => i.item_label).join(', ')}</p>}
      </section>

      <form action={approve_hs_update} className={cx("flex flex-wrap items-center justify-end gap-2")}>
        <input type="hidden" name="expected" value={expected} />
        <input type="hidden" name="candidate" value={candidate} />
        <input type="hidden" name="diff_hash" value={hs_diff_hash(d)} />
        {notice && <input type="hidden" name="notice" value={notice} />}
        <input name="by" required placeholder="적용하는 사람" className={cx(`${ui.input} w-36`)} />
        <input name="reason" required placeholder="사유 (예: 2027-01 개정)" className={cx(`${ui.input} w-52`)} />
        <Link href="/products/hs_data" className={cx(ui.btnSecondary)}>취소</Link>
        <button className={cx(ui.btnPrimary)}>새 코드표로 바꾸기</button>
      </form>
      <p className={cx("text-right text-xs text-slate-500")}>바꾸면 위 물품만 &ldquo;다시 확인 필요&rdquo;가 되고, 확정했던 HS 값 · 확인한 사람 · 기록은 그대로 남습니다. 중간에 실패하면 아무것도 바뀌지 않습니다.</p>
    </div>
  );
}

function Applied({ s, count, items }: { s: HsDataStatus; count: number; items: HsReviewItem[] | null }) {
  // items: 지금 "다시 확인 필요"인 물품 전체 (이번 적용 전부터 남아 있던 것도 포함). 못 읽으면 개수만.
  const n = items?.length ?? count;
  const href = (i: HsReviewItem) => (!i.link_id ? null : i.item_type === 'food' ? `/products/${i.link_id}` : `/products/accessories/${i.link_id}`);
  return (
    <>
      <p className={cx("rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm")} role="status">
        <b className={cx("text-emerald-700")}>새 코드표로 바꿨습니다.</b> {s.active && hs_version_label(s.active)} · 이번에 다시 확인으로 바뀐 HS {count}개
      </p>
      <section className={cx("overflow-hidden rounded-lg bg-white ring-1 ring-slate-200")}>
        <div className={cx("px-5 pb-3 pt-5")}>
          <h2 className={cx("text-base font-bold")}>{n > 0 ? `다시 확인할 HS ${n}개` : '다시 확인할 HS가 없습니다'}</h2>
          <p className={cx("mt-1 text-sm text-slate-600")}>
            {n > 0 ? '이 물품들의 HS는 "확인 필요"로 바뀌었습니다. 확인 전까지 서류 탭에서는 확정 값으로 쓰지 않습니다.' : '저장해 둔 HS는 모두 그대로 씁니다.'}
          </p>
        </div>
        {items && items.length > 0 && (
          <div className={cx("overflow-x-auto")}><table className={cx("w-full min-w-[640px] text-sm")}>
            <thead className={cx("bg-slate-50")}><tr>{['물품', '지금 HS', ''].map((h) => <th key={h} className={cx(ui.th)}>{h}</th>)}</tr></thead>
            <tbody>
              {items.map((i) => { const to = href(i); return (
                <tr key={i.item_id} className={cx(ui.tr)}>
                  <td className={cx(ui.td)}><b>{i.item_label}</b><div className={cx("text-xs text-slate-500")}>{i.item_type === 'food' ? '제품' : '부속물품'}</div></td>
                  <td className={cx(ui.td)}>{code(i.hsk10 ?? i.hs6)}</td>
                  <td className={cx(`${ui.td} text-right`)}>{to && <Link href={to} className={cx(ui.btnSmallPrimary)}>{i.item_type === 'food' ? 'HS 확인하러 가기' : 'HS 다시 고르기'}</Link>}</td>
                </tr>); })}
            </tbody>
          </table></div>
        )}
        <div className={cx("px-5 py-4")}><Link href="/products" className={cx(ui.btnSecondary)}>제품 관리로 돌아가기</Link></div>
      </section>
    </>
  );
}

function History({ s, history }: { s: HsDataStatus; history: HsHistory | null }) {
  const approvals = history?.approvals ?? [];
  const checks = history?.checks ?? [];
  if (approvals.length === 0 && checks.length === 0 && s.versions.length <= 1) return null;
  return (
    <details className={cx("text-sm")}>
      <summary className={cx("text-slate-500")}>지난 기록 보기{approvals[0] && ` · 마지막 적용 ${day(approvals[0].approved_at)} · ${approvals[0].approved_by}`}</summary>
      <div className={cx("mt-3 space-y-3 rounded-lg bg-white p-4 ring-1 ring-slate-200")}>
        {approvals.length > 0 && <div><div className={cx("mb-1 font-semibold")}>적용 기록</div>
          <ul className={cx("space-y-1")}>{approvals.map((a) => <li key={a.version_id}>{day(a.approved_at)} · {a.approved_by} · {a.reason} · 다시 확인 {a.review_result.count}개</li>)}</ul></div>}
        {checks.length > 0 && <div><div className={cx("mb-1 font-semibold")}>자동 확인</div>
          <ul className={cx("space-y-1")}>{HS_OFFICIAL_LINKS.map((l) => { const c = checks.find((x) => x.dataset === l.dataset); return c ? (
            <li key={l.dataset}>{l.label} · {day(c.checked_at)} · {c.ok ? '정상' : `실패 (${c.error_code})`} · 다음 {day(c.next_check_at)}</li>) : null; })}</ul></div>}
      </div>
    </details>
  );
}
