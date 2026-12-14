'use client';
// 제품 등록 · 수정 화면 (Claude): 가로 탭 5개 + 탭마다 빈 칸 수
// 11/28 캔버스 D: 칸은 2열(이름 · 입력 · 표시), 보이는 칸 = 꼭 필요한 칸, 선택 칸은 점선 아래 접기,
// 자료에서 읽은 값은 파란 칸 · 빈 칸은 노란 칸, 저장 버튼은 [저장하고 상세 보기] 하나.
import { createContext, Fragment, useContext, useEffect, useMemo, useState, useTransition, type ReactNode } from 'react';
import { cx, PageHeader, TabBar, ui } from '@/components/ui';
import { Modal } from '@/components/ui/modal';
import { IngredientPercentages } from './ingredient_percentages';
import { useRouter } from 'next/navigation';
import { LABEL_ITEMS, LABEL_PACK_LABEL, NUTRIENT_KEYS, type LabelItemKey, type LabelPackLevel, type Nutrition, type ProductComponent } from '@/features/products/types';
import { allergen_entries, allergen_line, allergen_status, parse_ingredients, split_allergens, type AllergenEntry, change_component_unit, content_amount_warning, export_issues, form_issues, LABEL_NUT_NAMES, new_comp, nutrition_value_issues, start_new_nutrition, status_key, tracked_fields, upgrade_draft_form, type Answer, type CompForm, type FormIssue, type ProductForm as Form } from '@/features/products/form';
import { EXPORT_FIELDS, PRODUCT_FIELDS, FORM_TAB_LABEL, form_tab_of, is_rice_cake, type FieldDef, type FormTab } from '@/features/products/fields';
import { calc_nutrition } from '@/features/products/nutrition';
import { extra_nutrition_totals, type ExtraNutrient } from '@/features/products/extra_nutrition';
import { account_access_token, useAccount } from '@/features/login_management/account_session';
import { product_write_access, save_product, type SaveConflict } from '@/features/products/save';
import { conflict_recheck, resolve_conflict } from '@/features/products/merge_product_edits';
import { suggest_allergens } from '@/features/products/allergen_suggest';
import { apply_all } from '@/features/products/apply_changes';
import type { Change } from '@/features/products/change';
import { ReadMaterialsModal } from './read_flow';
import { useFormDraft } from './use_form_draft';
import { KoreanMeaning } from './korean_meaning';

type TabKey = FormTab;
const TABS = Object.entries(FORM_TAB_LABEL) as [TabKey, string][];
const tab_of = form_tab_of;

// 제품 칸 정의 (구성품 칸은 이름이 겹칠 수 있어 여기서 찾지 않음)
const DEF: Record<string, FieldDef> = Object.fromEntries([...PRODUCT_FIELDS, ...EXPORT_FIELDS].map((d) => [d.key, d]));
const NUT_LABEL: Record<keyof Nutrition, string> = {
  kcal: '열량 (kcal)', sodium_mg: '나트륨 (mg)', carb_g: '탄수화물 (g)', sugar_g: '당류 (g)', fat_g: '지방 (g)', sat_fat_g: '포화지방 (g)',
  trans_fat_g: '트랜스지방 (g)', cholesterol_mg: '콜레스테롤 (mg)', protein_g: '단백질 (g)', fiber_g: '식이섬유 (g)',
};

/** 추가 영양성분 한 줄: 성분 · 수치 · 단위 · 기준 · 출처 · 삭제 (팀 css에 Tailwind 격자가 없어 인라인) */
const EXTRA_ROW_STYLE = { display: 'grid', gridTemplateColumns: 'minmax(6rem, 2fr) minmax(4rem, 1fr) minmax(4.5rem, 0.8fr) minmax(5.5rem, 1fr) minmax(8rem, 2.5fr) auto', gap: '0.5rem', alignItems: 'center' } as const;

export type StatusHint = Record<string, { status: string; note: string | null }>;

// 칸 색은 테두리 · 배경을 바꿔 끼운다 (ui.input의 회색 테두리 · 흰 배경을 빼고 붙임)
const bare = ui.input.replace('border-slate-300 bg-white ', '');
const TONE = { read: 'border-emerald-200 bg-white',   // 12/9 채채: 파란 바탕·파란 글씨 대신 흰 바탕+옅은 초록 테두리 (오른쪽 '자료' 표시는 그대로)
  empty: 'border-amber-300 bg-amber-50', plain: 'border-slate-300 bg-white' };
const input = `${bare} ${TONE.plain}`;
// 숫자 옆 단위 · 통화 선택: input의 w-full이 폭을 덮지 않게 뺀다
const unit_sel = `${ui.input.replace('w-full ', '')} w-24 flex-none`;
// 11/28: 2열 (넓은 화면), 한 줄 = 이름 110px · 입력 · 표시
const G2 = 'grid gap-x-9 gap-y-3 lg:grid-cols-2';

type Ctx = { f: Form; hints: StatusHint; exportIssues: Record<string, string>; setA: (k: string, a: Answer) => void; setP: (k: keyof Form['p'], v: string) => void; setE: (k: keyof Form['exp'], v: string) => void; duplicate?: { code: string; name: string } | null };
type Ent = 'product' | 'component';
const FormCtx = createContext<Ctx | null>(null);
const useCtx = () => useContext(FormCtx)!;

/** 칸 색: 이번에 자료에서 읽은 값 = 파랑, 빈 칸 = 노랑 */
function useTone() {
  const { f } = useCtx();
  return (entity: Ent, id: string, k: string, value: string) => {
    const t = !value.trim() || value === '미확인' ? TONE.empty : f.aiNotes?.[status_key(entity, id, k)] ? TONE.read : TONE.plain;
    return `${bare} ${t}`;
  };
}

/** 오른쪽 표시: 읽은 값 · 빈 칸 · 확인 필요(확정 체크) */
function Tag({ entity, id, k, value, optional }: { entity: Ent; id: string; k: string; value: string; optional?: boolean }) {
  const { f, hints, setA } = useCtx();
  const key = status_key(entity, id, k);
  // 12/11 채채: 선택 칸도 '확인 필요' 값이면 체크가 보이게. 비어 있음 · 자료에서 읽음 표시는 선택 칸엔 안 함
  if (optional && hints[key]?.status !== 'needs_check') return null;
  if (!value.trim() || value === '미확인') return <span className={cx("text-xs text-amber-700")}>비어 있음</span>;
  if (f.aiNotes?.[key]) return <span className={cx("text-xs text-sky-900")}>자료에서 읽음</span>;
  if (hints[key]?.status === 'needs_check') {
    return (
      <label className={cx("inline-flex cursor-pointer gap-1.5 text-xs font-medium text-amber-800")} style={{ alignItems: 'center', whiteSpace: 'nowrap' }} title={hints[key].note ? `확인 필요, 맞으면 체크 (확인할 점: ${hints[key].note})` : '확인 필요, 맞으면 체크'}>
        <input type="checkbox" checked={f.answers[key] === 'confirm'} onChange={(e) => setA(key, e.target.checked ? 'confirm' : '')} style={{ marginTop: 1, flexShrink: 0 }} />확인
      </label>
    );
  }
  return null;
}

/** 한 줄: 이름 110px · 입력 · 표시. full = 두 열 전체 (원재료처럼 긴 칸) */
const ALLERGEN_TONE: Record<string, { text: string; color: string }> = {
  confirmed: { text: '확인됨', color: '#166534' }, not_applicable: { text: '확인됨', color: '#166534' },
  needs_check: { text: '원재료가 바뀌어 다시 확인', color: '#b45309' }, missing: { text: '확인 전', color: '#64748b' },
};
/** 원재료 줄마다 알레르기 (12/9 라벨 담당 요청). 알레르기를 적으면 확인됨, 없으면 '없음 확인'을 체크. 원재료 줄을 고치면(영문명만 고쳐도) 다시 확인 필요 */
// suggest: 이름으로 알레르기 제안(allergen_suggest.ts). props로 받는다 — 정현님 재현 시험이 이 함수만 떼어 정해진 이름으로 돌리므로 안에서 import한 함수를 직접 부르지 않는다. null = 이름만으로 알 수 없는 줄('free·무첨가' · 가공 원료 · 22종 밖 수출국 알레르기)이라 제안도 '없음 일괄'도 하지 않음
function AllergenChecks({ comp, onChange, suggest }: { comp: CompForm; onChange: (v: Record<string, AllergenEntry>) => void; suggest?: (name: string, name_en: string) => string[] | null }) {
  const list = useMemo(() => parse_ingredients(comp.ingredients, comp.id, []), [comp.ingredients, comp.id]);
  if (!list.length) return null;
  // 줄마다 맞는 입력을 찾는다. 저장(to_rows)도 같은 글 · 같은 입력으로 같은 함수를 부른다 (10차: 화면에 보인 상태 = 저장되는 상태).
  // 확인됨은 줄 글자(영문명까지)가 확인했을 때와 완전히 같을 때만 남는다. 그래서 줄도 영문명까지 그대로 보여 준다. 고칠 때는 지금 줄 순서의 키로 전체를 다시 적는다
  const found = allergen_entries(list, comp.allergen_checks);
  const checks: Record<string, AllergenEntry> = Object.fromEntries([...found.values()].flatMap(({ key, entry }) => (entry ? [[key, entry]] : [])));
  const keys = new Map([...found].map(([id, v]) => [id, v.key]));
  // 9차: 영문명까지 든 줄(full)도 같이 적는다. 저장 전에 같은 이름 · 같은 원산지 줄을 앞에 넣어도 방금 적은 값이 원래 줄에 남게
  const fulls = new Map([...found.values()].map((v) => [v.key, v.full]));
  // 11차: 하위 원료는 달려 있는 상위 원료 줄(under)도 같이 적는다. 같은 이름의 하위 원료가 여러 상위 원료 아래에 있을 때 상위 원료 순서를 바꿔도 값이 제 줄에 남게
  const unders = new Map([...found.values()].map((v) => [v.key, v.under]));
  const set = (key: string, line: string, patch: Partial<AllergenEntry>) => {
    const e: AllergenEntry = { ...(checks[key] ?? { allergens: '', none: false, confirmed_line: null }), ...patch, line, full: fulls.get(key), under: unders.get(key) };
    const filled = split_allergens(e.allergens).length > 0 || e.none;
    onChange({ ...checks, [key]: { ...e, confirmed_line: filled ? line : null, needs_check: filled ? false : e.needs_check } });
  };
  const done = list.filter((x) => { const st = allergen_status(checks[keys.get(x.id)!], allergen_line(x)); return st === 'confirmed' || st === 'not_applicable'; }).length;
  // 12/9 채채: 줄마다 직접 적지 않게 이름으로 알레르기를 제안하고, 제안 없는 빈 줄은 한 번에 '없음 확인' (둘 다 누를 때만 들어감)
  const open_rows = list.filter((x) => { const e = checks[keys.get(x.id)!]; return !e || (!e.none && !split_allergens(e.allergens).length); });
  const guess = (x: (typeof list)[number]) => (suggest ? suggest(x.name, x.name_en ?? '') : []);
  const hint = (x: (typeof list)[number]) => guess(x) ?? [];
  const with_hint = suggest ? open_rows.filter((x) => hint(x).length) : [];
  const no_hint = suggest ? open_rows.filter((x) => guess(x) !== null && !hint(x).length) : [];
  const fill_many = (rows: typeof list, patch: (x: (typeof list)[number]) => Partial<AllergenEntry>) => {
    const next = { ...checks };
    for (const x of rows) {
      const key = keys.get(x.id)!; const line = allergen_line(x);
      const e: AllergenEntry = { ...(next[key] ?? { allergens: '', none: false, confirmed_line: null }), ...patch(x), line, full: fulls.get(key), under: unders.get(key) };
      next[key] = { ...e, confirmed_line: line, needs_check: false };
    }
    onChange(next);
  };
  const small_btn = { padding: '0.125rem 0.5rem', fontSize: 12, border: '1px solid #cbd5e1', borderRadius: 4, background: '#fff', cursor: 'pointer' } as const;
  // 12/9 채채: 제안 단추 글자 길이와 상관없이 입력 칸 너비를 줄마다 같게 → 제안이 하나라도 있으면 모든 줄에 같은 너비 자리를 둔다
  // 12/9 2차: 줄을 채우면 자리가 없어져 칸이 넓어지던 것 → 제안 기능이 있으면 늘 자리를 둔다 (상자 크기 고정)
  const slot = !!suggest;
  const slot_w = '6.5rem';
  return (
    <div style={{ marginTop: '0.5rem', border: '1px solid #e2e8f0', borderRadius: 6, padding: '0.5rem 0.75rem' }}>
      <p style={{ fontSize: 12, fontWeight: 600, color: '#334155', margin: '0 0 0.25rem' }}>
        원재료별 알레르기 <span style={{ fontWeight: 400, color: done === list.length ? '#166534' : '#b45309' }}>{done}/{list.length} 확인</span>
      </p>
      <p style={{ fontSize: 12, color: '#64748b', margin: '0 0 0.5rem' }}>제안은 원재료 이름으로 짐작한 값이라 원료 사양서와 다르면 그 줄만 수정</p>
      {(suggest || open_rows.length > 0) && <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.375rem', margin: '0 0 0.5rem', minHeight: '1.6rem' }}>
        {with_hint.length > 0 && <button type="button" style={small_btn} onClick={() => fill_many(with_hint, (x) => ({ allergens: hint(x).join(', '), none: false }))}>제안 {with_hint.length}줄 넣기</button>}
        {no_hint.length > 0 && <button type="button" style={small_btn} title="원료 사양서 등으로 알레르기가 없는 걸 확인한 뒤에 누르기" onClick={() => fill_many(no_hint, () => ({ allergens: '', none: true }))}>나머지 {no_hint.length}줄 모두 &apos;없음&apos;</button>}
      </div>}
      <div style={{ display: 'grid', gap: '0.25rem' }}>
        {list.map((x) => {
          const key = keys.get(x.id)!;
          const line = allergen_line(x);
          const e = checks[key];
          const st = allergen_status(e, line);
          const tone = ALLERGEN_TONE[st];
          return (
            <div key={x.id} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(12rem, 1.4fr) 5.25rem 7.5rem', alignItems: 'center', gap: '0.5rem', fontSize: 13 }}>
              <span style={{ paddingLeft: x.parent_id ? '1rem' : 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={found.get(x.id)!.full}>{x.parent_id ? '└ ' : ''}{found.get(x.id)!.full}</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.375rem', minWidth: 0 }}>
                <input aria-label={`${x.name} 알레르기`} className={cx(ui.input)} style={{ padding: '0.2rem 0.5rem', fontSize: 13, minWidth: 0, flex: 1 }} value={e?.allergens ?? ''} placeholder={hint(x).length ? `제안: ${hint(x).join(', ')}` : guess(x) === null ? '직접 확인' : '예: 대두, 밀'}
                  onChange={(ev) => set(key, line, { allergens: ev.target.value, none: false })} />
                {open_rows.includes(x) && hint(x).length > 0
                  ? <button type="button" title={`${hint(x).join(', ')} 넣기`} style={{ ...small_btn, width: slot_w, flexShrink: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', borderColor: '#e5c07b', background: '#fff8e6' }} onClick={() => set(key, line, { allergens: hint(x).join(', '), none: false })}>{hint(x).join(', ')} 넣기</button>
                  : slot && <i aria-hidden="true" style={{ width: slot_w, flexShrink: 0 }} />}
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 4, whiteSpace: 'nowrap', fontSize: 12 }}>
                <input type="checkbox" checked={st === 'not_applicable'} disabled={!!e && split_allergens(e.allergens).length > 0}
                  onChange={(ev) => set(key, line, { none: ev.target.checked, allergens: '' })} />없음 확인
              </label>
              <span style={{ fontSize: 12, color: tone.color, lineHeight: 1.25 }}>
                {st === 'needs_check' && e && split_allergens(e.allergens).length
                  ? <button type="button" style={{ color: tone.color, textDecoration: 'underline' }} onClick={() => set(key, line, {})}>맞음</button>
                  : tone.text}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Row({ label, full, tag, invalidKeys = [], children }: { label: string; full?: boolean; tag?: ReactNode; invalidKeys?: string[]; children: ReactNode }) {
  const { exportIssues } = useCtx();
  const invalid = invalidKeys.filter((key) => exportIssues[key]);
  return (
    <div className={cx(`grid grid-cols-1 items-start gap-1.5 sm:grid-cols-[110px_minmax(0,1fr)_96px] sm:gap-3 ${full ? 'lg:col-span-2' : ''}`)}>
      <span className={cx("text-sm font-medium text-slate-700 sm:pt-2")}>{label}</span>
      <div className={cx("min-w-0")}>
        {children}
        {invalid.map((key) => <p key={key} id={`export-error-${key}`} className={cx("mt-1 text-sm text-rose-700")}>{exportIssues[key]}</p>)}
      </div>
      <div className={cx("sm:pt-2")}>{invalid.length ? <span className={cx("text-xs font-semibold text-rose-700")}>수정 필요</span> : tag}</div>
    </div>
  );
}

function export_input_error(issues: Record<string, string>, key: string) {
  return issues[key] ? { 'aria-invalid': true as const, 'aria-describedby': `export-error-${key}` } : {};
}

/** 점선 아래 접어 둔 선택 칸 */
function Optional({ names, children }: { names: string[]; children: ReactNode }) {
  return (
    <details className={cx("mt-4 border-t border-dashed border-slate-200 pt-3")}>
      <summary className={cx("text-xs text-slate-500")}>선택 칸 {names.length}개 ({names.join(' · ')}) <span className={cx("ml-1")}>선택</span></summary>
      <div className={cx(`mt-3 ${G2}`)}>{children}</div>
    </details>
  );
}

const ph = (k: string) => DEF[k]?.hint?.split(' · ')[0];
function PText({ k, label, area, full }: { k: keyof Form['p']; label: string; area?: boolean; full?: boolean }) {
  const { f, setP, duplicate } = useCtx();
  const tone = useTone();
  // 제품명은 상태 칸이 아니지만 없으면 저장이 안 된다 → 비었을 때 노란 칸 + "꼭 필요"
  const required = k === 'name_ko';
  const c = DEF[k] || required ? tone('product', f.id, k, f.p[k]) : input;
  const tag = required ? (f.p[k].trim() ? null : <span className={cx("text-xs font-semibold text-amber-800")}>꼭 필요</span>)
    : DEF[k] ? <Tag entity="product" id={f.id} k={k} value={f.p[k]} optional={!!DEF[k].optional} /> : null;
  return (
    <Row label={label} full={full} tag={tag}>
      {/* 12/9 채채: 한국어 해석은 입력 상자 밖이 아니라 상자 안에서 점선으로 나눠 아래에 */}
      {(k === 'caution_en' || k === 'cooking_en')
        ? <div className={cx(c)} style={{ padding: 0, display: 'flex', flexDirection: 'column' }}>
            <textarea id={`product-field-${k}`} aria-label={label} style={{ minHeight: k === 'cooking_en' ? '12rem' : '6.5rem', fieldSizing: 'content', minWidth: 0, resize: 'none', border: 0, outline: 'none', background: 'transparent', padding: '0.5rem 0.75rem', font: 'inherit', fontSize: '0.875rem' }} value={f.p[k]} placeholder={ph(k)} onChange={(e) => setP(k, e.target.value)} />
            {!/[가-힣]/.test(f.p[k]) && <KoreanMeaning text={f.p[k]} names={[f.p.name_ko, f.p.name_en && f.p.name_ko ? `${f.p.name_en} = ${f.p.name_ko}` : '', ...f.comps.map((x) => x.name)]} />}
          </div>
        : area
        ? <textarea id={`product-field-${k}`} aria-label={label} className={cx(c)} style={{ height: '8rem', minWidth: 0, resize: 'none' }} value={f.p[k]} placeholder={ph(k)} onChange={(e) => setP(k, e.target.value)} />
        : <input id={`product-field-${k}`} className={cx(c)} value={f.p[k]} placeholder={ph(k)} onChange={(e) => setP(k, e.target.value)} />}
      {/* 12/9 채채: 같은 이름 안내는 저장 단추 아래가 아니라 제품명 칸 바로 아래 */}
      {required && duplicate && <p role="alert" className={cx("mt-1 text-sm text-rose-700")}>
        같은 이름의 제품이 이미 있음. 이름을 바꾸거나 <a className={cx("font-semibold underline")} href={`/products/${duplicate.code}`}>{duplicate.name} 열기</a>
      </p>}
    </Row>
  );
}
/** 영문 문구 아래 연한 점선 + 한국어 해석 (12/8 채채). 12/9: 누르지 않아도 바로 보임.
 * 화면을 열 때 · 글을 고치고 1.5초 멈추면 AI로 해석하고, 같은 글은 이 브라우저에 기억해 다시 부르지 않는다. 저장하지 않는다. */
function PSelect({ k, label, options }: { k: keyof Form['p']; label: string; options: string[] }) {
  const { f, setP } = useCtx();
  const tone = useTone();
  return (
    <Row label={label} tag={<Tag entity="product" id={f.id} k={k} value={f.p[k]} />}>
      <select className={cx(tone('product', f.id, k, f.p[k]))} value={f.p[k]} onChange={(e) => setP(k, e.target.value)}>
        <option value="">고르기</option>{options.map((v) => <option key={v}>{v}</option>)}
      </select>
    </Row>
  );
}
function ENum({ k, label, unit }: { k: keyof Form['exp']; label: string; unit?: string }) {
  const { f, setE, exportIssues } = useCtx();
  const tone = useTone();
  const tracked = !!DEF[k] && !DEF[k].optional;
  return (
    <Row label={label} invalidKeys={[k]} tag={DEF[k] ? <Tag entity="product" id={f.id} k={k} value={f.exp[k]} optional={!tracked} /> : null}>
      <div className={cx("relative")}>
        <input {...export_input_error(exportIssues, k)} className={cx(`${tracked ? tone('product', f.id, k, f.exp[k]) : input} ${unit ? 'pr-12' : ''}`)} inputMode="decimal" value={f.exp[k]} onChange={(e) => setE(k, e.target.value)} />
        {unit && <span className={cx("pointer-events-none absolute right-3 top-0 bottom-0 flex items-center text-sm text-slate-400")}>{unit}</span>}
      </div>
    </Row>
  );
}
/** 숫자 여러 칸 (포장 크기 · CTN 크기 등). k = 묶은 칸 이름(상태 기준) */
function Multi({ label, k, cols, names, value, set, sep = '×', tracked = true, examples, note }: { label: string; k: string; cols: string[]; names: string[]; value: Record<string, string>; set: (col: string, v: string) => void; sep?: string; tracked?: boolean; examples?: string[]; note?: string }) {
  const { f, exportIssues } = useCtx();
  const tone = useTone();
  const joined = cols.every((c) => value[c]?.trim()) ? cols.map((c) => value[c]).join('×') : '';
  return (
    <Row label={label} invalidKeys={cols} tag={tracked ? <Tag entity="product" id={f.id} k={k} value={joined} /> : null}>
      <div className={cx("flex items-center gap-2")}>
        {cols.map((c, i) => <Fragment key={c}>{i > 0 && <span className={cx("text-slate-400")}>{i === 2 && sep !== '×' ? sep : '×'}</span>}
          <input {...export_input_error(exportIssues, c)} aria-label={names[i]} placeholder={examples?.[i] ? `${names[i]} 예: ${examples[i]}` : names[i]} className={cx(tracked ? tone('product', f.id, k, value[c] ?? '') : input)} inputMode="decimal" value={value[c] ?? ''} onChange={(e) => set(c, e.target.value)} /></Fragment>)}
      </div>
      {note && <p className={cx("mt-1 text-xs text-slate-500")} style={{ marginTop: '0.25rem', fontSize: '0.75rem', color: '#66726c' }}>{note}</p>}
    </Row>
  );
}

export type LibraryItem = { id: string; name: string; usedBy: { code: string; name: string }[]; form: CompForm; hints: StatusHint; used_in_trash?: boolean };

type ProductFormProps = { initial: Form; hints: StatusHint; library?: LibraryItem[]; initialTab?: FormTab; startWithUpload?: boolean;
  /** 복사해서 새로 등록할 때 원래 제품 (12/8 채채: 또떡 GF) */
  copiedFrom?: { code: string; name: string } };

function form_header(initial: Form, copied_from?: { code: string; name: string }) {
  if (initial.isNew && copied_from) return { title: `새 제품 등록 · ${copied_from.name} 복사`, back: { href: `/products/${copied_from.code}`, label: copied_from.name } };
  return initial.isNew
    ? { title: '새 제품 등록', back: { href: '/products', label: '제품 목록' } }
    : { title: `${initial.p.name_ko} 수정`, back: { href: `/products/${initial.code}`, label: initial.p.name_ko } };
}

export function ProductForm({ requireWriter = false, ...props }: ProductFormProps & { requireWriter?: boolean }) {
  const { profile, status } = useAccount();
  const [access, set_access] = useState<{ profile: typeof profile; message: string | null }>();
  useEffect(() => {
    if (!requireWriter || status === 'loading') return;
    let active = true;
    account_access_token().then(product_write_access).then((message) => {
      if (active) set_access({ profile, message });
    }).catch(() => {
      if (active) set_access({ profile, message: '제품 저장 권한 확인 실패. 다시 로그인 필요' });
    });
    return () => { active = false; };
  }, [requireWriter, profile, status]);
  if (requireWriter) {
    if (status === 'loading' || !access || access.profile !== profile) return <><PageHeader {...form_header(props.initial, props.copiedFrom)} /><p role="status">제품 저장 권한 확인 중</p></>;
    if (access.message) return <><PageHeader {...form_header(props.initial, props.copiedFrom)} /><p role="status">{access.message}</p></>;
  }
  return <ProductFormFields {...props} />;
}

function ProductFormFields({ initial, hints: initialHints, library = [], initialTab = 'basic', startWithUpload = false, copiedFrom }: ProductFormProps) {
  const header = form_header(initial, copiedFrom);
  const [f, setF] = useState(initial);
  const [hints, setHints] = useState(initialHints);
  const [pick, setPick] = useState('');
  const others = (id: string) => library.find((l) => l.id === id)?.usedBy.filter((u) => u.code !== f.code) ?? [];
  const available = library.filter((l) => !f.comps.some((c) => c.id === l.id));
  const has_whole_percentage = (part: CompForm) => Object.values(part.ingredient_percentages ?? {}).some(entry => entry.basis === '완제품 기준');
  const separate = (l: LibraryItem) => (l.usedBy.length > 0 || l.used_in_trash) && has_whole_percentage(l.form);
  const add_from_library = (id: string) => {
    const l = library.find((x) => x.id === id); if (!l || separate(l)) return;
    setF((x) => ({ ...x, comps: [...x.comps.filter((c) => c.name.trim() || c.amount.trim() || !c.isNew), { ...l.form }] }));
    setHints((h) => ({ ...h, ...l.hints }));
    setPick('');
  };
  const [tab, setTab] = useState<TabKey>(initialTab);
  const [closed, setClosed] = useState<string[]>([]);   // 접은 구성품 (처음엔 모두 펼침)
  const [leave_open, set_leave_open] = useState(false);
  const [upload, setUpload] = useState(startWithUpload);   // 새 등록은 자료 올리기 팝업부터
  const [sources, setSources] = useState<string[]>([]);   // 읽은 자료 이름
  const [baseline, setBaseline] = useState<Form | null>(initial);
  const [errors, setErrors] = useState<FormIssue[]>([]);
  // 12/12: 다른 담당자와 같은 칸을 바꿨을 때 고를 두 길 (최신 값 쓰기 / 내 값으로 저장)
  const [conflict, setConflict] = useState<SaveConflict | null>(null);
  const [duplicate, setDuplicate] = useState<{ code: string; name: string } | null>(null);   // 같은 제품명이 이미 있을 때 그 제품으로 가는 링크
  const [focus_issue, setFocusIssue] = useState<FormIssue | null>(null);
  const go_to_issue = (issue: FormIssue) => {
    if (!issue.tab) return;
    setTab(issue.tab);
    if (issue.component_id) setClosed((current) => current.filter((id) => id !== issue.component_id));
    setFocusIssue({ ...issue });
  };
  useEffect(() => {
    if (!focus_issue) return;
    const { component_id, field } = focus_issue;
    const id = field ? (component_id ? `component-field-${component_id}-${field}` : `product-field-${field}`) : 'product-form-panel';
    const element = document.getElementById(id) ?? document.getElementById('product-form-panel');
    const section = element?.closest('details');
    if (section) section.open = true;
    element?.focus({ preventScroll: true });
    element?.scrollIntoView({ block: 'center' });
  }, [focus_issue]);
  const [pending, start] = useTransition();
  const router = useRouter();
  // 임시 저장은 계정마다 따로. 로그인 확인 중 · 확인 실패엔 null(임시 저장 안 함), 로그인 기능 없는 로컬 시험은 'local', 로그아웃 상태는 'nologin'
  const { user_id: draft_user, status: draft_status } = useAccount();
  const draft_owner = draft_status === 'unconfigured' ? 'local' : draft_status === 'ready' ? draft_user ?? 'nologin' : null;
  const saved_draft = useFormDraft(initial.isNew ? (copiedFrom ? `copy-${copiedFrom.code}` : 'new') : initial.code, draft_owner, initial, f, sources, baseline);
  const saved_at = saved_draft.draft ? new Date(saved_draft.draft.savedAt).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';

  const tracked = useMemo(() => tracked_fields(f), [f]);
  const label_nut_text = tracked.find((t) => t.entity === 'product' && t.def.key === 'label_nutrition')?.value ?? '';
  const empty_by_tab = useMemo(() => {
    const m: Record<TabKey, number> = { basic: 0, comps: 0, nutrition: 0, label: 0, export: 0 };
    for (const t of tracked) {
      const a = f.answers[status_key(t.entity, t.id, t.def.key)];
      if (t.value === '' && a !== 'not_applicable' && !t.def.optional) m[tab_of(t.entity, t.def.key)]++;
    }
    for (const c of f.comps) if (NUTRIENT_KEYS.slice(0, 6).concat('protein_g').some((k) => c.nutrition[k] === '')) m.nutrition++;
    return m;
  }, [tracked, f]);

  const empty_of_comp = (id: string) => tracked.filter((t) => t.entity === 'component' && t.id === id && t.value === '' && !t.def.optional && f.answers[status_key('component', id, t.def.key)] !== 'not_applicable').length;

  const set_p = (k: keyof Form['p'], v: string) => { if (k === 'name_ko') setDuplicate(null); setF((x) => ({ ...x, p: { ...x.p, [k]: v } })); };
  const set_e = (k: keyof Form['exp'], v: string) => setF((x) => ({ ...x, exp: { ...x.exp, [k]: v } }));
  const set_c = (i: number, patch: Partial<CompForm>) => setF((x) => ({ ...x, comps: x.comps.map((c, j) => (j === i ? { ...c, ...patch } : c)) }));
  // 구성품 단위가 처음(불러온 때)과 달라졌는데 영양값이 있으면 기준(100g당 · 100mL당)을 다시 확인해야 한다
  const [orig_unit] = useState<Record<string, 'g' | 'mL'>>(() => Object.fromEntries(initial.comps.map((c) => [c.id, c.unit])));
  const unit_moved = (c: CompForm) => orig_unit[c.id] !== undefined && orig_unit[c.id] !== c.unit;
  // 사람이 직접 친 영양값 표시용 (자료에서 채운 값은 표시하지 않는다)
  const [typed, setTyped] = useState<Record<string, true>>({});
  const set_a = (key: string, a: Answer) => setF((x) => ({ ...x, answers: { ...x.answers, [key]: a } }));

  /** 자료에서 읽은 값을 지금 화면에 채운다 (저장 전). 저장하면 '확인 필요' + 근거 메모 */
  const fill = (changes: Change[], source: string, exclusions: { key: string; reason: string }[] = []) => {
    setF((x) => {
      const y: Form = structuredClone(x);
      apply_all(y, changes, (c) => `AI가 자료에서 읽음 (${c.material_source ?? source}): "${c.evidence ?? ''}"`);
      y.import_exclusions = { ...y.import_exclusions, ...Object.fromEntries(exclusions.map(({ key, reason }) => [key, reason])) };
      return y;
    });
    setSources((s) => [...new Set([...s, ...changes.map((c) => c.material_source ?? source)])]);
  };

  const nutrition_preview = useMemo(() => {
    const N = (v: string) => Number(v.replace(/,/g, ''));
    const items: ProductComponent[] = f.comps.filter((c) => N(c.amount) > 0).map((c, i) => {
      const original = initial.comps.find((item) => item.id === c.id);
      const unchanged = !c.nutrition_replaced && original && original.unit === c.unit && original.nutrition_source.trim() === c.nutrition_source.trim()
        && NUTRIENT_KEYS.every((k) => original.nutrition[k] === c.nutrition[k]);
      const basis = c.unit === 'mL' ? '100mL' : '100g';
      return {
        component: { id: c.id, name: c.name, nutrition_basis: unchanged ? original.stored_nutrition_basis ?? basis : basis, unit_weight_g: c.unit_weight_g ? N(c.unit_weight_g) : null, extra_nutrition: c.extra_nutrition } as ProductComponent['component'],
        nutrition: Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, c.nutrition[k] === '' ? null : N(c.nutrition[k])])) as unknown as Nutrition,
        amount: N(c.amount), unit: c.unit, quantity: N(c.quantity) || 1, sort_order: i,
      };
    });
    const servings = f.p.servings_per_pack ? Number(f.p.servings_per_pack) : null;
    const nutrition = calc_nutrition(items, servings);
    return { ...nutrition, extra: extra_nutrition_totals(items, servings, nutrition.totalWeightG) };
  }, [f.comps, f.p.servings_per_pack, initial.comps]);

  const exportIssues = export_issues(f.exp);
  const amount_warning = content_amount_warning(f);
  const nutrition_issues = new Map(f.comps.map((c) => [c.id, nutrition_value_issues(c)]));
  const has_nutrition_issues = [...nutrition_issues.values()].some((issues) => Object.keys(issues).length > 0);
  const export_issue_count = Object.keys(exportIssues).length;
  const submit = (chosen?: { form: Form; baseline: Form }) => start(async () => {
    setErrors([]); setConflict(null);
    const sf = chosen?.form ?? f, sb = chosen?.baseline ?? baseline;
    if (export_issue_count) { setTab('export'); return; }
    if (has_nutrition_issues) { setTab('nutrition'); return; }
    const validation = form_issues(sf);
    if (validation.length) { setErrors(validation); return; }
    const moved = sf.comps.filter((c) => unit_moved(c) && Object.values(c.nutrition).some(Boolean) && !c.nutrition_source.trim());
    if (moved.length) { setErrors([{ tab: 'nutrition', message: `${moved.map((c) => c.name || '구성품').join(', ')}: 단위가 바뀌어 영양값 기준 재확인 필요. 영양성분 탭에서 값과 영양성분 자료 확인` }]); return; }
    const r = await account_access_token().then((token) => save_product(sf, token, sb)).catch(() => null);
    if (!r) { setErrors([{ message: '저장 결과 확인 실패. 입력값은 유지됨. 제품 목록에서 저장 여부 확인' }]); return; }
    setDuplicate(null);
    if (!r.ok && r.duplicate) { setErrors(r.errors.filter((m) => !m.startsWith('같은 이름의 제품')).map((message) => ({ message }))); setDuplicate(r.duplicate); go_to_issue({ tab: 'basic', field: 'name_ko', message: '' }); return; }
    if (!r.ok) { setErrors(r.errors.map((message) => ({ message }))); setConflict(r.conflict ?? null); return; }
    saved_draft.clear();
    router.push(`/products/${r.code}`);
    router.refresh();
  });

  // 충돌 안내의 두 단추. 안내 뒤에 고친 입력도 살리도록, 누르는 순간의 화면 입력(f)을 최신 저장본과 다시 합친다 (12/12 재검토)
  const choose_conflict = (choice: 'latest' | 'mine') => {
    if (!conflict || !baseline) return;
    // 안내 뒤에 고친 입력 때문에 안내에 없던 칸이 새로 충돌하면 저장하지 않고, 지금 입력과 최신 값을 다시 보여 준 뒤 고르게 한다 (12/12 재검토 2차)
    const changed = conflict_recheck(baseline, f, conflict.latest, conflict.conflicts);
    if (changed) {
      setErrors([
        ...changed.conflict_details.map((detail) => ({ message: `${detail}. 다른 담당자가 같은 항목을 변경함. 입력은 유지됨. 최신 값 확인 필요` })),
        { message: changed.overridable ? '충돌 항목이 달라져 저장하지 않음. 값 확인 후 다시 선택' : '구성품 구성이나 확인하려던 값이 바뀜. 입력 내용 확인 후 최신 제품을 다시 열어 수정' },
      ]);
      setConflict({ latest: conflict.latest, overridable: changed.overridable, conflicts: changed.conflicts });
      return;
    }
    const form = resolve_conflict(baseline, f, conflict.latest, choice, conflict.conflicts);
    if (!form) return;
    const latest = conflict.latest;
    setF(form); setBaseline(latest); setErrors([]); setConflict(null);
    if (choice === 'mine') submit({ form, baseline: latest });
  };

  const tone = (entity: Ent, id: string, k: string, value: string) =>
    `${bare} ${!value.trim() || value === '미확인' ? TONE.empty : f.aiNotes?.[status_key(entity, id, k)] ? TONE.read : TONE.plain}`;
  const set_pack = (i: number, patch: Partial<Form['packaging'][number]>) => setF((y) => ({ ...y, packaging: y.packaging.map((z, j) => (j === i ? { ...z, ...patch } : z)) }));

  return (
    <FormCtx.Provider value={{ f, hints, exportIssues, setA: set_a, setP: set_p, setE: set_e, duplicate }}>
      <PageHeader title={header.title} back={{ ...header.back, onNavigate: (event) => {
        if (pending || saved_draft.dirty) event.preventDefault();
        if (!pending && saved_draft.dirty) set_leave_open(true);
      } }} actions={<button type="button" onClick={() => setUpload(true)} className={cx(ui.btnSecondary)}>자료 올리기</button>} />
      {leave_open && <Modal title="저장하지 않고 나가시겠습니까?" onClose={() => set_leave_open(false)}>
        <p className={cx("text-sm text-slate-700")}>입력 내용은 제품에 저장되지 않음. 임시 저장본은 이 브라우저에서 이어서 사용 가능.</p>
        <div className={cx("mt-5 flex justify-end gap-2")}>
          <button type="button" autoFocus onClick={() => set_leave_open(false)} className={cx(ui.btnSecondary)}>계속 작성</button>
          <button type="button" onClick={() => { set_leave_open(false); router.push(header.back.href); }} className={cx(ui.btnPrimary)}>저장 없이 나가기</button>
        </div>
      </Modal>}
      {copiedFrom && f.isNew && <p style={{ margin: '-0.25rem 0 0.75rem', padding: '0.6rem 0.9rem', borderRadius: '0.5rem', background: '#f0fdf4', border: '1px solid #bbf7d0', fontSize: '0.875rem', color: '#14532d', lineHeight: 1.6 }}>
        {copiedFrom.name}의 구성품, 원재료, 영양성분, 표시 정보, HS를 복사함. 구성품은 {copiedFrom.name}과 함께 쓰는 같은 구성품이라 여기서 고치면 두 제품에 함께 반영됨.<br />
        제품마다 다른 <b>제품명, 영문 제품명, 바코드, 품목보고번호, 내용량, 표시 영양정보, 포장 크기, 라벨 면적, CTN, 팔레트</b>는 비워 둠. 구성품 양과 개수(1인분, 2인분)도 확인 필요. 복사한 값은 저장하면 ‘확인 필요’로 남음.
      </p>}
      {sources.length > 0 && <div className={cx("-mt-2 mb-2 flex flex-wrap items-center gap-2 text-sm text-slate-500")}>
        {sources.length > 0 && <span>읽은 자료 {sources.length}개</span>}
        {sources.map((s) => <span key={s} className={cx("rounded-full bg-slate-100 px-2.5 py-0.5 text-xs text-slate-600")}>{s}</span>)}
      </div>}
      {saved_draft.draft && (
        <div className={cx("mb-3 flex flex-wrap items-center gap-3 rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900")}>
          <span>저장하지 않은 내용 있음 ({saved_at} 임시 저장).</span>
          <button type="button" className={cx(ui.btnSmallPrimary)} onClick={() => {
            // 12/8 통합 검토 3번: 예전 버전이 남긴 초안에는 없는 칸(표시 영양정보 등)이 있어 지금 양식으로 맞춘 뒤 이어 쓴다
            const d = saved_draft.restore();
            const form = d ? upgrade_draft_form(d.form, initial) : null;
            if (!d || !form) { saved_draft.discard(); return; }
            setF(form); setSources(Array.isArray(d.sources) ? d.sources : []); setBaseline(d.baseline ? upgrade_draft_form(d.baseline, initial) : null);
          }}>이어서 쓰기</button>
          <button type="button" className={cx(ui.btnSmallSecondary)} onClick={saved_draft.discard}>지우고 새로 쓰기</button>
        </div>
      )}
      {has_nutrition_issues && tab !== 'nutrition' && (
        <p role="status" className={cx("my-2 text-sm text-rose-700")}>
          영양성분에 비교할 값 있음. <button type="button" className={cx(ui.btnSmallSecondary)} onClick={() => setTab('nutrition')}>오류 확인</button>
        </p>
      )}
      {amount_warning && <p role="status" className={cx("my-2 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800")}>{amount_warning}</p>}
      {upload && <ReadMaterialsModal target={{ form: f }} onPicked={fill} onClose={() => setUpload(false)} onSkip={startWithUpload && sources.length === 0 ? () => setUpload(false) : undefined} />}
      {export_issue_count > 0 && (
        <div className={cx("my-2 flex flex-wrap items-center gap-2 rounded-md bg-rose-50 px-3 py-2 text-sm text-rose-700")}>
          <span role="status">수출·물류 탭에서 수정할 항목 {export_issue_count}개.</span>
          {tab !== 'export' && <button type="button" className={cx(ui.btnSmallSecondary)} onClick={() => setTab('export')}>오류 확인</button>}
        </div>
      )}

      <TabBar className="mt-2" tabs={TABS.map(([k, label]) => ({ key: k, label, count: empty_by_tab[k] > 0 ? `빈 칸 ${empty_by_tab[k]}` : '다 채움' }))} value={tab} onChange={setTab} stack_on_mobile />

      <div id="product-form-panel" tabIndex={-1} className={cx("mt-4 rounded-lg bg-white px-5 py-4 ring-1 ring-slate-200")}>
        {tab === 'basic' && (
          <>
            <div className={cx(G2)}>
              <PText k="name_ko" label="제품명" />
              <PText k="name_en" label="영문 제품명" />
              <Row label="총 내용량" tag={<Tag entity="product" id={f.id} k="net_content_value" value={f.p.net_content_value} />}>
                <div className={cx("flex gap-2")}>
                  <input id="product-field-net_content_value" className={cx(tone('product', f.id, 'net_content_value', f.p.net_content_value))} inputMode="decimal" value={f.p.net_content_value} onChange={(e) => set_p('net_content_value', e.target.value)} />
                  <select className={cx(unit_sel)} value={f.p.net_content_unit} onChange={(e) => set_p('net_content_unit', e.target.value)}>
                    {['g', 'kg', 'mL', 'L'].map((u) => <option key={u}>{u}</option>)}
                  </select>
                </div>
              </Row>
              <PSelect k="storage_condition" label="보관 조건" options={['상온', '냉장', '냉동']} />
              <PSelect k="date_type" label="기한 종류" options={['소비기한', '품질유지기한']} />
              <PText k="date_period" label="기한" />
              <PText k="manufacturer_name" label="완제품 제조원" />
              <PText k="finished_country" label="완제품 제조국" />
              <PText k="food_type_kr" label="완제품 식품유형" />
              <PText k="report_no" label="완제품 품목보고번호" />
            </div>
            <Optional names={['내용량 비고', '1회 제공량', '한 봉 몇 회']}>
              <PText k="net_content_note" label="내용량 비고" />
              <PText k="serving_desc" label="1회 제공량" />
              <PText k="servings_per_pack" label="한 봉 몇 회" />
            </Optional>
          </>
        )}

        {tab === 'comps' && (
          <div>
            <div className={cx("mb-3 flex flex-wrap items-center justify-between gap-3")}>
              <div className={cx("flex flex-wrap items-center gap-2")}>
                <button className={cx(ui.btnSecondary)} onClick={() => { const c = new_comp(); setF((x) => ({ ...x, comps: [...x.comps, c] })); setClosed((s) => s.filter((x) => x !== c.id)); }}>+ 새 구성품</button>
                {available.length > 0 && (
                  <select value={pick} onChange={(e) => add_from_library(e.target.value)} className={cx("rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700")}>
                    <option value="">기존 구성품 불러오기 ▾</option>
                    {available.map((l) => <option key={l.id} value={l.id} disabled={separate(l)}>{l.name}{separate(l) ? ' · 완제품 함량 있음, 새 구성품으로 등록' : l.usedBy.length ? ` (${l.usedBy.map((u) => u.name).join(', ')})` : ''}</option>)}
                  </select>
                )}
              </div>
              {f.comps.length > 1 && (
                <button type="button" className={cx("text-sm font-semibold text-primary")} onClick={() => setClosed(closed.length === f.comps.length ? [] : f.comps.map((c) => c.id))}>
                  {closed.length === f.comps.length ? '모두 펼치기' : '모두 접기'}
                </button>
              )}
            </div>
            <div className={cx("space-y-3")}>
            {f.comps.map((c, i) => {
              const is_open = !closed.includes(c.id);
              const left = empty_of_comp(c.id);
              const ct = (k: string, v: string) => tone('component', c.id, k, v);
              const tag = (k: string, v: string) => <Tag entity="component" id={c.id} k={k} value={v} />;
              return (
              <div key={c.id} className={cx("rounded-md ring-1 ring-slate-200")}>
                <div className={cx(`flex items-center justify-between gap-3 px-4 py-2.5 ${is_open ? 'border-b border-slate-200 bg-slate-50' : ''}`)}>
                  <button type="button" aria-expanded={is_open} onClick={() => setClosed((s) => (is_open ? [...s, c.id] : s.filter((x) => x !== c.id)))} className={cx("flex min-w-0 flex-1 items-center gap-3 text-left text-sm")}>
                    <span className={cx("w-4 flex-none text-base leading-none text-slate-600")}>{is_open ? '▾' : '▸'}</span>
                    <b>{c.name || `구성품 ${i + 1}`}</b>
                    <span className={cx("text-slate-500")}>{c.amount ? `${c.amount} ${c.unit} × ${c.quantity || 1}` : '양 미입력'}</span>
                    {left > 0 ? <span className={cx("text-xs text-amber-700")}>빈 칸 {left}</span> : <span className={cx("text-xs text-slate-400")}>다 채움</span>}
                  </button>
                  {f.comps.length > 1 && <button type="button" className={cx("text-xs text-slate-500 hover:text-rose-600")} onClick={() => setF((x) => ({ ...x, comps: x.comps.filter((_, j) => j !== i) }))}>빼기</button>}
                </div>
                {is_open && (
                <div className={cx("px-4 py-4")}>
                {others(c.id).length > 0 && (
                  <p className={cx("mb-3 text-xs text-amber-700")}>{others(c.id).map((u) => u.name).join(', ')}에서도 사용하는 구성품. 수정하면 함께 바뀜. (양과 봉 수는 제품마다 따로)</p>
                )}
                <div className={cx(G2)}>
                  <Row label="구성품 이름 (필수)"><input id={`component-field-${c.id}-name`} className={cx(c.name.trim() ? input : `${bare} ${TONE.empty}`)} value={c.name} placeholder="예: 조랭이떡" onChange={(e) => set_c(i, { name: e.target.value })} /></Row>
                  <Row label="개당 양 (필수) · 개수">
                    <div className={cx(`flex w-full items-center gap-1 rounded-md border bg-white px-3 py-1.5 text-sm focus-within:border-primary focus-within:ring-1 focus-within:ring-primary ${c.amount.trim() ? 'border-slate-300' : 'border-amber-300 bg-amber-50'}`)}>
                      <input id={`component-field-${c.id}-amount`} className={cx("min-w-0 flex-1 bg-transparent py-0.5 outline-none")} inputMode="decimal" value={c.amount} aria-label="개당 양" onChange={(e) => set_c(i, { amount: e.target.value })} />
                      <select className={cx("flex-none bg-transparent py-0.5 text-slate-600 outline-none")} aria-label="단위" disabled={!c.isNew && others(c.id).length > 0} title={!c.isNew && others(c.id).length > 0 ? "다른 제품에서도 사용하는 구성품: 단위 변경 불가" : undefined} value={c.unit} onChange={(e) => set_c(i, change_component_unit(c, e.target.value as CompForm['unit']))}><option>g</option><option>mL</option></select>
                      <span className={cx("flex-none px-1 text-slate-400")}>×</span>
                      <input id={`component-field-${c.id}-quantity`} className={cx("w-10 flex-none bg-transparent py-0.5 text-right outline-none")} inputMode="numeric" value={c.quantity} aria-label="개수" onChange={(e) => set_c(i, { quantity: e.target.value })} />
                      <span className={cx("flex-none text-slate-500")}>개</span>
                    </div>
                  </Row>
                  <Row label="식품유형" tag={tag('food_type_kr', c.food_type_kr)}><input className={cx(ct('food_type_kr', c.food_type_kr))} value={c.food_type_kr} placeholder="예: 떡류" onChange={(e) => set_c(i, { food_type_kr: e.target.value })} /></Row>
                  <Row label="품목보고번호" tag={tag('report_no', c.report_no)}><input className={cx(ct('report_no', c.report_no))} value={c.report_no} placeholder="예: 2023012345-001" onChange={(e) => set_c(i, { report_no: e.target.value })} /></Row>
                  {unit_moved(c) && <p className={cx("col-span-full rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-800")}>단위가 {orig_unit[c.id]}에서 {c.unit}로 바뀌어 양과 100{c.unit}당 영양값 다시 확인 필요</p>}
                  {c.unit === 'mL' && (
                    <Row label="한 포 실중량 (g)" tag={tag('unit_weight_g', c.unit_weight_g)}><input id={`component-field-${c.id}-unit_weight_g`} className={cx(ct('unit_weight_g', c.unit_weight_g))} inputMode="decimal" value={c.unit_weight_g} onChange={(e) => set_c(i, { unit_weight_g: e.target.value })} /></Row>
                  )}
                  <Row label="원재료 (라벨 순서)" full tag={tag('ingredients', c.ingredients)}>
                    <textarea className={cx(ct('ingredients', c.ingredients))} style={{ height: '8rem', minWidth: 0, resize: 'none' }} value={c.ingredients} placeholder={'한 줄에 하나, 라벨 순서대로\n쌀가루(태국산)\n하위 원료는 대괄호: 설탕 [유기농사탕수수당(아르헨티나산)]\n영문을 같이 쓰려면: 쌀가루(태국산) / Rice flour'} onChange={(e) => set_c(i, { ingredients: e.target.value })} />
                    {(f.isNew || !initial.comps.some(part => part.id === c.id)) && library.some(l => l.id === c.id && separate(l))
                      ? <p role="alert" className={cx('mt-2 text-sm text-amber-900')}>원본 제품에 완제품 기준 함량이 있어 이 구성품을 함께 쓸 수 없습니다. 새 구성품을 추가해 해당 제품 기준으로 입력하고 복사한 구성품을 빼세요.</p>
                      : <IngredientPercentages comp={c} shared={others(c.id).length > 0 || library.some(l => l.id === c.id && l.used_in_trash)} onChange={(ingredient_percentages) => set_c(i, { ingredient_percentages })} />}
                    <AllergenChecks comp={c} onChange={(allergen_checks) => set_c(i, { allergen_checks })} suggest={suggest_allergens} />
                  </Row>
                  <Row label="동물성 원료" tag={tag('animal_ingredient', c.animal_ingredient)}>
                    <div className={cx("space-y-2")}>
                      <select aria-label="동물성 원료 여부" className={cx(ct('animal_ingredient', c.animal_ingredient))} value={c.animal_ingredient} onChange={(e) => set_c(i, { animal_ingredient: e.target.value as CompForm['animal_ingredient'] })}>
                        <option value="미확인">고르기</option><option>없음</option><option>있음</option>
                      </select>
                      {c.animal_ingredient === '있음' && <label className={cx("block text-xs font-medium text-slate-600")}>포함된 동물성 원료
                        <input className={cx(`${input} mt-1`)} value={c.animal_ingredient_detail} placeholder="예: 닭기름, 우유(유청분말)" onChange={(e) => set_c(i, { animal_ingredient_detail: e.target.value })} />
                      </label>}
                    </div>
                  </Row>
                  {is_rice_cake(c.food_type_kr) && (
                    <Row label="공장 증숙 여부" tag={tag('steamed', c.steamed)}>
                      <div>
                        <select className={cx(ct('steamed', c.steamed))} value={c.steamed} onChange={(e) => set_c(i, { steamed: e.target.value as CompForm['steamed'] })}>
                          <option value="미확인">고르기</option><option value="예">예 (공장에서 쪄서 만든 떡)</option><option value="아니오">아니오</option>
                        </select>
                      </div>
                    </Row>
                  )}
                  <Row label="교차접촉 알레르기" tag={tag('cross_contact', c.cross_contact)}>
                    {/* 12/8 채채: 긴 문구가 한 줄 칸에서 잘림 → 여러 줄 칸 */}
                    <textarea aria-label="교차접촉 알레르기" className={cx(ct('cross_contact', c.cross_contact))} style={{ height: '4.5rem', minWidth: 0, resize: 'vertical' }} value={c.cross_contact} placeholder="예: 같은 시설에서 대두, 밀 사용" onChange={(e) => set_c(i, { cross_contact: e.target.value })} />
                    {/^(?:공급사|공급처|제조사)\s*미확인$/.test(c.cross_contact.trim()) && <p className={cx("mt-1 text-xs text-amber-800")}>공급사 답변 필요. 교차접촉이 없다는 뜻이 아님.</p>}
                  </Row>
                </div>
                <Optional names={['구성품 제조원', '라벨에 제조원 표시']}>
                  <Row label="구성품 제조원"><input className={cx(input)} value={c.manufacturer_name} onChange={(e) => set_c(i, { manufacturer_name: e.target.value })} /></Row>
                  <Row label="라벨에 제조원 표시">
                    <select className={cx(input)} value={c.manufacturer_public} onChange={(e) => set_c(i, { manufacturer_public: e.target.value as CompForm['manufacturer_public'] })}>
                      <option value="">모름</option><option value="yes">표시함</option><option value="no">표시 안 함 (내부만)</option>
                    </select>
                  </Row>
                </Optional>
                </div>
                )}
              </div>
              );
            })}
            </div>
          </div>
        )}

        {tab === 'nutrition' && (
          <div>
            {f.comps.some(unit_moved) && <p className={cx("mb-3 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-800")}>단위가 바뀐 구성품({f.comps.filter(unit_moved).map((c) => c.name || '구성품').join(', ')})영양값을 새 기준으로 입력하거나 비워 둠.</p>}
            <div className={cx("mb-4 max-w-xl")}>
              <Row label="표시 기준" tag={<Tag entity="product" id={f.id} k="label_nutrition" value={label_nut_text} />}>
                <input id="product-field-label_nutrition" className={cx(tone('product', f.id, 'label_nutrition', label_nut_text))} value={f.label_nut.basis} placeholder="예: 1컵(110g)당, 최종 포장 영양정보 기준"
                  onChange={(e) => setF((y) => ({ ...y, label_nut: { ...y.label_nut, basis: e.target.value } }))} />
              </Row>
            </div>
            <div className={cx("overflow-x-auto")}>
              <table className={cx("w-full min-w-[640px] text-sm")}>
                <thead>
                  <tr className={cx("text-left text-slate-500")}>
                    <th className={cx("py-2 pr-3 font-medium")}>성분</th>
                    {f.comps.map((c) => <th key={c.id} className={cx("px-2 py-2 font-medium")}>{c.name || '구성품'} <span className={cx("font-normal")}>({c.unit === 'mL' ? '100mL' : '100g'}당)</span></th>)}
                    <th className={cx("whitespace-nowrap px-2 py-2 font-medium text-primary")}>구성품 합산</th>
                    <th className={cx("whitespace-nowrap px-2 py-2 font-medium")}>포장 표시값 <span className={cx("font-normal")}>({f.label_nut.basis.trim() || '기준 입력'})</span></th>
                  </tr>
                </thead>
                <tbody>
                  {NUTRIENT_KEYS.map((k) => (
                    <tr key={k} className={cx("border-t border-slate-100")}>
                      <td className={cx("whitespace-nowrap py-1.5 pr-3 text-slate-600")}>{NUT_LABEL[k]}</td>
                      {f.comps.map((c, i) => (
                        <td key={c.id} className={cx("px-2 py-1.5")}>
                          <div className={cx("relative")}>
                            <input aria-invalid={Boolean(nutrition_issues.get(c.id)?.[k])} className={cx(`${c.nutrition[k] === '' || unit_moved(c) ? `${bare} ${TONE.empty}` : input} py-1.5 pr-16`)} inputMode="decimal" value={c.nutrition[k]} onChange={(e) => { setTyped((x) => ({ ...x, [`${c.id}:${k}`]: true })); set_c(i, { nutrition: { ...c.nutrition, [k]: e.target.value } }); }} />
                            {typed[`${c.id}:${k}`] && c.nutrition[k] !== '' && <span className={cx("pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-slate-400")}>직접 입력</span>}
                          </div>
                          {nutrition_issues.get(c.id)?.[k] && <p className={cx("mt-1 text-xs text-rose-700")}>{nutrition_issues.get(c.id)?.[k]}</p>}
                        </td>
                      ))}
                      <td className={cx("px-2 py-1.5 font-semibold")}>{nutrition_preview.total[k] == null ? '—' : Math.round(nutrition_preview.total[k]! * 100) / 100}</td>
                      <td className={cx("px-2 py-1.5")}>
                        <input aria-label={`포장 표시값 ${LABEL_NUT_NAMES[k][0]}`} className={cx(`${f.label_nut.values[k] === '' ? `${bare} ${TONE.empty}` : input} py-1.5`)} inputMode="decimal" value={f.label_nut.values[k]}
                          onChange={(e) => setF((y) => ({ ...y, label_nut: { ...y.label_nut, values: { ...y.label_nut.values, [k]: e.target.value } } }))} />
                      </td>
                    </tr>
                  ))}
                  <tr className={cx("border-t border-slate-200")}>
                    <td className={cx("py-3 pr-3 align-top text-slate-600")}>영양성분 자료</td>
                    {f.comps.map((c, i) => (
                      <td key={c.id} className={cx("px-2 py-3 align-top")}>
                        <input className={cx(`${tone('component', c.id, 'nutrition_source', c.nutrition_source)} py-1.5`)} value={c.nutrition_source} placeholder={`예: 성적서 번호, 날짜 (100${c.unit}당)`} onChange={(e) => set_c(i, { nutrition_source: e.target.value })} />
                        <div className={cx("mt-1")}><Tag entity="component" id={c.id} k="nutrition_source" value={c.nutrition_source} /></div>
                        {!c.nutrition_replaced && c.stored_nutrition_basis && c.stored_nutrition_basis !== `100${c.unit}` && <button type="button" className={cx(ui.btnSmallSecondary)} onClick={() => set_c(i, start_new_nutrition(c))}>이전 기준을 비우고 100{c.unit}당으로 입력</button>}
                        {unit_moved(c) && <p className={cx("mt-1 rounded-md border border-amber-300 bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-800")}>단위가 {orig_unit[c.id]}에서 {c.unit}로 변경됨. 100{c.unit}당 값 확인 후 자료 입력.</p>}
                      </td>
                    ))}
                    <td />
                    <td />
                  </tr>
                </tbody>
              </table>
            </div>
            {nutrition_preview.heldReasons.length > 0 && <p className={cx("mt-3 text-xs text-amber-700")}>100g당 값 보류: {nutrition_preview.heldReasons.join(' / ')}</p>}
            <section className={cx("mt-5 space-y-3")} aria-label="추가 영양성분">
              <h3 className={cx("font-semibold")}>추가 영양성분</h3>
              {f.comps.map((component, i) => (
                <fieldset key={component.id} className={cx("space-y-2 rounded-md border border-slate-200 p-3")}>
                  <legend className={cx("px-1 text-sm font-medium")}>{component.name || `구성품 ${i + 1}`}</legend>
                  {/* 12/8 채채: 성분마다 칸이 두 줄로 섞여 어디까지가 한 성분인지 안 보임 → 한 성분 = 한 줄(성분 · 수치 · 단위 · 기준 · 출처 · 삭제), 줄마다 구분선 */}
                  {(component.extra_nutrition?.length ?? 0) > 0 && <div style={EXTRA_ROW_STYLE} aria-hidden="true">
                    {['성분', '수치', '단위', '기준', '출처', ''].map((h, k) => <span key={k} style={{ fontSize: '0.75rem', color: '#64748b' }}>{h}</span>)}
                  </div>}
                  {(component.extra_nutrition ?? []).map((row, index) => {
                    const update = (patch: Partial<ExtraNutrient>) => set_c(i, {
                      extra_nutrition: component.extra_nutrition!.map((item, position) => position === index ? { ...item, ...patch } : item),
                    });
                    return <div key={index} style={{ ...EXTRA_ROW_STYLE, borderTop: '1px solid #e2e8f0', paddingTop: '0.5rem' }}>
                      <input className={cx(input)} aria-label="추가 성분명" placeholder="예: 칼슘" value={row.name} maxLength={60} onChange={(event) => update({ name: event.target.value })} />
                      <input className={cx(input)} aria-label="추가 성분 수치" placeholder="수치" type="number" min="0" step="any" value={row.value ?? ''} onChange={(event) => update({ value: event.target.value === '' ? null : event.target.valueAsNumber })} />
                      <select className={cx(input)} aria-label="추가 성분 단위" value={row.unit} onChange={(event) => update({ unit: event.target.value as ExtraNutrient['unit'] })}>
                        <option>g</option><option>mg</option><option>µg</option>
                      </select>
                      <select className={cx(input)} aria-label="추가 성분 자료 기준" value={row.basis} onChange={(event) => update({ basis: event.target.value as ExtraNutrient['basis'] })}>
                        <option value="100g">100g당</option><option value="100mL">100mL당</option>
                      </select>
                      <input className={cx(input)} aria-label="추가 성분 출처" placeholder="성적서명 또는 근거 자료" maxLength={240} value={row.source} onChange={(event) => update({ source: event.target.value })} />
                      <button type="button" className={cx(ui.btnSmallSecondary)} aria-label={`${row.name || '추가 성분'} 삭제`} onClick={() => set_c(i, { extra_nutrition: component.extra_nutrition!.filter((_, position) => position !== index) })}>삭제</button>
                    </div>;
                  })}
                  <div className={cx("flex flex-wrap gap-2")}>
                    <button type="button" className={cx(ui.btnSmallSecondary)} disabled={(component.extra_nutrition?.length ?? 0) >= 50}
                      onClick={() => set_c(i, { extra_nutrition: [...(component.extra_nutrition ?? []), { name: '', value: null, unit: 'mg', basis: `100${component.unit}`, source: '' }] })}>성분 추가</button>
                  </div>
                </fieldset>
              ))}
              {nutrition_preview.extra.map((row) => <div key={row.name} className={cx("text-sm")}>{row.name} · 제품 전체 {row.total == null ? `합산 보류 (${row.held})` : `${row.total} ${row.unit}`}</div>)}
            </section>
          </div>
        )}

        {tab === 'label' && (
          <>
            <div className={cx(G2)}>
              <PText k="gtin" label="바코드" />
              <Row label="할랄 인증" tag={<Tag entity="product" id={f.id} k="halal" value={f.p.halal} />}>
                <select className={cx(tone('product', f.id, 'halal', f.p.halal))} value={f.p.halal} onChange={(e) => set_p('halal', e.target.value)}>
                  <option value="미확인">고르기</option><option>없음</option><option>있음</option>
                </select>
              </Row>
              {/* 12/9 채채: 왼쪽에 보관 방법·포장 크기·라벨 면적을 쌓고, 오른쪽 조리방법은 길게 */}
              <div className={cx("grid")} style={{ alignContent: 'start', rowGap: '2.25rem' }}>
                <PText k="storage_text" label="보관 방법" area />
                <Multi label="포장 크기 (mm)" k="pack_size" cols={['pack_w_mm', 'pack_d_mm', 'pack_h_mm']} names={['가로', '세로', '높이']} value={f.p} set={(c, v) => set_p(c as keyof Form['p'], v)} />
                <Multi label="라벨 부착 면적 (mm)" k="label_size" cols={['label_w_mm', 'label_h_mm']} names={['가로', '세로']} examples={['100', '60']} value={f.p} set={(c, v) => set_p(c as keyof Form['p'], v)} />
              </div>
              <PText k="cooking_en" label="조리방법" area />
              <PText k="caution_en" label="주의 문구" area full />
              <div className={cx("lg:col-span-2")}>
                <div className={cx("mb-1 flex items-center gap-2 text-sm font-medium text-slate-700")}>포장 재질
                  <Tag entity="product" id={f.id} k="packaging" value={tracked.find((field) => field.def.key === 'packaging')?.value ?? ''} />
                </div>
                {f.packaging.map((x, i) => (
                  <div key={i} className={cx("mb-2 grid grid-cols-[1fr_1fr_10rem_auto] gap-2")}>
                    <input className={cx(input)} placeholder="부위 (예: 용기)" value={x.part} onChange={(e) => set_pack(i, { part: e.target.value })} />
                    <input className={cx(input)} placeholder="재질 (예: PP)" value={x.material} onChange={(e) => set_pack(i, { material: e.target.value })} />
                    <select className={cx(input)} value={x.separable} onChange={(e) => set_pack(i, { separable: e.target.value as '' })}>
                      <option value="">개봉 시 분리</option><option>분리됨</option><option>붙어 있음</option>
                    </select>
                    <button className={cx("px-2 text-sm text-slate-400 hover:text-rose-600")} onClick={() => setF((y) => ({ ...y, packaging: y.packaging.filter((_, j) => j !== i) }))}>빼기</button>
                  </div>
                ))}
                <button className={cx("text-sm text-primary")} onClick={() => setF((y) => ({ ...y, packaging: [...y.packaging, { part: '', material: '', separable: '' }] }))}>+ 부위 추가</button>
              </div>
            </div>
            <Optional names={['강조 표시', '외박스 라벨 면적', `기존 라벨 문구 ${f.labels.length}개`]}>
              <PText k="claims" label="강조 표시 · 인증 마크" />
              <Multi label="외박스 라벨 면적 (mm)" k="outer_label_size" cols={['outer_label_w_mm', 'outer_label_h_mm']} names={['가로', '세로']} value={f.p} set={(c, v) => set_p(c as keyof Form['p'], v)} tracked={false} />
              <div className={cx("lg:col-span-2")}>
                <div className={cx("mb-1 text-sm font-medium text-slate-700")}>기존 라벨 문구</div>
                {f.labels.map((x, i) => {
                  const set_l = (patch: Partial<Form['labels'][number]>) => setF((y) => ({ ...y, labels: y.labels.map((z, j) => (j === i ? { ...z, ...patch } : z)) }));
                  return (
                    <div key={i} className={cx("mb-2 grid grid-cols-[7rem_7rem_9rem_1fr_9rem_auto] gap-2")}>
                      <input className={cx(input)} placeholder="언어 (예: 영어)" value={x.language} onChange={(e) => set_l({ language: e.target.value })} />
                      <select className={cx(input)} value={x.pack_level} onChange={(e) => set_l({ pack_level: e.target.value as LabelPackLevel })}>
                        {Object.entries(LABEL_PACK_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                      </select>
                      <select className={cx(input)} value={x.item_key} onChange={(e) => set_l({ item_key: e.target.value as LabelItemKey })}>
                        {Object.entries(LABEL_ITEMS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                      </select>
                      <textarea className={cx(input)} style={{ height: '6rem', minWidth: 0, resize: 'none' }} placeholder="라벨 원문" value={x.text} onChange={(e) => set_l({ text: e.target.value })} />
                      <input className={cx(input)} placeholder="출처 (예: 테스트용 영문 라벨)" value={x.source} onChange={(e) => set_l({ source: e.target.value })} />
                      <button className={cx("px-2 text-sm text-slate-400 hover:text-rose-600")} onClick={() => setF((y) => ({ ...y, labels: y.labels.filter((_, j) => j !== i) }))}>빼기</button>
                    </div>
                  );
                })}
                <button className={cx("text-sm text-primary")} onClick={() => setF((y) => ({ ...y, labels: [...y.labels, { language: y.labels.at(-1)?.language ?? '영어', pack_level: 'unit', item_key: 'product_name', text: '', source: y.labels.at(-1)?.source ?? '' }] }))}>+ 문구 추가</button>
              </div>
            </Optional>
          </>
        )}

        {tab === 'export' && (
          <>
            <div className={cx(G2)}>
              <Row label="HS 6자리" invalidKeys={['hs6']} tag={<Tag entity="product" id={f.id} k="hs6" value={f.exp.hs6} />}>
                <input {...export_input_error(exportIssues, 'hs6')} className={cx(tone('product', f.id, 'hs6', f.exp.hs6))} inputMode="numeric" value={f.exp.hs6} placeholder="예: 190190" onChange={(e) => set_e('hs6', e.target.value)} />
              </Row>
              <Row label="HSK 10자리" invalidKeys={['hsk10']} tag={<Tag entity="product" id={f.id} k="hsk10" value={f.exp.hsk10} />}>
                <input {...export_input_error(exportIssues, 'hsk10')} className={cx(tone('product', f.id, 'hsk10', f.exp.hsk10))} inputMode="numeric" value={f.exp.hsk10} placeholder="예: 1902.30-1000" onChange={(e) => set_e('hsk10', e.target.value)} />
              </Row>
              {/* 12/8 채채: 단가 · 통화는 CI · PL에 제품 관리 값이 들어가지 않아 입력 칸을 뺐다 (DB 칸 · 기존 값은 그대로 둠) */}
              <ENum k="units_per_ctn" label="입수 (1 CTN)" unit="개" />
              <ENum k="unit_gross_g" label="1개당 총중량" unit="g" />
              <ENum k="ctn_net_kg" label="CTN 순중량" unit="kg" />
              <ENum k="ctn_gross_kg" label="CTN 총중량" unit="kg" />
              <Multi label="CTN 크기 (cm)" k="ctn_size" cols={['ctn_l_cm', 'ctn_w_cm', 'ctn_h_cm']} names={['가로', '세로', '높이']} value={f.exp} set={(c, v) => set_e(c as keyof Form['exp'], v)} />
            </div>
            <Optional names={['팔레트 적재', '팔레트 크기와 단수', '팔레트 자체 무게']}>
              <ENum k="pallet_ctn_count" label="팔레트 적재" unit="상자" />
              <ENum k="pallet_kg" label="팔레트 자체 무게" unit="kg" />
              <Multi label="팔레트 자체 크기 (cm) · 단" k="pallet" cols={['pallet_l_cm', 'pallet_w_cm', 'pallet_h_cm', 'pallet_layers']} names={['가로', '세로', '높이', '단수']} value={f.exp} set={(c, v) => set_e(c as keyof Form['exp'], v)} sep="·" tracked={false} />
            </Optional>
          </>
        )}
      </div>

      {errors.length > 0 && (
        <ul className={cx("mt-4 rounded-md bg-rose-50 px-4 py-3 text-sm text-rose-700")}>{errors.map((issue) => (
          <li key={`${issue.component_id ?? ''}:${issue.message}`}>{issue.tab
            ? <button type="button" className={cx("w-full py-1 text-left underline")} onClick={() => go_to_issue(issue)}>{issue.message} · 입력칸으로 이동</button>
            : issue.message}</li>
        ))}</ul>
      )}
      {conflict?.overridable && (
        <div className={cx("mt-2 flex items-center justify-end gap-2")}>
          <button type="button" disabled={pending} className={cx("rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm disabled:opacity-60")}
            onClick={() => choose_conflict('latest')}>최신 값 쓰기</button>
          <button type="button" disabled={pending} className={cx("rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm disabled:opacity-60")}
            onClick={() => choose_conflict('mine')}>내 값으로 저장</button>
        </div>
      )}
      <div className={cx("mt-4 flex items-center justify-end gap-3")}>
        <span className={cx("text-xs text-slate-500")}>필수 항목 확인 후 저장</span>
        <button onClick={() => submit()} disabled={pending} className={cx("rounded-md bg-primary px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-60")}>
          {pending ? '저장 중…' : '저장하고 상세 보기'}
        </button>
      </div>
    </FormCtx.Provider>
  );
}
