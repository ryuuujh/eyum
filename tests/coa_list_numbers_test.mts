// 번호로 시작하는 줄을 AI가 글머리표로 읽어 번호를 떼었을 때 원문 줄을 보고 번호를 되돌린다 (2026-12-13 담당자 지적)
import assert from "node:assert/strict";
import test from "node:test";

import { check_against_source, with_list_numbers, type DocBlock } from "../src/features/certificates/coa_document.ts";

const text = (id: string, kind: "bullet" | "paragraph" | "heading", source: string, target: string): DocBlock => ({ id, kind, source, target }) as DocBlock;
const original = ["비고", "1. 본 성적서의 시험 결과는 의뢰인이 제출한 시료에 한하여 유효합니다.", "2. 모든 결과는 두 번 반복 측정한 값의 평균입니다.", "(3) 나트륨 결과의 측정불확도는 ± 12 mg/100 g입니다.", "④ 시료는 실온에서 보관하였습니다."].join("\n");

test("번호 줄: 글머리표로 온 줄에 번호를 되돌리고 문단으로 바꾼다", () => {
  const blocks = [
    text("h", "heading", "비고", "Remarks"),
    text("a", "bullet", "본 성적서의 시험 결과는 의뢰인이 제출한 시료에 한하여 유효합니다.", "The test results are valid only for the sample submitted by the client."),
    text("b", "bullet", "모든 결과는 두 번 반복 측정한 값의 평균입니다.", "All results are the mean of duplicate measurements."),
    text("c", "paragraph", "나트륨 결과의 측정불확도는 ± 12 mg/100 g입니다.", "The measurement uncertainty of the sodium result is ± 12 mg/100 g."),
    text("d", "bullet", "시료는 실온에서 보관하였습니다.", "The sample was stored at room temperature."),
  ];
  const out = with_list_numbers(blocks, original);
  assert.deepEqual(out.map((block) => block.kind), ["heading", "paragraph", "paragraph", "paragraph", "paragraph"]);
  assert.equal(out[1].source, "1. 본 성적서의 시험 결과는 의뢰인이 제출한 시료에 한하여 유효합니다.");
  assert.equal(out[1].target, "1. The test results are valid only for the sample submitted by the client.");
  assert.equal(out[2].target, "2. All results are the mean of duplicate measurements.");
  assert.equal(out[3].target, "(3) The measurement uncertainty of the sodium result is ± 12 mg/100 g.");
  assert.equal(out[4].source, "④ 시료는 실온에서 보관하였습니다.");
});

test("번호 줄: 되돌린 뒤에는 원본 대조에서 번호가 빠졌다는 경고가 없다", () => {
  const blocks = [
    text("a", "bullet", "본 성적서의 시험 결과는 의뢰인이 제출한 시료에 한하여 유효합니다.", "The test results are valid only for the sample submitted by the client."),
    text("b", "bullet", "모든 결과는 두 번 반복 측정한 값의 평균입니다.", "All results are the mean of duplicate measurements."),
  ];
  const source = original.split("\n").slice(1, 3).join("\n");
  const before = check_against_source(source, blocks);
  const after = check_against_source(source, with_list_numbers(blocks, source));
  assert.ok(before.available && before.count > 0, "되돌리기 전에는 번호가 빠져 경고가 있다");
  assert.equal(after.count, 0);
});

test("번호 줄: 이미 번호가 있는 줄·번호 없는 원본 줄·표는 그대로", () => {
  const kept = text("a", "paragraph", "1. 본 성적서의 시험 결과는 의뢰인이 제출한 시료에 한하여 유효합니다.", "1. The test results are valid only for the sample.");
  const plain = text("b", "bullet", "원본에 번호 없이 적힌 줄입니다.", "A line printed without a number.");
  const out = with_list_numbers([kept, plain], `${original}\n• 원본에 번호 없이 적힌 줄입니다.`);
  assert.deepEqual(out, [kept, plain]);
});

test("번호 줄: 쪽 너비에서 줄이 바뀐 긴 줄은 첫 줄로 맞춘다", () => {
  const source = "3. Il n'existe pas de spécification pour l'arsenic total ; la conformité a été évaluée à partir du résultat de l'arsenic\ninorganique.";
  const block = text("a", "bullet", "Il n'existe pas de spécification pour l'arsenic total ; la conformité a été évaluée à partir du résultat de l'arsenic inorganique.", "총비소에는 기준이 없습니다.");
  const out = with_list_numbers([block], source);
  assert.equal(out[0].kind, "paragraph");
  assert.equal(out[0].target, "3. 총비소에는 기준이 없습니다.");
});

test("번호 줄: 같은 글이 두 줄이면 어느 번호인지 알 수 없어 그대로, 원본 글자가 없어도 그대로", () => {
  const twice = "1. 해당 없음으로 판정하였습니다.\n2. 해당 없음으로 판정하였습니다.";
  const blocks = [text("a", "bullet", "해당 없음으로 판정하였습니다.", "Judged as not applicable."), text("b", "bullet", "해당 없음으로 판정하였습니다.", "Judged as not applicable.")];
  assert.deepEqual(with_list_numbers(blocks, twice), blocks);
  assert.deepEqual(with_list_numbers(blocks, null), blocks);
});
