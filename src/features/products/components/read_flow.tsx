'use client';
// 자료 읽기 (Claude, 11/28 캔버스 D): ① 글 붙여넣기 · 파일 → ② 원래 글 | 가린 글(직접 더 가리기) → ③ 읽은 값 고르기
// 새 제품 등록 · 수정 화면의 [+ 자료 더 올리기] 팝업과 자료 올리기 화면(글 모드)이 같이 쓴다.
import { useEffect, useRef, useState, useTransition, type ReactNode } from 'react';
import { cx, ui } from '@/components/ui';
import { Modal } from '@/components/ui/modal';
import { next_manual_token } from '@/features/products/components/batch_flow';
import { split_by_product } from '@/features/products/product_split';
import { prepare_material, read_material } from '@/features/products/save';
import { BatchFlow } from './batch_flow';
import { MAX_UPLOAD_BYTES, READ_FAILED, TOO_BIG } from './upload_limits';
import { find_holds, COND_HOLD, SRC_HOLD, UNIT_HOLD } from '@/features/products/holds';
import type { Change } from '@/features/products/change';
import { import_exclusions, import_value_issue, validate_import_selection, type ImportExclusion } from '@/features/products/import_validation';
import type { ProductForm } from '@/features/products/form';

const ANSWER_LABEL: Record<string, string> = {
  asking_supplier: '제조사에 확인 중', undecided: '아직 정하지 않음', not_applicable: '해당 없음', unknown: '모름', confirm: '지금 값이 맞음',
};
export const FILE_ACCEPT = '.pdf,.xlsx,.csv,.txt,.eml,.md';
type Target = { form: ProductForm };

/** 올리면 안 되는 자료 (11/27 채채 결정, 11/28 짧게) */
export function ForbiddenNotice() {
  return (
    <div className={cx("rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-900")}>
      <div><b>올리지 마세요:</b> 배합비 · 정확한 함량(%) · 원료 공급처 · 제조 방법 · 원가표</div>
      <div className={cx("text-amber-800")}>주소 · 연락처는 자동으로 가려져요. 파일도 메일 · 메모도 AI로 보내기 전에 가린 내용을 한 번 확인해 주세요.</div>
    </div>
  );
}

export function DropZone({ onFiles, children }: { onFiles: (f: File[]) => void; children?: ReactNode }) {
  const [over, setOver] = useState(false);
  return (
    <label onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); const fs = Array.from(e.dataTransfer.files ?? []); if (fs.length) onFiles(fs); }}
      className={cx(`flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed px-6 py-8 text-center ${over ? 'border-primary bg-primary_tint' : 'border-slate-300 bg-white hover:border-primary'}`)}>
      <span className={cx("font-semibold")}>자료 파일을 끌어 놓거나 눌러서 고르기 (여러 개 가능)</span>
      <span className={cx("mt-1 text-xs text-slate-500")}>PDF · 엑셀 · 글 파일 (사진 · 스캔본 제외)</span>
      {children}
      <input type="file" multiple accept={FILE_ACCEPT} className={cx("hidden")} onChange={(e) => { const fs = Array.from(e.target.files ?? []); if (fs.length) onFiles(fs); e.target.value = ''; }} />
    </label>
  );
}

export function ReadFlow({ target, file, onPicked, applyLabel, onBack }: {
  target: Target; file?: File | null; onPicked: (changes: Change[], source: string, exclusions?: ImportExclusion[]) => Promise<void> | void; applyLabel: (n: number) => string; onBack?: () => void;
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
  const [pending, start] = useTransition();
  const area = useRef<HTMLTextAreaElement>(null);

  const read = (f?: File) => {
    const fd = new FormData(); fd.append('text', f ? '' : text); if (f) fd.append('file', f);
    if (f) setSource(f.name);
    if ((f?.size ?? text.length * 3) > MAX_UPLOAD_BYTES) { setWarnings([TOO_BIG]); return; }
    start(async () => {
      let r: Awaited<ReturnType<typeof prepare_material>>;
      try { r = await prepare_material(fd); } catch { setWarnings([READ_FAILED]); return; }
      setWarnings(r.warnings);
      if (!r.clean) return;
      setOriginal(r.original); setClean(r.clean); setMasks(r.masks); setRemoved(r.removed); setManual([]); setChanges(null);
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
    if (!picked_text) { setWarnings(['오른쪽 글에서 가릴 부분을 끌어서 먼저 골라 주세요.']); return; }
    const token = next_manual_token(masks, el.value);
    setClean(v.slice(0, a) + v.slice(a, b).replace(picked_text, token) + v.slice(b));
    setMasks({ ...masks, [token]: picked_text }); setManual([...manual, token]); setWarnings([]); setChanges(null);
  };
  const unmask = (token: string) => {
    if (clean === null) return;
    setClean(clean.replace(token, masks[token] ?? '')); setManual(manual.filter((t) => t !== token));
    const m = { ...masks }; delete m[token]; setMasks(m);
  };
  const send = () => start(async () => {
    // 제품명 줄이 둘 이상이면 어느 값이 어느 제품 것인지 알 수 없어 읽지 않는다 (12/2 리뷰: 둘째 제품의 중량이 첫 제품에 들어가던 문제)
    const segs = split_by_product(clean ?? '');
    if (segs.length >= 2) { setWarnings([`제품이 ${segs.length}개 적혀 있어요(${segs.map((x) => x.product).join(', ')}). 한 제품씩 나눠서 붙여 넣거나, 파일로 올려 제품을 고르세요.`]); return; }
    let r: Awaited<ReturnType<typeof read_material>>;
    try { r = await read_material(target, clean ?? '', masks, file?.name ?? ''); } catch { setWarnings([READ_FAILED]); return; }
    setWarnings(r.warnings);
    // AI를 부르지 못했으면(키 없음 · 차단 등) "읽은 값 0개" 대신 안내만 보여 준다
    if (r.changes.length === 0 && r.warnings.length > 0) return;
    // 다른 제품 자료 · 구성품 단위가 바뀌는 영양값은 미리 체크하지 않는다
    const h = find_holds([{ changes: r.changes, others: r.other_products ?? [] }])[0];
    setHold(h); setChanges(r.changes); setPicked(r.changes.filter((c) => !h[c.key]).map((c) => c.key));
  });

  const warn = warnings.length > 0 && <ul className={cx("mt-3 rounded-md bg-amber-50 px-4 py-3 text-sm text-amber-800")}>{warnings.map((w) => <li key={w}>{w}</li>)}</ul>;

  if (clean === null) {
    return (
      <div>
        <textarea rows={8} value={text} onChange={(e) => setText(e.target.value)} placeholder={'거래처에서 받은 메일 본문이나 사양서 내용을 붙여 넣어 주세요.\n예: 소스 1포 45mL, 원재료 사과퓨레(국산) …'}
          className={cx("w-full rounded-md border border-slate-300 px-3 py-2 text-sm outline-none focus:border-primary")} />
        {warn}
        <div className={cx("mt-3 flex flex-wrap items-center justify-between gap-3")}>
          <div className={cx("flex items-center gap-3")}>
            {onBack && <button type="button" onClick={onBack} className={cx("text-sm text-slate-500 hover:underline")}>← 처음으로</button>}
            <label className={cx(`${ui.btnSmallSecondary} cursor-pointer`)}>파일에서 글 가져오기
              <input type="file" accept={FILE_ACCEPT} className={cx("hidden")} onChange={(e) => { const f = e.target.files?.[0]; if (f) read(f); e.target.value = ''; }} />
            </label>
          </div>
          <button disabled={pending || !text.trim()} onClick={() => read()} className={cx(ui.btnPrimary)}>{pending ? '가리는 중…' : '다음: 주소 · 연락처 가리기 →'}</button>
        </div>
      </div>
    );
  }

  if (changes === null) {
    return (
      <div>
        <p className={cx("text-sm text-slate-600")}>AI에는 오른쪽 글과, 값을 맞는 칸에 넣도록 칸 이름 · 지금 저장된 값을 같이 보내요. 구성품 제조원 · 단가 같은 내부 값은 보내지 않아요. 더 가리고 싶은 글은 오른쪽에서 끌어서 고른 뒤 <b>[선택한 글 가리기]</b>를 눌러 주세요. 가린 값은 AI 답을 받은 뒤 원래 값으로 되돌려 보여 드려요.</p>
        <div className={cx("mt-3 grid gap-3 lg:grid-cols-2")}>
          <div>
            <div className={cx("mb-1 text-xs font-semibold text-slate-500")}>원래 글 <span className={cx("font-normal")}>(이 화면에만 보여요)</span></div>
            <pre className={cx("h-64 overflow-y-auto whitespace-pre-line rounded-md bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-600 ring-1 ring-slate-200")}>{original}</pre>
          </div>
          <div>
            <div className={cx("mb-1 flex items-center justify-between text-xs font-semibold text-slate-500")}>
              <span>AI로 보낼 글 <span className={cx("font-normal")}>(고칠 수 있어요)</span></span>
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={mask_selection} className={cx(ui.btnSmallSecondary)}>선택한 글 가리기</button>
            </div>
            <textarea ref={area} value={clean} onChange={(e) => { setClean(e.target.value); setChanges(null); }}
              className={cx("h-64 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-xs leading-relaxed outline-none focus:border-primary")} />
          </div>
        </div>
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
        <div className={cx("mt-4 flex items-center justify-between gap-3")}>
          <button onClick={() => { setClean(null); setChanges(null); }} className={cx("text-sm text-slate-500 hover:underline")}>← 다른 자료 고르기</button>
          <button disabled={pending || !clean.trim()} onClick={send} className={cx(ui.btnPrimary)}>{pending ? 'AI가 읽는 중…' : '확인했어요, AI로 보내기'}</button>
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
        <p className={cx("rounded-lg bg-white px-4 py-6 text-center text-sm text-slate-500 ring-1 ring-slate-200")}>자료에서 읽은 값이 없어요.</p>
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
                    {c.restored && <span className={cx("mt-1 block text-xs text-slate-500")}>가렸던 값을 되돌렸어요</span>}
                    {(blocked.get(c) ?? import_value_issue(c)) && <span className={cx("mt-1 block text-xs font-semibold text-rose-700")}>적용 제외 · {blocked.get(c) ?? import_value_issue(c)} 기존 값은 유지돼요.</span>}
                    {hold[c.key] && <span className={cx("mt-1 block text-xs text-amber-700")}>{hold[c.key]}</span>}
                    {hold[c.key] === UNIT_HOLD && <span className={cx("mt-1 block text-xs text-red-700")}>이 값은 넣을 수 없어요. 구성품 단위에 맞는 영양표(100g당 또는 100mL당)를 받아서 영양성분 탭에 입력해 주세요.</span>}</td>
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
          <span className={cx("text-xs text-slate-500")}>선택한 {applicable.length}개 중 새로 채우거나 바뀐 값은 저장 후 확인이 필요해요.</span>
          <button disabled={pending || applicable.length === 0} className={cx(ui.btnPrimary)}
            onClick={() => start(async () => { await onPicked(applicable, source, exclusions); })}>{applyLabel(applicable.length)}</button>
        </div>
      </div>
    </div>
  );
}

/** [+ 새 제품 등록] · [+ 자료 더 올리기] 팝업: 파일 · 글 붙여넣기 고르기 → ReadFlow */
export function ReadMaterialsModal({ target, onPicked, onClose, onSkip }: {
  target: Target; onPicked: (changes: Change[], source: string, exclusions?: ImportExclusion[]) => void; onClose: () => void; onSkip?: () => void;
}) {
  const [mode, setMode] = useState<'start' | 'paste' | 'file'>('start');
  const [files, setFiles] = useState<File[]>([]);
  const [dup_names, setDupNames] = useState<string[]>([]);
  const [expanded, setExpanded] = useState(false);
  return (
    <Modal title={mode === 'start' ? '자료 올리기' : mode === 'file' ? (files.length > 1 ? `자료 읽기 · 파일 ${files.length}개` : `자료 읽기 · ${files[0]?.name ?? ''}`) : '메일 · 메모 글 붙여넣기'} onClose={onClose} wide={mode !== 'start'} expanded={mode === 'file' && expanded}>
      {mode === 'start' ? (
        <div className={cx("space-y-3")}>
          <p className={cx("text-sm text-slate-600")}>라벨 · 사양서 · 메일 같은 자료를 올리면 칸을 먼저 채워 드려요. 채운 값은 저장 전에 확인해요.</p>
          {dup_names.length > 0 && <p className={cx("rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-800")}>이름이 같은 파일은 함께 올릴 수 없어요: {dup_names.join(', ')}. 어느 파일의 값인지 구분할 수 없어서 올리지 않았어요. 하나만 올리거나 파일 이름을 바꿔 다시 올려 주세요.</p>}
          <DropZone onFiles={(fs) => { const seen = new Set<string>(); const dups: string[] = []; const ok = fs.filter((f) => (seen.has(f.name) ? (dups.push(f.name), false) : (seen.add(f.name), true))); setDupNames([...new Set(dups)]); if (dups.length) return; setFiles(ok); setMode('file'); }} />
          <button type="button" onClick={() => setMode('paste')} className={cx(`${ui.btnSecondary} w-full`)}>메일 · 메모 글 붙여넣기</button>
          <ForbiddenNotice />
          {onSkip && <div className={cx("pt-1 text-center")}><button type="button" onClick={onSkip} className={cx("text-sm text-slate-500 underline")}>자료 없이 직접 입력하기</button></div>}
        </div>
      ) : (
        files.length >= 1 && mode === 'file' ? (
          <BatchFlow target={target} files={files} onExpanded={setExpanded} onBack={() => { setExpanded(false); setMode('start'); setFiles([]); }} applyLabel={(n) => `${n}개 칸에 채우기`} onPicked={onPicked} onFinish={onClose} />
        ) : (
          <ReadFlow target={target} file={mode === 'file' ? files[0] ?? null : null} onBack={() => { setMode('start'); setFiles([]); }}
            applyLabel={(n) => `${n}개 칸에 채우기`} onPicked={(c, s, exclusions) => { onPicked(c, s, exclusions); onClose(); }} />
        )
      )}
    </Modal>
  );
}
