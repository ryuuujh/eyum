// PR #51 재검토 뒤 같은 문제 점검: develop에 들어온 C/I·P/L '이어서 할 작업' 함수를 HOME 카드에 연결했는지,
// C/I·P/L 계약(list_incomplete_work(owner))대로 로그인한 사람의 초안만 HOME에 오는지 확인한다.
// node --import ./tests/ts_resolve_hook.mjs --test tests/home_cipl_link_test.mts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const card = readFileSync(new URL("../src/features/home/work_items_card.tsx", import.meta.url), "utf8");

test("HOME 카드가 C/I·P/L 공급자를 로그인 이메일 기준 소유자로 부른다", () => {
  assert.match(card, /^import \* as cipl_work from "\.\.\/export_documents\/home_work_items";$/m);
  assert.match(card, /cipl_work\.list_incomplete_work\(cipl_work\.draft_owner\(email\)\)/);
  assert.match(card, /load_work_items\(\[\.\.\.providers, cipl_provider\(email\)\]\)/);
  assert.match(card, /\}, \[account_key, email, retry\]\);/, "계정 이메일이 바뀌면 다시 읽는다");
});

test("로그인한 사람의 C/I·P/L 임시 초안만, 저장(완료)·다른 사람 초안은 빼고 HOME 형식으로", async () => {
  const store = new Map<string, string>();
  (globalThis as unknown as { window: unknown }).window = { localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) } };
  const { list_incomplete_work, draft_owner } = await import("../src/features/export_documents/home_work_items.ts");
  const { load_work_items } = await import("../src/features/home/work_items_load.ts");
  const { prepare_work_items } = await import("../src/features/home/work_items_card.tsx");
  const draft = (id: string, owner: string, status: string) => ({ id, owner, status, country: "sg", title: `초안 ${id}`, saved_at: "2026. 12. 10. 오후 3:12:05", product_codes: [], item_names: {}, doc: { items: {}, accessories: {} } });
  store.set("eyum_export_documents_drafts_v1", JSON.stringify([draft("d1", "a@eyum.kr", "temp"), draft("d2", "a@eyum.kr", "saved"), draft("d3", "b@eyum.kr", "temp"), draft("d4", "이 브라우저", "temp")]));
  const of = async (email: string | null) => prepare_work_items((await load_work_items([{ label: "C/I·P/L", list_incomplete: () => list_incomplete_work(draft_owner(email)) }])).items).map((item) => item.work_id);
  assert.deepEqual(await of("a@eyum.kr"), ["d1"], "내 임시 초안만 (저장한 초안·다른 사람 초안 제외)");
  assert.deepEqual(await of("b@eyum.kr"), ["d3"]);
  assert.deepEqual(await of(null), ["d4"], "로그인 전이면 CI/PL 화면처럼 '이 브라우저' 초안");
  const [item] = prepare_work_items(list_incomplete_work(draft_owner("a@eyum.kr")));
  assert.equal(item.resume_url, "/export_documents?country=sg&draft=d1");
  assert.equal(item.country_code, "SG");
});
