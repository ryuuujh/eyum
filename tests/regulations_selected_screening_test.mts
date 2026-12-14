import assert from "node:assert/strict";
import { test } from "node:test";
import { screening_requests } from "../src/features/regulations/screening_requests.ts";

function controlled_requests() {
  const calls: { key: string; signal: AbortSignal; resolve: (value: string) => void; reject: (error: Error) => void }[] = [];
  const requests = screening_requests<string>((key, signal) => new Promise((resolve, reject) => {
    calls.push({ key, signal, resolve, reject });
  }));
  return { requests, calls };
}

test("두 제품이 같은 HS를 쓰면 한 번만 조회하고, 한 요청의 실패와 재시도는 다른 결과를 보존한다", async () => {
  const { requests, calls } = controlled_requests();
  requests.select(["190190", "190190"]);
  requests.select(["190190", "210690"]);
  assert.deepEqual(calls.map((call) => call.key), ["190190", "210690"]);

  calls[1].reject(new Error("unavailable"));
  await Promise.resolve();
  assert.deepEqual(requests.snapshot().get("210690"), { status: "failed" });
  calls[0].resolve("후보 10개");
  await Promise.resolve();
  requests.reload("210690");
  requests.reload("210690");
  assert.equal(calls.length, 3);
  assert.equal(requests.snapshot().has("210690"), false);
  assert.deepEqual(requests.snapshot().get("190190"), { status: "ready", value: "후보 10개" });
  calls[2].resolve("후보 1개");
  await Promise.resolve();
  assert.deepEqual(requests.snapshot().get("210690"), { status: "ready", value: "후보 1개" });
});

test("한 제품에서 새 검토를 시작하면 그 제품의 상세만 다시 읽는다", async () => {
  const { requests, calls } = controlled_requests();
  requests.select(["A", "B"]);
  calls[0].resolve("A의 기존 제품 정보");
  calls[1].resolve("B의 제품 정보");
  await Promise.resolve();
  requests.reload("A");
  assert.deepEqual(calls.map((call) => call.key), ["A", "B", "A"]);
  assert.equal(requests.snapshot().has("A"), false);
  assert.deepEqual(requests.snapshot().get("B"), { status: "ready", value: "B의 제품 정보" });
  calls[2].resolve("A의 변경된 제품 정보");
  await Promise.resolve();
  assert.deepEqual(requests.snapshot().get("A"), { status: "ready", value: "A의 변경된 제품 정보" });
});

test("목록에서 빠진 요청을 취소하고 같은 키를 다시 선택해도 이전 응답은 표시하지 않는다", async () => {
  const { requests, calls } = controlled_requests();
  requests.select(["A", "B"]);
  requests.select(["B"]);
  assert.equal(calls[0].signal.aborted, true);
  assert.equal(calls[1].signal.aborted, false);
  requests.select(["A", "B"]);
  calls[2].resolve("다시 선택한 A");
  calls[0].resolve("이전 A");
  await Promise.resolve();
  assert.deepEqual(requests.snapshot().get("A"), { status: "ready", value: "다시 선택한 A" });
  requests.select([]);
  calls[1].reject(new Error("취소 직후 도착한 B"));
  await Promise.resolve();
  assert.equal(requests.snapshot().size, 0);
});
