// 계정 전환 중 저장: 작성을 시작한 계정(A)과 실제 쓰기를 인증한 계정이 같을 때만 저장되는지.
// node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_review_account_switch_test.mts
// 가짜 Supabase 클라이언트: SDK처럼 실제 요청 때 현재 세션의 토큰을 다시 읽고, 가짜 DB는 마이그레이션 트리거와 같은 규칙을 쓴다
// (owner_id를 보내면 토큰 사용자와 같아야 저장, 보내지 않으면 수정 전 트리거처럼 토큰 사용자 소유로 저장).
// 실제 DB 규칙은 PGlite에서 마이그레이션 원본으로 따로 확인한다(작업 기록). 같은 입력으로 수정 전 코드에서도 실행해 실패를 확인했다.
/* eslint-disable @typescript-eslint/no-explicit-any */
import assert from 'node:assert/strict';
import test from 'node:test';
import { read_product } from '../src/features/regulations/screening.ts';
import { apply_text, empty_input } from '../src/features/regulations/review_input.ts';
import { encode_draft } from '../src/features/regulations/review_draft.ts';
import { create_draft_saver } from '../src/features/regulations/draft_saver.ts';
import { AccountChangedError, supabase_review_store } from '../src/features/regulations/storage.ts';
import { build_snapshot } from '../src/features/regulations/review_snapshot.ts';

const sg = { code: 'sg', name: '싱가포르' } as const;
const product = () => read_product({ code: 'demo-tteokbokki', name_ko: '테스트 떡볶이', components: [{ name: '떡', amount: 1, unit: 'g', quantity: 1 }],
  fields: [{ key: 'export.hs6', value: null, raw: null, status: 'missing', status_label: '미확인', usable: false, wait_label: null }] } as any);
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

// switch_after: getSession을 n번 부른 뒤 세션을 B로 바꾼다(A 확인 직후, 실제 전송 전 전환).
function fake(start: 'a' | 'b', switch_after = Infinity) {
  const db = { drafts: [] as any[], results: [] as any[] };
  let user = start;
  let checks = 0;
  const write = (table: 'drafts' | 'results', payload: any) => {
    const token_user = user;   // SDK는 전송할 때 지금 세션을 읽는다
    if ('owner_id' in payload && payload.owner_id !== `user-${token_user}`) return { data: null, error: { code: '42501', message: 'owner mismatch' } };
    const row = { ...payload, owner_id: `user-${token_user}`, id: `r${db[table].length + 1}`, updated_at: 't', saved_at: 't' };
    db[table].push(row);
    return { data: row, error: null };
  };
  const query = (name: string) => {
    const table = name === 'regulation_review_drafts' ? 'drafts' : 'results';
    const q: any = {};
    let op: () => any = () => ({ data: [], error: null });
    Object.assign(q, {
      upsert: (payload: any) => { op = () => write(table, payload); return q; },
      insert: (payload: any) => { op = () => write(table, payload); return q; },
      select: () => q, eq: () => q, order: () => q, limit: () => q,
      single: async () => op(), maybeSingle: async () => op(),
      then: (resolve: any, reject: any) => Promise.resolve(op()).then(resolve, reject),
    });
    return q;
  };
  const client: any = {
    auth: {
      getSession: async () => {
        const session = { user: { id: `user-${user}` }, access_token: `token-${user}` };
        checks += 1;
        if (checks >= switch_after) user = 'b';
        return { data: { session } };
      },
    },
    from: query,
  };
  return { client, db };
}
const a_text = 'A가 입력한 CN 대조 근거';
const a_draft = () => encode_draft(product(), 'fr', apply_text(empty_input, 'fr_cn_basis', a_text));
const has_a = (rows: any[]) => rows.filter((row) => JSON.stringify(row).includes(a_text) || JSON.stringify(row).includes('A의 결과')).length;

test('저장 전부터 B였음: A의 저장소는 요청하지 않고 성공으로 알리지 않는다', async () => {
  const { client, db } = fake('b');
  const store = supabase_review_store(client, 'user-a');
  await assert.rejects(store.save_draft('demo-tteokbokki', 'fr', a_draft()), AccountChangedError);
  const snapshot = { ...build_snapshot(sg, product(), {}, {}), product: { code: 'demo-tteokbokki', name: 'A의 결과' } };
  await assert.rejects(store.save_result('req-a', snapshot as any), AccountChangedError);
  assert.equal(db.drafts.length + db.results.length, 0);
});

test('A 확인 직후·실제 전송 전에 B로 전환(자동 임시 저장): 화면에 저장됨이 없고 B의 초안에 A의 내용이 0건', async () => {
  const { client, db } = fake('a', 1);
  const store = supabase_review_store(client, 'user-a');
  const saver = create_draft_saver<any>();
  saver.schedule('demo-tteokbokki:fr', (draft) => store.save_draft('demo-tteokbokki', 'fr', draft), a_draft(), 'choice');
  await tick(); await tick(); await tick(); await tick();
  assert.notEqual(saver.state('demo-tteokbokki:fr').status, 'saved', '성공 표시 없음');
  assert.equal(has_a(db.drafts.filter((row) => row.owner_id === 'user-b')), 0, 'B 소유 초안에 A의 내용 없음');
});

test('A 확인 직후·실제 전송 전에 B로 전환(검토 결과 저장): 성공으로 알리지 않고 B의 이력에 A의 결과가 0건', async () => {
  const { client, db } = fake('a', 1);
  const store = supabase_review_store(client, 'user-a');
  const snapshot = { ...build_snapshot(sg, product(), {}, {}), product: { code: 'demo-tteokbokki', name: 'A의 결과' } };
  await assert.rejects(store.save_result('req-a', snapshot as any));
  assert.equal(has_a(db.results.filter((row) => row.owner_id === 'user-b')), 0, 'B 소유 이력에 A의 결과 없음');
});

test('전환 없음: A의 초안·결과는 A 소유로 저장된다', async () => {
  const { client, db } = fake('a');
  const store = supabase_review_store(client, 'user-a');
  await store.save_draft('demo-tteokbokki', 'fr', a_draft());
  const snapshot = { ...build_snapshot(sg, product(), {}, {}), product: { code: 'demo-tteokbokki', name: 'A의 결과' } };
  await store.save_result('req-a', snapshot as any);
  assert.deepEqual([...db.drafts, ...db.results].map((row) => row.owner_id), ['user-a', 'user-a']);
});
