// 붙여넣기·끌어 놓기 자료에서 이미지 고르기 (2026-12-11)
import { test } from "node:test";
import assert from "node:assert/strict";
import { image_file_of, pasted_kind } from "../src/features/certificates/coa_seal.ts";

const file = (type: string) => ({ type, name: "x" }) as unknown as File;
const data = (files: File[], html = "") =>
  ({
    items: files.map((f) => ({ kind: "file", type: f.type, getAsFile: () => f })),
    files,
    getData: (kind: string) => (kind === "text/html" ? html : ""),
  }) as unknown as DataTransfer;

test("PNG·JPG·WEBP 이미지를 고른다", () => {
  const png = file("image/png");
  assert.equal(image_file_of(data([png])), png);
  assert.equal(pasted_kind(data([png])), "image");
});

test("다른 형식 파일만 있으면 null·other_file", () => {
  assert.equal(image_file_of(data([file("image/gif")])), null);
  assert.equal(pasted_kind(data([file("application/pdf")])), "other_file");
});

test("이미지 주소만 복사된 경우 link, 아무것도 없으면 none", () => {
  assert.equal(pasted_kind(data([], '<img src="https://mail.example/a.png">')), "link");
  assert.equal(pasted_kind(data([])), "none");
  assert.equal(pasted_kind(null), "none");
});
