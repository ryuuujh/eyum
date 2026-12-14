// 12/8 박진혁(STEP 3): 라벨 작업(임시저장·최종 저장·이전 작업) 저장소 인터페이스.
// 저장 단위: 라벨 작업 = 로그인 계정별(DB). 현지 사업자 재사용 목록은 2026-12-10 담당자 결정으로 없앴다(라벨마다 직접 입력).
// 두 가지 모드를 분명히 나눈다.
//   - mock(모의): 계정 연결 설정이 없는 개발 환경. 기존 브라우저 localStorage 저장소(label_storage.ts)를 그대로 쓴다.
//   - db(운영): 계정 연결이 되어 있고 로그인한 사용자. 그 계정의 DB(label_works)에만 저장한다. DB 저장 실패를 localStorage 저장 성공으로 대체하지 않는다.
// 저장·조회·열기·삭제는 모두 비동기 Promise라 DB 구현으로 바꿔도 화면 코드는 같다.
import type { LabelDraft } from './label_generator';
import type { OutputModel } from './label_output';
import type { AreaInput } from './draft_storage';
import type { StoreKind } from './store_readiness';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { create_work_store, type SavedWork, type WorkState } from './label_storage.ts';

export type WorkMode = 'mock' | 'db';
export type WorkInfo = { product_code: string; product_name: string; reviewer?: string };
// 저장 실패 사유: storage(저장 공간·DB 오류) · network(네트워크·서버) · conflict(다른 PC·탭에서 더 최근에 저장됨) · not_signed_in · account_changed(저장 중 계정이 바뀜) · invalid(요청 거절)
export type WorkFailure = 'storage' | 'network' | 'conflict' | 'source_changed' | 'source_unavailable' | 'not_signed_in' | 'account_changed' | 'invalid' | 'not_deployed' | 'permission';
// 12/8(발견 사항 39): 화면이 한 작업 키에 연결해 둔 임시저장 = 고유 ID + revision. 저장·최종 저장 때 둘 다 보내 DB가 지금 임시저장과 모두 같을 때만 덮어쓴다(revision만 비교하면 정리된 옛 임시저장과 새 임시저장이 같은 revision 1일 때 오래된 화면이 새 것을 덮는다). 모의 저장소는 DB 순번이 없어 연결이 항상 null이다.
export type WorkLink = { id: string; revision: number };
// 12/8(발견 사항 44): 삭제 요청이 확인해야 하는 "내가 본 상태". 임시저장은 작업 키·상태·revision이 모두 지금 DB의 행과 같을 때만 지운다(오래된 목록에서 다른 창이 갱신한 최신 초안을 지우지 않게). 최종 저장 이력은 상태·작업 키만 확인한다.
export type WorkDeleteGuard = { key: string; state: WorkState; revision?: number };
// 삭제하려던 기록이 아직 있지만 내가 본 상태와 달라(다른 창이 갱신) 지우지 않았다는 뜻. 이미 없어진 경우(성공으로 오인 금지)와 구분해 안내한다.
export class WorkConflictError extends Error { constructor() { super('work_conflict'); } }
export type WorkSaveResult = { ok: true; work: SavedWork } | { ok: false; reason: WorkFailure };
// 목록·HOME용 요약(저장본 전체를 내려받지 않는다). 열 때(open)만 전체 SavedWork를 읽는다.
export type WorkSummary = { id: string; state: WorkState; reviewer: string | null; product_code: string; product_name: string; key: string; country: 'fr' | 'sg'; pack: 'unit' | 'outer'; saved_at: string; revision?: number;
  // 12/9·12/10: DB 저장소만 채운다. mine = 내가 처음 저장한 행(없으면 내 것으로 본다 · 모의 저장소), owner_label = 최초 작성자 표시(저장한 계정의 이메일, 팀원에게 보임),
  // edited_by_label·edited_at = 결과 저장본을 마지막으로 수정한 사람·시각(수정한 적 없으면 null). 대표·직원 구분 없이 같은 팀원은 모두 결과 저장본을 고치고 지울 수 있다.
  mine?: boolean; owner_label?: string | null; edited_by_label?: string | null; edited_at?: string | null };
export const summary_of = (w: SavedWork): WorkSummary => ({ id: w.id, state: w.state, reviewer: w.reviewer, product_code: w.product_code, product_name: w.product_name, key: w.saved.key,
  country: w.saved.current.draft.country, pack: w.saved.current.draft.pack, saved_at: w.saved.saved_at, ...(w.revision !== undefined ? { revision: w.revision } : {}) });
export type RetailLabelTarget = Pick<WorkSummary, 'product_code' | 'country'>;
export function matches_retail_label(work: WorkSummary, target: RetailLabelTarget): boolean {
  return work.state === 'final' && work.pack === 'unit' && work.country === target.country && work.product_code === target.product_code;
}
export type WorkRepository = {
  mode: WorkMode;
  list(retail_target?: RetailLabelTarget): Promise<WorkSummary[]>;
  // 12/8 HOME 이어서 하기용(DB만): 작성 중(임시저장)만 쪽 나누어 모두 읽는다. 최종 저장 이력이 많아도 오래된 임시저장이 누락되지 않는다. 없으면 list()로 대신한다.
  list_in_progress?(): Promise<WorkSummary[]>;
  // 12/8(34): 준비 상태 확인용 읽기 전용 조회(저장·삭제 함수 호출 없음). DB 저장소만 가진다. 표를 읽을 수 있으면 'unverified'(저장 함수까지 확인된 것은 아님).
  probe?(): Promise<StoreKind>;
  // base: 이 작업을 마지막으로 불러오거나 저장했을 때의 임시저장 ID·저장 순번(DB만 사용, 연결된 임시저장이 없으면 null). 오래된 순번으로 저장하려 하면 conflict로 거절한다.
  // shared_base(12/10): 결과 저장(final)이 "이미 저장된 결과 저장본을 고치는 것"일 때 그 결과 저장본의 ID·revision. 있으면 새 행을 만들지 않고 그 행을 갱신한다(최초 작성자 보존·수정자 기록·revision 충돌 검사, DB만).
  save(state: WorkState, info: WorkInfo, original: LabelDraft, current: OutputModel, now: Date, area_input: AreaInput | undefined, base: WorkLink | null, shared_base?: WorkLink | null): Promise<WorkSaveResult>;
  open(id: string): Promise<SavedWork>;
  // HOME [이어서] 링크용: 이 키(제품·수출국·포장)의 임시저장본. 없으면 null.
  open_temp_by_key(key: string): Promise<SavedWork | null>;
  // guard: 삭제 대상의 작업 키·상태·revision(목록에서 본 값). DB 저장소는 guard 없이는 지우지 않는다(조건 없는 삭제 금지). 이미 없거나 지우지 못했으면 false, 있는데 상태가 달라졌으면 WorkConflictError.
  remove(id: string, guard?: WorkDeleteGuard): Promise<boolean>;
};
// 저장 중 로그인 계정이 바뀌면 던진다. 화면은 결과를 버리고 성공·실패 어느 쪽으로도 알리지 않는다.
export class AccountChangedError extends Error { constructor() { super('account_changed'); } }

export const failure_messages: Record<WorkFailure, string> = {
  source_changed: '결과 저장 안 함 · 제품 원자료가 바뀌었거나 다른 작업에서 수정 중입니다. 입력은 유지됩니다. 최신 제품 정보를 다시 불러와 검토하세요.',
  source_unavailable: '결과 저장 안 함 · 제품 원자료 버전을 확인할 수 없습니다. 임시저장 후 DB 적용 여부를 확인하고 제품을 다시 불러오세요.',
  storage: '저장 실패(저장 공간 또는 저장소 오류) · 입력 내용은 화면에 유지',
  network: '저장 실패(네트워크·서버 연결 오류) · 입력 내용은 화면에 유지 · 계정 미저장',
  // 12/14 31차: 짧게(화면 상태 줄 한 줄)
  conflict: '저장 안 함 · 다른 PC·팀원의 더 최근 저장본 있음 · [보관함]에서 불러온 뒤 다시 저장',
  not_signed_in: '로그인 필요 · 로그인 시 라벨 작업을 계정에 저장',
  account_changed: '로그인 계정 변경 · 저장 안 함',
  invalid: '저장 요청 거절 · 입력 내용은 화면에 유지',
  not_deployed: '저장 기능 준비 중(저장 함수 연결 확인 필요) · 입력 내용은 화면에 유지 · 계정 미저장 · 작성·미리보기·PDF 사용 가능',
  permission: '라벨 작업 저장 권한 없음 · 담당자에게 권한 확인 요청 · 입력 내용은 화면에 유지 · 계정 미저장',
};

// 모의 저장소(브라우저 localStorage) 어댑터: 기존 동기 저장소를 같은 인터페이스로 감싼다.
export function local_work_repository(store: ReturnType<typeof create_work_store>): WorkRepository {
  return {
    mode: 'mock',
    list: async retail_target => {
      const rows = store.list().map(summary_of);
      return retail_target ? rows.filter(row => matches_retail_label(row, retail_target)) : rows;
    },
    async save(state, info, original, current, now, area_input) {
      try {
        const r = state === 'final' ? store.save_final({ ...info, reviewer: info.reviewer ?? '' }, original, current, now, area_input) : store.save_temp(info, original, current, now, area_input);
        return r.ok ? { ok: true, work: r.work } : { ok: false, reason: 'storage' };
      } catch { return { ok: false, reason: 'invalid' }; }
    },
    open: async id => store.open(id),
    async open_temp_by_key(key) {
      const found = store.list().find(w => w.state === 'temp' && w.saved.key === key);
      return found ? store.open(found.id) : null;
    },
    remove: async id => store.remove(id),   // 모의 저장소(브라우저): revision이 없어 guard를 쓰지 않는다(기존 동작 유지)
  };
}
