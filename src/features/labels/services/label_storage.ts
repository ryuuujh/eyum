import type { LabelDraft } from './label_generator';
import type { OutputModel } from './label_output';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시 (pdf_review_document.ts와 같은 방식)
import { make_saved_draft, restore_draft, type AreaInput, type SavedDraft } from './draft_storage.ts';

// 12/3 PM 결정(저장 위치 1번): 라벨 작업을 이 브라우저(localStorage)에 저장한다. CI/PL 탭과 같은 방식이다.
// 기존 "현재 페이지 메모리에만 저장" 규칙을 바꾼 것이다. 다른 기기·다른 팀원과 공유되지 않으며, 공용 DB가 생기면 그쪽으로 옮긴다.
// - 임시저장(temp): 제품·수출국·포장마다 하나. 다시 누르면 덮어쓴다.
// - 저장(final): 확인 담당자 이름과 함께 새 기록으로 남는다. 같은 제품·수출국·포장의 임시저장은 지운다.
//   저장해도 법적 승인·인쇄 확정이 아니다(출력 모델의 legal_approval·print_ready는 계속 false).
export const works_key = 'eyum_labels_works_v1';
const works_limit = 30; // 저장 공간(브라우저 약 5MB) 보호: 오래된 기록부터 뺀다.

export type WorkState = 'temp' | 'final';
// revision = 계정 저장소(DB)에서만 있는 저장 순번(같은 계정의 여러 PC가 오래된 임시저장으로 최신 저장본을 덮지 않게 하는 충돌 검사용). 브라우저 모의 저장소에는 없다.
export type SavedWork = { id: string; state: WorkState; reviewer: string | null; product_code: string; product_name: string; saved: SavedDraft; revision?: number };
export type WorkBackend = { getItem(key: string): string | null; setItem(key: string, value: string): void };

export function is_saved_work(work: unknown): work is SavedWork {
  if (!work || typeof work !== 'object') return false;
  const w = work as Partial<SavedWork>;
  return typeof w.id === 'string' && (w.state === 'temp' || w.state === 'final') && typeof w.product_code === 'string' && typeof w.product_name === 'string'
    && (w.reviewer === null || typeof w.reviewer === 'string') && Boolean(w.saved) && w.saved?.schema_version === 1 && typeof w.saved.key === 'string' && typeof w.saved.saved_at === 'string';
}
const newest = (a: SavedWork, b: SavedWork) => b.saved.saved_at.localeCompare(a.saved.saved_at);

export function create_work_store(backend: WorkBackend | null, next_id: () => string = () => `work-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`) {
  function list(): SavedWork[] {
    if (!backend) return [];
    try {
      const raw: unknown = JSON.parse(backend.getItem(works_key) ?? '[]');
      return Array.isArray(raw) ? raw.filter(is_saved_work).sort(newest) : [];
    } catch { return []; }
  }
  // 저장 공간 부족·사생활 보호 모드 등으로 쓰지 못하면 ok=false. 화면 입력은 그대로 둔다.
  function write(works: SavedWork[]): boolean {
    if (!backend) return false;
    try { backend.setItem(works_key, JSON.stringify(works.sort(newest).slice(0, works_limit))); return true; } catch { return false; }
  }
  function save(state: WorkState, info: { product_code: string; product_name: string; reviewer?: string }, original: LabelDraft, current: OutputModel, now: Date, area_input?: AreaInput) {
    const reviewer = info.reviewer?.trim() ?? '';
    if (state === 'final' && !reviewer) throw new Error('확인 담당자 이름을 입력하세요.');
    const saved = make_saved_draft(original, current, now, area_input);
    const work: SavedWork = { id: next_id(), state, reviewer: state === 'final' ? reviewer : null, product_code: info.product_code, product_name: info.product_name, saved };
    // 같은 제품·수출국·포장의 임시저장은 새 기록 하나로 바꾼다(임시저장은 덮어쓰기, 저장은 임시저장을 정리).
    const works = [work, ...list().filter(w => !(w.state === 'temp' && w.saved.key === saved.key))];
    return { ok: write(works), work: structuredClone(work) };
  }
  return {
    list,
    save_temp: (info: { product_code: string; product_name: string }, original: LabelDraft, current: OutputModel, now: Date, area_input?: AreaInput) => save('temp', info, original, current, now, area_input),
    save_final: (info: { product_code: string; product_name: string; reviewer: string }, original: LabelDraft, current: OutputModel, now: Date, area_input?: AreaInput) => save('final', info, original, current, now, area_input),
    remove(id: string) { return write(list().filter(w => w.id !== id)); },
    // 불러오기: 저장본 자체의 원본·수정본 짝을 다시 검사한다(위조·손상 차단). 원자료 변경 여부는 화면이 최신 제품과 비교한다.
    open(id: string): SavedWork {
      const work = list().find(w => w.id === id);
      if (!work) throw new Error('저장된 작업을 찾을 수 없습니다.');
      restore_draft(work.saved, work.saved.key, work.saved.current.draft.source_signature, work.saved.current.evidence_revision, work.saved.current.draft.production_signature);
      return structuredClone(work);
    },
  };
}
