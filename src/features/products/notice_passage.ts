// 홈 탭 등 다른 탭이 제품 관리 알림을 받아 가는 모양 (Claude, 11/27)
// 공통 알림 기능이 아니라 "응답 모양"만 정한 것. 다른 탭 알림도 같은 모양이면 홈이 한 번에 모아 보여 줄 수 있다.
import 'server-only';
import { createHash } from 'node:crypto';
import { get_hs_data_status, HS_DATASET_LABEL } from './hs_data';
import { accessory_db, list_accessories } from '@/features/accessories/data';

export type TabNoticeState = 'unread' | 'read' | 'resolved';
export type TabNotice = {
  id: string;
  source_tab: string;        // 알림을 낸 탭 (예: '제품 관리')
  kind: string;              // 탭 안 알림 종류 (예: 'hs_data')
  title: string;
  message: string;
  detected_at: string;       // ISO 시각
  state: TabNoticeState;     // 읽음과 처리 완료는 따로. 처리 완료 전까지는 홈에서도 계속 보여 줄 것
  link: string;              // 눌렀을 때 갈 화면
};
export type TabNoticeList = { available: boolean; unresolved: number; notices: TabNotice[] };

/** 옵션별로 HS 상태(보류 · 다시 확인)가 바뀐 시각 = field_status(hs6).updated_at. 읽을 수 없으면 빈 Map */
async function hs_state_times(option_ids: string[]): Promise<Map<string, string>> {
  const client = accessory_db();
  if (!client || !option_ids.length) return new Map();
  try {
    const { data, error } = await client.from('field_status').select('entity_id, updated_at')
      .eq('entity_type', 'accessory_option').eq('field_key', 'hs6').in('entity_id', option_ids);
    if (error) return new Map();
    return new Map((data ?? []).map((r: { entity_id: string; updated_at: string }) => [r.entity_id, new Date(r.updated_at).toISOString()]));
  } catch { return new Map(); }
}

/** 12/8 PR #42 2차 리뷰: 같은 건을 다시 불러도 id · 감지 시각이 그대로여야 홈의 확인 · 숨김이 유지된다.
 *  id = 종류 + (해당 옵션들과 각 상태가 바뀐 시각)의 지문 → 같은 물품들이 그대로면 같은 id, 새 물품이 들어오거나 다시 바뀌면 새 id.
 *  감지 시각 = 그 옵션들 중 가장 최근에 상태가 바뀐 시각 (시각을 읽지 못하면 지금 시각) */
function stable_notice(kind: string, options: { optionId: string }[], times: Map<string, string>) {
  const marks = options.map((o) => `${o.optionId}@${times.get(o.optionId) ?? ''}`).sort();
  const id = `${kind}:${createHash('sha1').update(marks.join('|')).digest('hex').slice(0, 12)}`;
  const latest = options.map((o) => times.get(o.optionId) ?? '').filter(Boolean).sort().at(-1);
  return { id, detected_at: latest ?? new Date().toISOString() };
}

/** 12/8 (홈 담당 요청): 부속물품 HS 상태 알림. 팀 DB · 배포 환경에서도 나온다 (부속물품 목록을 읽는 연결을 그대로 씀).
 *  로그인 확인은 통로(route.ts)가 한다. 홈 카드에는 건수만 싣는다. 해당 물품이 없으면 알림도 없다 */
async function accessory_hs_notices(): Promise<TabNotice[] | null> {
  const list = await list_accessories().catch(() => null);
  if (!list) return null;
  const options = list.filter((a) => !a.archived).flatMap((a) => a.options).filter((o) => !o.archived);
  const review = options.filter((o) => o.state === 'needs_review');
  const hold = options.filter((o) => o.state === 'on_hold');
  const times = await hs_state_times([...review, ...hold].map((o) => o.optionId));
  const base = { source_tab: '제품 관리', state: 'unread' as const, link: '/products#accessories' };
  return [
    ...(review.length ? [{ ...base, ...stable_notice('hs_review', review, times), kind: 'hs_review', title: `HS 다시 확인이 필요한 부속물품 ${review.length}건`,
      message: '이름 · 재질 · 용도가 바뀌었거나 HS 기준 자료가 바뀌어 확정한 HS를 다시 봐야 합니다. 부속물품 목록에서 [HS 다시 찾기]를 눌러 주세요.' }] : []),
    ...(hold.length ? [{ ...base, ...stable_notice('hs_hold', hold, times), kind: 'hs_hold', title: `HS를 보류해 둔 부속물품 ${hold.length}건`,
      message: 'HS 코드를 정하지 않고 보류한 물품입니다. 서류에 쓰기 전에 부속물품 목록에서 [HS 찾기]로 정해 주세요.' }] : []),
  ];
}

export async function list_product_notices({ all = false } = {}): Promise<TabNoticeList> {
  // HS 기준 자료 알림은 아직 로컬 DB에서만(정기 확인 작업이 도는 곳). 부속물품 HS 상태 알림은 팀 DB에서도 나온다
  const [status, items] = await Promise.all([get_hs_data_status().catch(() => null), accessory_hs_notices()]);
  if (!status && !items) return { available: false, unresolved: 0, notices: [] };
  const data_notices: TabNotice[] = (status?.notices ?? [])
    .filter((n) => all || !n.resolution)
    .map((n) => ({
      id: n.id,
      source_tab: '제품 관리',
      kind: 'hs_data',
      title: `${HS_DATASET_LABEL[n.dataset]} ${n.kind === 'check_failed' ? '자동 확인 실패' : '변경 감지'}`,
      message: n.message,
      detected_at: n.detectedAt,
      state: n.resolution ? 'resolved' : n.readAt ? 'read' : 'unread',
      link: '/products/hs_data',
    }));
  const unresolved = (status?.notices ?? []).filter((n) => !n.resolution).length + (items?.length ?? 0);
  return { available: true, unresolved, notices: [...(items ?? []), ...data_notices] };
}
