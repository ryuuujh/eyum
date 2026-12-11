// 흰 배경 투명하게 (2026-12-11)
import { test } from "node:test";
import assert from "node:assert/strict";
import { clear_paper } from "../src/features/certificates/coa_seal.ts";

/** w×h 이미지를 paper 색으로 채우고, ink 칸들을 그 색으로 */
function image(width: number, height: number, paper: [number, number, number], ink: { x: number; y: number; rgb: [number, number, number] }[]) {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let p = 0; p < width * height; p += 1) rgba.set([...paper, 255], p * 4);
  for (const dot of ink) rgba.set([...dot.rgb, 255], (dot.y * width + dot.x) * 4);
  return rgba;
}
const alpha = (rgba: Uint8ClampedArray, width: number, x: number, y: number) => rgba[(y * width + x) * 4 + 3];

test("흰 종이는 투명, 파란 잉크는 그대로, 잉크 범위를 돌려준다", () => {
  const rgba = image(20, 10, [255, 255, 255], [{ x: 5, y: 4, rgb: [30, 60, 160] }, { x: 12, y: 6, rgb: [30, 60, 160] }]);
  const result = clear_paper(rgba, 20, 10);
  assert.equal(result.changed, true);
  assert.deepEqual(result.box, { x0: 5, y0: 4, x1: 12, y1: 6 });
  assert.equal(alpha(rgba, 20, 0, 0), 0);
  assert.equal(alpha(rgba, 20, 5, 4), 255);
  assert.deepEqual([...rgba.slice((4 * 20 + 5) * 4, (4 * 20 + 5) * 4 + 3)], [30, 60, 160]);
});

test("약간 회색인 스캔 종이도 바탕으로 보고, 빨간 직인은 남긴다", () => {
  const rgba = image(20, 10, [232, 230, 226], [{ x: 10, y: 5, rgb: [200, 40, 40] }]);
  clear_paper(rgba, 20, 10);
  assert.equal(alpha(rgba, 20, 1, 1), 0);
  assert.equal(alpha(rgba, 20, 10, 5), 255);
});

test("옅은 가장자리 점은 반투명 + 잉크 색을 되살린다", () => {
  // 흰 종이 위 파랑(30,60,160)이 반쯤 섞인 점
  const rgba = image(20, 10, [255, 255, 255], [{ x: 10, y: 5, rgb: [143, 158, 208] }]);
  clear_paper(rgba, 20, 10);
  const a = alpha(rgba, 20, 10, 5);
  assert.ok(a > 0 && a < 255, String(a));
  const blue = rgba[(5 * 20 + 10) * 4 + 2];
  const red = rgba[(5 * 20 + 10) * 4];
  assert.ok(blue - red > 60, `${red} ${blue}`);
});

test("어두운 바탕·이미 투명한 PNG는 그대로", () => {
  const dark = image(10, 10, [40, 40, 40], []);
  assert.equal(clear_paper(dark, 10, 10).changed, false);
  const clear = image(10, 10, [255, 255, 255], []);
  for (let i = 3; i < clear.length; i += 4) clear[i] = 0;
  assert.equal(clear_paper(clear, 10, 10).changed, false);
});
