// ③ 서류별 증빙 보완(2026-12-07) 회귀 시험: 저장 모듈(storage.ts) 두 가지.
//   3. 브라우저가 형식을 비워 둔 PDF(File.type === ''): 설치된 Supabase SDK가 실제로 만드는 multipart 본문의 파일 형식이 application/pdf여야 한다.
//      SDK의 요청은 모의 fetch가 받는다(실제 Storage 호출 없음). 모의 fetch는 버킷처럼 허용 형식 6종·10MB만 받는다.
//   4. 같은 제품의 증빙이 500건을 넘어도 재접속 후 제품·국가·서류 대상별 최신 파일과 오래전 한 번만 올린 다른 서류가 모두 조회된다.
//      메모리 서버는 PostgREST처럼 정렬·건수 제한·range를 적용하고 한 번에 최대 max_rows건만 준다.
// 실제 팀 DB·Storage·계정 사용 없음. 가상 시험 제품과 가상 문자열 파일.
// node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_evidence_storage_fix_test.mts
/* eslint-disable @typescript-eslint/no-explicit-any */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createClient } from '@supabase/supabase-js';
import { ready_items } from '../src/features/regulations/ready_checks.ts';
import { build_snapshot, parse_snapshot, type ReviewSnapshot } from '../src/features/regulations/review_snapshot.ts';
import { supabase_review_store, type ReviewStore } from '../src/features/regulations/storage.ts';
import { check_evidence_file, current_evidence, evidence_max_bytes, evidence_types, type EvidenceFile } from '../src/features/regulations/evidence.ts';
import type { ReviewProduct } from '../src/features/regulations/screening.ts';
import type { CountryCode } from '../src/features/regulations/review_draft.ts';
import { virtual_product } from './screen_sim_helpers.mts';
import { countries, memory_server } from './ready_sim_helpers.mts';

const product_a = () => virtual_product('test-evidence-a', '시험 증빙 떡 A', [{ name: '떡', animal: '없음', id: 'rice' }, { name: '시험 소스', animal: '없음', id: 'sauce' }]);
const rows_of = (snapshot: ReviewSnapshot) => Object.fromEntries(snapshot.groups.flatMap((group) => group.rows).map((row) => [row.id, row]));
const item_for = (snapshot: ReviewSnapshot, key: string) => {
  const item = snapshot.groups.flatMap((group) => group.rows).flatMap((row) => ready_items(row as any)).find((entry) => entry.key === key);
  assert.ok(item, `항목 ${key}`);
  return item!;
};
const snap = (product: ReviewProduct, country: CountryCode, files: EvidenceFile[]) =>
  build_snapshot(countries[country], product, {}, {}, undefined, undefined, [], current_evidence(files, product.code, country));
async function attach(store: ReviewStore, product: ReviewProduct, country: CountryCode, item: { key: string; entry: string }, file: File, id = crypto.randomUUID()) {
  const checked = check_evidence_file(file);
  assert.ok(checked.ok, '검사 통과');
  return store.upload_evidence({ id, product_code: product.code, country, doc_key: item.key, entry: item.entry, file, file_name: checked.name, mime_type: checked.type });
}

// 버킷처럼 동작하는 모의 Storage HTTP(설치된 SDK가 보낸 요청을 그대로 받는다). 받은 파일은 메모리 서버의 버킷에 넣어,
// 연결 정보 추가 트리거(파일 존재 검사)가 실제처럼 통과·거절되게 한다.
function storage_endpoint(server: ReturnType<typeof memory_server>, user: string) {
  const requests: { url: string; raw: string; part_type: string | null; part_bytes: Uint8Array | null; status: number }[] = [];
  const fetch = async (input: any, init: any = {}) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    const match = url.pathname.match(/\/storage\/v1\/object\/regulation_evidence\/(.+)$/);
    if (request.method !== 'POST' || !match) return new Response(JSON.stringify({ statusCode: '404', error: 'not_found', message: 'not found' }), { status: 404 });
    const raw = await request.clone().text();
    const form = await request.formData();
    const part = [...form.values()].find((value) => typeof value !== 'string') as Blob | undefined;
    const bytes = part ? new Uint8Array(await part.arrayBuffer()) : null;
    const record = { url: request.url, raw, part_type: part?.type ?? null, part_bytes: bytes, status: 200 };
    requests.push(record);
    const path = decodeURIComponent(match[1]);
    const reject = (status: number, message: string) => { record.status = status; return new Response(JSON.stringify({ statusCode: String(status), error: 'invalid', message }), { status, headers: { 'content-type': 'application/json' } }); };
    // 버킷 규칙(마이그레이션 20261207000300과 같음): 허용 형식 6종, 10MB 이하, 덮어쓰지 않음, 자기 폴더만
    if (!part || !evidence_types[part.type]) return reject(415, `mime type ${part?.type || '(none)'} is not supported`);
    if (part.size > evidence_max_bytes) return reject(413, 'The object exceeded the maximum allowed size');
    if (path.split('/')[0] !== user) return reject(403, 'new row violates row-level security policy');
    if (server.objects.has(path)) return reject(409, 'The resource already exists');
    server.objects.set(path, { owner: user, bytes: bytes!, type: part.type });
    return new Response(JSON.stringify({ Id: crypto.randomUUID(), Key: `regulation_evidence/${path}` }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  return { fetch, requests };
}

test('3. File.type이 빈 PDF: 설치된 SDK가 보내는 multipart 본문의 파일 형식이 application/pdf이고, 내용·표시용 파일명이 보존된다', async () => {
  const server = memory_server();
  const endpoint = storage_endpoint(server, 'user-a');
  const sdk = createClient('http://storage.test', 'test-publishable-key', {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }, global: { fetch: endpoint.fetch as any },
  });
  // 테이블·세션은 메모리 서버, 파일 올리기만 설치된 SDK(모의 fetch)
  const memory = server.client_for('user-a');
  const client: any = { auth: memory.auth, from: memory.from, storage: sdk.storage };
  const store = supabase_review_store(client, 'user-a');
  const product = product_a();
  const ci = item_for(snap(product, 'sg', []), 'ci');
  const content = '%PDF-1.4 가상 상업송장(시험용)';
  const file = new File([content], '시험 상업송장 원본.pdf', { type: '' });
  assert.equal(file.type, '', '브라우저가 형식을 비워 둔 파일');
  const checked = check_evidence_file(file);
  assert.ok(checked.ok && checked.type === 'application/pdf', '확장자로 PDF 확인');

  const saved = await attach(store, product, 'sg', ci, file);
  assert.equal(endpoint.requests.length, 1, 'SDK 업로드 요청 1번');
  const sent = endpoint.requests[0];
  assert.equal(sent.status, 200, `버킷이 받음(거절 시 형식: ${sent.part_type})`);
  assert.equal(sent.part_type, 'application/pdf', 'multipart 파일 형식');
  assert.match(sent.raw, /Content-Type: application\/pdf/, 'multipart 본문 원문의 파일 부분 머리글');
  assert.doesNotMatch(sent.raw, /application\/octet-stream/);
  assert.equal(new TextDecoder().decode(sent.part_bytes!), content, '파일 내용 그대로');
  assert.ok(sent.url.endsWith(`/object/regulation_evidence/user-a/${saved.id}`), '경로는 사용자 ID/파일 ID');
  // 연결 정보: 표시용 원래 파일명·형식·크기
  assert.equal(saved.file_name, '시험 상업송장 원본.pdf');
  assert.equal(saved.mime_type, 'application/pdf');
  assert.equal(saved.size, file.size);
  const row = server.tables.regulation_evidence_files[0];
  assert.deepEqual([row.file_name, row.mime_type, row.size_bytes], ['시험 상업송장 원본.pdf', 'application/pdf', file.size]);
  assert.equal(new TextDecoder().decode(server.objects.get(`user-a/${saved.id}`)!.bytes), content);

  // 형식이 있는 PNG는 그 형식 그대로, 버킷 밖 형식(exe)은 앱 검사에서 거절
  const png = new File([new Uint8Array([137, 80, 78, 71])], '라벨 사진.png', { type: 'image/png' });
  await attach(store, product, 'sg', item_for(snap(product, 'sg', []), 'pl'), png);
  assert.equal(endpoint.requests[1].part_type, 'image/png');
  assert.equal(check_evidence_file(new File(['x'], 'tool.exe', { type: '' })).ok, false);
});

async function many_versions(max_rows?: number) {
  const server = memory_server({ max_rows });
  const store = supabase_review_store(server.client_for('user-a'), 'user-a');
  const product = product_a();
  const base = snap(product, 'sg', []);
  const ci = item_for(base, 'ci');
  const pl = item_for(base, 'pl');
  // 1) PL을 한 번만 첨부, 2) CI v1 첨부 후 결과 저장(예전 이력), 3) CI를 501번째까지 교체
  const pl_file = await attach(store, product, 'sg', pl, new File(['가상 PL 최초'], 'PL 최초.pdf', { type: 'application/pdf' }));
  const ci_files: EvidenceFile[] = [await attach(store, product, 'sg', ci, new File(['가상 CI v1'], 'CI v1.pdf', { type: 'application/pdf' }))];
  const old_summary = await store.save_result(crypto.randomUUID(), snap(product, 'sg', await store.list_evidence(product.code)));
  for (let n = 2; n <= 501; n++) ci_files.push(await attach(store, product, 'sg', ci, new File([`가상 CI v${n}`], `CI v${n}.pdf`, { type: 'application/pdf' })));
  // 다른 국가의 같은 CI도 하나(섞이지 않아야 함)
  const fr_ci = await attach(store, product, 'fr', item_for(snap(product, 'fr', []), 'ci'), new File(['가상 FR CI'], 'FR CI.pdf', { type: 'application/pdf' }));
  assert.equal(server.tables.regulation_evidence_files.length, 503);
  // 재접속(새 저장소) 후 조회
  const again = supabase_review_store(server.client_for('user-a'), 'user-a');
  const files = await again.list_evidence(product.code);
  return { server, again, product, files, pl_file, ci_files, fr_ci, old_summary };
}

test('4. 증빙 501건 이상: 재접속 후 CI는 501번째, PL은 최초 파일. 새 이력도 같고, 예전 이력은 당시 CI를 연다', async () => {
  const { server, again, product, files, pl_file, ci_files, fr_ci, old_summary } = await many_versions();
  const now = current_evidence(files, product.code, 'sg');
  assert.equal(now.get('ci')?.name, 'CI v501.pdf', '현재 검토의 CI = 501번째');
  assert.equal(now.get('ci')?.id, ci_files[500].id);
  assert.equal(now.get('pl')?.id, pl_file.id, '오래전 한 번만 올린 PL도 조회');
  assert.equal(current_evidence(files, product.code, 'fr').get('ci')?.id, fr_ci.id, '프랑스 CI는 프랑스에만');
  const live = rows_of(snap(product, 'sg', files));
  assert.equal(live.ci.evidence?.id, ci_files[500].id);
  assert.equal(live.pl.evidence?.id, pl_file.id);
  // 새로 저장한 이력
  const fresh = await again.save_result(crypto.randomUUID(), snap(product, 'sg', files));
  const fresh_rows = rows_of(parse_snapshot((await again.get_result(fresh.id))!.snapshot)!);
  assert.deepEqual(fresh_rows.ci.evidence, { id: ci_files[500].id, name: 'CI v501.pdf' });
  assert.deepEqual(fresh_rows.pl.evidence, { id: pl_file.id, name: 'PL 최초.pdf' });
  // 예전 이력: 당시 CI v1을 계속 연다
  const old = parse_snapshot((await again.get_result(old_summary.id))!.snapshot)!;
  assert.deepEqual(rows_of(old).ci.evidence, { id: ci_files[0].id, name: 'CI v1.pdf' });
  const url = await again.open_evidence(rows_of(old).ci.evidence!.id, { product_code: product.code, country: 'sg' });
  assert.equal(server.read_signed(url!), '가상 CI v1');
});

test('4-나. 서버의 한 번 응답 건수가 페이지보다 작아도(max_rows 100) 같은 결과', async () => {
  const { product, files, pl_file, ci_files } = await many_versions(100);
  const now = current_evidence(files, product.code, 'sg');
  assert.equal(now.get('ci')?.id, ci_files[500].id);
  assert.equal(now.get('pl')?.id, pl_file.id);
});
