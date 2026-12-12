'use client';
// 여러 파일 올리기 (Claude, 12/1): 파일마다 가린 결과를 한 줄씩 목록으로 보여 준다.
// 코드가 흔적을 찾은 파일은 자동으로 펼쳐 지우게 하고, 문제 없는 파일도 눌러서 가린 글 전체를 볼 수 있다. (파일 하나 · 메일 · 메모는 read_flow.tsx)
import { MaterialReviewText } from './material_review_text';
import { known_names_of } from '@/features/products/scope';
import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { cx, ui } from '@/components/ui';
import { prepare_material, read_material } from '@/features/products/save';
import type { Change } from '@/features/products/change';
import { amount_from_text, NEW_COMP_PREFIX } from '@/features/products/apply_changes';
import { nutrition_basis_units } from '@/features/products/form';
import { PICK_ONE, import_exclusions, import_value_issue, validate_import_selection, type ImportExclusion } from '@/features/products/import_validation';
import type { CompForm, ProductForm } from '@/features/products/form';
import { apply_component_choices, has_hangul, new_component_names } from '@/features/products/component_match';
import type { FormTab } from '@/features/products/fields';
import { comparable_change_value, CONFLICT_HOLD, keep_unpicks, fill_summary, bulk_caution, enforce_product_name, FLAVOR_HOLD, find_holds, NAME_HOLD, PENDING_HOLD, COND_HOLD, SRC_HOLD, TRUST_HOLD, UNIT_HOLD } from '@/features/products/holds';
import { split_by_product } from '@/features/products/product_split';
import { IMAGE_READ_NOTE, IMAGE_SEND_NOTICE, READ_FAILED, is_image_file, material_file_issue } from './upload_limits';
import { shrink_image } from './shrink_image';
import { ImageCropper, type Piece } from './image_cropper';
import styles from './batch_flow.module.css';
import popup from './upload_popup.module.css';

type Target = { form: ProductForm };
type Item = {
  name: string; original: string; clean: string; masks: Record<string, string>; removed: string[]; manual: string[]; warnings: string[];
  // state ask: 사진 · 스캔본이라 AI로 보내기 전 담당자 확인 대기 (12/7)
  state: 'prep' | 'ask' | 'ready' | 'failed'; result?: { changes: Change[]; warnings: string[]; excluded_reason?: string; excluded_kind?: 'product' }; picked: string[]; hold: Record<string, string>;
  unpicked?: string[];   // 12/10 PR #50 머지 전: 담당자가 직접 체크를 푼 칸. 다른 동작(제품 고르기 · 구성품 연결 · 묶음 고르기)으로 다시 체크되지 않는다
  trusted?: boolean;   // 담당자가 '이 제품 자료가 맞아요'로 푼 파일 (12/8): 제품명 검사로 막지 않고 값이 다르면 고르게 함
  selected_product?: number;
  confirmed: boolean;   // 가린 글을 사람이 확인함 (가림 0곳이면 확인 없이 읽음)
  from_image?: boolean;   // AI가 사진에서 받아 적은 글: 가림 0곳이어도 사람이 대조 · 확인해야 읽음
  pieces?: { url: string; text: string }[];   // 자른 조각과 조각별 받아 적은 글 (12/7)
};
/** 읽을 수 있는 파일: 가림 0곳이면 바로, 아니면 확인 체크 필요. 남은 흔적이 있으면 고치기 전까지 읽지 않음 */
const is_sendable = (it: Item) => it.state === 'ready' && Boolean(it.clean.trim()) && it.warnings.length === 0 && (it.confirmed || (!it.from_image && it.removed.length + it.manual.length === 0));
/** 확인 체크가 필요한 파일: 가린 곳이 있거나 사진에서 받아 적은 글 */
const needs_check = (it: Item) => it.removed.length + it.manual.length > 0 || Boolean(it.from_image);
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

/** 등록 화면 구성품의 지금 값 (새 구성품 칸을 이 구성품으로 옮길 때 '지금 값' 열에 보여 준다) */
const comp_current = (c: CompForm) => (field: string): string | null => {
  if (field === 'amount') return c.amount ? `${c.amount} ${c.unit} × ${c.quantity || 1}` : null;
  if (field.startsWith('nutrition.')) return c.nutrition[field.slice('nutrition.'.length) as keyof CompForm['nutrition']]?.trim() || null;
  const v = (c as unknown as Record<string, unknown>)[field];
  return typeof v === 'string' && v.trim() ? v : null;
};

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

export type Prepared = { original: string; clean: string; masks: Record<string, string>; removed: string[]; manual: string[]; from_image?: boolean };

export function BatchFlow({ target, files, scope, prepared, onPrepared, applyLabel, onPicked, onFinish, onBack, onExpanded, onDirty }: {
  target: Target; files: File[]; scope?: FormTab[]; applyLabel: (n: number) => string; onDirty?: (dirty: boolean) => void;
  /** 이미 가림을 확인한 파일(이름 → 가린 결과). 있으면 가림 확인을 건너뛰고 바로 읽는다 */
  prepared?: Record<string, Prepared>; onPrepared?: (done: Record<string, Prepared>) => void;
  onPicked: (changes: Change[], source: string, exclusions?: ImportExclusion[]) => Promise<void> | void; onFinish: () => void; onBack: () => void;
  onExpanded: (expanded: boolean) => void;
}) {
  const [items, setItems] = useState<Item[]>(() => files.map((f) => {
    const done = prepared?.[f.name];
    return { name: f.name, original: done?.original ?? '', clean: done?.clean ?? '', masks: done?.masks ?? {}, removed: done?.removed ?? [], manual: done?.manual ?? [], warnings: [], state: done ? 'ready' : 'prep', picked: [], hold: {}, confirmed: Boolean(done), from_image: done?.from_image };
  }));
  // 팝업이 '적용하지 않은 자료가 있는지' 알 수 있게 알린다
  useEffect(() => { onDirty?.(true); return () => onDirty?.(false); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [phase, setPhase] = useState<'review' | 'results'>('review');
  const [notice, setNotice] = useState<string[]>([]);
  const [before_split, setBeforeSplit] = useState<Item[] | null>(null);
  const [active_file, setActiveFile] = useState<number | null>(null);
  const [only_issues, setOnlyIssues] = useState(false);
  const show_file = (index: number | null, issues = false) => { setActiveFile(index); setOnlyIssues(issues); onExpanded(index !== null); };
  // 12/8 채채: 다른 파일을 누르면 오른쪽 상세(원래 글 · AI로 보낼 글)가 이전 파일을 보던 높이에 머물렀다 → 상세 맨 위가 보이게 올린다
  const details_ref = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const el = details_ref.current;
    if (active_file === null || !el) return;
    // 12/9 채채: 아래쪽 파일을 누를 때마다 화면이 위로 조금씩 밀림 → 상세 맨 위가 이미 보이면 움직이지 않고, 위로 가려졌을 때만 그만큼 올린다
    let box: HTMLElement | null = el.parentElement;
    while (box && !/(auto|scroll)/.test(getComputedStyle(box).overflowY)) box = box.parentElement;
    const top = el.getBoundingClientRect().top - (box ? box.getBoundingClientRect().top : 0);
    if (top < 0) { if (box) box.scrollTop += top; else window.scrollBy(0, top); }
    el.querySelectorAll('textarea, pre').forEach((box) => { box.scrollTop = 0; });
  }, [active_file]);
  const [pending, start] = useTransition();
  const areas = useRef<Record<number, HTMLTextAreaElement | null>>({});
  const known_names = useMemo(() => known_names_of(target.form), [target.form]);
  // 같은 이름 파일이 여러 개면 '(2번째)'를 붙여 구분한다. 내부에서는 이름이 아니라 순서로만 다룬다
  const shown_name = (xs: { name: string }[], i: number) => (xs.filter((x) => x.name === xs[i].name).length > 1 ? `${xs[i].name} (${xs.slice(0, i + 1).filter((x) => x.name === xs[i].name).length}번째)` : xs[i].name);
  const enforce_name = enforce_product_name<Item>;
  // 체크를 바꾸면 담당자가 푼 칸(unpicked)을 기억하고, 다시 체크한 칸은 지운다
  const patch = (i: number, p: Partial<Item>) => setItems((xs) => { const ys = xs.map((x, j) => (j === i ? { ...x, ...p, ...(p.picked ? { unpicked: [...new Set([...(x.unpicked ?? []), ...x.picked])].filter((k) => !p.picked!.includes(k)) } : {}) } : x)); return p.picked ? enforce_name(ys) : ys; });

  // 파일을 하나씩 코드로 가린다 (AI는 아직 안 부름)
  useEffect(() => {
    let stop = false;
    (async () => {
      for (let i = 0; i < files.length; i++) {
        if (prepared?.[files[i].name]) continue;
        const issue = material_file_issue(files[i]);
        if (issue) { patch(i, { warnings: [issue], state: 'failed' }); continue; }
        // 사진은 서버에 보내기 전에 담당자 확인부터 (스캔 PDF는 서버가 needs_image_ok로 알려 줌)
        if (is_image_file(files[i])) { patch(i, { warnings: [], state: 'ask' }); continue; }
        const fd = new FormData(); fd.append('text', ''); fd.append('file', files[i]);
        let r: Awaited<ReturnType<typeof prepare_material>>;
        try { r = await prepare_material(fd); } catch { if (!stop) patch(i, { warnings: [READ_FAILED], state: 'failed' }); continue; }
        if (stop) return;
        if (r.needs_image_ok) { patch(i, { warnings: [], state: 'ask' }); continue; }
        patch(i, { original: r.original, clean: r.clean, masks: r.masks, removed: r.removed, warnings: r.warnings, state: r.clean ? 'ready' : 'failed' });
      }
    })();
    return () => { stop = true; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // 사진 · 스캔본: 담당자가 '확인했습니다'를 누르면 AI가 글자를 받아 적고, 그 글을 다른 자료처럼 가린다 (12/7)
  const transcribe = async (i: number, pieces: Piece[] = []) => {
    setCropIndex(null);
    patch(i, { state: 'prep', warnings: [] });
    const fd = new FormData(); fd.append('text', ''); fd.append('image_ok', '1');
    if (pieces.length) pieces.forEach((p) => fd.append('piece', p.file));
    else {
      let sent = files[i];
      if (is_image_file(sent)) try { sent = await shrink_image(sent); } catch { patch(i, { warnings: ['사진을 열 수 없음. png나 jpg로 다시 저장해 올리기.'], state: 'failed' }); return; }
      fd.append('file', sent);
    }
    let r: Awaited<ReturnType<typeof prepare_material>>;
    try { r = await prepare_material(fd); } catch { patch(i, { warnings: [READ_FAILED], state: 'failed' }); return; }
    patch(i, { original: r.original, clean: r.clean, masks: r.masks, removed: r.removed, warnings: r.warnings, from_image: r.from_image, confirmed: false, state: r.clean ? 'ready' : 'failed',
      pieces: pieces.map((p, k) => ({ url: p.url, text: r.piece_texts[k] ?? '' })) });
  };
  // 사진 조각 자르기 화면을 연 파일 (12/7)
  const [crop_index, setCropIndex] = useState<number | null>(null);

  const mask_selection = (i: number) => {
    const el = areas.current[i]; const it = items[i]; if (!el || !it) return;
    const v = el.value; const [a, b] = [el.selectionStart, el.selectionEnd];
    const text = v.slice(a, b).trim();
    if (!text) { patch(i, { warnings: ['오른쪽 글에서 가릴 부분을 먼저 선택'] }); return; }
    const token = next_manual_token(it.masks, it.clean);
    patch(i, { clean: v.slice(0, a) + v.slice(a, b).replace(text, token) + v.slice(b), masks: { ...it.masks, [token]: text }, manual: [...it.manual, token], warnings: [], confirmed: false, selected_product: undefined, result: undefined });
  };
  const unmask = (i: number, token: string) => {
    const it = items[i]; if (!it) return;
    const m = { ...it.masks }; const original = m[token] ?? ''; delete m[token];
    patch(i, { clean: it.clean.replace(token, original), masks: m, manual: it.manual.filter((t) => t !== token), confirmed: false, selected_product: undefined, result: undefined });
  };

  const sendable = items.filter(is_sendable);
  const product_sections = items.map(({ clean }) => split_by_product(clean, false, false));
  const needs_product = items.some((it, i) => is_sendable(it) && product_sections[i].length >= 2 && !product_sections[i][it.selected_product ?? -1]);
  const send = () => start(async () => {
    if (needs_product) return;
    onPrepared?.(Object.fromEntries(items.filter(is_sendable).map((it) => [it.name, { original: it.original, clean: it.clean, masks: it.masks, removed: it.removed, manual: it.manual, from_image: it.from_image }])));
    const work: { base: Item; name: string; clean: string; skip: boolean }[] = [];
    for (const [index, it] of items.entries()) {
      if (!is_sendable(it)) { work.push({ base: it, name: it.name, clean: it.clean, skip: true }); continue; }
      const selected = product_sections[index][it.selected_product ?? -1];
      work.push({ base: it, name: selected ? `${it.name} · ${selected.product}` : it.name, clean: selected?.text ?? it.clean, skip: false });
    }
    const got: Got[] = [];
    for (let i = 0; i < work.length; i++) {
      if (work[i].skip) continue;
      let r: Awaited<ReturnType<typeof read_material>>;
      try { r = await read_material(target, work[i].clean, work[i].base.masks, work[i].base.name, scope, Boolean(work[i].base.from_image)); } catch { setNotice([READ_FAILED]); return; }
      got.push({ i, changes: r.changes.map((change) => ({ ...change, material_source: work[i].name, material_group: i })), warnings: r.warnings, others: r.other_products ?? [], excluded_reason: r.excluded_reason, excluded_kind: r.excluded_kind });
    }
    setBeforeSplit(items);
    last_read.current = { work, got };
    settle(work, got, {});
  });
  type Got = { i: number; changes: Change[]; warnings: string[]; others: string[]; excluded_reason?: string; excluded_kind?: 'product' };
  // 읽은 결과를 화면 상태로: 영어 이름 구성품 합치기 → 보류 · 충돌 계산. '따로 두기'를 누르면 같은 읽은 결과로 다시 계산한다 (AI 다시 안 부름)
  const last_read = useRef<{ work: { base: Item; name: string; clean: string; skip: boolean }[]; got: Got[] } | null>(null);
  const [merged, setMerged] = useState<{ from: string; to: string; auto: boolean }[]>([]);
  // 사람이 고른 구성품 처리: 새 구성품 이름 → ''(새로 만들기) | 합칠 구성품 id. 고르지 않은 영어 이름은 자동으로 합친다
  const [comp_choice, setCompChoice] = useState<Record<string, string>>({});
  // 읽은 그대로의 새 구성품: 이름 → 나온 파일 순번
  const [raw_comps, setRawComps] = useState<{ name: string; files: number[] }[]>([]);
  const settle = (work: { base: Item; name: string; clean: string; skip: boolean }[], raw: Got[], choice: Record<string, string>) => {
    // 12/9 채채: 영어 라벨의 Rice Cakes · 성적서의 떡볶이떡-S가 따로 생김 → 뜻이 맞으면 한국어 구성품으로 합친다
    const known = target.form.comps.filter((c) => c.name.trim()).map((c) => ({ id: c.id, name: c.name, current: comp_current(c) }));
    const joined = apply_component_choices(raw.map((g) => g.changes), known, choice);
    const got = raw.map((g, n) => ({ ...g, changes: joined.files[n] }));
    setMerged(joined.merged); setCompChoice(choice);
    setRawComps(new_component_names(raw.flatMap((g) => g.changes)).map((name) => ({ name, files: raw.filter((g) => new_component_names(g.changes).includes(name)).map((g) => g.i) })));
    // 다른 제품 자료 · 구성품 단위가 바뀌는 영양값 · 앞 파일과 같은 칸은 미리 체크하지 않는다
    const holds = find_holds(got.map((g) => ({ changes: g.changes, others: g.others })));
    const next = work.map((w) => ({ ...w.base, name: w.name, clean: w.clean, result: undefined as Item['result'], picked: [] as string[], hold: {} as Record<string, string> }));
    got.forEach((g, n) => { next[g.i] = { ...next[g.i], result: { changes: g.changes, warnings: g.warnings, excluded_reason: g.excluded_reason, excluded_kind: g.excluded_kind }, hold: holds[n], picked: g.changes.filter((c) => !holds[n][c.key]).map((c) => c.key) }; });
    // 같은 칸에 값이 서로 다른 파일이 둘 이상이면 어느 쪽도 미리 체크하지 않고, 위쪽 '충돌' 안내에서 고르게 한다
    const vals = new Map<string, Set<string>>(); const cnt = new Map<string, number>();
    next.forEach((it) => it.result?.changes.forEach((c) => { vals.set(c.key, (vals.get(c.key) ?? new Set()).add(comparable_change_value(c))); cnt.set(c.key, (cnt.get(c.key) ?? 0) + 1); }));
    next.forEach((it) => { if (!it.result) return; const bad = it.result.changes.filter((c) => (cnt.get(c.key) ?? 0) > 1 && (vals.get(c.key)?.size ?? 0) > 1).map((c) => c.key); it.picked = it.picked.filter((k) => !bad.includes(k)); bad.forEach((k) => { if (!it.hold[k] || it.hold[k] === '같은 칸이 앞 파일에도 있음') if (it.hold[k] !== UNIT_HOLD && it.hold[k] !== SRC_HOLD) it.hold = { ...it.hold, [k]: CONFLICT_HOLD }; }); });
    // 파일마다 제품 이름이 다르면(2개 이상) 어느 제품인지 고를 때까지 그 파일들의 값은 모두 체크하지 않는다
    const names = new Set(next.flatMap((it) => it.result?.changes.filter((c) => /:name_ko$/.test(c.key)).map((c) => String(c.value ?? '').replace(/\s+/g, '')) ?? []));
    if (names.size >= 2) next.forEach((it) => { if (it.result?.changes.some((c) => /:name_ko$/.test(c.key))) { it.picked = []; const before = it.hold; it.hold = Object.fromEntries(it.result.changes.map((c) => [c.key, before[c.key] ?? PENDING_HOLD])); } });
    const fixed = enforce_name(next);
    // 12/10 PR #50 머지 전(정현님): 입수를 직접 풀고 다른 파일의 구성품을 연결하면 처음부터 다시 계산해 입수가 다시 체크됐다 → 같은 파일 · 같은 값의 칸은 담당자가 푼 상태를 이어 간다
    setItems((cur) => keep_unpicks(cur, fixed));
    const ok = fixed.some((it) => it.result && (it.result.excluded_reason || it.result.changes.length > 0 || !it.result.warnings.length));
    if (!ok) { setNotice([...new Set(fixed.flatMap((it) => it.result?.warnings ?? []))]); return; }   // AI를 못 불렀으면(키 없음 · 차단) 안내만 보여 준다
    show_file(null);
    setNotice([]); setPhase('results');
  };
  const choose_comp = (name: string, id: string | null) => {
    if (!last_read.current) return;
    const next = { ...comp_choice };
    if (id === null) delete next[name]; else next[name] = id;
    settle(last_read.current.work, last_read.current.got, next);
  };

  // 12/8 채채: 다른 제품 자료로 막힌 파일을 담당자가 이 제품 자료라고 확인하면 풀어서, 다른 파일과 값이 다른 칸은 위 '충돌'에서 고르게 한다
  const trust_file = (i: number) => start(async () => {
    const it = items[i]; if (!it?.result) return;
    if (it.result.excluded_kind !== 'product') { setItems((cur) => enforce_name(cur.map((x, j) => (j === i ? { ...x, trusted: true } : x)))); return; }
    let r: Awaited<ReturnType<typeof read_material>>;
    try { r = await read_material(target, it.clean, it.masks, it.name.split(' · ')[0], scope, Boolean(it.from_image), true); } catch { setNotice([READ_FAILED]); return; }
    const changes = r.changes.map((change) => ({ ...change, material_source: it.name, material_group: i }));
    setItems((cur) => {
      // 담당자가 이 제품 자료라고 했으니 '다른 제품 자료일 가능성' 보류는 붙이지 않는다 (대신 TRUST_HOLD로 하나씩 고름)
      const files = cur.map((x, j) => ({ changes: j === i ? changes : (x.result?.changes ?? []), others: [] as string[] }));
      const own = find_holds(files)[i];
      // 먼저 '다른 제품'으로 막아 두고 enforce_name이 trusted를 보고 풀면서 충돌 · 체크를 다시 계산한다
      // 단위 · 조건 보류만 남기고('같은 칸이 앞 파일에도 있음'은 아래에서 충돌로 다시 계산), 나머지는 NAME_HOLD로 두었다가 enforce_name이 푼다
      const hold = Object.fromEntries(changes.map((c) => [c.key, [COND_HOLD, UNIT_HOLD, SRC_HOLD].includes(own[c.key]) ? own[c.key] : NAME_HOLD]));
      const next = enforce_name(cur.map((x, j) => (j === i ? { ...x, trusted: true, picked: [], hold, result: { changes, warnings: r.warnings, excluded_reason: r.excluded_reason, excluded_kind: r.excluded_kind } } : x)));
      // 푼 파일과 값이 다른 칸은 다른 파일에서도 체크를 풀어, 위 '자료마다 값이 다릅니다'에서 사람이 고르게 한다 (처음 읽을 때와 같은 규칙)
      const clash = new Set(Object.entries(next[i].hold).filter(([, v]) => v === CONFLICT_HOLD).map(([k]) => k));
      return next.map((x, j) => (j === i || !clash.size ? x : {
        ...x, picked: x.picked.filter((k) => !clash.has(k)),
        hold: { ...x.hold, ...Object.fromEntries((x.result?.changes ?? []).filter((c) => clash.has(c.key) && x.hold[c.key] !== UNIT_HOLD && x.hold[c.key] !== SRC_HOLD).map((c) => [c.key, CONFLICT_HOLD])) },
      }));
    });
  });

  // 이미 가림을 확인한 자료는 확인 화면 없이 바로 읽는다
  const auto_sent = useRef(false);
  useEffect(() => {
    if (auto_sent.current || !prepared || !files.every((f) => prepared[f.name])) return;
    auto_sent.current = true; send();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (phase === 'results') {
    const shown = items.filter((it) => it.result);
    const { accepted, blocked } = validate_import_selection(target.form, items.map((it) => it.result?.changes.filter((c) => it.picked.includes(c.key)) ?? []));
    const total = accepted.reduce((n, changes) => n + changes.length, 0);
    // 같은 칸이 여러 파일에 있는 경우: 어느 칸이 어느 파일에 있는지, 값이 서로 다른지 알려 준다
    const by_key = new Map<string, { label: string; scope: string; current: string | null; files: { idx: number; name: string; value: string; comparable: string }[] }>();
    // 제품명이 달라 빠진 파일은 제품명 칸만 비교한다 (그 파일의 다른 값은 충돌로 보지 않는다)
    shown.forEach((it) => it.result!.changes.filter((c) => /:name_ko$/.test(c.key) || !Object.values(it.hold).some((v) => v === NAME_HOLD || v === FLAVOR_HOLD)).forEach((c) => {
      const e = by_key.get(c.key) ?? { label: c.label, scope: c.scope, current: c.current, files: [] };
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
    const pick_group = (gi: number) => setItems((cur) => enforce_name(cur.map((it, j) => { const k = name_key(it); if (!k) return it; return groups[gi].idx.includes(j) ? { ...it, picked: [...new Set([...it.picked, k])], unpicked: (it.unpicked ?? []).filter((x) => x !== k) } : { ...it, picked: it.picked.filter((x) => x !== k) }; })));
    const need_product = groups.length >= 2 && picked_group < 0;
    const conflicts = need_product ? [] : dups.filter((d) => d.differ && !/:name_ko$/.test(d.key) && !shown.some((it) => it.hold[d.key] === UNIT_HOLD || it.hold[d.key] === SRC_HOLD));   // 단위가 바뀐 구성품의 영양값 · 출처는 충돌 화면에서 고르지 못하게 한다 (기준 선택으로만)
    const packaging_keys = new Set(['units_per_ctn', 'unit_gross_g', 'ctn_net_kg', 'ctn_gross_kg', 'ctn_size', 'pallet_ctn_count']);
    const packaging = conflicts.filter((d) => packaging_keys.has(d.key.split(':').at(-1) ?? ''));
    const packaging_files = [...new Set(packaging.flatMap((d) => d.files.map((f) => f.idx)))];
    const pick_packaging = (file: number) => setItems((cur) => enforce_name(cur.map((it, j) => {
      const is_packaging = (key: string) => packaging_keys.has(key.split(':').at(-1) ?? '');
      return { ...it, picked: [...it.picked.filter((key) => !is_packaging(key)),
        // 12/10 PR #50 6차 스스로 점검: 한 파일의 포장값을 한꺼번에 고르면 그 파일에서 근거가 없어 보류된 값(입수 77 등)도 같이 체크됐다 → 보류된 칸은 빼고 고른다
        ...(j === file ? it.result?.changes.filter((c) => is_packaging(c.key) && !c.hold && (!it.hold[c.key] || it.hold[c.key] === CONFLICT_HOLD)).map((c) => c.key) ?? [] : [])],
        // 담당자가 이 파일의 포장값을 직접 골랐으니 그 칸의 '직접 해제' 기억은 지운다
        unpicked: j === file ? (it.unpicked ?? []).filter((key) => !is_packaging(key)) : it.unpicked };
    })));
    const both = dups.filter((d) => d.differ && shown.filter((it) => it.picked.includes(d.key)).length > 1);
    const known_comps = target.form.comps.filter((c) => c.name.trim());
    // 구성품 정리 표: 읽은 그대로의 새 구성품마다 '새로 만들기' 또는 '같은 구성품에 합치기'
    const merged_to = new Map(merged.map((m) => [m.from, m] as const));
    const comp_rows = raw_comps.map((rc) => {
      const into = merged_to.get(rc.name);
      const gets = merged.filter((m) => m.to === rc.name).map((m) => m.from);
      // 합칠 곳: 이미 있는 구성품 + 다른 말(한국어 ↔ 영어)로 적힌 다른 자료의 새 구성품. 같은 한국어끼리는 다른 구성품으로 본다
      const options = [
        ...known_comps.map((c) => ({ value: c.id, label: `${c.name} (이미 있는 구성품)` })),
        ...raw_comps.filter((o) => o.name !== rc.name && has_hangul(o.name) !== has_hangul(rc.name) && !merged_to.has(o.name)).map((o) => ({ value: `${NEW_COMP_PREFIX}${o.name}`, label: o.name })),
      ];
      return { ...rc, into, gets, options, value: comp_choice[rc.name] ?? (into ? (known_comps.find((c) => c.name === into.to)?.id ?? `${NEW_COMP_PREFIX}${into.to}`) : '') };
    });
    const file_previews = shown.map((it) => {
      const i = items.indexOf(it); const cs = it.result!.changes;
      const visible_reason = it.result!.excluded_reason ?? (cs.length && cs.every((c) => it.hold[c.key] === NAME_HOLD || it.hold[c.key] === PENDING_HOLD || it.hold[c.key] === FLAVOR_HOLD) ? it.hold[cs[0].key] : undefined);
      const out = Boolean(visible_reason);
      // 이름 검사로 막힌 파일만 풀 수 있다 (제품 먼저 선택 · 영양 기준 · 시료 번호 문제는 풀어도 못 읽음)
      const trustable = out && !it.trusted && (it.result!.excluded_kind === 'product'
        || (!it.result!.excluded_reason && cs.every((c) => it.hold[c.key] === NAME_HOLD || it.hold[c.key] === FLAVOR_HOLD)));
      const nutrition_ids = [...new Set(cs.filter((c) => it.hold[c.key] === UNIT_HOLD || it.hold[c.key] === SRC_HOLD)
        .map((c) => nutrition_component(c.key)).filter((id) => id !== undefined))];
      // 12/8 채채: 담당자가 푼 파일(TRUST_HOLD)도 전체 선택으로 한 번에 고를 수 있게. 적용 제외 · 충돌 · 단위 보류 줄은 빼고 고른다
      const general_keys = cs.filter((c) => (!it.hold[c.key] || it.hold[c.key] === TRUST_HOLD) && !import_value_issue(c) && !blocked.get(c)
        && !nutrition_ids.includes(nutrition_component(c.key) ?? '')).map((c) => c.key);
      // 12/12 채채: 주의 문구가 붙은 줄은 전체 선택에 안 들어가 하나하나 눌러야 했다 → 따로 한 번에 고르는 단추
      const caution_keys = cs.filter((c) => bulk_caution(it.hold[c.key]) && !import_value_issue(c) && !blocked.get(c)
        && !nutrition_ids.includes(nutrition_component(c.key) ?? '')).map((c) => c.key);
      const caution_all = caution_keys.length > 0 && caution_keys.every((key) => it.picked.includes(key));
      const is_open = active_file === i;
      const issues = cs.flatMap((change) => {
        const reason = blocked.get(change) ?? import_value_issue(change);
        return reason ? [{ change, reason }] : [];
      });
      const fill = fill_summary(cs);
      // 12/8 채채: 같은 자료를 또 올리면 빈 칸이 안 줄어듦 → 빈 칸을 몇 개 채우는지 미리 보여 준다
      const summary = out ? '적용 대상 아님' : `적용 ${accepted[i].length}개 · 제외 ${issues.length}개 · ${cs.length && fill.same === cs.length ? '모두 이미 있는 값' : [`빈 칸 ${fill.new}개 채움`, fill.same ? `같은 값 ${fill.same}` : '', fill.changed ? `바뀜 ${fill.changed}` : ''].filter(Boolean).join(' · ')}`;
      const visible_rows = only_issues ? issues.map(({ change }) => change) : cs;
      const nutrition_cards = (out ? [] : nutrition_ids).map((id) => {
        const rows = cs.filter((c) => nutrition_component(c.key) === id);
        const bases = new Set(rows.flatMap((c) => [...infer_basis(it, c)]));
        const to = new_unit(items, rows[0].key) ?? target.form.comps.find((comp) => comp.id === id)?.unit;
        const [basis] = bases;
        const reason = bases.size > 1 ? '100g당과 100mL당이 섞여 적용 불가'
          : !basis || rows.some((c) => c.material_nutrition_bases?.length === 0) ? '자료의 영양 기준 확인 불가'
          : !to ? '구성품의 양과 단위 먼저 선택'
          : basis !== to ? `자료는 100${basis}당. 100${to}당 영양표 필요`
          : !rows.some((c) => c.key.endsWith(':nutrition_source') && c.value?.trim()) ? '영양표 출처 확인 불가' : null;
        const proposed = items.map((file, index) => [
          ...(file.result?.changes.filter((c) => file.picked.includes(c.key) && nutrition_component(c.key) !== id) ?? []),
          ...(index === i ? rows : []),
        ]);
        const checked = reason ? null : validate_import_selection(target.form, proposed);
        // 12/10 PR #50 6차 스스로 점검: '영양표 N개 선택'이 자료에서 근거를 못 찾아 보류된 값(다른 구역 · 다른 숫자)까지 한꺼번에 체크했다 → 읽을 때 보류된 값은 하나씩 체크한다
        const eligible = checked?.accepted[i].filter((c) => nutrition_component(c.key) === id && !c.hold) ?? [];
        const exclusion = reason ?? rows.map((c) => checked?.blocked.get(c)).find(Boolean);
        const selected = accepted[i].filter((c) => nutrition_component(c.key) === id).length;
        const already_registered = target.form.comps.some((comp) => comp.id === id);
        const confirmation_note = already_registered
          ? '구성품 단위 변경 후보 있음. 적용할 영양표 확인 후 선택'
          : '새 구성품: 양의 단위와 영양표 기준 확인 후 선택';
        const choose = (keys: string[]) => setItems((current) => enforce_name(current.map((file, index) => ({
          ...file,
          picked: keys.length || index === i
            ? file.picked.filter((key) => nutrition_component(key) !== id).concat(index === i ? keys : [])
            : file.picked,
          // 영양표를 직접 골랐으니 고른 칸의 '직접 해제' 기억은 지운다
          unpicked: index === i ? (file.unpicked ?? []).filter((key) => !keys.includes(key)) : file.unpicked,
        }))));
        const action = eligible.length > 0 ? (
            <button type="button" className={cx(ui.btnSmallSecondary)} onClick={() => choose(selected === eligible.length ? [] : eligible.map((c) => c.key))}>
              {selected === eligible.length ? '영양표 선택 해제' : `영양표 ${eligible.length}개 선택`}
            </button>
        ) : null;
        const title = `${rows[0].scope.trim().replace(/\s*\(새 구성품\)$/, '') || target.form.comps.find((comp) => comp.id === id)?.name || '구성품'} 영양표${basis && bases.size === 1 ? ` (100${basis}당)` : ''}`;
        // 12/9 채채: 상세에서 '영양표 N개 선택'이 오른쪽 위 구석에 있어 찾기 어려움 → 표 바로 위 눈에 띄는 띠로
        const banner = (
          <div key={`banner-${id}`} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem 1rem', margin: '0 0 0.5rem', padding: '0.625rem 0.75rem', borderRadius: '0.5rem', border: `1px solid ${selected ? '#185b48' : '#e5c07b'}`, background: selected ? '#eef6f2' : '#fff8e6', fontSize: '0.875rem' }}>
            <div style={{ minWidth: 0 }}>
              <p style={{ margin: 0, fontWeight: 700 }}>{title} · {selected ? `✓ ${selected}개 넣기로 함` : `${eligible.length || rows.length}개는 한 번에 고르는 항목`}</p>
              <p style={{ margin: '0.125rem 0 0', fontSize: '0.75rem', color: '#55615b' }}>
                {reason || !eligible.length ? (exclusion ?? '적용할 영양값 없음')
                  : selected ? '아래 표에서 ✓ 적용으로 보이는 줄이 들어감. 빼려면 오른쪽 단추를 누르기.'
                  : `아래 표에서 '미선택'으로 보이는 영양 줄은 하나씩 체크하지 않고 이 단추로 한꺼번에 넣음. ${confirmation_note}`}
              </p>
            </div>
            {action}
          </div>
        );
        return { id, action, banner, note: (
          <div key={id} className={cx(`mb-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-md border px-3 py-2 text-sm ${selected ? 'border-primary bg-primary_tint' : 'border-slate-200 bg-slate-50'}`)}>
            <div className={cx("min-w-0")}>
              <p className={cx("font-semibold")}>{rows[0].scope.trim() || target.form.comps.find((comp) => comp.id === id)?.name || '구성품'} · 영양표{basis && bases.size === 1 ? ` (100${basis}당)` : ''}</p>
              {reason || !eligible.length
                ? <p className={cx("text-xs text-amber-800")}>{exclusion ?? '적용할 영양값 없음'}</p>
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
          <button type="button" aria-expanded={is_open} aria-controls={is_open ? "material-file-details" : undefined} onClick={() => show_file(is_open ? null : i)} className={cx(styles.file_button, `mb-1 rounded-md px-3 py-2 text-sm font-semibold ${is_open ? 'bg-primary_tint ring-1 ring-primary' : 'bg-slate-50 hover:bg-slate-100'}`)}>
            <span className={styles.file_name}>{shown_name(items, i)}</span>
            <span className={cx(styles.file_action, "text-xs font-normal text-slate-500")}>{is_open ? '닫기' : '상세 보기'}</span>
            <span className={cx(styles.file_meta, "text-xs font-normal text-slate-500")}>읽은 값 {cs.length}개 · {summary}</span>
          </button>
          {visible_reason && (is_open || trustable) && <div className={cx("mb-2 rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-600")}>
            <p>{visible_reason}</p>
            {trustable && <div style={{ marginTop: '0.4rem', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.5rem' }}>
              <button type="button" disabled={pending} className={cx(ui.btnSmallSecondary)} onClick={() => trust_file(i)}>{pending ? '다시 읽는 중…' : '이 제품 자료로 읽기'}</button>
              <span>같은 칸 값이 다른 파일과 다르면 위에서 어느 값을 쓸지 고르게 됨</span>
            </div>}
          </div>}
          {!out && issues.length > 0 && <div className={cx("mb-2 px-1")}>
            <button type="button" className={cx(ui.btnSmallSecondary)} onClick={() => show_file(i, true)}>제외 항목 보기 ({issues.length}개)</button>
          </div>}
          {nutrition_cards.map(({ note }) => note)}
        </div>), details: is_open ? <>
          <div className={styles.details_header}>
            <h4 className={cx("text-sm font-bold")}>{shown_name(items, i)}</h4>
            <div className={cx("flex flex-wrap justify-end gap-2")}>
              {only_issues && <button type="button" className={cx(ui.btnSmallSecondary)} onClick={() => setOnlyIssues(false)}>전체 항목 보기</button>}
              {!only_issues && caution_keys.length > 0 && <button type="button" title="주의 문구를 읽고 값이 맞을 때 선택" className={cx(ui.btnSmallSecondary)}
                onClick={() => patch(i, { picked: [...it.picked.filter((key) => !caution_keys.includes(key)), ...(caution_all ? [] : caution_keys)] })}>{caution_all ? `주의 줄 ${caution_keys.length}개 선택 해제` : `주의 줄 ${caution_keys.length}개도 선택`}</button>}
              <button type="button" aria-label="파일 상세 닫기" className={cx(ui.btnSmallSecondary)} onClick={() => show_file(null)}>닫기</button>
            </div>
          </div>
          {!only_issues && nutrition_cards.map(({ banner }) => banner)}
          {it.result!.warnings.filter((w) => w !== visible_reason && !w.startsWith('AI 키')).map((w) => <p key={w} className={cx("mb-1 rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-700")}>{w}</p>)}
          {visible_rows.length === 0 ? (
            <p className={cx("rounded-lg bg-white px-4 py-4 text-center text-sm text-slate-500 ring-1 ring-slate-200")}>{only_issues ? '제외된 항목 없음' : '이 파일에서 읽은 값 없음'}</p>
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
                    <th className={cx("w-10 px-3 py-2")}><input type="checkbox" aria-label="적용할 수 있는 항목 모두 선택" title="적용 제외 줄과 값 고르기 줄은 빼고 모두 선택" disabled={general_keys.length === 0} checked={general_keys.length > 0 && general_keys.every((key) => it.picked.includes(key))} onChange={(e) => patch(i, { picked: [...it.picked.filter((key) => !general_keys.includes(key)), ...(e.target.checked ? general_keys : [])] })} /></th>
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
                        // 12/8 채채: 적용 제외(영양 기준 등)인데 체크된 채 보였다 → 제외면 체크 해제 · 잠금 (같은 칸 값 둘 중 고르기만 체크 유지)
                        : <input type="checkbox" aria-label={c.label} disabled={Boolean(issue && issue !== PICK_ONE) || it.hold[c.key] === COND_HOLD} checked={it.picked.includes(c.key) && !(issue && issue !== PICK_ONE)} onChange={() => patch(i, { picked: it.picked.includes(c.key) ? it.picked.filter((k) => k !== c.key) : [...it.picked, c.key] })} />}</td>
                      <td className={cx("break-words px-3 py-2 text-slate-600")}>{c.scope}</td>
                      <td className={cx("break-words px-3 py-2 font-semibold")}>{c.label}</td>
                      <td className={cx("px-3 py-2 text-slate-500")}>{c.current ?? '—'}</td>
                      <td className={cx("whitespace-pre-line px-3 py-2")}>{c.value ?? <span className={cx("text-slate-600")}>{ANSWER_LABEL[c.answer]}</span>}
                        {c.restored && <span className={cx("mt-1 block text-xs text-slate-500")}>가린 값 복원</span>}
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
          <div className={cx("mb-3 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-800")}>
            <div className={cx("font-semibold")}>서로 다른 제품 자료가 섞임. 등록할 제품 하나 선택</div>
            <p className={cx("mt-1 text-xs")}>선택하지 않은 제품의 값은 제외. 다른 제품은 따로 등록</p>
            <div className={cx("mt-2 space-y-1")}>
              {groups.map((g, gi) => (
                <label key={g.name} className={cx("flex items-start gap-2")}>
                  <input type="radio" name="product_pick" className={cx("mt-1")} checked={picked_group === gi} onChange={() => pick_group(gi)} />
                  <span><b>{g.name}</b> <span className={cx("text-xs text-slate-600")}>· 파일 {g.idx.length}개</span></span>
                </label>
              ))}
            </div>
          </div>
        )}
        {comp_rows.length > 0 && (
          <section className={cx("mb-3 rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800")}>
            <p className={cx("font-semibold")}>자료에 나온 새 구성품 · {comp_rows.length}개</p>
            <p className={cx("mb-2 text-xs text-slate-600")}>
              {known_comps.length ? '이 제품에 아직 없는 구성품임.' : '새 제품이라 자료에 나온 구성품을 모두 새로 만듦.'}
              {' '}같은 구성품이 영어와 한국어처럼 이름만 다르게 나왔으면 &lsquo;처리&rsquo;에서 합칠 구성품을 고르기. 합치면 두 자료의 값이 한 구성품에 들어가고 이름은 합친 쪽 이름을 씀.
            </p>
            <div className={styles.pick_list}>
              {comp_rows.map((r) => (
                <div key={r.name} className={styles.pick_row}>
                  <div className={styles.pick_label}>{r.name}<span className={styles.pick_scope}>{r.files.map((i) => shown_name(items, i)).join(' · ')}</span></div>
                  <div style={{ display: 'grid', gap: '0.25rem', minWidth: 0 }}>
                    {r.options.length > 0 || r.into ? (
                      <select aria-label={`${r.name} 처리`} value={r.value} onChange={(e) => choose_comp(r.name, e.target.value)} style={{ maxWidth: '22rem', fontSize: '0.8125rem', padding: '0.25rem 0.375rem', border: '1px solid #cbd5d0', borderRadius: '0.375rem', background: '#fff' }}>
                        <option value="">새 구성품으로 만들기</option>
                        {r.into && !r.options.some((o) => o.value === r.value) && <option value={r.value}>{r.into.to}에 합치기</option>}
                        {r.options.map((o) => <option key={o.value} value={o.value}>{o.label}에 합치기</option>)}
                      </select>
                    ) : <span className={cx("text-slate-700")}>새 구성품으로 만듦</span>}
                    <span className={cx("text-xs text-slate-500")}>
                      {r.into ? `${r.into.auto ? '이름 뜻이 같아 자동으로 합침. ' : ''}값은 ${r.into.to} 칸에 들어감`
                        : r.gets.length ? `${r.gets.join(' · ')} 값도 여기에 들어감`
                        : '저장하면 구성품 탭에 새로 생겨요'}
                      {r.into?.auto && <> · <button type="button" onClick={() => choose_comp(r.name, '')} style={{ background: 'none', border: 0, padding: 0, color: '#185b48', fontWeight: 600, cursor: 'pointer', font: 'inherit' }}>다른 구성품</button></>}
                    </span>
                  </div>
                </div>
              ))}
            </div>
            {Object.keys(comp_choice).length > 0 && <p className={cx("mt-1 text-xs text-slate-500")}>처리를 바꾸면 아래에서 고른 값이 처음 상태로 돌아가요.</p>}
          </section>
        )}
        {conflicts.length > 0 && (
          <section className={cx("mb-3 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-800")}>
            <p className={cx("font-semibold")}>자료마다 값이 다름 · {conflicts.length}개 항목</p>
            <p className={cx("mb-2 text-xs text-slate-600")}>항목마다 쓸 값 하나를 고르기. 보류하면 이번에는 넣지 않고 지금 값(빈 칸이면 빈 칸) 그대로 둠.</p>
            {packaging_files.length > 1 && (
              <div className={cx("mb-2")}>
                <p className={cx("text-xs text-slate-600")}>포장 값(입수, 중량, 크기)은 한 파일 것으로 한꺼번에 고를 수 있음.</p>
                {packaging_files.map((idx) => <button key={idx} type="button" className={cx(ui.btnSmallSecondary)} onClick={() => pick_packaging(idx)}>{shown_name(items, idx)} 포장값 사용</button>)}
              </div>
            )}
            <div className={styles.pick_list}>
              {conflicts.map((d) => {
                const chosen = d.files.find((f) => items[f.idx].picked.includes(d.key))?.idx ?? -1;
                const pick = (idx: number | null) => setItems((cur) => enforce_name(cur.map((it, j) => ({ ...it, picked: it.picked.filter((k) => k !== d.key).concat(idx === j ? [d.key] : []), unpicked: (it.unpicked ?? []).filter((k) => k !== d.key) }))));
                const group = `conflict_${d.key}`;
                // 제품 칸은 '새 제품' 같은 제품 이름을 따로 안 보이고, 구성품 칸만 어느 구성품인지 적는다
                const comp_scope = d.key.startsWith('component:') ? d.scope.replace(/\s*\(새 구성품\)$/, '') : '';
                return (
                  <div key={d.key} role="radiogroup" aria-label={d.label} className={styles.pick_row}>
                    <div className={styles.pick_label}>{d.label.replace(/\s*\(.*\)\s*$/, '')}{comp_scope && <span className={styles.pick_scope}>{comp_scope}</span>}</div>
                    <div className={styles.pick_options}>
                      {d.files.map((f) => (
                        <label key={f.idx} className={styles.pick_option} data-on={chosen === f.idx}>
                          <input type="radio" name={group} checked={chosen === f.idx} onChange={() => pick(f.idx)} />
                          <b className={styles.pick_value}>{f.value}</b>
                          <span className={styles.pick_file} title={f.name}>{f.name}</span>
                        </label>
                      ))}
                      <label className={styles.pick_option} data-on={chosen < 0} data-keep="true">
                        <input type="radio" name={group} checked={chosen < 0} onChange={() => pick(null)} />
                        <span className={styles.pick_value}>보류</span>
                        <span className={styles.pick_file}>{d.current ? `지금 값 ${d.current} 유지` : '이번엔 넣지 않음'}</span>
                      </label>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}
        {shown.some((it) => Object.keys(it.hold).length > 0) && <p className={cx("mb-3 text-xs text-slate-600")}>파일 상세에서 적용할 항목과 제외 사유를 확인할 수 있음.</p>}
        {shown.some((it) => it.result!.warnings.some((w) => w.startsWith('AI 키가 없어'))) && <p className={cx("mb-3 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800")}>AI 키 없음: 시연용 코드 읽기. &quot;항목 이름 + 값&quot; 형식만 읽어 실제 AI보다 누락 가능.</p>}
        <div className={active_file === null ? undefined : styles.preview}>
          <div className={cx(styles.file_list, "min-w-0 space-y-3")}>{file_previews.map(({ summary }) => summary)}</div>
          {active_file !== null && (
            <section ref={details_ref} id="material-file-details" aria-label="선택한 파일 상세" className={cx(styles.details, "rounded-lg border border-slate-200 p-2")}>

              {file_previews.find(({ details }) => details)?.details}
            </section>
          )}
        </div>
        <div className={cx("mt-4 flex items-center justify-between gap-3")}>
          <button onClick={() => { if (before_split) setItems(before_split); show_file(null); setPhase('review'); }} className={cx("text-sm text-slate-500 hover:underline")}>← 가린 글로 돌아가기</button>
          <div className={cx("flex items-center gap-3")}>
            {both.length > 0 && <span className={cx("text-xs text-amber-700")}>같은 칸에 다른 값이 선택됨({both.map((d) => d.label).slice(0, 3).join(', ')}). 하나를 고를 때까지 해당 칸 제외.</span>}
            <span className={cx("text-xs text-slate-500")}>선택한 {total}개 중 새로 채우거나 바뀐 값은 저장 후 확인 필요.</span>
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

  if (crop_index !== null && files[crop_index]) {
    return <div>
      <p className={cx("mb-2 text-sm font-semibold")}>{shown_name(items, crop_index)}</p>
      <ImageCropper file={files[crop_index]} notice={IMAGE_SEND_NOTICE} onSend={(pieces) => transcribe(crop_index, pieces)} onCancel={() => setCropIndex(null)} />
    </div>;
  }

  const preparing = items.some((it) => it.state === 'prep');
  const flagged = items.filter((it) => it.warnings.length > 0 && it.state === 'ready').length;
  const review_index = active_file;
  return (
    <div>
      <p className={cx("text-sm text-slate-600")}>파일마다 <b>상세 보기</b>를 눌러 원래 글과 AI로 보낼 글을 비교. 확인한 파일만 AI로 읽음.</p>
      <div className={cx(review_index !== null && styles.preview, "mt-3")}>
      <ul className={cx(styles.file_list, "divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white")}>
        {items.map((it, i) => (
          <li key={it.name + i} className={cx("px-3 py-2")}>
            <button type="button" disabled={it.state === 'prep' || it.state === 'ask'} aria-expanded={review_index === i} onClick={() => show_file(review_index === i ? null : i)} className={cx(styles.file_button, review_index === i && "text-primary")}>
              <span className={cx(styles.file_name, "text-sm font-semibold")}>{it.name}</span>
              <span className={cx(styles.file_action, "text-xs text-slate-600")}>{review_index === i ? '닫기' : '상세 보기'}</span>
              {!(it.state === 'ready' && it.warnings.length === 0 && needs_check(it)) && <span className={cx(styles.file_meta, "text-xs")}>
                {it.state === 'prep' ? <span className={cx("text-slate-500")}>가리는 중…</span>
                  : it.state === 'ask' ? <span className={cx("text-amber-700")}>사진이라 AI 전송 전 확인 필요</span>
                  : it.state === 'failed' ? <span className={cx("text-rose-700")}>읽기 불가</span>
                  : it.warnings.length > 0 ? <span className={cx("text-amber-700")}>확인 필요</span>
                  : <span className={cx("text-slate-600")}>가림 0곳</span>}
              </span>}
            </button>
            {it.state === 'ask' && (
              <div className={cx("mt-2 rounded-md bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-900")}>
                {IMAGE_SEND_NOTICE}
                <div className={cx("mt-2")}>{is_image_file(files[i])
                  ? <button type="button" className={cx(ui.btnSmallSecondary)} onClick={() => setCropIndex(i)}>자르고 AI로 보내기</button>
                  : <button type="button" className={cx(ui.btnSmallSecondary)} onClick={() => transcribe(i)}>AI로 보내기</button>}</div>
              </div>
            )}
            {it.state === 'ready' && it.warnings.length === 0 && needs_check(it) && (
              <div className={popup.check_row}>
                <span className={cx("text-slate-600")}>{it.from_image ? `사진에서 받아 적음 · 가림 ${it.removed.length + it.manual.length}곳` : `가림 ${it.removed.length + it.manual.length}곳`}</span>
                <span className={it.confirmed ? popup.ok : popup.todo}>{it.confirmed ? '확인함' : '확인 전, 상세 보기에서 확인'}</span>
              </div>
            )}
            {it.state === 'ready' && product_sections[i].length >= 2 && <label className={cx("my-2 flex flex-wrap items-center gap-2 text-sm")}>
              가져올 제품
              <select className={cx("max-w-full rounded-md border border-slate-300 bg-white px-2 py-1")} value={it.selected_product ?? ''}
                onChange={(event) => patch(i, { selected_product: event.target.value === '' ? undefined : Number(event.target.value) })}>
                <option value="">제품 선택</option>
                {product_sections[i].map(({ product }, index) => <option key={index} value={index}>{product}</option>)}
              </select>
              <span className={cx("text-xs text-slate-500")}>선택한 제품 구간만 읽음.</span>
            </label>}
          </li>
        ))}
      </ul>
      {review_index !== null && <section ref={details_ref} aria-label="선택한 파일 가림 상세" className={cx(styles.details, "min-w-0 rounded-lg border border-slate-200 p-3")}>
        {items.map((it, i) => i === review_index ? <div key={it.name + i}>
          <div className={styles.details_header}>
            <h4 className={cx("text-sm font-semibold")}>{it.name}</h4>
            <button type="button" className={cx(ui.btnSmallSecondary)} onClick={() => show_file(null)}>상세 닫기</button>
          </div>
            {it.state === 'failed' && <ul className={cx("mt-2 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800")}>{it.warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
            {it.state === 'ready' && (
              <div className={cx("mt-2")}>
                {it.from_image && <p className={cx("mb-2 rounded-md bg-sky-50 px-3 py-2 text-xs text-sky-900")}>{IMAGE_READ_NOTE}</p>}
                <MaterialReviewText original={it.original} clean={it.clean} source_file={it.from_image ? files[i] : null} source_pieces={it.pieces} check_leftovers={!it.from_image} known_names={known_names} area={(el) => { areas.current[i] = el; }} onMask={() => mask_selection(i)}
                  onEdit={(value) => patch(i, { clean: value, warnings: [], confirmed: false, selected_product: undefined, result: undefined })} />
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
                {it.warnings.length === 0 && needs_check(it) && (
                  <label className={popup.confirm_box}>
                    <input type="checkbox" checked={it.confirmed} onChange={(e) => patch(i, { confirmed: e.target.checked })} />
                    가린 글을 확인함. 이 글만 AI로 보냄
                  </label>
                )}
              </div>
            )}
        </div> : null)}
      </section>}
      </div>
      {notice.length > 0 && <ul className={cx("mt-3 rounded-md bg-amber-50 px-4 py-3 text-sm text-amber-800")}>{notice.map((w) => <li key={w}>{w}</li>)}</ul>}
      <div className={cx("mt-4 flex items-center justify-between gap-3")}>
        <button onClick={onBack} className={cx("text-sm text-slate-500 hover:underline")}>{scope ? '← 자료 다시 고르기' : '← 종류별로 올리기'}</button>
        <div className={cx("flex items-center gap-3")}>
          {flagged > 0 && <span className={cx("text-xs text-amber-700")}>확인 필요 {flagged}개</span>}
          <button disabled={pending || preparing || needs_product || sendable.length === 0} onClick={send} className={cx(ui.btnPrimary)}>
            {pending ? 'AI가 읽는 중…' : preparing ? '가리는 중…' : `확인한 ${sendable.length}개 읽기`}
          </button>
        </div>
      </div>
    </div>
  );
}
