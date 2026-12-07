'use client';
// 자료 읽기 (Claude, 11/28 캔버스 D): ① 글 붙여넣기 · 파일 → ② 원래 글 | 가린 글(직접 더 가리기) → ③ 읽은 값 고르기
// 새 제품 등록 · 수정 화면의 [+ 자료 더 올리기] 팝업과 자료 올리기 화면(글 모드)이 같이 쓴다.
import { MaterialReviewText } from './material_review_text';
import { useEffect, useRef, useState, useTransition, type ReactNode } from 'react';
import { cx, ui } from '@/components/ui';
import { Modal } from '@/components/ui/modal';
import { next_manual_token } from '@/features/products/components/batch_flow';
import { split_by_product } from '@/features/products/product_split';
import { prepare_material, read_material } from '@/features/products/save';
import { BatchFlow, type Prepared } from './batch_flow';
import { FILE_ACCEPT, IMAGE_GUIDANCE, IMAGE_READ_NOTE, IMAGE_SEND_NOTICE, MAX_UPLOAD_BYTES, READ_FAILED, TOO_BIG, is_image_file, material_file_issue } from './upload_limits';
import { shrink_image } from './shrink_image';
import { ImageCropper, type Piece } from './image_cropper';
import { find_holds, COND_HOLD, SRC_HOLD, UNIT_HOLD } from '@/features/products/holds';
import type { Change } from '@/features/products/change';
import { import_exclusions, import_value_issue, validate_import_selection, type ImportExclusion } from '@/features/products/import_validation';
import type { ProductForm } from '@/features/products/form';
import type { FormTab } from '@/features/products/fields';
import styles from './upload_popup.module.css';
import { FORM_TABS, TAB_LOOKS_FOR, TAB_NAME, tab_fill_status } from '@/features/products/scope';

const ANSWER_LABEL: Record<string, string> = {
  asking_supplier: '제조사에 확인 중', undecided: '아직 정하지 않음', not_applicable: '해당 없음', unknown: '모름', confirm: '지금 값이 맞음',
};
type Target = { form: ProductForm };

/** 올리면 안 되는 자료 (11/27 채채 결정, 11/28 짧게) */
export function ForbiddenNotice() {
  return (
    <div className={cx("rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-900")}>
      <div><b>업로드 금지:</b> 배합비 · 정확한 함량(%) · 원료 공급처 · 제조 방법 · 원가표</div>
      <div className={cx("text-amber-800")}>주소 · 연락처는 자동으로 가림. AI로 보내기 전에 가린 내용 확인 필요.</div>
    </div>
  );
}

export function DropZone({ onFiles, children, compact }: { onFiles: (f: File[]) => void; children?: ReactNode; compact?: boolean }) {
  const [over, setOver] = useState(false);
  return (
    <label onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); const fs = Array.from(e.dataTransfer.files ?? []); if (fs.length) onFiles(fs); }}
      style={compact ? { padding: '14px 20px' } : undefined}
      className={cx(`flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed px-6 py-8 text-center ${over ? 'border-primary bg-primary_tint' : 'border-slate-300 bg-white hover:border-primary'}`)}>
      <span className={cx("font-semibold")}>자료 파일을 끌어 놓거나 눌러서 고르기 (여러 개 가능)</span>
      <span className={cx("mt-1 text-xs text-slate-500")}>PDF · Word(.docx) · 엑셀 · HTML · 글 파일 · 사진 · 파일당 10MB(사진 30MB)</span>
      <span className={cx("mt-1 text-xs text-slate-500")}>{IMAGE_GUIDANCE}</span>
      {children}
      <input type="file" multiple accept={FILE_ACCEPT} className={cx("hidden")} onChange={(e) => { const fs = Array.from(e.target.files ?? []); if (fs.length) onFiles(fs); e.target.value = ''; }} />
    </label>
  );
}

export function ReadFlow({ target, file, scope, onPicked, applyLabel, onBack, onDirty }: {
  target: Target; file?: File | null; scope?: FormTab; onDirty?: (dirty: boolean) => void; onPicked: (changes: Change[], source: string, exclusions?: ImportExclusion[]) => Promise<void> | void; applyLabel: (n: number) => string; onBack?: () => void;
}) {
  const [text, setText] = useState('');
  const [original, setOriginal] = useState('');
  const [clean, setClean] = useState<string | null>(null);
  const [masks, setMasks] = useState<Record<string, string>>({});
  const [manual, setManual] = useState<string[]>([]);   // 직접 가린 표시들
  const [removed, setRemoved] = useState<string[]>([]);
  const [changes, setChanges] = useState<Change[] | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [hold, setHold] = useState<Record<string, string>>({});
  const [source, setSource] = useState('메일 · 메모 글');
  const [selected_product, setSelectedProduct] = useState<number>();
  const [image_wait, setImageWait] = useState<File | null>(null);   // 사진 · 스캔본: AI로 보내기 전 확인 대기
  const [from_image, setFromImage] = useState(false);
  const [source_file, setSourceFile] = useState<File | null>(null);   // 사진 · 스캔본 원본 (화면 대조용, 저장 안 함)
  const [source_pieces, setSourcePieces] = useState<{ url: string; text: string }[]>([]);   // 자른 조각과 조각별 받아 적은 글
  const [pending, start] = useTransition();
  const area = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { onDirty?.(clean !== null); }, [clean]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => onDirty?.(false), []); // eslint-disable-line react-hooks/exhaustive-deps

  const read = (f?: File, image_ok = false, pieces: Piece[] = []) => {
    const issue = f ? material_file_issue(f) : new TextEncoder().encode(text).byteLength > MAX_UPLOAD_BYTES ? TOO_BIG : undefined;
    if (issue) { setWarnings([issue]); return; }
    // 사진은 서버에 보내기 전에 먼저 'AI로 보내도 되는지' 확인받는다 (스캔 PDF는 서버가 알려 줌)
    if (f && is_image_file(f) && !image_ok) { setImageWait(f); setWarnings([]); return; }
    start(async () => {
      const fd = new FormData(); fd.append('text', f ? '' : text); if (image_ok) fd.append('image_ok', '1');
      if (f) {
        let sent = f;
        if (pieces.length) pieces.forEach((p) => fd.append('piece', p.file));
        else {
          if (is_image_file(f)) try { sent = await shrink_image(f); } catch { setWarnings(['사진을 열 수 없습니다. png · jpg로 다시 저장해 올려 주세요.']); return; }
          fd.append('file', sent);
        }
      }
      let r: Awaited<ReturnType<typeof prepare_material>>;
      try { r = await prepare_material(fd); } catch { setWarnings([READ_FAILED]); return; }
      if (r.needs_image_ok && f) { setImageWait(f); setWarnings([]); return; }
      setImageWait(null);
      setWarnings(r.warnings);
      if (!r.clean) return;
      setFromImage(r.from_image); setSourceFile(r.from_image && f ? f : null);
      setSourcePieces(pieces.map((p, i) => ({ url: p.url, text: r.piece_texts[i] ?? '' })));
      setSource(f?.name ?? '메일 · 메모 글');
      setOriginal(r.original); setClean(r.clean); setMasks(r.masks); setRemoved(r.removed); setManual([]); setChanges(null); setSelectedProduct(undefined);
      // 파일도 메일 · 메모처럼 AI로 보내기 전에 가린 내용을 한 번 확인한다 (리뷰 반영)
    });
  };
  // 팝업에서 파일을 골라 들어왔으면 바로 읽는다
  const first = useRef(file);
  useEffect(() => { if (first.current) read(first.current); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const mask_selection = () => {
    const el = area.current; if (!el || clean === null) return;
    // 화면 글(el.value) 기준으로 자른다 (줄바꿈 표기 차이로 위치가 어긋나지 않게)
    const v = el.value;
    const [a, b] = [el.selectionStart, el.selectionEnd];
    const picked_text = v.slice(a, b).trim();
    if (!picked_text) { setWarnings(['오른쪽 글에서 가릴 부분을 먼저 선택']); return; }
    const token = next_manual_token(masks, el.value);
    setSelectedProduct(undefined);
    setClean(v.slice(0, a) + v.slice(a, b).replace(picked_text, token) + v.slice(b));
    setMasks({ ...masks, [token]: picked_text }); setManual([...manual, token]); setWarnings([]); setChanges(null);
  };
  const unmask = (token: string) => {
    if (clean === null) return;
    setSelectedProduct(undefined);
    setClean(clean.replace(token, masks[token] ?? '')); setManual(manual.filter((t) => t !== token));
    const m = { ...masks }; delete m[token]; setMasks(m);
  };
  const sections = split_by_product(clean ?? '', false, false);
  const selected_section = sections[selected_product ?? -1];
  const send = () => start(async () => {
    if (sections.length >= 2 && !selected_section) return;
    let r: Awaited<ReturnType<typeof read_material>>;
    try { r = await read_material(target, selected_section?.text ?? clean ?? '', masks, source === '메일 · 메모 글' ? '' : source, scope, from_image); } catch { setWarnings([READ_FAILED]); return; }
    setWarnings(r.warnings);
    // AI를 부르지 못했으면(키 없음 · 차단 등) "읽은 값 0개" 대신 안내만 보여 준다
    if (r.changes.length === 0 && r.warnings.length > 0) return;
    // 다른 제품 자료 · 구성품 단위가 바뀌는 영양값은 미리 체크하지 않는다
    const h = find_holds([{ changes: r.changes, others: r.other_products ?? [] }])[0];
    setHold(h); setChanges(r.changes); setPicked(r.changes.filter((c) => !h[c.key]).map((c) => c.key));
  });

  const warn = warnings.length > 0 && <ul className={cx("mt-3 rounded-md bg-amber-50 px-4 py-3 text-sm text-amber-800")}>{warnings.map((w) => <li key={w}>{w}</li>)}</ul>;

  // 사진: 필요한 면만 자르고 돌린 뒤 보낸다 (12/7). 스캔 PDF는 아래 확인만
  if (clean === null && image_wait && is_image_file(image_wait)) {
    return (
      <div>
        <p className={cx("mb-2 text-sm font-semibold")}>{image_wait.name}</p>
        <ImageCropper file={image_wait} notice={IMAGE_SEND_NOTICE} busy={pending}
          onSend={(pieces) => read(image_wait, true, pieces)} onCancel={() => { setImageWait(null); setWarnings([]); }} />
        {warn}
      </div>
    );
  }

  if (clean === null && image_wait) {
    return (
      <div>
        <p className={cx("text-sm font-semibold")}>{image_wait.name}</p>
        <p className={cx("mt-2 rounded-md bg-amber-50 px-3 py-2 text-sm leading-relaxed text-amber-900")}>{IMAGE_SEND_NOTICE}</p>
        {warn}
        <div className={cx("mt-3 flex flex-wrap items-center justify-between gap-3")}>
          <button type="button" onClick={() => { setImageWait(null); setWarnings([]); }} className={cx("text-sm text-slate-500 hover:underline")}>← 다른 자료 고르기</button>
          <button disabled={pending} onClick={() => read(image_wait, true)} className={cx(ui.btnPrimary)}>{pending ? 'AI가 받아 적는 중…' : '확인했습니다 · AI로 받아 적기'}</button>
        </div>
      </div>
    );
  }

  if (clean === null) {
    return (
      <div>
        <textarea rows={8} value={text} onChange={(e) => setText(e.target.value)} placeholder={'거래처 메일 본문 · 사양서 내용 붙여 넣기\n예: 소스 1포 45mL, 원재료 사과퓨레(국산) …'}
          style={{ maxWidth: '100%', resize: 'vertical' }}
          className={cx("w-full rounded-md border border-slate-300 px-3 py-2 text-sm outline-none focus:border-primary")} />
        {warn}
        <div className={cx("mt-3 flex flex-wrap items-center justify-between gap-3")}>
          <div className={cx("flex items-center gap-3")}>
            {onBack && <button type="button" onClick={onBack} className={cx("text-sm text-slate-500 hover:underline")}>← 돌아가기</button>}
            <label className={cx(`${ui.btnSmallSecondary} cursor-pointer`)}>파일에서 글 가져오기
              <input type="file" accept={FILE_ACCEPT} className={cx("hidden")} onChange={(e) => { const f = e.target.files?.[0]; if (f) read(f); e.target.value = ''; }} />
            </label>
          </div>
          <button disabled={pending || !text.trim()} onClick={() => read()} className={cx(ui.btnPrimary)}>{pending ? '가리는 중…' : '가림 확인 →'}</button>
        </div>
        <p className={cx("mt-2 text-xs text-slate-500")}>{IMAGE_GUIDANCE}</p>
      </div>
    );
  }

  if (changes === null) {
    return (
      <div>
        {from_image && <p className={cx("mb-2 rounded-md bg-sky-50 px-3 py-2 text-sm text-sky-900")}>{IMAGE_READ_NOTE}</p>}
        <p className={cx("text-sm text-slate-600")}>AI 전송 내용: 오른쪽 글, 칸 이름, 지금 저장된 값. 구성품 제조원 · 단가 등 내부 값은 보내지 않음. 더 가릴 글은 오른쪽에서 선택 후 <b>[선택한 글 가리기]</b>. 가린 값은 AI 답을 받은 뒤 원래 값으로 복원.</p>
        <div className={cx("mt-3")}><MaterialReviewText original={original} clean={clean} area={area} onMask={mask_selection} source_file={source_file} source_pieces={source_pieces} check_leftovers={!from_image}
          onEdit={(value) => { setClean(value); setChanges(null); setSelectedProduct(undefined); }} /></div>
        <p className={cx("mt-2 text-xs text-slate-500")}>
          자동으로 가린 것 {removed.length}개: {removed.length ? removed.join(' · ') : '없음'}{manual.length > 0 && ` · 직접 가린 것 ${manual.length}곳`}
        </p>
        {manual.length > 0 && (
          <div className={cx("mt-2 flex flex-wrap gap-2")}>
            {manual.map((t) => (
              <span key={t} className={cx("inline-flex items-center gap-1 rounded-full bg-orange-100 px-2.5 py-0.5 text-xs text-orange-800")}>
                {t} = {(masks[t] ?? '').slice(0, 20)}{(masks[t] ?? '').length > 20 ? '…' : ''}
                <button type="button" onClick={() => unmask(t)} aria-label={`${t} 되돌리기`} className={cx("ml-1 font-bold")}>×</button>
              </span>
            ))}
          </div>
        )}
        {warn}
        {sections.length >= 2 && <label className={cx("mt-3 flex flex-wrap items-center gap-2 text-sm")}>
          가져올 제품
          <select className={cx("max-w-full rounded-md border border-slate-300 bg-white px-2 py-1")} value={selected_product ?? ''}
            onChange={(event) => setSelectedProduct(event.target.value === '' ? undefined : Number(event.target.value))}>
            <option value="">제품 선택</option>
            {sections.map(({ product }, index) => <option key={index} value={index}>{product}</option>)}
          </select>
          <span className={cx("text-xs text-slate-500")}>선택한 제품 구간만 읽습니다.</span>
        </label>}
        <div className={cx("mt-4 flex items-center justify-between gap-3")}>
          <button onClick={() => { setClean(null); setChanges(null); }} className={cx("text-sm text-slate-500 hover:underline")}>← 자료 다시 고르기</button>
          <button disabled={pending || !clean.trim() || (sections.length >= 2 && !selected_section)} onClick={send} className={cx(ui.btnPrimary)}>{pending ? 'AI가 읽는 중…' : '확인한 1개 읽기'}</button>
        </div>
      </div>
    );
  }

  const { accepted: [applicable], blocked } = validate_import_selection(target.form, [changes.filter((c) => picked.includes(c.key))]);
  const exclusions = import_exclusions(changes, blocked);
  return (
    <div>
      <h3 className={cx("mb-2 text-sm font-bold")}>읽은 값 <span className={cx("font-normal text-slate-500")}>{changes.length}개 · 적용 {applicable.length}개 · 제외 {exclusions.length}개</span></h3>
      {changes.length === 0 ? (
        <p className={cx("rounded-lg bg-white px-4 py-6 text-center text-sm text-slate-500 ring-1 ring-slate-200")}>자료에서 읽은 값 없음</p>
      ) : (
        <div className={cx("overflow-x-auto rounded-lg border border-slate-200 bg-white")}>
          <table className={cx("w-full min-w-[640px] text-sm")}>
            <thead className={cx("bg-slate-50 text-left text-slate-500")}>
              <tr>
                <th className={cx("w-10 px-3 py-2")}><input type="checkbox" checked={picked.length > 0 && changes.filter((c) => !hold[c.key] && !import_value_issue(c)).every((c) => picked.includes(c.key))} onChange={(e) => setPicked(e.target.checked ? changes.filter((c) => !hold[c.key] && !import_value_issue(c)).map((c) => c.key) : [])} /></th>
                {['구성품', '항목', '지금 값', '새 값', '자료 속 근거'].map((h) => <th key={h} className={cx("px-3 py-2 font-medium")}>{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {changes.map((c) => (
                <tr key={c.key} className={cx("border-t border-slate-100 align-top")}>
                  <td className={cx("px-3 py-2")}><input type="checkbox" disabled={Boolean(import_value_issue(c)) || hold[c.key] === UNIT_HOLD || hold[c.key] === SRC_HOLD || hold[c.key] === COND_HOLD} checked={picked.includes(c.key) && !import_value_issue(c)} onChange={() => setPicked((x) => (x.includes(c.key) ? x.filter((k) => k !== c.key) : [...x, c.key]))} /></td>
                  <td className={cx("whitespace-nowrap px-3 py-2 text-slate-600")}>{c.scope}</td>
                  <td className={cx("whitespace-nowrap px-3 py-2 font-semibold")}>{c.label}</td>
                  <td className={cx("px-3 py-2 text-slate-500")}>{c.current ?? '—'}</td>
                  <td className={cx("whitespace-pre-line px-3 py-2")}>{c.value ?? <span className={cx("text-slate-600")}>{ANSWER_LABEL[c.answer]}</span>}
                    {c.restored && <span className={cx("mt-1 block text-xs text-slate-500")}>가린 값 복원</span>}
                    {(blocked.get(c) ?? import_value_issue(c)) && <span className={cx("mt-1 block text-xs font-semibold text-rose-700")}>적용 제외 · {blocked.get(c) ?? import_value_issue(c)} 기존 값 유지.</span>}
                    {hold[c.key] && <span className={cx("mt-1 block text-xs text-amber-700")}>{hold[c.key]}</span>}
                    {hold[c.key] === UNIT_HOLD && <span className={cx("mt-1 block text-xs text-red-700")}>이 값은 입력 불가. 구성품 단위에 맞는 영양표(100g당 또는 100mL당)를 영양성분 탭에 입력</span>}</td>
                  <td className={cx("px-3 py-2 text-xs text-slate-500")}>{c.evidence}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {warn}
      <div className={cx("mt-4 flex items-center justify-between gap-3")}>
        <button onClick={() => setChanges(null)} className={cx("text-sm text-slate-500 hover:underline")}>← 가린 글로 돌아가기</button>
        <div className={cx("flex items-center gap-3")}>
          <span className={cx("text-xs text-slate-500")}>선택한 {applicable.length}개 중 새로 채우거나 바뀐 값은 저장 후 확인 필요.</span>
          <button disabled={pending || applicable.length === 0} className={cx(ui.btnPrimary)}
            onClick={() => start(async () => { await onPicked(applicable, source, exclusions); })}>{applyLabel(applicable.length)}</button>
        </div>
      </div>
    </div>
  );
}

type Applied = { tab: FormTab | 'bulk'; files: { name: string; n: number; file?: File }[] };
type Mode = { kind: 'tabs' } | { kind: 'paste'; tab: FormTab } | { kind: 'file'; tab: FormTab | 'bulk'; files: File[] } | { kind: 'bulk_pick' };

const CONFIRM_TEXT = (n: number) => `올린 자료 ${n}개 중 적용하지 않은 내용은 사라집니다. 필요한 값은 적용한 뒤 입력해 주세요.`;

/** [+ 새 제품 등록] · [+ 자료 더 올리기] 팝업: 탭(기본 정보 · 구성품 · …)마다 자료 올리기 → 가림 확인 → 읽은 값 적용. 여러 자료는 한꺼번에도 가능 */
export function ReadMaterialsModal({ target, onPicked, onClose, onSkip }: {
  target: Target; onPicked: (changes: Change[], source: string, exclusions?: ImportExclusion[]) => void; onClose: () => void; onSkip?: () => void;
}) {
  const [tab, setTab] = useState<FormTab>('basic');
  const [mode, setMode] = useState<Mode>({ kind: 'tabs' });
  const [applied, setApplied] = useState<Applied[]>([]);
  const [initial_form] = useState(() => target.form);   // 팝업을 연 때의 입력값: 이번 자료로 채운 칸과 원래 있던 칸을 나누는 기준
  const [dup_names, setDupNames] = useState<string[]>([]);
  const [expanded, setExpanded] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [prepared, setPrepared] = useState<Record<string, Prepared>>({});   // 가림을 확인한 파일(다른 탭에서 다시 읽을 때 건너뜀)
  const [reuse, setReuse] = useState(false);
  const [leave, setLeave] = useState<null | 'close' | 'back'>(null);
  const files_in_work = mode.kind === 'file' ? mode.files.length : mode.kind === 'paste' ? 1 : 0;

  const pick_files = (fs: File[], on_ok: (files: File[]) => void) => {
    const seen = new Set<string>(); const dups: string[] = [];
    const ok = fs.filter((f) => (seen.has(f.name) ? (dups.push(f.name), false) : (seen.add(f.name), true)));
    setDupNames([...new Set(dups)]);
    if (!dups.length) on_ok(ok);
  };
  const record = (tab_key: FormTab | 'bulk', files: { name: string; file?: File }[], changes: Change[], source: string, exclusions?: ImportExclusion[]) => {
    onPicked(changes, source, exclusions);
    // 값이 어느 파일에서 왔는지(material_source)로 파일별 칸 수를 센다
    const count = (name: string) => changes.filter((c) => (c.material_source ?? source).split(' · ')[0] === name).length;
    setApplied((a) => [...a, { tab: tab_key, files: files.map((f) => ({ ...f, n: files.length === 1 ? changes.length : count(f.name) })) }]);
  };
  const to_tabs = () => { setReuse(false); setExpanded(false); setDirty(false); setMode({ kind: 'tabs' }); };
  // 적용하지 않은 자료가 있으면 먼저 물어본다
  const guard = (kind: 'close' | 'back', run: () => void) => { if (dirty) setLeave(kind); else run(); };
  const run_leave = (kind: 'close' | 'back') => { setLeave(null); if (kind === 'back') to_tabs(); else onClose(); };

  const title = mode.kind === 'tabs' ? '자료 올리기'
    : mode.kind === 'bulk_pick' ? '여러 자료 한꺼번에 올리기'
    : mode.kind === 'paste' ? `메일 · 메모 글 · ${TAB_NAME[mode.tab]}`
    : mode.tab === 'bulk' ? `여러 자료 · 파일 ${mode.files.length}개`
    : `${TAB_NAME[mode.tab]} · ${mode.files.length > 1 ? `파일 ${mode.files.length}개` : mode.files[0]?.name ?? ''}`;

  const done = applied.length > 0;
  const fill = tab_fill_status(target.form, tab);
  const before = new Set(tab_fill_status(initial_form, tab)?.filled ?? []);
  const new_filled = fill?.filled.filter((l) => !before.has(l)) ?? [];
  const old_filled = fill?.filled.filter((l) => before.has(l)) ?? [];
  const here = applied.filter((a) => a.tab === tab || a.tab === 'bulk');
  // 다른 탭에서 이미 올린 파일: 이 탭에서 다시 올리지 않고 바로 읽을 수 있게 한다
  const read_here = new Set(applied.filter((a) => a.tab === tab || a.tab === 'bulk').flatMap((a) => a.files.map((f) => f.name)));
  const reusable = [...new Map(applied.flatMap((a) => a.files).filter((f) => f.file && !read_here.has(f.name)).map((f) => [f.name, f.file!] as const)).values()];
  return (
    <>
    <Modal title={title} onClose={() => { if (!leave) guard('close', onClose); }} wide expanded={mode.kind === 'file' && expanded}>
      <div className={styles.body}>
      {mode.kind === 'tabs' && (
        <>
          <div role="tablist" className={styles.tabs}>
            {FORM_TABS.map((k) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => { setTab(k); setDupNames([]); }}
                className={`${styles.tab} ${tab === k ? styles.tab_on : ''}`}>{TAB_NAME[k]}</button>
            ))}
          </div>
          <p className={cx("text-xs text-slate-500")}>찾는 칸 · {TAB_LOOKS_FOR[tab]}</p>
          {dup_names.length > 0 && <p className={cx("rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-800")}>이름이 같은 파일은 함께 올릴 수 없음: {dup_names.join(', ')}. 하나만 올리거나 파일 이름 변경 후 다시 업로드</p>}
          <DropZone compact onFiles={(fs) => pick_files(fs, (ok) => setMode({ kind: 'file', tab, files: ok }))} />
          <div className={cx("flex flex-wrap gap-2")}>
            <label className={cx(`${ui.btnSecondary} cursor-pointer`)}>자료 올리기
              <input type="file" multiple accept={FILE_ACCEPT} className={cx("hidden")} onChange={(e) => { const fs = Array.from(e.target.files ?? []); if (fs.length) pick_files(fs, (ok) => setMode({ kind: 'file', tab, files: ok })); e.target.value = ''; }} />
            </label>
            <button type="button" onClick={() => setMode({ kind: 'paste', tab })} className={cx(ui.btnSecondary)}>메일 · 메모 붙여넣기</button>
          </div>
          {reusable.length > 0 && (
            <div className={styles.reuse}>
              <span>이미 올린 자료로 이 탭도 읽기</span>
              {reusable.map((f) => <button key={f.name} type="button" className={cx(ui.btnSmallSecondary)} onClick={() => { setReuse(true); setMode({ kind: 'file', tab, files: [f] }); }}>{f.name}</button>)}
            </div>
          )}
          {here.length > 0 && (
            <ul className={styles.files} aria-label="적용한 자료">
              {here.flatMap((a) => a.files.map((f) => ({ ...f, bulk: a.tab === 'bulk' }))).map((f, i) => (
                <li key={`${f.name}${i}`} className={styles.file_row}>
                  <span className={styles.file_name} title={f.name}>{f.name}{f.bulk && <span className={styles.file_state}> · 여러 자료</span>}</span>
                  <span className={styles.file_state}>{f.n}개 칸 적용</span>
                </li>
              ))}
            </ul>
          )}
          {fill && (
            <div className={styles.status} aria-label="이 탭 채움 현황">
              <div className={styles.status_row}>
                <span className={styles.status_head}>이번 자료로 채움 <b>{new_filled.length}</b></span>
                <span className={styles.chips}>{new_filled.length ? new_filled.map((l) => <span key={l} className={`${styles.chip} ${styles.chip_ok}`}>{l}</span>) : <span className={styles.none}>없음</span>}</span>
              </div>
              <div className={styles.status_row}>
                <span className={styles.status_head}>이미 입력됨 <b>{old_filled.length}</b></span>
                <span className={styles.chips}>{old_filled.length ? old_filled.map((l) => <span key={l} className={styles.chip} style={{ background: '#eef0f4', color: '#5d6574' }}>{l}</span>) : <span className={styles.none}>없음</span>}</span>
              </div>
              <div className={styles.status_row}>
                <span className={styles.status_head}>남은 칸 <b>{fill.empty.length}</b></span>
                <span className={styles.chips}>{fill.empty.length ? fill.empty.map((l) => <span key={l} className={`${styles.chip} ${styles.chip_todo}`}>{l}</span>) : <span className={styles.none}>없음</span>}</span>
              </div>
            </div>
          )}
          <ForbiddenNotice />
          <div className={styles.grow} />
          <div className={styles.footer}>
            <button type="button" onClick={() => { setDupNames([]); setMode({ kind: 'bulk_pick' }); }} className={cx("text-sm font-semibold text-primary hover:underline")}>여러 자료 한꺼번에 올리기</button>
            {done || !onSkip
              ? <button type="button" onClick={onClose} className={cx(ui.btnPrimary)}>{onSkip ? '등록 화면으로' : '닫기'}</button>
              : <button type="button" onClick={onSkip} className={cx(ui.btnPrimary)}>자료 없이 직접 입력</button>}
          </div>
        </>
      )}
      {mode.kind === 'bulk_pick' && (
        <>
          <p className={cx("text-sm text-slate-600")}>올린 파일을 모두 읽고 값을 알맞은 탭 칸에 넣음.</p>
          {dup_names.length > 0 && <p className={cx("rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-800")}>이름이 같은 파일은 함께 올릴 수 없음: {dup_names.join(', ')}. 하나만 올리거나 파일 이름 변경 후 다시 업로드</p>}
          <DropZone compact onFiles={(fs) => pick_files(fs, (ok) => setMode({ kind: 'file', tab: 'bulk', files: ok }))} />
          <ForbiddenNotice />
          <div className={styles.grow} />
          <div className={styles.footer}><button type="button" onClick={to_tabs} className={cx("text-sm text-slate-500 hover:underline")}>← 탭별로 올리기</button></div>
        </>
      )}
      {mode.kind === 'file' && (
        <BatchFlow target={target} files={mode.files} prepared={reuse ? prepared : undefined} onPrepared={(done) => setPrepared((p) => ({ ...p, ...done }))} scope={mode.tab === 'bulk' ? undefined : mode.tab} onExpanded={setExpanded} onDirty={setDirty}
          onBack={() => guard('back', to_tabs)} applyLabel={(n) => `${n}개 칸에 채우기`}
          onPicked={(c, s, ex) => record(mode.tab, mode.files.map((f) => ({ name: f.name, file: f })), c, s, ex)} onFinish={to_tabs} />
      )}
      {mode.kind === 'paste' && (
        <ReadFlow target={target} scope={mode.tab} onDirty={setDirty} onBack={() => guard('back', to_tabs)} applyLabel={(n) => `${n}개 칸에 채우기`}
          onPicked={(c, s, ex) => { record(mode.tab, [{ name: s }], c, s, ex); to_tabs(); }} />
      )}
      </div>
    </Modal>
    {leave && (
      <Modal title={leave === 'back' ? '자료를 다시 고르시겠습니까?' : '등록 화면으로 이동하시겠습니까?'} onClose={() => setLeave(null)}>
        <p className={cx("text-sm leading-relaxed text-slate-700")}>{CONFIRM_TEXT(files_in_work)}</p>
        <div className={cx("mt-5 flex justify-end gap-2")}>
          <button type="button" className={cx(ui.btnSecondary)} onClick={() => setLeave(null)}>돌아가기</button>
          <button type="button" className={cx(ui.btnPrimary)} onClick={() => run_leave(leave)}>{leave === 'back' ? '다시 고르기' : '등록 화면으로'}</button>
        </div>
      </Modal>
    )}
    </>
  );
}
