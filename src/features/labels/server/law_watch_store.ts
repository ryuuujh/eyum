// 2026-12-12 최유진: 라벨 근거 자료 자동 확인 결과·변경 알림을 팀 DB에 읽고 쓴다(서버 전용).
// 표: label_law_watch_snapshots · label_law_notices(supabase/migrations/20261212000100_label_law_watch.sql). 두 표 모두 서버 키(service_role)로만 열린다.
// 서버 키는 다른 탭과 같은 PRODUCT_WRITE_SERVICE_KEY(식품 규제 기준자료·부속물품과 같은 방식). 브라우저로 내보내지 않는다.
// 마이그레이션이 아직 적용되지 않은 DB(표 없음)에서는 "연결 전"으로 본다.
import 'server-only';
import { createHash } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { check_fr_label_law_sources, check_label_law_sources } from './law_watch_server';
import { run_law_watch_job, type LawWatchJobResult } from './law_watch_job';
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

export async function run_label_law_watch(opts: { force?: boolean } = {}): Promise<LawWatchJobResult> {
  const db = store_db();
  if (!db) throw new LawWatchStoreMissing('db_not_configured');
  return run_law_watch_job({
    load_states: async () => {
      const { data, error } = await db.from('label_law_watch_snapshots').select('source_id, country_code, snapshot, checked_at, attempted_at');
      if (table_missing(error)) throw new LawWatchStoreMissing('migration_not_applied');
      if (error) throw new Error('label_law_watch_read');
      return (data ?? []) as WatchStateRow[];
    },
    save_states: async rows => {
      const { error } = await db.from('label_law_watch_snapshots').upsert(rows, { onConflict: 'source_id' });
      if (error) throw new Error('label_law_watch_save');
    },
    insert_notices: async rows => {
      const { data, error } = await db.from('label_law_notices')
        .upsert(rows, { onConflict: 'source_id,kind,change_key', ignoreDuplicates: true }).select('id');
      if (error) throw new Error('label_law_notice_save');
      return data?.length ?? 0;
    },
    check_sg: check_label_law_sources,
    check_fr: check_fr_label_law_sources,
    hash: text => createHash('sha256').update(text).digest('hex'),
  }, opts);
}

/** HOME 알림 목록. DB 설정이 없거나 표가 아직 없으면 available=false(HOME은 '연결 전'으로 본다). */
export async function list_label_law_notices(opts: { all?: boolean } = {}): Promise<HomeNoticeList> {
  const db = store_db();
  if (!db) return { available: false, unresolved: 0, notices: [] };
  const columns = 'id, country_code, source_id, kind, change_key, title, message, url, detected_at, resolved_at';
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
