'use client';
// 여러 파일 올리기 (Claude, 12/1): 파일마다 가린 결과를 한 줄씩 목록으로 보여 준다.
// 코드가 흔적을 찾은 파일은 자동으로 펼쳐 지우게 하고, 문제 없는 파일도 눌러서 가린 글 전체를 볼 수 있다. (파일 하나 · 메일 · 메모는 read_flow.tsx)
import { useEffect, useRef, useState, useTransition } from 'react';
import { cx, ui } from '@/components/ui';
import { prepare_material, read_material } from '@/features/products/save';
import type { Change } from '@/features/products/change';
import { amount_from_text } from '@/features/products/apply_changes';
import { nutrition_basis_units } from '@/features/products/form';
import { import_exclusions, import_value_issue, validate_import_selection, type ImportExclusion } from '@/features/products/import_validation';
import type { ProductForm } from '@/features/products/form';
import { comparable_change_value, CONFLICT_HOLD, enforce_product_name, FLAVOR_HOLD, find_holds, NAME_HOLD, PENDING_HOLD, COND_HOLD, SRC_HOLD, UNIT_HOLD } from '@/features/products/holds';
import { split_by_product } from '@/features/products/product_split';
import { MAX_UPLOAD_BYTES, READ_FAILED, TOO_BIG } from './upload_limits';
import styles from './batch_flow.module.css';

type Target = { form: ProductForm };
type Item = {
  name: string; original: string; clean: string; masks: Record<string, string>; removed: string[]; manual: string[]; warnings: string[];
  open: boolean; state: 'prep' | 'ready' | 'failed'; result?: { changes: Change[]; warnings: string[]; excluded_reason?: string }; picked: string[]; hold: Record<string, string>;
};
const ANSWER_LABEL: Record<string, string> = {
  asking_supplier: '제조사에 확인 중', undecided: '아직 정하지 않음', not_applicable: '해당 없음', unknown: '모름', confirm: '지금 값이 맞음',
};

/** 같은 구성품의 영양성분 자료 줄(예: '… (100mL당)')에 적힌 기준 */
function infer_basis(item: Item, change: Change) {
  const id = change.key.split(':')[1];
  const source = item.result?.changes.find((c) => c.key === `component:${id}:nutrition_source`);
  const bases = nutrition_basis_units(`${source?.value ?? ''} ${change.value ?? ''} ${change.evidence ?? ''}`);
  for (const unit of change.material_nutrition_bases ?? []) bases.add(unit);
  return bases;
}

const nutrition_component = (key: string) => /^component:([^:]+):nutrition(?:\.|_source$)/.exec(key)?.[1];

/** 같은 구성품의 '양' 값에서 이번에 바뀔 단위 (g | mL) */
function new_unit(items: { result?: { changes: Change[] }; picked?: string[] }[], key: string): 'g' | 'mL' | null {
  const id = key.split(':')[1]; const amount = `component:${id}:amount`;
  const unit = (c: Change) => (c.value ? amount_from_text(c.value).unit : null);
  // 충돌 화면에서 고른(체크된) 구성품 양이 있으면 그 단위, 없으면 읽은 첫 값의 단위
  for (const it of items) for (const c of it.result?.changes ?? []) if (c.key === amount && it.picked?.includes(c.key) && unit(c)) return unit(c)!;
  return null;
}

/** 다음 [직접 가림N] 표식: 이미 쓴 번호(masks · 글 속)의 최댓값 + 1. 하나를 풀고 다시 가려도 번호가 겹치지 않는다 (12/2 리뷰) */
export function next_manual_token(masks: Record<string, string>, text: string): string {
  const nums = [...Object.keys(masks), ...(text.match(/\[직접 가림\d+\]/g) ?? [])].map((t) => Number(t.match(/직접 가림(\d+)/)?.[1] ?? 0));
  return `[직접 가림${Math.max(0, ...nums) + 1}]`;
}

export function BatchFlow({ target, files, applyLabel, onPicked, onFinish, onBack, onExpanded }: {
  target: Target; files: File[]; applyLabel: (n: number) => string;
  onPicked: (changes: Change[], source: string, exclusions?: ImportExclusion[]) => Promise<void> | void; onFinish: () => void; onBack: () => void;
  onExpanded: (expanded: boolean) => void;
}) {
  const [items, setItems] = useState<Item[]>(() => files.map((f) => ({ name: f.name, original: '', clean: '', masks: {}, removed: [], manual: [], warnings: [], open: false, state: 'prep', picked: [], hold: {} })));
  const [phase, setPhase] = useState<'review' | 'results'>('review');
  const [notice, setNotice] = useState<string[]>([]);
  const [before_split, setBeforeSplit] = useState<Item[] | null>(null);
  const [active_file, setActiveFile] = useState<number | null>(null);
  const [only_issues, setOnlyIssues] = useState(false);
  const show_file = (index: number | null, issues = false) => { setActiveFile(index); setOnlyIssues(issues); onExpanded(index !== null); };
  const [pending, start] = useTransition();
  const areas = useRef<Record<number, HTMLTextAreaElement | null>>({});
  // 같은 이름 파일이 여러 개면 '(2번째)'를 붙여 구분한다. 내부에서는 이름이 아니라 순서로만 다룬다
  const shown_name = (xs: { name: string }[], i: number) => (xs.filter((x) => x.name === xs[i].name).length > 1 ? `${xs[i].name} (${xs.slice(0, i + 1).filter((x) => x.name === xs[i].name).length}번째)` : xs[i].name);
  const enforce_name = enforce_product_name<Item>;
  const patch = (i: number, p: Partial<Item>) => setItems((xs) => { const ys = xs.map((x, j) => (j === i ? { ...x, ...p } : x)); return p.picked ? enforce_name(ys) : ys; });

  // 파일을 하나씩 코드로 가린다 (AI는 아직 안 부름)
  useEffect(() => {
    let stop = false;
    (async () => {
      for (let i = 0; i < files.length; i++) {
        if (files[i].size > MAX_UPLOAD_BYTES) { patch(i, { warnings: [TOO_BIG], state: 'failed', open: true }); continue; }
        const fd = new FormData(); fd.append('text', ''); fd.append('file', files[i]);
        let r: Awaited<ReturnType<typeof prepare_material>>;
        try { r = await prepare_material(fd); } catch { if (!stop) patch(i, { warnings: [READ_FAILED], state: 'failed', open: true }); continue; }
        if (stop) return;
        patch(i, { original: r.original, clean: r.clean, masks: r.masks, removed: r.removed, warnings: r.warnings, state: r.clean ? 'ready' : 'failed', open: !r.clean || r.warnings.length > 0 });
      }
    })();
    return () => { stop = true; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const mask_selection = (i: number) => {
    const el = areas.current[i]; const it = items[i]; if (!el || !it) return;
    const v = el.value; const [a, b] = [el.selectionStart, el.selectionEnd];
    const text = v.slice(a, b).trim();
    if (!text) { patch(i, { warnings: ['오른쪽 글에서 가릴 부분을 끌어서 먼저 골라 주세요.'] }); return; }
    const token = next_manual_token(it.masks, it.clean);
    patch(i, { clean: v.slice(0, a) + v.slice(a, b).replace(text, token) + v.slice(b), masks: { ...it.masks, [token]: text }, manual: [...it.manual, token], warnings: [], result: undefined });
  };
  const unmask = (i: number, token: string) => {
    const it = items[i]; if (!it) return;
    const m = { ...it.masks }; const original = m[token] ?? ''; delete m[token];
    patch(i, { clean: it.clean.replace(token, original), masks: m, manual: it.manual.filter((t) => t !== token), result: undefined });
  };

  const sendable = items.filter((it) => it.state === 'ready' && it.clean.trim());
  const send = () => start(async () => {
    // 한 파일에 제품이 둘 이상(제품명 줄이 여러 개)이면 제품별 조각으로 나눠 각각 읽는다. 돌아가기 누르면 원래 파일 목록으로 복원한다
    const work: { base: Item; name: string; clean: string; skip: boolean }[] = [];
    for (const it of items) {
      if (it.state !== 'ready' || !it.clean.trim()) { work.push({ base: it, name: it.name, clean: it.clean, skip: true }); continue; }
      const segs = split_by_product(it.clean);
      if (segs.length >= 2) segs.forEach((sg) => work.push({ base: it, name: `${it.name} · ${sg.product}`, clean: sg.text, skip: false }));
      else work.push({ base: it, name: it.name, clean: it.clean, skip: false });
    }
    const got: { i: number; changes: Change[]; warnings: string[]; others: string[]; excluded_reason?: string }[] = [];
    for (let i = 0; i < work.length; i++) {
      if (work[i].skip) continue;
      let r: Awaited<ReturnType<typeof read_material>>;
      try { r = await read_material(target, work[i].clean, work[i].base.masks, work[i].base.name); } catch { setNotice([READ_FAILED]); return; }
      got.push({ i, changes: r.changes.map((change) => ({ ...change, material_source: work[i].name, material_group: i })), warnings: r.warnings, others: r.other_products ?? [], excluded_reason: r.excluded_reason });
    }
    // 다른 제품 자료 · 구성품 단위가 바뀌는 영양값 · 앞 파일과 같은 칸은 미리 체크하지 않는다
    const holds = find_holds(got.map((g) => ({ changes: g.changes, others: g.others })));
    setBeforeSplit(items);
    const next = work.map((w) => ({ ...w.base, name: w.name, clean: w.clean, result: undefined as Item['result'], picked: [] as string[], hold: {} as Record<string, string> }));
    got.forEach((g, n) => { next[g.i] = { ...next[g.i], result: { changes: g.changes, warnings: g.warnings, excluded_reason: g.excluded_reason }, hold: holds[n], picked: g.changes.filter((c) => !holds[n][c.key]).map((c) => c.key) }; });
    // 같은 칸에 값이 서로 다른 파일이 둘 이상이면 어느 쪽도 미리 체크하지 않고, 위쪽 '충돌' 안내에서 고르게 한다
    const vals = new Map<string, Set<string>>(); const cnt = new Map<string, number>();
    next.forEach((it) => it.result?.changes.forEach((c) => { vals.set(c.key, (vals.get(c.key) ?? new Set()).add(comparable_change_value(c))); cnt.set(c.key, (cnt.get(c.key) ?? 0) + 1); }));
    next.forEach((it) => { if (!it.result) return; const bad = it.result.changes.filter((c) => (cnt.get(c.key) ?? 0) > 1 && (vals.get(c.key)?.size ?? 0) > 1).map((c) => c.key); it.picked = it.picked.filter((k) => !bad.includes(k)); bad.forEach((k) => { if (it.hold[k] !== UNIT_HOLD && it.hold[k] !== SRC_HOLD) it.hold = { ...it.hold, [k]: CONFLICT_HOLD }; }); });
    // 파일마다 제품 이름이 다르면(2개 이상) 어느 제품인지 고를 때까지 그 파일들의 값은 모두 체크하지 않는다
    const names = new Set(next.flatMap((it) => it.result?.changes.filter((c) => /:name_ko$/.test(c.key)).map((c) => String(c.value ?? '').replace(/\s+/g, '')) ?? []));
    if (names.size >= 2) next.forEach((it) => { if (it.result?.changes.some((c) => /:name_ko$/.test(c.key))) { it.picked = []; it.hold = Object.fromEntries(it.result.changes.map((c) => [c.key, PENDING_HOLD])); } });
    const fixed = enforce_name(next);
    setItems(fixed);
    const ok = fixed.some((it) => it.result && (it.result.excluded_reason || it.result.changes.length > 0 || !it.result.warnings.length));
    if (!ok) { setNotice([...new Set(fixed.flatMap((it) => it.result?.warnings ?? []))]); return; }   // AI를 못 불렀으면(키 없음 · 차단) 안내만 보여 준다
    setNotice([]); setPhase('results');
  });

  if (phase === 'results') {
    const shown = items.filter((it) => it.result);
    const { accepted, blocked } = validate_import_selection(target.form, items.map((it) => it.result?.changes.filter((c) => it.picked.includes(c.key)) ?? []));
    const total = accepted.reduce((n, changes) => n + changes.length, 0);
    // 같은 칸이 여러 파일에 있는 경우: 어느 칸이 어느 파일에 있는지, 값이 서로 다른지 알려 준다
    const by_key = new Map<string, { label: string; scope: string; files: { idx: number; name: string; value: string; comparable: string }[] }>();
    // 제품명이 달라 빠진 파일은 제품명 칸만 비교한다 (그 파일의 다른 값은 충돌로 보지 않는다)
    shown.forEach((it) => it.result!.changes.filter((c) => /:name_ko$/.test(c.key) || !Object.values(it.hold).some((v) => v === NAME_HOLD || v === FLAVOR_HOLD)).forEach((c) => {
      const e = by_key.get(c.key) ?? { label: c.label, scope: c.scope, files: [] };
      e.files.push({ idx: items.indexOf(it), name: shown_name(items, items.indexOf(it)), value: String(c.value ?? c.answer ?? ''), comparable: comparable_change_value(c) }); by_key.set(c.key, e);
    }));
    const dups = [...by_key.entries()].filter(([, e]) => e.files.length > 1).map(([key, e]) => ({ key, ...e, differ: new Set(e.files.map((f) => f.comparable)).size > 1 }));
    // 같은 칸에 서로 다른 값이 골라졌으면 적용 전에 하나를 고른다.
    const groups = (() => {
      const m = new Map<string, { name: string; idx: number[] }>();
      shown.forEach((it) => { const c = it.result!.changes.find((x) => /:name_ko$/.test(x.key)); if (!c) return; const k = String(c.value ?? '').replace(/\s+/g, ''); const g = m.get(k) ?? { name: String(c.value ?? ''), idx: [] }; g.idx.push(items.indexOf(it)); m.set(k, g); });
      return [...m.values()];
    })();
    const name_key = (it: Item) => it.result?.changes.find((x) => /:name_ko$/.test(x.key))?.key;
    const picked_group = groups.findIndex((g) => g.idx.some((j) => { const k = name_key(items[j]); return !!k && items[j].picked.includes(k); }));
    const pick_group = (gi: number) => setItems((cur) => enforce_name(cur.map((it, j) => { const k = name_key(it); if (!k) return it; return groups[gi].idx.includes(j) ? { ...it, picked: [...new Set([...it.picked, k])] } : { ...it, picked: it.picked.filter((x) => x !== k) }; })));
    const need_product = groups.length >= 2 && picked_group < 0;
    const conflicts = need_product ? [] : dups.filter((d) => d.differ && !/:name_ko$/.test(d.key) && !shown.some((it) => it.hold[d.key] === UNIT_HOLD || it.hold[d.key] === SRC_HOLD));   // 단위가 바뀐 구성품의 영양값 · 출처는 충돌 화면에서 고르지 못하게 한다 (기준 선택으로만)
    const packaging_keys = new Set(['units_per_ctn', 'unit_gross_g', 'ctn_net_kg', 'ctn_gross_kg', 'ctn_size', 'pallet_ctn_count']);
    const packaging = conflicts.filter((d) => packaging_keys.has(d.key.split(':').at(-1) ?? ''));
    const packaging_files = [...new Set(packaging.flatMap((d) => d.files.map((f) => f.idx)))];
    const pick_packaging = (file: number) => setItems((cur) => enforce_name(cur.map((it, j) => {
      const is_packaging = (key: string) => packaging_keys.has(key.split(':').at(-1) ?? '');
      return { ...it, picked: [...it.picked.filter((key) => !is_packaging(key)),
        ...(j === file ? it.result?.changes.filter((c) => is_packaging(c.key)).map((c) => c.key) ?? [] : [])] };
    })));
    const both = dups.filter((d) => d.differ && shown.filter((it) => it.picked.includes(d.key)).length > 1);
    const file_previews = shown.map((it) => {
      const i = items.indexOf(it); const cs = it.result!.changes;
      const visible_reason = it.result!.excluded_reason ?? (cs.length && cs.every((c) => it.hold[c.key] === NAME_HOLD || it.hold[c.key] === PENDING_HOLD || it.hold[c.key] === FLAVOR_HOLD) ? it.hold[cs[0].key] : undefined);
      const out = Boolean(visible_reason);
      const nutrition_ids = [...new Set(cs.filter((c) => it.hold[c.key] === UNIT_HOLD || it.hold[c.key] === SRC_HOLD)
        .map((c) => nutrition_component(c.key)).filter((id) => id !== undefined))];
      const general_keys = cs.filter((c) => !it.hold[c.key] && !import_value_issue(c)
        && !nutrition_ids.includes(nutrition_component(c.key) ?? '')).map((c) => c.key);
      const is_open = active_file === i;
      const issues = cs.flatMap((change) => {
        const reason = blocked.get(change) ?? import_value_issue(change);
        return reason ? [{ change, reason }] : [];
      });
      const summary = out ? '적용 대상 아님' : `적용 ${accepted[i].length}개 · 제외 ${issues.length}개`;
      const visible_rows = only_issues ? issues.map(({ change }) => change) : cs;
      const nutrition_cards = (out ? [] : nutrition_ids).map((id) => {
        const rows = cs.filter((c) => nutrition_component(c.key) === id);
        const bases = new Set(rows.flatMap((c) => [...infer_basis(it, c)]));
        const to = new_unit(items, rows[0].key) ?? target.form.comps.find((comp) => comp.id === id)?.unit;
        const [basis] = bases;
        const reason = bases.size > 1 ? '100g당과 100mL당이 함께 있어 적용할 수 없어요.'
          : !basis || rows.some((c) => c.material_nutrition_bases?.length === 0) ? '자료의 영양 기준을 확인할 수 없어요.'
          : !to ? '먼저 구성품의 양과 단위를 선택해 주세요.'
          : basis !== to ? `자료는 100${basis}당이에요. 100${to}당 영양표를 올려 주세요.`
          : !rows.some((c) => c.key.endsWith(':nutrition_source') && c.value?.trim()) ? '영양표 출처를 확인할 수 없어요.' : null;
        const proposed = items.map((file, index) => [
          ...(file.result?.changes.filter((c) => file.picked.includes(c.key) && nutrition_component(c.key) !== id) ?? []),
          ...(index === i ? rows : []),
        ]);
        const checked = reason ? null : validate_import_selection(target.form, proposed);
        const eligible = checked?.accepted[i].filter((c) => nutrition_component(c.key) === id) ?? [];
        const exclusion = reason ?? rows.map((c) => checked?.blocked.get(c)).find(Boolean);
        const selected = accepted[i].filter((c) => nutrition_component(c.key) === id).length;
        const already_registered = target.form.comps.some((comp) => comp.id === id);
        const confirmation_note = already_registered
          ? '자료에 구성품 단위 변경 후보가 있어요. 적용할 영양표를 확인한 뒤 선택해 주세요.'
          : '새 구성품이라 양의 단위와 영양표 기준을 확인한 뒤 선택해 주세요.';
        const choose = (keys: string[]) => setItems((current) => enforce_name(current.map((file, index) => ({
          ...file,
          picked: keys.length || index === i
            ? file.picked.filter((key) => nutrition_component(key) !== id).concat(index === i ? keys : [])
            : file.picked,
        }))));
        const action = eligible.length > 0 ? (
            <button type="button" className={cx(ui.btnSmallSecondary)} onClick={() => choose(selected === eligible.length ? [] : eligible.map((c) => c.key))}>
              {selected === eligible.length ? '영양표 선택 해제' : `영양표 ${eligible.length}개 선택`}
            </button>
        ) : null;
        return { id, action, note: (
          <div key={id} className={cx(`mb-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-md border px-3 py-2 text-sm ${selected ? 'border-primary bg-primary_tint' : 'border-slate-200 bg-slate-50'}`)}>
            <div className={cx("min-w-0")}>
              <p className={cx("font-semibold")}>{rows[0].scope.trim() || target.form.comps.find((comp) => comp.id === id)?.name || '구성품'} · 영양표{basis && bases.size === 1 ? ` (100${basis}당)` : ''}</p>
              {reason || !eligible.length
                ? <p className={cx("text-xs text-amber-800")}>{exclusion ?? '적용할 수 있는 영양값이 없어요.'}</p>
                : <>
                  <p aria-live="polite" className={cx(`text-xs ${selected ? 'font-semibold text-primary' : 'text-slate-600'}`)}>{selected ? `✓ ${selected}개 적용 예정` : `미선택 · ${eligible.length}개 선택 가능`} · 출처 포함</p>
                  {!selected && <p className={cx("mt-1 text-xs text-amber-800")}>{confirmation_note}</p>}
                </>}
            </div>
            {!is_open && action}
          </div>
        ) };
      });

      return { summary: (
        <div key={it.name + i}>
          <button type="button" aria-expanded={is_open} aria-controls={is_open ? "material-file-details" : undefined} onClick={() => show_file(is_open ? null : i)} className={cx(`mb-1 flex w-full items-center justify-between rounded-md px-3 py-2 text-left text-sm font-semibold ${is_open ? 'bg-primary_tint ring-1 ring-primary' : 'bg-slate-50 hover:bg-slate-100'}`)}>
            <span className={cx("min-w-0 break-words")}>{shown_name(items, i)} <span className={cx("font-normal text-slate-500")}>· 읽은 값 {cs.length}개 · {summary}</span></span>
            <span className={cx("ml-2 flex-none text-xs font-normal text-slate-500")}>{is_open ? '닫기' : '상세 보기'}</span>
          </button>
          {visible_reason && <p className={cx("mb-2 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900")}>{visible_reason}</p>}
          {!out && issues.length > 0 && <div className={cx("mb-2 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-900")}>
            <ul>{issues.slice(0, 3).map(({ change, reason }) => <li key={change.key}><b>{change.label}</b> · {reason}</li>)}</ul>
            <button type="button" className={cx("mt-1 font-semibold underline")} onClick={() => show_file(i, true)}>문제 항목 보기</button>
          </div>}
          {nutrition_cards.map(({ note }) => note)}
        </div>), details: is_open ? <>
          <div className={styles.details_header}>
            <h4 className={cx("text-sm font-bold")}>{shown_name(items, i)}</h4>
            <div className={cx("flex flex-wrap justify-end gap-2")}>
              {nutrition_cards.map(({ id, action }) => action && <span key={id}>{action}</span>)}
              {only_issues && <button type="button" className={cx(ui.btnSmallSecondary)} onClick={() => setOnlyIssues(false)}>전체 항목 보기</button>}
              <button type="button" aria-label="파일 상세 닫기" className={cx(ui.btnSmallSecondary)} onClick={() => show_file(null)}>닫기</button>
            </div>
          </div>
          {it.result!.warnings.filter((w) => w !== visible_reason && !w.startsWith('AI 키가 없어')).map((w) => <p key={w} className={cx("mb-1 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800")}>{w}</p>)}
          {visible_rows.length === 0 ? (
            <p className={cx("rounded-lg bg-white px-4 py-4 text-center text-sm text-slate-500 ring-1 ring-slate-200")}>{only_issues ? '현재 제외된 항목이 없어요.' : '이 파일에서 읽은 값이 없어요.'}</p>
          ) : (
            <div className={cx("rounded-lg border border-slate-200 bg-white")}>
              <table className={cx(styles.details_table, "text-sm")}>
                <colgroup>
                  <col className={styles.table_status} />
                  <col className={styles.table_component} />
                  <col className={styles.table_field} />
                  <col className={styles.table_current} />
                  <col className={styles.table_proposed} />
                  <col />
                </colgroup>
                <thead className={cx("bg-slate-50 text-left text-slate-500")}>
                  <tr>
                    <th className={cx("w-10 px-3 py-2")}><input type="checkbox" aria-label="일반 항목 모두 선택" disabled={general_keys.length === 0} checked={general_keys.length > 0 && general_keys.every((key) => it.picked.includes(key))} onChange={(e) => patch(i, { picked: [...it.picked.filter((key) => !general_keys.includes(key)), ...(e.target.checked ? general_keys : [])] })} /></th>
                    {['구성품', '항목', '지금 값', '새 값', '자료 속 근거'].map((h) => <th key={h} className={cx("px-3 py-2 font-medium")}>{h}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {visible_rows.map((c) => {
                    const grouped = nutrition_ids.includes(nutrition_component(c.key) ?? '');
                    const issue = blocked.get(c) ?? import_value_issue(c);
                    const selected = accepted[i].includes(c);
                    return (
                    <tr key={c.key} className={cx(`border-t border-slate-100 align-top ${grouped && selected ? 'bg-primary_tint' : ''}`)}>
                      <td className={cx("px-3 py-2")}>{grouped
                        ? <span className={cx(`whitespace-nowrap text-xs ${selected ? 'font-semibold text-primary' : 'text-slate-500'}`)}>{selected ? '✓ 적용' : '미선택'}</span>
                        : <input type="checkbox" aria-label={c.label} disabled={Boolean(import_value_issue(c)) || it.hold[c.key] === COND_HOLD} checked={it.picked.includes(c.key) && !import_value_issue(c)} onChange={() => patch(i, { picked: it.picked.includes(c.key) ? it.picked.filter((k) => k !== c.key) : [...it.picked, c.key] })} />}</td>
                      <td className={cx("break-words px-3 py-2 text-slate-600")}>{c.scope}</td>
                      <td className={cx("break-words px-3 py-2 font-semibold")}>{c.label}</td>
                      <td className={cx("px-3 py-2 text-slate-500")}>{c.current ?? '—'}</td>
                      <td className={cx("whitespace-pre-line px-3 py-2")}>{c.value ?? <span className={cx("text-slate-600")}>{ANSWER_LABEL[c.answer]}</span>}
                        {c.restored && <span className={cx("mt-1 block text-xs text-slate-500")}>가렸던 값을 되돌렸어요</span>}
                        {issue && <span title={grouped && !only_issues ? issue : undefined} className={cx("mt-1 block text-xs font-semibold text-rose-700")}>{grouped && !only_issues ? '적용 제외' : `적용 제외 · ${issue}`}</span>}
                        {!grouped && it.hold[c.key] && <span className={cx("mt-1 block text-xs text-amber-700")}>{it.hold[c.key]}</span>}
                      </td>
                      <td className={cx("px-3 py-2 text-xs text-slate-500")}>{c.evidence}</td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          </> : null };
    });
    return (
      <div>
        <h3 className={cx("mb-2 text-sm font-bold")}>읽은 값 <span className={cx("font-normal text-slate-500")}>파일 {shown.length}개 · 넣을 것만 체크</span></h3>
        {groups.length >= 2 && (
          <div className={cx("mb-3 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900")}>
            <div className={cx("font-semibold")}>서로 다른 제품 자료가 섞여 있어요. 이 등록에 쓸 제품을 하나 골라 주세요.</div>
            <p className={cx("mt-1 text-xs")}>고르지 않은 제품 파일의 값은 넣지 않아요. 다른 제품은 따로 등록해 주세요.</p>
            <div className={cx("mt-2 space-y-1")}>
              {groups.map((g, gi) => (
                <label key={g.name} className={cx("flex items-start gap-2")}>
                  <input type="radio" name="product_pick" className={cx("mt-1")} checked={picked_group === gi} onChange={() => pick_group(gi)} />
                  <span><b>{g.name}</b> <span className={cx("text-xs text-amber-800")}>· 파일 {g.idx.length}개 ({g.idx.map((j) => shown_name(items, j)).join(', ')})</span></span>
                </label>
              ))}
            </div>
          </div>
        )}
        {conflicts.length > 0 && (
          <div className={cx("mb-3 space-y-3 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-900")}>
            <div className={cx("font-semibold")}>같은 제품 자료의 값이 달라요</div>
            {packaging_files.length > 1 && (
              <div>
                <p>입수·중량·크기가 같은 포장 규격인지 확인하고, 사용할 파일 하나를 선택해 주세요. 아래에서 항목별 선택도 할 수 있어요.</p>
                {packaging_files.map((idx) => <button key={idx} type="button" className={cx(ui.btnSmallSecondary)} onClick={() => pick_packaging(idx)}>{shown_name(items, idx)} 포장값 사용</button>)}
              </div>
            )}
            {conflicts.map((d) => {
              const chosen = d.files.find((f) => items[f.idx].picked.includes(d.key))?.idx ?? -1;
              const pick = (idx: number | null) => setItems((cur) => enforce_name(cur.map((it, j) => ({ ...it, picked: it.picked.filter((k) => k !== d.key).concat(idx === j ? [d.key] : []) }))));
              return (
                <div key={d.key}>
                  <p className={cx("font-semibold")}>{d.scope} · {d.label}</p>
                  <div className={cx("mt-1 flex flex-wrap gap-x-4 gap-y-1")}>
                    {d.files.map((f) => <label key={f.idx} className={cx("flex items-center gap-1")}><input type="radio" name={`c_${d.key}`} checked={chosen === f.idx} onChange={() => pick(f.idx)} /><span><b>{f.value}</b> · {f.name}</span></label>)}
                    <label className={cx("flex items-center gap-1")}><input type="radio" name={`c_${d.key}`} checked={chosen < 0} onChange={() => pick(null)} />보류 · 현재 값 유지</label>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {shown.some((it) => Object.keys(it.hold).length > 0) && <p className={cx("mb-3 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800")}>이유가 적힌 줄은 미리 체크하지 않았어요. 맞는지 확인하고 직접 체크해 주세요.</p>}
        {shown.some((it) => it.result!.warnings.some((w) => w.startsWith('AI 키가 없어'))) && <p className={cx("mb-3 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800")}>AI 키가 없어 시연용 코드 읽기로 읽었어요. &quot;항목 이름 + 값&quot; 형식만 읽어서 실제 AI보다 놓치는 값이 있을 수 있어요.</p>}
        <div className={active_file === null ? undefined : styles.preview}>
          <div className={cx("min-w-0 space-y-3")}>{file_previews.map(({ summary }) => summary)}</div>
          {active_file !== null && (
            <section id="material-file-details" aria-label="선택한 파일 상세" className={cx(styles.details, "mt-2 rounded-lg border border-slate-200 p-2")}>

              {file_previews.find(({ details }) => details)?.details}
            </section>
          )}
        </div>
        <div className={cx("mt-4 flex items-center justify-between gap-3")}>
          <button onClick={() => { if (before_split) setItems(before_split); show_file(null); setPhase('review'); }} className={cx("text-sm text-slate-500 hover:underline")}>← 가린 글로 돌아가기</button>
          <div className={cx("flex items-center gap-3")}>
            {both.length > 0 && <span className={cx("text-xs text-amber-700")}>같은 칸에 서로 다른 값이 선택됐어요({both.map((d) => d.label).slice(0, 3).join(', ')}). 한 값을 고를 때까지 해당 칸은 제외해요.</span>}
            <span className={cx("text-xs text-slate-500")}>선택한 {total}개 중 새로 채우거나 바뀐 값은 저장 후 확인이 필요해요.</span>
            <button disabled={pending || need_product || total === 0} className={cx(ui.btnPrimary)}
              onClick={() => start(async () => {
                const exclusions = items.flatMap((it) => it.result?.excluded_reason ? [] : import_exclusions(it.result?.changes ?? [], blocked));
                await onPicked(accepted.flat(), '여러 자료', exclusions);
                onFinish();
              })}>{applyLabel(total)}</button>
          </div>
        </div>
      </div>
    );
  }

  const preparing = items.some((it) => it.state === 'prep');
  const flagged = items.filter((it) => it.warnings.length > 0 && it.state === 'ready').length;
  return (
    <div>
      <p className={cx("text-sm text-slate-600")}>파일마다 주소 · 연락처 · 단가를 가린 결과예요. 코드가 못 가린 것 같은 내용이 있는 파일은 펼쳐 두었어요. 문제가 없어 보여도 <b>파일 이름을 눌러 가린 글을 확인</b>할 수 있어요. 구성품 제조원 · 단가 같은 내부 값은 AI에 보내지 않아요.</p>
      <ul className={cx("mt-3 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white")}>
        {items.map((it, i) => (
          <li key={it.name + i} className={cx("px-3 py-2")}>
            <button type="button" disabled={it.state === 'prep'} onClick={() => patch(i, { open: !it.open })} className={cx("flex w-full items-center justify-between gap-3 text-left")}>
              <span className={cx("min-w-0 flex-1 truncate text-sm font-semibold")}>{it.name}</span>
              <span className={cx("flex-none text-xs")}>
                {it.state === 'prep' ? <span className={cx("text-slate-500")}>가리는 중…</span>
                  : it.state === 'failed' ? <span className={cx("text-rose-700")}>읽을 수 없어요</span>
                  : it.warnings.length > 0 ? <span className={cx("text-amber-700")}>남은 흔적 확인 필요</span>
                  : <span className={cx("text-emerald-700")}>자동으로 가린 것 {it.removed.length + it.manual.length}개 · 남은 흔적 없음</span>}
                <span className={cx("ml-2 text-slate-400")}>{it.open ? '접기 ▲' : '펼치기 ▼'}</span>
              </span>
            </button>
            {it.state === 'ready' && !it.open && it.removed.length > 0 && <div className={cx("mt-0.5 text-xs text-slate-500")}>{it.removed.join(' · ')}</div>}
            {it.open && it.state === 'failed' && <ul className={cx("mt-2 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800")}>{it.warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
            {it.open && it.state === 'ready' && (
              <div className={cx("mt-2")}>
                <div className={cx("grid gap-3 lg:grid-cols-2")}>
                  <div>
                    <div className={cx("mb-1 text-xs font-semibold text-slate-500")}>원래 글 <span className={cx("font-normal")}>(이 화면에만 보여요)</span></div>
                    <pre className={cx("h-48 overflow-y-auto whitespace-pre-line rounded-md bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-600 ring-1 ring-slate-200")}>{it.original}</pre>
                  </div>
                  <div>
                    <div className={cx("mb-1 flex items-center justify-between text-xs font-semibold text-slate-500")}>
                      <span>AI로 보낼 글 <span className={cx("font-normal")}>(고칠 수 있어요)</span></span>
                      <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => mask_selection(i)} className={cx(ui.btnSmallSecondary)}>선택한 글 가리기</button>
                    </div>
                    <textarea ref={(el) => { areas.current[i] = el; }} value={it.clean} onChange={(e) => patch(i, { clean: e.target.value, result: undefined })}
                      className={cx("h-48 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-xs leading-relaxed outline-none focus:border-primary")} />
                  </div>
                </div>
                <p className={cx("mt-1 text-xs text-slate-500")}>자동으로 가린 것 {it.removed.length}개: {it.removed.length ? it.removed.join(' · ') : '없음'}{it.manual.length > 0 && ` · 직접 가린 것 ${it.manual.length}곳`}</p>
                {it.manual.length > 0 && (
                  <div className={cx("mt-1 flex flex-wrap gap-2")}>
                    {it.manual.map((t) => (
                      <span key={t} className={cx("inline-flex items-center gap-1 rounded-full bg-orange-100 px-2.5 py-0.5 text-xs text-orange-800")}>
                        {t} = {(it.masks[t] ?? '').slice(0, 20)}{(it.masks[t] ?? '').length > 20 ? '…' : ''}
                        <button type="button" onClick={() => unmask(i, t)} aria-label={`${t} 되돌리기`} className={cx("ml-1 font-bold")}>×</button>
                      </span>
                    ))}
                  </div>
                )}
                {it.warnings.length > 0 && <ul className={cx("mt-2 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800")}>{it.warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
              </div>
            )}
          </li>
        ))}
      </ul>
      {notice.length > 0 && <ul className={cx("mt-3 rounded-md bg-amber-50 px-4 py-3 text-sm text-amber-800")}>{notice.map((w) => <li key={w}>{w}</li>)}</ul>}
      <div className={cx("mt-4 flex items-center justify-between gap-3")}>
        <button onClick={onBack} className={cx("text-sm text-slate-500 hover:underline")}>← 다른 자료 고르기</button>
        <div className={cx("flex items-center gap-3")}>
          {flagged > 0 && <span className={cx("text-xs text-amber-700")}>흔적이 남은 파일 {flagged}개를 확인해 주세요</span>}
          <button disabled={pending || preparing || sendable.length === 0} onClick={send} className={cx(ui.btnPrimary)}>
            {pending ? 'AI가 읽는 중…' : preparing ? '가리는 중…' : `모두 확인했어요, AI로 보내기 (${sendable.length}개 파일)`}
          </button>
        </div>
      </div>
    </div>
  );
}
