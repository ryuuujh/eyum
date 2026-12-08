// 부속물품 화면이 DB를 읽고 쓰는 곳 (Claude, 11/27). DB 함수 accessory_action 하나만 부른다.
// 12/8: 팀 DB 연결. 읽기는 서버 연결로, 쓰기는 담당자 확인 뒤 (제품과 같은 방식, accessory_editor_db).
import 'server-only';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { db, product_editor_db, product_write_restricted } from '@/features/products/data';
import type { FieldStatusValue } from '@/features/products/types';

export type HsHistory = { hs6: string; hsk10: string | null; by: string; why: string; date: string; status: string; reason: string | null };
export type AccessoryOption = {
  optionId: string; optionName: string; code: string; isDefault: boolean; archived: boolean;
  material: string; purpose: string; shape: string; size: string;
  exportSelected: boolean; unitPrice: number | null; currency: string | null;
  origin: string; unitWeightG: number | null; unitsPerCtn: number | null; ctnNetKg: number | null; ctnGrossKg: number | null;
  ctnLcm: number | null; ctnWcm: number | null; ctnHcm: number | null;
  hs6: string | null; hsk10: string | null; hsCheckedAt: string | null; hsConfirmedBy: string | null; hsClassificationId: string | null;
  state: FieldStatusValue | 'needs_review'; history: HsHistory[];
};
export type Accessory = { id: string; name: string; nameEn: string; description: string; archived: boolean; options: AccessoryOption[] };

const LOCAL = ['localhost', '127.0.0.1', '[::1]'];

/** 12/8: 팀 DB(eyum_dev) 연결. 부속물품 DB 함수는 서버의 서비스 키(PRODUCT_WRITE_SERVICE_KEY)로만 부른다 (20261208000500).
 *  서비스 키가 없으면 로컬 Supabase(운영 모드 아님)에서만 공개 키로 부른다 (supabase/local_only 권한). 둘 다 아니면 null. */
export function accessory_db() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return null;
  const service_key = process.env.PRODUCT_WRITE_SERVICE_KEY;
  if (service_key) return createClient(url, service_key, { auth: { persistSession: false, autoRefreshToken: false } });
  return local_only_db();
}

/** 로컬 Supabase이고 운영 모드가 아닐 때만 (공식 HS 데이터 확인 · 갱신 화면처럼 아직 팀 DB에 열지 않은 기능용) */
export function local_only_db() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key || process.env.NODE_ENV === 'production' || !LOCAL.includes(new URL(url).hostname)) return null;
  return createClient(url, key, { auth: { persistSession: false } });
}

/** 등록 · 수정 · 삭제 · 서류 선택용 연결. 팀 DB에서는 제품과 같은 담당자 확인(로그인 + app_metadata.product_writer)을 거친다.
 *  로컬 DB에서는 확인 없이 accessory_db()와 같다. 실패하면 SharedDbWriteBlocked */
export async function accessory_editor_db(token?: string): Promise<SupabaseClient> {
  if (!product_write_restricted()) {
    const client = accessory_db();
    if (!client) throw new AccessoryDbMissing('local_accessory_db_required');
    return client;
  }
  const client = await product_editor_db(token);
  if (!client) throw new AccessoryDbMissing('accessory_db_required');
  return client;
}

/** 서류 통로 등 읽기용 로그인 확인. 팀 DB에서는 로그인한 팀원 토큰이 있어야 true. 로컬 DB에서는 확인 없이 true */
export async function accessory_reader_ok(token?: string) {
  return (await accessory_reader_check(token)) === 'ok';
}

/** 12/8 PR #42 3차 리뷰: 로그인만 보지 않고 혜윰 팀원인지 확인한다. HOME · CoA 공용 DB와 같은 기준(app_metadata.eyum_member = true, is_eyum_member()).
 *  제품 담당자(app_metadata.product_writer = true)도 관리자만 지정하는 팀원이라 읽을 수 있다.
 *  'login' = 토큰이 없거나 틀림, 'member' = 로그인은 했지만 팀원으로 지정되지 않은 계정 */
export async function accessory_reader_check(token?: string): Promise<'ok' | 'login' | 'member'> {
  if (!product_write_restricted()) return 'ok';
  const client = db();
  if (!client || !token) return 'login';
  const { data, error } = await client.auth.getUser(token);
  if (error || !data.user) return 'login';
  const meta = data.user.app_metadata ?? {};
  return meta.eyum_member === true || meta.product_writer === true ? 'ok' : 'member';
}

export class AccessoryDbMissing extends Error {}

export async function accessory_action<T = { id: string; optionId: string | null }>(action: string, values: Record<string, unknown> = {}, writer?: SupabaseClient): Promise<T> {
  const client = writer ?? accessory_db();
  if (!client) throw new AccessoryDbMissing('local_accessory_db_required');
  const { data, error } = await client.rpc('accessory_action', { p: { action, ...values } });
  if (error) throw new Error(error.message.includes('accessory_options_management_code') ? 'duplicate_code' : error.message);
  return data as T;
}

/** 목록. DB 연결이 없으면 null (화면에 "연결 필요" 안내) */
export async function list_accessories(): Promise<Accessory[] | null> {
  if (!accessory_db()) return null;
  return accessory_action<Accessory[]>('list');
}

export async function get_accessory(id: string) {
  const all = await list_accessories();
  return all?.find((a) => a.id === id) ?? null;
}

/** 11/28 새 흐름(이름만 받고 HS 후보 → 등록 · HS 보류) · 옵션 추가 · 삭제. DB 함수 accessory_flow */
export async function accessory_flow<T = { id: string; optionId: string | null }>(action: string, values: Record<string, unknown> = {}, writer?: SupabaseClient): Promise<T> {
  const client = writer ?? accessory_db();
  if (!client) throw new AccessoryDbMissing('local_accessory_db_required');
  const { data, error } = await client.rpc('accessory_flow', { p: { action, ...values } });
  if (error) throw new Error(error.message);
  return data as T;
}

/** 서버가 화면을 다시 그릴 때마다 바뀌는 값. 브라우저에서 읽는 부속물품 화면이 저장 · 삭제 뒤 다시 읽게 한다 (12/8) */
export function render_stamp() { return String(Date.now()); }
