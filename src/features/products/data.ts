// 제품 데이터 읽기 (Claude). 화면은 DB를 직접 읽지 않고 이 함수만 쓴다.
// NEXT_PUBLIC_SUPABASE_URL · NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY가 있으면 Supabase에서, 없으면 예시 데이터에서 읽는다.
import 'server-only';
import { deployment_user_allowed } from '@/features/login_management/demo_access';
import { createClient } from '@supabase/supabase-js';
import { cache } from 'react';
import type { Component, FieldStatus, Ingredient, LabelText, Nutrition, Product, ProductComponent, ProductExport } from '@/features/products/types';
import * as S from './sample';

export type PackagingPart = { id: string; part: string; material: string | null; separable: string | null; sort_order: number };

export type ProductDetail = {
  product: Product;
  components: ProductComponent[];
  ingredients: Ingredient[];
  /** 조회 시점에 다른 제품도 사용 중인 완제품 표시 함량의 구성품 ID. 다른 제품 정보는 전달하지 않는다. */
  shared_percentage_ids?: string[];
  label_source_revision?: string | null;
  exportInfo: ProductExport | null;
  packaging: PackagingPart[];
  labelTexts: LabelText[];
  statuses: FieldStatus[];
};

export function db() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  return url && key ? createClient(url, key, { auth: { persistSession: false } }) : null;
}

const LOCAL = ['localhost', '127.0.0.1', '[::1]'];

/** 12/8 팀 DB(eyum_dev): 제품 표는 공개 키(anon)로 직접 읽을 수 없다. 팀 DB에서는 서버만 가진 서비스 키로 읽는다.
 *  로컬 DB이거나 서비스 키가 없으면 지금처럼 공개 키로 읽는다 (예시 데이터 모드는 db()가 null). */
export function read_db() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const service_key = process.env.PRODUCT_WRITE_SERVICE_KEY;
  if (url && service_key && product_write_restricted()) {
    return createClient(url, service_key, { auth: { persistSession: false, autoRefreshToken: false } });
  }
  return db();
}

/** 12/8 정현님 요청: 팀 DB에서는 서비스 키로 읽기 전에 로그인한 혜윰 팀원인지 먼저 확인한다.
 *  로그인 세션은 브라우저에 있으므로, 화면(AccountProvider)이 로그인 토큰을 이 쿠키에도 적어 두고
 *  서버는 Authorization: Bearer 머리글 → 이 쿠키 순서로 토큰을 찾는다 (같은 사이트 fetch는 쿠키가 자동으로 실림). */
export const ACCESS_COOKIE = 'eyum_access_token';

export class ProductReadBlocked extends Error {
  kind: 'login' | 'member' | 'unavailable';
  constructor(kind: 'login' | 'member' | 'unavailable') { super(kind === 'login' ? 'login_required' : kind === 'member' ? 'member_required' : 'auth_unavailable'); this.kind = kind; }
}

/** 팀원 확인: app_metadata.eyum_member = true 또는 product_writer = true (HOME · CoA · 부속물품과 같은 기준).
 *  로컬 DB에서는 확인 없이 'ok'. 'login' = 토큰 없음 · 틀림, 'member' = 로그인했지만 팀원이 아님 */
export async function team_reader_check(token?: string): Promise<'ok' | 'login' | 'member' | 'unavailable'> {
  if (!product_write_restricted()) return 'ok';
  const client = db();
  if (!client || !token) return 'login';
  const { data, error } = await client.auth.getUser(token).catch(() => ({ data: { user: null }, error: { status: 0 } }));
  // 12/9 PR #46 리뷰: 인증 서버 일시 장애(연결 실패 · 429 · 5xx)는 '로그인 필요'가 아니라 '잠시 뒤 다시' (503)
  if (error) {
    const status = typeof (error as { status?: unknown }).status === 'number' ? (error as { status: number }).status : 0;
    return status === 0 || status === 429 || status >= 500 ? 'unavailable' : 'login';
  }
  if (!data.user) return 'login';
  if (!deployment_user_allowed(data.user.id)) return 'member';
  const meta = data.user.app_metadata ?? {};
  return meta.eyum_member === true || meta.product_writer === true ? 'ok' : 'member';
}

// 한 화면에서 제품을 여러 번 읽어도 계정 확인은 한 번만 (요청 하나 안에서만 기억)
const cached_reader_check = cache((token: string) => team_reader_check(token));

/** 지금 요청의 로그인 토큰 (Authorization 머리글 → 쿠키). 요청 밖(스크립트 · 시험)에서는 undefined */
export async function request_access_token(): Promise<string | undefined> {
  try {
    // 위에서 import 하면 node 시험(next 밖)에서 모듈을 못 찾아 파일 전체가 실패 → 요청 안에서만 불러옴
    const { cookies, headers } = await import('next/headers');
    const bearer = (await headers()).get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
    return bearer || (await cookies()).get(ACCESS_COOKIE)?.value || undefined;
  } catch {
    return undefined;
  }
}

/** 팀 DB에서 제품을 읽기 전에 부른다. 팀원이 아니면 ProductReadBlocked */
export async function require_product_reader() {
  if (!product_write_restricted()) return;
  const token = await request_access_token();
  const result = token ? await cached_reader_check(token) : 'login';
  if (result !== 'ok') throw new ProductReadBlocked(result);
}

/** 읽기 실패를 통로 응답 상태로: 로그인 필요 401, 팀원 아님 403, 나머지 503 */
export function product_read_status(e: unknown) {
  return e instanceof ProductReadBlocked ? (e.kind === 'login' ? 401 : e.kind === 'member' ? 403 : 503) : 503;
}

/** 12/8: 제품을 읽다 실패했을 때 화면 · 통로에 보여 줄 안내. 42501(권한 없음)은 서버 키 설정 문제다 */
export function product_read_error_message(e: unknown) {
  if (e instanceof ProductReadBlocked) {
    return e.kind === 'login' ? '로그인한 뒤 볼 수 있음. 로그인하면 자동으로 다시 불러옴.'
      : e.kind === 'member' ? '혜윰 팀원으로 지정된 계정만 볼 수 있음. 관리자에게 팀원 권한을 요청 필요.'
      : '로그인 확인 서버에 잠시 연결되지 않음. 잠시 뒤 새로고침 필요.';
  }
  const code = e && typeof e === 'object' && 'code' in e ? String((e as { code: unknown }).code) : '';
  if (code === '42501') return '제품을 읽을 권한이 없음. 서버 키(PRODUCT_WRITE_SERVICE_KEY) 설정을 확인 필요.';
  return '제품 정보를 불러오지 못함. DB 연결을 확인한 뒤 새로고침 필요.';
}

/** 팀 공유 DB에 쓰려 할 때 (로그인 연결 전이라 막아 둠) */
export class SharedDbWriteBlocked extends Error {}

/**
 * 쓰기용 연결 (11/30 리뷰 반영). 로그인 전 안전장치: 로컬 Supabase이고 운영 모드가 아닐 때만 쓴다.
 * 지금 연결에는 로그인 세션이 실리지 않고, 공유 DB 권한(hs_classifications 등)으로는 저장 · 삭제가 실패하므로
 * 팀 공유 DB 주소면 쓰기 전에 막는다. DB 주소가 없으면 null (예시 데이터 모드).
 */
export function product_write_restricted() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  return Boolean(url && process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
    && (process.env.NODE_ENV === 'production' || !LOCAL.includes(new URL(url).hostname)));
}

/** 12/9 채채(기업 이관 점검): DB 주소가 없으면 예시 데이터(서버 메모리)에 저장하는데, 서버를 다시 켜면 사라진다.
 *  운영 모드에서 DB 설정이 빠진 채 띄우면 '저장됐는데 없어짐'이 되므로 저장을 막는다.
 *  시연처럼 일부러 예시 데이터로 운영 모드를 띄울 때만 PRODUCT_SAMPLE_MODE=1 */
export function sample_write_blocked() {
  return !db() && process.env.NODE_ENV === 'production' && process.env.PRODUCT_SAMPLE_MODE !== '1';
}
export const SAMPLE_WRITE_BLOCKED = 'DB 연결 설정이 없어 저장 불가(저장해도 서버를 다시 켜면 사라짐). 관리자에게 Supabase 연결 설정 확인 요청';

export function write_db() {
  const client = db();
  if (!client && sample_write_blocked()) throw new SharedDbWriteBlocked(SAMPLE_WRITE_BLOCKED);
  if (!client) return null;
  if (product_write_restricted()) {
    throw new SharedDbWriteBlocked('팀 공유 DB는 아직 제품 저장과 삭제 불가. 로그인 연결 후 사용 가능. (현재는 로컬 DB에서만 저장)');
  }
  const service_key = process.env.PRODUCT_WRITE_SERVICE_KEY;
  if (service_key) return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, service_key, { auth: { persistSession: false, autoRefreshToken: false } });
  return client;
}

export async function product_editor_db(token?: string) {
  if (!product_write_restricted()) return write_db();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const service_key = process.env.PRODUCT_WRITE_SERVICE_KEY;
  const client = db();
  if (!url || !service_key || !client) throw new SharedDbWriteBlocked('팀 공유 DB의 제품 저장 연결 미설정.');
  if (!token) throw new SharedDbWriteBlocked('제품 등록과 수정은 담당자 계정으로 로그인 필요.');
  const { data, error } = await client.auth.getUser(token);
  if (error || data.user?.app_metadata?.product_writer !== true || !deployment_user_allowed(data.user.id)) {
    throw new SharedDbWriteBlocked('지정된 제품 담당자만 등록과 수정 가능.');
  }
  return createClient(url, service_key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** 지금 화면을 보는 사람이 제품을 지우거나 고칠 수 있나 (12/9 PR #46 5차: 팀 DB에서 담당자에게도 목록 삭제 단추가 안 보이던 것).
 *  로컬 DB · 예시 모드는 저장이 막히지 않았으면 true, 팀 DB는 로그인 계정이 product_writer이고 서버 키가 있을 때만. 실제 삭제는 서버가 다시 확인한다 */
export async function product_writer_now(): Promise<boolean> {
  if (!product_write_restricted()) return !sample_write_blocked();
  const client = db();
  const token = await request_access_token();
  if (!client || !token || !process.env.PRODUCT_WRITE_SERVICE_KEY) return false;
  const { data, error } = await client.auth.getUser(token).catch(() => ({ data: { user: null }, error: { status: 0 } }));
  return !error && data.user?.app_metadata?.product_writer === true && deployment_user_allowed(data.user.id);
}

/** 변경 기록 · 휴지통에 남길 이름: 로그인 계정 이메일 (예시 · 로컬 DB에서 토큰이 없으면 null) */
export async function editor_label(token?: string): Promise<string | null> {
  const client = db();
  if (!client || !token) return null;
  const { data } = await client.auth.getUser(token).catch(() => ({ data: { user: null } }));
  return data.user && deployment_user_allowed(data.user.id) ? data.user.email ?? null : null;
}

/** selected: true면 "수출할 제품"으로 체크한 것만 */
export async function get_products(opt: { selected?: boolean; registration_order?: boolean } = {}): Promise<Product[]> {
  const client = read_db();
  if (client) await require_product_reader();
  if (!client) {
    const products = S.sample_products.filter((p) => p.status !== 'archived' && (!opt.selected || p.export_selected));
    return opt.registration_order ? products.sort((a, b) => b.created_at.localeCompare(a.created_at) || a.code.localeCompare(b.code)) : products;
  }
  let q = client.from('products').select('*').neq('status', 'archived');
  if (opt.selected) q = q.eq('export_selected', true);
  const { data, error } = await q.order(opt.registration_order ? 'created_at' : 'updated_at', { ascending: false }).order('code');
  if (error) throw error;
  return data as Product[];
}

// 구성품당 조회하지 않는다. 보관 중인 제품과도 원재료 행을 공유하므로 휴지통 연결도 센다.
// 응답 행 수 제한에 걸려도 첫 페이지 밖의 공유 연결을 놓치지 않도록 이어서 읽는다.
export async function other_product_components(client: ReturnType<typeof db>, product_id: string | null, ids: string[]) {
  const wanted = new Set(ids);
  if (!client) return new Set(S.sample_links.filter(l => l.product_id !== product_id && wanted.has(l.component_id)).map(l => l.component_id));
  const result = new Set<string>();
  const unique = [...wanted];
  for (let i = 0; i < unique.length; i += 100) {
    const batch = unique.slice(i, i + 100);
    let offset = 0;
    while (true) {
      let query = client.from('product_components').select('component_id', { count: 'exact' }).in('component_id', batch);
      if (product_id) query = query.neq('product_id', product_id);
      const { data, error, count } = await query.order('component_id').order('product_id').range(offset, offset + 999);
      if (error) throw error;
      if (!data || count == null || (!data.length && offset < count)) throw new Error('구성품 연결 조회 미완료');
      for (const row of data) result.add(row.component_id);
      offset += data.length;
      if (offset >= count || batch.every(id => result.has(id))) break;
    }
  }
  return result;
}

async function with_percentage_scope(client: ReturnType<typeof db>, d: ProductDetail): Promise<ProductDetail> {
  const ids = d.ingredients.filter(i => i.pct_basis === '완제품 기준').map(i => i.component_id);
  if (!ids.length) return d;
  const shared = await other_product_components(client, d.product.id, ids);
  return shared.size ? { ...d, shared_percentage_ids: [...shared] } : d;
}

export async function get_product_detail(code: string, opt: { label_revision?: boolean } = {}): Promise<ProductDetail | null> {
  const client = read_db();
  if (!client) {
    const detail = sample_detail(code);
    return detail ? with_percentage_scope(null, detail) : null;
  }
  await require_product_reader();

  // 여러 표를 조합하기 전에 버전을 읽는다. 도중에 바뀐 자료에 최신 버전을 붙이지 않는다.
  let revision: string | null = null;
  if (opt.label_revision) {
    const { data, error } = await client.rpc('label_source_revision', { p_code: code });
    // 배포 전에는 조회·임시저장은 허용하고 결과 저장만 보류한다.
    if (error && error.code !== 'PGRST202' && error.code !== '42883') throw error;
    if (!error && typeof data === 'string') revision = data;
  }
  const { data: product, error } = await client.from('products').select('*').eq('code', code).maybeSingle();
  if (error) throw error;
  // 12/9 휴지통: 지운(보관된) 제품은 상세 · 다른 탭 통로에서 없는 제품으로 본다. 되살리기는 휴지통 화면에서
  if (!product || product.status === 'archived') return null;

  const { data: links, error: e1 } = await client
    .from('product_components')
    .select('amount, unit, quantity, sort_order, component:components(*, nutrition:component_nutrition(*))')
    .eq('product_id', product.id)
    .order('sort_order');
  if (e1) throw e1;

  type Row = { amount: number; unit: 'g' | 'mL'; quantity: number; sort_order: number; component: Component & { nutrition: Nutrition | Nutrition[] | null } };
  const components: ProductComponent[] = ((links ?? []) as unknown as Row[]).map((r) => {
    const { nutrition, ...component } = r.component;
    return { component: { ...component, steamed: component.steamed ?? '미확인' }, nutrition: Array.isArray(nutrition) ? nutrition[0] ?? null : nutrition, amount: r.amount, unit: r.unit, quantity: r.quantity, sort_order: r.sort_order };
  });
  const component_ids = components.map((c) => c.component.id);

  const [ing, exp, pack, lab] = await Promise.all([
    client.from('component_ingredients').select('*').in('component_id', component_ids).order('seq'),
    client.from('product_export').select('*').eq('product_id', product.id).maybeSingle(),
    client.from('product_packaging_parts').select('*').eq('product_id', product.id).order('sort_order'),
    client.from('product_label_texts').select('*').eq('product_id', product.id).order('sort_order'),
  ]);
  for (const r of [ing, exp, pack, lab]) if (r.error) throw r.error;
  // 원재료 줄마다 알레르기 확인 상태(entity_type 'ingredient')도 같이 읽는다 (12/9 라벨 요청)
  const ingredient_ids = ((ing.data ?? []) as Ingredient[]).map((i) => i.id);
  const st = await client.from('field_status').select('*').in('entity_id', [product.id, ...component_ids, ...ingredient_ids]);
  if (st.error) throw st.error;

  return with_percentage_scope(client, {
    ...(opt.label_revision ? { label_source_revision: revision } : {}),
    product: product as Product,
    components,
    ingredients: (ing.data ?? []) as Ingredient[],
    exportInfo: (exp.data ?? null) as ProductExport | null,
    packaging: (pack.data ?? []) as PackagingPart[],
    labelTexts: (lab.data ?? []) as LabelText[],
    statuses: (st.data ?? []) as FieldStatus[],
  });
}

function sample_detail(code: string): ProductDetail | null {
  const product = S.sample_products.find((p) => p.code === code);
  if (!product || product.status === 'archived') return null;
  const components = S.sample_links
    .filter((l) => l.product_id === product.id)
    .sort((a, b) => a.sort_order - b.sort_order)
    .map((l) => ({
      component: S.sample_components.find((c) => c.id === l.component_id)!,
      nutrition: S.sample_nutrition[l.component_id] ?? null,
      amount: l.amount, unit: l.unit, quantity: l.quantity, sort_order: l.sort_order,
    }));
  const ids = components.map((c) => c.component.id);
  return {
    product,
    components,
    ingredients: S.sample_ingredients.filter((i) => ids.includes(i.component_id)),
    exportInfo: S.sample_export.find((e) => e.product_id === product.id) ?? null,
    packaging: S.sample_packaging.filter((x) => x.product_id === product.id).sort((a, b) => a.sort_order - b.sort_order),
    labelTexts: S.sample_label_texts.filter((x) => x.product_id === product.id).sort((a, b) => a.sort_order - b.sort_order),
    statuses: S.sample_status.filter((s) => s.entity_id === product.id || ids.includes(s.entity_id)
      || (s.entity_type === 'ingredient' && S.sample_ingredients.some((i) => i.id === s.entity_id && ids.includes(i.component_id)))),
  };
}

export type LibraryComponent = { component: Component; nutrition: Nutrition | null; ingredients: Ingredient[]; statuses: FieldStatus[]; usedBy: { code: string; name: string }[]; trashed_only: boolean; used_in_trash?: boolean };

/** 쓰는 제품이 모두 휴지통에 있는 구성품인지 (12/12 채채: 기존 구성품 불러오기에 안 보이게). 어느 제품에도 안 쓰인 구성품은 해당 없음 */
const trashed_only = (statuses: (string | undefined)[]) => statuses.length > 0 && statuses.every((s) => s === 'archived');

/** 등록된 모든 구성품 (기존 구성품 불러오기 · 같이 쓰는 제품 안내용) */
export async function get_component_library(): Promise<LibraryComponent[]> {
  const client = read_db();
  if (client) await require_product_reader();
  if (!client) {
    return S.sample_components.map((c) => ({
      component: c, nutrition: S.sample_nutrition[c.id] ?? null,
      ingredients: S.sample_ingredients.filter((i) => i.component_id === c.id),
      statuses: S.sample_status.filter((s) => (s.entity_type === 'component' && s.entity_id === c.id)
        || (s.entity_type === 'ingredient' && S.sample_ingredients.some((i) => i.id === s.entity_id && i.component_id === c.id))),
      usedBy: S.sample_links.filter((l) => l.component_id === c.id).map((l) => S.sample_products.find((p) => p.id === l.product_id)!).filter((p) => p && p.status !== 'archived').map((p) => ({ code: p.code, name: p.name_ko })),
      trashed_only: trashed_only(S.sample_links.filter((l) => l.component_id === c.id).map((l) => S.sample_products.find((p) => p.id === l.product_id)?.status)),
      used_in_trash: S.sample_links.some(l => l.component_id === c.id && S.sample_products.some(p => p.id === l.product_id && p.status === 'archived')),
    }));
  }
  const [comps, links, ing, st] = await Promise.all([
    client.from('components').select('*, nutrition:component_nutrition(*)').order('name'),
    client.from('product_components').select('component_id, product:products(code, name_ko, status)'),
    client.from('component_ingredients').select('*').order('seq'),
    client.from('field_status').select('*').in('entity_type', ['component', 'ingredient']),
  ]);
  for (const r of [comps, links, ing, st]) if (r.error) throw r.error;
  type L = { component_id: string; product: { code: string; name_ko: string; status: string } | null };
  return ((comps.data ?? []) as (Component & { nutrition: Nutrition | Nutrition[] | null })[]).map(({ nutrition, ...c }) => ({
    component: c, nutrition: Array.isArray(nutrition) ? nutrition[0] ?? null : nutrition,
    ingredients: ((ing.data ?? []) as Ingredient[]).filter((i) => i.component_id === c.id),
    statuses: ((st.data ?? []) as FieldStatus[]).filter((s) => s.entity_id === c.id
      || (s.entity_type === 'ingredient' && ((ing.data ?? []) as Ingredient[]).some((i) => i.id === s.entity_id && i.component_id === c.id))),
    usedBy: ((links.data ?? []) as unknown as L[]).filter((l) => l.component_id === c.id && l.product && l.product.status !== 'archived').map((l) => ({ code: l.product!.code, name: l.product!.name_ko })),
    trashed_only: trashed_only(((links.data ?? []) as unknown as L[]).filter((l) => l.component_id === c.id).map((l) => l.product?.status)),
    used_in_trash: ((links.data ?? []) as unknown as L[]).some(l => l.component_id === c.id && l.product?.status === 'archived'),
  }));
}

/** 수출할 제품 체크 켜기 · 끄기 */
export async function set_export_selected(code: string, selected: boolean, client = write_db()) {
  await set_products_export_selected([code], selected, client);
}

export async function set_products_export_selected(codes: string[], selected: boolean, client = write_db()) {
  if (!codes.length) return;
  if (!client) {
    for (const product of S.sample_products) if (product.status !== 'archived' && codes.includes(product.code)) product.export_selected = selected;
    return;
  }
  const { error } = await client.from('products').update({ export_selected: selected }).in('code', codes).neq('status', 'archived').neq('export_selected', selected);
  if (error) throw error;
}
