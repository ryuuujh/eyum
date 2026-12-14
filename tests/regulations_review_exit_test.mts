// 마지막 입력과 이탈: 실제 저장 대기열(create_draft_saver) + 저장 모듈(supabase_review_store) + 초안 인코딩·복원으로 재현한다.
// node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_review_exit_test.mts
// 가짜 Supabase 클라이언트는 초안 upsert를 붙잡아 두었다가(진행 중 요청) 풀 수 있고, 행은 제품·국가별로 마지막 값을 둔다.
// 같은 입력으로 수정 전 코드에서도 실행해 실패를 확인했다(작업 기록).
/* eslint-disable @typescript-eslint/no-explicit-any */
import assert from 'node:assert/strict';
import test from 'node:test';
import { read_product } from '../src/features/regulations/screening.ts';
import { apply_text, empty_input } from '../src/features/regulations/review_input.ts';
import { encode_draft, restore_drafts } from '../src/features/regulations/review_draft.ts';
import { create_draft_saver } from '../src/features/regulations/draft_saver.ts';
import { supabase_review_store } from '../src/features/regulations/storage.ts';

const product = read_product({ code: 'demo-tteokbokki', name_ko: '시험 떡볶이', components: [{ name: '떡', amount: 1, unit: 'g', quantity: 1 }],
  fields: [{ key: 'export.hs6', value: null, raw: null, status: 'missing', status_label: '미확인', usable: false, wait_label: null }] } as any);
const fr_flow = { reached: 'result', view: 'result', current: null, index: 0 } as const;
const draft_of = (text: string) => encode_draft(product, 'fr', apply_text(empty_input, 'fr_cn_basis', text), fr_flow);
const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

// hold: true면 다음 upsert부터 붙잡는다(release로 차례로 푼다).
function fake_db() {
  const rows = new Map<string, any>();
  const sent: string[] = [];
  const held: (() => void)[] = [];
  let hold = false;
  const reads = { count: 0 };
  const client: any = {
    auth: { getSession: async () => ({ data: { session: { user: { id: 'user-a' }, access_token: 'token-a' } } }) },
    from: () => {
      const q: any = {};
      let run: () => Promise<any> = async () => { reads.count += 1; return { data: [...rows.values()], error: null }; };
      Object.assign(q, {
        select: () => q, eq: () => q,
        upsert: (payload: any) => {
          run = () => {
            sent.push(payload.draft.texts.find((t: any) => t.q === 'fr_cn_basis')?.value);
            const write = () => { rows.set(`${payload.product_code}:${payload.country_code}`, { country_code: payload.country_code, draft: payload.draft, updated_at: `t${sent.length}` }); return { data: { updated_at: `t${sent.length}` }, error: null }; };
            if (!hold) return Promise.resolve(write());
            return new Promise((resolve) => held.push(() => resolve(write())));
          };
          return q;
        },
        single: () => run(),
        then: (resolve: any, reject: any) => run().then(resolve, reject),
      });
      return q;
    },
  };
  return { client, rows, sent, held, reads, set_hold: (value: boolean) => { hold = value; } };
}
const restored_text = async (store: ReturnType<typeof supabase_review_store>) =>
  restore_drafts(product, await store.load_drafts('demo-tteokbokki')).input.texts.fr_cn_basis;

test('사례 1: ‘근거 A’ 저장 요청이 진행 중일 때 ‘근거 AB’로 고치고 곧바로 다른 메뉴로 이동하면, 돌아와 이어서 검토할 때 ‘근거 AB’가 복원된다', async () => {
  const db = fake_db();
  const store = supabase_review_store(db.client, 'user-a');
  const key = 'demo-tteokbokki:fr';
  const write = (draft: any) => store.save_draft('demo-tteokbokki', 'fr', draft);
  const saver = create_draft_saver<any>({ text_delay: 30 });
  saver.start();
  db.set_hold(true);
  saver.schedule(key, write, draft_of('근거 A'), 'text');
  await tick(50);
  assert.equal(saver.state(key).status, 'saving', '‘근거 A’ 전송 중');
  saver.schedule(key, write, draft_of('근거 AB'), 'text');
  // 다른 메뉴로 이동: 규제 화면이 떨어지며 flush(제품·국가 정리) → dispose(계정 대기열 정리)
  saver.flush(key);
  saver.dispose();
  db.set_hold(false);
  db.held.shift()!();   // 정상 네트워크: 진행 중이던 ‘근거 A’ 응답 도착
  // 규제 탭으로 돌아옴: 새 대기열이 settle 뒤 DB에서 불러온다.
  const again = create_draft_saver<any>();
  again.start();
  await again.settle('demo-tteokbokki:');
  assert.deepEqual(db.sent, ['근거 A', '근거 AB'], '‘근거 A’ 응답 뒤 마지막 입력을 보낸다(순서 유지)');
  assert.equal(await restored_text(store), '근거 AB');
});

test('DB에 ‘근거 A’, 최신 입력 ‘근거 AB’가 이미 전송 중(추가 입력 없음)일 때 다른 메뉴로 갔다가 응답 전에 돌아오면, 응답 전에는 초안을 조회하지 않고 응답 뒤 ‘근거 AB’를 복원한다. AB는 한 번만 보낸다', async () => {
  const db = fake_db();
  const store = supabase_review_store(db.client, 'user-a');
  const key = 'demo-tteokbokki:fr';
  const write = (draft: any) => store.save_draft('demo-tteokbokki', 'fr', draft);
  await write(draft_of('근거 A'));   // DB에 ‘근거 A’
  const saver = create_draft_saver<any>({ text_delay: 10 });
  saver.start();
  db.set_hold(true);
  saver.schedule(key, write, draft_of('근거 AB'), 'text');
  await tick(30);
  assert.equal(saver.state(key).status, 'saving', '‘근거 AB’ 전송 중, 대기값 없음');
  // 다른 메뉴로 이동(flush → dispose)
  saver.flush(key);
  saver.dispose();
  // 응답을 보류한 채 규제 탭 재진입: 화면처럼 settle 뒤에 초안을 조회한다.
  const reads_before = db.reads.count;
  const again = create_draft_saver<any>();
  again.start();
  let text: string | undefined;
  const loading = again.settle('demo-tteokbokki:').then(() => restored_text(store)).then((value) => { text = value; });
  await tick(30);
  assert.equal(db.reads.count, reads_before, '응답 전에는 초안 조회를 시작하지 않는다');
  assert.equal(text, undefined);
  db.held.shift()!();   // ‘근거 AB’ 응답 도착
  await loading;
  assert.equal(db.reads.count, reads_before + 1);
  assert.equal(text, '근거 AB');
  assert.deepEqual(db.sent, ['근거 A', '근거 AB'], 'AB는 기존 요청 한 번으로 끝난다(중복 전송 없음)');
});

test('사례 1 보조: 보내는 중이 아니면 dispose가 모아 두던 마지막 입력을 바로 보낸다', async () => {
  const db = fake_db();
  const store = supabase_review_store(db.client, 'user-a');
  const saver = create_draft_saver<any>({ text_delay: 800 });
  saver.start();
  saver.schedule('demo-tteokbokki:fr', (draft) => store.save_draft('demo-tteokbokki', 'fr', draft), draft_of('근거 AB'), 'text');
  saver.dispose();
  const again = create_draft_saver<any>();
  await again.settle('demo-tteokbokki:');
  assert.equal(await restored_text(store), '근거 AB');
});

test('사례 2: 마지막 입력 직후 네트워크가 끊겨 실패 응답을 받기 전에 새로고침하면, 종료 요청을 넘겼더라도 미저장 경고(at_risk)를 띄운다', async () => {
  const db = fake_db();
  const store = supabase_review_store(db.client, 'user-a');
  await store.load_drafts('demo-tteokbokki');   // 이 사용자로 세션 확인(종료 요청 토큰)
  const saver = create_draft_saver<any>({ text_delay: 30 });
  saver.start();
  const handed: string[] = [];
  const unload = (draft: any) => { handed.push(draft.texts[0]?.value); return true; };
  db.set_hold(true);   // 끊긴 네트워크: 응답이 오지 않는다
  saver.schedule('demo-tteokbokki:fr', (draft) => store.save_draft('demo-tteokbokki', 'fr', draft), draft_of('근거 AB'), 'text', unload);
  await tick(50);
  assert.equal(saver.state('demo-tteokbokki:fr').status, 'saving', '아직 실패를 감지하지 못함');
  const exit = saver.exit();   // beforeunload
  assert.deepEqual(handed, ['근거 AB'], '종료 요청(keepalive)으로는 넘긴다');
  assert.equal(exit.at_risk, 1, '최신 입력의 저장 성공이 확인되지 않았으므로 경고');
  // 글자를 모으는 중(800ms 이내)에 새로고침해도 마찬가지
  const typing = create_draft_saver<any>({ text_delay: 800 });
  typing.schedule('demo-tteokbokki:fr', async () => ({ updated_at: 'x' }), draft_of('근거 ABC'), 'text', () => true);
  assert.equal(typing.exit().at_risk, 1);
});

test('사례 2 대조: 최신 입력의 저장이 정상적으로 끝났으면 경고하지 않고 종료 요청도 보내지 않는다', async () => {
  const db = fake_db();
  const store = supabase_review_store(db.client, 'user-a');
  const saver = create_draft_saver<any>({ text_delay: 10 });
  saver.start();
  const handed: unknown[] = [];
  saver.schedule('demo-tteokbokki:fr', (draft) => store.save_draft('demo-tteokbokki', 'fr', draft), draft_of('근거 AB'), 'text', (draft) => { handed.push(draft); return true; });
  await tick(40);
  assert.equal(saver.state('demo-tteokbokki:fr').status, 'saved');
  assert.equal(saver.exit().at_risk, 0);
  assert.equal(handed.length, 0);
});
