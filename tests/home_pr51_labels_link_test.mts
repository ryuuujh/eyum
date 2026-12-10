// PR #51 재검토: develop에 들어온 라벨링 '이어서 할 작업' 함수를 HOME 카드에 연결했는지, 계약(refresh가 목록을 돌려줌)을 감싸 부르는지.
// node --import ./tests/ts_resolve_hook.mjs --test tests/home_pr51_labels_link_test.mts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { load_work_items } from "../src/features/home/work_items_load.ts";

const card = readFileSync(new URL("../src/features/home/work_items_card.tsx", import.meta.url), "utf8");
const providers = card.slice(card.indexOf("const providers"), card.indexOf("];", card.indexOf("const providers")));

test("HOME 이어서 할 작업 공급자에 라벨링·CoA 번역이 들어 있다", () => {
  assert.match(card, /^import \* as labels_work from "\.\.\/labels\/home_work_items";$/m);
  assert.match(providers, /label: "라벨링", list_incomplete: labels_work\.list_incomplete_work/);
  assert.match(providers, /label: "CoA 번역"/);
});

test("refresh가 목록을 돌려주는 탭도 HOME은 refresh 뒤 list로 읽는다 (라벨링 계약)", async () => {
  let refreshed = false;
  const item = { work_id: "k1", work_type: "labeling", title: null, product_name: "가상 떡볶이", country_code: "SG", status: "in_progress", last_action: null, last_saved_at: "2026-12-10T01:00:00.000Z", resume_url: "/labels?country=SG&work=k1" };
  const refresh_returning_list = async () => { refreshed = true; return [item]; };
  const result = await load_work_items([{ label: "라벨링", list_incomplete: () => (refreshed ? [item] : []), refresh: async () => { await refresh_returning_list(); } }] as never);
  assert.equal(refreshed, true);
  assert.deepEqual(JSON.stringify(result).includes("가상 떡볶이"), true);
});
