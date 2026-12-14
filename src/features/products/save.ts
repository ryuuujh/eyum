'use server';
// 제품 저장 (Claude). Supabase가 있으면 DB에, 없으면 예시 데이터(서버 메모리)에 저장한다.
import { revalidatePath } from 'next/cache';
import { SharedDbWriteBlocked, editor_label, product_editor_db, get_component_library, get_product_detail, get_products, set_export_selected, set_products_export_selected, type ProductDetail } from './data';
import { ExtraNutritionColumnMissing, PalletColumnMissing, SaveFeatureCheckFailed, persist, persist_confirmed_fields, SteamedColumnMissing } from './persist';
import { nutrition_final_errors, to_form, to_rows, unit_move_errors, validate, type Answer, type ProductForm } from './form';
import type { Change } from './change';
import { apply_all } from './apply_changes';
import { MaterialReadError, ScannedPdfError, extract_from_text, file_to_text } from './extract';
import { is_image_name, transcribe_material } from './image_reader';
import { hold_blurry_piece_values, hold_unclear_ingredients } from './holds';
import { SKIPPED_PIECE, blank_heavy_pieces, drop_heavy_pieces, resolve_known_unclear, skipped_pieces, variant_title } from './read_compare';
import { strip_unclear } from './word_check';
import { far_tolerance_warning, widen_nutrition_evidence } from './import_validation';
import { hold_unsupported_numbers } from './source_numbers';
import { hold_ungrounded } from './grounding';
import { hold_unsure_new_components } from './component_match';
import { IMAGE_SEND_NOTICE, MAX_UPLOAD_BYTES, TOO_BIG, material_file_issue } from './components/upload_limits';
import { find_leftovers, mask_for_ai } from '@/lib/sanitize';
import { can_confirm_with_source, review_snapshot, review_source, type ReviewSnapshot } from './check_sources';
import { build_detail_view, type TodoItem } from './view';
import { merge_product_edits } from './merge_product_edits';
import { keep_changed_components } from './component_edit_payload';
import { shared_percentage_errors } from './shared_percentages';
import { ko_texts_matching, needs_ko_fill, needs_ko_swap, save_ko_texts, type KoTexts } from './ko_text';
import { TrashHistoryMissing, get_history_snapshot, get_trashed_products, list_history, record_history, settle_history, restore_trashed, purge_trashed, PurgeNotReady, trash_product } from './history';
import { detached_components, history_base, rows_from_snapshot } from './history_view';
const HISTORY_FAILED = '변경 기록(저장 전 값)을 남기지 못해 저장하지 않음. 입력값은 유지됨. 잠시 뒤 다시 저장, 계속되면 DB 담당자에게 변경 기록 기능(20261209000100) 확인 요청';
import { scope_changes } from './scope';
import type { FormTab } from './fields';

/** 충돌 안내에서 고를 길의 재료 (12/12). latest = 최신 저장본(새 기준). overridable이 false면(구성품 삭제 · 같은 이름 추가 · 확인하는 사이 바뀐 값) 고를 수 없고 다시 열어야 한다.
 *  합친 폼은 여기서 만들어 두지 않는다: 안내 뒤에 고친 입력이 버려지지 않게 화면이 누를 때 resolve_conflict로 합친다 */
export type SaveConflict = { latest: ProductForm; overridable: boolean; conflicts: string[] };
export type SaveResult = { ok: true; code: string; notice?: string } | { ok: false; errors: string[]; duplicate?: { code: string; name: string }; conflict?: SaveConflict };

/** 제품명 비교용: 띄어쓰기 · 대소문자 차이는 같은 이름으로 본다 */
const name_key = (name: string | null | undefined) => (name ?? '').replace(/\s+/g, '').toLowerCase();

export async function product_write_access(token?: string): Promise<string | null> {
  try { await product_editor_db(token); return null; }
  catch (e) { if (e instanceof SharedDbWriteBlocked) return e.message; throw e; }
}

export async function save_product(edited: ProductForm, token?: string, baseline?: ProductForm | null): Promise<SaveResult> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try { return await save_product_attempt(structuredClone(edited), token, baseline); }
    catch (error) {
      if (!(typeof error === 'object' && error !== null && 'message' in error && error.message === 'stale_product_edit')) throw error;
    }
  }
  return { ok: false, errors: ['다른 저장이 계속 진행 중. 입력은 유지됨. 잠시 후 다시 저장'] };
}

async function save_product_attempt(f: ProductForm, token?: string, baseline?: ProductForm | null): Promise<SaveResult> {
  let client: Awaited<ReturnType<typeof product_editor_db>>;
  try { client = await product_editor_db(token); }
  catch (e) { if (e instanceof SharedDbWriteBlocked) return { ok: false, errors: [e.message] }; throw e; }
  const before = f.isNew ? null : await get_product_detail(f.code);
  if (!f.isNew && !before) return { ok: false, errors: ['제품을 찾을 수 없음'] };
  if (before) {
    if (!baseline || baseline.id !== before.product.id || baseline.code !== before.product.code || baseline.isNew) {
      return { ok: false, errors: ['이 편집의 시작 정보 확인 불가. 입력 내용 확인 후 최신 제품을 다시 열어 수정'] };
    }
    const latest = to_form(before);
    const { form, conflicts, conflict_details, overridable } = merge_product_edits(baseline, f, latest);
    if (conflict_details.length) {
      return { ok: false, errors: [...conflict_details.map((detail) =>
        `${detail}. 다른 담당자가 같은 항목을 변경함. 입력은 유지됨. 최신 값 확인 필요`),
        ...(overridable ? [] : ['구성품 구성이나 확인하려던 값이 바뀜. 입력 내용 확인 후 최신 제품을 다시 열어 수정'])],
        conflict: { latest, overridable, conflicts } };
    }
    f = form;
  }
  const errors = validate(f);
  if (errors.length) return { ok: false, errors };
  // 같은 한글 제품명이 이미 있으면 저장하지 않는다 (새 제품이거나 이름을 바꿀 때만 비교)
  if (f.isNew || name_key(before?.product.name_ko) !== name_key(f.p.name_ko)) {
    const same = (await get_products()).find((p) => p.code !== f.code && name_key(p.name_ko) === name_key(f.p.name_ko));
    if (same) return { ok: false, errors: [`같은 이름의 제품이 있음: ${same.name_ko}. 제품명을 바꾸거나 기존 제품을 수정`], duplicate: { code: same.code, name: same.name_ko } };
  }
  const moved = [...unit_move_errors(f, before), ...nutrition_final_errors(f, before)];
  if (moved.length) return { ok: false, errors: moved };
  // 다른 제품에서도 쓰는 구성품은 단위(영양 기준)를 여기서 바꾸지 못한다 — 바꾸면 그 제품의 영양값 기준이 어긋난다 (12/2 리뷰)
  const lib = await get_component_library();
  const shared_moved = f.comps.flatMap((c) => {
    if (c.isNew) return [];
    const l = lib.find((x) => x.component.id === c.id);
    const others = (l?.usedBy ?? []).filter((u) => u.code !== f.code);
    if (!l || !others.length) return [];
    const base = before?.components.find((item) => item.component.id === c.id)?.unit ?? (l.component.nutrition_basis === '100mL' ? 'mL' : 'g');
    return base === c.unit ? [] : [`${c.name || '구성품'}: 다른 제품(${others.map((u) => u.name).join(', ')})에서도 쓰는 구성품이라 단위를 ${base}에서 ${c.unit}로 변경 불가. 단위가 다르면 새 구성품으로 따로 등록`];
  });
  if (shared_moved.length) return { ok: false, errors: shared_moved };
  if (before) { f.id = before.product.id; f.isNew = false; }
  if (f.isNew) f.code = f.code.trim() || `p-${Date.now().toString(36)}`;
  // 다른 제품에서 불러온 구성품은 원래 값 · 상태와 비교해야 손대지 않은 칸이 '확인됨'으로 바뀌지 않음
  const known = new Set(before?.components.map((c) => c.component.id) ?? []);
  const shared = lib.filter((l) => f.comps.some((c) => c.id === l.component.id) && !known.has(l.component.id));
  const prev_base = shared.length ? {
    ...(before ?? { product: { id: f.id } as never, exportInfo: null, packaging: [], labelTexts: [] }),
    components: [...(before?.components ?? []), ...shared.map((l) => ({ component: l.component, nutrition: l.nutrition, amount: 1, unit: (l.component.nutrition_basis === '100mL' ? 'mL' : 'g') as 'g' | 'mL', quantity: 1, sort_order: 0 }))],
    ingredients: [...(before?.ingredients ?? []), ...shared.flatMap((l) => l.ingredients)],
    statuses: [...(before?.statuses ?? []), ...shared.flatMap((l) => l.statuses)],
  } : before;
  const r = keep_changed_components(to_rows(f, before, new Date(), prev_base), f, prev_base ? to_form(prev_base) : null);
  const percentage_errors = await shared_percentage_errors(client, before, r);
  if (percentage_errors.length) return { ok: false, errors: percentage_errors };
  const field_key = ({ entity_type, entity_id, field_key }: Pick<ProductDetail['statuses'][number], 'entity_type' | 'entity_id' | 'field_key'>) =>
    `${entity_type}:${entity_id}:${field_key}`;
  const prior_statuses = new Map(prev_base?.statuses.map((row) => [field_key(row), row]));
  // 원재료 행은 저장할 때 지웠다 다시 넣어 상태 줄도 함께 지워지므로(DB 트리거), 다시 넣는 원재료의 알레르기 상태는 늘 보낸다 (12/9)
  const rewritten = new Set(r.ingredients.map(({ id }) => id));
  r.statuses = r.statuses.filter((row) => {
    if (row.entity_type === 'ingredient') return rewritten.has(row.entity_id);
    const prior = prior_statuses.get(field_key(row));
    return !prior || (['status', 'wait_reason', 'wait_who', 'requested_at', 'note', 'source_doc_id'] as const)
      .some((key) => prior[key] !== row[key]);
  });
  const changed_ids = new Set(r.components.map(({ id }) => id));
  const changed_library = shared.filter(({ component }) => changed_ids.has(component.id) && component.updated_at
    && f.comps.find(({ id }) => id === component.id)?.library_revision !== component.updated_at);
  if (changed_library.length) return { ok: false, errors: changed_library.map(({ component }) =>
    `${component.name}의 저장 정보가 불러온 뒤 변경됨. 이 구성품을 목록에서 다시 불러와 최신 값 확인`) };
  const revisions = new Map(prev_base?.components.map(({ component }) => [component.id, component.updated_at]));
  const component_revisions = r.components.flatMap(({ id }) => {
    const updated_at = revisions.get(id);
    return updated_at ? [{ id, updated_at }] : [];
  });

  // 구성품 상태(제조사 확인 등)는 같은 구성품을 쓰는 다른 제품도 바꿀 수 있어, 내가 열어 본 때의 상태 시각과 같을 때만 저장한다 (12/4 리뷰)
  const status_revisions = r.statuses.filter((row) => row.entity_type === 'component').map((row) => ({
    entity_type: row.entity_type, entity_id: row.entity_id, field_key: row.field_key,
    updated_at: prior_statuses.get(field_key(row))?.updated_at || null,
  }));
  try {
    // 12/9 변경 기록: 바뀌기 전 제품 전체를 먼저 남기고 저장한다 (새 제품은 이전 값이 없어 남기지 않음).
    // PR #46 5차: 기록을 남기지 못하면 저장하지 않는다 (저장마다 백업).
    // 6차: 저장이 실패하면 방금 남긴 기록을 지우고, 성공했을 때만 오래된 기록을 정리한다 (실패한 저장이 정상 기록을 밀어내지 않게)
    const recorded = before ? await record_history(before, 'save', await editor_label(token), client) : 'missing';
    if (recorded === false) return { ok: false, errors: [HISTORY_FAILED] };
    try { await persist(r, f.id, client, before?.product.updated_at, component_revisions, status_revisions, before?.exportInfo ?? null); }
    catch (e) { if (typeof recorded === 'string') await settle_history(f.id, recorded, false, client); throw e; }
    if (typeof recorded === 'string') await settle_history(f.id, recorded, true, client);
  } catch (e) {
    if (e instanceof SharedDbWriteBlocked || e instanceof SteamedColumnMissing || e instanceof ExtraNutritionColumnMissing || e instanceof PalletColumnMissing || e instanceof SaveFeatureCheckFailed) return { ok: false, errors: [e.message] };
    const code = e && typeof e === 'object' && 'code' in e ? e.code : undefined;
    if (code === 'PGRST202' || code === '42883') return { ok: false, errors: ['DB에 현재 버전의 제품 저장 함수가 없음. DB 담당자에게 마이그레이션 적용을 요청 필요. 입력값은 유지됨.'] };
    if (code === '42501') return { ok: false, errors: ['제품 저장 함수 실행 권한이 없음. DB 담당자에게 제품 쓰기 권한과 서버 연결 설정을 확인 요청 필요. 입력값은 유지됨.'] };
    if (code === '23514') return { ok: false, errors: ['DB가 받지 않는 값이 있어 저장 못 함(보관 조건 · 기한 종류 · 단위 등 고르는 칸 확인). 입력값은 유지됨.'] };
    if (code === '23505') return { ok: false, errors: ['이미 등록된 코드나 값과 중복돼 저장할 수 없음. 제품 목록과 입력값을 확인 필요.'] };
    throw e;
  }
  // 12/11 채채: 조리방법 · 주의 문구 한국어 값 저장 (라벨 탭용). 실패해도 저장은 그대로 (목록 화면에서 빠진 것 다시 채움)
  // 12/13: 저장된 모양(앞뒤 빈칸을 뗀 값)으로 번역 · 대조한다. 입력칸 글 그대로 쓰면 DB 값과 달라 본래 칸을 못 바꾼다
  // 12/13 PR #67 4차: 번역 줄은 본문 저장 뒤 DB를 다시 읽은 값(번역 줄 · 저장 시각)을 기준으로 쓴다. 저장 전에 읽은 번역 줄을 기준으로 삼으면
  // 번역을 기다리는 사이 다른 창의 되돌리기가 되살린 영어 원문 · 한국어 쌍을 옛 줄로 덮는다. 그 사이 다른 저장이 있었으면 쓰지 않는다 (목록에서 다시 채움)
  const names = [f.p.name_ko, f.p.name_en, ...f.comps.map((c) => c.name)].filter((n): n is string => !!n);
  if (!client) await save_ko_texts(client, { id: f.id, cooking_en: r.product.cooking_en ?? null, caution_en: r.product.caution_en ?? null, ko_texts: before?.product.ko_texts ?? null }, names).catch(() => false);
  else {
    try {
      const got = await client.from('products').select('id, cooking_en, caution_en, ko_texts, updated_at').eq('id', f.id).maybeSingle();
      const row = got.error ? null : got.data as { id: string; cooking_en: string | null; caution_en: string | null; ko_texts: KoTexts | null; updated_at: string | null } | null;
      if (row) await save_ko_texts(client, { ...row, ko_texts: row.ko_texts ?? null }, names, row.ko_texts ?? null, row.updated_at);
    } catch { /* 번역 줄은 목록을 열 때 다시 채운다 */ }
  }
  revalidatePath('/products');
  revalidatePath(`/products/${f.code}`);
  return { ok: true, code: f.code };
}


/** 미리보기에서 고른 내용 적용. 기업이 요청 목록에 적은 값은 확인됨 */
export async function apply_imported(code: string, changes: Change[], source: 'company' | 'ai' = 'company', token?: string): Promise<SaveResult> {
  const d = await get_product_detail(code);
  if (!d) return { ok: false, errors: ['제품을 찾을 수 없음'] };
  const f = to_form(d);
  const baseline = structuredClone(f);
  // AI가 읽은 값은 사람이 미리보기에서 골랐어도 "확인 필요" + 근거 메모로 저장
  apply_all(f, changes, (c) => (source === 'ai' ? `AI가 자료에서 읽음: "${c.evidence ?? ''}"` : undefined));
  return save_product(f, token, baseline);
}

/** 1단계: 파일 · 글 → 민감정보를 가린 글 (AI 안 씀). 화면은 원래 글(왼쪽)과 가린 글(오른쪽)을 나란히 보여 주고,
 *  담당자가 더 가릴 글을 직접 골라 [직접 가림1]로 가린 뒤 보낸다. 원래 글은 이 화면에만 보이고 AI로 가지 않는다 */
export async function prepare_material(data: FormData) {
  let text = String(data.get('text') ?? '');
  let dropped: string[] = [];
  let skipped_pages: number[] = [];
  let image_pages: number[] = [];
  const file = data.get('file');
  // 사진 · 스캔본은 담당자가 '확인했습니다'를 눌러 image_ok=1로 다시 보낼 때만 AI가 받아 적는다 (12/7)
  const image_ok = data.get('image_ok') === '1';
  let from_image = false;
  const empty = { original: '', clean: '', masks: {} as Record<string, string>, removed: [] as string[], needs_image_ok: false, from_image: false, piece_texts: [] as string[] };
  if (new TextEncoder().encode(text).byteLength > MAX_UPLOAD_BYTES) return { ...empty, warnings: [TOO_BIG] };
  // 사진 조각(화면에서 자르고 돌린 것): 조각마다 받아 적어 [조각 N] 머리로 잇는다 (12/7 채채: 전개도 면별 대조)
  const pieces = data.getAll('piece').filter((x): x is File => x instanceof File);
  let piece_texts: string[] = [];
  if (pieces.length && image_ok) {
    if (pieces.length > 6) return { ...empty, warnings: ['조각은 6개까지 보낼 수 있음.'] };
    try {
      piece_texts = await Promise.all(pieces.map(async (piece) => {
        const issue = material_file_issue(piece);
        if (issue || !is_image_name(piece.name)) throw new MaterialReadError(issue ?? '조각은 사진만 보낼 수 있음.');
        return transcribe_material(piece.name, await piece.arrayBuffer());
      }));
    } catch (e) {
      return { ...empty, warnings: [e instanceof MaterialReadError ? e.message : '조각을 받아 적지 못함. 다시 시도'] };
    }
    // 12/9 채채: [판독 불가]가 몰린 조각은 받아 적은 글을 화면에 두지 않고 '읽지 않은 조각' 한 줄만 남긴다 (사람이 지울 필요 없게)
    text = blank_heavy_pieces(piece_texts.map((t, i) => `[조각 ${i + 1}]\n${t}`).join('\n\n'));
    from_image = true;
  } else if (file instanceof File) {
    const issue = material_file_issue(file);
    if (issue) return { ...empty, warnings: [issue] };
    try {
      const buf = await file.arrayBuffer();
      let r: { text: string; dropped: string[]; skipped_pages?: number[]; image_pages?: number[] };
      try {
        if (is_image_name(file.name)) throw new ScannedPdfError();
        r = await file_to_text(file.name, buf);
      } catch (e) {
        if (!(e instanceof ScannedPdfError)) throw e;
        if (!image_ok) return { ...empty, needs_image_ok: true, warnings: [IMAGE_SEND_NOTICE] };
        r = { text: await transcribe_material(file.name, buf), dropped: [] };
        from_image = true;
      }
      text = [text, r.text].filter(Boolean).join('\n\n'); dropped = r.dropped; skipped_pages = r.skipped_pages ?? []; image_pages = r.image_pages ?? [];
    } catch (e) {
      return { ...empty, warnings: [e instanceof MaterialReadError ? e.message : '파일 열기 실패. 다른 파일로 시도'] };
    }
  }
  // 주소 · 연락처 · 단가는 [주소1]처럼 가리고(나중에 되돌림), 배합비는 지운다
  // 12/7 채채: 사진은 포장에 인쇄된 공개 자료(전개도 · 라벨)만 받고 이미지가 이미 AI로 갔으므로 주소 · 전화를 가리지 않는다
  const s = from_image ? { text, masks: {} as Record<string, string>, removed: {} as Record<string, number> } : mask_for_ai(text);
  const removed = Object.entries(s.removed).map(([k, n]) => `${k} ${n}곳`);
  if (dropped.length) removed.push(`표의 열 ${dropped.join(', ')}`);
  // 스캔 쪽은 읽지 않았다는 것을 보내기 전 확인 목록에 띄운다 (가린 내용처럼 확인해야 보낼 수 있음)
  if (skipped_pages.length) removed.push(`글자가 없는 스캔 쪽 ${skipped_pages.join(', ')}쪽 (읽지 않음 · 필요하면 그 쪽만 사진이나 PDF로 따로 올리기)`);
  if (image_pages.length) removed.push(`그림으로 붙은 표 · 사진이 있는 쪽 ${image_pages.join(', ')}쪽 (그림 속 글자는 읽지 않음 · 원재료표 · 영양표가 그림이면 그 부분만 사진으로 따로 올리기)`);
  const left = from_image ? [] : find_leftovers(s.text, { allowPercent: true });
  const warnings = !s.text.trim() ? ['읽을 글 없음']
    : left.length ? [`가리지 못한 내용 있음: ${[...new Set(left.map((l) => `${l.name} "${l.sample}"`))].join(', ')}. 오른쪽 글에서 선택해 [선택한 글 가리기] 실행. 그대로 두면 AI로 보내지 않음.`] : [];
  return { original: text.trim(), clean: s.text.trim(), masks: s.masks, removed, warnings, needs_image_ok: false, from_image, piece_texts };
}

/** 2단계: 사람이 확인한 글만 AI로. 한 번 더 지우기 규칙을 거친다.
 *  form을 주면(새 등록 · 수정 중) 지금 화면의 구성품 기준으로 칸을 묻는다. masks는 AI로 보내지 않고 답을 되돌릴 때만 쓴다 */
// trust_product: 이름 검사로 제외된 자료를 담당자가 '이 제품 자료가 맞아요'로 다시 읽을 때 (12/8)
export async function read_material(target: { code: string } | { form: ProductForm }, clean: string, masks: Record<string, string> = {}, filename = '', scope?: FormTab[], from_image = false, trust_product = false) {
  const d = 'code' in target ? await get_product_detail(target.code) : await detail_from_form(target.form);
  if (!d) return { changes: [] as Change[], warnings: ['제품을 찾을 수 없음'], removed: [] as string[], other_products: [] as string[], excluded_reason: undefined, excluded_kind: undefined };
  try {
    // 12/9 채채 결정: 사진 조각 중 [판독 불가]가 몰린 조각(10곳 이상 · 줄 30% 이상)은 칸 뽑기에 보내지 않고 직접 입력 안내만 남긴다
    // 받아 적을 때 이미 비운 조각('읽지 않은 조각' 줄)은 그 줄을 빼고 같은 안내를 남긴다
    // 12/9 채채: '[판독 불가](보이는 글자: A 또는 B)' 후보 중 등록된 이름(제품 · 구성품 · 제조원)이 있으면 그 후보로 읽는다
    const known_names = [d.product.name_ko, d.product.name_en, d.product.manufacturer_name, ...d.components.flatMap((c) => [c.component.name, c.component.manufacturer_name])];
    if (from_image) clean = resolve_known_unclear(clean, known_names);
    const skipped = from_image ? skipped_pieces(clean) : [];
    const unmarked = clean.replace(SKIPPED_PIECE, '');
    const heavy = from_image ? drop_heavy_pieces(unmarked, [d.product.name_ko, d.product.name_en]) : { text: clean, dropped: [] as { piece: number; count: number }[] };
    const heavy_warnings = [...skipped, ...heavy.dropped].map((h) => `조각 ${h.piece}: 흐린 글자가 많아(판독 불가 ${h.count}곳) 값을 읽지 않음. 필요한 값(바코드 등)은 사진을 보고 직접 입력`);
    // 12/9 PR #46 9차: 이름표 없는 제목 줄이 등록된 제품과 규격 · 맛만 다르면(가상 떡볶이 100g × 3 ⇄ × 2) 다른 제품 자료로 보고 읽지 않는다.
    // 담당자가 '이 제품 자료가 맞아요'로 다시 읽을 수 있다 (excluded_kind 'product')
    const other = trust_product === true ? null : variant_title(heavy.text, [d.product.name_ko, d.product.name_en], { photo: from_image });
    if (other) {
      const reason = `자료에 적힌 이름(${other})이 현재 제품(${d.product.name_ko})과 규격 · 맛이 달라 제외. 다른 제품 자료는 해당 제품에서 업로드`;
      return { changes: [] as Change[], warnings: [...heavy_warnings, reason], removed: [] as string[], other_products: [] as string[], excluded_reason: reason as string | undefined, excluded_kind: 'product' as 'product' | undefined };
    }
    const r = await extract_from_text(heavy.text, d, [], masks, filename, scope, from_image, trust_product === true);
    // 탭 안에서 올린 자료는 그 탭 칸의 값만 남긴다 (팝업 탭 범위)
    // 9차: 근거를 잘라 적어 오차 · 조건 표시가 빠진 영양값은 자료 줄 전체를 근거로 바꿔 보류 검사에 걸리게 한다
    const changes = widen_nutrition_evidence(r.changes, from_image ? [heavy.text, strip_unclear(heavy.text, '[판독 불가]')] : [heavy.text]);
    // 12/9 채채 결정: 값에서 멀리 떨어져 따로 적힌 오차 · 범위는 막지 않고, 해당할 수 있는 숫자 칸 값을 짚어 안내만 남긴다
    // 12/9 채채: 사진 자료의 영양값에 원문에 없는 숫자(AI가 반올림 · 지어냄)나 %와 안 맞는 숫자가 있으면 미리 체크하지 않는다
    const comp_names = d.components.map((c) => c.component.name).filter(Boolean);
    // 내용량을 붙인 이름도 넘긴다 — 자료의 제목이 '테스트 떡볶이 300g'처럼 용량만 다른 제품인지 견준다
    const sized = d.product.net_content_value != null && d.product.net_content_unit ? `${d.product.name_ko} ${d.product.net_content_value}${d.product.net_content_unit}` : null;
    const names = { components: comp_names, products: [d.product.name_ko, d.product.name_en, sized] };
    // 12/10 채채: 영양값이 아닌 칸도 자료의 어느 줄에서 나온 값인지 다시 찾아, 근거가 없거나 다른 자리(다른 구성품 · 구성품 구역 · 다른 제품)의 값이면 미리 체크하지 않는다
    const kept = hold_unsure_new_components(hold_ungrounded(hold_unsupported_numbers(scope_changes(changes, scope), heavy.text, { photo: from_image, ...names }), [heavy.text], names), comp_names);
    const far = far_tolerance_warning(kept, [heavy.text]);
    const safe = hold_unclear_ingredients(from_image ? hold_blurry_piece_values(kept, heavy.text) : kept);
    return { other_products: [] as string[], excluded_reason: undefined as string | undefined, excluded_kind: undefined as 'product' | undefined, ...r, warnings: [...heavy_warnings, ...r.warnings, ...(far ? [far] : [])], changes: safe };
  } catch (e) {
    return { changes: [] as Change[], warnings: [e instanceof Error ? e.message : 'AI 읽기 실패.'], removed: [] as string[], other_products: [] as string[], excluded_reason: undefined, excluded_kind: undefined };
  }
}

/** 아직 저장하지 않은 입력 화면 → 읽기용 제품 정보 (AI에게 물을 칸 목록을 만들 때만 씀) */
async function detail_from_form(f: ProductForm): Promise<ProductDetail> {
  const before = f.isNew ? null : await get_product_detail(f.code);
  const r = to_rows({ ...f, p: { ...f.p, name_ko: f.p.name_ko || '새 제품' } }, before);
  return {
    // 번역 줄도 같이 넘긴다: 입력칸 글이 저장된 한국어 그대로면 같은 영어 자료를 다시 읽어도 변경으로 내놓지 않게 (PR #67 검토 05)
    product: { ...r.product, ko_texts: before?.product.ko_texts ?? null, created_at: '', updated_at: '' } as ProductDetail['product'],
    components: r.links.map((l) => {
      const n = r.nutrition.find((x) => x.component_id === l.component_id);
      const { component_id: _id, ...nutrition } = n ?? { component_id: '' };
      void _id;
      return { component: r.components.find((c) => c.id === l.component_id)!, nutrition: n ? (nutrition as ProductDetail['components'][number]['nutrition']) : null, amount: l.amount, unit: l.unit, quantity: l.quantity, sort_order: l.sort_order };
    }),
    ingredients: r.ingredients, exportInfo: r.exportInfo as ProductDetail['exportInfo'], packaging: r.packaging, labelTexts: r.labelTexts,
    statuses: r.statuses.map((x) => ({ ...x, id: '', updated_at: '' })) as ProductDetail['statuses'],
  };
}

/** 목록 · 상세의 "수출할 제품" 체크 */
export async function toggle_export_selected(code: string, selected: boolean, token?: string) {
  await set_export_selected(code, selected, await product_editor_db(token));
  revalidatePath('/products');
  revalidatePath(`/products/${code}`);
}

export async function toggle_products_export_selected(codes: string[], selected: boolean, token?: string) {
  const ids = [...new Set(codes)].filter((code) => /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(code));
  await set_products_export_selected(ids, selected, await product_editor_db(token));
  revalidatePath('/products');
}

/** 상세 할 일 [확정]: 값은 그대로 두고 그 칸만 '확인됨'으로 (key = entity:id:field) */
/** 할 일 "모아야 할 자료" 줄에서 비워 두는 이유를 고를 때 (값은 그대로, 그 칸들의 답변만 바꿔 저장) */
export async function set_wait_reason(code: string, keys: string[], answer: Exclude<Answer, 'confirm'>, token?: string): Promise<SaveResult> {
  const d = await get_product_detail(code);
  if (!d) return { ok: false, errors: ['제품을 찾을 수 없음'] };
  const f = to_form(d);
  const baseline = structuredClone(f);
  f.answers = { ...f.answers, ...Object.fromEntries(keys.map((k) => [k, answer])) };
  return save_product(f, token, baseline);
}

export async function confirm_field(code: string, key: string, expected: ReviewSnapshot, token?: string): Promise<SaveResult> {
  const d = await get_product_detail(code);
  if (!d) return { ok: false, errors: ['제품을 찾을 수 없음'] };
  const item = build_detail_view(d).checks.find((check) => check.key === key);
  // 화면에서 본 값·근거·상태 시각과 지금 저장된 것이 다르면 확정하지 않는다 (12/4 리뷰: 166g을 보는 사이 200g이 저장되면 200g이 확정됨)
  if (!item || expected.key !== key) return stale_confirmation();
  const current = review_snapshot(item);
  if (current.value !== expected.value || current.note !== expected.note || current.updated_at !== expected.updated_at) return stale_confirmation();
  return save_confirmation(d, [item], token);
}

function stale_confirmation(): SaveResult {
  return { ok: false, errors: ['확인 항목이 변경됨. 목록 새로고침 후 다시 확인'] };
}

async function save_confirmation(d: ProductDetail, items: TodoItem[], token?: string): Promise<SaveResult> {
  try {
    const client = await product_editor_db(token);
    await persist_confirmed_fields(d.product.id, items, client);
  } catch (error) {
    if (error instanceof SharedDbWriteBlocked) return { ok: false, errors: [error.message] };
    if (typeof error === 'object' && error !== null && 'message' in error && error.message === 'stale_product_confirmation') return stale_confirmation();
    throw error;
  }
  revalidatePath('/products');
  revalidatePath(`/products/${d.product.code}`);
  return { ok: true, code: d.product.code };
}

/** group: review_source().group (파일 이름 + 읽은 시각) */
export async function confirm_source_fields(code: string, file: string, reviewed: ReviewSnapshot[], token?: string): Promise<SaveResult> {
  const d = await get_product_detail(code);
  if (!d) return { ok: false, errors: ['제품을 찾을 수 없음'] };
  const candidates = new Map(build_detail_view(d).checks.map((item) => [item.key, item]));
  if (!reviewed.length || new Set(reviewed.map(({ key }) => key)).size !== reviewed.length || reviewed.some((expected) => {
    const item = candidates.get(expected.key);
    if (!item || !can_confirm_with_source(item) || review_source(item)?.group !== file) return true;
    const current = review_snapshot(item);
    return current.value !== expected.value || current.note !== expected.note || current.updated_at !== expected.updated_at;
  })) return stale_confirmation();
  return save_confirmation(d, reviewed.map(({ key }) => candidates.get(key)!), token);
}

/** 목록 [삭제] → 휴지통 (12/9 채채: 바로 지우지 않고 30일 안에 되살리기. 30일 지난 것은 다음 삭제 때 실제로 지움) */
export async function delete_product(code: string, token?: string): Promise<SaveResult> {
  // 저장과 같은 권한 확인을 거친다. 팀 공유 DB에서는 담당자 로그인이 없으면 안내만 하고 지우지 않는다 (12/4 리뷰)
  try { await trash_product(code, await editor_label(token), await product_editor_db(token)); }
  catch (e) { if (e instanceof SharedDbWriteBlocked || e instanceof TrashHistoryMissing) return { ok: false, errors: [e.message] }; throw e; }
  revalidatePath('/products');
  revalidatePath('/products/trash');
  return { ok: true, code };
}

/** 휴지통 [영구 삭제] (12/12 채채). 되살리기와 같은 권한 확인을 거친다 */
export async function purge_product(code: string, token?: string): Promise<SaveResult> {
  try { await purge_trashed(code, await product_editor_db(token)); }
  catch (e) {
    if (e instanceof SharedDbWriteBlocked || e instanceof TrashHistoryMissing || e instanceof PurgeNotReady) return { ok: false, errors: [e.message] };
    if (e instanceof Error && /not in trash/i.test(e.message)) return { ok: false, errors: ['휴지통에 없는 제품. 화면 새로고침'] };
    throw e;
  }
  revalidatePath('/products');
  revalidatePath('/products/trash');
  return { ok: true, code };
}

/** 휴지통 [되살리기] */
export async function restore_product(code: string, token?: string): Promise<SaveResult> {
  // 12/9 PR #46 5차: 지운 뒤 같은 이름으로 새 제품을 만들었으면 되살리지 않는다 (등록 때 같은 이름을 막는 규칙과 같게)
  const gone = (await get_trashed_products()).find((x) => x.code === code);
  const same = gone && (await get_products()).find((p) => name_key(p.name_ko) === name_key(gone.name_ko));
  if (same) return { ok: false, errors: [`같은 이름의 제품이 이미 있어 되살리지 않음: ${same.name_ko}. 그 제품 이름을 바꾸거나 지운 뒤 다시 되살리기`], duplicate: { code: same.code, name: same.name_ko } };
  try { await restore_trashed(code, await product_editor_db(token)); }
  catch (e) {
    if (e instanceof SharedDbWriteBlocked || e instanceof TrashHistoryMissing) return { ok: false, errors: [e.message] };
    if (e instanceof Error && /not in trash/i.test(e.message)) return { ok: false, errors: ['휴지통에 없는 제품. 화면 새로고침'] };
    throw e;
  }
  revalidatePath('/products');
  revalidatePath('/products/trash');
  return { ok: true, code };
}

const RESTORE_KO_NOTICE = '되돌리기 완료. 조리방법 · 주의 문구 번역 기록은 다른 저장과 겹쳐 갱신 안 됨. 상세에서 두 칸 확인 필요';
const RESTORE_KO_UNREAD = '되돌리기 완료. 조리방법 · 주의 문구 번역 기록은 DB 조회 실패로 갱신 안 됨. 상세에서 두 칸 확인 필요';

/** 변경 기록 [이 때로 되돌리기]: 그때 저장본의 값 · 확인 상태를 그대로 다시 저장한다. 되돌리기 전 값도 기록에 남아 다시 되돌릴 수 있다.
 *  수출 체크 · 진행 상태는 지금 값 유지. HS 찾기로 확정한 코드는 DB가 덮지 않는다(save_product). 같이 쓰는 구성품은 그 제품에도 반영 */
export async function restore_version(code: string, history_id: string, base?: string, token?: string): Promise<SaveResult> {
  let client: Awaited<ReturnType<typeof product_editor_db>>;
  try { client = await product_editor_db(token); }
  catch (e) { if (e instanceof SharedDbWriteBlocked) return { ok: false, errors: [e.message] }; throw e; }
  const now = await get_product_detail(code);
  if (!now) return { ok: false, errors: ['제품을 찾을 수 없음'] };
  const h = await get_history_snapshot(now.product.id, history_id);
  if (!h) return { ok: false, errors: ['변경 기록을 찾을 수 없음. 화면 새로고침'] };
  // 12/9 PR #46 5차: 화면을 연 뒤 이 제품 · 같이 쓰는 구성품 · 확인 상태가 바뀌었으면 되돌리지 않는다 (그 사이 저장된 값이 지워지지 않게).
  // 6차: 지금은 이 제품에서 빠졌지만 되돌리면 다시 연결되는 구성품(다른 제품이 계속 쓰는 것)도 같이 본다.
  // 화면 표시(base) 없이 부르면 가장 최근 기록만 되돌릴 수 있다
  const stale = { ok: false as const, errors: ['화면을 연 뒤 이 제품이나 같이 쓰는 구성품이 바뀜. 새로고침해서 차이를 다시 보고 되돌리기'] };
  const linked = new Set(now.components.map((c) => c.component.id));
  const detached = h.snapshot.components.some((c) => !linked.has(c.component.id)) ? detached_components(h.snapshot, now, await get_component_library()) : [];
  if (base !== undefined ? base !== history_base(now, detached) : (await list_history(now.product.id))?.[0]?.id !== h.id) return stale;
  // 6차: 되돌리면 이름이 바뀌는데 그 이름을 다른 제품이 쓰고 있으면 막는다 (등록 · 휴지통 되살리기와 같은 규칙)
  if (name_key(h.snapshot.product.name_ko) !== name_key(now.product.name_ko)) {
    const same = (await get_products()).find((p) => p.code !== code && name_key(p.name_ko) === name_key(h.snapshot.product.name_ko));
    if (same) return { ok: false, errors: [`그때 이름(${same.name_ko})을 지금 다른 제품이 쓰고 있어 되돌리지 않음. 그 제품 이름을 먼저 바꾸기`], duplicate: { code: same.code, name: same.name_ko } };
  }
  const rows = rows_from_snapshot(h.snapshot, now, detached);
  const percentage_errors = await shared_percentage_errors(client, now, rows, true);
  if (percentage_errors.length) return { ok: false, errors: percentage_errors };
  // 쓰는 순간에도 DB가 다시 확인한다: 구성품(다시 연결할 것 포함) · 확인 상태가 읽은 뒤 바뀌었으면 저장하지 않는다
  // (6차: 되돌리기와 [확정]이 겹치면 둘 다 성공인데 확정이 '확인 필요'로 돌아가던 것)
  const component_revisions = [...now.components.map((c) => c.component), ...detached.map((l) => l.component)]
    .flatMap((component) => component.updated_at ? [{ id: component.id, updated_at: component.updated_at }] : []);
  const status_at = new Map([...now.statuses, ...detached.flatMap((l) => l.statuses)].map((x) => [`${x.entity_type}:${x.entity_id}:${x.field_key}`, x.updated_at ?? null]));
  const status_revisions = rows.statuses.filter((x) => x.entity_type !== 'ingredient').map((x) => ({
    entity_type: x.entity_type, entity_id: x.entity_id, field_key: x.field_key, updated_at: status_at.get(`${x.entity_type}:${x.entity_id}:${x.field_key}`) ?? null }));
  try {
    // 되돌리기 전 값을 먼저 남긴다. 남기지 못하면 되돌리지 않는다 (되돌린 뒤 다시 되돌릴 수 없게 되지 않게)
    const recorded = await record_history(now, 'restore', await editor_label(token), client);
    if (recorded === false) return { ok: false, errors: [HISTORY_FAILED] };
    try { await persist(rows, now.product.id, client, now.product.updated_at, component_revisions, status_revisions, now.exportInfo); }
    catch (e) { if (typeof recorded === 'string') await settle_history(now.product.id, recorded, false, client); throw e; }
    if (typeof recorded === 'string') await settle_history(now.product.id, recorded, true, client);
  } catch (e) {
    if (e instanceof SharedDbWriteBlocked || e instanceof SaveFeatureCheckFailed || e instanceof PalletColumnMissing) return { ok: false, errors: [e.message] };
    if (e && typeof e === 'object' && 'message' in e && e.message === 'stale_product_edit') return { ok: false, errors: ['그 사이 다른 저장이 있었음. 화면 새로고침 후 다시 되돌리기'] };
    throw e;
  }
  // 12/13: 되돌린 값이 영어 조리방법 · 주의 문구면 저장할 때와 같이 한국어로 (실패해도 되돌리기는 그대로)
  // 번역 줄은 그때 기록의 것(영어 원문 + 한국어)을 되살린다. 그때 기록에 없으면 지금 것 중 글이 맞는 줄, 둘 다 없으면 새로 채움.
  // 쓰는 순간의 DB 값을 다시 읽어 맞춘다: 빠진 번역을 기다리는 사이 다른 창의 목록이 번역 줄을 먼저 채우면 우리 쓰기가 0줄이 되어
  // 그때 기록의 영어 원문이 한국어로 덮인 채 남는다 (PR #67 재검토 ①). 0줄이면 한 번 더 읽어 그때 기록의 쌍을 다시 쓴다
  const names = [rows.product.name_ko, rows.product.name_en, ...rows.components.map((c) => c.name)].filter((n): n is string => !!n);
  // 되돌리기를 시작한 뒤 다른 사람이 저장한 영어 원문 · 한국어 쌍은 그때 기록보다 먼저 쓴다 (PR #67 3차 ①: 한국어가 같으면 그때 기록의 영어로 돌아갔다).
  // 목록이 채운 한국어 단독 줄(ai 아님)은 여기에 들지 않아 그때 기록의 쌍으로 되살린다
  const before_ko = now.product.ko_texts ?? {};
  const saved_later = (cur: KoTexts | null): KoTexts => Object.fromEntries((['cooking', 'caution'] as const).flatMap((k) => {
    const x = cur?.[k];
    return x && x.ai && !/[가-힣]/.test(x.from) && JSON.stringify(x) !== JSON.stringify(before_ko[k] ?? null) ? [[k, x]] : [];
  }));
  // 'ok' 맞춤 · 'none' 번역 줄 칸이 없는 DB(마이그레이션 전)라 맞출 것 없음 · 'busy' 세 번 모두 다른 저장과 겹침 · 'unread' 다시 읽지 못함
  const restore_ko = async (): Promise<'ok' | 'none' | 'busy' | 'unread'> => {
    let last: 'busy' | 'unread' = 'busy';
    for (let attempt = 0; attempt < 3; attempt += 1) {
      let got: { data: unknown; error: { code?: string } | null };
      try { got = await client!.from('products').select('id, cooking_en, caution_en, ko_texts, updated_at').eq('id', now.product.id).maybeSingle(); }
      catch { last = 'unread'; continue; }
      if (got.error?.code === '42703' || got.error?.code === 'PGRST204') return 'none';
      if (got.error || !got.data) { last = 'unread'; continue; }   // 잠깐 조회 실패: 다시 읽는다 (3차 ②: 전에는 성공으로 끝냈다)
      const row = got.data as { id: string; cooking_en: string | null; caution_en: string | null; ko_texts: KoTexts | null; updated_at: string | null };
      const pick = ko_texts_matching(row, saved_later(row.ko_texts), h.snapshot.product.ko_texts, row.ko_texts);
      if (await save_ko_texts(client, { ...row, ko_texts: pick }, names, row.ko_texts ?? null, row.updated_at)) return 'ok';
      last = 'busy';
    }
    return last;
  };
  // 값은 되돌렸는데 번역 줄을 끝내 못 맞췄으면 성공으로만 끝내지 않고 알린다 (PR #67 재검토 ① 후속)
  let notice: string | undefined;
  if (client) {
    const done = await restore_ko().catch(() => 'unread' as const);
    if (done === 'busy') notice = RESTORE_KO_NOTICE;
    if (done === 'unread') notice = RESTORE_KO_UNREAD;
  }
  else {
    const restored_text = { cooking_en: rows.product.cooking_en ?? null, caution_en: rows.product.caution_en ?? null };
    await save_ko_texts(client, { id: now.product.id, ...restored_text, ko_texts: ko_texts_matching(restored_text, h.snapshot.product.ko_texts, now.product.ko_texts) }, names, now.product.ko_texts ?? null).catch(() => false);
  }
  revalidatePath('/products');
  revalidatePath(`/products/${code}`);
  return notice ? { ok: true, code, notice } : { ok: true, code };
}

/** 12/11 채채: 이미 등록된 제품도 조리방법 · 주의 문구 한국어 값 채우기. 목록 화면이 한 번 부름 (빠진 것만, 영어 원문만 AI) → 채운 제품 수 */
export async function fill_missing_ko_texts(token?: string): Promise<number> {
  let client: Awaited<ReturnType<typeof product_editor_db>>;
  try { client = await product_editor_db(token); } catch { return 0; }
  if (!client) return 0;
  const { data, error } = await client.from('products').select('id, name_ko, name_en, cooking_en, caution_en, ko_texts, updated_at').neq('status', 'archived');
  if (error || !data) return 0;   // 마이그레이션 전(ko_texts 칸 없음)이면 조용히 끝
  let n = 0;
  for (const row of data as { id: string; name_ko: string | null; name_en: string | null; cooking_en: string | null; caution_en: string | null; ko_texts: KoTexts | null; updated_at?: string | null }[]) {
    const raw = { ...row, ko_texts: row.ko_texts ?? null };
    const empty_old = !row.ko_texts && !row.cooking_en && !row.caution_en;
    if (empty_old) continue;
    if (!needs_ko_fill(raw) && !needs_ko_swap(raw) && row.ko_texts) continue;
    // 읽은 뒤 다른 저장(되돌리기 등)이 있었으면 쓰지 않는다: 본문은 같고 번역 줄만 바뀐 저장을 옛 줄로 덮지 않게 (PR #67 4차). 다음에 목록을 열 때 다시 채움
    if (await save_ko_texts(client, raw, [row.name_ko, row.name_en].filter((x): x is string => !!x), raw.ko_texts, row.updated_at)) n += 1;
  }
  if (n) revalidatePath('/products');
  return n;
}
