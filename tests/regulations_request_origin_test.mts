// AI 문구 라우트의 같은 출처 판별(request_origin.ts). 외부 호출 없음.
// node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_request_origin_test.mts
import assert from 'node:assert/strict';
import test from 'node:test';
import { is_same_origin } from '../src/features/regulations/request_origin.ts';

// Next 로컬 서버는 -H 없이 실행하면 request.url을 항상 http://localhost:<port>로 만든다.
const local_url = 'http://localhost:3107/api/regulations/sfa_question_wording';
const req = (headers: Record<string, string>, url = local_url) => new Request(url, { method: 'POST', headers });

test('같은 출처: localhost 페이지와 127.0.0.1 페이지가 각자 자기 주소로 보낸 요청', () => {
  assert.equal(is_same_origin(req({ origin: 'http://localhost:3107', host: 'localhost:3107', 'sec-fetch-site': 'same-origin' })), true);
  // 수정 전에는 Origin(127.0.0.1)과 request.url(localhost)이 달라 403이었다.
  assert.equal(is_same_origin(req({ origin: 'http://127.0.0.1:3107', host: '127.0.0.1:3107', 'sec-fetch-site': 'same-origin' })), true);
  // 운영처럼 request.url이 실제 주소면 기존 비교로 통과
  const prod = 'https://eyum.example/api/regulations/sfa_question_wording';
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

// 재검토 보완: 주소 불일치 예외는 localhost ↔ 127.0.0.1 로컬 호환에만 쓴다.
test('로컬 호환 예외의 범위: 일반 운영 호스트 불일치·요청 URL 포트 불일치·다른 로컬 이름은 거부', () => {
  const same = { 'sec-fetch-site': 'same-origin' };
  // 기존 두 로컬 주소의 정상 동작 유지(request.url은 Next가 만든 localhost:3107)
  assert.equal(is_same_origin(req({ ...same, origin: 'http://localhost:3107', host: 'localhost:3107' })), true);
  assert.equal(is_same_origin(req({ ...same, origin: 'http://127.0.0.1:3107', host: '127.0.0.1:3107' })), true);
  // 기본 포트 생략도 같은 유효 포트로 본다(http 80)
  assert.equal(is_same_origin(req({ ...same, origin: 'http://127.0.0.1', host: '127.0.0.1' }, 'http://localhost:80/api/regulations/sfa_question_wording')), true);
  const rejected: [string, Record<string, string>, string][] = [
    // 운영: 실제 주소(Host·Origin)와 request.url 호스트가 다르면 브라우저 표시가 있어도 거부
    ['운영 호스트 불일치', { ...same, origin: 'https://eyum.example', host: 'eyum.example' }, 'https://internal.example/api/regulations/sfa_question_wording'],
    ['운영 → localhost request.url', { ...same, origin: 'https://eyum.example', host: 'eyum.example' }, local_url],
    ['로컬 이름이지만 운영 request.url', { ...same, origin: 'http://127.0.0.1:3107', host: '127.0.0.1:3107' }, 'http://eyum.example:3107/api/regulations/sfa_question_wording'],
    // 요청 URL 포트 불일치
    ['request.url 포트 3000 · Origin 3107', { ...same, origin: 'http://127.0.0.1:3107', host: '127.0.0.1:3107' }, 'http://localhost:3000/api/regulations/sfa_question_wording'],
    ['request.url 기본 포트 80 · Origin 3107', { ...same, origin: 'http://127.0.0.1:3107', host: '127.0.0.1:3107' }, 'http://localhost/api/regulations/sfa_question_wording'],
    ['프로토콜 다름(https request.url)', { ...same, origin: 'http://127.0.0.1:3107', host: '127.0.0.1:3107' }, 'https://localhost:3107/api/regulations/sfa_question_wording'],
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
