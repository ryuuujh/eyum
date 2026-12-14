// 규제 검토 계정 저장(진행 초안·자동 저장·검토 결과 저장) 시험. DB 대신 가짜 Supabase 클라이언트로 저장 모듈의 동작을 본다.
// node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_review_storage_test.mts
// RLS·권한(다른 계정 접근 차단)은 이 시험이 아니라 마이그레이션을 PostgreSQL에 적용해 확인한다(작업 기록 참고).
/* eslint-disable @typescript-eslint/no-explicit-any */
import assert from 'node:assert/strict';
import test from 'node:test';
import { read_product } from '../src/features/regulations/screening.ts';
import { review_questions } from '../src/features/regulations/sfa_meat_fat.ts';
import { apply_choice, apply_text, empty_input } from '../src/features/regulations/review_input.ts';
import { next_from_hs, next_question, start_flow, type ReviewFlow } from '../src/features/regulations/review_flow.ts';
import { encode_draft, part_refs, restart_country, restore_drafts, type StoredDraft } from '../src/features/regulations/review_draft.ts';
import { create_draft_saver } from '../src/features/regulations/draft_saver.ts';
import { AccountChangedError, supabase_review_store } from '../src/features/regulations/storage.ts';
import { build_snapshot } from '../src/features/regulations/review_snapshot.ts';
import { row_matches } from '../src/features/regulations/checklist.ts';

const sg = { code: 'sg', name: '싱가포르' } as const;
const fr = { code: 'fr', name: '프랑스' } as const;
type Part = { name: string; animal: '있음' | '없음' | null; id?: string };
function fixture(parts: Part[], code = 'demo-tteokbokki', name = '테스트 떡볶이') {
  const components = parts.map(({ name, id }) => ({ name, amount: 1, unit: 'g', quantity: 1, ...(id ? { id } : {}) }));
  const fields: any[] = parts.map(({ name, animal, id }) => ({
    key: `component.${id ?? name}.animal_ingredient`, scope: 'component', component: name, ...(id ? { component_id: id } : {}),
    field: 'animal_ingredient', value: animal, status: animal ? 'confirmed' : 'missing', status_label: animal ? '확인됨' : '미확인', usable: !!animal, wait_label: null,
  }));
  fields.push({ key: 'product.storage_condition', scope: 'product', component: null, field: 'storage_condition', value: '냉동', status: 'confirmed', status_label: '확인됨', usable: true, wait_label: null });
  fields.push({ key: 'export.hs6', value: null, raw: null, status: 'missing', status_label: '미확인', usable: false, wait_label: null });
  return read_product({ code, name_ko: name, components, fields });
}
const tteokbokki = () => fixture([
  { name: '조랭이떡', animal: '없음' }, { name: '대파 참깨 고명', animal: null }, { name: '사과 고추 소스', animal: '없음' },
]);
const two_unknown = () => fixture([{ name: '쌀떡', animal: null }, { name: '깨 고명', animal: null }], 'two', '시험 제품');
const row = (country: 'sg' | 'fr', draft: unknown, updated_at = '2026-12-04T01:00:00Z'): StoredDraft => ({ country, draft: JSON.parse(JSON.stringify(draft)), updated_at });

test('싱가포르 두 번째 질문까지 답한 뒤 복원: 질문 위치·선택 답이 돌아온다', () => {
  const product = tteokbokki();
  let input = apply_choice(empty_input, 'animal_1', 'yes');
  let flow: ReviewFlow = next_from_hs(start_flow, review_questions(product, 'sg', input.answers)).flow;
  flow = next_question(flow, review_questions(product, 'sg', input.answers), input.answers)!.flow;
  assert.equal(flow.current, 'sg_meat_fat_1');
  input = apply_choice(input, 'sg_meat_fat_1', 'no');
  const draft = encode_draft(product, 'sg', input, flow);
  assert.deepEqual(draft.answers, [{ q: 'animal', part: 'name:대파 참깨 고명', value: 'yes' }, { q: 'sg_meat_fat', part: 'name:대파 참깨 고명', value: 'no' }]);
  const restored = restore_drafts(product, [row('sg', draft)]);
  assert.deepEqual(restored.input.answers, { animal_1: 'yes', sg_meat_fat_1: 'no' });
  assert.equal(restored.flows.sg?.current, 'sg_meat_fat_1');
  assert.equal(restored.flows.sg?.reached, 'traits');
  assert.ok(restored.resumed.sg);
});

test('국가별 진행 위치는 따로, 공통 원료 답은 가장 최근 초안의 값과 국가별 답을 합친다', () => {
  const product = tteokbokki();
  const sg_input = apply_choice(apply_choice(empty_input, 'animal_1', 'yes'), 'sg_meat_fat_1', 'yes');
  const sg_draft = encode_draft(product, 'sg', sg_input, { reached: 'traits', view: 'traits', current: 'sg_meat_fat_1', index: 1 });
  // 프랑스: 같은 공통 답 + 프랑스 답·CN 입력. 국가별 답은 다른 국가 초안에 들어가지 않는다.
  let fr_input = apply_choice(sg_input, 'fr_processed_1', 'yes');
  fr_input = apply_text(fr_input, 'fr_cn_code', '1902 30 10');
  const fr_draft = encode_draft(product, 'fr', fr_input, { reached: 'result', view: 'result', current: 'fr_processed_1', index: 1 });
  assert.ok(!sg_draft.answers.some((item) => item.q.startsWith('fr_')));
  assert.ok(!fr_draft.answers.some((item) => item.q.startsWith('sg_')));
  assert.deepEqual(fr_draft.texts, [{ q: 'fr_cn_code', value: '1902 30 10' }]);
  const restored = restore_drafts(product, [row('sg', sg_draft, '2026-12-04T01:00:00Z'), row('fr', fr_draft, '2026-12-04T02:00:00Z')]);
  assert.equal(restored.input.answers.sg_meat_fat_1, 'yes');
  assert.equal(restored.input.answers.fr_processed_1, 'yes');
  assert.equal(restored.input.texts.fr_cn_code, '1902 30 10');
  assert.equal(restored.flows.sg?.view, 'traits');
  assert.equal(restored.flows.fr?.view, 'result');
  // 다른 제품의 초안은 제품코드로 따로 불러오므로 섞이지 않는다(저장 모듈이 제품코드로 조회).
});

test('구성품 순서가 바뀌어도 이름(하나뿐)으로 같은 구성품에 답을 돌린다', () => {
  const before = two_unknown();
  const input = apply_choice(apply_choice(empty_input, 'animal_0', 'no'), 'animal_1', 'yes');
  const draft = encode_draft(before, 'sg', input, { reached: 'traits', view: 'traits', current: 'animal_1', index: 1 });
  const after = fixture([{ name: '깨 고명', animal: null }, { name: '쌀떡', animal: null }], 'two', '시험 제품');
  const restored = restore_drafts(after, [row('sg', draft)]);
  assert.deepEqual(restored.input.answers, { animal_0: 'yes', animal_1: 'no' });
  assert.equal(restored.flows.sg?.current, 'animal_0');
});

test('동명 구성품(ID 없음)은 그 답만 저장·복원하지 않고 재확인으로 센다. 나머지는 정상 복원', () => {
  const product = fixture([{ name: '고명', animal: null }, { name: '고명', animal: null }, { name: '소스', animal: null }], 'dup');
  assert.deepEqual(part_refs(product), [null, null, 'name:소스']);
  const input = apply_choice(apply_choice(apply_choice(empty_input, 'animal_0', 'yes'), 'animal_1', 'no'), 'animal_2', 'no');
  const draft = encode_draft(product, 'sg', input, { reached: 'traits', view: 'traits', current: 'animal_2', index: 2 });
  assert.equal(draft.skipped, 2);
  const restored = restore_drafts(product, [row('sg', draft)]);
  assert.deepEqual(restored.input.answers, { animal_2: 'no' });
  assert.deepEqual(restored.recheck.sg, { changed: 0, unmatched: 2 });
  // 다시 확인할 답이 있으면 ②의 첫 미답 질문(구별할 수 없어 비운 첫 고명)을 연다(2026-12-04 보완).
  assert.equal(restored.flows.sg?.view, 'traits');
  assert.equal(restored.flows.sg?.current, 'animal_0');
});

test('구성품 ID(PR #23 계약)가 있으면 동명 구성품의 순서가 바뀌어도 ID로 정확히 복원한다', () => {
  const before = fixture([{ name: '고명', animal: null, id: 'c-1' }, { name: '고명', animal: null, id: 'c-2' }], 'dup-id');
  assert.deepEqual(part_refs(before), ['id:c-1', 'id:c-2']);
  // #23부터 질문 ID는 구성품 ID(animal_<ID>)다. 화면이 만든 ID(parts[].question_id)로 답한다.
  assert.deepEqual(before.parts.map((part) => part.question_id), ['animal_c-1', 'animal_c-2']);
  const input = apply_choice(apply_choice(empty_input, before.parts[0].question_id, 'yes'), before.parts[1].question_id, 'no');
  const draft = encode_draft(before, 'sg', input, start_flow);
  const after = fixture([{ name: '고명', animal: null, id: 'c-2' }, { name: '고명', animal: null, id: 'c-1' }], 'dup-id');
  const restored = restore_drafts(after, [row('sg', draft)]);
  assert.deepEqual(restored.input.answers, { 'animal_c-1': 'yes', 'animal_c-2': 'no' });
  assert.deepEqual(after.parts.map((part) => part.label.split(' (')[0]), ['고명 1번', '고명 2번'], '표시 번호는 지금 순서(c-2가 1번)');
  assert.equal(restored.recheck.sg, undefined);
  // ID로 구성품 칸을 찾는다(같은 이름이라도 다른 구성품의 확인값을 쓰지 않는다).
  const confirmed = fixture([{ name: '고명', animal: null, id: 'c-1' }, { name: '고명', animal: '없음', id: 'c-2' }], 'dup-id');
  assert.equal(confirmed.parts[0].animal, undefined);
  assert.equal(confirmed.parts[1].animal, 'no');
});

test('복원 때 지금 제품 관리 확인값으로 의존 답을 다시 적용한다(육류·유지·소량 답을 되살리지 않음)', () => {
  const product = tteokbokki();
  let input = apply_choice(empty_input, 'animal_1', 'yes');
  input = apply_choice(input, 'sg_meat_fat_1', 'yes');
  input = apply_choice(input, 'sg_small_amount', 'yes');
  const draft = encode_draft(product, 'sg', input, { reached: 'result', view: 'result', current: 'sg_small_amount', index: 2 });
  // 이후 제품 관리에서 고명의 동물성 원료가 ‘없음’으로 확인됐다.
  const now = fixture([{ name: '조랭이떡', animal: '없음' }, { name: '대파 참깨 고명', animal: '없음' }, { name: '사과 고추 소스', animal: '없음' }]);
  const restored = restore_drafts(now, [row('sg', draft)]);
  assert.deepEqual(restored.input.answers, {});
  // 제품 관리 값이 그대로면 답이 그대로 돌아온다.
  assert.deepEqual(restore_drafts(product, [row('sg', draft)]).input.answers, { animal_1: 'yes', sg_meat_fat_1: 'yes', sg_small_amount: 'yes' });
});

test('육류·유지 답을 바꿔 소량 답이 비워진 상태로 저장하면, 이전 초안의 소량 답이 되살아나지 않는다', () => {
  const product = tteokbokki();
  let input = apply_choice(apply_choice(apply_choice(empty_input, 'animal_1', 'yes'), 'sg_meat_fat_1', 'yes'), 'sg_small_amount', 'yes');
  const old = encode_draft(product, 'sg', input, start_flow);
  input = apply_choice(input, 'sg_meat_fat_1', 'no');
  assert.equal(input.answers.sg_small_amount, undefined);
  const latest = encode_draft(product, 'sg', input, start_flow);
  assert.ok(!latest.answers.some((item) => item.q === 'sg_small_amount'));
  // 초안은 국가마다 한 행이라 최신 저장이 이전 값을 대체한다. 복원은 최신 행만 본다.
  assert.equal(restore_drafts(product, [row('sg', latest)]).input.answers.sg_small_amount, undefined);
  assert.equal(restore_drafts(product, [row('sg', old)]).input.answers.sg_small_amount, 'yes');
});

test('형식이 다른 초안은 쓰지 않고, 첫 화면 그대로인 초안은 이어서 검토로 안내하지 않는다', () => {
  const product = tteokbokki();
  const restored = restore_drafts(product, [row('sg', { v: 9 }), row('fr', encode_draft(product, 'fr', empty_input, start_flow))]);
  assert.equal(restored.flows.sg, undefined);
  assert.ok(restored.flows.fr);
  assert.equal(restored.resumed.fr, undefined);
});

test('새 검토 시작: 지금 국가의 답만 비우고, 다른 국가가 진행 중이면 공통 답은 남긴다', () => {
  const input = { answers: { animal_1: 'yes', sg_meat_fat_1: 'no', fr_processed_1: 'yes' }, texts: { fr_cn_code: '19023010' } } as any;
  assert.deepEqual(restart_country(input, 'sg', true), { answers: { animal_1: 'yes', fr_processed_1: 'yes' }, texts: { fr_cn_code: '19023010' } });
  assert.deepEqual(restart_country(input, 'sg', false), { answers: { fr_processed_1: 'yes' }, texts: { fr_cn_code: '19023010' } });
});

// 자동 저장 대기열
const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));
function deferred<T>() {
  let resolve!: (value: T) => void; let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

test('빠른 답 변경: 보내는 중에 바뀐 값은 응답 뒤 마지막 값만 이어서 보낸다(요청은 하나씩)', async () => {
  const saver = create_draft_saver<number>({ choice_delay: 0, text_delay: 30 });
  const sent: number[] = [];
  const pending: ReturnType<typeof deferred<{ updated_at: string }>>[] = [];
  const write = (value: number) => { sent.push(value); const d = deferred<{ updated_at: string }>(); pending.push(d); return d.promise; };
  saver.schedule('p:sg', write, 1, 'choice');
  await tick();
  assert.deepEqual(sent, [1]);
  saver.schedule('p:sg', write, 2, 'choice');
  saver.schedule('p:sg', write, 3, 'choice');
  await tick();
  assert.deepEqual(sent, [1], '보내는 중에는 다음 요청을 보내지 않는다');
  pending[0].resolve({ updated_at: 't1' });
  await tick(); await tick();
  assert.deepEqual(sent, [1, 3], '중간 값 2는 건너뛰고 마지막 값 3을 보낸다');
  pending[1].resolve({ updated_at: 't2' });
  await tick();
  assert.deepEqual(saver.state('p:sg'), { status: 'saved', saved_at: 't2' });
});

test('글자 입력은 모아서 보내고, 제품·국가 전환(flush)은 바로 보낸다. 초안 키마다 따로', async () => {
  const saver = create_draft_saver<string>({ choice_delay: 0, text_delay: 40 });
  const sent: string[] = [];
  const write = (key: string) => async (value: string) => { sent.push(`${key}=${value}`); return { updated_at: 'now' }; };
  saver.schedule('a:fr', write('a:fr'), '1', 'text');
  saver.schedule('a:fr', write('a:fr'), '19', 'text');
  saver.schedule('a:fr', write('a:fr'), '1902', 'text');
  saver.schedule('b:sg', write('b:sg'), 'x', 'choice');
  await tick(10);
  assert.deepEqual(sent, ['b:sg=x']);
  saver.schedule('a:fr', write('a:fr'), '19023010', 'text');
  saver.flush('a:fr');
  await tick();
  assert.deepEqual(sent, ['b:sg=x', 'a:fr=19023010']);
  await tick(60);
  assert.deepEqual(sent, ['b:sg=x', 'a:fr=19023010'], '타이머가 끝나도 같은 값을 다시 보내지 않는다');
});

test('저장 실패: 마지막 값을 들고 실패 상태로 멈추고, 다시 시도하면 그 값을 보낸다', async () => {
  const saver = create_draft_saver<number>();
  let fail = true;
  const sent: number[] = [];
  const write = async (value: number) => { sent.push(value); if (fail) throw new Error('network'); return { updated_at: 'ok' }; };
  saver.schedule('p:sg', write, 7, 'choice');
  await tick(); await tick();
  assert.equal(saver.state('p:sg').status, 'failed');
  fail = false;
  saver.retry('p:sg');
  await tick(); await tick();
  assert.deepEqual(sent, [7, 7]);
  assert.equal(saver.state('p:sg').status, 'saved');
});

test('dispose(화면에서 떨어짐·계정 전환): 모아 두던 값은 한 번 보내고(계정이 바뀌었으면 저장 모듈·DB가 거절), 늦게 온 응답은 반영하지 않는다', async () => {
  const saver = create_draft_saver<number>({ text_delay: 20 });
  const d = deferred<{ updated_at: string }>();
  const sent: number[] = [];
  saver.schedule('p:sg', (value) => { sent.push(value); return d.promise; }, 1, 'choice');
  await tick();
  saver.schedule('q:sg', async (value) => { sent.push(value); return { updated_at: 'x' }; }, 2, 'text');
  saver.dispose();
  d.resolve({ updated_at: 'late' });
  await tick(40);
  assert.deepEqual(sent, [1, 2], '모아 두던 글자 입력(2)은 타이머를 기다리지 않고 한 번 보낸다');
  assert.equal(saver.state('p:sg').status, 'idle');
  assert.equal(saver.state('q:sg').status, 'idle');
  // 계정이 바뀌었다는 오류는 실패로 표시하지 않는다.
  const other = create_draft_saver<number>();
  other.schedule('p:sg', async () => { throw new AccountChangedError(); }, 1, 'choice');
  await tick(); await tick();
  assert.notEqual(other.state('p:sg').status, 'failed');
});

test('settle: 그 제품의 대기·전송이 끝난 뒤에 풀린다(다시 만든 화면이 저장 전 초안을 불러오지 않게)', async () => {
  const saver = create_draft_saver<number>({ text_delay: 30 });
  const d = deferred<{ updated_at: string }>();
  saver.schedule('p:sg', () => d.promise, 1, 'choice');
  saver.schedule('p:fr', async () => ({ updated_at: 'x' }), 2, 'text');
  saver.schedule('q:sg', () => new Promise(() => {}), 3, 'choice');
  let done = false;
  void saver.settle('p:').then(() => { done = true; });
  await tick(50);
  assert.equal(done, false, '보내는 중이면 기다린다');
  d.resolve({ updated_at: 'y' });
  await tick(); await tick();
  assert.equal(done, true, '다른 제품(q)의 전송은 기다리지 않는다');
  let empty = false;
  await saver.settle('none:').then(() => { empty = true; });
  assert.equal(empty, true);
});

test('unsent: 저장에 실패한 마지막 값만 돌려준다(다시 만든 화면이 DB의 예전 값 대신 쓴다)', async () => {
  const saver = create_draft_saver<string>();
  let fail = true;
  saver.schedule('p:sg', async () => { if (fail) throw new Error('down'); return { updated_at: 'ok' }; }, 'restart', 'choice');
  assert.equal(saver.unsent('p:sg'), undefined, '보내기 전·보내는 중에는 없음');
  await tick(); await tick();
  assert.equal(saver.unsent('p:sg'), 'restart');
  fail = false;
  saver.retry('p:sg');
  await tick(); await tick();
  assert.equal(saver.unsent('p:sg'), undefined, '다시 시도해 저장되면 없음');
});

test('exit(새로고침·탭 닫기): 모으던 값·보내던 값을 keepalive로 넘기고, 저장 성공을 확인하지 못한 초안은 모두 at_risk로 알린다. 두 번 넘기지 않는다', async () => {
  const saver = create_draft_saver<string>({ text_delay: 800 });
  const handed: string[] = [];
  const unload = (ok: boolean) => (value: string) => { handed.push(value); return ok; };
  const hang = () => new Promise<{ updated_at: string }>(() => {});
  saver.schedule('fr:text', hang, '제20조 CN 목록 대', 'text', unload(true));
  saver.schedule('fr:text', hang, '제20조 CN 목록 대조', 'text', unload(true));
  saver.schedule('sg:flight', hang, 'sending', 'choice', unload(true));
  await tick();
  saver.schedule('big:fr', hang, 'too large', 'text', unload(false));
  saver.schedule('down:sg', async () => { throw new Error('offline'); }, 'failed', 'choice', unload(true));
  await tick(); await tick();
  assert.equal(saver.state('down:sg').status, 'failed');
  const first = saver.exit();
  assert.deepEqual(handed.sort(), ['failed', 'sending', 'too large', '제20조 CN 목록 대조'].sort(), '마지막 글자까지 넘긴다');
  assert.equal(first.at_risk, 4, '넘긴 값도 성공을 확인할 수 없으므로 네 초안 모두(2026-12-04 보완)');
  const second = saver.exit();
  assert.equal(handed.length, 5, 'pagehide·beforeunload가 둘 다 와도 넘긴 값은 다시 넘기지 않는다(넘기지 못한 값만 다시 시도)');
  assert.equal(second.at_risk, 4);
});

test('save_draft_on_exit: 이 사용자로 확인한 토큰과 작성 계정(owner_id)으로 keepalive 요청을 보내고, 확인한 토큰이 없으면 보내지 않는다', async () => {
  const requests: any[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (url: string, init: any) => { requests.push({ url, init }); return new Response(null, { status: 201 }); }) as any;
  try {
    let session: any = { user: { id: 'user-a' }, access_token: 'token-a' };
    const client: any = { auth: { getSession: async () => ({ data: { session } }) }, from: () => { throw new Error('not used'); } };
    const store = supabase_review_store(client, 'user-a', { url: 'http://db.test', key: 'publishable' });
    const draft = encode_draft(tteokbokki(), 'fr', apply_text(empty_input, 'fr_cn_basis', '대조 근거'));
    assert.equal(store.save_draft_on_exit('demo-tteokbokki', 'fr', draft), false, '아직 세션을 확인하지 않았으면 보내지 않는다');
    await store.list_results().catch(() => {});
    assert.equal(store.save_draft_on_exit('demo-tteokbokki', 'fr', draft), true);
    const sent = requests.at(-1);
    assert.equal(sent.init.keepalive, true);
    assert.equal(sent.init.headers.Authorization, 'Bearer token-a');
    assert.equal(JSON.parse(sent.init.body).owner_id, 'user-a');
    assert.match(sent.url, /regulation_review_drafts\?on_conflict=owner_id,product_code,country_code$/);
    session = { user: { id: 'user-b' }, access_token: 'token-b' };
    await store.list_results().catch(() => {});
    assert.equal(store.save_draft_on_exit('demo-tteokbokki', 'fr', draft), false, '세션이 다른 사용자로 바뀌면 토큰을 버리고 보내지 않는다');
    assert.equal(requests.length, 1);
  } finally {
    globalThis.fetch = original;
  }
});

test('save_draft_on_exit 본문 한도: 최종 JSON 전체의 UTF-8 바이트로 잰다(한글 3바이트). 60,000바이트까지 보내고 60,001바이트부터 fetch 전에 false', async () => {
  const requests: any[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (url: string, init: any) => { requests.push({ url, init }); return new Response(null, { status: 201 }); }) as any;
  try {
    const session = { user: { id: 'user-a' }, access_token: 'token-a' };
    const client: any = { auth: { getSession: async () => ({ data: { session } }) }, from: () => { throw new Error('not used'); } };
    const store = supabase_review_store(client, 'user-a', { url: 'http://db.test', key: 'publishable' });
    await store.list_results().catch(() => {}); // 세션 확인을 먼저 마쳐 크기 검사까지 도달하게 한다
    const product_code = 'demo-tteokbokki';
    const bytes = (text: string) => new TextEncoder().encode(text).byteLength;
    const draft_of = (text: string) => encode_draft(tteokbokki(), 'fr', apply_text(empty_input, 'fr_cn_basis', text));
    // 저장 모듈이 fetch에 넘기는 최종 본문과 같은 모양(owner_id·제품코드·국가·초안·판본 포함)
    const body_of = (text: string) => JSON.stringify({ owner_id: 'user-a', product_code, country_code: 'FR', draft: draft_of(text), draft_version: 2 });
    // 한글(3바이트) k자 + 영문(1바이트)으로 최종 본문을 target 바이트에 정확히 맞춘다
    const text_for = (target: number, hangul: number) => {
      const base = bytes(body_of('가'.repeat(hangul)));
      assert.ok(base <= target, '한글만으로 이미 목표를 넘으면 안 된다');
      return '가'.repeat(hangul) + 'a'.repeat(target - base);
    };

    // 1) 한글이 들어가도 한도 이내면 보낸다(keepalive 한 번)
    const small = '제20조 CN 목록 대조 근거: 돼지고기 함량 확인';
    assert.ok(bytes(body_of(small)) > body_of(small).length, '한글이 들어가 바이트 수가 글자 수보다 크다');
    assert.equal(store.save_draft_on_exit(product_code, 'fr', draft_of(small)), true);
    assert.equal(requests.length, 1);
    assert.equal(requests[0].init.keepalive, true);
    assert.equal(requests[0].init.body, body_of(small), '시험이 잰 본문이 실제로 보낸 본문과 같다');

    // 2) 글자 수는 60,000 미만이지만 UTF-8로는 60,000바이트를 넘는 한글 본문: 보내지 않는다(수정 전 코드는 여기서 보냈다)
    const korean = text_for(72_269, 23_900);
    const korean_body = body_of(korean);
    assert.ok(korean_body.length < 60_000, `글자 수 ${korean_body.length}`);
    assert.equal(bytes(korean_body), 72_269);
    assert.equal(store.save_draft_on_exit(product_code, 'fr', draft_of(korean)), false);
    assert.equal(requests.length, 1, '한도를 넘으면 fetch를 호출하지 않는다(추가 0건)');

    // 3) 경계값: 최종 JSON 정확히 60,000바이트는 보내고, 60,001바이트는 보내지 않는다(둘 다 한글 포함, 글자 수는 60,000 미만)
    const at_limit = text_for(60_000, 19_000);
    assert.equal(bytes(body_of(at_limit)), 60_000);
    assert.ok(body_of(at_limit).length < 60_000);
    assert.equal(store.save_draft_on_exit(product_code, 'fr', draft_of(at_limit)), true);
    assert.equal(requests.length, 2);
    assert.equal(requests[1].init.body, body_of(at_limit));
    assert.equal(bytes(requests[1].init.body), 60_000, '실제로 보낸 본문이 60,000바이트');

    const over_limit = text_for(60_001, 19_000);
    assert.equal(bytes(body_of(over_limit)), 60_001);
    assert.ok(body_of(over_limit).length < 60_000);
    assert.equal(store.save_draft_on_exit(product_code, 'fr', draft_of(over_limit)), false);
    assert.equal(requests.length, 2, '60,001바이트는 fetch 0건');
  } finally {
    globalThis.fetch = original;
  }
});

// 저장 모듈(가짜 Supabase 클라이언트)
function fake_client(state: { session_user: string | null; rows: any[]; fail_insert_once?: boolean }) {
  const calls: any[] = [];
  const query = (table: string) => {
    const q: any = { table, filters: [] as any[], op: 'select' };
    const run = async () => {
      calls.push({ table, op: q.op, filters: q.filters, payload: q.payload });
      if (q.op === 'insert') {
        if (state.fail_insert_once) { state.fail_insert_once = false; state.rows.push({ ...q.payload, id: 'r1', saved_at: '2026-12-04T03:00:00Z' }); return { data: null, error: { message: 'network' } }; }
        if (state.rows.some((item) => item.request_id === q.payload.request_id)) return { data: null, error: { code: '23505' } };
        const saved = { ...q.payload, id: `r${state.rows.length + 1}`, saved_at: '2026-12-04T03:00:00Z' };
        state.rows.push(saved);
        return { data: saved, error: null };
      }
      if (q.op === 'upsert') return { data: { updated_at: '2026-12-04T04:00:00Z' }, error: null };
      const found = state.rows.filter((item) => q.filters.every(([key, value]: any) => item[key] === value));
      return { data: q.single ? found[0] ?? null : found, error: q.single === 'single' && !found[0] ? { message: 'none' } : null };
    };
    Object.assign(q, {
      select: () => q, eq: (key: string, value: unknown) => { q.filters.push([key, value]); return q; }, order: () => q, limit: () => q,
      insert: (payload: any) => { q.op = 'insert'; q.payload = payload; return q; },
      upsert: (payload: any, options: any) => { q.op = 'upsert'; q.payload = { ...payload, options }; return q; },
      single: () => { q.single = 'single'; return run(); }, maybeSingle: () => { q.single = 'maybe'; return run(); },
      then: (resolve: any, reject: any) => run().then(resolve, reject),
    });
    return q;
  };
  const client: any = {
    auth: { getSession: async () => ({ data: { session: state.session_user ? { user: { id: state.session_user }, access_token: `token-${state.session_user}` } : null } }) },
    from: query,
  };
  return { client, calls };
}

test('검토 결과 저장: 같은 요청 ID 재시도는 한 건, 작성 계정(owner_id)을 함께 보내고 저장 시각은 보내지 않는다', async () => {
  const state = { session_user: 'user-a', rows: [] as any[], fail_insert_once: true };
  const { client, calls } = fake_client(state);
  const store = supabase_review_store(client, 'user-a');
  const snapshot = build_snapshot(sg, tteokbokki(), {}, {});
  await assert.rejects(store.save_result('req-1', snapshot));
  // 첫 전송은 저장됐지만 응답을 못 받았다 → 같은 요청 ID로 다시 시도하면 이미 저장된 행을 돌려준다.
  const saved = await store.save_result('req-1', snapshot);
  assert.equal(state.rows.length, 1);
  assert.equal(saved.id, 'r1');
  assert.equal(saved.country, 'sg');
  const inserts = calls.filter((call) => call.op === 'insert');
  assert.ok(inserts.every((call) => call.payload.owner_id === 'user-a' && !('saved_at' in call.payload)));
  assert.equal(inserts[0].payload.country_code, 'SG');
  assert.equal(inserts[0].payload.pending_count, snapshot.pending_count);
  // 새 요청 ID는 새 이력
  await store.save_result('req-2', snapshot);
  assert.equal(state.rows.length, 2);
});

test('저장 모듈: 지금 세션의 사용자가 다르면 요청하지 않는다(계정 전환·로그아웃)', async () => {
  const state = { session_user: 'user-b', rows: [] as any[] };
  const { client, calls } = fake_client(state);
  const store = supabase_review_store(client, 'user-a');
  await assert.rejects(store.load_drafts('demo-tteokbokki'), AccountChangedError);
  await assert.rejects(store.save_draft('demo-tteokbokki', 'sg', encode_draft(tteokbokki(), 'sg', empty_input)), AccountChangedError);
  await assert.rejects(store.list_results(), AccountChangedError);
  state.session_user = null;
  await assert.rejects(store.get_result('r1'), AccountChangedError);
  assert.equal(calls.length, 0);
  // 같은 사용자: 초안은 작성 계정·제품코드·대문자 국가 코드로 upsert한다.
  state.session_user = 'user-a';
  await store.save_draft('demo-tteokbokki', 'fr', encode_draft(tteokbokki(), 'fr', empty_input));
  assert.equal(calls[0].payload.country_code, 'FR');
  assert.equal(calls[0].payload.product_code, 'demo-tteokbokki');
  assert.equal(calls[0].payload.owner_id, 'user-a');
  assert.equal(calls[0].payload.options.onConflict, 'owner_id,product_code,country_code');
});

test('검토 결과 스냅샷: 필터와 무관하게 전체 행, 판정 대기 건수·공식/시연 표시·출처 확인일을 담고 이후 변경에 영향받지 않는다', () => {
  const product = tteokbokki();
  const answers = { animal_1: 'yes', sg_meat_fat_1: 'unknown' } as any;
  const snapshot = build_snapshot(sg, product, answers, {}, (question) => `화면 제목 · ${question.label}`);
  const rows = snapshot.groups.flatMap((group) => group.rows);
  assert.ok(rows.length >= 9);
  assert.equal(snapshot.pending_count, rows.filter((item) => row_matches(item, '판정 대기')).length);
  assert.ok(snapshot.pending_count > 0);
  const sfa = rows.find((item) => item.id === 'sfa_meat_fat')!;
  assert.equal(sfa.official, true);
  assert.equal(snapshot.official_label, 'SFA 공식 규칙');
  assert.ok(rows.every((item) => /^\d{4}-\d{2}-\d{2}$/.test(item.source.checked_on)));
  assert.ok(snapshot.answers.some((item) => item.question === '화면 제목 · 대파 참깨 고명의 원재료' && item.answer === '동물성 원료가 있어요'));
  assert.ok(snapshot.tasks.length > 0);
  // 저장용 값만: 제품 API 응답 전체(영양·라벨 등)는 없다.
  const json = JSON.stringify(snapshot);
  assert.ok(!json.includes('nutrition') && !json.includes('label_texts'));
  const saved = JSON.parse(json);
  // 나중에 제품·답이 바뀌어 새로 계산해도 저장한 값은 그대로다.
  const later = build_snapshot(sg, fixture([{ name: '조랭이떡', animal: '없음' }], 'demo-tteokbokki', '이름 바뀐 떡볶이'), {}, {});
  assert.notDeepEqual(later.product.name, saved.product.name);
  assert.equal(saved.product.name, '테스트 떡볶이');
  // 프랑스: EU 공식 규칙 표시
  const fr_snapshot = build_snapshot(fr, product, answers, {});
  assert.equal(fr_snapshot.official_label, 'EU 공식 규칙');
  assert.equal(fr_snapshot.country.code, 'fr');
});
