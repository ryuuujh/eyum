// PR #48 11ad282 이후 자체 점검 (2026-12-10): 같은 종류의 오류를 더 찾아 고친 것
// PI 표 끝(합계 변형·제목 변형·제목 없는 같은 표·요약 줄·수량 합계를 금액으로), 자동 저장 옛 계정 자리, 임시 저장 덮어쓰기 경합, 한국 Rep. 표기
// node --import ./tests/ts_resolve_hook.mjs --test tests/pr48_followup_scan_test.mts
import assert from 'node:assert/strict';
import test from 'node:test';
import { grid_from_csv, parse_pi } from '@/features/export_documents/pi_import';
import { fresh_store } from '@/features/export_documents/defaults';
import { is_korea_origin } from '@/features/export_documents/fta_origin';
import { origin_kind } from '@/features/export_documents/calc';
import { DraftChangedError, account_saves, local_saves } from '@/features/export_documents/document_saves';
import type { Draft } from '@/features/export_documents/types';
import { load_store, owner_store_key, save_store } from '@/features/export_documents/storage';

const rows = new Map<string, string>();
let fail_key: string | null = null;
(globalThis as unknown as { window: unknown }).window = {
  localStorage: { getItem: (k: string) => rows.get(k) ?? null, setItem(k: string, v: string) { if (k === fail_key) throw new Error('quota'); rows.set(k, String(v)); }, removeItem: (k: string) => { rows.delete(k); } },
  sessionStorage: { getItem: () => '1', setItem() {} },
};
const pi = (t: string) => parse_pi(grid_from_csv(t), 'fr');
const items = (t: string) => pi(t).items.map((i) => [i.name, i.qty]);

test('PI 합계 줄 변형(Grand Total·Sous-total·총계·소계)은 품목이 아니고 합계 금액으로 읽는다', () => {
  for (const [head, row] of [['Description,Qty,Price,Amount', 'Grand Total,10,,20'], ['Désignation,Quantité,Prix,Montant', 'Sous-total,10,,20'], ['품명,수량,단가,금액', '총계,10,,20'], ['품명,수량,단가,금액', '소계,10,,20']]) {
    const r = pi(`${head}\nRice Cake,10,2,20\n${row}\n`);
    assert.deepEqual(r.items.map((i) => [i.name, i.qty]), [['Rice Cake', 10]], row);
    assert.equal(r.total?.amount, 20, row);
  }
  // 금액 칸이 없으면 수량 합계를 금액 합계로 읽지 않는다 (PI Total ≠ 품목 금액 합 오경고)
  assert.equal(pi('Description,Qty\nRice Cake,10\nNoodles,2\nTotal,12\n').total, null);
  // Total로 시작하는 품명은 끊지 않는다
  assert.deepEqual(items('Description,Qty\nTotally Tasty Snack,10\nNoodles,5\n'), [['Totally Tasty Snack', 10], ['Noodles', 5]]);
});

test('PI 다른 표 제목 변형(번호·괄호·옆 칸 날짜·송장·비고)에서 주문 집계를 끝낸다', () => {
  for (const title of ['Packing List No. PL-001,', 'PACKING LIST (포장명세),', 'Packing List,,Date: 2026-12-01', 'Commercial Invoice,', '포장명세서,'])
    assert.deepEqual(items(`Description,Qty\nRice Cake,10\n${title}\nDescription,Qty\nRice Cake,10\n`), [['Rice Cake', 10]], title);
  assert.deepEqual(items('No,Description,Qty,Price\n1,Rice Cake,10,2\n2,Noodles,5,3\nPacking List,,,\nNo,Description,Qty,Cartons\n1,Rice Cake,10,1\n'), [['Rice Cake', 10], ['Noodles', 5]]);
  // 비고 아래 중량 줄, 표 아래 중량·부피 요약 줄은 품목이 아니다
  assert.deepEqual(items('Description,Qty,Price\nRice Cake,10,2\nRemarks,,\nNet Weight (kg),120,\n'), [['Rice Cake', 10]]);
  assert.deepEqual(items('Description,Qty\nRice Cake,10\nGross Weight (kg),130\nCBM,0.5\n'), [['Rice Cake', 10]]);
  assert.deepEqual(items('Description,Qty\nBoxes of Rice Cake,10\nNoodles,5\n'), [['Boxes of Rice Cake', 10], ['Noodles', 5]]);
});

test('PI 제목 없이 같은 머리글로 같은 품목을 다시 적은 표는 더하지 않고, 페이지 나눔은 이어 읽는다', () => {
  assert.deepEqual(items('Description,Qty\nRice Cake,10\nNoodles,5\n,\nDescription,Qty\nRice Cake,10\nNoodles,5\n'), [['Rice Cake', 10], ['Noodles', 5]]);
  assert.deepEqual(items('Description,Qty\nRice Cake,10\nDescription,Qty\nNoodles,2\nRice Cake,10\n'), [['Rice Cake', 10], ['Noodles', 2], ['Rice Cake', 10]]);
});

test('자동 저장: 계정 자리 쓰기만 실패해 옛 값이 남아도, 다른 계정이 저장하기 전에 최신 값을 옮긴다', () => {
  rows.clear();
  const a = fresh_store(); a.doc.buyer.company = 'A old'; assert.equal(save_store(a, 'A'), true);
  fail_key = owner_store_key('A'); a.doc.buyer.company = 'A new'; assert.equal(save_store(a, 'A'), false);
  fail_key = null;
  const b = load_store('B'); b.doc.buyer.company = 'B'; assert.equal(save_store(b, 'B'), true);
  assert.equal(load_store('A').doc.buyer.company, 'A new');
  // 옮기지 못하면(공간 부족) 공통 자리를 덮지 않는다
  rows.clear();
  a.doc.buyer.company = 'A only common'; save_store(a, 'A');
  rows.delete(owner_store_key('A'));
  fail_key = owner_store_key('A');
  assert.equal(save_store(b, 'B'), false);
  fail_key = null;
  assert.equal(load_store('A').doc.buyer.company, 'A only common');
});

const draft = (o: Partial<Draft> = {}): Draft => ({ id: 't1', title: 'T', country: 'fr', owner: 'me', saved_at: '', status: 'temp', doc: fresh_store().doc, product_codes: [], option_ids: [], ...o });

test('임시 저장 덮어쓰기: 확인 창에서 본 표시와 다르면(다른 창이 다시 저장·삭제) 덮지 않는다', async () => {
  rows.clear();
  const l = local_saves('me');
  await l.save_draft(draft({ save_token: 'v1' }));
  await l.save_draft(draft({ save_token: 'v2' }), { token: 'v1' });   // 본 그대로 → 덮음
  await assert.rejects(l.save_draft(draft({ save_token: 'v3' }), { token: 'v1' }), DraftChangedError);   // 그 사이 v2가 됨
  assert.equal((await l.list_drafts())[0].save_token, 'v2');
  await l.delete_draft('t1', 'v2');
  await assert.rejects(l.save_draft(draft({ save_token: 'v4' }), { token: 'v2' }), DraftChangedError);   // 그 사이 지워짐
  // DB: update … where id and payload->>save_token = 본 값, 0행이면 DraftChangedError
  const calls: { op: string; args: unknown[] }[] = [];
  const client = {
    auth: { getSession: async () => ({ data: { session: { user: { id: 'u1' } } } }) },
    from: () => { const call = { op: '', args: [] as unknown[] }; calls.push(call); const b: Record<string, unknown> = {};
      for (const op of ['update', 'upsert', 'eq', 'is', 'select']) b[op] = (...a: unknown[]) => { if (op === 'update' || op === 'upsert') call.op = op; call.args.push(op, ...a); return b; };
      (b as { then: unknown }).then = (res: (v: unknown) => void) => res({ data: [], error: null }); return b; },
  };
  const acc = account_saves(client as never, 'u1', 'a@x');
  await assert.rejects(acc.save_draft(draft({ save_token: 'n' }), { token: 'seen' }), DraftChangedError);
  assert.equal(calls[0].op, 'update');
  assert.ok(calls[0].args.includes('payload->>save_token') && calls[0].args.includes('seen'));
  await acc.save_draft(draft({ id: 'new' }));
  assert.equal(calls[1].op, 'upsert');
});

test('원산지 "Korea, Rep."·"Rep. of Korea"·"KOREA (REP.)"는 한국, 북한 표기는 한국이 아니다', () => {
  for (const v of ['Korea, Rep.', 'Rep. of Korea', 'KOREA (REP.)']) { assert.equal(is_korea_origin(v), true, v); assert.equal(origin_kind(v), 'korea', v); }
  for (const v of ['North Korea', 'Korea, Dem. Rep.', 'DPRK', 'Korea (KP)']) assert.equal(is_korea_origin(v), false, v);
});
