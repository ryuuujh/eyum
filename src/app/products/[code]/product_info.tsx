'use client';
// 제품 상세 "제품 정보" (Claude, 11/28). 탭 없이 수정 화면 탭 순서대로 구역을 보여 주고, 구역마다 [수정]은 그 탭으로 간다.
// 확인되지 않은 값은 값 옆에 상태를 작게 붙인다.
import { Fragment, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { cx, StatusText, Table, ui } from '@/components/ui';
import { form_tab_of, type FormTab } from '@/features/products/fields';
import type { Nutrition } from '@/features/products/types';
import type { DetailView, TodoItem } from '@/features/products/view';
import type { NutritionResult } from '@/features/products/nutrition';
import type { ExtraNutrient, extra_nutrition_totals } from '@/features/products/extra_nutrition';

type Comp = { name: string; amount: number; unit: string; quantity: number; no_nutrition?: boolean; extra_nutrition?: ExtraNutrient[] };
type ProductNutrition = NutritionResult & { extra: ReturnType<typeof extra_nutrition_totals> };
const td = ui.td;

export function InfoSection({ title, count, edit, children }: { title: ReactNode; count?: number; edit?: string; children: ReactNode }) {
  return (
    <section className={cx("h-full rounded-lg bg-white px-5 py-4 ring-1 ring-slate-200")}>
      <div className={cx("mb-3 flex items-center justify-between gap-3")}>
        <h2 className={cx("text-base font-bold")}>{title}{count != null && <span className={cx("ml-2 inline-block rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600")}>{count}개</span>}</h2>
        {edit && <Link href={edit} className={cx("text-sm font-semibold text-primary hover:underline")}>수정</Link>}
      </div>
      {children}
    </section>
  );
}

function Value({ t }: { t: TodoItem }) {
  if (t.status === 'not_applicable') return <span className={cx("text-slate-400")}>해당 없음</span>;
  // 선택 칸은 비어 있어도 경고하지 않는다 (회색 — 만)
  if (t.def.optional && t.value == null) return <span className={cx("text-slate-400")}>—</span>;
  return (
    <span>
      {t.value ?? <span className={cx("text-slate-400")}>—</span>}
      {t.status !== 'confirmed' && <span className={cx("ml-2 text-xs")}><StatusText status={t.status} /></span>}
    </span>
  );
}

/** wide: 넓은 칸(구성품 펼침)에서는 한 줄에 두 쌍, 반쪽 구역에서는 한 줄에 한 쌍 */
function KeyValues({ items, wide = false }: { items: TodoItem[]; wide?: boolean }) {
  // '소비기한' 칸 이름은 고른 기한 종류를 따른다 (안 골랐으면 '기한')
  const date_type = items.find((t) => t.def.key === 'date_type')?.value;
  const label = (t: TodoItem) => t.def.key === 'date_period' ? (date_type && /기한$/.test(date_type) ? date_type : '기한') : t.def.label;
  return (
    <dl className={cx(`grid gap-x-4 gap-y-2 text-sm ${wide ? 'grid-cols-[110px_minmax(0,1fr)] sm:grid-cols-[minmax(84px,auto)_minmax(0,1fr)_minmax(84px,auto)_minmax(0,1fr)]' : 'grid-cols-[110px_minmax(0,1fr)] sm:grid-cols-[130px_minmax(0,1fr)]'}`)}>
      {items.map((t) => (
        <Fragment key={t.key}>
          <dt className={cx("text-slate-500")}>{label(t)}</dt>
          <dd className={cx("m-0")}><Value t={t} /></dd>
        </Fragment>
      ))}
    </dl>
  );
}

export function ProductInfo({ code, view, nutrition, components, labelExtra }: { code: string; view: DetailView; nutrition: ProductNutrition; components: Comp[]; labelExtra?: ReactNode }) {
  const [open, setOpen] = useState<string | null>(null);
  const [product, ...comp_secs] = view.info;
  const by_tab = (tab: FormTab) => (product?.items ?? []).filter((t) => { const [entity, , key] = t.key.split(':'); return form_tab_of(entity, key) === tab; });
  const edit = (tab: FormTab) => `/products/${code}/edit?tab=${tab}`;

  return (
    // 구역은 모두 한 열(넓게). 표시 정보 · 수출 · 물류도 12/9부터 전체 폭.
    <div className={cx("space-y-4")}>
      <InfoSection title="기본 정보" edit={edit('basic')}><KeyValues wide items={by_tab('basic')} /></InfoSection>
      <InfoSection title="구성품" count={components.length} edit={edit('comps')}>
        <div className={cx("overflow-x-auto")}>
          <table className={cx("w-full min-w-[640px] text-sm")}>
            <thead className={cx("bg-slate-50")}><tr>{['구성품', '양', '원재료 (표시 순서)', '확인 안 된 칸'].map((h) => <th key={h} className={cx(ui.th)}>{h}</th>)}</tr></thead>
            <tbody>
              {comp_secs.map((sec, i) => {
                const c = components[i];
                const ing = sec.items.find((t) => t.def.key === 'ingredients');
                const left = sec.items.filter((t) => !t.def.optional && t.status !== 'confirmed' && t.status !== 'not_applicable').length;
                const is_open = open === sec.scope + i;
                return (
                  <Fragment key={sec.scope + i}>
                    <tr className={cx(ui.tr)}>
                      <td className={cx(`${td} whitespace-nowrap`)}>
                        <button type="button" aria-expanded={is_open} onClick={() => setOpen(is_open ? null : sec.scope + i)} className={cx("font-semibold text-primary hover:underline")}>
                          {sec.scope} {is_open ? '▴' : '▾'}
                        </button>
                      </td>
                      <td className={cx(`${td} whitespace-nowrap`)}>{c ? `${c.amount}${c.unit}${c.quantity > 1 ? ` × ${c.quantity}` : ''}` : '—'}</td>
                      <td className={cx(td)}>{ing?.value ?? <span className={cx("text-slate-400")}>—</span>}</td>
                      <td className={cx(`${td} whitespace-nowrap`)}>{left ? <span className={cx("text-amber-700")}>{left}개</span> : <span className={cx("text-slate-400")}>—</span>}</td>
                    </tr>
                    {is_open && (
                      <tr><td colSpan={4} className={cx("bg-slate-50 px-4 py-4")}><KeyValues wide items={sec.items.filter((t) => t.def.key !== 'ingredients')} /></td></tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className={cx(ui.hint)}>구성품 이름을 누르면 식품유형, 알레르기, 동물성 원료 같은 칸이 모두 펼쳐짐.</p>
      </InfoSection>
      <NutritionSection n={nutrition} components={components} edit={edit('nutrition')} />
      {/* 12/9 채채: 반쪽 2열이면 표시 정보 글이 자주 줄바뀜 · 수출 · 물류 쪽은 비어 보임 → 둘 다 한 줄 전체 폭, 한 줄에 두 쌍 */}
      <InfoSection title="표시 정보" edit={edit('label')}><KeyValues wide items={by_tab('label')} /></InfoSection>
      <InfoSection title="수출 · 물류" edit={edit('export')}><KeyValues wide items={by_tab('export')} /></InfoSection>
      {labelExtra}
    </div>
  );
}

const NUT_ROWS: [keyof Nutrition, string, string][] = [
  ['kcal', '열량', 'kcal'], ['sodium_mg', '나트륨', 'mg'], ['carb_g', '탄수화물', 'g'], ['sugar_g', '당류', 'g'],
  ['fat_g', '지방', 'g'], ['sat_fat_g', '포화지방', 'g'], ['trans_fat_g', '트랜스지방', 'g'], ['cholesterol_mg', '콜레스테롤', 'mg'],
  ['protein_g', '단백질', 'g'],
];
const fmt = (v: number | null | undefined) => (v == null ? '—' : Math.round(v * 100) / 100);

function NutritionSection({ n, components, edit }: { n: ProductNutrition; components: Comp[]; edit: string }) {
  return (
    <InfoSection title="영양성분 · 구성품 합산" edit={edit}>
      {/* 100g당을 못 구하면 열을 숨기고 아래에 이유 한 줄만 */}
      {components.some((c) => c.no_nutrition) && n.total.kcal == null && <p className={cx("mb-2 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800")}>{components.filter((c) => c.no_nutrition).map((c) => c.name).join(', ')} 영양값이 비어 제품 전체 값 계산 불가. 영양성분 탭에서 입력.</p>}
      <Table head={['성분', '제품 전체', '1회 제공량', ...(n.per100g ? ['100g당'] : [])]}>
        {NUT_ROWS.map(([k, label, unit]) => (
          <tr key={k} className={cx(ui.tr)}>
            <td className={cx(`${td} text-slate-600`)}>{label} ({unit})</td>
            <td className={cx(td)}>{fmt(n.total[k])}</td>
            <td className={cx(td)}>{fmt(n.perServing[k])}</td>
            {n.per100g && <td className={cx(td)}>{fmt(n.per100g[k])}</td>}
          </tr>
        ))}
        {n.extra.map((row) => (
          <tr key={row.name} className={cx(ui.tr)}>
            <td className={cx(`${td} text-slate-600`)}>{row.name} ({row.unit})</td>
            <td className={cx(td)}>{row.total ?? <span className={cx("text-slate-500")}>합산 보류 <span className={cx("text-xs")}>({row.held})</span></span>}</td>
            <td className={cx(td)}>{row.per_serving ?? '—'}</td>
            {n.per100g && <td className={cx(td)}>{row.per_100g ?? '—'}</td>}
          </tr>
        ))}
      </Table>
      {n.extra.length > 0 && <details className={cx("mt-2 text-sm")}>
        <summary>추가 영양성분의 구성품별 근거</summary>
        <ul className={cx("mt-1 space-y-1 text-slate-600")}>{components.flatMap((component, index) => (component.extra_nutrition ?? []).map((row) =>
          <li key={`${index}:${row.name}`}>{component.name} · {row.name} {row.value} {row.unit} / {row.basis}당 · {row.source}</li>))}</ul>
      </details>}
      {n.heldReasons.length > 0 && <p className={cx("mt-2 text-xs text-amber-700")}>100g당 값 계산 불가: {n.heldReasons.join(' / ')}</p>}
      <p className={cx(ui.hint)}>{components.map((c) => `${c.name} ${c.amount}${c.unit}${c.quantity > 1 ? `×${c.quantity}` : ''}`).join(' + ')}</p>
    </InfoSection>
  );
}
