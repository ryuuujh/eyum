// 12/8 박진혁(발견 사항 34, 유정현 합의): 로그인 환경에서 라벨 저장 기능이 쓸 DB 객체가 아직 적용되지 않았을 때를 구분하고 단계별로 기능을 여닫는다.
//   단계 1) label_works 미적용 → 계정 저장·이전 작업만 '저장 기능 준비 중'(작성·편집·미리보기·검토용 PDF·사업자 직접 입력은 그대로)
//   단계 2) label_works + 최신 저장 함수 적용 → 개인 계정별 저장·이전 작업·HOME 연동(조직·공용 사업자 목록과 무관)
//   단계 3) 조직·공용 사업자 객체 적용 + 사용자의 조직 소속 승인 → 기업 공용 사업자 재사용(개인 작업 저장과 따로 판단)
// 원칙: DB 오류를 localStorage로 자동 전환하지 않는다. 준비 상태 확인에 저장·삭제 함수 호출이나 임시 데이터 생성은 하지 않는다(현재 계정 권한의 읽기 전용 조회 1회, 계정 범위마다 한 번).
// 한계(정직하게): 표를 읽을 수 있다는 것(unverified)만으로 최신 저장 함수(RPC)의 존재·권한·서명을 확인한 것이 아니다 → '사용 가능'이라고 표시하지 않고, 처음 저장할 때의 오류로 확인한다.
//   조직 소속 승인 여부도 읽기 전용 조회로는 알 수 없다(RLS는 오류가 아니라 빈 목록을 돌려준다) → 처음 저장할 때의 오류(organization membership required)로 확인한다.
// 오류 코드만으로 단정하지 않는다: PGRST205·42P01(표)·PGRST202·42883(함수)은 오류 문장에 기대한 객체 이름이 보일 때만 '미적용'으로 본다(PGRST202는 서명 불일치·스키마 캐시 문제일 수도 있어 '연결 확인 필요'로 안내).
export type StoreKind =
  | 'checking'       // 확인 중(아직 결과 없음) — 막지 않는다
  | 'unverified'     // 표는 읽을 수 있음. 저장 함수·조직 소속은 아직 확인되지 않음(준비 완료로 표시하지 않는다) — 막지 않는다
  | 'not_deployed'   // 표(또는 필요한 객체)가 없음 → 목록·저장 모두 준비 중
  | 'rpc_missing'    // 저장 함수를 찾지 못함(미적용·서명 불일치·스키마 캐시) → 저장만 준비 중, 목록 조회는 가능
  | 'membership'     // 조직 소속 승인이 필요함(기업 공용 사업자) → 저장·사용 제한, 직접 입력은 가능
  | 'permission'     // 권한 거절(RLS·권한)
  | 'auth'           // 로그인·세션 문제
  | 'network'        // 일시적 연결 실패 — 막지 않는다(입력 보존·다시 시도)
  | 'error';         // 그 밖의 저장소 오류 — 막지 않는다
export type StoreName = 'works' | 'parties';
// 공용 사업자 기능이 쓰는 DB 객체 이름(오류 문장에 이 이름이 보일 때만 '미적용'으로 판단) — 작업 저장과 별개
export const party_store_objects = ['label_local_parties', 'label_party_use', 'label_current_org_id', 'label_is_org_member', 'label_party_fingerprint', 'label_party_loose', 'label_local_party_eligible', 'organization_members', 'organizations'];
export const work_store_objects = ['label_works', 'label_work_save'];

type ErrorLike = { code?: string; message?: string; details?: string; hint?: string; status?: number };
// objects: 이 요청이 기대하는 DB 객체 이름들(표·함수). 미적용 판정은 오류 문장에 이 이름이 보일 때만 한다.
export function classify_store_error(error: unknown, objects: string[]): StoreKind {
  const e = (error ?? {}) as ErrorLike;
  const text = `${e.message ?? ''} ${e.details ?? ''} ${e.hint ?? ''}`;
  const names_object = objects.some(name => text.includes(name));
  if (e.code === 'PGRST205' || e.code === '42P01') return names_object ? 'not_deployed' : 'error';
  if (e.code === 'PGRST202' || e.code === '42883') return names_object ? 'rpc_missing' : 'error';
  if (/organization membership required/i.test(text)) return 'membership';
  if (/login required|owner mismatch/i.test(text) || e.code === 'PGRST301' || e.code === 'PGRST300' || e.status === 401 || /\bjwt\b/i.test(text)) return 'auth';
  if (e.code === '42501' || e.status === 403) return 'permission';
  if (error instanceof TypeError || e.status === 0 || /fetch|network|timeout|failed to/i.test(text)) return 'network';
  return 'error';
}

// 막는 범위: 표 없음·권한 거절 = 목록과 저장 모두, 저장 함수 없음·조직 소속 필요 = 저장만. 그 밖(확인 중·미확인·연결 실패·기타)은 막지 않는다(실제 시도의 오류로 안내).
export function store_gate(kind: StoreKind): { list: boolean; save: boolean } {
  if (kind === 'not_deployed' || kind === 'permission') return { list: false, save: false };
  if (kind === 'rpc_missing' || kind === 'membership') return { list: true, save: false };
  return { list: true, save: true };
}

export const store_notice: Record<StoreName, Partial<Record<StoreKind, string>>> = {
  works: {
    not_deployed: '저장 기능 준비 중이에요(계정 저장·이전 작업). 라벨 작성·미리보기·검토용 PDF는 그대로 쓸 수 있고 입력한 내용은 화면에 있어요.',
    rpc_missing: '저장 기능 준비 중이에요(저장 함수 연결 확인 필요). 이전 작업 조회는 가능하지만 저장은 아직 할 수 없어요. 입력한 내용은 화면에 그대로 있어요.',
    permission: '이 계정에는 라벨 작업을 저장하거나 불러올 권한이 없어요. 담당자에게 권한을 확인해 주세요. 입력한 내용은 화면에 그대로 있어요.',
    auth: '로그인 상태를 확인하지 못했어요. 다시 로그인한 뒤 시도해 주세요. 입력한 내용은 화면에 그대로 있어요.',
    network: '저장소에 연결하지 못했어요(네트워크·서버). 입력한 내용은 화면에 그대로 있고 잠시 뒤 다시 시도할 수 있어요.',
    error: '저장소 상태를 확인하지 못했어요. 저장은 시도할 수 있고 실패하면 입력한 내용은 화면에 그대로 있어요.',
  },
  parties: {
    not_deployed: '기업 공용 현지 사업자 목록은 준비 중이에요. 현지 사업자는 직접 입력할 수 있고 라벨 저장에는 영향이 없어요.',
    rpc_missing: '기업 공용 현지 사업자 목록 기능 연결 확인이 필요해요. 현지 사업자는 직접 입력할 수 있고 라벨 저장에는 영향이 없어요.',
    membership: '기업 공용 현지 사업자 목록은 승인된 혜윰 직원(조직 소속 승인)만 쓸 수 있어요. 소속 승인이 필요해요. 직접 입력은 그대로 가능하고 라벨 저장에는 영향이 없어요.',
    permission: '기업 공용 현지 사업자 목록을 쓸 권한이 없어요. 직접 입력은 그대로 가능하고 라벨 저장에는 영향이 없어요.',
    auth: '기업 공용 사업자 목록을 쓰려면 로그인 상태 확인이 필요해요. 직접 입력은 그대로 가능해요.',
    network: '기업 공용 사업자 목록에 연결하지 못했어요(네트워크·서버). 직접 입력은 그대로 가능해요.',
  },
};

// 화면이 쓰는 한 줄 요약: 확인 결과(probe)와 실행 중 확인된 결과(runtime)를 합쳐 지금 상태·허용 범위·안내를 돌려준다. runtime(실제 시도의 오류)이 확인 결과보다 우선한다.
export function store_view(name: StoreName, probe: StoreKind | undefined, runtime: StoreKind | null): { kind: StoreKind; list: boolean; save: boolean; notice: string } {
  const kind = runtime ?? probe ?? 'checking';
  return { kind, ...store_gate(kind), notice: store_notice[name][kind] ?? '' };
}

// 준비 상태 확인: 저장소가 제공하는 읽기 전용 probe()만 부른다(저장·삭제 함수 호출 없음). 계정이 바뀌어 더 이상 현재 범위가 아니거나 저장소가 계정 변경을 알리면 결과를 버린다(null).
export type StoreProbe = { probe?: () => Promise<StoreKind> } | null | undefined;
export async function probe_stores(repos: { works: StoreProbe; parties: StoreProbe }, is_current: () => boolean): Promise<{ works: StoreKind; parties: StoreKind } | null> {
  const run = async (repo: StoreProbe): Promise<StoreKind | null> => {
    if (!repo?.probe) return 'unverified';
    try { return await repo.probe(); } catch (error) { return error instanceof Error && error.message === 'account_changed' ? null : 'error'; }
  };
  const [works, parties] = await Promise.all([run(repos.works), run(repos.parties)]);
  if (!is_current() || works === null || parties === null) return null;
  return { works, parties };
}
