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

// 고른 부분 안에서 주변 밝기 기준으로 잉크만 남기기 (2026-12-11 — 그림자·누런 종이·옅은 줄이 있는 서명 사진)
import { clear_shade } from "../src/features/certificates/coa_seal.ts";

/** 왼쪽은 밝고 오른쪽은 그림자인 누런 종이(밝기 240 → 130) + 30행마다 옅은 줄 + 가운데 굵은 검은 획 */
function shaded(width: number, height: number) {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const light = 240 - Math.round((110 * x) / (width - 1));
      // 줄은 그 자리 밝기의 11%만큼 어둡다 (그림자에서는 줄도 같이 어두워져 차이가 줄어듦)
      const line = y % 30 === 15 ? Math.round(light * 0.11) : 0;
      rgba.set([light - line, light - 4 - line, light - 22 - Math.round(line / 2), 255], (y * width + x) * 4);
    }
  }
  // 획: 가로 40~200, 세로 60~68 (두께 9)
  for (let y = 60; y <= 68; y += 1) for (let x = 40; x <= 200; x += 1) rgba.set([25, 22, 24, 255], (y * width + x) * 4);
  return rgba;
}

test("그림자가 진 종이: 밝은 쪽·어두운 쪽 종이와 옅은 줄은 투명, 획은 불투명, 획 범위를 돌려준다", () => {
  const width = 240;
  const height = 120;
  const rgba = shaded(width, height);
  const box = clear_shade(rgba, width, height);
  assert.deepEqual(box, { x0: 40, y0: 60, x1: 200, y1: 68 });
  // 종이: 밝은 쪽, 그림자 쪽, 옅은 줄 위
  for (const [x, y] of [[5, 5], [230, 5], [230, 110], [120, 15], [220, 45], [10, 105]]) assert.equal(alpha(rgba, width, x, y), 0, `${x},${y}`);
  // 획: 밝은 쪽과 그림자 쪽 모두
  for (const [x, y] of [[45, 64], [120, 64], [195, 64]]) assert.equal(alpha(rgba, width, x, y), 255, `${x},${y}`);
  // 색은 그대로
  assert.deepEqual([...rgba.slice((64 * width + 120) * 4, (64 * width + 120) * 4 + 3)], [25, 22, 24]);
});

test("같은 그림을 종이 색 하나로 지우면(clear_paper) 그림자 쪽 종이가 남는다 — 고른 부분은 clear_shade를 쓰는 이유", () => {
  const width = 240;
  const height = 120;
  const rgba = shaded(width, height);
  clear_paper(rgba, width, height);
  assert.ok(alpha(rgba, width, 230, 5) > 0);
});

test("획이 없으면 null, 빨간 직인은 남긴다", () => {
  const blank = image(60, 40, [236, 230, 210], []);
  assert.equal(clear_shade(blank, 60, 40), null);
  const stamp = image(60, 40, [236, 230, 210], [{ x: 30, y: 20, rgb: [200, 40, 40] }]);
  assert.deepEqual(clear_shade(stamp, 60, 40), { x0: 30, y0: 20, x1: 30, y1: 20 });
  assert.equal(alpha(stamp, 60, 30, 20), 255);
});

// 서명만 남기기 (keep_main_ink): 이미 배경이 지워진(투명) 그림에서 서명 묶음만 남기는지
import { keep_main_ink } from "../src/features/certificates/coa_seal.ts";

/** 투명 바탕에 네모들을 불투명하게 칠한 RGBA */
function inked(width: number, height: number, rects: { x0: number; y0: number; x1: number; y1: number }[]): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (const rect of rects) for (let y = rect.y0; y <= rect.y1; y += 1) for (let x = rect.x0; x <= rect.x1; x += 1) rgba.set([20, 20, 30, 255], (y * width + x) * 4);
  return rgba;
}

test("서명만 남기기: 가장자리에 닿은 것(볼펜)과 멀리 떨어진 점은 지우고, 가까이 떨어진 획은 함께 남긴다", () => {
  const width = 400;
  const height = 200;
  const rgba = inked(width, height, [
    { x0: 120, y0: 80, x1: 200, y1: 110 }, // 서명 큰 획
    { x0: 212, y0: 90, x1: 240, y1: 96 }, // 가까이 떨어진 획 (틈 11점)
    { x0: 0, y0: 150, x1: 399, y1: 158 }, // 가장자리까지 이어진 볼펜
    { x0: 340, y0: 20, x1: 344, y1: 24 }, // 멀리 떨어진 점
  ]);
  assert.deepEqual(keep_main_ink(rgba, width, height), { x0: 120, y0: 80, x1: 240, y1: 110 });
  assert.equal(alpha(rgba, width, 150, 95), 255);
  assert.equal(alpha(rgba, width, 230, 93), 255);
  assert.equal(alpha(rgba, width, 200, 154), 0);
  assert.equal(alpha(rgba, width, 342, 22), 0);
});

test("서명만 남기기: 가장자리 규칙을 끄면 가장자리에 닿은 서명도 남고, 남길 것이 없으면 null에 전부 투명", () => {
  const touching = () => inked(200, 100, [{ x0: 0, y0: 40, x1: 90, y1: 60 }]);
  const off = touching();
  assert.deepEqual(keep_main_ink(off, 200, 100, false), { x0: 0, y0: 40, x1: 90, y1: 60 });
  assert.equal(alpha(off, 200, 40, 50), 255);
  const on = touching();
  assert.equal(keep_main_ink(on, 200, 100), null);
  assert.equal(alpha(on, 200, 40, 50), 0);
  assert.equal(keep_main_ink(new Uint8ClampedArray(200 * 100 * 4), 200, 100), null);
});

test("서명만 남기기: 획 둘레의 옅은 점(부드러운 가장자리)은 남기고 색은 건드리지 않는다", () => {
  const width = 200;
  const height = 100;
  const rgba = inked(width, height, [{ x0: 80, y0: 40, x1: 120, y1: 60 }]);
  rgba.set([20, 20, 30, 30], (50 * width + 121) * 4); // 획 바로 옆 옅은 점
  rgba.set([20, 20, 30, 30], (10 * width + 20) * 4); // 멀리 있는 옅은 점
  keep_main_ink(rgba, width, height);
  assert.equal(alpha(rgba, width, 121, 50), 30);
  assert.equal(alpha(rgba, width, 20, 10), 0);
  assert.deepEqual([...rgba.slice((50 * width + 100) * 4, (50 * width + 100) * 4 + 4)], [20, 20, 30, 255]);
});

test("서명만 남기기: 작은 티는 가까이 있을 때만 남긴다 (글자의 점은 남고, 조금 떨어진 티는 지움)", () => {
  const width = 400;
  const height = 200;
  const rgba = inked(width, height, [
    { x0: 150, y0: 80, x1: 250, y1: 120 }, // 서명
    { x0: 256, y0: 70, x1: 258, y1: 72 }, // 바로 옆 점 (틈 5점)
    { x0: 126, y0: 100, x1: 128, y1: 102 }, // 조금 떨어진 티 (틈 21점: 큰 조각이면 남는 거리)
  ]);
  assert.deepEqual(keep_main_ink(rgba, width, height), { x0: 150, y0: 70, x1: 258, y1: 120 });
  assert.equal(alpha(rgba, width, 257, 71), 255);
  assert.equal(alpha(rgba, width, 127, 101), 0);
});
