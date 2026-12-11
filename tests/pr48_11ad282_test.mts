// PR #48 11ad282 재확인 반영 (2026-12-10): Packing List 제목에서 주문 집계 종료, 다른 계정 값 이관 실패 시 공통 자리 보존
// node --import ./tests/ts_resolve_hook.mjs --test tests/pr48_11ad282_test.mts
import assert from 'node:assert/strict';
import test from 'node:test';
import { grid_from_csv, parse_pi } from '@/features/export_documents/pi_import';
import { fresh_store } from '@/features/export_documents/defaults';
import { STORE_KEY, load_store, owner_store_key, save_store } from '@/features/export_documents/storage';

const csv = (t: string) => parse_pi(grid_from_csv(t), 'fr').items.map((i) => [i.name, i.qty]);

test('1. 주문표 바로 아래 같은 열 제목의 Packing List는 더하지 않는다', () => {
  const pl = 'Description,Qty (PCS)\nRice Cake,10\nPacking List,\nDescription,Qty (PCS)\nRice Cake,10\n';
  assert.deepEqual(csv(pl), [['Rice Cake', 10]]);
  // 제목 표기 변형: 대문자·콜론·한국어·P/L
  for (const title of ['PACKING LIST', 'Packing List:', '포장명세서', 'P/L', 'Packing Details'])
    assert.deepEqual(csv(`Description,Qty\nRice Cake,10\n${title},\nDescription,Qty\nRice Cake,10\n`), [['Rice Cake', 10]], title);
  // 페이지 나눔으로 머리글만 되풀이되는 주문표는 계속 읽는다
  assert.deepEqual(csv('Description,Qty\nRice Cake,10\nDescription,Qty\nNoodles,2\n'), [['Rice Cake', 10], ['Noodles', 2]]);
  // 품명에 Packing이 들어간 품목은 끊지 않는다 (수량이 있음)
  assert.deepEqual(csv('Description,Qty\nRice Cake,10\nPacking List,3\n'), [['Rice Cake', 10], ['Packing List', 3]]);
});

test('2. 다른 계정 값을 옮길 공간이 없으면 공통 자리를 덮지 않는다', () => {
  const rows = new Map<string, string>();
  let budget = Infinity;
  const used = () => [...rows].reduce((n, [k, v]) => n + k.length + v.length, 0);
  const local = {
    getItem: (k: string) => rows.get(k) ?? null,
    setItem(k: string, v: string) { const b = rows.get(k); rows.set(k, String(v)); if (used() <= budget) return; if (b === undefined) rows.delete(k); else rows.set(k, b); throw new Error('QuotaExceededError'); },
    removeItem: (k: string) => { rows.delete(k); },
  };
  (globalThis as unknown as { window: unknown }).window = { localStorage: local, sessionStorage: { getItem: () => '1', setItem() {} } };
  const a = fresh_store(); a.doc.buyer.company = 'Original A buyer';
  local.setItem(STORE_KEY, JSON.stringify({ ...a, owner: 'A' }));
  const b = load_store('B'); b.doc.buyer.company = 'B buyer';
  budget = used() + owner_store_key('B').length + JSON.stringify({ ...b, owner: 'B', saved_ms: Date.now() }).length + 5;
  assert.equal(save_store(b, 'B'), false);
  assert.equal(JSON.parse(rows.get(STORE_KEY)!).owner, 'A');
  assert.equal(load_store('A').doc.buyer.company, 'Original A buyer');
  // B는 자기 자리에 저장된 값으로 이어 쓴다
  assert.equal(load_store('B').doc.buyer.company, 'B buyer');
});
