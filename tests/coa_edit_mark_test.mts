// 보관함 '수정' 표시 기준 (2026-12-13 담당자 요청): 임시저장 단계의 수정은 보이지 않고, 검수 완료한 번역본의 내용이 바뀌었을 때만
import assert from "node:assert/strict";
import test from "node:test";

import { shows_edited } from "../src/features/certificates/coa_edit_mark.ts";

test("수정 표시: 검수 완료한 적이 없으면(임시저장본) 내용을 고쳤어도 보이지 않는다", () => {
  assert.equal(shows_edited({ edited_at: "2026-12-13T03:06:00.000Z", approved_at: null }), false);
});

test("수정 표시: 고친 적이 없으면 보이지 않는다", () => {
  assert.equal(shows_edited({ approved_at: "2026-12-13T03:06:00.000Z" }), false);
  assert.equal(shows_edited({ edited_at: null, approved_at: "2026-12-13T03:06:00.000Z" }), false);
});

test("수정 표시: 임시저장본을 고친 뒤 검수 완료하면(수정이 검수 완료보다 앞) 보이지 않는다", () => {
  assert.equal(shows_edited({ edited_at: "2026-12-13T03:06:00.120Z", approved_at: "2026-12-13T03:06:00.480Z" }), false);
  // 팀 DB가 돌려주는 시각 모양(마이크로초·+00:00)
  assert.equal(shows_edited({ edited_at: "2026-12-13T03:06:00.120345+00:00", approved_at: "2026-12-13T03:06:00.480911+00:00" }), false);
});

test("수정 표시: 검수 완료한 번역본을 고쳐 다시 검수 완료하면(두 시각이 같음) 보인다", () => {
  assert.equal(shows_edited({ edited_at: "2026-12-13T03:06:00.480Z", approved_at: "2026-12-13T03:06:00.480Z" }), true);
  assert.equal(shows_edited({ edited_at: "2026-12-13T03:06:00.480911+00:00", approved_at: "2026-12-13T03:06:00.480911+00:00" }), true);
});

test("수정 표시: 검수 완료 뒤 고쳐서 저장하면(수정이 뒤) 보인다", () => {
  assert.equal(shows_edited({ edited_at: "2026-12-14T09:00:00.000Z", approved_at: "2026-12-13T03:06:00.000Z" }), true);
});

test("수정 표시: 읽을 수 없는 시각이면 보이지 않는다", () => {
  assert.equal(shows_edited({ edited_at: "x", approved_at: "2026-12-13T03:06:00.000Z" }), false);
});
