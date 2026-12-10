// 12/8 박진혁(STEP 2): 기업 공용 현지 사업자 목록 저장소(Supabase). 유정현 답변: "혜윰 직원이 다음 라벨에서도 다시 선택할 수 있도록 기업 공용 목록".
// 실제 공유 DB에는 아직 테이블·함수가 없다(db_draft/label_local_parties.sql은 실행하지 않은 초안). 모의 DB(tests/helpers/fake_supabase.mjs)로만 검증되며 실제 기업 계정 간 공유는 DB 적용 이후 검증 대상이다.
// 안전 원칙:
//   - 기업(org)은 클라이언트가 보내지 않는다. DB가 로그인 사용자(auth.uid())의 승인된 기업 소속(조직 구성원 표)에서 정한다. 소속이 없거나 미인증이면 DB가 거절한다.
//   - 같은 사업자 판정 지문(fingerprint)은 DB가 만든다(클라이언트가 보낸 값을 믿지 않음). 기업·수출국·지문이 같은 행은 하나만 있다(동시 등록도 한 행으로).
//   - 공용 사업자의 이름·주소·역할은 라벨에서 쓴다는 이유로 바꾸지 않는다. 사용 기록(마지막 사용 시각·사용자·횟수)만 갱신한다. 수정·삭제는 권한 체계 확정 전까지 열지 않는다(remove는 항상 false).
//   - 기존 localStorage 사업자는 로그인 뒤에도 DB로 옮기지 않는다. DB 저장 실패를 브라우저 저장 성공으로 대신 알리지 않는다.
//   - 기존 200명 한도는 브라우저 저장 공간 때문이었다. 공용 DB에는 영구 한도를 두지 않는다(목록 읽기만 2000건 단위로 자름 — 화면 보호용 임시값이며 넘으면 검색·페이지 나누기를 별도 설계).
import type { SupabaseClient } from '@supabase/supabase-js';
import type { LocalParty } from './label_output';
import type { LabelCountry } from './label_generator';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시 (pdf_review_document.ts와 같은 방식)
import { label_party_fingerprint, unsaveable_party, type PartyRepository, type SavedParty, type SaveUsedResult } from './local_party_store.ts';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { is_iso_country } from './country_codes.ts';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { classify_store_error, party_store_objects as party_objects, type StoreKind } from './store_readiness.ts';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { AccountChangedError } from './work_repository.ts';

export const shared_party_read_limit = 2000;   // 화면 보호용 읽기 단위(저장 한도 아님)
const columns = 'id, label_country, default_role, name, address, country_code, created_at, updated_at, last_used_at, use_count';
type Row = { id: string; label_country: string; default_role: string | null; name: string; address: string; country_code: string; created_at: string; updated_at: string; last_used_at: string; use_count: number };
const up = (c: LabelCountry) => c.toUpperCase();

function to_saved(row: Row): SavedParty | null {
  const label_country = row.label_country?.toLowerCase();
  if ((label_country !== 'fr' && label_country !== 'sg') || !is_iso_country(row.country_code) || typeof row.name !== 'string' || typeof row.address !== 'string' || !Number.isInteger(row.use_count)) return null;
  return { id: row.id, label_country, role: row.default_role ?? '', name: row.name, address: row.address, country_code: row.country_code, created_at: row.created_at, updated_at: row.updated_at, last_used_at: row.last_used_at, use_count: row.use_count };
}

export function supabase_party_repository(client: SupabaseClient, user_id: string): PartyRepository {
  async function ensure() {
    const { data } = await client.auth.getSession();
    if (data.session?.user.id !== user_id) throw new AccountChangedError();
  }
  return {
    mode: 'db',
    // 12/8(34): 준비 상태 확인 — label_local_parties를 1건만 읽는 조회(공용 사업자 저장 함수·조직 표는 부르지 않는다). 성공해도 함수·조직 소속 승인은 확인되지 않아 'unverified'(RLS는 비소속에게 오류가 아니라 빈 목록을 준다).
    async probe(): Promise<StoreKind> {
      await ensure();
      const { error } = await client.from('label_local_parties').select('id').limit(1);
      await ensure();
      return error ? classify_store_error(error, party_objects) : 'unverified';
    },
    async list(label_country) {
      await ensure();
      const { data, error } = await client.from('label_local_parties').select(columns).eq('label_country', up(label_country)).order('last_used_at', { ascending: false }).limit(shared_party_read_limit);
      if (error) throw error;
      await ensure();
      return (data ?? []).flatMap(r => to_saved(r as Row) ?? []);
    },
    async save_used(label_country, parties: LocalParty[]): Promise<SaveUsedResult> {
      const result: SaveUsedResult = { ok: true, created: 0, updated: 0, skipped: [], limit_reached: false, failed: 0 };
      await ensure();
      const seen = new Set<string>();
      for (const [index, p] of parties.entries()) {
        const why = unsaveable_party(label_country, p);
        if (why) { result.skipped.push({ index, reason: why }); continue; }
        const fp = label_party_fingerprint(label_country, p);   // 같은 저장 안의 완전 중복만 걸러 낸다(공용 중복 판정은 DB 지문이 한다)
        if (seen.has(fp)) continue;
        seen.add(fp);
        const { data, error } = await client.rpc('label_party_use', { p_owner_id: user_id, p_label_country: up(label_country), p_country_code: p.country, p_role: p.role, p_name: p.name.value, p_address: p.address.value });
        if (error) {
          await ensure();   // 계정이 바뀐 탓이면 결과를 버린다
          result.failure_kind ??= classify_store_error(error, party_objects);   // 12/8(34): 첫 실패의 종류를 화면 안내에 쓴다
          result.failed = (result.failed ?? 0) + 1;
          continue;
        }
        const row = (Array.isArray(data) ? data[0] : data) as { id?: string; created?: boolean } | null;
        if (!row?.id) { result.failed = (result.failed ?? 0) + 1; continue; }
        if (row.created) result.created += 1; else result.updated += 1;
      }
      await ensure();
      result.ok = (result.failed ?? 0) === 0;
      return result;
    },
    // 공용 사업자의 삭제·수정 권한은 팀 권한 체계가 정해질 때까지 열지 않는다.
    remove: async () => false,
  };
}
