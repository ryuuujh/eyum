import test from 'node:test';
import assert from 'node:assert/strict';
import { local_work_repository } from '../services/work_repository.ts';
import { create_work_store } from '../services/label_storage.ts';
import { supabase_work_repository } from '../services/supabase_work_repository.ts';
import { create_fake_db } from './helpers/fake_supabase.mjs';
import { ctx, demo_product, info } from './helpers/work_fixture.mjs';

const target = { country: 'sg', product_code: info.product_code };

for (const mode of ['local', 'db']) {
  test(`${mode}: 규제 링크로 조회하면 같은 제품의 싱가포르 개별포장 최종 저장본만 열 수 있다`, async () => {
    const db = create_fake_db();
    const entries = new Map();
    const repo = mode === 'db' ? supabase_work_repository(db.client('user-a'), 'user-a')
      : local_work_repository(create_work_store({ getItem: key => entries.get(key) ?? null, setItem: (key, value) => entries.set(key, value) }));

    async function save(country, pack, product_code, state = 'final') {
      const product = demo_product();
      product.source.code = product_code;
      const fixture = ctx(product, country, pack);
      const result = await repo.save(state, { ...info, product_code, reviewer: '검토 담당자' },
        fixture.original, fixture.output(), new Date(), undefined, null);
      assert.equal(result.ok, true);
      return result.work;
    }
    await save('sg', 'unit', 'other');
    await save('fr', 'unit', info.product_code);
    await save('sg', 'outer', info.product_code);
    const a = await save('sg', 'unit', info.product_code);
    const b = await save('sg', 'unit', info.product_code);
    await save('sg', 'unit', info.product_code, 'temp');
    const writes = db.calls.length;
    assert.deepEqual(new Set((await repo.list(target)).map(row => row.id)), new Set([a.id, b.id]));
    assert.deepEqual((await repo.open(a.id)).saved.current, a.saved.current);
    assert.deepEqual(await repo.list({ ...target, product_code: 'empty' }), []);
    assert.equal((await repo.list()).length, 6);
    assert.equal(db.calls.length, writes, '목록 조회와 저장본 열기는 저장 함수를 부르지 않음');
  });
}

test('제품별 최종 라벨 조회는 일반 목록의 최근 200건 밖에 남은 저장본과 다음 쪽도 읽는다', async () => {
  const db = create_fake_db();
  const repo = supabase_work_repository(db.client('user-a'), 'user-a');
  const product = ctx(demo_product());
  const saved = await repo.save('final', { ...info, reviewer: '검토 담당자' }, product.original, product.output(), new Date(), undefined, null);
  assert.equal(saved.ok, true);
  const template = db.label_works[0];
  for (let i = 0; i < 205; i++) {
    db.label_works.push({ ...template, id: db.seq(), saved_at: '2026-12-05T01:00:00Z' });
    db.label_works.push({ ...template, id: db.seq(), product_code: 'other', saved_at: '2026-12-06T01:00:00Z' });
  }
  const rows = await repo.list(target);
  assert.equal((await repo.list()).length, 200);
  assert.deepEqual(new Set(rows.map(row => row.id)), new Set(db.label_works.filter(row => row.product_code === info.product_code).map(row => row.id)));
  assert.equal(rows.length, 206);
});
