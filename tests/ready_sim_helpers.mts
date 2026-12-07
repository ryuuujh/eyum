// 준비 완료 체크 시험의 공용 흉내(2026-12-07 분리): 메모리 가짜 Supabase(초안·결과 두 테이블)와 화면 한 제품 검토(RegulationReview)의 상태·함수.
// 실제 팀 DB·계정·OpenAI 호출 없음. regulations_ready_checks_test.mts·regulations_ready_identity_test.mts가 쓴다.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReviewProduct } from '../src/features/regulations/screening.ts';
import { apply_choice, apply_text, empty_input, type ReviewInput } from '../src/features/regulations/review_input.ts';
import { start_flow, type ReviewFlow } from '../src/features/regulations/review_flow.ts';
import { changed_drafts, remember_loaded, restore_drafts, type CountryCode, type ReadyByCountry } from '../src/features/regulations/review_draft.ts';
import { no_ready, prune_for, toggle_ready, type ReadyKeys } from '../src/features/regulations/ready_checks.ts';
import { build_snapshot } from '../src/features/regulations/review_snapshot.ts';
import { create_draft_saver } from '../src/features/regulations/draft_saver.ts';
import { supabase_review_store, type ReviewStore } from '../src/features/regulations/storage.ts';
import { ChecklistView } from '../src/features/regulations/checklist_result.tsx';

export const countries = { sg: { code: 'sg', name: '싱가포르' }, fr: { code: 'fr', name: '프랑스' } } as const;

// ── 메모리 DB: regulation_review_drafts(upsert·조회)와 regulation_review_results(insert·목록·단건). 값은 JSON으로 복사해 jsonb처럼 저장한다. ──
export function memory_db(user = 'user-a') {
  const tables: Record<string, any[]> = { regulation_review_drafts: [], regulation_review_results: [] };
  let clock = 0;
  const query = (table: string) => {
    const q: any = { filters: [] as [string, unknown][], op: 'select' };
    const rows = () => tables[table].filter((row) => row.owner_id === user && q.filters.every(([key, value]: any) => row[key] === value)).map((row) => JSON.parse(JSON.stringify(row)));
    const run = async (mode: 'many' | 'single' | 'maybe') => {
      await Promise.resolve();
      const stamp = `2026-12-07T10:00:${String(++clock).padStart(2, '0')}Z`;
      if (q.op === 'upsert') {
        const payload = JSON.parse(JSON.stringify(q.payload));
        const list = tables[table];
        const at = list.findIndex((row) => row.owner_id === payload.owner_id && row.product_code === payload.product_code && row.country_code === payload.country_code);
        const row = { ...payload, updated_at: stamp };
        if (at >= 0) list[at] = row; else list.push(row);
        return { data: { updated_at: stamp }, error: null };
      }
      if (q.op === 'insert') {
        const payload = JSON.parse(JSON.stringify(q.payload));
        if (tables[table].some((row) => row.request_id === payload.request_id)) return { data: null, error: { code: '23505' } };
        const row = { ...payload, id: `r${tables[table].length + 1}`, saved_at: stamp };
        tables[table].push(row);
        return { data: JSON.parse(JSON.stringify(row)), error: null };
      }
      const found = rows();
      if (mode === 'many') return { data: found, error: null };
      return { data: found[0] ?? null, error: mode === 'single' && !found[0] ? { code: 'PGRST116' } : null };
    };
    Object.assign(q, {
      select: () => q, order: () => q, limit: () => q,
      eq: (key: string, value: unknown) => { q.filters.push([key, value]); return q; },
      upsert: (payload: any) => { q.op = 'upsert'; q.payload = payload; return q; },
      insert: (payload: any) => { q.op = 'insert'; q.payload = payload; return q; },
      single: () => run('single'), maybeSingle: () => run('maybe'),
      then: (resolve: any, reject: any) => run('many').then(resolve, reject),
    });
    return q;
  };
  const client: any = { auth: { getSession: async () => ({ data: { session: { user: { id: user }, access_token: 't' } } }) }, from: query };
  const draft_of = (product_code: string, country: 'SG' | 'FR') => tables.regulation_review_drafts.find((row) => row.product_code === product_code && row.country_code === country)?.draft;
  return { client, tables, draft_of };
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
