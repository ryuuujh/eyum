// 12/11 도착지·양하항 후보: 빈 칸이면 나라별 유명한 곳, 입력하면 유명한 곳 먼저 (Node 24, 네트워크 없음)
import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, readFileSync } from 'node:fs';
const { FAMOUS_PLACES, match_places } = await import('@/features/export_documents/places');

const items = [
  ['JPABA', 'ABASHIRI', 'p'], ['JPTYO', 'TOKYO', 'pa'], ['JPNGO', 'NAGOYA, AICHI', 'pa'], ['JPKNG', 'KITANAGOYA', 'p'],
  ['JPYOK', 'YOKOHAMA', 'p'], ['JPOSA', 'OSAKA', 'pa'], ['JPHND', 'TOKYO', 'a'], ['JPZZZ', 'ZAO', ''],
] as never;
const v = (r: { value: string }[]) => r.map((x) => x.value);

test('빈 칸: 유명한 곳 순서대로 (목록에 있는 것만), 같은 이름은 하나로 합치고 종류도 합침', () => {
  const r = match_places(items, '', 20, 'jp');
  assert.deepEqual(v(r), ['TOKYO', 'YOKOHAMA', 'OSAKA', 'NAGOYA, AICHI']);
  assert.equal(r[0].label, '항구·공항');
});

test('빈 칸 · 유명한 곳 목록이 없는 나라: 항구·공항 → 항구 → 공항 순, 그 밖의 지명은 빼고', () => {
  assert.deepEqual(v(match_places(items, '', 20, 'zz')), ['NAGOYA, AICHI', 'OSAKA', 'TOKYO', 'ABASHIRI', 'KITANAGOYA', 'YOKOHAMA']);
});

test('입력: 유명한 곳 먼저, 그다음 시작하는 곳, 들어 있는 곳 · 코드로도 찾음', () => {
  assert.deepEqual(v(match_places(items, 'nagoya', 20, 'jp')), ['NAGOYA, AICHI', 'KITANAGOYA']);
  assert.deepEqual(v(match_places(items, 'o', 20, 'jp')), ['TOKYO', 'YOKOHAMA', 'OSAKA', 'NAGOYA, AICHI', 'KITANAGOYA', 'ZAO']);
  assert.deepEqual(v(match_places(items, 'JPABA', 20, 'jp')), ['ABASHIRI']);
});

const file = 'private_data/unlocode_places.json';
test('유명한 곳 이름이 모두 UN/LOCODE 목록에 있음 (목록 파일이 있는 컴퓨터에서만)', { skip: !existsSync(file) }, () => {
  const D = JSON.parse(readFileSync(file, 'utf8')).countries as Record<string, [string, string, string, string][]>;
  const miss = Object.entries(FAMOUS_PLACES).flatMap(([c, names]) => names.filter((n) => !(D[c] ?? []).some((r) => r[1] === n)).map((n) => `${c}:${n}`));
  assert.deepEqual(miss, []);
});
