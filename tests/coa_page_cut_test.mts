// 쪽이 넘어가는 자리 계산 (coa_page_lines cuts_of). 실제 DB·AI 호출 없음
import assert from "node:assert/strict";
import { test } from "node:test";
import { cuts_of, type Atom } from "../src/features/certificates/coa_page_lines.ts";

const page = ((297 - 30) * 96) / 25.4;
const text = (top: number, height: number, line: number): Atom => ({ top, bottom: top + height, kind: "text", line });

test("쪽 끝에 걸친 한 줄짜리 글은 줄 가운데가 아니라 줄 앞에서 넘어간다 (실제 줄이 계산한 줄 높이보다 클 때)", () => {
  // 계산한 줄 높이 19px, 실제 칸 높이 24px, 쪽 끝까지 남은 자리 21px: 전에는 19px 지점(줄 가운데)에서 잘렸다
  const top = page - 21;
  assert.deepEqual(cuts_of([text(0, top, 19), text(top, 24, 19)]).map((cut) => cut.y), [top]);
});

test("여러 줄 글은 들어가는 줄까지 이번 쪽 (줄 경계에서 넘어감)", () => {
  // 실제 줄 높이 20px인 5줄 글(계산한 줄 높이 19px), 쪽 끝까지 45px 남음 → 2줄 뒤(40px)에서
  const top = page - 45;
  assert.deepEqual(cuts_of([text(top, 100, 19)]).map((cut) => Math.round(cut.y - top)), [40]);
});

test("쪽 안에 다 들어가면 넘어가지 않는다", () => {
  assert.deepEqual(cuts_of([text(0, 500, 19), text(500, 19, 19)]), []);
});
