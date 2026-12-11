// 12/10 PR #53 후속: 저장 불가 상태에서 "저장 가능" 안내가 함께 나오지 않는지 검증한다. 저장 버튼 활성 조건·최종 저장 차단은 바꾸지 않는다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
// @ts-expect-error -- 확장자 명시
import { save_hint } from '../services/save_hint.ts';
// @ts-expect-error -- 확장자 명시
import { store_view } from '../services/store_readiness.ts';

// 화면과 같은 방식으로 저장소 상태 → can_save·notice 계산(label_workspace: can_save = work_repo && works_view.save)
const view = (probe, runtime = null) => { const v = store_view('works', probe, runtime); return { can_save: v.list && v.save, works_notice: v.notice }; };
const base = { selected: true, missing: 3, input_errors: 0, final_gate: 0 };
const promises = (t) => /저장 가능|임시저장 가능/.test(t);

test('저장 DB 미적용·함수 미적용·권한 없음: 필수 입력 안내에 "저장 가능"을 쓰지 않고, 입력 누락 사실만 남긴다', () => {
  for (const kind of ['not_deployed', 'rpc_missing', 'permission']) {
    const v = view(kind), h = save_hint({ ...base, ...v });
    assert.equal(v.can_save, false, kind);
    assert.equal(h, '빨간 칸 3개 미입력', kind);
    assert.ok(!promises(h), kind);
    assert.ok(!promises(save_hint({ ...base, missing: 0, input_errors: 2, final_gate: 4, ...v })), kind + ': 오류·최종 저장 차단 안내도 저장 가능을 약속하지 않음');
    assert.ok(v.works_notice.includes('저장') || v.works_notice.includes('권한'), kind + ': 저장 불가 사유는 저장소 안내가 계속 보여 줌');
  }
  assert.equal(save_hint({ ...base, missing: 0, input_errors: 0, final_gate: 2, ...view('not_deployed') }), '', '최종 저장 전 해결 항목 → 임시저장 가능 문구 숨김');
});

test('연결 실패·로그인 필요·상태 확인 불가: 저장 성공을 약속하는 문구를 쓰지 않는다(저장 버튼 활성 조건은 기존 그대로)', () => {
  for (const kind of ['network', 'auth', 'error']) {
    const v = view(kind), h = save_hint({ ...base, ...v });
    assert.ok(v.works_notice, kind);
    assert.ok(!promises(h), `${kind}: ${h}`);
    assert.equal(h, '빨간 칸 3개 미입력');
  }
  assert.equal(view('network').can_save, true, '기존 판정 유지: 연결 실패는 저장 시도 자체는 막지 않음(실패는 시도 결과로 안내)');
  // 로그인 안 됨·저장소 없음
  assert.equal(save_hint({ ...base, can_save: false, works_notice: undefined }), '빨간 칸 3개 미입력');
});

test('DB 정상: 필수 입력 누락·오류·최종 저장 차단·완료 안내는 기존과 같다', () => {
  const ok = view('unverified');
  assert.deepEqual(ok, { can_save: true, works_notice: '' });
  assert.equal(save_hint({ ...base, ...ok }), '빨간 칸 3개 입력 시 저장 가능');
  assert.equal(save_hint({ ...base, missing: 0, input_errors: 2, ...ok }), '라벨 필수 사항 입력 오류 2건 수정 시 저장 가능');
  assert.equal(save_hint({ ...base, missing: 0, final_gate: 3, ...ok }), '최종 저장 전 해결 항목 3종 · 임시저장 가능');
  assert.equal(save_hint({ ...base, missing: 0, ...ok }), '', '필수 입력 완료·차단 없음: 안내 없음');
  assert.equal(save_hint({ ...base, selected: false, ...ok }), '', '제품 미선택');
  const checking = view(undefined);   // 확인 중도 기존 안내 유지
  assert.equal(save_hint({ ...base, ...checking }), '빨간 칸 3개 입력 시 저장 가능');
});

test('저장 조건 완화·우회 없음: 버튼 활성 조건과 최종 저장 차단 코드는 그대로고, 안내 함수만 교체됨', () => {
  const src = fs.readFileSync(new URL('../components/label_workspace.tsx', import.meta.url), 'utf8');
  assert.ok(src.includes('const can_save = Boolean(work_repo) && (works_view?.save ?? true);'));
  assert.ok(src.includes('disabled={!can_save||!output||blocked||stale||source_conflicts.length>0||final_blocked}'));
  assert.ok(!src.includes('save_hint('),'2026-12-11(담당자 요청 "라벨 밑에 … 이런 거 다 빼"): 라벨 밑 저장 안내 삭제(빨간 칸·[저장] 버튼 설명으로 대신)');
  assert.ok(!src.includes('입력 시 저장 가능`:selected&&input_errors'), '이전 조합 문구가 남아 있지 않음');
});
