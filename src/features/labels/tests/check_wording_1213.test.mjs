// 2026-12-13(담당자 결정): 확인 설명에는 표시 조건만 적는다. 진행 안내(확인 후 체크·직접 추가·제품 관리에 등록·체크 대신 직접 입력·모두 맞으면 체크·다르면 수정)는 쓰지 않는다.
// "해당 없음" 확인의 "체크 시 … 라벨에서 제외"와 SG 영양정보 패널 빼기 확인은 체크하면 일어나는 일을 설명하는 문구라 예외다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { output_checks } from '../services/output_checks.ts';

test('모든 확인 설명에 진행 안내 줄이 없다', () => {
  const ctxs = [{ sg_nutrition_held: false }, { sg_nutrition_held: true, frozen: true, gluten_free_claim: true, sg_nip_duty_none: true, empty_conditional: ['instructions', 'storage'], storage_conditional: true }];
  const banned = /확인 후 체크|직접 추가|직접 입력|제품 관리에 등록|모두 맞으면 체크|다르면 제품 관리|생략 대상 아님|이면 체크$/;
  for (const c of ['fr', 'sg']) for (const p of ['unit', 'outer']) for (const ctx of ctxs)
    for (const x of output_checks(c, p, ctx)) for (const line of x.label.split(' · ')) assert.ok(!banned.test(line), `${c} ${p} ${x.id}: ${line}`);
});
