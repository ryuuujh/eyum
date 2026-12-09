// node --conditions=react-server --import ./tests/ts_resolve_hook.mjs --test tests/sample_write_block_test.mts
// 12/9 기업 이관 점검: 운영 모드에서 DB 설정이 빠지면 서버 메모리(예시 데이터)에 저장하지 않는다
import assert from 'node:assert/strict';
import test from 'node:test';
import { SharedDbWriteBlocked, sample_write_blocked, write_db } from '@/features/products/data';

const env = process.env as Record<string, string | undefined>;
const keep = { node: env.NODE_ENV, url: env.NEXT_PUBLIC_SUPABASE_URL, key: env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, sample: env.PRODUCT_SAMPLE_MODE };
const set = (k: string, v: string | undefined) => { if (v === undefined) delete env[k]; else env[k] = v; };
test.afterEach(() => { set('NODE_ENV', keep.node); set('NEXT_PUBLIC_SUPABASE_URL', keep.url); set('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', keep.key); set('PRODUCT_SAMPLE_MODE', keep.sample); });

test('운영 모드 + DB 설정 없음 → 저장 막음', () => {
  set('NODE_ENV', 'production'); set('NEXT_PUBLIC_SUPABASE_URL', undefined); set('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', undefined); set('PRODUCT_SAMPLE_MODE', undefined);
  assert.equal(sample_write_blocked(), true);
  assert.throws(() => write_db(), SharedDbWriteBlocked);
});

test('개발 모드 또는 PRODUCT_SAMPLE_MODE=1이면 예시 데이터 저장 그대로', () => {
  set('NEXT_PUBLIC_SUPABASE_URL', undefined); set('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', undefined);
  set('NODE_ENV', 'development'); set('PRODUCT_SAMPLE_MODE', undefined);
  assert.equal(write_db(), null);
  set('NODE_ENV', 'production'); set('PRODUCT_SAMPLE_MODE', '1');
  assert.equal(sample_write_blocked(), false);
  assert.equal(write_db(), null);
});
