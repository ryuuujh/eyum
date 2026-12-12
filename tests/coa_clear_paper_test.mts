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

test("서명만 남기기: 문서에서 오려 온 그림은 인쇄 글자 줄과 밑줄을 지우고 서명과 색 있는 직인을 남긴다", () => {
  const width = 400;
  const height = 200;
  const letters = Array.from({ length: 8 }, (_, index) => ({ x0: 60 + index * 10, y0: 20, x1: 65 + index * 10, y1: 28 })); // 인쇄 글자 한 줄 (높이 9점짜리 8자)
  const rgba = inked(width, height, [
    { x0: 60, y0: 70, x1: 160, y1: 130 }, // 서명
    { x0: 30, y0: 150, x1: 370, y1: 151 }, // 서명 아래 밑줄 (길고 얇은 가로선)
    ...letters,
  ]);
  // 빨간 직인 (속이 빈 네모 테두리, 굵기 4점)
  for (let y = 60; y <= 130; y += 1) {
    for (let x = 250; x <= 320; x += 1) {
      if (x < 254 || x > 316 || y < 64 || y > 126) rgba.set([200, 30, 30, 255], (y * width + x) * 4);
    }
  }
  assert.deepEqual(keep_main_ink(rgba, width, height), { x0: 60, y0: 60, x1: 320, y1: 130 });
  assert.equal(alpha(rgba, width, 100, 100), 255); // 서명
  assert.deepEqual([...rgba.slice((62 * width + 280) * 4, (62 * width + 280) * 4 + 4)], [200, 30, 30, 255]); // 직인은 색 그대로
  for (const letter of letters) assert.equal(alpha(rgba, width, letter.x0 + 2, 24), 0);
  assert.equal(alpha(rgba, width, 200, 150), 0); // 밑줄
});

test("서명만 남기기: 밑줄을 가로지르는 서명 획은 밑줄과 함께 지워지지 않는다", () => {
  const width = 400;
  const height = 200;
  const rgba = inked(width, height, [
    { x0: 100, y0: 60, x1: 220, y1: 110 }, // 서명
    { x0: 150, y0: 110, x1: 158, y1: 150 }, // 밑줄 아래로 내려온 획 (굵기 9점)
    { x0: 30, y0: 130, x1: 370, y1: 131 }, // 밑줄
  ]);
  assert.deepEqual(keep_main_ink(rgba, width, height), { x0: 100, y0: 60, x1: 220, y1: 150 });
  assert.equal(alpha(rgba, width, 154, 130), 255); // 밑줄과 겹친 자리의 획
  assert.equal(alpha(rgba, width, 154, 145), 255);
  assert.equal(alpha(rgba, width, 60, 130), 0);
  assert.equal(alpha(rgba, width, 300, 131), 0);
});

// 2026-12-12 합성 그림 50장으로 다시 짠 규칙들
/** 네모를 주어진 색·투명도로 칠한다 */
function paint(rgba: Uint8ClampedArray, width: number, rect: { x0: number; y0: number; x1: number; y1: number }, color: [number, number, number, number]) {
  for (let y = rect.y0; y <= rect.y1; y += 1) for (let x = rect.x0; x <= rect.x1; x += 1) rgba.set(color, (y * width + x) * 4);
}

test("서명만 남기기: 기울어진 밑줄도 지우고, 밑줄을 가로지르는 획은 남긴다", () => {
  const width = 400;
  const height = 200;
  const rgba = inked(width, height, [
    { x0: 120, y0: 80, x1: 200, y1: 110 }, // 서명
    { x0: 150, y0: 100, x1: 154, y1: 175 }, // 밑줄 아래까지 내려간 획
  ]);
  // 20칸에 한 줄씩 내려가는 밑줄 (약 3도)
  for (let x = 40; x <= 360; x += 1) paint(rgba, width, { x0: x, y0: 150 + Math.floor((x - 40) / 20), x1: x, y1: 151 + Math.floor((x - 40) / 20) }, [20, 20, 30, 255]);
  assert.deepEqual(keep_main_ink(rgba, width, height), { x0: 120, y0: 80, x1: 200, y1: 175 });
  assert.equal(alpha(rgba, width, 60, 151), 0);
  assert.equal(alpha(rgba, width, 340, 165), 0);
  assert.equal(alpha(rgba, width, 152, 170), 255);
});

test("서명만 남기기: 긴 세로줄(표 선)도 지운다", () => {
  const width = 400;
  const height = 200;
  const rgba = inked(width, height, [
    { x0: 120, y0: 80, x1: 200, y1: 110 }, // 서명
    { x0: 200, y0: 94, x1: 330, y1: 98 }, // 표 선을 가로질러 뻗은 획
    { x0: 300, y0: 20, x1: 301, y1: 180 }, // 세로 표 선
  ]);
  assert.deepEqual(keep_main_ink(rgba, width, height), { x0: 120, y0: 80, x1: 330, y1: 110 });
  assert.equal(alpha(rgba, width, 300, 40), 0);
  assert.equal(alpha(rgba, width, 300, 170), 0);
  assert.equal(alpha(rgba, width, 320, 96), 255);
});

test("서명만 남기기: 옅기만 한 얼룩은 서명 가까이 있어도 지운다", () => {
  const width = 400;
  const height = 200;
  const rgba = inked(width, height, [{ x0: 120, y0: 80, x1: 200, y1: 110 }]);
  paint(rgba, width, { x0: 210, y0: 60, x1: 290, y1: 130 }, [150, 100, 50, 90]); // 커피 얼룩 (옅은 갈색)
  assert.deepEqual(keep_main_ink(rgba, width, height), { x0: 120, y0: 80, x1: 200, y1: 110 });
  assert.equal(alpha(rgba, width, 250, 95), 0);
  assert.equal(alpha(rgba, width, 160, 95), 255);
});

test("서명만 남기기: 멀리 떨어져 있어도 큰 묶음(서명과 직인)은 둘 다 남긴다", () => {
  const width = 400;
  const height = 200;
  const rgba = inked(width, height, [
    { x0: 40, y0: 80, x1: 140, y1: 110 }, // 서명
    { x0: 300, y0: 70, x1: 350, y1: 120 }, // 검은 직인 (틈 160점)
    { x0: 220, y0: 30, x1: 226, y1: 36 }, // 떨어진 작은 것
  ]);
  assert.deepEqual(keep_main_ink(rgba, width, height), { x0: 40, y0: 70, x1: 350, y1: 120 });
  assert.equal(alpha(rgba, width, 325, 95), 255);
  assert.equal(alpha(rgba, width, 223, 33), 0);
});

test("서명만 남기기: 티끌이 많은 종이에서는 서명 바로 옆의 티끌도 지운다", () => {
  const width = 400;
  const height = 200;
  const specks = Array.from({ length: 20 }, (_, i) => ({ x0: 20 + i * 18, y0: 20 + (i % 3) * 5, x1: 21 + i * 18, y1: 21 + (i % 3) * 5 }));
  const rgba = inked(width, height, [{ x0: 150, y0: 80, x1: 250, y1: 120 }, { x0: 256, y0: 70, x1: 257, y1: 71 }, ...specks]);
  assert.deepEqual(keep_main_ink(rgba, width, height), { x0: 150, y0: 80, x1: 250, y1: 120 });
  assert.equal(alpha(rgba, width, 256, 70), 0);
});

/** 비스듬히 내려오는 서명 획 (곧은 세로줄로 보이지 않게 계단 모양): x 180~229, y 40~160 */
const slanted = Array.from({ length: 12 }, (_, k) => ({ x0: 180 + k * 4, y0: 40 + k * 10, x1: 185 + k * 4, y1: 50 + k * 10 }));

test("서명만 남기기: 검은 획에 맞닿은 인쇄 글자는 지우고, 글자 줄을 지나가는 획은 남긴다", () => {
  const width = 400;
  const height = 200;
  const glyph = (x0: number) => ({ x0, y0: 94, x1: x0 + 7, y1: 105 });
  const rgba = inked(width, height, [
    ...slanted,
    ...[120, 134, 148, 162, 176, 230, 244, 258].map(glyph), // 떨어져 있는 글자
    glyph(210), // 획에 맞닿은 글자
  ]);
  const box = keep_main_ink(rgba, width, height);
  assert.ok(box && box.x0 === 180 && box.y0 === 40 && box.y1 === 160 && box.x1 === 229, JSON.stringify(box));
  assert.equal(alpha(rgba, width, 216, 97), 0);
  assert.equal(alpha(rgba, width, 150, 100), 0);
  assert.equal(alpha(rgba, width, 202, 95), 255);
  assert.equal(alpha(rgba, width, 206, 105), 255);
  assert.equal(alpha(rgba, width, 182, 45), 255);
});

test("서명만 남기기: 글자 줄이 없으면 획에서 뻗은 곁가지(서명의 가로 획)는 그대로 둔다", () => {
  const width = 400;
  const height = 200;
  const rgba = inked(width, height, [...slanted, { x0: 210, y0: 94, x1: 217, y1: 105 }]);
  assert.deepEqual(keep_main_ink(rgba, width, height), { x0: 180, y0: 40, x1: 229, y1: 160 });
  assert.equal(alpha(rgba, width, 216, 97), 255);
});

/** 붉은 네모 직인 테두리(굵기 4점, x 250~320, y 60~130, 작은 스캔처럼 위쪽이 끊김)와 그 안의 작은 글자 다섯 개(x 262~, y 90~98),
 * 직인 왼쪽 같은 줄의 검은 인쇄 글자 네 개(x 200~)를 그린다 — 주소 줄이 직인까지 이어진 문서 조각 */
function stamp_with_glyphs(glyph_rgb: [number, number, number]) {
  const width = 400;
  const height = 200;
  const rgba = inked(width, height, [
    { x0: 60, y0: 20, x1: 160, y1: 70 }, // 서명
    ...[200, 210, 220, 230].map((x0) => ({ x0, y0: 90, x1: x0 + 5, y1: 98 })), // 직인 밖의 인쇄 글자
  ]);
  for (let y = 60; y <= 130; y += 1) {
    for (let x = 250; x <= 320; x += 1) {
      if ((x < 254 || x > 316 || y < 64 || y > 126) && !(y < 64 && x >= 280 && x <= 290)) rgba.set([190, 90, 110, 255], (y * width + x) * 4);
    }
  }
  for (let k = 0; k < 5; k += 1) paint(rgba, width, { x0: 262 + k * 10, y0: 90, x1: 267 + k * 10, y1: 98 }, [...glyph_rgb, 255]);
  return { rgba, width, height };
}

test("서명만 남기기: 직인 안의 글자가 붉은 기 도는 회색으로 찍혀도 직인의 글자로 남긴다", () => {
  const { rgba, width, height } = stamp_with_glyphs([125, 100, 104]);
  assert.deepEqual(keep_main_ink(rgba, width, height), { x0: 60, y0: 20, x1: 320, y1: 130 });
  for (let k = 0; k < 5; k += 1) assert.equal(alpha(rgba, width, 264 + k * 10, 94), 255);
  assert.equal(alpha(rgba, width, 212, 94), 0); // 직인 밖의 인쇄 글자는 지운다
});

test("서명만 남기기: 직인 안에 있어도 색 기운이 없는 검은 인쇄 글자는 지운다", () => {
  const { rgba, width, height } = stamp_with_glyphs([20, 20, 30]);
  keep_main_ink(rgba, width, height);
  for (let k = 0; k < 5; k += 1) assert.equal(alpha(rgba, width, 264 + k * 10, 94), 0);
  assert.equal(alpha(rgba, width, 252, 95), 255); // 직인 테두리
});
