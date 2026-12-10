// PR #48 415ee43 검토 반영 (2026-12-10): PI 아래 포장명세 표, 불명확한 원산지, 결과 삭제 순번, 임시 저장 표시, 계정별 자동 저장, 국제 전화 비교
// node --import ./tests/ts_resolve_hook.mjs --test tests/pr48_recheck_test.mts
import assert from 'node:assert/strict';
import test from 'node:test';
import { grid_from_csv, parse_pi, pi_same_value } from '@/features/export_documents/pi_import';
import { fresh_doc, fresh_store } from '@/features/export_documents/defaults';
import { is_korea_origin } from '@/features/export_documents/fta_origin';
import { doc_origin, form_data, origin_country, origin_kind, origin_unclear, output_blockers, product_lines } from '@/features/export_documents/calc';
import { DraftChangedError, account_saves, draft_from_row, local_saves, payload_of } from '@/features/export_documents/document_saves';
import { STORE_KEY, load_store, owner_store_key, save_store } from '@/features/export_documents/storage';

class Mem { m = new Map<string, string>(); getItem(k: string) { return this.m.get(k) ?? null; } setItem(k: string, v: string) { this.m.set(k, String(v)); } removeItem(k: string) { this.m.delete(k); } clear() { this.m.clear(); } }
const local = new Mem(), session = new Mem();
(globalThis as unknown as { window: unknown }).window = { localStorage: local, sessionStorage: session };

const csv = (t: string) => parse_pi(grid_from_csv(t), 'fr').items.map((i) => [i.name, i.qty, i.price]);

test('① PI 아래 Packing List 표는 품목으로 더하지 않는다 (제목·열 머리글에서 멈춤)', () => {
  assert.deepEqual(csv('Description,Qty (PCS),Unit Price (USD)\nRice Cake,10,2.00\n,,\nPacking List,,\nDescription,Qty (PCS),Cartons\nRice Cake,10,1\n'), [['Rice Cake', 10, 2]]);
  // 빈 줄 없이 바로 머리글이 다시 나와도 멈춘다
  assert.deepEqual(csv('Description,Qty,Price\nRice Cake,10,2\nDescription,Qty,Cartons\nRice Cake,10,1\n'), [['Rice Cake', 10, 2]]);
  // 같은 표의 빈 줄 뒤 품목은 계속 읽는다
  assert.deepEqual(csv('Description,Qty,Price\nRice Cake,10,2\n,,\nNoodles,2,3\n'), [['Rice Cake', 10, 2], ['Noodles', 2, 3]]);
});

test('② 기호만 있거나 이름·코드가 다른 원산지는 국가를 정하지 않는다', () => {
  for (const v of ['/', '-', ' / ', 'Vietnam (KR)', 'Korea (VN)', 'Vietnam (KOR)']) {
    assert.equal(origin_kind(v), 'unclear', v);
    assert.equal(origin_country(v), null, v);
  }
  assert.equal(is_korea_origin(''), true);   // 정말 빈 값은 예전대로
  assert.equal(is_korea_origin('/'), false);
  assert.equal(origin_country('Vietnam (VN)')?.code, 'vn');
  assert.equal(origin_country('Korea (KR)')?.code, 'kr');
  assert.equal(origin_country('(VN)')?.code, 'vn');
});

test('② 불명확한 원산지 품목이 있으면 Country of Origin에 적지 않고 출력을 막는다', () => {
  const p = (code: string, origin: string) => ({ code, name_ko: code, name_en: code, net_content: 100, net_unit: 'g', hs6: '190590', hsk10: '1905909090', hs_pending: null, units_per_ctn: 10, ctn_net_kg: 1, ctn_gross_kg: 2, ctn_size_cm: null, unit_gross_g: null, origin_country: origin, origin_pending: null });
  for (const v of ['/', 'Vietnam (KR)']) {
    const d = fresh_doc(); d.dest_country = 'fr'; d.items = { A: { ctn: 1, price: 8 }, B: { ctn: 1, price: 8 } };
    const lines = product_lines([p('A', '대한민국'), p('B', v)] as never, d);
    assert.deepEqual(origin_unclear(lines, []), [`B("${v}")`]);
    assert.equal(doc_origin(d, lines, []), 'KOREA');
    assert.ok(output_blockers(d, lines, [], 'fr').some((x) => x.startsWith('원산지 국가 확인 필요: B')), v);
  }
});

test('③ 국가번호가 둘 다 적힌 전화는 전체 번호로 비교한다', () => {
  assert.equal(pi_same_value('buyer.phone', '+1 917 555 0100', '+91 91755 50100'), false);
  assert.equal(pi_same_value('buyer.phone', '+33 1 23 45 67 89', '+33 (0)1 23 45 67 89'), true);
  assert.equal(pi_same_value('buyer.phone', '0033 1 23 45 67 89', '+33 1 23 45 67 89'), true);
  assert.equal(pi_same_value('buyer.phone', '01 23 45 67 89', '+33 1 23 45 67 89'), true);   // 국내 표기 ↔ 국제 표기는 예전대로
});

test('④ 임시 저장 표시(save_token)는 DB 내용과 이 브라우저 저장소에 함께 남는다', async () => {
  const d = { id: 't1', title: 'T', country: 'sg' as const, owner: 'a', saved_at: '', status: 'temp' as const, doc: fresh_store().doc, product_codes: [], option_ids: [], save_token: 'tok-2' };
  const body = payload_of(d, false);
  assert.equal((body as { save_token?: string }).save_token, 'tok-2');
  assert.equal(draft_from_row({ id: 't1', title: 'T', country_code: 'SG', payload: body, updated_at: '2026-12-10T00:00:00Z' }, 'a')?.save_token, 'tok-2');
  assert.equal(draft_from_row({ id: 't1', title: 'T', country_code: 'SG', payload: { doc: {} }, updated_at: '2026-12-10T00:00:00Z' }, 'a')?.save_token, undefined);
  local.clear();
  await local_saves('a').save_draft(d);
  assert.equal((await local_saves('a').list_drafts())[0].save_token, 'tok-2');
});

test('⑤ 같은 탭에서 A → B → A로 바꿔도 A의 작업 값이 돌아오고, 수출자 정보는 마지막 값을 쓴다', () => {
  local.clear(); session.clear();
  session.setItem('eyum_export_documents_session_v1', '1');
  const a = load_store('u-a'); a.doc.buyer.company = 'ALPHA'; a.doc.shipper.name = 'HYEYUM'; save_store(a, 'u-a');
  const b = load_store('u-b'); assert.equal(b.doc.buyer.company, ''); assert.equal(b.doc.shipper.name, 'HYEYUM');
  b.doc.buyer.company = 'BETA'; b.doc.shipper.name = 'HYEYUM CO., LTD.'; save_store(b, 'u-b');
  const again = load_store('u-a');
  assert.equal(again.doc.buyer.company, 'ALPHA');
  assert.equal(again.doc.shipper.name, 'HYEYUM CO., LTD.');
  assert.equal(JSON.parse(local.getItem(STORE_KEY)!).owner, 'u-b');
  assert.ok(local.getItem(owner_store_key('u-a')));
  // 새 탭에서 처음 열면 예전처럼 수출자·은행만 남기고 비운다
  session.clear();
  assert.equal(load_store('u-a').doc.buyer.company, '');
});

// ---------- 75a6202 재검토 ----------

test('재검토 1: 같은 주문표의 열 제목이 되풀이되면 다음 품목·합계를 읽고, 다른 표 머리글에서는 멈춘다', () => {
  const r = parse_pi(grid_from_csv('Description,Qty (PCS),Unit Price (USD)\nRice Cake,10,2\n,,\nDescription,Qty (PCS),Unit Price (USD)\nNoodles,8,3\nTOTAL,,44\n'), 'fr');
  assert.deepEqual(r.items.map((i) => [i.name, i.qty, i.price]), [['Rice Cake', 10, 2], ['Noodles', 8, 3]]);
  assert.equal(r.total?.amount, 44);
  assert.deepEqual(csv('Description,Qty (PCS),Unit Price (USD)\nRice Cake,10,2.00\n,,\nDescription,Qty (PCS),Cartons\nRice Cake,10,1\n'), [['Rice Cake', 10, 2]]);
});

test('재검토 2: 전각 괄호 "Korea（KR）"도 한국 — CI 국가·품목 표시가 같다', () => {
  assert.equal(is_korea_origin('Korea（KR）'), true);
  assert.equal(origin_country('Vietnam（VN）')?.code, 'vn');
  assert.equal(origin_kind('Vietnam（KR）'), 'unclear');
  const p = (code: string, origin: string) => ({ code, name_ko: code, name_en: code, net_content: 100, net_unit: 'g', hs6: '190590', hsk10: '1905909090', hs_pending: null, units_per_ctn: 10, ctn_net_kg: 1, ctn_gross_kg: 2, ctn_size_cm: null, unit_gross_g: null, origin_country: origin, origin_pending: null });
  const d = fresh_doc(); d.dest_country = 'fr'; d.items = { A: { ctn: 1, price: 8 }, B: { ctn: 1, price: 8 } };
  const lines = product_lines([p('A', '대한민국'), p('B', 'Korea（KR）')] as never, d);
  const out = form_data(d, 'fr', lines, [], { add: true, rule: { fta: '한-EU FTA', limit_eur: 6000 } } as never);
  assert.equal(out.origin, 'KOREA');
  assert.ok(out.ci.every((c) => !/Non-originating/.test(c.desc)));
});

test('재검토 3: 임시 저장 삭제는 지우는 순간의 save_token이 본 값일 때만', async () => {
  const calls: { filters: [string, string, unknown][] }[] = [];
  const client = (rows: unknown[]) => ({
    auth: { getSession: async () => ({ data: { session: { user: { id: 'u1' } } } }) },
    from() {
      const call = { filters: [] as [string, string, unknown][] }; calls.push(call);
      const b: Record<string, unknown> = {};
      for (const op of ['select', 'delete']) b[op] = () => b;
      for (const f of ['eq', 'is']) b[f] = (c: string, v: unknown) => { call.filters.push([f, c, v]); return b; };
      b.then = (res: (v: unknown) => void) => res({ data: rows, error: null });
      return b;
    },
  }) as never;
  await account_saves(client([{ id: 't1' }]), 'u1', 'a').delete_draft('t1', 'tok-3');
  assert.deepEqual(calls[0].filters, [['eq', 'id', 't1'], ['eq', 'payload->>save_token', 'tok-3']]);
  await account_saves(client([{ id: 't1' }]), 'u1', 'a').delete_draft('t1', null);
  assert.deepEqual(calls[1].filters, [['eq', 'id', 't1'], ['is', 'payload->>save_token', null]]);
  await assert.rejects(account_saves(client([]), 'u1', 'a').delete_draft('t1', 'tok-3'), DraftChangedError);
  // 이 브라우저 저장소도 같은 기준
  local.clear();
  const saves = local_saves('a');
  await saves.save_draft({ id: 't2', title: 'T', country: 'sg', owner: 'a', saved_at: '', status: 'temp', doc: fresh_store().doc, product_codes: [], option_ids: [], save_token: 'v4' });
  await assert.rejects(saves.delete_draft('t2', 'v3'), DraftChangedError);
  assert.equal((await saves.list_drafts()).length, 1);
  await saves.delete_draft('t2', 'v4');
  assert.equal((await saves.list_drafts()).length, 0);
});

test('재검토 5: 한쪽만 국가번호면 그 나라 번호일 때만 같다', () => {
  assert.equal(pi_same_value('buyer.phone', '+41 22 555 01 20', '2 25 55 01 20', 'fr'), false);
  assert.equal(pi_same_value('buyer.phone', '+33 2 25 55 01 20', '2 25 55 01 20', 'fr'), true);
  assert.equal(pi_same_value('buyer.phone', '02 25 55 01 20', '+33 2 25 55 01 20', 'fr'), true);
  assert.equal(pi_same_value('shipper.tel', '+82 2 1234 5678', '02-1234-5678', 'fr'), true);
  assert.equal(pi_same_value('shipper.tel', '+33 2 1234 5678', '02-1234-5678', 'fr'), false);
});

test('재검토 6: 공통 자리에만 남은 다른 계정 값은 덮기 전에 그 계정 자리로 옮긴다', () => {
  local.clear(); session.clear(); session.setItem('eyum_export_documents_session_v1', '1');
  const a = fresh_store(); a.doc.buyer.company = 'OLD A';
  local.setItem(STORE_KEY, JSON.stringify({ ...a, owner: 'u-a' }));
  const b = load_store('u-b'); b.doc.buyer.company = 'B'; assert.equal(save_store(b, 'u-b'), true);
  assert.equal(load_store('u-a').doc.buyer.company, 'OLD A');
});
