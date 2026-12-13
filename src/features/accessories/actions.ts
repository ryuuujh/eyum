'use server';
// 부속물품 화면 동작 (Claude). 11/28 캔버스 결정: 이름만 받고 HS 후보부터, 보관 대신 삭제, 옵션은 팝업으로 추가.
import { normalize_unit_weight, unit_weight_issue } from './unit_weight';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { AccessoryDbMissing, accessory_editor_db, accessory_flow, accessory_reader_ok, get_accessory } from './data';
import { SharedDbWriteBlocked, product_editor_db, product_write_restricted } from '@/features/products/data';
import { prepare_for_ai } from '@/lib/sanitize';
import { use_class, type HsAiOpinion, type HsHit, type HsPreview, type HsQuery } from './hs_reasons';
import { hs_engine_enabled, run_hs_engine } from './hs_engine';
import { ask_hs_ai_opinion, hs_ai_opinion_enabled } from './hs_ai_opinion';

const s = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
const refresh = (id?: string) => { revalidatePath('/products'); if (id) revalidatePath(`/products/accessories/${id}`); };
// "면 · 천"처럼 고른 말은 낱말로 나눠 같이 찾는다 (이름이 코드표에 없을 때 재질 · 용도로 찾기)
const words = (v?: string) => (v ?? '').split(/\s*·\s*|\s+/).filter(Boolean);
const query_of = (q: HsQuery) => ({ name: q.name.trim(), material: words(q.material)[0] ?? '', purpose: words(q.purpose)[0] ?? '', shape: q.shape ?? '',
  extra: [...words(q.material), ...words(q.purpose)].slice(0, 5) });

/** 저장하지 않고 HS 후보만 (새 부속물품 · 목록의 [HS 찾기])
 *  순서(12/1 채채 결정): ① 우리가 확정한 적 있는 물품(DB에 쌓인 확정 기록) → ② 규칙 엔진 1~3위 → ③ 코드표 · 표준품명 낱말 검색.
 *  엔진은 3위 후보와 근거만 보여 주고, 최종 확정은 사람이 한다. 엔진이 꺼져 있거나 실패하면 ①③만 나온다. */
export async function preview_accessory_hs(q: HsQuery, token?: string): Promise<HsPreview> {
  // 12/8 PR #42 2차 리뷰: 목록 · 상세처럼 팀 DB에서는 로그인한 팀원만 (HS 후보에 우리가 확정한 물품 기록이 섞여 나온다)
  if (!(await accessory_reader_ok(token).catch(() => false))) {
    return { hits: [], question: null, broker: null, material_used: null, use_used: null, blocked: '로그인한 혜윰 팀원만 HS 후보를 볼 수 있음. 로그인한 뒤 다시 찾기.' };
  }
  return (await build_preview(q)).preview;
}

/** AI 의견(유료 호출)은 부속물품을 저장할 수 있는 담당자만 (팀 DB: 로그인 + product_writer). 로컬 DB에서는 확인 없음 */
async function hs_writer_ok(token?: string) {
  if (!product_write_restricted()) return true;
  try { await product_editor_db(token); return true; } catch { return false; }
}

/** 직원이 [AI 의견 받기]를 눌렀을 때만 부른다 (유료 호출 1회). 후보는 서버에서 다시 만들어 그 안에서만 고르게 한다.
 *  12/8 채채 결정: 엔진 순서는 바꾸지 않고 표시만. 적은 재질과 다른 재질의 코드를 고른 의견은 표시하지 않는다. */
/** extra: [AI 의견 다시 받기] 때 직원이 더 적은 특징. AI에게만 보내고 엔진 후보는 바꾸지 않는다 */
export async function accessory_hs_ai_opinion(q: HsQuery, extra = '', token?: string): Promise<HsAiOpinion> {
  if (!hs_ai_opinion_enabled()) return { ok: false, message: 'AI 의견은 꺼져 있음.' };
  if (!(await hs_writer_ok(token))) return { ok: false, message: 'AI 의견은 부속물품 담당자 계정으로 로그인해야 받을 수 있음.' };
  const { preview, blocked } = await build_preview(q);
  if (preview.question?.required) return { ok: false, message: '위 질문에 먼저 답하기. 답에 따라 후보가 바뀜.' };
  const candidates = preview.hits.filter((h) => h.hsk10).map((h) => ({
    hsk10: h.hsk10 as string, label: h.label, cases: [...(h.clip ?? []).map((c) => c.name), ...h.cases].slice(0, 3),
  }));
  return ask_hs_ai_opinion({ name: q.name, material: q.material || preview.material_used || '', purpose: q.purpose || preview.use_used || '',
    answers: (q.answers ?? []).filter((a) => a && a !== '모르겠음'), extra: extra.trim().slice(0, 200) }, candidates, blocked);
}

async function build_preview(q: HsQuery): Promise<{ preview: HsPreview; blocked: string[] }> {
  if (!q.name.trim()) return { preview: { hits: [], question: null, broker: null, material_used: null, use_used: null }, blocked: [] };
  // 엔진이 정한 용도 묶음(예: 질문에서 고른 식기용)으로 DB도 찾는다. 용도를 직접 적었을 때와 질문에서 골랐을 때 후보가 같게 (PR #12 리뷰 3번)
  const engine = await run_hs_engine({ name: q.name, material: q.material, use: q.purpose, answers: q.answers });
  // 재질도 같다: 질문에 답해 정해진 재질(예: 플라스틱)이 있으면 직접 고른 것처럼 DB에서도 그 재질로 찾는다
  const answered_material = q.answers?.length ? engine?.material_used ?? '' : '';
  const db = await accessory_flow<HsHit[]>('preview', query_of({ ...q, material: q.material || answered_material, purpose: engine?.use_used || q.purpose }));
  const key = (h: { hs6: string; hsk10: string | null }) => h.hsk10 ?? h.hs6;
  // 혜윰 확정 목록(12/1)이 맨 위. 재질이 다르다고 나온 줄은 엔진 후보 뒤로
  // 질문에 답해 재질이 정해졌으면(예: 에코백 → 면) 그 재질로 혜윰 확정 목록 줄을 다시 비교한다 (PR #12 리뷰 4번)
  const norm = (s?: string | null) => (s ?? '').replace(/\s+/g, '').toLowerCase();
  // 직원이 고른 재질이 있으면 그대로, 없을 때만 질문 답으로 정해진 재질 (엔진이 '금속'→'철강'처럼 바꾼 말은 쓰지 않음)
  const used = norm(q.material || (q.answers?.length ? engine?.material_used : ''));
  // 질문에서 용도를 골랐으면(예: 컵 → 식기용) 다른 용도로 확정한 목록 줄도 구별해 아래로 (PR #12 리뷰 4번)
  // 직접 적은 용도든 질문에서 고른 용도든 같은 묶음으로 비교한다 (PR #12 리뷰 3번)
  const use = use_class(engine?.use_used || q.purpose);
  const library = db.filter((h) => h.source === 'hyeyum_library').map((h) => {
    if (!h.library) return h;
    const other_material = h.library.other_material || (!!used && !!norm(h.library.material) && norm(h.library.material) !== used);
    const other_use = !!use && !!use_class(h.library.purpose) && use_class(h.library.purpose) !== use;
    return { ...h, library: { ...h.library, other_material, other_use } };
  });
  const is_low = (h: HsHit) => !!(h.library?.other_material || h.library?.other_use);
  const lib_low = library.filter(is_low);
  const registered = [...library.filter((h) => !is_low(h)), ...db.filter((h) => h.source === 'registered_item')];
  const taken = new Set(registered.map(key));
  const question = engine?.ask ?? null;
  const ask = engine?.held ? engine.question : null;
  const ranked: HsHit[] = (engine?.candidates ?? []).filter((c) => !taken.has(c.hsk10)).map((c) => ({
    hs6: c.hs6, hsk10: c.hsk10, label: c.label, source: 'engine', score: 0, term: q.name, rank: c.rank, ask, question, choices: engine?.material_choices ?? null,
    clip: c.cases ?? [], note: c.note ?? null, why: engine?.why ?? [], item_cases: engine?.item_cases ?? [], item_word: engine?.item_word ?? null,
    cases: db.find((h) => key(h) === c.hsk10)?.cases ?? [],
  }));
  ranked.forEach((h) => taken.add(key(h)));
  // 같은 물품이 관세청에서 다른 코드로 2건 이상 결정됐으면 그 코드도 고를 수 있게 후보로 넣는다 (예: 철제 고리 달린 키링 → 7326)
  // 지금 코드표에 없는 옛 코드는 고를 수 없게 빼고, 근거 표에만 참고로 남긴다 (PR #12 리뷰 4번)
  const by_case: HsHit[] = (engine?.item_cases ?? []).filter((g) => g.count >= 2 && g.active !== false && !taken.has(g.hsk10)).slice(0, 2).map((g) => ({
    hs6: g.hsk10.slice(0, 6), hsk10: g.hsk10, label: g.label, source: 'clip_case', score: 0, term: q.name, clip: g.examples,
    item_word: engine?.item_word ?? null, note: `${g.count}건`, cases: db.find((h) => key(h) === g.hsk10)?.cases ?? [],
  }));
  by_case.forEach((h) => taken.add(key(h)));
  // 적은 이름 · 재질과 가장 닮은 관세청 사례의 코드도 하나 더한다 (규칙에 없는 물품 대비, 위 후보에 없을 때만)
  const sim = engine?.similar_case;
  const by_similar: HsHit[] = sim && !taken.has(sim.hsk10) ? [{
    hs6: sim.hsk10.slice(0, 6), hsk10: sim.hsk10, label: sim.label, source: 'similar_case', score: 0, term: q.name, clip: sim.examples,
    cases: db.find((h) => key(h) === sim.hsk10)?.cases ?? [],
  }] : [];
  by_similar.forEach((h) => taken.add(key(h)));
  // 엔진 후보가 있으면 낱말 검색 결과는 엔진과 같은 호(앞 4자리)만 남긴다 ("면"으로 찾다 면양 · 당면이 섞이는 것 방지)
  const heads = new Set(ranked.map((h) => h.hs6.slice(0, 4)));
  const rest = db.filter((h) => !taken.has(key(h)) && (!heads.size || heads.has(h.hs6.slice(0, 4))));
  const low = lib_low.filter((h) => !taken.has(key(h)));
  low.forEach((h) => taken.add(key(h)));
  const out = [...registered, ...ranked, ...by_case, ...by_similar, ...low, ...rest.filter((h) => !taken.has(key(h)))].slice(0, 8);
  // 질문 · 관세사 안내는 후보와 따로 돌려준다 (후보가 0개인 낯선 물품도 질문이 보이게, PR #12 리뷰 4번)
  return { preview: { hits: out, question, broker: engine?.broker ?? null, material_used: engine?.material_used ?? null, use_used: engine?.use_used ?? null,
    ai_ready: hs_ai_opinion_enabled() }, blocked: engine?.other_material_prefixes ?? [] };
}

export type Pick = { hs6: string; hsk10: string | null; by: string; why: string } | null;
const pick_of = (p: Pick) => (p ? { hs6: p.hs6, hsk10: p.hsk10, by: p.by.trim(), why: p.why.trim() } : {});

async function require_hs_answers(q: HsQuery) {
  if (!q.name.trim()) throw new Error('부속물품 이름을 입력 필요.');
  if (!hs_engine_enabled()) return;
  const engine = await run_hs_engine({ name: q.name, material: q.material, use: q.purpose, answers: q.answers });
  if (!engine) throw new Error('필수 질문을 확인하지 못함. 다시 찾거나 HS를 보류 필요.');
  if (engine.ask?.required) throw new Error('필수 질문에 답한 뒤 HS를 확정 필요.');
}

/** 새 부속물품 등록. pick이 없으면 HS 보류로 등록. 12/8: 쓰기는 모두 담당자 토큰 확인 (팀 DB) */
export async function register_accessory(q: HsQuery, pick: Pick, token?: string) {
  const writer = await accessory_editor_db(token);
  if (pick) await require_hs_answers(q);
  const r = await accessory_flow('register', { ...query_of(q), ...pick_of(pick) }, writer);
  refresh(r.id);
  return r;
}

/** 이미 있는 옵션에 HS 고르기 · 보류 */
/** 12/8 3차 리뷰: base = HS 찾기 화면을 열 때의 재질 · 용도. 그사이 다른 담당자가 바꿨으면 확정하지 않는다 (옛 화면 값으로 되돌아가지 않게).
 *  DB 함수(accessory_register_hs)가 옵션 행을 잠근 채 한 번 더 확인한다 (20261208000900)
 *  12/8 통합 검토 4번: 물품 이름 · 지금 HS · 검토 상태도 같이 본다. 이름이 바뀐 뒤 옛 화면에서 옛 코드를 확정하거나,
 *  다른 담당자가 방금 확정한 HS를 옛 화면의 보류가 덮지 않게 확정 · 보류 모두 막는다 (20261208001000) */
export type HsBase = { material: string; purpose: string; name?: string; hs6?: string | null; hsk10?: string | null; state?: string };
const hs_base_changed = (base: HsBase, name: string, now: { material: string; purpose: string; hs6: string | null; hsk10: string | null; state: string }) =>
  now.material !== base.material || now.purpose !== base.purpose
  || (base.name !== undefined && name !== base.name)
  || (base.hs6 !== undefined && (now.hs6 ?? null) !== (base.hs6 ?? null))
  || (base.hsk10 !== undefined && (now.hsk10 ?? null) !== (base.hsk10 ?? null))
  || (base.state !== undefined && now.state !== base.state);
export async function choose_option_hs(id: string, option_id: string, q: HsQuery, pick: Pick, token?: string, base?: HsBase) {
  const writer = await accessory_editor_db(token);
  if (pick || base) {
    const accessory = await get_accessory(id);
    const now = accessory?.options.find((option) => option.optionId === option_id && !option.archived);
    if (!accessory || !now) throw new Error('부속물품 옵션을 찾을 수 없음.');
    if (base && hs_base_changed(base, accessory.name, now)) throw new Error('accessory_changed_meanwhile');
    if (pick) await require_hs_answers({ ...q, name: accessory.name });
  }
  await accessory_flow('hs', { id, optionId: option_id, ...query_of(q), ...pick_of(pick), ...(base ? { expect: base } : {}) }, writer);
  refresh(id);
}

export async function save_accessory_hs(q: HsQuery, pick: Pick, target?: { id: string; option_id: string; base?: HsBase }, token?: string) {
  let created_id = '';
  try {
    if (target) await choose_option_hs(target.id, target.option_id, q, pick, token, target.base);
    else created_id = (await register_accessory(q, pick, token)).id;
    return { ok: true, id: target?.id ?? created_id } as const;
  } catch (error) {
    const reason = error instanceof Error ? error.message : '';
    const message = error instanceof SharedDbWriteBlocked ? error.message
      : error instanceof AccessoryDbMissing ? '부속물품 저장 연결이 없음. Supabase 주소와 서비스 키 설정을 확인 필요.'
      : reason.includes('accessory_changed_meanwhile') ? '다른 담당자가 그사이 이 물품의 이름 · 재질 · 용도나 HS를 바꿔 저장하지 않았음. 화면을 새로 고쳐 바뀐 내용을 확인한 뒤 다시 찾기.'
      : reason === 'Select a candidate from the current search' ? '현재 코드표로 이 HS 후보를 확인할 수 없음. 다시 찾거나 HS를 보류하고 저장 필요.'
      : /schema cache|permission denied/.test(reason) ? '부속물품 저장 함수나 실행 권한을 확인 필요. 입력은 유지됨.'
      : ['부속물품 이름을 입력 필요.', '필수 질문을 확인하지 못함. 다시 찾거나 HS를 보류 필요.',
        '필수 질문에 답한 뒤 HS를 확정 필요.', '부속물품 옵션을 찾을 수 없음.'].includes(reason) ? reason
      : '부속물품을 저장하지 못함. 입력은 유지됨. 연결을 확인한 뒤 다시 저장 필요.';
    return { ok: false, message } as const;
  }
}

/** [+ 옵션] 팝업. 처음 나눌 때는 지금 옵션 이름도 받는다. 추가하면 새 옵션의 HS 찾기로 */
export async function add_option(id: string, v: { optionName: string; defaultName?: string; material?: string; purpose?: string }, token?: string) {
  let writer: Awaited<ReturnType<typeof accessory_editor_db>>;
  try { writer = await accessory_editor_db(token); }
  catch (e) { if (e instanceof SharedDbWriteBlocked) return { ok: false, message: e.message } as const; throw e; }
  const r = await accessory_flow('add_option', { id, ...v }, writer);
  refresh(id);
  redirect(`/products/accessories/${id}/hs?option=${r.optionId}`);
}

/** 옵션을 추가할 때 이 물품에 쓰이는 재질 목록 (예: 에코백 → 면 · 폴리에스테르 · 부직포). 엔진이 꺼져 있거나 물품 종류를 모르면 null → 화면이 기본 목록을 쓴다 */
export async function option_material_choices(name: string, token?: string): Promise<string[] | null> {
  if (!(await accessory_reader_ok(token).catch(() => false))) return null;
  const r = await run_hs_engine({ name });
  return r?.material_choices?.length ? r.material_choices : null;
}

/** 삭제. 권한이 없으면 { ok: false, errors } (삭제 확인창이 그대로 보여 줌) */
async function guarded(run: () => Promise<unknown>) {
  try { await run(); return { ok: true } as const; }
  catch (e) { if (e instanceof SharedDbWriteBlocked || e instanceof AccessoryDbMissing) return { ok: false, errors: [e instanceof SharedDbWriteBlocked ? e.message : '부속물품 저장 연결이 없음.'] } as const; throw e; }
}
export async function delete_accessory(id: string, token?: string) {
  const r = await guarded(async () => accessory_flow('delete_item', { id }, await accessory_editor_db(token))); refresh(); return r;
}
export async function delete_option(id: string, option_id: string, token?: string) {
  const r = await guarded(async () => accessory_flow('delete_option', { id, optionId: option_id }, await accessory_editor_db(token))); refresh(id); return r;
}

/** 상세 "물품 정보" 저장. 옵션이 하나면 재질 · 용도도 같이 (옵션이 여럿이면 옵션마다 HS 찾기에서 고름)
 *  12/8 PR #42 리뷰 반영:
 *  - 화면을 열 때의 값(base_…)과 비교해 내가 바꾼 칸만 저장한다. 이름만 고쳐 저장해도 그사이 다른 사람이 바꾼 입수 · 중량 · 설명이 되돌아가지 않는다.
 *  - 내가 바꾼 칸을 다른 사람도 다르게 바꿨으면 아무것도 저장하지 않고 어느 칸인지 알려 준다.
 *  - 물품 정보 · 재질 · 모든 옵션 중량을 DB 함수 하나(accessory_save_info)로 저장한다. 하나라도 실패하면 모두 되돌아간다. */
export async function save_accessory_info(id: string, f: FormData) {
  if (!s(f, 'name')) return;
  const back = (q: string): never => redirect(`/products/accessories/${id}?${q}`);
  // 12/8: 화면(AccessoryInfoForm)이 로그인 토큰을 access_token 칸에 실어 보낸다
  let client: Awaited<ReturnType<typeof accessory_editor_db>>;
  try { client = await accessory_editor_db(s(f, 'access_token') || undefined); }
  catch (e) {
    const message = e instanceof SharedDbWriteBlocked ? e.message : '부속물품 저장 연결이 없음.';
    redirect(`/products/accessories/${id}?error=${encodeURIComponent(message)}`);
  }
  const a = await get_accessory(id);
  if (!a) return;
  // 12/13: 입수 · CTN 중량 칸이 있던 옛 화면에서 보낸 저장은 그 값을 조용히 버리지 않고 알린다
  if ([...f.keys()].some((k) => /^(?:units|net|gross)_/.test(k))) {
    redirect(`/products/accessories/${id}?weights_error=${encodeURIComponent('화면이 바뀌어 저장하지 않았음. 새로 고친 뒤 다시 입력 필요. 아무것도 바뀌지 않았음')}#weights`);
  }
  // 12/13: 개당 순중량은 아는 모양(0보다 큰 숫자)만 받는다. 바꾼 칸만 본다
  for (const o of a.options) {
    const key = `unit_g_${o.optionId}`;
    if (!f.has(key)) continue;
    f.set(key, normalize_unit_weight(s(f, key)));   // 천 단위 쉼표(1,000)는 떼고 본다
    if (f.has(`base_${key}`) && s(f, key) === s(f, `base_${key}`)) continue;
    const issue = unit_weight_issue(s(f, key));
    if (issue) redirect(`/products/accessories/${id}?weights_error=${encodeURIComponent(`${issue}. 아무것도 바뀌지 않았음`)}#weights`);
  }
  const conflicts: string[] = [];
  // 화면을 열 때 값(base) · 내 값(mine) · 지금 DB 값(now): 내가 안 바꿨으면 지금 값 유지, 바꿨는데 다른 사람도 다르게 바꿨으면 충돌
  const merge = (label: string, key: string, now: string) => {
    const mine = s(f, key);
    if (!f.has(`base_${key}`)) return mine;   // 옛 화면에서 보낸 저장(기준 값 없음)은 그대로
    const base = s(f, `base_${key}`);
    if (mine === base) return now;
    if (now !== base && now !== mine) conflicts.push(label);
    return mine;
  };
  const num = (v: number | null) => (v == null ? '' : String(v));
  const info = { name: merge('물품 이름', 'name', a.name), nameEn: merge('영문 이름', 'nameEn', a.nameEn), description: merge('설명', 'description', a.description ?? '') };
  const only = a.options.length === 1 ? a.options[0] : null;
  const option = only ? { material: merge('재질', 'material', only.material), purpose: merge('용도', 'purpose', only.purpose) } : null;
  // 12/13 채채: 박스 입수 · 총중량은 받지 않고 개당 순중량(g)만 받는다 (바뀐 옵션만, 넣으면 확인됨).
  // 이미 저장된 입수 · CTN 중량은 지우지 않도록 지금 값을 그대로 다시 보낸다 (DB 함수가 받은 값으로 덮어쓰기 때문)
  const weights = a.options.filter((o) => f.has(`unit_g_${o.optionId}`)).flatMap((o) => {
    const tag = a.options.length > 1 ? `${o.optionName || '기본'} ` : '';
    const unit_g = merge(`${tag}개당 순중량`, `unit_g_${o.optionId}`, num(o.unitWeightG));
    const next = {
      // 개당 순중량은 바꿨을 때만 보낸다 (안 보내면 DB 함수가 지금 값을 그대로 둔다)
      ...(unit_g !== num(o.unitWeightG) ? { unitWeightG: unit_g } : {}),
      unitsPerCtn: num(o.unitsPerCtn), ctnNetKg: num(o.ctnNetKg), ctnGrossKg: num(o.ctnGrossKg),
      // 12/12 채채: CI/PL용 원산지도 같은 표에서 (넣으면 확인됨)
      ...(f.has(`origin_${o.optionId}`) ? { origin: merge(`${tag}원산지`, `origin_${o.optionId}`, o.origin ?? '') } : {}),
    };
    const same = next.unitWeightG === undefined
      && (next.origin === undefined || next.origin === (o.origin ?? ''));
    return same ? [] : [{ optionId: o.optionId, ...next }];
  });
  // 12/8 3차 리뷰: 옵션 하나짜리 화면에서 재질 · 용도를 고쳤는데 그사이 옵션이 추가됐으면, 고친 값을 조용히 버리지 않고 알린다
  if (!only && f.has('base_material')) {
    for (const [label, key] of [['재질', 'material'], ['용도', 'purpose']] as const) {
      if (s(f, key) !== s(f, `base_${key}`)) conflicts.push(`${label}(그사이 옵션이 추가돼 옵션마다 따로 정함)`);
    }
  }
  if (conflicts.length) {
    back(`error=${encodeURIComponent(`다른 담당자가 먼저 바꾼 칸이 있어 저장하지 않았음: ${conflicts.join(', ')}. 새로 고친 값을 확인한 뒤 다시 저장 필요.`)}`);
  }
  const payload: Record<string, unknown> = { weights };
  if (info.name !== a.name || info.nameEn !== a.nameEn || info.description !== (a.description ?? '')) payload.rename = { id, ...info };
  if (only && option && (option.material !== only.material || option.purpose !== only.purpose)) {
    payload.option = { id, optionId: only.optionId, optionName: only.optionName, code: only.code, material: option.material, purpose: option.purpose, shape: only.shape, size: only.size };
  }
  // 12/8 PR #42 2차 리뷰: 이번에 쓰는 칸마다 서버가 읽은 값을 같이 보내고, DB 함수가 행을 잠근 채 지금 값과 같은지 확인한다(20261208000800).
  // 두 사람이 같은 순간에 저장해도 늦은 쪽은 'accessory_changed_meanwhile'로 막혀 앞사람 값이 사라지지 않는다
  const expect_options = new Map<string, Record<string, unknown>>();
  const expect_option = (optionId: string) => expect_options.get(optionId) ?? expect_options.set(optionId, { optionId }).get(optionId)!;
  if (payload.option && only) Object.assign(expect_option(only.optionId), { material: only.material, purpose: only.purpose, optionName: only.optionName, code: only.code ?? '', shape: only.shape, size: only.size });
  for (const w of weights) {
    const o = a.options.find((x) => x.optionId === w.optionId);
    if (o) Object.assign(expect_option(o.optionId), { unitWeightG: o.unitWeightG, unitsPerCtn: o.unitsPerCtn, ctnNetKg: o.ctnNetKg, ctnGrossKg: o.ctnGrossKg, ...(w.origin !== undefined ? { origin: o.origin ?? '' } : {}) });
  }
  payload.expect = {
    id,
    optionCount: a.options.length,
    ...(payload.rename ? { name: a.name, nameEn: a.nameEn, description: a.description ?? '' } : {}),
    options: [...expect_options.values()],
  };
  // 개당 순중량을 바꾸는 저장은 DB 함수가 그 칸을 아는지 먼저 본다 (마이그레이션 20261213000100 전의 DB는 값을 조용히 버린다)
  if (weights.some((w) => w.unitWeightG !== undefined)) {
    const features = await client.rpc('accessory_save_features');
    if (features.error || !Array.isArray(features.data) || !features.data.includes('unit_weight_g')) {
      back(`weights_error=${encodeURIComponent('DB가 개당 순중량을 저장하지 못해 저장 못 함 (DB 담당자에게 마이그레이션 20261213000100 적용 요청). 아무것도 바뀌지 않았음')}#weights`);
    }
  }
  const { error } = await client.rpc('accessory_save_info', { p: payload });
  if (error?.message.includes('accessory_changed_meanwhile')) {
    refresh(id);
    const what = error.message.split('accessory_changed_meanwhile:')[1]?.trim();
    back(`error=${encodeURIComponent(`다른 담당자가 방금 저장한 칸이 있어 저장하지 않았음${what ? `: ${what}` : ''}. 새로 고친 값을 확인한 뒤 다시 저장 필요.`)}`);
  }
  if (error) {
    refresh(id);
    back(`weights_error=${encodeURIComponent(error.message.length < 80 ? error.message : '저장하지 못함. 값을 확인 필요. 아무것도 바뀌지 않았음.')}#weights`);
  }
  refresh(id);
  // 12/8 채채: 저장하면 부속물품 목록으로 돌아간다
  redirect('/products#accessories');
}

/** E-3 "AI에게 보낼 내용" 확인. 단가 · 공급처 · 주소가 섞이면 막는다.
 *  실제 AI 호출은 키 · 비용이 정해진 뒤 붙인다 (지금은 보낼 내용 확인까지만) */
export async function ask_ai_hs(fields: Record<string, string>): Promise<{ ok: false; message: string }> {
  const r = prepare_for_ai({ item_type: 'accessory', fields });
  if (!r.ok || Object.keys(r.removed).length) return { ok: false, message: '보낼 내용에 단가 · 공급처 · 주소 같은 정보가 섞여 있어 보내지 않았음. 그 부분을 지우고 다시 누르기.' };
  return { ok: false, message: 'AI 연결은 키와 비용이 정해진 뒤에 붙임. 지금은 HS 보류로 등록해 두고, 나중에 목록의 [HS 찾기]에서 다시 찾을 수 있음.' };
}
