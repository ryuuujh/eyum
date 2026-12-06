// 시험 전용: 규제 화면 2안(단계 탭 + 검토 제품 드롭다운)의 이동을 화면과 같은 함수로 흉내 낸다.
//   - 화면(selected_products.tsx·regulation_review.tsx)이 부르는 review_nav.ts·review_flow.ts·review_draft.ts·review_snapshot.ts 함수를 그대로 거친다.
//   - 제품마다 검토 상태(답·국가별 진행)를 따로 두고, 화면 안 이동 기록(nav)은 화면 하나에 하나다(화면을 새로 열면 새로 만든다).
//   - 싱가포르 다음 질문은 기본으로 규칙 순서의 기본 질문(default_pick, 화면의 ‘AI 선택 실패’ 경로와 같은 값)이고,
//     set_ai로 모의 AI 응답(고르는 중·특정 구성품 선택·실패)을 정할 수 있다.
//   - 2026-12-06 보완 전 비교: review_nav.ts·review_draft.ts에 보완 함수가 없으면(수정 전 작업 트리) 수정 전 화면 코드와 같은 식으로 처리한다
//     (old_* 부분). 수정 후에는 화면과 같은 보완 함수를 부른다.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { review_questions } from '../src/features/regulations/sfa_meat_fat.ts';
import { read_product, type ReviewProduct } from '../src/features/regulations/screening.ts';
import { apply_choice, empty_input, type ReviewInput } from '../src/features/regulations/review_input.ts';
import {
  current_index, next_from_hs, next_question, open_target, start_flow, type FlowMove, type FlowStage, type ReviewFlow,
} from '../src/features/regulations/review_flow.ts';
import * as nav_mod from '../src/features/regulations/review_nav.ts';
import { build_fact_sheet, default_pick, fact_question_id, is_sg_rule_question, model_template, open_facts, type QuestionPick } from '../src/features/regulations/sg_rule_engine.ts';
import { sg_facts, sg_rules } from '../src/features/regulations/sg_rules.ts';
import * as draft_mod from '../src/features/regulations/review_draft.ts';
import { build_snapshot } from '../src/features/regulations/review_snapshot.ts';
import { question_title, type ChosenPick } from '../src/features/regulations/question_title.ts';

const { encode_draft, restore_drafts } = draft_mod;
type StoredDraft = draft_mod.StoredDraft;
type DraftPayload = draft_mod.DraftPayload;
const { entered_flows, note_user_step, note_view, open_step, start_nav, switch_stage } = nav_mod;
type ScreenNav = nav_mod.ScreenNav;
const nav_fix: any = nav_mod;
const draft_fix: any = draft_mod;
// 수정 후 함수가 있는지(수정 전 비교 실행에서는 false).
export const fixed = {
  entry: typeof nav_fix.entry_applies === 'function', pick: typeof nav_fix.pick_product === 'function', shown: typeof nav_fix.shown_flow === 'function',
  // 2026-12-06 2차 보완: 국가를 바꾸면 전환 명령 만료, 답 수정도 화면 안 작업, 실제로 표시한 첫 질문 기록.
  expire: typeof nav_fix.expire_entry === 'function', edit: typeof nav_fix.note_user_edit === 'function', record: typeof nav_fix.shown_to_record === 'function',
};

export const countries = { sg: { code: 'sg', name: '싱가포르' }, fr: { code: 'fr', name: '프랑스' } } as const;
type Code = keyof typeof countries;
type Part = { name: string; animal: '있음' | '없음' | null; id?: string };

// 가상 제품(제품 관리 응답 형식). 동물성 원료가 미확인인 구성품마다 질문이 생긴다.
export function virtual_product(code: string, name: string, parts: Part[]): ReviewProduct {
  const components = parts.map(({ name, id }) => ({ name, amount: 50, unit: 'g', quantity: 1, ...(id ? { id } : {}) }));
  const fields: any[] = parts.map(({ name, animal, id }) => ({
    key: `component.${id ?? name}.animal_ingredient`, scope: 'component', component: name, ...(id ? { component_id: id } : {}),
    field: 'animal_ingredient', value: animal, status: animal ? 'confirmed' : 'missing', status_label: animal ? '확인됨' : '미확인', usable: !!animal, wait_label: null,
  }));
  fields.push({ key: 'product.storage_condition', scope: 'product', component: null, field: 'storage_condition', value: '냉동', status: 'confirmed', status_label: '확인됨', usable: true, wait_label: null });
  fields.push({ key: 'export.hs6', value: null, raw: null, status: 'missing', status_label: '미확인', usable: false, wait_label: null });
  return read_product({ code, name_ko: name, components, fields } as any);
}

// 모의 AI 응답: 열린 사실 가운데 target(c1·c2 …)의 첫 사실을 고른 것(서버 검사를 통과한 AI 선택과 같은 형태).
export function ai_pick_for(product: ReviewProduct, answers: Record<string, any>, target: string): QuestionPick | null {
  const fact = open_facts(build_fact_sheet(product, answers)).find((item) => item.target === target);
  if (!fact) return null;
  const rule = sg_rules.find((item) => item.id === fact.rule_ids[0])!;
  const meta = sg_facts[fact.fact];
  return { rule_id: rule.id, source_id: meta.source_ids.find((id) => rule.sources.includes(id)) ?? rule.sources[0], fact_id: fact.fact, target: fact.target,
    question: model_template(meta), wording: 'ai' };
}
// AI 상태: default = 기본 질문(AI 없이), waiting = 응답 전, failed = 실패·시간 초과(기본 질문), target = 그 구성품의 사실을 고른 응답.
export type AiMode = { status: 'default' } | { status: 'waiting' } | { status: 'failed' } | { status: 'target'; target: string };

type Review = { input: ReviewInput; flows: Partial<Record<Code, ReviewFlow>> };

export class Screen {
  nav: ScreenNav = start_nav;
  reviews = new Map<string, Review>();
  open: string;
  history: unknown[] = [];
  products: ReviewProduct[];
  country: Code;
  ai: AiMode = { status: 'default' };
  constructor(products: ReviewProduct[], country: Code = 'sg', drafts: Record<string, StoredDraft[]> = {}) {
    this.products = products;
    this.country = country;
    // 화면을 열면 제품마다 계정의 진행 초안을 불러온다(초안이 없으면 빈 상태). 첫 제품을 연다.
    for (const product of products) {
      const restored = restore_drafts(product, drafts[product.code] ?? []);
      this.reviews.set(product.code, { input: restored.input, flows: restored.flows });
    }
    this.open = products[0].code;
    this.report();
    this.render();
  }
  // AI 응답 도착 등으로 화면을 다시 그린다(열린 제품만 그린다).
  set_ai(mode: AiMode) { this.ai = mode; this.render(); }
  // 화면의 렌더와 같다: 열린 제품의 ②에 고른 첫 질문 카드가 실제로 보이면 그 질문을 진행 상태로 기록한다(shown_to_record).
  // 열려 있지 않은 제품·국가는 그리지 않으므로 기록하지 않는다.
  render() {
    if (!fixed.record) return;
    const record = nav_fix.shown_to_record(this.flow(), this.shown(), true);
    if (record) { const review = this.review(); review.flows = { ...review.flows, [this.country]: record }; }
  }
  product(code = this.open) { return this.products.find((item) => item.code === code)!; }
  review(code = this.open) { return this.reviews.get(code)!; }
  flow(code = this.open) { return this.review(code).flows[this.country] ?? start_flow; }
  questions(code = this.open) { return review_questions(this.product(code), this.country, this.review(code).input.answers); }
  // 화면의 chosen과 같은 값: AI 선택(ok) 또는 기본 질문(default·실패). 응답 전이면 null.
  chosen(code = this.open): ChosenPick {
    if (this.country !== 'sg') return null;
    const product = this.product(code);
    const answers = this.review(code).input.answers;
    const sheet = build_fact_sheet(product, answers);
    if (!open_facts(sheet).length || this.ai.status === 'waiting') return null;
    if (this.ai.status === 'target') {
      const pick = ai_pick_for(product, answers, this.ai.target);
      if (pick) return { pick, by: 'ai' };
    }
    const pick = default_pick(sheet);
    return pick ? { pick, by: 'default' } : null;
  }
  // 화면의 next_id와 같은 규칙: 규칙 밖 미답 질문이 먼저, 아니면 고른 다음 질문. 프랑스는 undefined(목록 순서). 고르는 중이면 null.
  next_id(code = this.open): string | null | undefined {
    if (this.country !== 'sg') return undefined;
    const product = this.product(code);
    const answers = this.review(code).input.answers;
    const other = this.questions(code).find((item) => !answers[item.id] && !is_sg_rule_question(product, item.id));
    if (other) return other.id;
    const chosen = this.chosen(code);
    return chosen ? fact_question_id(product, chosen.pick.fact_id, chosen.pick.target) : null;
  }
  // 화면의 waiting_first: 싱가포르에서 첫 질문을 AI가 고르는 중(규칙 밖 미답 질문이 없을 때).
  waiting_first(code = this.open) {
    if (this.country !== 'sg' || this.ai.status !== 'waiting') return false;
    const product = this.product(code);
    const answers = this.review(code).input.answers;
    if (this.questions(code).some((item) => !answers[item.id] && !is_sg_rule_question(product, item.id))) return false;
    return open_facts(build_fact_sheet(product, answers)).length > 0;
  }
  // 화면에 보이는 진행 상태(②를 질문 없이 열었으면 첫 질문을 고른 상태, 고르는 중이면 null).
  shown(code = this.open): ReviewFlow | null {
    const flow = this.flow(code);
    if (!fixed.shown) return flow;
    return nav_fix.shown_flow(flow, this.questions(code), this.review(code).input.answers, this.next_id(code), this.waiting_first(code));
  }
  private set_flow(move: FlowMove | null | { wait: true }) {
    if (!move || 'wait' in move) return;
    const review = this.review();
    review.flows = { ...review.flows, [this.country]: move.flow };
  }
  private report() { this.nav = note_view(this.nav, this.flow().view); }
  // 단계 탭을 누른다.
  tab(stage: FlowStage) {
    this.nav = note_user_step(this.nav, stage);
    const waiting = fixed.shown ? !nav_fix.seen_question(this.flow()) && this.waiting_first() : this.flow().reached === 'hs' && this.waiting_first();
    this.set_flow((open_step as any)(this.flow(), this.questions(), stage, this.review().input.answers, this.next_id(), waiting));
    this.report();
    this.render();
  }
  // 질문 카드의 버튼은 보이는 진행 상태(shown)에서 움직인다.
  private base() { return this.shown() ?? this.flow(); }
  // ①의 ‘다음’·질문 카드의 ‘다음’·체크리스트의 질문 버튼(사용자 이동)
  hs_next() { this.set_flow(next_from_hs(this.flow(), this.questions(), this.next_id(), this.review().input.answers)); this.user(); }
  next() { this.set_flow(next_question(this.base(), this.questions(), this.review().input.answers, this.next_id())); this.user(); }
  go_target(target: string) { this.set_flow(open_target(this.flow(), this.questions(), target)); this.user(); }
  private user() { this.nav = note_user_step(this.nav); this.report(); }
  // 답한다. 화면의 change_input처럼 보이던 첫 질문을 진행 상태로 확정한다.
  answer(id: string, value: 'yes' | 'no' | 'unknown') {
    const review = this.review();
    const shown = this.shown();
    if (shown && shown !== this.flow() && this.flow().view === 'traits') review.flows = { ...review.flows, [this.country]: shown };
    review.input = apply_choice(review.input, id, value, { text: id, by: 'base' });
    // 답을 바꾸는 것도 이 화면에서 작업한 것이다(이후 제품 전환은 보던 단계 기준).
    if (fixed.edit) this.nav = nav_fix.note_user_edit(this.nav);
    this.render();
  }
  // 드롭다운으로 다른 검토 제품을 고른다(화면의 open_product → enter 명령 → 검토의 적용).
  pick(code: string) {
    let stage: FlowStage | null;
    if (fixed.pick) ({ stage, nav: this.nav } = nav_fix.pick_product(this.nav));
    else stage = switch_stage(this.nav);
    this.open = code;
    const review = this.review(code);
    review.flows = entered_flows(review.flows, this.country, stage);
    this.report();
    this.render();
  }
  set_country(code: Code) { this.country = code; this.report(); this.render(); }
  // 지금 화면: 단계, ②의 질문(고르는 중이면 null)과 제목, 답, ③의 체크리스트(지금 답으로 만든 스냅샷)
  view() {
    const flow = this.flow();
    const shown = this.shown();
    const questions = this.questions();
    const index = shown ? current_index(shown, questions) : -1;
    const answers = this.review().input.answers;
    const snapshot = build_snapshot(countries[this.country], this.product(), answers, this.review().input.texts);
    const question = flow.view === 'traits' && index >= 0 ? questions[index] : null;
    const chosen = this.chosen();
    const chosen_id = chosen ? fact_question_id(this.product(), chosen.pick.fact_id, chosen.pick.target) : null;
    return {
      product: this.open, stage: flow.view, question: question?.id ?? null, waiting: flow.view === 'traits' && !shown,
      title: question ? question_title(question as any, this.review().input, chosen, chosen_id, this.product()).title : null,
      answers: { ...answers }, unanswered: questions.filter((item) => !answers[item.id]).map((item) => item.id),
      rows: snapshot.groups.flatMap((group) => group.rows), snapshot,
    };
  }
  // 이 제품·국가의 진행 초안(자동 임시 저장이 보내는 값). 진행 상태가 없으면(처음 검토) 저장하지 않는다(화면의 persist와 같다).
  draft(code = this.open) {
    const flow = this.review(code).flows[this.country];
    return flow ? encode_draft(this.product(code), this.country, this.review(code).input, flow) : null;
  }
  // ‘검토 결과 저장’(③의 버튼)만 결과 이력을 남긴다.
  save_result() { this.history.push(this.view().snapshot); }
}

export const empty = empty_input;

// ── 비동기 화면: 제품마다 진행 초안을 실제 저장 모듈(storage.ts)로 불러오고, 자동 임시 저장 대기열(draft_saver.ts)로 저장한다. ──
// 화면(regulation_review.tsx)처럼 제품 검토는 모두 함께 마운트되어 각자 초안을 불러온다. 불러오는 동안 온 전환 명령은 보관했다가
// 불러온 진행 상태 위에서 적용하고(loaded_flows), 불러온 뒤에는 국가별로 바뀐 초안만 저장한다(changed_drafts).
type Store = { load_drafts: (code: string) => Promise<StoredDraft[]>; save_draft: (code: string, country: Code, draft: DraftPayload) => Promise<unknown> };
type Saver = { schedule: (key: string, write: (payload: DraftPayload) => Promise<any>, payload: DraftPayload, kind: 'choice' | 'text') => void };
type Live = Review & { loaded: boolean; known: Map<Code, string>; parked: any | null };

export class LiveScreen {
  nav: ScreenNav = start_nav;
  seq = 0;
  entry: any | null = null;
  open: string;
  country: Code;
  products: ReviewProduct[];
  reviews = new Map<string, Live>();
  loads: Promise<void>[];
  store: Store;
  saver: Saver;
  constructor(products: ReviewProduct[], country: Code, store: Store, saver: Saver) {
    this.products = products;
    this.country = country;
    this.store = store;
    this.saver = saver;
    this.open = products[0].code;
    for (const product of products) this.reviews.set(product.code, { input: empty_input, flows: {}, loaded: false, known: new Map(), parked: null });
    this.loads = products.map((product) => store.load_drafts(product.code).then((rows) => this.loaded(product, rows)));
  }
  product(code = this.open) { return this.products.find((item) => item.code === code)!; }
  review(code = this.open) { return this.reviews.get(code)!; }
  flow(code = this.open) { return this.review(code).flows[this.country] ?? start_flow; }
  questions(code = this.open) { return review_questions(this.product(code), this.country, this.review(code).input.answers); }
  private latest_entry(code: string) { return this.entry?.code === code ? this.entry : null; }
  // 화면의 불러오기 effect 콜백과 같다.
  private loaded(product: ReviewProduct, rows: StoredDraft[]) {
    const review = this.review(product.code);
    const restored = restore_drafts(product, rows);
    if (typeof draft_fix.remember_loaded === 'function') draft_fix.remember_loaded(product, rows, restored, review.known);
    else for (const row of rows) review.known.set(row.country as Code, JSON.stringify(encode_draft(product, row.country, restored.input, restored.flows[row.country])));
    const active = this.open === product.code;
    const pending = review.parked ?? (active ? this.latest_entry(product.code) : null);
    review.parked = null;
    review.input = restored.input;
    if (fixed.entry) {
      review.flows = nav_fix.loaded_flows(restored.flows, pending, { code: product.code, country: this.country, active, latest: this.latest_entry(product.code) });
    } else {
      // 수정 전 화면: 보관한 명령을 지금 국가에 그대로 적용했다.
      review.flows = pending?.kind === 'enter' ? entered_flows(restored.flows, this.country, pending.stage) : restored.flows;
    }
    review.loaded = true;
    this.persist_all();
  }
  // 화면의 persist effect: 불러온 제품마다 바뀐 국가 초안만 대기열에 넣는다.
  persist_all() {
    for (const product of this.products) {
      const review = this.review(product.code);
      if (!review.loaded) continue;
      const changes: { country: Code; payload: DraftPayload }[] = typeof draft_fix.changed_drafts === 'function'
        ? draft_fix.changed_drafts(product, review.input, review.flows, review.known)
        : old_changed_drafts(product, review.input, review.flows, review.known);
      for (const { country, payload } of changes) {
        this.saver.schedule(`${product.code}:${country}`, (draft) => this.store.save_draft(product.code, country, draft), payload, 'choice');
      }
    }
  }
  tab(stage: FlowStage) {
    this.nav = note_user_step(this.nav, stage);
    const review = this.review();
    if (!review.loaded) return;
    const move: any = (open_step as any)(this.flow(), this.questions(), stage, review.input.answers, undefined, false);
    if (!('wait' in move)) review.flows = { ...review.flows, [this.country]: move.flow };
    this.nav = note_view(this.nav, this.flow().view);
    this.persist_all();
  }
  pick(code: string) {
    let stage: FlowStage | null;
    if (fixed.pick) ({ stage, nav: this.nav } = nav_fix.pick_product(this.nav));
    else stage = switch_stage(this.nav);
    this.open = code;
    const command = { seq: ++this.seq, code, kind: 'enter', country: this.country, stage };
    this.entry = command;
    const review = this.review(code);
    if (!review.loaded) { review.parked = command; return; }
    review.flows = entered_flows(review.flows, this.country, stage);
    this.nav = note_view(this.nav, this.flow().view);
    this.persist_all();
  }
  set_country(code: Code) {
    // 국가를 한 번 떠나면 그 전에 낸 전환 명령은 만료된다(수정 전에는 그대로 남았다).
    if (fixed.expire) this.entry = nav_fix.expire_entry(this.entry, this.country, code);
    this.country = code;
    if (this.review().loaded) this.nav = note_view(this.nav, this.flow().view);
    this.persist_all();
  }
  view(code = this.open) {
    const flow = this.flow(code);
    const questions = this.questions(code);
    const index = current_index(flow, questions);
    return { product: code, country: this.country, loaded: this.review(code).loaded, stage: flow.view,
      question: flow.view === 'traits' && index >= 0 ? questions[index].id : null, answers: { ...this.review(code).input.answers } };
  }
}

// 수정 전 화면의 persist(regulation_review.tsx)와 같은 식(수정 전 비교 실행용).
function old_changed_drafts(product: ReviewProduct, input: ReviewInput, flows: Partial<Record<Code, ReviewFlow>>, known: Map<Code, string>) {
  const out: { country: Code; payload: DraftPayload }[] = [];
  for (const country of ['sg', 'fr'] as Code[]) {
    if (!flows[country] && !known.has(country)) continue;
    const payload = encode_draft(product, country, input, flows[country]);
    const json = JSON.stringify(payload);
    if (known.get(country) === json) continue;
    known.set(country, json);
    out.push({ country, payload });
  }
  return out;
}

// 메모리 DB(가짜 Supabase 클라이언트, regulation_review_drafts만). 실제 저장 모듈(storage.ts)이 이 클라이언트로 읽고 쓴다.
//   - writes: 쓰기(upsert) 호출 기록(제품코드·국가). clear_writes()로 비운다.
//   - hold_reads(code): 그 제품의 초안 조회 응답을 release_reads()까지 보류한다.
export function memory_db(user = 'user-a') {
  const rows: any[] = [];
  const writes: { product_code: string; country_code: string; view: string | undefined }[] = [];
  const held_codes = new Set<string>();
  const held: (() => void)[] = [];
  let clock = 0;
  const query = (table: string) => {
    const q: any = { filters: [] as [string, unknown][], op: 'select' };
    const run = async () => {
      if (table !== 'regulation_review_drafts') throw new Error(`unused table ${table}`);
      if (q.op === 'upsert') {
        writes.push({ product_code: q.payload.product_code, country_code: q.payload.country_code, view: q.payload.draft?.flow?.view });
        const updated_at = `2026-12-06T11:00:${String(++clock).padStart(2, '0')}Z`;
        const at = rows.findIndex((row) => row.owner_id === q.payload.owner_id && row.product_code === q.payload.product_code && row.country_code === q.payload.country_code);
        const row = { ...q.payload, updated_at };
        if (at >= 0) rows[at] = row; else rows.push(row);
        return { data: { updated_at }, error: null };
      }
      const code = q.filters.find(([key]: any) => key === 'product_code')?.[1];
      if (held_codes.has(code)) await new Promise<void>((resolve) => held.push(resolve));
      return { data: rows.filter((row) => row.owner_id === user && q.filters.every(([key, value]: any) => row[key] === value)).map((row) => ({ ...row })), error: null };
    };
    Object.assign(q, {
      select: () => q, eq: (key: string, value: unknown) => { q.filters.push([key, value]); return q; },
      upsert: (payload: any) => { q.op = 'upsert'; q.payload = payload; return q; },
      single: run, then: (resolve: any, reject: any) => run().then(resolve, reject),
    });
    return q;
  };
  const client: any = { auth: { getSession: async () => ({ data: { session: { user: { id: user }, access_token: 't' } } }) }, from: query };
  return {
    rows, writes, client,
    clear_writes: () => { writes.length = 0; },
    hold_reads: (code: string) => { held_codes.add(code); },
    release_reads: () => { held_codes.clear(); while (held.length) held.shift()!(); },
    count: (product_code: string, country: 'SG' | 'FR') => writes.filter((item) => item.product_code === product_code && item.country_code === country).length,
  };
}
