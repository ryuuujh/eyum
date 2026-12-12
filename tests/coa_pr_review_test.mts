// PR #56 반려 리뷰(2026-12-12, a32b52c·e40a6c7 대상) 8개 항목이 다시 생기지 않게. 자료는 모두 지어낸 것
import assert from "node:assert/strict";
import { test } from "node:test";
import { check_against_source, is_image_holder, layout_key, merge_twin_lines, verify_blocks, verify_pair, with_ai_baseline, with_image_fix, without_judgement_words, type DocBlock } from "../src/features/certificates/coa_document.ts";
import { blocks_xml, export_data, print_html } from "../src/features/certificates/coa_export.ts";
import { clear_shade, keep_main_ink } from "../src/features/certificates/coa_seal.ts";
import type { CoaOriginal, CoaTranslation } from "../src/features/certificates/coa_storage.ts";

const para = (source: string, target: string, id = "a", extra: Partial<DocBlock> = {}) => ({ id, kind: "paragraph", source, target, ...extra }) as DocBlock;
const image = { name: "sim.png", data_url: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAGQAAABkCAIAAAD/gAIDAAAA60lEQVR4nO3SsQ0AIRADQXiJhP4rpYJv4TafiR2tvN89i5lvuEOsxrMCsQKxArECsQKxArECsQKxArECsQKxArECsQKxArECsQKxArECsQKxArECsQKxArECsQKxArECsQKxArECsQKxArECsQKxArECsQKxArECsQKxArECsQKxArECsQKxArECsQKxArECsQKxArECsQKxArECsQKxArECsQKxArECsQKxArECsQKxArECsQKxArECsQKxArECsQKxArECsQKxArECsQKxArECsQKxArECsQKxArECsQKxArECsQKxArHW3A91fwHJjpoAvAAAAABJRU5ErkJggg==", width: 100, height: 100, width_mm: 12, height_mm: 12, offset_x_mm: 130, offset_y_mm: 90, position: "free" } as NonNullable<DocBlock["image"]>;
const lines = Array.from({ length: 22 }, (_, n) => `Data ${n + 1}`);

// ── 1. 글자 크기를 정한 단락·표에 놓은 그림: Word에서 그림이 놓인 줄·행에 붙는다 (전에는 칸 첫 줄에 붙어 두 쪽에 걸친 칸에서 그림이 빠졌음)
for (const [name, extra, line] of [
  ["기본 크기", {}, 17],
  ["12pt", { font_pt: 12 }, 14],
  ["9.5pt", { font_pt: 9.5 }, 17],
  ["작게", { size: "small" }, 21],
] as const) {
  test(`리뷰 1: ${name} 단락 — Word·PDF 모두 그림이 놓인 줄에 붙는다`, () => {
    const block = para("s", lines.join("\n"), "after", { image, ...extra } as Partial<DocBlock>);
    const xml = blocks_xml([block], "en", []);
    const at = xml.indexOf("<wp:anchor");
    assert.ok(at > 0, "그림이 문서에 없음");
    assert.equal((xml.slice(0, at).match(/<w:br\/>/g) ?? []).length, line);
    assert.match(xml, /<wp:positionV relativeFrom="line">/);
    const html = print_html({ target_lang: "en", file_base: "d", blocks: [block] });
    const spot = html.indexOf('class="free_anchor"');
    assert.ok(spot > 0, "인쇄 문서에서 그림이 줄에 붙지 않음");
    assert.equal((html.slice(html.indexOf("<body"), spot).match(/<br/g) ?? []).length, line);
  });
}

test("리뷰 1: 표 — Word·PDF 모두 그림이 놓인 행의 칸에 붙는다", () => {
  const block = { id: "after", kind: "table", rows: lines.map((value) => ({ header: false, cells: [{ source: "s", target: value }] })), image } as DocBlock;
  const xml = blocks_xml([block], "en", []);
  const at = xml.indexOf("<wp:anchor");
  assert.ok(at > 0, "그림이 문서에 없음");
  // 90mm 아래 = 13째 행(행 하나 21pt) 안
  assert.equal((xml.slice(0, at).match(/<w:tr[ >]/g) ?? []).length, 13);
  assert.match(xml, /layoutInCell="1"/);
  assert.match(xml, /<wp:positionV relativeFrom="paragraph">/);
  const html = print_html({ target_lang: "en", file_base: "d", blocks: [block] });
  const body = html.slice(html.indexOf("Data 1<"));
  const spot = body.indexOf('class="free_host"');
  assert.ok(spot > 0, "인쇄 문서에서 그림이 행에 붙지 않음");
  assert.ok(body.indexOf("Data 12<") < spot && spot < body.indexOf("Data 14<"), "그림이 13째 행 근처가 아님");
});

// ── 2. KPH → ND 예외는 같은 항목 안에서만
function warned(source: string, blocks: DocBlock[]) {
  return without_judgement_words(true, () => {
    const based = with_ai_baseline(blocks);
    const cells = [...verify_blocks(based, "en").values()].flat();
    const found = check_against_source(source, based);
    return cells.length + found.count;
  });
}
for (const [name, source, target, expect] of [
  ["같은 항목의 KPH → ND는 경고 없음", "Salmonella: KPH", "Salmonella: ND", false],
  ["두 항목 모두 KPH → ND는 경고 없음", "Salmonella: KPH ; E. coli: KPH", "Salmonella: ND ; E. coli: ND", false],
  ["불검출을 다른 항목으로 옮기면 경고", "Salmonella: KPH ; E. coli: -", "Salmonella: - ; E. coli: ND", true],
  ["시료번호 속 KPH는 결과 ND의 근거가 아님", "Sample ID: KPH-01; E. coli: -", "Sample ID: KPH-01; E. coli: ND", true],
  ["KPH 없이 ND를 더하면 경고", "Sample ID: XYZ-01; E. coli: -", "Sample ID: XYZ-01; E. coli: ND", true],
  ["항목 수가 달라 짝을 알 수 없으면 예외 없이 경고", "Salmonella: KPH ; E. coli: -", "Salmonella: - E. coli: ND", true],
] as const) {
  test(`리뷰 2: ${name}`, () => {
    assert.equal(warned(source, [para(source, target)]) > 0, expect);
    if (!expect) assert.deepEqual(verify_pair(source, target), []);
  });
}

// ── 3. 숫자가 든 병기 줄은 합치지 않는다 (합치면 "(빠짐) → 12" 경고가 났음)
for (const [first, second] of [
  ["Số: 12", "No: 12"],
  ["Pb: 5 mg/kg", "Lead: 5 mg/kg"],
]) {
  test(`리뷰 3: '${first}' / '${second}' — 잘못된 누락 경고 없음`, () => {
    const merged = merge_twin_lines([para(first, second), para(second, second, "b")]);
    assert.equal(merged.length, 2);
    assert.equal(warned(`${first}\n${second}`, merged), 0);
  });
}

// ── 4. 네모 직인의 테두리는 색과 상관없이 남긴다 (검은 네모 직인의 테두리가 표 선으로 지워졌음)
function seal_sides(rgb: [number, number, number]) {
  const size = 240;
  const rgba = new Uint8ClampedArray(size * size * 4).fill(255);
  const paint = (x: number, y: number, w: number, h: number) => {
    for (let j = y; j < y + h; j += 1) for (let i = x; i < x + w; i += 1) rgba.set(rgb, (j * size + i) * 4);
  };
  paint(24, 24, 192, 4);
  paint(24, 212, 192, 4);
  paint(24, 24, 4, 192);
  paint(212, 24, 4, 192);
  for (const y of [78, 130])
    for (const x of [68, 96, 124, 152]) {
      paint(x, y, 6, 30);
      paint(x, y, 18, 5);
      paint(x, y + 25, 18, 5);
    }
  clear_shade(rgba, size, size);
  keep_main_ink(rgba, size, size);
  return [[120, 25], [120, 213], [25, 120], [213, 120]].map(([x, y]) => rgba[(size * y + x) * 4 + 3]);
}
for (const rgb of [[180, 10, 10], [12, 12, 12]] as [number, number, number][]) {
  test(`리뷰 4: 네모 직인(${rgb.join(",")}) 네 변이 남는다`, () => {
    assert.ok(seal_sides(rgb).every((alpha) => alpha > 0));
  });
}

// ── 5. 그림이 떠날 때 같이 없애는 칸은 프로그램이 만든 빈 칸뿐
test("리뷰 5: 담당자가 만든 빈 단락(구분선 포함)은 그림을 지워도 남는다", () => {
  const made = para("", "", "m", { image, image_holder: true } as Partial<DocBlock>);
  const by_hand = para("", "", "h", { image, rule_above: true } as Partial<DocBlock>);
  const plain = para("", "", "p", { image } as Partial<DocBlock>);
  const ruled = para("", "", "r", { image, image_holder: true, rule_above: true } as Partial<DocBlock>);
  const typed = para("", "Signed", "t", { image, image_holder: true } as Partial<DocBlock>);
  const all = [para("x", "x", "x"), made, by_hand, plain, ruled, typed];
  assert.deepEqual(all.filter((block) => is_image_holder(all, block)).map((block) => block.id), ["m"]);
});

// ── 6. 쪽 경계에 걸친 그림의 바로잡은 자리는 내보낼 때만 쓴다 (문서는 그대로)
test("리뷰 6: 출력용 그림 자리 — 저장된 문서는 바꾸지 않고, 문서 모양이 같을 때만 쓴다", () => {
  const blocks = [para("a", "a", "a"), para("s", "sign", "b", { image } as Partial<DocBlock>)];
  const fix = { key: layout_key(blocks), spots: { b: { x: 130, y: 84.5 } } };
  const out = with_image_fix(blocks, fix);
  assert.equal(out[1].image?.offset_y_mm, 84.5);
  assert.equal(blocks[1].image?.offset_y_mm, 90, "원래 문서가 바뀜");
  assert.equal(out[0], blocks[0]);
  // 저장하면서 붙는 비교용 기록은 문서 모양이 아니다
  const saved = blocks.map((block) => ({ ...block, saved_target: "old", approved_target: "old" })) as DocBlock[];
  assert.equal(with_image_fix(saved, fix)[1].image?.offset_y_mm, 84.5);
  // 글이 바뀌었으면 옛 계산을 쓰지 않는다
  const edited = [para("a", "a\nmore", "a"), blocks[1]];
  assert.equal(with_image_fix(edited, fix), edited);
  assert.equal(with_image_fix(blocks, null), blocks);
  assert.equal(with_image_fix(blocks, { key: fix.key, spots: {} }), blocks);
});

// ── 7. 승인 전 저장본을 고치지 않고 바로 내보내도 옛 자동 쪽 나누기는 빠진다
test("리뷰 7: 내보낼 자료 — 승인 전은 자동 쪽 나누기를 빼고, 승인본·담당자 쪽 나누기는 그대로", () => {
  const original = { title: "demo" } as CoaOriginal;
  const blocks = [para("a", "a", "a", { page: 1 }), para("b", "b", "b", { page: 2, page_break_before: true }), para("c", "c", "c", { page: 2 }), para("d", "d", "d", { page: 3, page_break_before: true, break_by_hand: true })];
  const breaks = (status: string) => export_data(original, { blocks, target_lang: "en", status } as CoaTranslation).blocks.flatMap((block) => (block.page_break_before ? [block.id] : []));
  assert.deepEqual(breaks("draft"), ["d"]);
  assert.deepEqual(breaks("needs_rereview"), ["d"]);
  assert.deepEqual(breaks("approved"), ["b", "d"]);
});
