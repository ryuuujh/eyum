// 공식 HS 데이터 확인 화면이 DB를 읽는 곳 (Claude, 11/27). DB 함수 hs_data_action 하나만 부른다.
// 12/12 채채: 팀 DB에서도 제품 관리 오른쪽 위 코드표 상자 · 알림이 보이게. 팀 DB는 서버 키로 읽고(마이그레이션 20261212000400),
// 알림 처리 · 갱신은 제품 담당자만 (hs_write_blocked). 로컬 DB는 전처럼 그대로.
import 'server-only';
import { accessory_db, local_only_db } from '@/features/accessories/data';
import { product_write_restricted, product_writer_now, require_product_reader } from './data';

/** 코드표 화면이 쓰는 DB: 로컬 DB, 아니면 팀 DB(서버 키). 둘 다 없으면 null */
export function hs_db() {
  return local_only_db() ?? (process.env.PRODUCT_WRITE_SERVICE_KEY ? accessory_db() : null);
}

/** 알림 처리 · 새 코드표 적용을 막아야 하면 이유. 팀 DB에서는 제품 담당자 계정만 */
export async function hs_write_blocked(): Promise<string | null> {
  if (!product_write_restricted()) return null;
  return (await product_writer_now()) ? null : '제품 담당자 계정으로 로그인해야 처리 가능';
}

export type HsDataVersion = {
  id: string; metadata: Record<string, unknown>; approvedAt: string | null; approvedBy: string | null; createdAt: string; active?: boolean;
};
export type HsDataNotice = {
  id: string; dataset: 'hsk' | 'standard_names'; kind: 'metadata_changed' | 'check_failed'; message: string; detectedAt: string;
  readAt: string | null; readBy: string | null; resolution: 'applied' | 'no_change' | null; resolvedAt: string | null; resolvedBy: string | null;
};
export type HsDataStatus = {
  active: (HsDataVersion & { hskRows: number }) | null;
  versions: HsDataVersion[];
  notices: HsDataNotice[];
  items: { food: number; accessory: number; withoutReview: number; needsReview: number };
};

export const HS_DATASET_LABEL: Record<HsDataNotice['dataset'], string> = { hsk: '관세청 HSK(HS부호 단위별 품목명)', standard_names: '관세청 표준품명' };
export const HS_OFFICIAL_LINKS = [
  { dataset: 'hsk', label: 'HS부호 단위별 품목명', href: 'https://www.data.go.kr/data/15130660/fileData.do', cycle: '주 1회 확인' },
  { dataset: 'standard_names', label: '표준품명', href: 'https://www.data.go.kr/data/15049721/fileData.do', cycle: '월 1회 확인' },
] as const;

/** 버전 상자 · HS 화면에 쓰는 이름: 파일 이름에 기준일(8자리)이 있으면 "2026-01-01 기준", 없으면 적용일 */
export function hs_version_label(v: HsDataVersion): string {
  const m = String(v.metadata?.hsk_file ?? '').match(/(20\d{2})(\d{2})(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]} 기준`;
  const d = v.approvedAt ?? v.createdAt;
  return d ? `${new Date(d).toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' })} 적용` : '—';
}

export async function hs_data_action<T = { id: string }>(action: string, values: Record<string, unknown> = {}): Promise<T> {
  const client = hs_db();
  if (!client) throw new Error('local_db_required');
  const { data, error } = await client.rpc('hs_data_action', { p: { action, ...values } });
  if (error) throw new Error(error.message);
  return data as T;
}

/** 로컬 DB가 없으면 null */
export async function get_hs_data_status(): Promise<HsDataStatus | null> {
  if (!hs_db()) return null;
  // 팀 DB는 서버 키로 읽으므로 먼저 로그인한 팀원인지 확인한다 (아니면 ProductReadBlocked → 부르는 쪽이 상자 · 화면을 숨김)
  await require_product_reader();
  return hs_data_action<HsDataStatus>('status');
}

export type HsReviewItem = { item_type: 'food' | 'accessory'; item_id: string; item_label: string; hs6: string; hsk10: string | null; link_id: string | null };

/** 지금 "다시 확인 필요"인 HS 물품 (새 코드표 적용 뒤 화면). 로컬 DB가 없으면 [] */
export async function get_hs_review_items(): Promise<HsReviewItem[]> {
  const client = hs_db();
  if (!client) return [];
  await require_product_reader();
  const { data, error } = await client.rpc('hs_review_items');
  if (error) throw new Error(error.message);
  return (data ?? []) as HsReviewItem[];
}
