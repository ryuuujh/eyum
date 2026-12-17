// HS 추천·싱가포르 질문 라우트의 같은 출처 판별(request_origin.ts). 외부 호출 없음.
// node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_request_origin_test.mts
import assert from 'node:assert/strict';
import test from 'node:test';
import { is_same_origin } from '../src/features/regulations/request_origin.ts';

// Next 로컬 서버는 -H 없이 실행하면 request.url을 항상 http://localhost:<port>로 만든다.
const local_url = 'http://localhost:3107/api/regulations/sg_next_question';
const req = (headers: Record<string, string>, url = local_url) => new Request(url, { method: 'POST', headers });

test('같은 출처: localhost 페이지와 127.0.0.1 페이지가 각자 자기 주소로 보낸 요청', () => {
  assert.equal(is_same_origin(req({ origin: 'http://localhost:3107', host: 'localhost:3107', 'sec-fetch-site': 'same-origin' })), true);
  // 수정 전에는 Origin(127.0.0.1)과 request.url(localhost)이 달라 403이었다.
  assert.equal(is_same_origin(req({ origin: 'http://127.0.0.1:3107', host: '127.0.0.1:3107', 'sec-fetch-site': 'same-origin' })), true);
  // 운영처럼 request.url이 실제 주소면 기존 비교로 통과
  const prod = 'https://eyum.example/api/regulations/sg_next_question';
  assert.equal(is_same_origin(req({ origin: 'https://eyum.example', host: 'eyum.example' }, prod)), true);
  assert.equal(is_same_origin(req({ origin: 'https://eyum.example' }, prod)), true); // Host가 없는 요청 객체도 기존 비교로 판단
});

test('거부: Origin 누락·다른 출처·교차 출처(localhost → 127.0.0.1)·브라우저 표시 없음·전달 헤더', () => {
  const cases: [string, Record<string, string>][] = [
    ['Origin 누락', { host: '127.0.0.1:3107', 'sec-fetch-site': 'same-origin' }],
    ['다른 사이트', { origin: 'https://evil.example', host: '127.0.0.1:3107', 'sec-fetch-site': 'cross-site' }],
    ['localhost 페이지 → 127.0.0.1', { origin: 'http://localhost:3107', host: '127.0.0.1:3107', 'sec-fetch-site': 'cross-site' }],
    ['127.0.0.1 페이지 → localhost 주소(교차)', { origin: 'http://127.0.0.1:3107', host: 'localhost:3107', 'sec-fetch-site': 'cross-site' }],
    ['Sec-Fetch-Site 없음(브라우저 표시 없음)', { origin: 'http://127.0.0.1:3107', host: '127.0.0.1:3107' }],
    ['same-site는 같은 출처 아님', { origin: 'http://127.0.0.1:3107', host: '127.0.0.1:3107', 'sec-fetch-site': 'same-site' }],
    ['포트 다름', { origin: 'http://127.0.0.1:3000', host: '127.0.0.1:3107', 'sec-fetch-site': 'same-origin' }],
    ['프로토콜 다름', { origin: 'https://127.0.0.1:3107', host: '127.0.0.1:3107', 'sec-fetch-site': 'same-origin' }],
    ['전달 헤더로 주소를 맞춰도 거부', { origin: 'https://evil.example', host: '127.0.0.1:3107', 'x-forwarded-host': 'evil.example', 'sec-fetch-site': 'same-origin' }],
    // 수정 전에는 request.url이 localhost라 통과했던 교차 출처(curl로 503 확인)
    ['Origin localhost → Host 127.0.0.1 (Sec-Fetch-Site 없음)', { origin: 'http://localhost:3107', host: '127.0.0.1:3107' }],
    ['운영: 다른 사이트 Origin', { origin: 'https://evil.example', host: 'eyum.example' }],
    ['Origin null', { origin: 'null', host: '127.0.0.1:3107', 'sec-fetch-site': 'same-origin' }],
    ['Origin 형식 오류', { origin: 'http://127.0.0.1:3107/path', host: '127.0.0.1:3107', 'sec-fetch-site': 'same-origin' }],
  ];
  for (const [name, headers] of cases) assert.equal(is_same_origin(req(headers)), false, name);
});

// 공개 주소를 설정하지 않으면 localhost ↔ 127.0.0.1 로컬 호환만 허용한다.
test('로컬 호환 예외의 범위: 일반 운영 호스트 불일치·요청 URL 포트 불일치·다른 로컬 이름은 거부', () => {
  const same = { 'sec-fetch-site': 'same-origin' };
  // 기존 두 로컬 주소의 정상 동작 유지(request.url은 Next가 만든 localhost:3107)
  assert.equal(is_same_origin(req({ ...same, origin: 'http://localhost:3107', host: 'localhost:3107' })), true);
  assert.equal(is_same_origin(req({ ...same, origin: 'http://127.0.0.1:3107', host: '127.0.0.1:3107' })), true);
  // 기본 포트 생략도 같은 유효 포트로 본다(http 80)
  assert.equal(is_same_origin(req({ ...same, origin: 'http://127.0.0.1', host: '127.0.0.1' }, 'http://localhost:80/api/regulations/sg_next_question')), true);
  const rejected: [string, Record<string, string>, string][] = [
    // 운영: 실제 주소(Host·Origin)와 request.url 호스트가 다르면 브라우저 표시가 있어도 거부
    ['운영 호스트 불일치', { ...same, origin: 'https://eyum.example', host: 'eyum.example' }, 'https://internal.example/api/regulations/sg_next_question'],
    ['운영 → localhost request.url', { ...same, origin: 'https://eyum.example', host: 'eyum.example' }, local_url],
    ['로컬 이름이지만 운영 request.url', { ...same, origin: 'http://127.0.0.1:3107', host: '127.0.0.1:3107' }, 'http://eyum.example:3107/api/regulations/sg_next_question'],
    // 요청 URL 포트 불일치
    ['request.url 포트 3000 · Origin 3107', { ...same, origin: 'http://127.0.0.1:3107', host: '127.0.0.1:3107' }, 'http://localhost:3000/api/regulations/sg_next_question'],
    ['request.url 기본 포트 80 · Origin 3107', { ...same, origin: 'http://127.0.0.1:3107', host: '127.0.0.1:3107' }, 'http://localhost/api/regulations/sg_next_question'],
    ['프로토콜 다름(https request.url)', { ...same, origin: 'http://127.0.0.1:3107', host: '127.0.0.1:3107' }, 'https://localhost:3107/api/regulations/sg_next_question'],
    // 허용 목록 밖의 로컬 이름
    ['IPv6 [::1]', { ...same, origin: 'http://[::1]:3107', host: '[::1]:3107' }, local_url],
    ['0.0.0.0', { ...same, origin: 'http://0.0.0.0:3107', host: '0.0.0.0:3107' }, local_url],
    ['127.0.0.2', { ...same, origin: 'http://127.0.0.2:3107', host: '127.0.0.2:3107' }, local_url],
    // 실제로 요청한 호스트와 Origin 불일치
    ['Host가 Origin과 다름', { ...same, origin: 'http://127.0.0.1:3107', host: 'localhost:3107' }, local_url],
    ['Host 없음', { ...same, origin: 'http://127.0.0.1:3107' }, local_url],
  ];
  for (const [name, headers, url] of rejected) assert.equal(is_same_origin(req(headers, url)), false, name);
});

test('배포 프록시 · 등록한 HTTPS 주소에서 Next 실행 주소로 전달된 같은 출처 요청만 허용', t => {
  for (const key of ['EYUM_PUBLIC_ORIGIN', 'PORT']) {
    const previous = process.env[key];
    t.after(() => { if (previous === undefined) delete process.env[key]; else process.env[key] = previous; });
  }
  const origin = 'https://dashboard.example';
  const host = 'dashboard.example';
  const browser = { origin, host, 'sec-fetch-site': 'same-origin' };
  const internal = 'https://localhost:3000/api/regulations/hs_comparison';
  process.env.PORT = '3000';
  delete process.env.EYUM_PUBLIC_ORIGIN;
  assert.equal(is_same_origin(req(browser, internal)), false);
  for (const invalid of ['', '*', 'https://*.example', origin + '/path', origin + '?q=1', origin + ',https://other.example']) {
    process.env.EYUM_PUBLIC_ORIGIN = invalid;
    assert.equal(is_same_origin(req(browser, internal)), false, invalid);
  }
  process.env.EYUM_PUBLIC_ORIGIN = 'http://' + host;
  assert.equal(is_same_origin(req({ ...browser, origin: 'http://' + host }, internal)), false);
  process.env.EYUM_PUBLIC_ORIGIN = origin + '/';
  assert.equal(is_same_origin(req(browser, internal)), true);
  assert.equal(is_same_origin(req(browser, 'http://0.0.0.0:3000/api/regulations/sg_next_question')), true);
  const rejected: Record<string, string>[] = [
    { ...browser, origin: 'https://other.example', host: 'other.example' },
    { ...browser, host: 'internal.example', 'x-forwarded-host': host },
    { ...browser, origin: origin + ':8443', host: host + ':8443' },
    { origin, 'sec-fetch-site': 'same-origin', 'x-forwarded-host': host },
    { origin, host },
    { ...browser, 'sec-fetch-site': 'same-site' },
    { ...browser, 'sec-fetch-site': 'cross-site' },
  ];
  for (const headers of rejected) assert.equal(is_same_origin(req(headers, internal)), false);
  assert.equal(is_same_origin(req(browser, 'https://internal.example:3000/')), false);
  assert.equal(is_same_origin(req(browser, local_url)), false);
  process.env.PORT = '3107';
  assert.equal(is_same_origin(req(browser, local_url)), true);
  assert.equal(is_same_origin(req(browser, internal)), false);
});
