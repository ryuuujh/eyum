// 준비 완료 체크 시험의 공용 흉내(2026-12-07 분리): 메모리 가짜 Supabase(초안·결과 두 테이블)와 화면 한 제품 검토(RegulationReview)의 상태·함수.
// 실제 팀 DB·계정·OpenAI 호출 없음. regulations_ready_checks_test.mts·regulations_ready_identity_test.mts가 쓴다.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReviewProduct } from '../src/features/regulations/screening.ts';
import { apply_choice, apply_text, empty_input, type ReviewInput } from '../src/features/regulations/review_input.ts';
import { start_flow, type ReviewFlow } from '../src/features/regulations/review_flow.ts';
import { changed_drafts, remember_loaded, restore_drafts, type CountryCode, type ReadyByCountry } from '../src/features/regulations/review_draft.ts';
import { no_ready, prune_for, ready_items, toggle_ready, type ReadyKeys } from '../src/features/regulations/ready_checks.ts';
import { build_snapshot, type ReviewSnapshot } from '../src/features/regulations/review_snapshot.ts';
import { archive_item } from '../src/features/regulations/archive_preparation.ts';
import { create_draft_saver } from '../src/features/regulations/draft_saver.ts';
import { supabase_review_store, type ReviewStore } from '../src/features/regulations/storage.ts';
import { ChecklistView } from '../src/features/regulations/checklist_result.tsx';

export const countries = { sg: { code: 'sg', name: '싱가포르' }, fr: { code: 'fr', name: '프랑스' } } as const;

// ── 메모리 DB: regulation_review_drafts(upsert·조회)와 regulation_review_results(insert·목록·단건·삭제). 값은 JSON으로 복사해 jsonb처럼 저장한다. ──
// 여러 계정이 함께 쓰는 메모리 서버. 테이블 행·버킷 파일은 owner_id/경로 첫 폴더로 계정마다 나눠 보인다(RLS·Storage 정책 흉내).
//   - regulation_evidence_files 추가 전에 트리거처럼 경로(‘<소유자>/<id>’)·파일 존재·소유자를 검사한다. 같은 id는 23505.
//   - 버킷: 같은 경로를 다시 올리면 409(덮어쓰지 않음). 다른 계정 폴더에 올리거나 다른 계정 파일의 서명 주소를 만들면 거절.
//   - faults로 다음 요청을 일부러 실패시킨다(업로드 실패·재시도 시험). log에 요청을 남긴다.
//   - 조회는 PostgREST처럼 order(여러 번 = 앞의 것부터 우선)·limit·range를 적용하고, 한 번에 max_rows(Supabase 기본 1000)건까지만 준다.
//     list_gate를 정하면 증빙 목록 조회가 그 약속이 끝날 때까지 기다린다(응답 지연 시험). results_lost: DB에는 넣고 응답만 잃는다.
//     upload_gate: 버킷 파일 올리기 응답 지연, result_gate: 결과 저장(regulation_review_results 추가) 응답 지연.
//     result_delete: 결과 삭제 실패(지우지 않음), result_delete_lost: 지우고 응답만 잃음, result_get: 결과 한 건 조회 실패.
//     result_reply_gate: 결과 저장을 DB에 넣은 뒤 응답만 지연.
export const initial_version = (id: string) => `initial-${id}`;
export function memory_server(options: { max_rows?: number; team_members?: string[] } = {}) {
  const max_rows = options.max_rows ?? 1000;
  const members = new Set(options.team_members);
  const tables: Record<string, any[]> = { regulation_review_drafts: [], regulation_review_results: [], regulation_evidence_files: [] };
  const objects = new Map<string, { owner: string; bytes: Uint8Array; type: string }>();
  const archive_files = new Map<string, { owner: string; product: string; country: string; path: string }>();
  const faults = { upload: 0, evidence_insert: 0, evidence_list: 0, results_lost: 0, list_gate: null as Promise<void> | null,
    upload_gate: null as Promise<void> | null, result_gate: null as Promise<void> | null, result_delete: 0, result_delete_lost: 0, result_get: 0,
    result_reply_gate: null as Promise<void> | null };
  const log = { uploads: [] as string[], evidence_inserts: [] as string[], evidence_lists: 0, result_inserts: [] as string[], result_deletes: [] as string[] };
  let clock = 0;
  const inserted: Record<string, number> = { regulation_review_drafts: 0, regulation_review_results: 0, regulation_evidence_files: 0 };
  const stamp = () => new Date(Date.UTC(2026, 11, 7, 10) + ++clock * 1000).toISOString();
  const client_for = (user: string): any => {
    const teammate = (owner: string) => members.has(user) && members.has(owner);
    const query = (relation: string) => {
      const archive = relation === 'regulation_review_archive';
      const table = archive ? 'regulation_review_results' : relation;
      const q: any = { filters: [] as [string, unknown][], orders: [] as { key: string; asc: boolean }[], op: 'select' };
      const rows = () => {
        const team_read = q.op === 'select' && archive;
        let found = tables[table].filter((row) => (row.owner_id === user || (team_read && teammate(row.owner_id)))
          && q.filters.every(([key, value]: any) => row[key] === value));
        if (q.orders.length) found = [...found].sort((a, b) => {
          for (const { key, asc } of q.orders) if (a[key] !== b[key]) return (a[key] < b[key] ? -1 : 1) * (asc ? 1 : -1);
          return 0;
        });
        if (q.span) found = found.slice(q.span[0], q.span[1] + 1);
        if (q.limit_n !== undefined) found = found.slice(0, q.limit_n);
        return found.slice(0, max_rows).map((row) => JSON.parse(JSON.stringify(row)));
      };
      const run = async (mode: 'many' | 'single' | 'maybe') => {
        await Promise.resolve();
        if (archive && q.op !== 'select') return { data: null, error: { code: '42501' } };
        if (table === 'regulation_evidence_files' && q.op === 'select' && !q.filters.some(([key]: any) => key === 'id')) {
          log.evidence_lists += 1;
          if (faults.list_gate) await faults.list_gate;
          if (faults.evidence_list > 0) { faults.evidence_list -= 1; return { data: null, error: { code: '08006', message: 'network (모의 실패)' } }; }
        }
        const at_time = stamp();
        if (q.op === 'upsert') {
          const payload = JSON.parse(JSON.stringify(q.payload));
          if (payload.owner_id !== user) return { data: null, error: { code: '42501' } };
          const list = tables[table];
          const at = list.findIndex((row) => row.owner_id === payload.owner_id && row.product_code === payload.product_code && row.country_code === payload.country_code);
          const row = { ...payload, updated_at: at_time };
          if (at >= 0) list[at] = row; else list.push(row);
          return { data: { updated_at: at_time }, error: null };
        }
        if (q.op === 'insert') {
          const payload = JSON.parse(JSON.stringify(q.payload));
          if (payload.owner_id !== user) return { data: null, error: { code: '42501', message: 'owner mismatch' } };
          if (table === 'regulation_evidence_files') {
            log.evidence_inserts.push(payload.id);
            if (faults.evidence_insert > 0) { faults.evidence_insert -= 1; return { data: null, error: { code: '08006', message: 'network (모의 실패)' } }; }
            if (tables[table].some((row) => row.id === payload.id)) return { data: null, error: { code: '23505' } };
            if (payload.object_path !== `${user}/${payload.id}`) return { data: null, error: { code: '22023', message: 'object path mismatch' } };
            if (!objects.has(payload.object_path)) return { data: null, error: { code: '22023', message: 'object missing' } };
            const row = { ...payload, created_at: at_time };
            tables[table].push(row);
            return { data: JSON.parse(JSON.stringify(row)), error: null };
          }
          if (table === 'regulation_review_results') { log.result_inserts.push(payload.request_id); if (faults.result_gate) await faults.result_gate; }
          if (tables[table].some((row) => row.owner_id === user && row.request_id === payload.request_id)) return { data: null, error: { code: '23505' } };
          // 추가한 순번(삭제 뒤에도 겹치지 않음. 삭제가 없으면 예전과 같은 r1, r2 …)
          const id = `r${++inserted[table]}`;
          const row = { ...payload, id, saved_at: at_time, archive_version: initial_version(id) };
          tables[table].push(row);
          // result_reply_gate: DB에는 넣고 응답만 그 약속이 끝날 때까지 늦춘다
          if (table === 'regulation_review_results' && faults.result_reply_gate) await faults.result_reply_gate;
          if (table === 'regulation_review_results' && faults.results_lost > 0) { faults.results_lost -= 1; return { data: null, error: { code: '08006', message: 'response lost (모의)' } }; }
          return { data: JSON.parse(JSON.stringify(row)), error: null };
        }
        if (q.op === 'delete') {
          // 작성자도 버전을 대조하는 RPC로만 삭제한다.
          return { data: null, error: { code: '42501', message: 'permission denied' } };
        }
        // result_get: 결과 한 건 조회(id 지정) 실패
        if (table === 'regulation_review_results' && q.filters.some(([key]: any) => key === 'id') && faults.result_get > 0) {
          faults.result_get -= 1; return { data: null, error: { code: '08006', message: 'network (모의 실패)' } };
        }
        const found = rows();
        if (mode === 'many') return { data: found, error: null };
        if (found.length > 1 || (mode === 'single' && !found.length)) return { data: null, error: { code: 'PGRST116' } };
        return { data: found[0] ?? null, error: null };
      };
      Object.assign(q, {
        select: () => q,
        order: (key: string, opts?: { ascending?: boolean }) => { q.orders.push({ key, asc: opts?.ascending !== false }); return q; },
        limit: (n: number) => { q.limit_n = n; return q; },
        range: (from: number, to: number) => { q.span = [from, to]; return q; },
        eq: (key: string, value: unknown) => { q.filters.push([key, value]); return q; },
        upsert: (payload: any) => { q.op = 'upsert'; q.payload = payload; return q; },
        insert: (payload: any) => { q.op = 'insert'; q.payload = payload; return q; },
        delete: () => { q.op = 'delete'; return q; },
        single: () => run('single'), maybeSingle: () => run('maybe'),
        then: (resolve: any, reject: any) => run('many').then(resolve, reject),
      });
      return q;
    };
    const storage = {
      from: (bucket: string) => ({
        async upload(path: string, body: Blob, options: { contentType?: string; upsert?: boolean }) {
          await Promise.resolve();
          log.uploads.push(path);
          if (faults.upload_gate) await faults.upload_gate;
          if (bucket !== 'regulation_evidence') return { data: null, error: { statusCode: '404', message: 'Bucket not found' } };
          if (faults.upload > 0) { faults.upload -= 1; return { data: null, error: { statusCode: '500', message: 'network (모의 실패)' } }; }
          if (path.split('/')[0] !== user) return { data: null, error: { statusCode: '403', message: 'new row violates row-level security policy' } };
          if (objects.has(path)) return { data: null, error: { statusCode: '409', message: 'The resource already exists' } };
          if (options.upsert) return { data: null, error: { statusCode: '403', message: 'update not allowed' } };
          objects.set(path, { owner: user, bytes: new Uint8Array(await body.arrayBuffer()), type: options.contentType ?? '' });
          return { data: { path }, error: null };
        },
        async remove(paths: string[]) {
          const linked = (path: string) => [...archive_files.values()].some(file => file.path === path)
            || tables.regulation_evidence_files.some(row => row.object_path === path);
          return { data: paths.filter(path => objects.get(path)?.owner === user && !linked(path) && objects.delete(path))
            .map(name => ({ name })), error: null };
        },
        async createSignedUrl(path: string, seconds: number) {
          await Promise.resolve();
          const object = objects.get(path);
          const shared = object && teammate(object.owner) && (tables.regulation_evidence_files.some((row) => row.object_path === path)
            || [...archive_files.values()].some(file => file.path === path));
          if (!object || (object.owner !== user && !shared)) return { data: null, error: { statusCode: '400', message: 'Object not found' } };
          return { data: { signedUrl: `memory://signed/${path}?ttl=${seconds}` }, error: null };
        },
      }),
    };
    const rpc = async (name: string, args: Record<string, any>) => {
      if (name === 'regulation_collaboration_file_path') {
        const file = archive_files.get(args.file_id);
        const visible = file && (file.owner === user || teammate(file.owner)) && file.owner === args.author_id
          && file.product === args.product && file.country === args.country;
        return { data: visible ? file.path : null, error: null };
      }
      if (name === 'copy_regulation_archive_result' || name === 'copy_regulation_archive_with_files') {
        if (args.actor !== user) return { error: { code: '42501' } };
        const mine = tables.regulation_review_results.filter(row => row.owner_id === user);
        const saved = mine.find(row => row.request_id === args.request_key);
        if (saved) return { data: structuredClone(saved), error: null };
        const source = mine.find(row => row.id === args.source_key);
        if (!source) return { data: null, error: null };
        if (source.archive_version !== args.expected_version) return { error: { code: '40001', message: 'archive_source_changed' } };
        const snapshot: ReviewSnapshot = structuredClone(source.snapshot);
        const items = snapshot.groups.flatMap(group => group.rows.flatMap(row => ready_items(row)));
        for (const [key, ready] of Object.entries(args.ready_changes ?? {})) {
          const targets = items.filter(item => item.key === key);
          if (targets.length !== 1 || typeof ready !== 'boolean') return { error: { code: '22023' } };
          archive_item(snapshot, targets[0].entry)!.target.ready = ready;
        }
        const linked = new Map<string, string>();
        if (name === 'copy_regulation_archive_with_files') {
          for (const [key, file] of Object.entries<any>(args.evidence_changes)) {
            const targets = items.filter(item => item.key === key);
            const path = user + '/' + file.id;
            if (targets.length !== 1 || file.archive !== true || !objects.has(path) || archive_files.has(file.id) || linked.has(file.id)) {
              return { error: { code: '22023' } };
            }
            archive_item(snapshot, targets[0].entry)!.target.evidence = structuredClone(file);
            linked.set(file.id, path);
          }
        }
        const result = await query('regulation_review_results').insert({
          ...source, request_id: args.request_key, title: args.copy_title, snapshot,
        }).select().single();
        if (tables.regulation_review_results.some(row => row.owner_id === user && row.request_id === args.request_key)) {
          for (const [id, path] of linked) archive_files.set(id, { owner: user, product: source.product_code, country: source.country_code, path });
        }
        return result;
      }
      if (name === 'delete_regulation_archive_result') {
        if (args.actor !== user) return { error: { code: '42501' } };
        log.result_deletes.push(args.result_key);
        if (faults.result_delete > 0) { faults.result_delete--; return { error: { code: '08006' } }; }
        const list = tables.regulation_review_results;
        const at = list.findIndex(row => row.id === args.result_key && (row.owner_id === user || teammate(row.owner_id)));
        if (at >= 0 && args.expected_version !== list[at].archive_version) {
          return { error: { code: '40001', message: 'archive_result_changed' } };
        }
        if (at >= 0) list.splice(at, 1);
        if (faults.result_delete_lost > 0) { faults.result_delete_lost--; return { error: { code: '08006' } }; }
        return { data: at >= 0, error: null };
      }
      if (name === 'detach_regulation_evidence') {
        const file = tables.regulation_evidence_files.find((row) => row.id === args.file_id && row.owner_id === user);
        if (!file) return { error: { code: '42501' } };
        file.detached = true;
        return { error: null };
      }
      if (name !== 'regulation_archive_evidence_path') throw new Error(`Unknown RPC: ${name}`);
      const found = tables.regulation_evidence_files.find((file) => teammate(file.owner_id) && file.id === args.file_id
        && file.owner_id === args.author_id && file.product_code === args.product && file.country_code === args.country);
      return { data: found?.object_path ?? null, error: null };
    };
    return { auth: { getSession: async () => ({ data: { session: { user: { id: user }, access_token: `t-${user}` } } }) }, from: query, storage, rpc };
  };
  // 서명 주소로 받은 파일 내용(문자열)
  const read_signed = (url: string) => {
    const path = url.replace(/^memory:\/\/signed\//, '').replace(/\?.*$/, '');
    const object = objects.get(path);
    return object ? new TextDecoder().decode(object.bytes) : null;
  };
  const draft_of = (product_code: string, country: 'SG' | 'FR', user = 'user-a') =>
    tables.regulation_review_drafts.find((row) => row.owner_id === user && row.product_code === product_code && row.country_code === country)?.draft;
  return { client_for, tables, objects, faults, log, read_signed, draft_of };
}
export function memory_db(user = 'user-a') {
  const server = memory_server();
  return { ...server, client: server.client_for(user), draft_of: (product_code: string, country: 'SG' | 'FR') => server.draft_of(product_code, country, user) };
}

// ── 화면의 한 제품 검토(RegulationReview)와 같은 상태·함수. 국가별 체크(ready), 답(input), 국가별 진행(flows), 마지막으로 맡긴 초안(known). ──
type Saver = ReturnType<typeof create_draft_saver<any>>;
export class Review {
  input: ReviewInput = empty_input;
  flows: Partial<Record<CountryCode, ReviewFlow>> = {};
  ready: ReadyByCountry = {};
  known = new Map<CountryCode, string>();
  product: ReviewProduct;
  store: ReviewStore;
  saver: Saver;
  constructor(product: ReviewProduct, store: ReviewStore, saver: Saver) { this.product = product; this.store = store; this.saver = saver; }
  // 불러오기 effect: 저장 대기열이 끝난 뒤 그 제품의 국가별 초안을 불러와 답·진행·체크를 되돌린다.
  async load() {
    await this.saver.settle(`${this.product.code}:`);
    const rows = await this.store.load_drafts(this.product.code);
    const restored = restore_drafts(this.product, rows);
    remember_loaded(this.product, rows, restored, this.known);
    this.input = restored.input;
    this.flows = restored.flows;
    this.ready = restored.ready;
    return restored;
  }
  // persist effect(렌더마다): 바뀐 국가 초안만 대기열에 넣는다.
  persist() {
    for (const { country, payload } of changed_drafts(this.product, this.input, this.flows, this.known, this.ready)) {
      this.saver.schedule(`${this.product.code}:${country}`, (draft) => this.store.save_draft(this.product.code, country, draft), payload, 'choice');
    }
  }
  // ③ 탭을 연다(그 국가의 진행 상태가 생긴다).
  open_result(country: CountryCode) {
    this.flows = { ...this.flows, [country]: { ...(this.flows[country] ?? start_flow), view: 'result' } };
    this.persist();
  }
  // 화면의 change_ready
  check(country: CountryCode, key: string, value: boolean) {
    this.ready = { ...this.ready, [country]: toggle_ready(this.ready[country] ?? no_ready, key, value) };
    this.persist();
  }
  answer(id: string, value: 'yes' | 'no' | 'unknown') { this.input = apply_choice(this.input, id, value); this.render_prune(); this.persist(); }
  text(id: string, value: string) { this.input = apply_text(this.input, id, value); this.render_prune(); this.persist(); }
  // 화면 렌더 중 정리(regulation_review.tsx: 모든 국가 체크를 지금 답으로 prune_for). 답이 바뀐 뒤 렌더마다 일어난다.
  render_prune() {
    for (const code of Object.keys(this.ready) as CountryCode[]) {
      const keys = this.ready[code];
      if (!keys) continue;
      const kept = prune_for(code, this.product, this.input.answers, this.input.texts, keys);
      if (kept !== keys) this.ready = { ...this.ready, [code]: kept };
    }
  }
  ready_of(country: CountryCode): ReadyKeys { return this.ready[country] ?? no_ready; }
  // 화면의 save_result: 누른 순간의 답·체크로 스냅샷을 만든다(자동 임시 저장 응답을 기다리지 않는다).
  snapshot(country: CountryCode) {
    return build_snapshot(countries[country], this.product, this.input.answers, this.input.texts, undefined, undefined, this.ready_of(country));
  }
  // 체크리스트 화면(지금 검토)의 렌더링
  render(country: CountryCode) {
    return renderToStaticMarkup(createElement(ChecklistView, { snapshot: this.snapshot(country), filter: '전체', set_filter: () => {}, set_ready: () => {} }));
  }
}
export function setup() {
  const db = memory_db();
  const store = supabase_review_store(db.client, 'user-a');
  const saver = create_draft_saver<any>();
  return { db, store, saver };
}
