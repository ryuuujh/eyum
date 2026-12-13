// 휴지통 · 변경 기록 (Claude, 12/9 채채 결정: 백업 1 · 2). DB 함수는 20261209000100_product_trash_history.sql
// 휴지통: 지운 제품은 30일 동안 숨겨 두고 되살릴 수 있다. 30일이 지나면 다음 삭제 때 실제로 지운다.
// 변경 기록: 저장할 때마다 바뀌기 전 제품 전체를 한 줄 남긴다 (제품마다 최근 50개). 예전 값 보기 · 이 때로 되돌리기.
import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { product_write_restricted, read_db, require_product_reader, write_db, type ProductDetail } from './data';
import { remove_product } from './persist';
import type { Product } from './types';
import * as S from './sample';

export const TRASH_DAYS = 30;
export const HISTORY_KEEP = 50;
const DAY = 24 * 60 * 60 * 1000;

type Client = SupabaseClient | null;
export type TrashedProduct = Pick<Product, 'id' | 'code' | 'name_ko'> & { trashed_at: string; trashed_by: string | null; days_left: number };
export type HistoryRow = { id: string; created_at: string; change_kind: 'save' | 'restore'; changed_by: string | null };

/** DB에 이 마이그레이션이 아직 없으면 (함수 · 표 없음) */
export class TrashHistoryMissing extends Error {
  constructor() { super('DB에 휴지통 기능이 아직 없어 지울 수 없음 (DB 담당자에게 마이그레이션 20261209000100 적용 요청)'); }
}
const missing = (e: unknown) => {
  const code = e && typeof e === 'object' && 'code' in e ? (e as { code?: string }).code : undefined;
  return code === 'PGRST202' || code === '42883' || code === '42P01' || code === 'PGRST205' || code === '42703' || code === 'PGRST204';
};
const NO_COLUMN = '42703';

// 예시 데이터 모드(DB 없음)용 기록. 서버 메모리라 다시 켜면 사라진다 (예시 모드 저장과 같음)
type SampleTrash = { trashed_at: string; trashed_by: string | null; trashed_status: 'draft' | 'active' };
const g = globalThis as unknown as { __product_trash?: Map<string, SampleTrash>; __product_history?: (HistoryRow & { product_id: string; snapshot: ProductDetail; pending?: boolean })[] };
const sample_trash = (g.__product_trash ??= new Map());
const sample_history = (g.__product_history ??= []);

/** 기록 읽기 연결: 팀 DB는 로그인 팀원 확인 뒤 서버 키, 로컬은 쓰기 연결(서버 키). 기록 표는 공개 키로 못 읽는다 */
async function history_reader(): Promise<Client> {
  if (product_write_restricted()) { const c = read_db(); if (c) await require_product_reader(); return c; }
  return write_db();
}

/** 목록 [삭제] → 휴지통으로 */
export async function trash_product(code: string, by: string | null, client: Client) {
  if (!client) {
    const p = S.sample_products.find((x) => x.code === code && x.status !== 'archived');
    if (!p) throw new Error('Product not found');
    sample_trash.set(p.id, { trashed_at: new Date().toISOString(), trashed_by: by, trashed_status: p.status === 'active' ? 'active' : 'draft' });
    p.status = 'archived'; p.export_selected = false;
    await purge_sample();
    return;
  }
  const { error } = await client.rpc('trash_product', { p_code: code, p_by: by });
  if (error) { if (missing(error)) throw new TrashHistoryMissing(); throw error; }
}

async function purge_sample() {
  const old = S.sample_products.filter((p) => { const t = sample_trash.get(p.id); return t && Date.now() - Date.parse(t.trashed_at) > TRASH_DAYS * DAY; });
  for (const p of old) { await remove_product(p.code, null); sample_trash.delete(p.id); }
}

export async function restore_trashed(code: string, client: Client) {
  if (!client) {
    const p = S.sample_products.find((x) => x.code === code && x.status === 'archived');
    const t = p && sample_trash.get(p.id);
    if (!p || !t || Date.now() - Date.parse(t.trashed_at) > TRASH_DAYS * DAY) throw new Error('Product not in trash');
    p.status = t.trashed_status; sample_trash.delete(p.id);
    return;
  }
  const { error } = await client.rpc('restore_product', { p_code: code });
  if (error) { if (missing(error)) throw new TrashHistoryMissing(); throw error; }
}

/** 휴지통 [영구 삭제] (12/12 채채). 휴지통에 있는 제품만 지운다. 이 제품에만 쓰인 구성품 · 변경 기록도 같이 지워지고 되살릴 수 없다 */
export async function purge_trashed(code: string, client: Client) {
  if (!client) {
    const p = S.sample_products.find((x) => x.code === code && x.status === 'archived');
    if (!p || !sample_trash.has(p.id)) throw new Error('Product not in trash');
    await remove_product(code, null); sample_trash.delete(p.id);
    return;
  }
  // 12/13: 확인과 삭제를 DB 함수 하나로 (행을 잠근 채 휴지통에 있는지 보고 지운다 → 그 사이 되살린 제품은 지워지지 않음)
  const once = await client.rpc('purge_trashed_product', { p_code: code });
  if (!once.error) return;
  if (!missing(once.error)) { if (/not in trash/i.test(once.error.message)) throw new Error('Product not in trash'); throw once.error; }
  // 그 함수가 없는 DB(마이그레이션 20261213000200 전): 지우기 직전에 휴지통에 있는지 다시 본 뒤 지운다
  const { data, error } = await client.from('products').select('id').eq('code', code).eq('status', 'archived').not('trashed_at', 'is', null).maybeSingle();
  if (error) { if (missing(error)) throw new TrashHistoryMissing(); throw error; }
  if (!data) throw new Error('Product not in trash');
  await remove_product(code, client);
}

/** 휴지통 목록 (최근 지운 순). 30일이 지난 것은 보이지 않는다 */
export async function get_trashed_products(): Promise<TrashedProduct[]> {
  const left = (at: string) => Math.max(0, Math.ceil(TRASH_DAYS - (Date.now() - Date.parse(at)) / DAY));
  const client = read_db();
  if (!client) {
    return S.sample_products.flatMap((p) => { const t = sample_trash.get(p.id); return t && p.status === 'archived' ? [{ id: p.id, code: p.code, name_ko: p.name_ko, trashed_at: t.trashed_at, trashed_by: t.trashed_by, days_left: left(t.trashed_at) }] : []; })
      .filter((x) => x.days_left > 0).sort((a, b) => b.trashed_at.localeCompare(a.trashed_at));
  }
  await require_product_reader();
  const { data, error } = await client.from('products').select('id, code, name_ko, trashed_at, trashed_by').eq('status', 'archived').not('trashed_at', 'is', null).order('trashed_at', { ascending: false });
  if (error) { if (missing(error)) return []; throw error; }
  return ((data ?? []) as Omit<TrashedProduct, 'days_left'>[]).map((x) => ({ ...x, days_left: left(x.trashed_at) })).filter((x) => x.days_left > 0);
}

/** 저장 바로 전: 바뀌기 전 제품 전체를 기록 (12/9 PR #46 5차: 저장 뒤 → 저장 전으로 옮기고, 실패하면 저장을 막는다).
 *  true = 남김, false = 실패(저장하지 말 것), 'missing' = DB에 변경 기록 기능(마이그레이션)이 아직 없음(기록 없이 저장, 상세 화면이 안내) */
export async function record_history(before: ProductDetail, kind: 'save' | 'restore', by: string | null, client: Client): Promise<string | boolean | 'missing'> {
  if (!client) {
    const id = crypto.randomUUID();
    sample_history.unshift({ id, product_id: before.product.id, created_at: new Date().toISOString(), change_kind: kind, changed_by: by, snapshot: structuredClone(before), pending: true });
    return id;
  }
  const { data, error } = await client.rpc('record_product_history', { p_product_id: before.product.id, p_code: before.product.code, p_snapshot: before, p_kind: kind, p_by: by });
  if (error) { if (missing(error)) return 'missing'; console.error('변경 기록 저장 실패', error.code ?? error.message); return false; }
  return typeof data === 'string' ? data : true;
}

/** 저장이 끝난 뒤 (12/9 PR #46 6차): 성공했으면 오래된 기록을 50개까지만 남기고, 실패했으면 방금 남긴 기록을 지운다.
 *  (전에는 기록을 남길 때 바로 정리해서, 실패한 저장이 가장 오래된 정상 기록을 밀어냈다) */
export async function settle_history(product_id: string, id: string | boolean | 'missing', saved: boolean, client: Client): Promise<void> {
  if (typeof id !== 'string' || id === 'missing') return;
  if (!client) {
    if (!saved) { const at = sample_history.findIndex((h) => h.id === id); if (at >= 0) sample_history.splice(at, 1); return; }
    // 7차: 끝난 기록만 세어 정리한다 (동시에 저장 중인 다른 기록은 세지 않음)
    const mine = sample_history.find((h) => h.id === id); if (mine) mine.pending = false;
    for (const h of sample_history.filter((x) => x.product_id === product_id && !x.pending).slice(HISTORY_KEEP)) sample_history.splice(sample_history.indexOf(h), 1);
    return;
  }
  const { error } = await client.rpc('settle_product_history', { p_product_id: product_id, p_id: id, p_saved: saved });
  if (error) console.error('변경 기록 정리 실패', error.code ?? error.message);
}

/** 상세 '변경 기록' 목록 (최근 순). DB에 기능이 없으면 null */
export async function list_history(product_id: string): Promise<HistoryRow[] | null> {
  const client = await history_reader();
  if (!client) return sample_history.filter((h) => h.product_id === product_id).map(({ id, created_at, change_kind, changed_by }) => ({ id, created_at, change_kind, changed_by }));
  // 8차: 저장이 끝난 기록만 보여 준다 (저장 중이거나 정리가 늦어진 대기 기록이 목록에 보이던 것). pending 칸이 없는 옛 DB는 전처럼 모두 보여 준다
  const rows = (done: boolean) => { const q = client.from('product_history').select('id, created_at, change_kind, changed_by').eq('product_id', product_id); return (done ? q.eq('pending', false) : q).order('created_at', { ascending: false }).limit(HISTORY_KEEP); };
  let { data, error } = await rows(true);
  if (error?.code === NO_COLUMN) ({ data, error } = await rows(false));
  if (error) { if (missing(error) || error.code === '42501') return null; throw error; }
  return (data ?? []) as HistoryRow[];
}

export async function get_history_snapshot(product_id: string, id: string): Promise<(HistoryRow & { snapshot: ProductDetail }) | null> {
  const client = await history_reader();
  if (!client) { const h = sample_history.find((x) => x.id === id && x.product_id === product_id); return h ? structuredClone(h) : null; }
  const row = (done: boolean) => { const q = client.from('product_history').select('id, created_at, change_kind, changed_by, snapshot').eq('product_id', product_id).eq('id', id); return (done ? q.eq('pending', false) : q).maybeSingle(); };
  let { data, error } = await row(true);
  if (error?.code === NO_COLUMN) ({ data, error } = await row(false));
  if (error) { if (missing(error)) return null; throw error; }
  return (data ?? null) as (HistoryRow & { snapshot: ProductDetail }) | null;
}
