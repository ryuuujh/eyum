// 12/8 박진혁(STEP 3): 로그인 계정별 라벨 작업 저장소(Supabase). 실제 공유 DB에는 아직 테이블이 없다(db_draft/label_works.sql은 실행하지 않은 초안).
// 이 파일은 DB 적용 전까지 모의 DB(tests/helpers/fake_supabase.mjs)로만 검증된다 — 실제 공유 DB 검증은 DB 적용 이후 남는다.
// 규제 탭 저장소(features/regulations/storage.ts)와 같은 원칙:
//   - 기존 로그인 세션(account_client)의 Supabase 클라이언트를 쓰고, 소유자는 DB가 auth.uid()로 정한다(RLS: 본인 행만). 화면이 보낸 사용자 ID·이메일로 소유를 정하지 않는다.
//   - 쓰기에는 "이 저장소를 만든 사용자"(작성을 시작한 계정)를 p_owner_id로 함께 보낸다. 권한을 주지 않고, 요청을 인증한 계정과 다르면 DB가 거절하는 데만 쓴다.
//   - 요청 전후마다 지금 로그인 세션이 이 저장소의 사용자인지 확인한다. 다르면 AccountChangedError(결과를 버림, 성공으로 알리지 않음).
//   - 같은 계정의 여러 PC·탭이 오래된 임시저장으로 최신 저장본을 덮지 못하게 저장 순번(revision)을 비교한다(충돌이면 conflict, 덮지 않음).
// 서비스 키는 쓰지 않는다(브라우저에는 공개 키와 사용자 세션만).
import type { SupabaseClient } from '@supabase/supabase-js';
import type { LabelDraft } from './label_generator';
import type { OutputModel } from './label_output';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { make_saved_draft, restore_draft, type AreaInput, type SavedDraft } from './draft_storage.ts';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { is_saved_work, type SavedWork, type WorkState } from './label_storage.ts';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { classify_store_error, type StoreKind } from './store_readiness.ts';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { AccountChangedError, WorkConflictError, type WorkFailure, type WorkInfo, type WorkLink, type WorkRepository, type WorkSaveResult, type WorkSummary } from './work_repository.ts';

const summary_columns = 'id, owner_id, owner_label, edited_by_label, edited_at, state, reviewer, product_code, product_name, label_key, country_code, pack, saved_at, revision';
const full_columns = 'id, state, reviewer, product_code, product_name, saved, revision';
type SummaryRow = { id: string; owner_id?: string; owner_label?: string | null; edited_by_label?: string | null; edited_at?: string | null; state: string; reviewer: string | null; product_code: string; product_name: string; label_key: string; country_code: string; pack: string; saved_at: string; revision: number };
type FullRow = { id: string; state: string; reviewer: string | null; product_code: string; product_name: string; saved: unknown; revision: number };
const list_limit = 200;   // 이전 작업 목록 한도(요약만 읽음)

function to_summary(row: SummaryRow, user_id: string): WorkSummary | null {
  const country = row.country_code?.toLowerCase();
  if ((row.state !== 'temp' && row.state !== 'final') || (country !== 'fr' && country !== 'sg') || (row.pack !== 'unit' && row.pack !== 'outer') || typeof row.label_key !== 'string') return null;
  return { id: row.id, state: row.state, reviewer: row.reviewer, product_code: row.product_code, product_name: row.product_name, key: row.label_key, country, pack: row.pack, saved_at: row.saved_at, revision: row.revision, mine: row.owner_id === undefined ? true : row.owner_id === user_id, owner_label: row.owner_label ?? null, edited_by_label: row.edited_by_label ?? null, edited_at: row.edited_at ?? null };
}
function to_work(row: FullRow): SavedWork | null {
  const work = { id: row.id, state: row.state, reviewer: row.reviewer, product_code: row.product_code, product_name: row.product_name, saved: row.saved, revision: row.revision };
  return is_saved_work(work) ? work : null;
}
// 오류 분류: 권한(42501)·충돌(40001)·검사 거절(23514·22023 등)·네트워크 그 밖은 저장소 오류.
export function classify_work_error(error: unknown): WorkFailure {
  const e = (error ?? {}) as { code?: string; message?: string; details?: string; status?: number };
  if (e.message === 'label_source_changed') return 'source_changed';
  if (e.code === '40001') return 'conflict';
  // 12/8(34): 저장 함수·표가 아직 적용되지 않았거나(오류 문장에 label_work_save·label_works가 보일 때만) 서명이 달라 찾지 못한 경우 → 저장 기능 준비 중. 이름이 없으면 단정하지 않는다.
  const store_kind = classify_store_error(error, ['label_work_save', 'label_works']);
  if (store_kind === 'not_deployed' || store_kind === 'rpc_missing') return 'not_deployed';
  // 12/9: 저장 함수는 혜윰 팀원(is_eyum_member)만 쓴다 → 팀원 표시가 없는 계정은 로그인 문제가 아니라 권한 문제로 안내한다.
  if (e.code === '42501' && /permission denied|row-level security|team member required/i.test(`${e.message ?? ''} ${e.details ?? ''}`)) return 'permission';
  // 12/8(발견 사항 29): 두 창·PC가 같은 작업을 동시에 처음 저장하면 늦은 쪽이 임시저장 고유 제약(label_works_one_temp)에 걸린다 → 다른 곳에서 먼저 저장된 것이므로 충돌. 제약 이름이 오류에 보일 때만 충돌로 보고, 다른 고유 제약·이름을 알 수 없는 23505는 보수적으로 일반 저장 오류로 둔다.
  if (e.code === '23505') return /label_works_one_temp/.test(`${e.message ?? ''} ${e.details ?? ''}`) ? 'conflict' : 'storage';
  if (e.code === '42501') return 'not_signed_in';
  if (e.code === '23514' || e.code === '22023' || e.code === '22P02') return 'invalid';
  if (error instanceof TypeError || e.status === 0 || /fetch|network|timeout|failed to/i.test(e.message ?? '')) return 'network';
  return 'storage';
}

export function supabase_work_repository(client: SupabaseClient, user_id: string): WorkRepository {
  async function ensure() {
    const { data } = await client.auth.getSession();
    if (data.session?.user.id !== user_id) throw new AccountChangedError();
  }
  async function after<T>(value: T) { await ensure(); return value; }
  const works = () => client.from('label_works');

  return {
    mode: 'db',
    // 12/8(34): 준비 상태 확인 — 현재 계정 권한으로 label_works를 1건만 읽는 조회(저장 함수는 부르지 않는다). 성공해도 최신 저장 함수·권한은 확인되지 않아 'unverified'.
    async probe(): Promise<StoreKind> {
      await ensure();
      const { error } = await works().select('id').limit(1);
      await ensure();
      return error ? classify_store_error(error, ['label_works']) : 'unverified';
    },
    async list(retail_target) {
      await ensure();
      if (retail_target) {
        const found = new Map<string, WorkSummary>();
        let offset = 0;
        for (;;) {
          const { data, error } = await works().select(summary_columns).eq('state', 'final').eq('pack', 'unit')
            .eq('product_code', retail_target.product_code).eq('country_code', retail_target.country.toUpperCase())
            .order('saved_at', { ascending: false }).order('id', { ascending: true }).range(offset, offset + list_limit - 1);
          if (error) throw error;
          await ensure();
          if (!data?.length) return [...found.values()];
          for (const raw of data) {
            const summary = to_summary(raw as SummaryRow, user_id);
            if (summary) found.set(summary.id, summary);
          }
          offset += data.length;
        }
      }
      const { data, error } = await works().select(summary_columns).order('saved_at', { ascending: false }).limit(list_limit);
      if (error) throw error;
      return after((data ?? []).flatMap(r => to_summary(r as SummaryRow, user_id) ?? []));
    },
    // 작성 중(임시저장)만 읽는다. 임시저장은 계정·작업 키당 최대 한 건이라 최종 저장 이력(200건 이상)과 무관하게 개수가 작업 수로 제한된다.
    // 쪽당 500건씩 모두 읽고, 상한은 20쪽=1만 건이다. 정확히 1만 건은 정상이고, 1만 건을 채운 뒤 한 건을 더 확인해(1만 1번째) 있을 때만 일부만 보여 주지 않고 오류로 알린다.
    // 정렬은 저장 시각 내림차순 + id로 전체 순서를 고정한다. 한계(실제 DB 미검증): 쪽 사이에 다른 창이 저장·삭제하면 경계의 행이 중복·누락될 수 있어(중복은 id로 제거, 누락은 감지하지 못함) 이 목록은 그 순간의 완전한 스냅샷이 아니며, DB 서버의 한 번 반환 건수 제한(max rows)이 500보다 작으면 쪽이 덜 차 완료로 오인한다. 같은 키의 더 최신 최종 저장은 DB가 최종 저장 때 임시저장을 지우므로 이 목록에는 없다.
    async list_in_progress() {
      await ensure();
      const page = 500, max_pages = 20, found = new Map<string, WorkSummary>();
      const read = async (from: number, to: number) => {
        // 12/9: 임시저장은 DB 정책으로도 본인 것만 보이지만, 팀원이 보는 결과 저장본과 섞이지 않게 본인 행임을 한 번 더 조건에 둔다.
        const { data, error } = await works().select(summary_columns).eq('state', 'temp').eq('owner_id', user_id).order('saved_at', { ascending: false }).order('id', { ascending: true }).range(from, to);
        if (error) throw error;
        return data ?? [];
      };
      for (let p = 0; p < max_pages; p += 1) {
        const rows = await read(p * page, p * page + page - 1);
        for (const r of rows) { const s = to_summary(r as SummaryRow, user_id); if (s) found.set(s.id, s); }   // id로 중복 제거(쪽 경계 이동 대비)
        if (rows.length < page) return after([...found.values()]);
      }
      // 20쪽이 모두 가득 찼다: 정확히 1만 건이면 정상, 한 건이라도 더 있으면 일부만 확정하지 않고 오류.
      if ((await read(max_pages * page, max_pages * page)).length > 0) throw new Error('작성 중 작업이 조회 상한을 넘었습니다.');
      return after([...found.values()]);
    },
    async save(state: WorkState, info: WorkInfo, original: LabelDraft, current: OutputModel, now: Date, area_input: AreaInput | undefined, base: WorkLink | null, shared_base?: WorkLink | null): Promise<WorkSaveResult> {
      try {
        await ensure();
        const reviewer = info.reviewer?.trim() ?? '';
        if (state === 'final' && !reviewer) return { ok: false, reason: 'invalid' };
        if (state === 'final' && !JSON.parse(current.draft.source_signature)?.label_source_revision) {
          return { ok: false, reason: 'source_unavailable' };
        }
        const saved: SavedDraft = make_saved_draft(original, current, now, area_input);
        // 12/10(유정현 확정): 이미 저장된 결과 저장본을 고치는 저장이면 새 행이 아니라 그 행을 갱신한다(최초 작성자 보존·수정자·수정 시각 기록·revision 충돌 검사는 DB 함수가 한다).
        const update_shared = state === 'final' && shared_base != null;
        const { data, error } = update_shared
          ? await client.rpc('label_work_update_final', { p_work_id: shared_base!.id, p_base_revision: shared_base!.revision, p_reviewer: reviewer, p_saved: saved })
          : await client.rpc('label_work_save', {
          p_owner_id: user_id, p_state: state, p_label_key: saved.key, p_product_code: info.product_code, p_product_name: info.product_name,
          p_country_code: current.draft.country.toUpperCase(), p_pack: current.draft.pack, p_reviewer: state === 'final' ? reviewer : null, p_saved: saved, p_base_work_id: base?.id ?? null, p_base_revision: base?.revision ?? null,
        });
        if (error) {
          // 계정이 바뀐 탓이면 결과를 버린다(성공·실패 표시 없음).
          try { await ensure(); } catch (changed) { throw changed; }
          return { ok: false, reason: classify_work_error(error) };
        }
        const row = (Array.isArray(data) ? data[0] : data) as { id?: string; revision?: number } | null;
        if (!row?.id || typeof row.revision !== 'number') return { ok: false, reason: 'storage' };
        await ensure();
        return { ok: true, work: structuredClone({ id: row.id, state, reviewer: state === 'final' ? reviewer : null, product_code: info.product_code, product_name: info.product_name, saved, revision: row.revision }) };
      } catch (e) {
        if (e instanceof AccountChangedError) throw e;
        return { ok: false, reason: classify_work_error(e) };
      }
    },
    async open(id) {
      await ensure();
      const { data, error } = await works().select(full_columns).eq('id', id).maybeSingle();
      if (error) { await ensure(); throw error; }   // 12/8(45): 요청 중 계정이 바뀌어 실패한 것이면 일반 오류가 아니라 AccountChangedError(결과 폐기)
      const work = data ? to_work(data as FullRow) : null;
      if (!work) { await ensure(); throw new Error('저장된 작업을 찾을 수 없습니다.'); }
      // 저장본 자체의 원본·수정본 짝을 다시 검사한다(손상·위조 차단). 원자료 변경 여부는 화면이 최신 제품과 비교한다.
      restore_draft(work.saved, work.saved.key, work.saved.current.draft.source_signature, work.saved.current.evidence_revision, work.saved.current.draft.production_signature);
      return after(structuredClone(work));
    },
    async open_temp_by_key(key) {
      await ensure();
      const { data, error } = await works().select(full_columns).eq('label_key', key).eq('state', 'temp').eq('owner_id', user_id).maybeSingle();
      if (error) throw error;
      const work = data ? to_work(data as FullRow) : null;
      if (!work) return after(null);
      restore_draft(work.saved, work.saved.key, work.saved.current.draft.source_signature, work.saved.current.evidence_revision, work.saved.current.draft.production_signature);
      if (work.saved.key !== key) throw new Error('다른 작업 키');
      return after(structuredClone(work));
    },
    async remove(id, guard) {
      await ensure();
      // 12/8(발견 사항 44): 조건 없는 삭제 금지. 삭제는 "id + 작업 키 + 상태(+ 임시저장이면 revision)"가 모두 같은 행만 지우는 **단일 DELETE 문**이라 확인과 삭제가 한 번에(원자적으로) 이루어진다(RLS: 본인 행만). 조회로 먼저 확인한 뒤 따로 지우지 않는다.
      // 12/10: 결과 저장본도 팀원이 고칠 수 있어 revision이 바뀐다 → 화면이 보낸 "내가 본 revision"이 있으면 같을 때만 지운다(다른 팀원이 방금 고친 것을 모르고 지우지 않음). 임시저장은 revision 필수.
      if (!guard || (guard.state === 'temp' && typeof guard.revision !== 'number')) return false;
      let del = works().delete().eq('id', id).eq('label_key', guard.key).eq('state', guard.state);
      if (typeof guard.revision === 'number') del = del.eq('revision', guard.revision);
      const { data: removed, error: delete_error } = await del.select('id');
      if (delete_error) throw delete_error;
      if ((removed ?? []).length > 0) return after(true);
      // 0행: 지우지 않았다(성공으로 알리지 않음). 이미 없어진 것인지 다른 창이 바꾼 것인지 안내만 나누려고 읽는다(삭제는 하지 않음).
      const { data: current, error: read_error } = await works().select('id').eq('id', id).maybeSingle();
      await ensure();
      if (!read_error && current) throw new WorkConflictError();
      return false;
    },
  };
}
