// 12/8 박진혁(발견 사항 34, 유정현 합의): 로그인 환경에서 라벨 저장 기능이 쓸 DB 객체가 아직 적용되지 않았을 때를 구분하고 단계별로 기능을 여닫는다.
//   단계 1) label_works 미적용 → 계정 저장·이전 작업만 '저장 기능 준비 중'(작성·편집·미리보기·검토용 PDF·사업자 직접 입력은 그대로)
//   단계 2) label_works + 최신 저장 함수 적용 → 개인 계정별 저장·이전 작업·HOME 연동(조직·공용 사업자 목록과 무관)
//   (단계 3 기업 공용 사업자 목록은 2026-12-10 담당자 결정으로 없앴다 — 현지 사업자는 라벨마다 직접 입력)
// 원칙: DB 오류를 localStorage로 자동 전환하지 않는다. 준비 상태 확인에 저장·삭제 함수 호출이나 임시 데이터 생성은 하지 않는다(현재 계정 권한의 읽기 전용 조회 1회, 계정 범위마다 한 번).
// 한계(정직하게): 표를 읽을 수 있다는 것(unverified)만으로 최신 저장 함수(RPC)의 존재·권한·서명을 확인한 것이 아니다 → '사용 가능'이라고 표시하지 않고, 처음 저장할 때의 오류로 확인한다.
// 오류 코드만으로 단정하지 않는다: PGRST205·42P01(표)·PGRST202·42883(함수)은 오류 문장에 기대한 객체 이름이 보일 때만 '미적용'으로 본다(PGRST202는 서명 불일치·스키마 캐시 문제일 수도 있어 '연결 확인 필요'로 안내).
export type StoreKind =
  | 'checking'       // 확인 중(아직 결과 없음) — 막지 않는다
  | 'unverified'     // 표는 읽을 수 있음. 저장 함수·조직 소속은 아직 확인되지 않음(준비 완료로 표시하지 않는다) — 막지 않는다
  | 'not_deployed'   // 표(또는 필요한 객체)가 없음 → 목록·저장 모두 준비 중
  | 'rpc_missing'    // 저장 함수를 찾지 못함(미적용·서명 불일치·스키마 캐시) → 저장만 준비 중, 목록 조회는 가능
  | 'permission'     // 권한 거절(RLS·권한)
  | 'auth'           // 로그인·세션 문제
  | 'network'        // 일시적 연결 실패 — 막지 않는다(입력 보존·다시 시도)
  | 'error';         // 그 밖의 저장소 오류 — 막지 않는다
export type StoreName = 'works';
export const work_store_objects = ['label_works', 'label_work_save'];

type ErrorLike = { code?: string; message?: string; details?: string; hint?: string; status?: number };
// objects: 이 요청이 기대하는 DB 객체 이름들(표·함수). 미적용 판정은 오류 문장에 이 이름이 보일 때만 한다.
export function classify_store_error(error: unknown, objects: string[]): StoreKind {
  const e = (error ?? {}) as ErrorLike;
  const text = `${e.message ?? ''} ${e.details ?? ''} ${e.hint ?? ''}`;
  const names_object = objects.some(name => text.includes(name));
  if (e.code === 'PGRST205' || e.code === '42P01') return names_object ? 'not_deployed' : 'error';
  if (e.code === 'PGRST202' || e.code === '42883') return names_object ? 'rpc_missing' : 'error';
  if (/login required|owner mismatch/i.test(text) || e.code === 'PGRST301' || e.code === 'PGRST300' || e.status === 401 || /\bjwt\b/i.test(text)) return 'auth';
  if (e.code === '42501' || e.status === 403) return 'permission';
  if (error instanceof TypeError || e.status === 0 || /fetch|network|timeout|failed to/i.test(text)) return 'network';
  return 'error';
}

// 막는 범위: 표 없음·권한 거절 = 목록과 저장 모두, 저장 함수 없음 = 저장만. 그 밖(확인 중·미확인·연결 실패·기타)은 막지 않는다(실제 시도의 오류로 안내).
export function store_gate(kind: StoreKind): { list: boolean; save: boolean } {
  if (kind === 'not_deployed' || kind === 'permission') return { list: false, save: false };
  if (kind === 'rpc_missing') return { list: true, save: false };
  return { list: true, save: true };
}

// 12/10(실제 팀 제품 검증 반영): 정상 동작 설명(작성·미리보기·PDF 사용 가능, 입력 내용 화면 유지, 저장 영향 없음)을 빼고 원인·조치만 남긴다. 저장 장애 자체는 숨기지 않는다.
export const store_notice: Record<StoreName, Partial<Record<StoreKind, string>>> = {
  works: {
    not_deployed: '저장 불가 · 저장 DB 미적용 · 담당자(DB) 확인 필요',
    rpc_missing: '저장 불가 · 저장 함수 미적용 · 이전 작업 조회만 가능 · 담당자(DB) 확인 필요',
    permission: '저장·불러오기 권한 없음 · 담당자 확인 필요',
    auth: '로그인 확인 불가 · 다시 로그인 필요',
    network: '저장소 연결 실패 · 잠시 후 재시도',
    error: '저장소 상태 확인 불가 · 저장 시도 가능',
  },
};

// 화면이 쓰는 한 줄 요약: 확인 결과(probe)와 실행 중 확인된 결과(runtime)를 합쳐 지금 상태·허용 범위·안내를 돌려준다. runtime(실제 시도의 오류)이 확인 결과보다 우선한다.
export function store_view(name: StoreName, probe: StoreKind | undefined, runtime: StoreKind | null): { kind: StoreKind; list: boolean; save: boolean; notice: string } {
  const kind = runtime ?? probe ?? 'checking';
  return { kind, ...store_gate(kind), notice: store_notice[name][kind] ?? '' };
}

// 준비 상태 확인: 저장소가 제공하는 읽기 전용 probe()만 부른다(저장·삭제 함수 호출 없음). 계정이 바뀌어 더 이상 현재 범위가 아니거나 저장소가 계정 변경을 알리면 결과를 버린다(null).
export type StoreProbe = { probe?: () => Promise<StoreKind> } | null | undefined;
export async function probe_stores(repos: { works: StoreProbe }, is_current: () => boolean): Promise<{ works: StoreKind } | null> {
  const run = async (repo: StoreProbe): Promise<StoreKind | null> => {
    if (!repo?.probe) return 'unverified';
    try { return await repo.probe(); } catch (error) { return error instanceof Error && error.message === 'account_changed' ? null : 'error'; }
  };
  const works = await run(repos.works);
  if (!is_current() || works === null) return null;
  return { works };
}
