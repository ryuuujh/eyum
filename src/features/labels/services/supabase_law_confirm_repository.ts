// 2026-12-10 최유진(담당자 결정): 라벨 법령 확인 기록의 팀 공유 저장소(Supabase).
// DB: src/features/labels/db_draft/label_law_confirms.sql — 적용 보류(2026-12-13 DB 담당 요청으로 자동 적용 대상 supabase/migrations/에서 뺌, 화면은 12/11부터 꺼짐). 모의 DB(tests/helpers/fake_supabase.mjs)로만 검증했다.
// 규칙:
//   - 나라별 가장 최근 기록 하나로 판단한다(30일 유효·규칙 기준 일치는 law_confirm_status). 확인 시각·기록 계정은 DB 함수가 정한다(화면 날짜를 믿지 않음).
//   - 표가 아직 없을 때(not_deployed)만 이 브라우저 기록으로 대신하고 화면에 그 사실을 알린다. DB 적용 전에도 실제 부착용 출력이 멈추지 않게 하려는 임시 경로다.
//     그 밖의 오류(권한·연결·로그인)는 브라우저 기록으로 대신하지 않는다 — 기록이 없는 것으로 보고 출력을 막는다.
//   - 계정이 바뀐 뒤 늦게 온 응답은 버린다(AccountChangedError, 작업 저장소와 같은 방식).
import type { SupabaseClient } from '@supabase/supabase-js';
import type { LabelCountry } from './label_generator';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { rules_baseline, type LawConfirm, type LawConfirmLoad, type LawConfirmRepository } from './law_confirm.ts';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { classify_store_error } from './store_readiness.ts';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { AccountChangedError } from './work_repository.ts';

export const law_store_objects = ['label_law_confirms', 'label_law_confirm_save'];
export const law_fallback_note = '팀 공유 저장 미적용(DB 담당 적용 전) · 이 브라우저에만 기록';
type Row = { country_code: string; confirmed_name: string; confirmed_at: string; baseline: string };

function to_record(country: LabelCountry, row: Row | undefined): LawConfirm | null {
  if (!row || row.country_code !== country.toUpperCase() || typeof row.confirmed_name !== 'string' || typeof row.baseline !== 'string' || Number.isNaN(Date.parse(row.confirmed_at))) return null;
  return { country, by: row.confirmed_name, at: row.confirmed_at, baseline: row.baseline };
}

// 화면 안내 문구(원인·조치만).
export function law_store_message(error: unknown): string {
  if (error instanceof AccountChangedError) return '계정이 바뀌어 기록하지 않음 · 다시 시도';
  const kind = classify_store_error(error, law_store_objects);
  const text = `${(error as { message?: string })?.message ?? ''}`;
  if (kind === 'not_deployed' || kind === 'rpc_missing') return '법령 확인 기록 저장 불가 · 팀 공유 DB 미적용 · 담당자(DB) 확인 필요';
  if (/team member required/i.test(text) || kind === 'permission') return '법령 확인 기록 권한 없음(혜윰 팀원만) · 담당자 확인 필요';
  if (kind === 'auth') return '로그인 확인 불가 · 다시 로그인 필요';
  if (kind === 'network') return '법령 확인 기록 연결 실패 · 잠시 후 재시도';
  return '법령 확인 기록 처리 실패 · 잠시 후 재시도';
}

export function supabase_law_confirm_repository(client: SupabaseClient, user_id: string, fallback: LawConfirmRepository): LawConfirmRepository {
  let use_fallback = false;
  async function ensure() {
    const { data } = await client.auth.getSession();
    if (data.session?.user.id !== user_id) throw new AccountChangedError();
  }
  const latest = async (country: LabelCountry) => {
    const { data, error } = await client.from('label_law_confirms').select('country_code, confirmed_name, confirmed_at, baseline').eq('country_code', country.toUpperCase()).order('confirmed_at', { ascending: false }).limit(1);
    if (error) throw error;
    return to_record(country, (data as Row[] | null)?.[0]);
  };
  return {
    async load(): Promise<LawConfirmLoad> {
      await ensure();
      try {
        const [fr, sg] = await Promise.all([latest('fr'), latest('sg')]);
        await ensure();
        use_fallback = false;
        return { records: { ...(fr ? { fr } : {}), ...(sg ? { sg } : {}) }, where: 'team', note: null };
      } catch (error) {
        if (error instanceof AccountChangedError || classify_store_error(error, law_store_objects) !== 'not_deployed') throw error;
        use_fallback = true;
        const local = await fallback.load();
        return { ...local, where: 'browser', note: law_fallback_note };
      }
    },
    async save(country: LabelCountry, by: string): Promise<LawConfirm> {
      if (use_fallback) return fallback.save(country, by);
      await ensure();
      const name = by.trim();
      const { data, error } = await client.rpc('label_law_confirm_save', { p_country_code: country.toUpperCase(), p_name: name, p_baseline: rules_baseline.id });
      await ensure();
      if (error) throw error;
      const row = (Array.isArray(data) ? data[0] : data) as { confirmed_at?: string } | null;
      if (!row?.confirmed_at || Number.isNaN(Date.parse(row.confirmed_at))) throw new Error('법령 확인 기록 응답 형식 오류');
      return { country, by: name, at: row.confirmed_at, baseline: rules_baseline.id };
    },
  };
}
