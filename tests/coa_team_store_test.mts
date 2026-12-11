// CoA 팀 DB 저장소(src/features/certificates/coa_db.ts)의 읽기·저장 흐름을 가짜 Supabase 클라이언트로 확인한다 (실제 DB에는 연결하지 않음).
// node --import ./tests/ts_resolve_hook.mjs --test tests/coa_team_store_test.mts
import assert from "node:assert/strict";
import { test } from "node:test";
import { CoaAccountChanged, CoaLoginRequired, CoaStoreError, create_coa_db } from "../src/features/certificates/coa_db.ts";
import { pending_key, pending_of } from "../src/features/certificates/coa_pending.ts";

type Row = Record<string, unknown>;
function fake() {
  const tables: Record<string, Row[]> = { coa_originals: [], coa_files: [], coa_translations: [] };
  const objects = new Map<string, Blob>();
  const log: string[] = [];
  let session: { user: { id: string; user_metadata: Row } } | null = { user: { id: "u1", user_metadata: { display_name: "주상준" } } };
  const me = () => session?.user.id ?? "";
  // DB 행 보안 흉내: 번역본은 저장한 결과(shared)거나 내가 만든 것만 보이고 고칠 수 있다 (20261210000200)
  const allowed = (table: string, row: Row) => table !== "coa_translations" || row.shared === true || row.created_by === me();
  const fail: { rpc?: string; code?: string; message?: string } = {};
  const stamp = () => new Date().toISOString();
  function query(table: string) {
    const state: { op: string; values?: Row; filters: ((row: Row) => boolean)[]; single?: boolean; range?: [number, number]; columns?: string } = { op: "select", filters: [] };
    const run = () => {
      log.push(`${state.op} ${table}${state.op === "update" || state.op === "insert" ? ` ${Object.keys(state.values ?? {}).sort().join(",")}` : ""}`);
      if (state.op === "insert") {
        const row: Row = { ...state.values, created_by: me(), updated_by: me(), created_at: stamp(), updated_at: stamp(), deleted_at: null, approved_at: null, approved_by: null, pages_confirmed: [], edited_at: null };
        if (table === "coa_translations") {
          row.shared = false;
          if (tables[table].some((item) => item.original_id === row.original_id && item.target_lang === row.target_lang && !item.deleted_at && item.shared !== true && item.created_by === me())) {
            return { data: null, error: { code: "23505", message: 'duplicate key value violates unique constraint "coa_translations_live_draft"' } };
          }
        }
        tables[table].push(row);
        return { data: row, error: null };
      }
      let rows = tables[table].filter((row) => allowed(table, row) && state.filters.every((f) => f(row)));
      if (state.op === "update") for (const row of rows) Object.assign(row, state.values, { updated_at: stamp() });
      if (state.range) rows = rows.slice(state.range[0], state.range[1] + 1);
      return { data: state.single ? (rows[0] ?? null) : rows, error: null };
    };
    const builder: Record<string, unknown> = {
      select(columns?: string) { state.columns = columns; return builder; },
      insert(values: Row) { state.op = "insert"; state.values = values; return builder; },
      update(values: Row) { state.op = "update"; state.values = values; return builder; },
      eq(column: string, value: unknown) { state.filters.push((row) => (column === "shared" ? row.shared === true : row[column]) === value); return builder; },
      is(column: string, value: unknown) { state.filters.push((row) => (row[column] ?? null) === value); return builder; },
      in(column: string, values: unknown[]) { state.filters.push((row) => values.includes(row[column])); return builder; },
      order() { return builder; },
      range(from: number, to: number) { state.range = [from, to]; return builder; },
      single() { state.single = true; return builder; },
      maybeSingle() { state.single = true; return builder; },
      then(resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) { return Promise.resolve().then(run).then(resolve, reject); },
    };
    return builder;
  }
  const client = {
    from: (table: string) => query(table),
    async rpc(name: string, args?: Row) {
      log.push(`rpc ${name}`);
      if (fail.rpc === name) return { data: null, error: { code: fail.code, message: fail.message } };
      if (name === "eyum_member_names") return { data: [{ user_id: "u2", display_name: "유정현" }], error: null };
      if (name === "coa_register_original") {
        const o = args!.p_original as Row; const f = args!.p_file as Row;
        if (!objects.has(`${o.id}/${f.id}`)) return { data: null, error: { code: "22023", message: "object missing" } };
        tables.coa_files.push({ id: f.id, original_id: o.id, file_name: f.file_name, mime_type: f.mime_type, size_bytes: f.size_bytes });
        tables.coa_originals.push({ ...o, current_file_id: f.id, file_hash: f.file_hash, created_by: "u1", created_at: stamp(), updated_at: stamp(), deleted_at: null });
        return { data: o.id, error: null };
      }
      if (name === "coa_approve_translation") {
        const t = tables.coa_translations.find((row) => row.id === args!.p_id)!;
        if (t.shared !== true && t.created_by !== me()) return { data: null, error: { code: "42501", message: "not allowed" } };
        const o = tables.coa_originals.find((row) => row.id === t.original_id)!;
        if (o.current_file_id !== args!.p_file_id) return { data: null, error: { code: "40001", message: "original file changed" } };
        // 내 임시 저장본이면 같은 원본·언어의 저장한 결과에 덮어쓰고 임시 저장본은 삭제 표시 (없으면 이 행이 저장한 결과)
        const target = t.shared === true ? t : (tables.coa_translations.find((row) => row.shared === true && !row.deleted_at && row.original_id === t.original_id && row.target_lang === t.target_lang) ?? t);
        Object.assign(target, { blocks: args!.p_blocks, pages_confirmed: args!.p_pages_confirmed, status: "approved", shared: true, history: args!.p_history, label: t.label, note: t.note, country_code: t.country_code, ai_model: t.ai_model, approved_by: me(), approved_at: stamp(), updated_by: me() });
        if (target !== t) t.deleted_at = stamp();
        return { data: target.id, error: null };
      }
      return { data: null, error: { message: "unknown rpc" } };
    },
    storage: {
      from: () => ({
        async upload(path: string, body: Blob) { log.push(`upload ${body.type}`); objects.set(path, body); return { data: { path }, error: null }; },
        async download(path: string) { log.push("download"); const found = objects.get(path); return found ? { data: found, error: null } : { data: null, error: { message: "not found" } }; },
        async remove(paths: string[]) { log.push("remove"); for (const path of paths) objects.delete(path); return { data: [], error: null }; },
      }),
    },
    auth: {
      onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; },
      getSession: async () => ({ data: { session }, error: null }),
    },
  };
  return { client, tables, objects, log, fail, sign_out() { session = null; }, sign_in(id: string, name: string) { session = { user: { id, user_metadata: { display_name: name } } }; } };
}

const pdf = "application/pdf";
const original_of = (id: string) => ({
  id, product_code: "P-1", product_name: "고추장", title: "성적서", file_name: "coa.pdf", mime: pdf, size: 4, pages: 1, read_version: 4,
  file: new Blob(["%PDF"], { type: "" }), file_hash: "a".repeat(64), source_lang: "ko", lang_by: "rule", read_status: "extracted", read_method: "pdf_text",
  read_note: "", source_text: "본문", lot: "L1", pinned: false, created_at: "x", created_by: "", updated_at: "x",
});
const translation_of = (id: string, original_id: string, status = "draft") => ({
  id, original_id, target_lang: "en", country: "SG", label: "", blocks: [{ id: "b1", kind: "paragraph", source: "가", target: "A" }], status, ai_model: null,
  created_at: "x", created_by: "", updated_at: "x", updated_by: "", approved_at: null, approved_by: null, history: [{ at: "x", by: "주상준", action: "임시 저장" }],
});

test("로그인 전: 읽기·쓰기 모두 로그인 안내", async () => {
  const f = fake();
  f.sign_out();
  const db = create_coa_db(() => f.client as never, () => {});
  await assert.rejects(db.list_originals(), (error: Error) => error instanceof CoaLoginRequired);
  await assert.rejects(db.delete_original("o1"), CoaLoginRequired);
  assert.deepEqual(f.log, []);
});

test("원본 등록 → 목록 → 파일 받기", async () => {
  const f = fake();
  let changed = 0;
  const db = create_coa_db(() => f.client as never, () => { changed += 1; });
  const stored = await db.register_original(original_of("o1") as never);
  assert.ok(stored.file_id, "파일 ID를 돌려준다");
  assert.equal(stored.created_by, "주상준");
  assert.ok(f.log.includes(`upload ${pdf}`), "앱이 정한 형식을 붙여 올린다");
  assert.equal(changed, 1);
  const list = await create_coa_db(() => f.client as never, () => {}).list_originals();
  assert.deepEqual([list[0].file_name, list[0].mime, list[0].size, list[0].lot, list[0].file.size], ["coa.pdf", pdf, 4, "L1", 0], "목록에는 파일 내용이 없다");
  const other = create_coa_db(() => f.client as never, () => {});
  const fresh = (await other.list_originals())[0];
  const blob = await other.original_file(fresh);
  assert.equal(blob.size, 4);
  await other.original_file(fresh);
  assert.equal(f.log.filter((line) => line === "download").length, 1, "한 번 받은 파일은 다시 받지 않는다");
  assert.equal((await other.list_originals())[0].file.size, 4, "받은 뒤의 목록에는 파일이 들어 있다");
});

test("원본 등록 실패하면 올린 파일을 지우고, 같은 파일이면 안내", async () => {
  const f = fake();
  Object.assign(f.fail, { rpc: "coa_register_original", code: "23505", message: "duplicate file" });
  const db = create_coa_db(() => f.client as never, () => {});
  await assert.rejects(db.register_original(original_of("o1") as never), /같은 파일이 이미 보관함에/);
  assert.equal(f.objects.size, 0);
  await assert.rejects(db.register_original({ ...original_of("o2"), mime: "application/zip" } as never), /파일 형식/);
});

test("번역본: 처음 저장·고침·검수 완료·원본 파일이 바뀌면 거절", async () => {
  const f = fake();
  const db = create_coa_db(() => f.client as never, () => {});
  const original = await db.register_original(original_of("o1") as never);
  const first = await db.save_translation(translation_of("t1", "o1") as never, null);
  assert.deepEqual([first.status, first.country, first.created_by], ["draft", "SG", "주상준"]);
  // 처음부터 검수 완료로 저장: 임시 저장으로 넣은 뒤 검수 완료 함수
  f.tables.coa_translations.length = 0;
  f.log.length = 0;
  const approved = await db.save_translation({ ...translation_of("t2", "o1", "approved"), pages_confirmed: [2] } as never, original.file_id!);
  assert.equal(f.tables.coa_translations[0].status, "approved");
  assert.deepEqual([approved.status, approved.approved_by, approved.pages_confirmed], ["approved", "주상준", [2]]);
  const insert = f.log.find((line) => line.startsWith("insert coa_translations"))!;
  assert.ok(!insert.includes("pages_confirmed") && !insert.includes("approved"), "쪽 확인·승인 열은 직접 보내지 않는다");
  assert.ok(f.log.indexOf("rpc coa_approve_translation") > f.log.indexOf(insert));
  // 저장한 결과를 다시 검수 완료: 저장한 결과는 직접 고치지 않고, 내 임시 저장본에 넣은 뒤 함수가 덮어쓴다 (PR #56 리뷰 ②)
  f.log.length = 0;
  await db.save_translation({ ...translation_of("t2", "o1", "approved"), label: "새 이름" } as never, original.file_id!);
  assert.equal(f.log.some((line) => line.startsWith("update coa_translations")), false, "저장한 결과를 직접 고치지 않는다");
  assert.ok(f.log.indexOf("rpc coa_approve_translation") > f.log.findIndex((line) => line.startsWith("insert coa_translations")));
  const live = f.tables.coa_translations.filter((row) => !row.deleted_at);
  assert.deepEqual(live.map((row) => [row.id, row.shared, row.label]), [["t2", true, "새 이름"]]);
  // 그사이 원본 파일이 바뀜
  f.tables.coa_originals[0].current_file_id = "other";
  await assert.rejects(db.save_translation(translation_of("t2", "o1", "approved") as never, original.file_id!), /원본 파일을 바꿨습니다/);
  await assert.rejects(db.save_translation(translation_of("t2", "o1", "approved") as never, null), CoaStoreError);
  // 같은 언어의 내 임시 저장본이 이미 있는데 새로 또 만들려 함 (위에서 거절된 검수의 고친 내용이 내 임시 저장본으로 남아 있음. 다른 창에서 만든 경우도 같음)
  f.tables.coa_originals[0].current_file_id = original.file_id;
  assert.equal(f.tables.coa_translations.filter((row) => row.shared !== true && !row.deleted_at).length, 1);
  await assert.rejects(db.save_translation(translation_of("t4", "o1") as never, null), /같은 언어의 내 임시 저장본이 이미/);
});

test("일부만 고치기·삭제 표시·지운 원본의 번역본 숨김", async () => {
  const f = fake();
  const db = create_coa_db(() => f.client as never, () => {});
  await db.register_original(original_of("o1") as never);
  await db.save_translation(translation_of("t1", "o1") as never, null);
  f.log.length = 0;
  const pinned = await db.update_original("o1", (current) => ({ pinned: !current.pinned }));
  assert.equal(pinned?.pinned, true);
  assert.ok(f.log.includes("update coa_originals pinned"), "바꾼 열만 보낸다");
  assert.equal(await db.update_original("none", () => ({ pinned: true })), null);
  f.log.length = 0;
  assert.equal((await db.update_original("o1", () => ({})))?.id, "o1");
  assert.ok(!f.log.some((line) => line.startsWith("update")), "바뀐 것이 없으면 보내지 않는다");
  await db.update_original("o1", () => ({ updated_at: "2026-12-10T00:00:00Z" }));
  assert.ok(f.log.includes("update coa_originals pinned"), "수정 시각만 올릴 때는 값을 그대로 다시 보낸다");
  const renamed = await db.update_translation("t1", () => ({ label: "수출용", status: "approved" as never }));
  assert.deepEqual([renamed?.label, renamed?.status], ["수출용", "draft"], "검수 완료로는 바꿀 수 없다");
  assert.equal((await db.list_translations()).length, 1);
  await db.delete_original("o1");
  assert.ok(f.tables.coa_originals[0].deleted_at, "삭제 표시만 한다");
  assert.equal((await db.list_originals()).length, 0);
  assert.equal((await db.list_translations()).length, 0, "지운 원본의 번역본은 숨긴다");
  assert.equal(f.tables.coa_translations.length, 1);
  assert.equal(await db.get_original("o1"), undefined);
});

test("PM 저장 기준: 임시 저장은 나만, 검수 완료 저장한 결과는 팀원 모두 불러오기·수정·삭제", async () => {
  const f = fake();
  const a = create_coa_db(() => f.client as never, () => {});
  const original = await a.register_original(original_of("o1") as never);
  // A(u1)의 임시 저장 → B(u2)에게 안 보임, 원본은 보임
  await a.save_translation(translation_of("t1", "o1") as never, null);
  f.sign_in("u2", "유정현");
  const b = create_coa_db(() => f.client as never, () => {});
  assert.equal((await b.list_originals()).length, 1, "원본은 등록하자마자 팀원 모두에게");
  assert.equal((await b.list_translations()).length, 0, "다른 계정의 임시 저장본은 안 보임");
  assert.equal(await b.update_translation("t1", () => ({ label: "x" })), null, "다른 계정의 임시 저장본은 못 고침");
  // A가 검수 완료 저장 → B에게 보임
  f.sign_in("u1", "주상준");
  const published = await a.save_translation({ ...translation_of("t1", "o1", "approved"), label: "A본" } as never, original.file_id!);
  assert.deepEqual([published.id, published.shared, published.shared_id, published.status], ["t1", true, "t1", "approved"]);
  f.sign_in("u2", "유정현");
  const seen = await b.list_translations();
  assert.deepEqual(seen.map((t) => [t.id, t.shared, t.label]), [["t1", true, "A본"]], "저장한 결과는 다른 계정에서도 보임");
  // B가 저장한 결과를 열어 고쳐 임시 저장 → B의 임시 저장본이 새로 생기고 저장한 결과는 그대로
  const b_draft = await b.save_translation({ ...seen[0], status: "needs_rereview", blocks: [{ id: "b1", kind: "paragraph", source: "가", target: "B" }] } as never, null);
  assert.notEqual(b_draft.id, "t1");
  assert.deepEqual([b_draft.shared, b_draft.shared_id, b_draft.created_by], [false, "t1", "유정현"]);
  assert.equal((f.tables.coa_translations.find((row) => row.id === "t1")!.blocks as { target: string }[])[0].target, "A", "저장한 결과는 그대로");
  assert.deepEqual((await b.list_translations()).map((t) => t.id), [b_draft.id], "B 화면에는 B의 임시 저장본 하나");
  // 다시 임시 저장 → 같은 임시 저장본을 고침(새로 만들지 않음)
  const again = await b.save_translation({ ...seen[0], status: "needs_rereview", label: "B본" } as never, null);
  assert.equal(again.id, b_draft.id);
  f.sign_in("u1", "주상준");
  assert.deepEqual((await a.list_translations()).map((t) => t.id), ["t1"], "A에게는 B의 임시 저장본이 안 보이고 저장한 결과가 보임");
  // B가 임시 저장본을 검수 완료 저장 → 저장한 결과(t1)에 덮어씀, 임시 저장본은 삭제 표시
  f.sign_in("u2", "유정현");
  const merged = await b.save_translation({ ...again, status: "approved", blocks: [{ id: "b1", kind: "paragraph", source: "가", target: "B2" }] } as never, original.file_id!);
  assert.deepEqual([merged.id, merged.shared, merged.label], ["t1", true, "B본"]);
  assert.ok(f.tables.coa_translations.find((row) => row.id === b_draft.id)!.deleted_at, "임시 저장본은 삭제 표시");
  f.sign_in("u1", "주상준");
  const after = await a.list_translations();
  assert.deepEqual(after.map((t) => [t.id, (t.blocks[0] as { target: string }).target]), [["t1", "B2"]], "A도 B가 저장한 결과를 불러옴");
  // A가 B가 저장한 결과를 삭제 → B 목록에서도 사라짐
  await a.delete_translation("t1");
  f.sign_in("u2", "유정현");
  assert.equal((await b.list_translations()).length, 0, "삭제하면 모든 팀원의 목록에서 사라짐");
});

// ---- PR #56 리뷰 (2026-12-11): 재현 시험 review56_storage_probe.mts의 세 경우를 고친 뒤의 기대값으로 ----
test("리뷰 ①: 조회 뒤 다른 창에서 삭제된 초안은 '임시 저장 완료'가 아니라 실패", async () => {
  const f = fake();
  const db = create_coa_db(() => f.client as never, () => {});
  await db.register_original(original_of("o1") as never);
  const draft = translation_of("t1", "o1");
  await db.save_translation(draft as never, null);
  // 저장 함수가 있는지 조회한 뒤, 고치기 직전에 다른 창에서 삭제
  const from = f.client.from;
  f.client.from = (table: string) => {
    const query = from(table);
    const update = query.update as (values: Row) => unknown;
    query.update = (values: Row) => {
      if (table === "coa_translations") f.tables.coa_translations[0].deleted_at = "deleted-in-other-tab";
      return update(values);
    };
    return query;
  };
  const changed = { ...draft, blocks: [{ ...draft.blocks[0], target: "NEW" }] };
  await assert.rejects(db.save_translation(changed as never, null), /삭제된 번역본입니다. 저장되지 않았습니다/);
  assert.equal((f.tables.coa_translations[0].blocks as Row[])[0].target, "A");
});

test("리뷰 ②: 기존 초안 검수 실패 — 안내대로 고친 내용이 임시 저장본에 있다", async () => {
  const f = fake();
  const db = create_coa_db(() => f.client as never, () => {});
  const original = await db.register_original(original_of("o1") as never);
  const draft = translation_of("t1", "o1");
  await db.save_translation(draft as never, null);
  f.fail.rpc = "coa_approve_translation";
  f.fail.message = "Internal Server Error";
  const changed = { ...draft, status: "approved", blocks: [{ ...draft.blocks[0], target: "NEW" }], history: [...draft.history, { at: "y", by: "주상준", action: "검수 완료" }] };
  await assert.rejects(db.save_translation(changed as never, original.file_id!), /검수 완료하지 못했습니다.*임시 저장본에 저장됐고/);
  const [stored] = await db.list_translations();
  // 본문은 저장됐고, 상태는 초안 그대로, 작업 기록에 '검수 완료' 줄은 없다
  assert.deepEqual([stored.blocks[0].target, stored.status, stored.history.length], ["NEW", "draft", 1]);
});

test("리뷰 ②: 검수 거절 — 저장한 결과는 본문·AI 모델 모두 그대로, 고친 내용은 내 임시 저장본에", async () => {
  const f = fake();
  const db = create_coa_db(() => f.client as never, () => {});
  const original = await db.register_original(original_of("o1") as never);
  const old = { ...translation_of("t1", "o1", "approved"), ai_model: "old-model" };
  await db.save_translation(old as never, original.file_id!);
  f.tables.coa_originals[0].current_file_id = "new-file";
  const changed = { ...old, ai_model: "new-model", blocks: [{ ...old.blocks[0], target: "NEW" }] };
  await assert.rejects(db.save_translation(changed as never, original.file_id!), /원본 파일을 바꿨습니다.*저장한 결과는 그대로/);
  const shared = f.tables.coa_translations.find((row) => row.shared === true && !row.deleted_at)!;
  assert.deepEqual([shared.ai_model, (shared.blocks as Row[])[0].target, shared.status], ["old-model", "A", "approved"]);
  const mine = f.tables.coa_translations.find((row) => row.shared !== true && !row.deleted_at)!;
  assert.deepEqual([mine.ai_model, (mine.blocks as Row[])[0].target, mine.created_by], ["new-model", "NEW", "u1"]);
  // 다른 팀원에게는 저장한 결과만 그대로 보인다
  f.sign_in("u2", "유정현");
  const [seen] = await create_coa_db(() => f.client as never, () => {}).list_translations();
  assert.deepEqual([seen.ai_model, seen.blocks[0].target], ["old-model", "A"]);
});

test("리뷰 ②: 원본 파일을 모르면 아무것도 쓰지 않고 멈춘다", async () => {
  const f = fake();
  const db = create_coa_db(() => f.client as never, () => {});
  await db.register_original(original_of("o1") as never);
  f.log.length = 0;
  await assert.rejects(db.save_translation(translation_of("t1", "o1", "approved") as never, null), /원본 파일을 확인하지 못해/);
  assert.equal(f.tables.coa_translations.length, 0);
  assert.equal(f.log.some((line) => /^(insert|update|rpc coa_approve)/.test(line)), false);
});

test("리뷰 ③: 끝난 AI 번역은 계정별로 — 같은 브라우저에서 계정을 바꿔도 섞이지 않는다", () => {
  const pending = (model: string) => ({ blocks: [], model, at: "x" });
  const rows = [
    { id: pending_key("u1", "t1"), original_id: "", pending_only: true, user_id: "u1", translation_id: "t1", pending_ai: pending("u1 것") },
    { id: pending_key("u2", "t1"), original_id: "", pending_only: true, user_id: "u2", translation_id: "t1", pending_ai: pending("u2 것") },
    // 계정 표시 없이 적힌 예전 기록, 보통 번역본 기록
    { id: "t1", original_id: "", pending_only: true, pending_ai: pending("예전") },
    { id: "t9", original_id: "o1", blocks: [] },
  ];
  assert.notEqual(pending_key("u1", "t1"), pending_key("u2", "t1"));
  assert.deepEqual([...pending_of(rows, "u1")].map(([id, one]) => [id, one.model]), [["t1", "u1 것"]]);
  assert.deepEqual([...pending_of(rows, "u2")].map(([id, one]) => [id, one.model]), [["t1", "u2 것"]]);
  assert.equal(pending_of(rows, "u3").size, 0);
  assert.equal(pending_of(rows, "").size, 0);
});

// ---- PR #56 2차 리뷰 (2026-12-11): review56_round2_probe.mts의 두 경우를 고친 뒤의 기대값으로 ----
test("2차 리뷰: 임시 저장의 조회와 쓰기 사이에 다른 창이 검수 완료 — 임시 수정은 저장한 결과에 들어가지 않고 내 임시 저장본에", async () => {
  const f = fake();
  const db = create_coa_db(() => f.client as never, () => {});
  const original = await db.register_original(original_of("o1") as never);
  const draft = translation_of("t1", "o1");
  await db.save_translation(draft as never, null);
  // 첫 고치기(update)를 쓰기 직전에 멈춰 두고, 그사이 다른 창이 같은 초안을 검수 완료한다
  const from = f.client.from;
  let pause = true;
  let resume!: () => void;
  let reached!: () => void;
  const released = new Promise<void>((resolve) => (resume = resolve));
  const at_write = new Promise<void>((resolve) => (reached = resolve));
  f.client.from = (table: string) => {
    const query = from(table);
    const update = query.update as (values: Row) => unknown;
    query.update = (values: Row) => {
      if (pause && table === "coa_translations") {
        pause = false;
        const then = query.then as (ok: (value: unknown) => unknown, bad: (reason: unknown) => unknown) => unknown;
        query.then = async (ok: (value: unknown) => unknown, bad: (reason: unknown) => unknown) => {
          reached();
          await released;
          return then(ok, bad);
        };
      }
      return update(values);
    };
    return query;
  };
  const saving = db.save_translation({ ...draft, blocks: [{ ...draft.blocks[0], target: "임시 수정" }] } as never, null);
  await at_write;
  await db.save_translation({ ...draft, status: "approved" } as never, original.file_id!);
  resume();
  const mine = await saving;
  // 내게는 내 임시 저장본(임시 수정)이 보이고, 저장한 결과는 검수한 내용 그대로
  assert.deepEqual([mine.blocks[0].target, mine.shared === true], ["임시 수정", false]);
  const shared = f.tables.coa_translations.find((row) => row.shared === true && !row.deleted_at)!;
  assert.deepEqual([shared.id, (shared.blocks as Row[])[0].target, shared.status], ["t1", "A", "approved"]);
  const own = f.tables.coa_translations.filter((row) => row.shared !== true && !row.deleted_at);
  assert.deepEqual(own.map((row) => [(row.blocks as Row[])[0].target, row.created_by]), [["임시 수정", "u1"]]);
  // 다른 팀원에게는 저장한 결과만
  f.sign_in("u2", "검토자");
  const seen = await db.list_translations();
  assert.deepEqual(seen.map((one) => [one.shared, one.blocks[0].target]), [[true, "A"]]);
});

test("2차 리뷰: 일부만 고치기도 그사이 저장한 결과가 된 초안은 건드리지 않는다", async () => {
  const f = fake();
  const db = create_coa_db(() => f.client as never, () => {});
  const original = await db.register_original(original_of("o1") as never);
  const draft = translation_of("t1", "o1");
  await db.save_translation(draft as never, null);
  let approved = false;
  const result = await db.update_translation("t1", () => {
    // 읽은 뒤 쓰기 전에 다른 창이 검수 완료
    if (!approved) {
      approved = true;
      const row = f.tables.coa_translations[0];
      Object.assign(row, { shared: true, status: "approved" });
    }
    return { label: "임시 이름" };
  });
  assert.equal(result, null);
  assert.equal(f.tables.coa_translations[0].label, "");
  void original;
});

test("2차 리뷰: 새 초안의 검수가 실패하면 임시 저장본 작업 기록에 '검수 완료' 줄이 없다", async () => {
  const f = fake();
  const db = create_coa_db(() => f.client as never, () => {});
  const original = await db.register_original(original_of("o1") as never);
  const before = { at: "x", by: "주상준", action: "AI 번역 → 초안" };
  const entry = { at: "now", by: "주상준", action: "검수 완료 → 검수 완료" };
  f.fail.rpc = "coa_approve_translation";
  f.fail.message = "Internal Server Error";
  await assert.rejects(db.save_translation({ ...translation_of("t1", "o1", "approved"), history: [before, entry] } as never, original.file_id!), /임시 저장본에 저장됐고/);
  const [seen] = await db.list_translations();
  assert.deepEqual([seen.status, seen.history.map((one) => one.action)], ["draft", [before.action]]);
  // 검수가 성공하면 작업 기록에 '검수 완료' 줄까지 적힌다
  f.fail.rpc = undefined;
  const done = await db.save_translation({ ...seen, status: "approved", history: [...seen.history, entry] } as never, original.file_id!);
  assert.deepEqual([done.status, done.history.map((one) => one.action)], ["approved", [before.action, entry.action]]);
});

// ---- PR #56 4차 리뷰: 일을 시작한 계정 ID를 저장 함수 끝까지 넘겨, 쓰는 순간에 계정이 다르거나 확인할 수 없으면 쓰지 않는다 ----

/** 계정 확인(getSession)이 n번째로 불릴 때 먼저 change를 실행한다 — 저장 도중(조회 뒤, 쓰기 바로 앞)에 계정을 바꾸는 흉내 */
function during_save(f: ReturnType<typeof fake>, n: number, change: () => void) {
  const auth = f.client.auth as { getSession: () => Promise<unknown> };
  const real = auth.getSession;
  let calls = 0;
  auth.getSession = async () => {
    calls += 1;
    if (calls === n) change();
    return real();
  };
}

test("4차 리뷰: 새 초안 저장 도중(조회 뒤, 쓰기 직전) 계정이 바뀌면 쓰지 않는다", async () => {
  const f = fake();
  const db = create_coa_db(() => f.client as never, () => {});
  await db.register_original(original_of("o1") as never);
  // 처음 확인 → 로그인 정보 읽기 → (조회) → 쓰기 직전 확인: 세 번째에서 바뀜
  during_save(f, 3, () => f.sign_in("u2", "유정현"));
  await assert.rejects(db.save_translation(translation_of("t1", "o1") as never, null, "u1"), CoaAccountChanged);
  assert.equal(f.tables.coa_translations.length, 0, "바뀐 계정의 초안으로 들어가지 않는다");
  assert.ok(f.log.some((line) => line.startsWith("select coa_translations")), "조회까지는 진행된 뒤(저장 도중)에 멈췄다");
  assert.ok(!f.log.some((line) => line.startsWith("insert coa_translations")));
});

test("4차 리뷰: 저장 도중 로그아웃해 계정을 확인할 수 없으면 쓰지 않고, 시작한 계정을 모르면(null) 처음부터 쓰지 않는다", async () => {
  const f = fake();
  const db = create_coa_db(() => f.client as never, () => {});
  await db.register_original(original_of("o1") as never);
  during_save(f, 3, () => f.sign_out());
  await assert.rejects(db.save_translation(translation_of("t1", "o1") as never, null, "u1"), CoaAccountChanged);
  assert.equal(f.tables.coa_translations.length, 0);
  const g = fake();
  const other = create_coa_db(() => g.client as never, () => {});
  await other.register_original(original_of("o1") as never);
  await assert.rejects(other.save_translation(translation_of("t1", "o1") as never, null, null), CoaAccountChanged);
  assert.equal(g.tables.coa_translations.length, 0);
});

test("4차 리뷰: 일부만 고치기도 쓰기 직전에 계정이 바뀌면 고치지 않고, 계정이 그대로면 저장한다", async () => {
  const f = fake();
  const db = create_coa_db(() => f.client as never, () => {});
  await db.register_original(original_of("o1") as never);
  const saved = await db.save_translation(translation_of("t1", "o1") as never, null, "u1");
  assert.equal(f.tables.coa_translations.length, 1, "계정이 그대로면 저장된다");
  assert.equal((await db.update_translation(saved.id, () => ({ label: "그대로" }), "u1"))?.label, "그대로");
  during_save(f, 3, () => f.sign_in("u2", "유정현"));
  await assert.rejects(db.update_translation(saved.id, () => ({ label: "바뀐 계정" }), "u1"), CoaAccountChanged);
  assert.equal(f.tables.coa_translations[0].label, "그대로");
});

test("4차 리뷰: 그사이 삭제된 번역본은 일부만 고치기가 null을 돌려준다 (화면은 '저장되지 않았습니다'로 안내)", async () => {
  const f = fake();
  const db = create_coa_db(() => f.client as never, () => {});
  await db.register_original(original_of("o1") as never);
  const saved = await db.save_translation(translation_of("t1", "o1") as never, null);
  await db.delete_translation(saved.id);
  assert.equal(await db.update_translation(saved.id, () => ({}), "u1"), null);
});
