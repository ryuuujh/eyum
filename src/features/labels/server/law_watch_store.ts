// 2026-12-12 최유진: 라벨 근거 자료 자동 확인 결과·변경 알림을 팀 DB에 읽고 쓴다(서버 전용).
// 표: label_law_watch_snapshots · label_law_notices(supabase/migrations/20261213000600_label_law_watch.sql). 두 표 모두 서버 키(service_role)로만 열린다.
// 서버 키는 다른 탭과 같은 PRODUCT_WRITE_SERVICE_KEY(식품 규제 기준자료·부속물품과 같은 방식). 브라우저로 내보내지 않는다.
// 마이그레이션이 아직 적용되지 않은 DB(표 없음)에서는 "연결 전"으로 본다.
import 'server-only';
import { createHash } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { check_fr_label_law_sources, check_label_law_sources, fetch_eu_act_excerpts } from './law_watch_server';
import { run_law_watch_job, type LawWatchJobResult } from './law_watch_job';
import { law_review_asker } from './law_review_server';
import { read_notice_review, type LawNoticeReview } from '../services/law_change_review';
import { home_notices, type HomeNoticeList, type WatchNoticeRecord, type WatchNoticeRow, type WatchStateRow } from '../services/law_watch_notices';

export class LawWatchStoreMissing extends Error {}

function store_db(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.PRODUCT_WRITE_SERVICE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: (input, init) => fetch(input, { ...init, cache: 'no-store' }) },
  });
}

// 표가 없음(마이그레이션 전): Postgres 42P01 · PostgREST PGRST205
const table_missing = (e: { code?: string } | null) => e?.code === '42P01' || e?.code === 'PGRST205';
// 저장 함수가 없음(마이그레이션 전): PostgREST PGRST202 · Postgres 42883
const function_missing = (e: { code?: string } | null) => e?.code === 'PGRST202' || e?.code === '42883';

export async function run_label_law_watch(opts: { force?: boolean } = {}): Promise<LawWatchJobResult> {
  const db = store_db();
  if (!db) throw new LawWatchStoreMissing('db_not_configured');
  return run_law_watch_job({
    load_states: async () => {
      const { data, error } = await db.from('label_law_watch_snapshots').select('source_id, country_code, snapshot, checked_at, attempted_at, revision');
      if (table_missing(error)) throw new LawWatchStoreMissing('migration_not_applied');
      if (error) throw new Error('label_law_watch_read');
      return (data ?? []) as WatchStateRow[];
    },
    // 2026-12-13(유정현 검토 ②): 비교 기준과 알림을 DB 함수 label_law_watch_save 한 번(한 트랜잭션)으로 저장한다.
    // 2026-12-13(PR #59 재검토 ②): states의 각 행에 읽었던 버전(base_revision)이 들어 있다. DB 함수가 저장 시점의 버전과 다르면 아무것도 저장하지 않고 -1을 돌려준다.
    save_run: async (states, notices) => {
      const { data, error } = await db.rpc('label_law_watch_save', { p_states: states, p_notices: notices });
      if (table_missing(error) || function_missing(error)) throw new LawWatchStoreMissing('migration_not_applied');
      if (error) throw new Error('label_law_watch_save');
      return typeof data === 'number' ? data : 0;
    },
    check_sg: check_label_law_sources,
    check_fr: check_fr_label_law_sources,
    hash: text => createHash('sha256').update(text).digest('hex'),
    ask_review: law_review_asker(),
    act_excerpts: fetch_eu_act_excerpts,
  }, opts);
}

/** HOME 알림 목록. DB 설정이 없거나 표가 아직 없으면 available=false(HOME은 '연결 전'으로 본다). */
export async function list_label_law_notices(opts: { all?: boolean } = {}): Promise<HomeNoticeList> {
  const db = store_db();
  if (!db) return { available: false, unresolved: 0, notices: [] };
  const columns = 'id, country_code, source_id, kind, change_key, title, message, url, detected_at, resolved_at, review';
  // 처리 안 된 알림 전체 + (all이면) 처리한 것까지 최근 30개
  const open = db.from('label_law_notices').select(columns).is('resolved_at', null).order('detected_at', { ascending: false }).limit(200);
  const recent = opts.all ? db.from('label_law_notices').select(columns).order('detected_at', { ascending: false }).limit(30) : null;
  const [a, b] = await Promise.all([open, recent]);
  if (table_missing(a.error) || (b && table_missing(b.error))) return { available: false, unresolved: 0, notices: [] };
  if (a.error || b?.error) throw new Error('label_law_notice_read');
  const by_id = new Map<string, WatchNoticeRecord>();
  for (const r of [...(a.data ?? []), ...(b?.data ?? [])] as (WatchNoticeRow & WatchNoticeRecord)[]) by_id.set(r.id, r);
  return home_notices([...by_id.values()], Boolean(opts.all));
}

// ───── 라벨 탭 알림 상세(2026-12-13, feature_spec §124) ─────
export type LawNoticeDetail = { id: string; country_code: 'SG' | 'FR'; source_id: string; kind: string; title: string; message: string; url: string | null; detected_at: string; resolved_at: string | null; resolved_by: string | null; review: LawNoticeReview | null };
export type LawNoticeDetailList = { available: boolean; notices: LawNoticeDetail[] };

/** 한 나라의 알림 상세: 처리 안 된 것 전체 + 최근 처리한 것 10개. DB 설정·표가 없으면 available=false. */
export async function list_law_notice_details(country: 'SG' | 'FR'): Promise<LawNoticeDetailList> {
  const db = store_db();
  if (!db) return { available: false, notices: [] };
  const columns = 'id, country_code, source_id, kind, title, message, url, detected_at, resolved_at, resolved_by, review';
  const [open, done] = await Promise.all([
    db.from('label_law_notices').select(columns).eq('country_code', country).is('resolved_at', null).order('detected_at', { ascending: false }).limit(100),
    db.from('label_law_notices').select(columns).eq('country_code', country).not('resolved_at', 'is', null).order('resolved_at', { ascending: false }).limit(10),
  ]);
  if (table_missing(open.error) || table_missing(done.error)) return { available: false, notices: [] };
  if (open.error || done.error) throw new Error('label_law_notice_read');
  const rows = [...(open.data ?? []), ...(done.data ?? [])] as (Omit<LawNoticeDetail, 'review'> & { review: unknown })[];
  return { available: true, notices: rows.map(r => ({ ...r, review: read_notice_review(r.review) })) };
}

/** [확인 완료]: 처리 안 된 알림 하나에 처리 시각·처리한 사람(로그인 이메일)을 남긴다. 이미 처리했거나 없으면 false. */
export async function resolve_law_notice(id: string, by: string): Promise<boolean> {
  const db = store_db();
  if (!db) throw new LawWatchStoreMissing('db_not_configured');
  const { data, error } = await db.from('label_law_notices').update({ resolved_at: new Date().toISOString(), resolved_by: by.slice(0, 200) })
    .eq('id', id).is('resolved_at', null).select('id');
  if (table_missing(error)) throw new LawWatchStoreMissing('migration_not_applied');
  if (error) throw new Error('label_law_notice_resolve');
  return (data?.length ?? 0) > 0;
}
