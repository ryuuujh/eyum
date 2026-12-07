// 12/8 박진혁(STEP 3): 라벨 작업(임시저장·최종 저장·이전 작업) 저장소 인터페이스.
// 저장 단위: 라벨 작업 = 로그인 계정별(DB), 현지 사업자 재사용 목록 = 기업 공용(local_party_store.ts의 PartyRepository).
// 두 가지 모드를 분명히 나눈다.
//   - mock(모의): 계정 연결 설정이 없는 개발 환경. 기존 브라우저 localStorage 저장소(label_storage.ts)를 그대로 쓴다.
//   - db(운영): 계정 연결이 되어 있고 로그인한 사용자. 그 계정의 DB(label_works)에만 저장한다. DB 저장 실패를 localStorage 저장 성공으로 대체하지 않는다.
// 저장·조회·열기·삭제는 모두 비동기 Promise라 DB 구현으로 바꿔도 화면 코드는 같다.
import type { LabelDraft } from './label_generator';
import type { OutputModel } from './label_output';
import type { AreaInput } from './draft_storage';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시 (pdf_review_document.ts와 같은 방식)
import { create_work_store, type SavedWork, type WorkState } from './label_storage.ts';

export type WorkMode = 'mock' | 'db';
export type WorkInfo = { product_code: string; product_name: string; reviewer?: string };
// 저장 실패 사유: storage(저장 공간·DB 오류) · network(네트워크·서버) · conflict(다른 PC·탭에서 더 최근에 저장됨) · not_signed_in · account_changed(저장 중 계정이 바뀜) · invalid(요청 거절)
export type WorkFailure = 'storage' | 'network' | 'conflict' | 'not_signed_in' | 'account_changed' | 'invalid';
export type WorkSaveResult = { ok: true; work: SavedWork } | { ok: false; reason: WorkFailure };
// 목록·HOME용 요약(저장본 전체를 내려받지 않는다). 열 때(open)만 전체 SavedWork를 읽는다.
export type WorkSummary = { id: string; state: WorkState; reviewer: string | null; product_code: string; product_name: string; key: string; country: 'fr' | 'sg'; pack: 'unit' | 'outer'; saved_at: string; revision?: number };
export const summary_of = (w: SavedWork): WorkSummary => ({ id: w.id, state: w.state, reviewer: w.reviewer, product_code: w.product_code, product_name: w.product_name, key: w.saved.key,
  country: w.saved.current.draft.country, pack: w.saved.current.draft.pack, saved_at: w.saved.saved_at, ...(w.revision !== undefined ? { revision: w.revision } : {}) });
export type WorkRepository = {
  mode: WorkMode;
  list(): Promise<WorkSummary[]>;
  // 12/8 HOME 이어서 하기용(DB만): 작성 중(임시저장)만 쪽 나누어 모두 읽는다. 최종 저장 이력이 많아도 오래된 임시저장이 누락되지 않는다. 없으면 list()로 대신한다.
  list_in_progress?(): Promise<WorkSummary[]>;
  // base_revision: 이 작업을 마지막으로 불러오거나 저장했을 때의 저장 순번(DB만 사용, 없으면 null). 오래된 순번으로 저장하려 하면 conflict로 거절한다.
  save(state: WorkState, info: WorkInfo, original: LabelDraft, current: OutputModel, now: Date, area_input: AreaInput | undefined, base_revision: number | null): Promise<WorkSaveResult>;
  open(id: string): Promise<SavedWork>;
  // HOME [이어서] 링크용: 이 키(제품·수출국·포장)의 임시저장본. 없으면 null.
  open_temp_by_key(key: string): Promise<SavedWork | null>;
  remove(id: string): Promise<boolean>;
};
// 저장 중 로그인 계정이 바뀌면 던진다. 화면은 결과를 버리고 성공·실패 어느 쪽으로도 알리지 않는다.
export class AccountChangedError extends Error { constructor() { super('account_changed'); } }

export const failure_messages: Record<WorkFailure, string> = {
  storage: '저장하지 못했습니다(저장 공간 또는 저장소 오류). 입력한 내용은 화면에 그대로 있습니다.',
  network: '저장하지 못했습니다(네트워크·서버 연결 오류). 입력한 내용은 화면에 그대로 있고 계정에는 저장되지 않았습니다.',
  conflict: '다른 PC·탭에서 이 작업이 더 최근에 저장돼 저장하지 않았습니다. [이전 작업]에서 최신 저장본을 불러온 뒤 다시 진행하세요(화면 입력은 그대로 있습니다).',
  not_signed_in: '로그인이 필요합니다. 로그인하면 라벨 작업이 계정에 저장됩니다.',
  account_changed: '로그인 계정이 바뀌어 저장하지 않았습니다.',
  invalid: '저장 요청이 거절되었습니다. 입력한 내용은 화면에 그대로 있습니다.',
};

// 모의 저장소(브라우저 localStorage) 어댑터: 기존 동기 저장소를 같은 인터페이스로 감싼다.
export function local_work_repository(store: ReturnType<typeof create_work_store>): WorkRepository {
  return {
    mode: 'mock',
    list: async () => store.list().map(summary_of),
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
    remove: async id => store.remove(id),
  };
}
