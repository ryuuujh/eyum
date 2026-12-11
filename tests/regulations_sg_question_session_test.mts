import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test, { type TestContext } from 'node:test';
import { POST } from '../src/app/api/regulations/sg_next_question/route.ts';
import { ACCESS_COOKIE } from '../src/features/products/data.ts';
import { bundled_sg_reference } from '../src/features/regulations/sg_rules.ts';
import { default_pick, type FactSheet } from '../src/features/regulations/sg_rule_engine.ts';

const sheet: FactSheet = { v: 1, targets: ['c1'], known: [] };
const origin = 'https://dashboard.example';

// 라우트 밖에서 Next의 요청별 headers()/cookies()만 대신한다. 실제 앱의 토큰 추출,
// Supabase SDK의 사용자 조회, 기준자료 조회, OpenAI SDK의 질문 경로를 그대로 거친다.
async function call_route(t: TestContext, { bearer, cookie, user_status = 200, anonymous = false }: {
  bearer?: string; cookie?: string; user_status?: number; anonymous?: boolean;
} = {}) {
  const auth = bearer ? { authorization: 'Bearer ' + bearer } : {};
  const headers = new Headers(auth);
  headers.set('origin', origin);
  if (cookie) headers.set('cookie', ACCESS_COOKIE + '=' + cookie);
  const next_headers_mock = [
    `export async function headers() { return new Headers(${JSON.stringify([...headers])}); }`,
    `export async function cookies() { return new Map(${JSON.stringify(cookie ? [[ACCESS_COOKIE, { value: cookie }]] : [])}); }`,
  ].join('\n');
  const hook = registerHooks({
    resolve(specifier, context, next) {
      if (specifier === 'next/headers') {
        return { shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(next_headers_mock) };
      }
      return next(specifier, context);
    },
  });
  t.after(() => hook.deregister());

  const env = {
    NEXT_PUBLIC_SUPABASE_URL: 'https://auth.example', NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'test-publishable',
    PRODUCT_WRITE_SERVICE_KEY: 'test-service', OPENAI_API_KEY: 'test-ai', OPENAI_MODEL: 'test-model', OPENAI_BASE_URL: 'https://model.example/v1',
  };
  for (const [key, value] of Object.entries(env)) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => { if (previous === undefined) delete process.env[key]; else process.env[key] = previous; });
  }
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init);
    const { origin: host, pathname } = new URL(req.url);
    calls.push(pathname);
    if (host === env.NEXT_PUBLIC_SUPABASE_URL && pathname === '/auth/v1/user') {
      assert.equal(req.headers.get('authorization'), 'Bearer ' + (bearer ?? cookie));
      return Response.json(user_status === 200
        ? { id: 'test-user', aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '', is_anonymous: anonymous }
        : { message: 'session check failed' }, { status: user_status });
    }
    if (host === env.NEXT_PUBLIC_SUPABASE_URL && pathname === '/rest/v1/regulation_reference_data') {
      return Response.json([{ payload: bundled_sg_reference }]);
    }
    if (host === 'https://model.example' && pathname === '/v1/responses') {
      return Response.json({ output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: JSON.stringify(default_pick(sheet)) }] }] });
    }
    throw new Error('Unexpected network request: ' + pathname);
  });
  const response = await POST(new Request(origin + '/api/regulations/sg_next_question', {
    method: 'POST', headers, body: JSON.stringify({ sheet }),
  }));
  assert.match(response.headers.get('cache-control') ?? '', /no-store/);
  return { response, calls };
}

test('비로그인 요청은 인증·DB·AI 호출 없이 401', async t => {
  const { response, calls } = await call_route(t);
  assert.equal(response.status, 401);
  assert.deepEqual(calls, []);
});

for (const [title, input, status] of [
  ['만료 세션', { bearer: 'expired', user_status: 401 }, 401],
  ['익명 계정 세션', { bearer: 'guest', anonymous: true }, 401],
  ['인증 서버 일시 장애', { cookie: 'temporarily-unverifiable', user_status: 503 }, 503],
] as const) {
  test(title + '에서는 기준자료 조회와 AI 호출을 하지 않는다', async t => {
    const { response, calls } = await call_route(t, input);
    assert.equal(response.status, status);
    assert.deepEqual(calls, ['/auth/v1/user']);
  });
}

for (const [title, input] of [
  ['로그인 쿠키', { cookie: 'signed-in' }],
  ['쿠키보다 우선하는 Authorization 머리글', { bearer: 'refreshed', cookie: 'older' }],
] as const) {
  test(title + '로 검증한 사용자는 규칙에 맞는 다음 AI 질문을 받는다', async t => {
    const { response, calls } = await call_route(t, input);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).by, 'ai');
    assert.deepEqual(calls, ['/auth/v1/user', '/rest/v1/regulation_reference_data', '/v1/responses']);
  });
}
