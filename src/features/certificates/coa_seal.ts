"use client";

// 번역본 이미지(회사 직인·서명·로고 등) 읽기와 '자주 쓰는 이미지' 목록 (2026-12-07 서명 칸 → 2026-12-08 모든 칸, 담당자 요청).
// - 올린 이미지는 브라우저에서 긴 변 600px 이하로 줄여 data URL로 만든다(원본 파일은 남기지 않음). 투명 배경을 살리려고 PNG,
//   JPG 사진은 JPG로 줄여 크기를 줄인다.
// - 자주 쓰는 이미지(회사 직인·로고 등)는 이 브라우저(localStorage eyum_coa:seals)에 최대 12개(2026-12-08 6 → 12, 로고도 넣게) 등록해 두고 고르기만 한다. 다른 기기·팀원과는 공유되지 않는다
//   (CoA 저장 전체가 공용 DB 연결 전 임시 구조). 목록에서 지워도 이미 번역본에 넣은 이미지는 그대로 남는다.
import type { SignatureImage } from "./coa_document";

export const seal_accept = "image/png,image/jpeg,image/webp";
const accepted = new Set(seal_accept.split(","));
// 받는 파일 크기 한도 (2026-12-11 5MB → 20MB, 담당자 지적 — 화면 캡처·카톡 이미지 복사는 압축 안 된 PNG라 서명 하나도 5MB를 넘김).
// 넣을 때 긴 변 600px로 줄여 저장하므로 저장 크기는 그대로
const max_file_bytes = 20 * 1024 * 1024;
const max_side = 600;
const seals_key = "eyum_coa:seals";
export const max_seals = 12;

/**
 * 고른 부분 안에서 주변 밝기를 기준으로 잉크만 남긴다 (2026-12-11 담당자 요청 — 책상 위 공책을 찍은 사진처럼 그림자·누런 종이·옅은 줄이 있는 서명).
 * clear_paper는 종이 색을 하나로 잡아, 햇빛·그림자로 밝기가 달라지는 사진에서는 어두운 쪽 종이가 얼룩으로 남는다. 여기서는 종이 색을 자리마다 따로 잡는다.
 * - 그림을 타일(긴 변의 1/8, 최소 24px)로 나눠, 타일마다 밝기 60~90% 구간 점들의 평균색을 그 자리의 종이 색으로 (어두운 획과 번쩍이는 점은 빠짐)
 * - 점마다 둘레 타일 네 개의 종이 색을 거리로 섞어(겹선형) 종이 색을 정하고, 그 색과의 차이로 투명도: shade_from 이하는 투명, shade_solid 이상은 불투명 (어두운 자리는 기준을 밝기만큼 낮춤)
 * - 옅은 공책 줄·종이 결(차이 40 안쪽)은 지워지고 진한 획만 남는다. 연필처럼 옅은 글씨는 같이 지워질 수 있다
 * - 서명 획과 겹친 진한 선(표 선·인쇄 글자)은 떼어 내지 못한다
 */
export const shade_from = 44;
export const shade_solid = 140;
export function clear_shade(rgba: Uint8ClampedArray, width: number, height: number): { x0: number; y0: number; x1: number; y1: number } | null {
  const total = width * height;
  if (!total) return null;
  const tile = Math.max(24, Math.round(Math.max(width, height) / 8));
  const nx = Math.max(1, Math.round(width / tile));
  const ny = Math.max(1, Math.round(height / tile));
  const lum = (at: number) => 0.299 * rgba[at] + 0.587 * rgba[at + 1] + 0.114 * rgba[at + 2];
  // 타일마다 종이 색
  const paper = new Float32Array(nx * ny * 3);
  for (let ty = 0; ty < ny; ty += 1) {
    for (let tx = 0; tx < nx; tx += 1) {
      const left = Math.floor((tx * width) / nx);
      const right = Math.max(left + 1, Math.floor(((tx + 1) * width) / nx));
      const top = Math.floor((ty * height) / ny);
      const bottom = Math.max(top + 1, Math.floor(((ty + 1) * height) / ny));
      const points: number[] = [];
      for (let y = top; y < bottom; y += 1) for (let x = left; x < right; x += 1) points.push((y * width + x) * 4);
      points.sort((a, b) => lum(a) - lum(b));
      const from = Math.floor(points.length * 0.6);
      const to = Math.max(from + 1, Math.floor(points.length * 0.9));
      for (let c = 0; c < 3; c += 1) {
        let sum = 0;
        for (let i = from; i < to; i += 1) sum += rgba[points[i] + c];
        paper[(ty * nx + tx) * 3 + c] = sum / (to - from);
      }
    }
  }
  let x0 = width;
  let y0 = height;
  let x1 = -1;
  let y1 = -1;
  const here = [0, 0, 0];
  for (let y = 0; y < height; y += 1) {
    // 타일 가운데를 기준으로 한 위치 (가장자리는 가장 가까운 타일 색 그대로)
    const fy = Math.min(ny - 1, Math.max(0, ((y + 0.5) * ny) / height - 0.5));
    const ya = Math.floor(fy);
    const yb = Math.min(ny - 1, ya + 1);
    const wy = fy - ya;
    for (let x = 0; x < width; x += 1) {
      const fx = Math.min(nx - 1, Math.max(0, ((x + 0.5) * nx) / width - 0.5));
      const xa = Math.floor(fx);
      const xb = Math.min(nx - 1, xa + 1);
      const wx = fx - xa;
      for (let c = 0; c < 3; c += 1) {
        const up = paper[(ya * nx + xa) * 3 + c] * (1 - wx) + paper[(ya * nx + xb) * 3 + c] * wx;
        const down = paper[(yb * nx + xa) * 3 + c] * (1 - wx) + paper[(yb * nx + xb) * 3 + c] * wx;
        here[c] = up * (1 - wy) + down * wy;
      }
      const at = (y * width + x) * 4;
      const diff = Math.max(Math.abs(here[0] - rgba[at]), Math.abs(here[1] - rgba[at + 1]), Math.abs(here[2] - rgba[at + 2]));
      // 그림자 쪽은 종이와 잉크의 차이 자체가 줄어들므로, 기준도 그 자리 종이 밝기만큼 낮춘다 (밝기 240을 1로, 절반까지만)
      const dim = Math.min(1, Math.max(0.5, (0.299 * here[0] + 0.587 * here[1] + 0.114 * here[2]) / 240));
      const alpha = Math.min(1, Math.max(0, (diff - shade_from * dim) / ((shade_solid - shade_from) * dim)));
      if (alpha <= 0) {
        rgba[at + 3] = 0;
        continue;
      }
      // 반투명 점은 종이 색이 섞인 만큼 빼서 잉크 색을 되살린다 (clear_paper와 같음)
      if (alpha < 1) for (let c = 0; c < 3; c += 1) rgba[at + c] = Math.min(255, Math.max(0, Math.round((rgba[at + c] - (1 - alpha) * here[c]) / alpha)));
      rgba[at + 3] = Math.round(alpha * rgba[at + 3]);
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  return x1 < 0 ? null : { x0, y0, x1, y1 };
}

/**
 * 서명·직인만 남기기 (2026-12-11 담당자 요청 — 올린 사진에서 한 번 눌러 서명만): clear_shade로 배경을 지운 그림에서 서명·직인이 아닌 것을 덜어 낸다.
 * 진한 것은 서명 말고도 많다(볼펜·공책 스프링·책상, 문서의 인쇄 글자와 밑줄·표 선, 커피 얼룩·티끌). 색만으로는 가릴 수 없어 진하기·모양·자리로 가린다.
 * 2026-12-12 담당자 요청("온갖 더러운 배경, 다른 글씨가 섞인 서명·직인으로 40~50회 시험")으로 합성 그림 50장 × 난수 3묶음에 맞춰 다시 짰다. 순서:
 * 0. 진한 점에 닿은 잉크만 잉크로 본다 — 진한 점에서 2점 안의, 색이 비슷한 옅은 점까지. 얼룩·옅은 공책 줄·보안 무늬처럼 옅기만 한 것은 여기서 빠진다.
 *    그림 전체가 옅으면(연필) 진한 점의 기준을 그 그림에서 가장 진한 쪽의 60%까지 낮춘다
 *    색 있는 점(빨간 직인·파란 잉크)은 RGB 차이로 정하되 둘레 5×5의 다수에 맞추고, 이어진 한 덩어리에서 색 있는 점이 절반이 안 되면 통째로 검은 것으로 본다
 * 1. 긴 곧은 줄(서명 밑줄·표 선)을 지운다 — 검은 잉크에서만, 가로·세로 모두, 조금 기울어도(약 8도까지). 폭(높이)의 45% 넘게 이어지고 얇은 줄.
 *    줄을 가로지르는 획은 남기고, 서명 획에 덮여 끊긴 줄은 건너 이어서 찾는다. 색 있는 긴 획(서명 밑의 삐침)은 지우지 않는다
 *    (2026-12-12 담당자 화면: 밑줄이 서명과 주소 글자, 그림 가장자리를 한 묶음으로 이어 서명이 '가장자리 것'으로 버려졌음)
 * 2. 인쇄 글자를 지운다 — 기준 높이(가장 큰 검은 덩어리나 직인)의 절반 이하이면서, 같은 줄에 비슷한 높이로 넷 이상 늘어서 있거나(낱글자),
 *    가로로 길고 세로 획이 촘촘한 덩어리(낮은 해상도에서 붙어 버린 낱말). 글자 줄에 붙은 작은 점(쉼표·마침표)도 같이. 다음은 글자로 보지 않는다:
 *    - 크고 획이 가늘며 성긴 덩어리(손글씨), 옅은 점으로 이어진 큰 손글씨의 토막끼리, 색 있는 획에 둘러싸인 검은 테두리
 *    - 인쇄 글자보다 두 배 넘게 큰 낱글자 줄(직인 옆의 또박또박 쓴 서명)
 *    - 직인 범위 안의 검은 토막(직인 밑을 지나는 서명 획) — 같은 줄에 직인 밖의 글자가 둘 이상 있을 때만 글자
 *    - 검은 직인 고리 안에 든 것
 * 2-1. 검은 획과 맞닿아 한 덩어리가 된 글자를 뗀다 (fused_text, 2026-12-12 담당자 요청 "검은 서명이랑 겹친 검은 글자도 지워지게") — 2에서 찾은 글자를 줄로 묶어 띠를 만들고,
 *    띠 안에서 띠 밖으로 이어지는 길(지나가는 획)만 남기고 그 길에서 뻗은 곁가지를 지운다. 찾은 글자에서 글자 키의 1.5배 안에 있는 곁가지만
 * 3. 색 있는 것은 인쇄 글자가 아니라고 본다 (인쇄 글자는 검다)
 *    3-1. 직인 범위(둥글거나 네모난 것) 안에서는 그 직인 색과 비슷한 옅은 점도 직인의 잉크로 보고, 직인 색 기운이 도는 진한 덩어리는 글자로 지우지 않는다
 *    (2026-12-12 담당자 화면 "누끼했는데 도장 안의 글씨가 선명하게 안 보여" — 작은 스캔에서 직인 안쪽 고리 일부가 회색에 가깝게 찍혀 주소 줄의 글자로 지워졌음)
 * 4. 남은 것 전부(검은 것 + 색 있는 것)를 조금 부풀려(긴 변의 0.25%) 가까운 조각끼리 묶고, 가장자리에 닿은 묶음은 버리고, 잉크가 가장 많은 묶음에서 시작해
 *    가까운 묶음을 더한다. 거리는 네모 범위가 아니라 실제 잉크끼리의 거리(긴 변의 gap_ratio 이내, 작은 조각은 그 40% 이내).
 *    크고 색 있는 묶음(직인)과 가장 큰 묶음의 5분의 1이 넘는 묶음은 떨어져 있어도 남긴다. 아주 작은 조각이 그림에 많으면(티끌 많은 종이) 작은 조각은 모두 버린다
 * 5. 남긴 점과 그 둘레 2점 안의 옅은 점(획의 부드러운 가장자리)만 두고 나머지는 투명
 * 부풀리는 폭은 사진 한 장(공책 위 서명 옆에 볼펜)으로 맞춘 값: 0.4%면 서명의 긴 꼬리가 볼펜과 한 묶음이 되어 같이 지워졌고 0.25%에서 꼬리가 남았다
 * drop_edge를 끄면 가장자리에 닿은 묶음도 후보로 둔다 (가장자리 규칙으로 남는 것이 없을 때 다시 해 보는 용도)
 * 남긴 범위를 돌려준다 (없으면 null). 한계:
 * - 검은 서명 획과 맞닿은 검은 인쇄 글자는 fused_text가 떼어 내지만(아래 2-1), 획 바로 옆의 글자 자투리(획 굵기의 절반쯤)는 남고, 글자 줄 안에서 글자 옆에 있는 서명의 짧은 곁가지·작은 고리(글자 키의 3배보다 짧은 것)는 글자로 보고 지운다.
 *   같은 줄에 떨어져 있는 글자가 셋 이상 찾아져야 하므로, 낱말이 통째로 획에 붙은 짧은 줄은 그대로 남는다
 * - 직인 획과 맞닿은 글자 한두 자, 손으로 반듯하게 그은 검은 밑줄 삐침(인쇄된 줄로 보고 지움), 또박또박 쓴 서명이 직인보다 훨씬 작고 다른 인쇄 글자가 없을 때(글자 줄로 보고 지움)
 * - 서명이 가장자리에 닿으면 지워진다 — 그때는 끌어서 고른다
 */
export const ink_alpha = 48;
/** 색 있는 점으로 보는 기준: RGB 가장 큰 값과 작은 값의 차이 */
export const tint_from = 56;
/** 덩어리를 나눌 때 '진한 점'으로 보는 투명도 */
export const firm_alpha = 150;
type InkPart = { area: number; x0: number; y0: number; x1: number; y1: number; edge: boolean };

/** 이어진 점끼리 묶는다 (대각선 포함). count = mask 가운데 넓이·범위에 셀 점(없으면 mask) */
function ink_parts(mask: Uint8Array, width: number, height: number, count: Uint8Array = mask): { label: Int32Array; parts: InkPart[] } {
  const label = new Int32Array(width * height);
  const parts: InkPart[] = [];
  const stack: number[] = [];
  for (let start = 0; start < mask.length; start += 1) {
    if (label[start] || !mask[start]) continue;
    const id = parts.length + 1;
    const part: InkPart = { area: 0, x0: width, y0: height, x1: -1, y1: -1, edge: false };
    label[start] = id;
    stack.push(start);
    while (stack.length) {
      const p = stack.pop() as number;
      const x = p % width;
      const y = (p - x) / width;
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) part.edge = true;
      if (count[p]) {
        part.area += 1;
        if (x < part.x0) part.x0 = x;
        if (x > part.x1) part.x1 = x;
        if (y < part.y0) part.y0 = y;
        if (y > part.y1) part.y1 = y;
      }
      for (let dy = -1; dy <= 1; dy += 1) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -1; dx <= 1; dx += 1) {
          const nx = x + dx;
          if (nx < 0 || nx >= width) continue;
          const q = ny * width + nx;
          if (mask[q] && !label[q]) {
            label[q] = id;
            stack.push(q);
          }
        }
      }
    }
    parts.push(part);
  }
  return { label, parts };
}

/** 네모 모양으로 r만큼 부풀린다 (가로, 이어서 세로) */
function fatten(mask: Uint8Array, width: number, height: number, r: number): Uint8Array {
  const wide = new Uint8Array(mask.length);
  for (let y = 0; y < height; y += 1) {
    let reach = -1;
    for (let x = 0; x < width; x += 1) {
      if (!mask[y * width + x]) continue;
      for (let i = Math.max(reach + 1, x - r); i <= Math.min(width - 1, x + r); i += 1) wide[y * width + i] = 1;
      reach = Math.min(width - 1, x + r);
    }
  }
  const fat = new Uint8Array(mask.length);
  for (let x = 0; x < width; x += 1) {
    let reach = -1;
    for (let y = 0; y < height; y += 1) {
      if (!wide[y * width + x]) continue;
      for (let i = Math.max(reach + 1, y - r); i <= Math.min(height - 1, y + r); i += 1) fat[i * width + x] = 1;
      reach = Math.min(height - 1, y + r);
    }
  }
  return fat;
}

/**
 * 긴 곧은 가로줄의 점을 찾는다 (조금 기울어도). 세로줄은 그림을 뒤집어(가로↔세로) 같은 함수로 찾는다.
 * 세로로 얇은 토막(thick 이하)을 옆 칸의 토막과 잇고(가운데가 한 칸 안쪽으로 달라도 이어짐, 가로지르는 획 때문에 끊긴 hole 칸까지 건너뜀),
 * 이어진 길이가 min_long 이상이고 그 가운데 절반 넘는 칸에 줄 굵기의 토막이 있으며(나머지는 다른 잉크에 덮인 칸) 처음과 끝을 이은 곧은 선에서 벗어나지 않으면 줄로 본다
 */
function long_rules(ink: Uint8Array, width: number, height: number, min_long: number, thick: number, hole: number): Uint8Array {
  const rule = new Uint8Array(ink.length);
  const col_from = new Int32Array(width + 1);
  const top: number[] = [];
  const bottom: number[] = [];
  for (let x = 0; x < width; x += 1) {
    col_from[x] = top.length;
    for (let y = 0; y < height; y += 1) {
      if (!ink[y * width + x]) continue;
      let end = y;
      while (end + 1 < height && ink[(end + 1) * width + x]) end += 1;
      if (end - y + 1 <= thick) {
        top.push(y);
        bottom.push(end);
      }
      y = end;
    }
  }
  col_from[width] = top.length;
  const count = top.length;
  const prev = new Int32Array(count).fill(-1);
  const first_x = new Int32Array(count);
  const first_y = new Float32Array(count);
  const filled = new Int32Array(count);
  const has_next = new Uint8Array(count);
  const col_of = new Int32Array(count);
  const far_back = Math.max(hole + 1, Math.round(min_long * 0.5));
  for (let x = 0; x < width; x += 1) {
    for (let r = col_from[x]; r < col_from[x + 1]; r += 1) {
      col_of[r] = x;
      const mid = (top[r] + bottom[r]) / 2;
      let best = -1;
      // 빈 칸은 hole 칸까지만 건너고, 다른 잉크(줄을 덮은 서명 획)가 그 높이를 덮은 칸은 더 멀리(far_back)까지 건넌다
      const row = Math.round(mid);
      for (let back = 1, empty = 0; back <= far_back && x - back >= 0 && best < 0; back += 1) {
        const reach = 1 + (back - 1) * 0.15;
        for (let q = col_from[x - back]; q < col_from[x - back + 1]; q += 1) {
          if (Math.abs((top[q] + bottom[q]) / 2 - mid) > reach) continue;
          if (best < 0 || filled[q] > filled[best]) best = q;
        }
        if (best >= 0) break;
        const at = row * width + x - back;
        if (!(ink[at] || (row > 0 && ink[at - width]) || (row < height - 1 && ink[at + width])) && (empty += 1) > hole) break;
      }
      if (best < 0) {
        first_x[r] = x;
        first_y[r] = mid;
        filled[r] = 1;
      } else {
        prev[r] = best;
        has_next[best] = 1;
        first_x[r] = first_x[best];
        first_y[r] = first_y[best];
        filled[r] = filled[best] + 1;
      }
    }
  }
  for (let r = 0; r < count; r += 1) {
    if (has_next[r]) continue;
    const span = col_of[r] - first_x[r] + 1;
    if (span < min_long || filled[r] < span * 0.5) continue;
    // 줄 굵기 = 토막 높이의 가운데 값. 그보다 눈에 띄게 두꺼운 토막은 줄과 맞닿은 다른 것(직인 글자·서명 획)이므로 곧은지 볼 때도, 지울 때도 뺀다
    const chain: number[] = [];
    for (let q = r; q >= 0; q = prev[q]) chain.push(q);
    const talls = chain.map((q) => bottom[q] - top[q] + 1).sort((a, b) => a - b);
    const line_thick = talls[talls.length >> 1] * 1.6 + 1;
    const clean = chain.filter((q) => bottom[q] - top[q] + 1 <= line_thick);
    if (clean.length < span * 0.5) continue;
    const last = clean[0];
    const start = clean[clean.length - 1];
    const run = Math.max(1, col_of[last] - col_of[start]);
    if (run < min_long * 0.6) continue;
    const mid_of = (q: number) => (top[q] + bottom[q]) / 2;
    const slope = (mid_of(last) - mid_of(start)) / run;
    if (Math.abs(slope) > 0.15) continue;
    const bend = Math.max(1.5, run * 0.006);
    if (clean.some((q) => Math.abs(mid_of(q) - (mid_of(start) + slope * (col_of[q] - col_of[start]))) > bend)) continue;
    // 찾은 줄을 그림 폭 끝까지 늘여, 그 선 위에 놓인 얇은 토막을 모두 지운다 (서명 획이 길게 덮어 끊긴 줄의 나머지 토막)
    for (let x = 0; x < width; x += 1) {
      const at = mid_of(start) + slope * (x - col_of[start]);
      for (let q = col_from[x]; q < col_from[x + 1]; q += 1) {
        if (bottom[q] - top[q] + 1 <= line_thick && Math.abs(mid_of(q) - at) <= 1.5 + bend * 0.5) for (let y = top[q]; y <= bottom[q]; y += 1) rule[y * width + x] = 1;
      }
    }
  }
  return rule;
}

/** 가로·세로를 바꾼 그림 */
function turned(mask: Uint8Array, width: number, height: number): Uint8Array {
  const out = new Uint8Array(mask.length);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) out[x * height + y] = mask[y * width + x];
  return out;
}

/** mask의 점까지의 거리(점 단위 어림, 가로·세로 1, 대각선 1.4)를 5배 한 값. limit를 넘는 곳은 정확하지 않아도 된다 */
function distance_to(mask: Uint8Array, width: number, height: number): Uint16Array {
  const far = 60000;
  const dist = new Uint16Array(mask.length);
  for (let p = 0; p < mask.length; p += 1) dist[p] = mask[p] ? 0 : far;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const p = y * width + x;
      let d = dist[p];
      if (!d) continue;
      if (x > 0) d = Math.min(d, dist[p - 1] + 5);
      if (y > 0) {
        d = Math.min(d, dist[p - width] + 5);
        if (x > 0) d = Math.min(d, dist[p - width - 1] + 7);
        if (x < width - 1) d = Math.min(d, dist[p - width + 1] + 7);
      }
      dist[p] = Math.min(far, d);
    }
  }
  for (let y = height - 1; y >= 0; y -= 1) {
    for (let x = width - 1; x >= 0; x -= 1) {
      const p = y * width + x;
      let d = dist[p];
      if (!d) continue;
      if (x < width - 1) d = Math.min(d, dist[p + 1] + 5);
      if (y < height - 1) {
        d = Math.min(d, dist[p + width] + 5);
        if (x < width - 1) d = Math.min(d, dist[p + width + 1] + 7);
        if (x > 0) d = Math.min(d, dist[p + width - 1] + 7);
      }
      dist[p] = Math.min(far, d);
    }
  }
  return dist;
}

/** 글자 줄 하나의 띠: 가로 범위와, 칸마다의 위·아래 끝 (기울어진 줄은 기울기를 따라간다) */
type TextBand = { xa: number; xb: number; tall: number; spans: [number, number][]; top: (x: number) => number; bottom: (x: number) => number };

/** 글자로 판단된 덩어리들을 줄로 묶어, 줄마다의 띠를 만든다 (글자가 셋 이상인 줄만) */
function text_bands(boxes: InkPart[], width: number): TextBand[] {
  const sorted = [...boxes].sort((a, b) => a.y0 + a.y1 - (b.y0 + b.y1));
  const rows: InkPart[][] = [];
  let bottom = -1;
  for (const box of sorted) {
    if (!rows.length || (box.y0 + box.y1) / 2 > bottom) {
      rows.push([]);
      bottom = -1;
    }
    rows[rows.length - 1].push(box);
    if (bottom < 0) bottom = box.y1;
  }
  const bands: TextBand[] = [];
  for (const row of rows) {
    if (row.length < 3) continue;
    // 줄의 기울기: 글자 가운데 점들에 맞춘 곧은 선
    let sx = 0;
    let sy = 0;
    for (const box of row) {
      sx += (box.x0 + box.x1) / 2;
      sy += (box.y0 + box.y1) / 2;
    }
    const mx = sx / row.length;
    const my = sy / row.length;
    let up = 0;
    let down = 0;
    for (const box of row) {
      up += ((box.x0 + box.x1) / 2 - mx) * ((box.y0 + box.y1) / 2 - my);
      down += ((box.x0 + box.x1) / 2 - mx) ** 2;
    }
    const slope = down > 0 ? Math.max(-0.15, Math.min(0.15, up / down)) : 0;
    const line = (x: number) => my + slope * (x - mx);
    let over = 0;
    let under = 0;
    let x0 = width;
    let x1 = -1;
    for (const box of row) {
      const at = line((box.x0 + box.x1) / 2);
      over = Math.max(over, at - box.y0);
      under = Math.max(under, box.y1 - at);
      x0 = Math.min(x0, box.x0);
      x1 = Math.max(x1, box.x1);
    }
    const tall = over + under + 1;
    const room = tall * 0.2 + 1;
    bands.push({
      xa: Math.max(0, Math.round(x0 - tall * 2.5)),
      xb: Math.min(width - 1, Math.round(x1 + tall * 2.5)),
      tall,
      spans: row.map((box) => [box.x0, box.x1]),
      top: (x) => Math.round(line(x) - over - room),
      bottom: (x) => Math.round(line(x) + under + room),
    });
  }
  return bands;
}

/**
 * 검은 서명 획과 맞닿아 한 덩어리가 된 인쇄 글자의 점을 찾는다 (2026-12-12 담당자 요청).
 * 글자 줄의 띠 안에서, 띠 밖으로 이어지는 곳(출구)이 둘 이상인 덩어리는 출구와 출구를 잇는 가장 짧은 길 가까이의 점만 획으로 보고,
 * 그 길에서 곁가지로 뻗은 점(획에 붙은 글자)을 지울 점으로 돌려준다. 출구가 하나뿐이면 출구에서 가장 먼 곳까지의 길만 남긴다 (띠 안에서 끝나는 획).
 * 출구가 없는 덩어리(띠 안에 통째로 든 것)는 건드리지 않는다.
 * free = 글자로 판단되지 않은 검은 점
 */
function fused_text(free: Uint8Array, width: number, height: number, bands: TextBand[]): Uint8Array {
  const drop = new Uint8Array(free.length);
  const slot = new Int32Array(free.length);
  const far = 60000;
  const steps = [-1, 0, 5, 1, 0, 5, 0, -1, 5, 0, 1, 5, -1, -1, 7, 1, -1, 7, -1, 1, 7, 1, 1, 7];
  for (const band of bands) {
    // 띠 안의 점에 번호를 붙인다
    const pix: number[] = [];
    for (let x = band.xa; x <= band.xb; x += 1) {
      for (let y = Math.max(0, band.top(x)); y <= Math.min(height - 1, band.bottom(x)); y += 1) {
        const p = y * width + x;
        if (!free[p] || drop[p]) continue;
        pix.push(p);
        slot[p] = pix.length;
      }
    }
    const count = pix.length;
    if (count) {
      // 이어진 덩어리, 덩어리마다의 둘레(획 굵기 어림)
      const part = new Int32Array(count).fill(-1);
      const areas: number[] = [];
      const rims: number[] = [];
      for (let start = 0; start < count; start += 1) {
        if (part[start] >= 0) continue;
        const id = areas.length;
        let area = 0;
        let rim = 0;
        const stack = [start];
        part[start] = id;
        while (stack.length) {
          const i = stack.pop() as number;
          const p = pix[i];
          const x = p % width;
          const y = (p - x) / width;
          area += 1;
          if (x === 0 || y === 0 || x === width - 1 || y === height - 1 || !free[p - 1] || !free[p + 1] || !free[p - width] || !free[p + width]) rim += 1;
          for (let s = 0; s < steps.length; s += 3) {
            const nx = x + steps[s];
            const ny = y + steps[s + 1];
            if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
            const j = slot[ny * width + nx] - 1;
            if (j >= 0 && part[j] < 0) {
              part[j] = id;
              stack.push(j);
            }
          }
        }
        areas.push(area);
        rims.push(rim);
      }
      // 출구: 띠 밖의 점 가운데 띠 안의 점과 맞닿은 것. 서로 이어진 출구 점은 한 출구
      const gate_of = new Map<number, number>();
      const gate_doors: number[][] = [];
      for (let i = 0; i < count; i += 1) {
        const p = pix[i];
        const x = p % width;
        const y = (p - x) / width;
        for (let s = 0; s < steps.length; s += 3) {
          const nx = x + steps[s];
          const ny = y + steps[s + 1];
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const q = ny * width + nx;
          if (!free[q] || slot[q] || gate_of.has(q)) continue;
          const id = gate_doors.length;
          gate_doors.push([]);
          gate_of.set(q, id);
          const stack = [q];
          while (stack.length) {
            const g = stack.pop() as number;
            const gx = g % width;
            const gy = (g - gx) / width;
            for (let t = 0; t < steps.length; t += 3) {
              const mx = gx + steps[t];
              const my = gy + steps[t + 1];
              if (mx < 0 || my < 0 || mx >= width || my >= height) continue;
              const m = my * width + mx;
              if (!free[m]) continue;
              if (slot[m]) {
                if (!gate_doors[id].includes(slot[m] - 1)) gate_doors[id].push(slot[m] - 1);
              } else if (!gate_of.has(m)) {
                // 출구 점끼리는 띠 가장자리를 따라서만 잇는다: 띠 안의 점과 맞닿은 점만
                let touch = false;
                for (let u = 0; u < steps.length && !touch; u += 3) {
                  const ux = mx + steps[u];
                  const uy = my + steps[u + 1];
                  if (ux >= 0 && uy >= 0 && ux < width && uy < height && slot[uy * width + ux]) touch = true;
                }
                if (touch) {
                  gate_of.set(m, id);
                  stack.push(m);
                }
              }
            }
          }
        }
      }
      // zone을 주면 그 번호의 점 안에서만 번진다
      const zone = new Int32Array(count).fill(-1);
      const spread = (from: number[], only = -2): Uint16Array => {
        const dist = new Uint16Array(count).fill(far);
        const queue = [...from];
        for (const i of from) dist[i] = 0;
        for (let head = 0; head < queue.length; head += 1) {
          const i = queue[head];
          const p = pix[i];
          const x = p % width;
          const y = (p - x) / width;
          for (let s = 0; s < steps.length; s += 3) {
            const nx = x + steps[s];
            const ny = y + steps[s + 1];
            if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
            const j = slot[ny * width + nx] - 1;
            if (j < 0 || (only > -2 && zone[j] !== only)) continue;
            const d = dist[i] + steps[s + 2];
            if (d < dist[j]) {
              dist[j] = d;
              queue.push(j);
            }
          }
        }
        return dist;
      };
      const gates_in: number[][] = areas.map(() => []);
      gate_doors.forEach((doors, id) => {
        const seen = new Set<number>();
        for (const i of doors) seen.add(part[i]);
        for (const at of seen) gates_in[at].push(id);
      });
      const members: number[][] = areas.map(() => []);
      for (let i = 0; i < count; i += 1) members[part[i]].push(i);
      let zones = 0;
      const found: { cells: number[]; x0: number; x1: number; back: boolean }[] = [];
      for (let at = 0; at < areas.length; at += 1) {
        const gates = gates_in[at];
        if (!gates.length || gates.length > 64) continue;
        const reach = (Math.max(1, (2 * areas[at]) / Math.max(1, rims[at])) * 0.5 + 1.5) * 5;
        const dists = gates.map((id) => spread(gate_doors[id].filter((i) => part[i] === at)));
        let pairs: [Uint16Array, Uint16Array, number][] = [];
        if (gates.length === 1) {
          let deep = members[at][0];
          for (const i of members[at]) if (dists[0][i] > dists[0][deep]) deep = i;
          pairs = [[dists[0], spread([deep]), dists[0][deep]]];
        } else {
          for (let a = 0; a < gates.length; a += 1) {
            for (let b = a + 1; b < gates.length; b += 1) {
              let between = far;
              for (const i of gate_doors[gates[b]]) if (part[i] === at && dists[a][i] < between) between = dists[a][i];
              if (between < far) pairs.push([dists[a], dists[b], between]);
            }
          }
        }
        for (const i of members[at]) {
          let stay = false;
          for (const dist of dists) {
            if (dist[i] <= reach * 0.5) {
              stay = true;
              break;
            }
          }
          for (let k = 0; k < pairs.length && !stay; k += 1) if (pairs[k][0][i] + pairs[k][1][i] - pairs[k][2] <= reach) stay = true;
          if (!stay) drop[pix[i]] = 1;
        }
        // 지울 후보 가운데 서명 획으로 보이는 것은 되살린다: 굵기가 덩어리의 획과 비슷한 한 가닥(거의 모든 점이 한 길 가까이)이고,
        // 남긴 획과 두 곳에서 맞닿았거나(서명의 고리·겹쳐 지나간 획) 한 곳에서 맞닿아 글자 키의 1.5배 넘게 뻗은 것(띠 안에서 끝나는 획)
        const whole = Math.max(1, (2 * areas[at]) / Math.max(1, rims[at]));
        for (const start of members[at]) {
          if (!drop[pix[start]] || zone[start] >= 0) continue;
          const id = zones;
          zones += 1;
          const cells = [start];
          zone[start] = id;
          const doors: number[] = [];
          const sites: number[] = [];
          let rim = 0;
          for (let head = 0; head < cells.length; head += 1) {
            const i = cells[head];
            const p = pix[i];
            const x = p % width;
            const y = (p - x) / width;
            let edge = false;
            let door = false;
            for (let s = 0; s < steps.length; s += 3) {
              const nx = x + steps[s];
              const ny = y + steps[s + 1];
              if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
              const q = ny * width + nx;
              const j = slot[q] - 1;
              if (j >= 0 && drop[q]) {
                if (zone[j] < 0) {
                  zone[j] = id;
                  cells.push(j);
                }
              } else if (free[q]) {
                door = true;
                if (!sites.includes(q)) sites.push(q);
              } else if (steps[s + 2] === 5) edge = true;
            }
            if (edge) rim += 1;
            if (door) doors.push(i);
          }
          const zone_item = { cells, x0: width, x1: -1, back: false };
          for (const i of cells) {
            const x = pix[i] % width;
            if (x < zone_item.x0) zone_item.x0 = x;
            if (x > zone_item.x1) zone_item.x1 = x;
          }
          found.push(zone_item);
          if (!doors.length) continue;
          // 맞닿은 곳의 수: 맞닿은 남긴 점들을 이어진 것끼리 묶는다
          const group = new Map<number, number>();
          let places = 0;
          for (const q of sites) {
            if (group.has(q)) continue;
            group.set(q, places);
            const stack = [q];
            while (stack.length) {
              const g = stack.pop() as number;
              for (const m of sites) if (!group.has(m) && Math.abs((m % width) - (g % width)) <= 2 && Math.abs(Math.floor(m / width) - Math.floor(g / width)) <= 2) {
                group.set(m, places);
                stack.push(m);
              }
            }
            places += 1;
          }
          const thick = (2 * cells.length) / Math.max(1, rim);
          if (thick < whole * 0.6 || thick > whole * 1.5) continue;
          // 한 가닥(고리면 두 가닥)인지: 맞닿은 곳에서의 거리별로 점을 세어, 거의 모든 거리에서 획 두 가닥 굵기를 넘지 않아야 한다
          const from_door = spread(doors, id);
          const levels: number[] = [];
          for (const i of cells) {
            const level = Math.floor(from_door[i] / 5);
            levels[level] = (levels[level] ?? 0) + 1;
          }
          let wide = 0;
          for (const amount of levels) if ((amount ?? 0) > thick * 2.6 + 1) wide += 1;
          if (wide > levels.length * 0.1) continue;
          if (cells.length / thick >= band.tall * 3) zone_item.back = true;
        }
      }
      // 글자 옆에 있는 것만 지운다: 찾은 글자(나 이미 지우기로 한 조각)에서 글자 키의 1.5배 안. 그 밖의 조각은 서명의 일부로 보고 되살린다
      const spans = [...band.spans];
      for (let grew = true; grew; ) {
        grew = false;
        for (const item of found) {
          if (item.back || item.x1 < 0) continue;
          if (!spans.some(([x0, x1]) => item.x0 <= x1 + band.tall * 1.5 && item.x1 >= x0 - band.tall * 1.5)) continue;
          spans.push([item.x0, item.x1]);
          item.x1 = -1;
          grew = true;
        }
      }
      for (const item of found) if (item.x1 >= 0) for (const i of item.cells) drop[pix[i]] = 0;
    }
    for (const p of pix) slot[p] = 0;
  }
  return drop;
}

export function keep_main_ink(rgba: Uint8ClampedArray, width: number, height: number, drop_edge = true, gap_ratio = 0.07): { x0: number; y0: number; x1: number; y1: number } | null {
  const total = width * height;
  if (!total) return null;
  const long_side = Math.max(width, height);

  // 0. 잉크: 진한 점에서 2점 안의 점까지. 진한 점의 기준은 그림에서 가장 진한 쪽(상위 10%)의 60%, firm_alpha를 넘지 않게
  const levels = new Uint32Array(256);
  let soft_count = 0;
  for (let p = 0; p < total; p += 1) {
    const a = rgba[p * 4 + 3];
    if (a < ink_alpha) continue;
    levels[a] += 1;
    soft_count += 1;
  }
  if (!soft_count) return null;
  let top_level = 255;
  for (let seen = 0; top_level > ink_alpha; top_level -= 1) {
    seen += levels[top_level];
    if (seen >= soft_count * 0.1) break;
  }
  const firm_level = Math.min(firm_alpha, Math.max(ink_alpha + 16, Math.round(top_level * 0.6)));
  const ink = new Uint8Array(total);
  for (let p = 0; p < total; p += 1) if (rgba[p * 4 + 3] >= firm_level) ink[p] = 1;
  for (let round = 1; round <= 2; round += 1) {
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const p = y * width + x;
        if (ink[p] || rgba[p * 4 + 3] < ink_alpha) continue;
        let near = false;
        for (let dy = -1; dy <= 1 && !near; dy += 1) {
          const ny = y + dy;
          if (ny < 0 || ny >= height) continue;
          for (let dx = -1; dx <= 1; dx += 1) {
            const nx = x + dx;
            if (nx < 0 || nx >= width || ink[ny * width + nx] !== round) continue;
            // 옅은 점은 붙을 점과 색이 비슷해야 한다 (획에 닿은 갈색 얼룩이 획의 가장자리로 딸려 오지 않게)
            const q = (ny * width + nx) * 4;
            if (rgba[p * 4 + 3] >= 120 || Math.max(Math.abs(rgba[p * 4] - rgba[q]), Math.abs(rgba[p * 4 + 1] - rgba[q + 1]), Math.abs(rgba[p * 4 + 2] - rgba[q + 2])) <= 90) {
              near = true;
              break;
            }
          }
        }
        if (near) ink[p] = round + 1;
      }
    }
  }
  const tint = new Uint8Array(total);
  for (let p = 0; p < total; p += 1) {
    if (!ink[p]) continue;
    ink[p] = 1;
    const r = rgba[p * 4];
    const g = rgba[p * 4 + 1];
    const b = rgba[p * 4 + 2];
    // 어두운 종이 위의 색 잉크는 색 차이 자체가 작아지므로(어두운 사진 속 파란 획), 가장 밝은 채널에 견준 비율로도 본다
    const spread = Math.max(r, g, b) - Math.min(r, g, b);
    if (spread >= tint_from || (spread >= 32 && spread >= Math.max(r, g, b) * 0.45)) tint[p] = 1;
  }
  // 색 판정을 둘레(5×5)의 다수에 맞춘다: JPEG로 얼룩진 파란 획 속의 검은 점, 검은 획 가장자리의 색 번짐
  {
    const flip: number[] = [];
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const p = y * width + x;
        if (!ink[p]) continue;
        let all = 0;
        let colored = 0;
        for (let ny = Math.max(0, y - 2); ny <= Math.min(height - 1, y + 2); ny += 1) {
          for (let nx = Math.max(0, x - 2); nx <= Math.min(width - 1, x + 2); nx += 1) {
            if (!ink[ny * width + nx]) continue;
            all += 1;
            colored += tint[ny * width + nx];
          }
        }
        if (tint[p] ? colored <= all * 0.3 : colored >= all * 0.7) flip.push(p);
      }
    }
    for (const p of flip) tint[p] = tint[p] ? 0 : 1;
  }

  // 1. 긴 곧은 줄: 가로, 이어서 세로. 얇은 점만 지운다 (가로지르는 획은 두꺼워 남는다)
  const rule_thick = Math.max(5, Math.round(long_side * 0.012));
  // 검은 잉크에서만 찾는다: 인쇄된 줄은 검고, 색 있는 긴 획은 서명 밑에 그은 삐침일 수 있다
  const plain = new Uint8Array(total);
  for (let p = 0; p < total; p += 1) if (ink[p] && !tint[p]) plain[p] = 1;
  const rule = long_rules(plain, width, height, Math.max(40, Math.round(width * 0.45)), rule_thick, Math.max(3, Math.round(width * 0.015)));
  const upright = turned(long_rules(turned(plain, width, height), height, width, Math.max(40, Math.round(height * 0.45)), rule_thick, Math.max(3, Math.round(height * 0.015))), height, width);
  // 닫힌 네모 틀(검은 네모 직인의 테두리)은 표 줄이 아니다 (PR 리뷰 2026-12-12 — 검은 네모 직인의 네 변이 긴 줄로 지워졌음).
  // 가로줄 둘·세로줄 둘이 네 모서리에서 만나고(모서리 밖으로 같은 줄이 이어지지 않음), 가로세로 비가 정사각형에 가깝고(0.6~1.67), 그림 가장자리에 닿지 않으면 남긴다.
  // 표 칸은 보통 옆 칸으로 줄이 이어지거나 가로로 길어 여기에 들지 않는다 (한계: 오려 낸 그림 안에 정사각형에 가까운 표 칸 하나가 통째로 있으면 그 칸 선은 남는다)
  {
    const rows = ink_parts(rule, width, height);
    const cols = ink_parts(upright, width, height);
    const near = Math.max(4, Math.round(long_side * 0.03));
    const long_h = rows.parts.map((part, at) => ({ part, at })).filter(({ part }) => part.x1 - part.x0 >= 20);
    const long_v = cols.parts.map((part, at) => ({ part, at })).filter(({ part }) => part.y1 - part.y0 >= 20);
    const keep_h = new Set<number>();
    const keep_v = new Set<number>();
    if (long_h.length <= 12 && long_v.length <= 12) {
      for (const top of long_h) for (const bottom of long_h) {
        if (bottom.part.y0 <= top.part.y1 + 20) continue;
        if (Math.abs(top.part.x0 - bottom.part.x0) > near || Math.abs(top.part.x1 - bottom.part.x1) > near) continue;
        for (const left of long_v) for (const right of long_v) {
          if (right.part.x0 <= left.part.x1 + 20) continue;
          const box = { x0: left.part.x0, x1: right.part.x1, y0: top.part.y0, y1: bottom.part.y1 };
          const shape = (box.x1 - box.x0 + 1) / (box.y1 - box.y0 + 1);
          if (shape < 0.6 || shape > 1.67) continue;
          if (box.x0 < 2 || box.y0 < 2 || box.x1 > width - 3 || box.y1 > height - 3) continue;
          const side_h = (line: InkPart) => Math.abs(line.x0 - box.x0) <= near && Math.abs(line.x1 - box.x1) <= near;
          const side_v = (line: InkPart) => Math.abs(line.y0 - box.y0) <= near && Math.abs(line.y1 - box.y1) <= near;
          if (!side_h(top.part) || !side_h(bottom.part) || !side_v(left.part) || !side_v(right.part)) continue;
          // 모서리 밖으로 같은 줄이 이어지면 표의 한 칸이다 (칸막이 세로줄과 만나는 곳에서 가로줄 토막이 나뉜다)
          const goes_on_h = (line: InkPart) => rows.parts.some((other) => other !== line && Math.abs(other.y0 - line.y0) <= 3 && ((other.x0 > line.x1 && other.x0 - line.x1 <= near * 2) || (other.x1 < line.x0 && line.x0 - other.x1 <= near * 2)));
          const goes_on_v = (line: InkPart) => cols.parts.some((other) => other !== line && Math.abs(other.x0 - line.x0) <= 3 && ((other.y0 > line.y1 && other.y0 - line.y1 <= near * 2) || (other.y1 < line.y0 && line.y0 - other.y1 <= near * 2)));
          if (goes_on_h(top.part) || goes_on_h(bottom.part) || goes_on_v(left.part) || goes_on_v(right.part)) continue;
          keep_h.add(top.at).add(bottom.at);
          keep_v.add(left.at).add(right.at);
        }
      }
    }
    if (keep_h.size) for (let p = 0; p < total; p += 1) if (rule[p] && keep_h.has(rows.label[p] - 1)) rule[p] = 0;
    if (keep_v.size) for (let p = 0; p < total; p += 1) if (upright[p] && keep_v.has(cols.label[p] - 1)) upright[p] = 0;
  }
  const dark = new Uint8Array(total);
  for (let p = 0; p < total; p += 1) {
    if (rule[p] || upright[p]) {
      rule[p] = 1;
      ink[p] = 0;
      tint[p] = 0;
    }
  }
  // 이어진 잉크 한 덩어리에서 색 있는 점이 절반이 안 되면 통째로 검은 것으로 본다:
  // 심한 JPEG에서는 가는 파란 획이 군데군데만 파랗게 남아, 색으로 나누면 서명이 토막 나고 토막들이 글자 줄처럼 보였다 (합성 그림 47)
  {
    const whole = ink_parts(ink, width, height);
    const colored = new Uint32Array(whole.parts.length);
    for (let p = 0; p < total; p += 1) if (tint[p]) colored[whole.label[p] - 1] += 1;
    for (let p = 0; p < total; p += 1) {
      if (!ink[p]) continue;
      if (tint[p] && colored[whole.label[p] - 1] < whole.parts[whole.label[p] - 1].area * 0.5) tint[p] = 0;
      if (!tint[p]) dark[p] = 1;
    }
  }

  // 3. 색 있는 것: 조금 부풀려 고리·글자를 한 묶음으로. 크고 가장자리에 닿지 않은 묶음을 직인(이나 색 있는 서명)으로 본다
  const tint_groups = ink_parts(fatten(tint, width, height, Math.max(2, Math.round(long_side * 0.01))), width, height, tint);
  const stamps = tint_groups.parts.filter((part) => part.area >= total * 0.001 && !(drop_edge && part.edge) && part.x1 - part.x0 + 1 >= long_side * 0.06 && part.y1 - part.y0 + 1 >= long_side * 0.06);

  // 3-1. 직인의 옅은 획 (2026-12-12 담당자 화면 — 작은 문서 조각에서 직인 안쪽 고리와 글자가 옅은 분홍이라 '진한 점에 닿은 잉크'에 들지 못해 지워졌음):
  // 둥글거나 네모난 직인 범위 안에서는, 그 직인의 색과 비슷한 옅은 점도 직인의 잉크로 본다 (긴 줄로 지운 점은 빼고)
  const stamp_rgb: ([number, number, number] | null)[] = stamps.map(() => null);
  {
    const sums = stamps.map(() => [0, 0, 0, 0]);
    const index_of = new Map<InkPart, number>(stamps.map((part, index) => [part, index]));
    for (let p = 0; p < total; p += 1) {
      if (!tint[p]) continue;
      const at = index_of.get(tint_groups.parts[tint_groups.label[p] - 1]);
      if (at === undefined) continue;
      sums[at][0] += rgba[p * 4];
      sums[at][1] += rgba[p * 4 + 1];
      sums[at][2] += rgba[p * 4 + 2];
      sums[at][3] += 1;
    }
    stamps.forEach((box, at) => {
      const wide = box.x1 - box.x0 + 1;
      const tall = box.y1 - box.y0 + 1;
      if (!sums[at][3] || wide > tall * 2.2 || tall > wide * 2.2) return;
      const [r, g, b] = [sums[at][0] / sums[at][3], sums[at][1] / sums[at][3], sums[at][2] / sums[at][3]];
      stamp_rgb[at] = [r, g, b];
      for (let y = box.y0; y <= box.y1; y += 1) {
        for (let x = box.x0; x <= box.x1; x += 1) {
          const p = y * width + x;
          if (ink[p] || rule[p] || rgba[p * 4 + 3] < ink_alpha) continue;
          const pr = rgba[p * 4];
          const pg = rgba[p * 4 + 1];
          const pb = rgba[p * 4 + 2];
          // 색 있는 점이고(회색 얼룩·그림자 제외) 직인 색과 가까워야 한다
          if (Math.max(pr, pg, pb) - Math.min(pr, pg, pb) < 32 || Math.max(Math.abs(pr - r), Math.abs(pg - g), Math.abs(pb - b)) > 80) continue;
          ink[p] = 1;
          tint[p] = 1;
        }
      }
    });
  }

  // 2. 인쇄 글자: 검은 덩어리(부풀리지 않음)를 하나씩 본다
  // 덩어리는 진한 점만으로 나눈다: 낮은 해상도에서는 글자와 서명 획이 옅은 점으로 이어져 한 덩어리가 되기 때문.
  // 옅은 점은 맞닿은 덩어리에 붙인다 (글자 아닌 덩어리가 먼저 — 서명 획의 가장자리를 글자로 보고 지우지 않게)
  const firm = new Uint8Array(total);
  for (let p = 0; p < total; p += 1) if (dark[p] && rgba[p * 4 + 3] >= firm_level) firm[p] = 1;
  const pieces = ink_parts(firm, width, height);
  const tall_of = (part: InkPart) => part.y1 - part.y0 + 1;
  const wide_of = (part: InkPart) => part.x1 - part.x0 + 1;
  // 덩어리의 둘레 점 수 (획 굵기 어림 = 넓이 × 2 ÷ 둘레)
  const rim = new Uint32Array(pieces.parts.length);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const p = y * width + x;
      const id = pieces.label[p];
      if (!id) continue;
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1 || pieces.label[p - 1] !== id || pieces.label[p + 1] !== id || pieces.label[p - width] !== id || pieces.label[p + width] !== id) rim[id - 1] += 1;
    }
  }
  // 둘레의 75% 넘게 색 있는 점과 맞닿은 검은 덩어리는 색 있는 획의 가장자리(어두운 사진 속 파란 획의 옅은 테두리)로 보고 글자로 보지 않는다
  const tint_rim = new Uint32Array(pieces.parts.length);
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const p = y * width + x;
      const id = pieces.label[p];
      if (id && (tint[p - 1] || tint[p + 1] || tint[p - width] || tint[p + width])) tint_rim[id - 1] += 1;
    }
  }
  const stroke_of = (index: number) => (2 * pieces.parts[index].area) / Math.max(1, rim[index]);
  const fill_of = (part: InkPart) => part.area / (wide_of(part) * tall_of(part));
  /** 손글씨처럼 보이는 덩어리: 크고(긴 변의 6% 이상) 획이 키에 견줘 가늘고 속이 성김. 직인보다 작아도 글자로 보지 않는다 */
  const hand = pieces.parts.map((part, index) => tint_rim[index] >= rim[index] * 0.75 || Math.max(wide_of(part), tall_of(part)) >= long_side * 0.06 && tall_of(part) >= long_side * 0.025 && fill_of(part) <= 0.3 && stroke_of(index) <= tall_of(part) * 0.2);
  // 옅은 점으로 이어진 큰 손글씨: 낮은 해상도의 가는 서명은 진한 점만으로는 토막 나고, 토막끼리 글자 줄처럼 보인다.
  // 옅은 점까지 이은 덩어리가 크고 성기면 그 안의 토막은 '같은 덩어리 밖'의 또래가 있을 때만 글자로 본다
  const loose = ink_parts(dark, width, height);
  const loose_of = new Int32Array(pieces.parts.length);
  for (let p = 0; p < total; p += 1) if (pieces.label[p]) loose_of[pieces.label[p] - 1] = loose.label[p];
  const loose_hand = loose.parts.map((part) => Math.max(wide_of(part), tall_of(part)) >= long_side * 0.12 && tall_of(part) >= long_side * 0.04 && fill_of(part) <= 0.25);
  let tallest = 0;
  for (const part of pieces.parts) if (!part.edge) tallest = Math.max(tallest, tall_of(part));
  for (const part of stamps) tallest = Math.max(tallest, tall_of(part));
  const is_text = new Uint8Array(pieces.parts.length);
  // 직인 범위 안에 통째로 든 검은 덩어리: 직인 밑을 지나는 서명 획의 토막일 수 있어, 같은 줄에 직인 밖의 덩어리가 둘 이상 있을 때만 글자로 본다
  const under_stamp = pieces.parts.map((part) => stamps.some((box) => box.x1 - box.x0 <= (box.y1 - box.y0) * 2.2 && box.y1 - box.y0 <= (box.x1 - box.x0) * 2.2 && part.x0 >= box.x0 && part.x1 <= box.x1 && part.y0 >= box.y0 && part.y1 <= box.y1));
  const small = pieces.parts.map((part, index) => !hand[index] && tall_of(part) <= tallest * 0.5);
  /** 덩어리의 가로 한 줄에서 잉크가 끊기는 횟수 (세로 획 수의 어림): 높이의 30·50·70% 줄 가운데 가장 많은 값 */
  const strokes_of = (part: InkPart, id: number) => {
    let most = 0;
    for (const at of [0.3, 0.5, 0.7]) {
      const y = part.y0 + Math.round((tall_of(part) - 1) * at);
      let runs = 0;
      let on = false;
      for (let x = part.x0; x <= part.x1; x += 1) {
        const now = pieces.label[y * width + x] === id;
        if (now && !on) runs += 1;
        on = now;
      }
      most = Math.max(most, runs);
    }
    return most;
  };
  // 같은 줄(가운데 높이가 비슷한 칸)에 있는 작은 덩어리만 견주도록 줄 높이별로 모아 둔다
  const order = pieces.parts.map((_, index) => index).filter((index) => small[index]).sort((a, b) => pieces.parts[a].y0 + pieces.parts[a].y1 - (pieces.parts[b].y0 + pieces.parts[b].y1));
  order.forEach((index, at) => {
    const part = pieces.parts[index];
    // 붙어 버린 낱말: 가로로 길고 세로 획이 촘촘
    if (!under_stamp[index] && tall_of(part) >= 3 && wide_of(part) >= tall_of(part) * 2.5 && strokes_of(part, index + 1) >= 4) {
      is_text[index] = 1;
      return;
    }
    // 낱글자 줄: 같은 높이 줄에 비슷한 키의 덩어리가 넷 이상
    const middle = (part.y0 + part.y1) / 2;
    let peers = 0;
    let outside = 0;
    const check = (at_other: number) => {
      const other = pieces.parts[at_other];
      if (at_other !== index && loose_of[at_other] === loose_of[index] && loose_hand[loose_of[index] - 1]) return;
      const ratio = tall_of(other) / tall_of(part);
      if (ratio < 0.45 || ratio > 2.2) return;
      if (Math.abs((other.y0 + other.y1) / 2 - middle) <= Math.max(tall_of(part), tall_of(other)) * 0.5) {
        peers += 1;
        if (!under_stamp[at_other]) outside += 1;
      }
    };
    const span = tallest * 0.5;
    for (let i = at; i >= 0 && middle - (pieces.parts[order[i]].y0 + pieces.parts[order[i]].y1) / 2 <= span; i -= 1) check(order[i]);
    for (let i = at + 1; i < order.length && (pieces.parts[order[i]].y0 + pieces.parts[order[i]].y1) / 2 - middle <= span; i += 1) check(order[i]);
    if (peers >= 4 && outside >= (stamps.length ? 2 : 0)) is_text[index] = 1;
  });
  // 글자 크기가 둘로 갈리면(인쇄 글자와 그 두 배가 넘는 손글씨 낱글자) 큰 쪽은 글자로 보지 않는다 — 직인이 기준 높이를 키워 손글씨가 '작은 것'이 된 경우
  {
    const sizes = pieces.parts.map((part, index) => (is_text[index] ? tall_of(part) : 0)).filter((tall) => tall > 0).sort((a, b) => a - b);
    if (sizes.length >= 8) {
      const usual = sizes[sizes.length >> 1];
      pieces.parts.forEach((part, index) => {
        if (is_text[index] && tall_of(part) >= usual * 2.2 && tall_of(part) >= long_side * 0.03) is_text[index] = 0;
      });
    }
  }
  // 글자 줄에 붙은 작은 것(점·쉼표·짧은 글자): 글자 바로 옆, 같은 줄 높이 안
  const texts = () => pieces.parts.map((_, index) => index).filter((index) => is_text[index]);
  for (let round = 0; round < 2; round += 1) {
    const known = texts();
    pieces.parts.forEach((part, index) => {
      if (is_text[index] || hand[index] || under_stamp[index] || tall_of(part) > tallest * 0.5) return;
      const near = known.some((at) => {
        const other = pieces.parts[at];
        if (tall_of(part) > tall_of(other) * 1.6) return false;
        const reach = tall_of(other) * 1.5;
        return part.x0 <= other.x1 + reach && part.x1 >= other.x0 - reach && part.y0 <= other.y1 + tall_of(other) * 0.4 && part.y1 >= other.y0 - tall_of(other) * 0.4;
      });
      if (near) is_text[index] = 1;
    });
  }
  // 검은 직인: 크고 네모에 가까운 검은 덩어리(고리)에 둘러싸인 것은 글자로 보지 않는다 — 가장자리에서 흘려보내 닿지 않는 곳이 고리 안
  const ring_ids = new Set<number>();
  pieces.parts.forEach((part, index) => {
    const w = wide_of(part);
    const h = tall_of(part);
    if (!part.edge && Math.min(w, h) >= long_side * 0.08 && w <= h * 2 && h <= w * 2) ring_ids.add(index + 1);
  });
  if (ring_ids.size) {
    const wall = new Uint8Array(total);
    for (let p = 0; p < total; p += 1) if (ring_ids.has(pieces.label[p])) wall[p] = 1;
    const thick_wall = fatten(wall, width, height, Math.max(1, Math.round(long_side * 0.003)));
    const open = new Uint8Array(total);
    const stack: number[] = [];
    const visit = (p: number) => {
      if (open[p] || thick_wall[p]) return;
      open[p] = 1;
      stack.push(p);
    };
    for (let x = 0; x < width; x += 1) {
      visit(x);
      visit((height - 1) * width + x);
    }
    for (let y = 0; y < height; y += 1) {
      visit(y * width);
      visit(y * width + width - 1);
    }
    while (stack.length) {
      const p = stack.pop() as number;
      const x = p % width;
      if (x > 0) visit(p - 1);
      if (x < width - 1) visit(p + 1);
      if (p >= width) visit(p - width);
      if (p < total - width) visit(p + width);
    }
    const inside = new Uint32Array(pieces.parts.length);
    for (let p = 0; p < total; p += 1) if (pieces.label[p] && !open[p]) inside[pieces.label[p] - 1] += 1;
    pieces.parts.forEach((part, index) => {
      if (is_text[index] && inside[index] >= part.area * 0.8) is_text[index] = 0;
    });
  }
  // 직인 범위 안의 진한 덩어리가 그 직인과 같은 색 기운이면 직인의 글자로 보고 글자로 지우지 않는다 (2026-12-12 담당자 화면 — 작은 스캔에서
  // 직인 안 글자가 붉은 기가 옅은 회색으로 찍혀 검은 인쇄 글자로 지워졌음). 검은 인쇄 글자는 색 기운이 없다(세 채널이 거의 같음)
  {
    const sums = pieces.parts.map(() => [0, 0, 0]);
    for (let p = 0; p < total; p += 1) {
      const id = pieces.label[p];
      if (!id || !is_text[id - 1]) continue;
      sums[id - 1][0] += rgba[p * 4];
      sums[id - 1][1] += rgba[p * 4 + 1];
      sums[id - 1][2] += rgba[p * 4 + 2];
    }
    pieces.parts.forEach((part, index) => {
      if (!is_text[index] || !part.area) return;
      const mean = sums[index].map((sum) => sum / part.area);
      const own = stamps.some((box, at) => {
        const rgb = stamp_rgb[at];
        if (!rgb || part.x0 < box.x0 || part.x1 > box.x1 || part.y0 < box.y0 || part.y1 > box.y1) return false;
        // 직인에서 가장 센 채널과 가장 약한 채널의 차이를, 이 덩어리도 같은 방향으로 4분의 1 넘게 가졌는가
        const top = rgb.indexOf(Math.max(...rgb));
        const low = rgb.indexOf(Math.min(...rgb));
        return mean[top] - mean[low] >= Math.max(10, (rgb[top] - rgb[low]) * 0.25) && Math.max(Math.abs(mean[0] - rgb[0]), Math.abs(mean[1] - rgb[1]), Math.abs(mean[2] - rgb[2])) <= 90;
      });
      if (own) is_text[index] = 0;
    });
  }
  // 옅은 검은 점을 맞닿은 덩어리에 붙인다 (세 번 번지기). 0 = 아직 모름
  const owner = pieces.label;
  for (let round = 0; round < 3; round += 1) {
    const found: number[] = [];
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const p = y * width + x;
        if (!dark[p] || owner[p]) continue;
        let pick = 0;
        for (let dy = -1; dy <= 1; dy += 1) {
          const ny = y + dy;
          if (ny < 0 || ny >= height) continue;
          for (let dx = -1; dx <= 1; dx += 1) {
            const nx = x + dx;
            if (nx < 0 || nx >= width) continue;
            const id = owner[ny * width + nx];
            if (id && (!pick || (is_text[pick - 1] && !is_text[id - 1]))) pick = id;
          }
        }
        if (pick) found.push(p, pick);
      }
    }
    for (let i = 0; i < found.length; i += 2) owner[found[i]] = found[i + 1];
  }
  // 2-1. 검은 획과 맞닿아 한 덩어리가 된 글자: 글자 줄의 띠 안에서 획이 지나가는 길만 남긴다
  const free = new Uint8Array(total);
  for (let p = 0; p < total; p += 1) if (dark[p] && owner[p] && !is_text[owner[p] - 1]) free[p] = 1;
  const fused = fused_text(free, width, height, text_bands(pieces.parts.filter((_, index) => is_text[index]), width));
  const body = new Uint8Array(total);
  for (let p = 0; p < total; p += 1) {
    if ((!dark[p] && !tint[p]) || fused[p]) continue;
    // 색 있는 점, 그리고 글자로 판단되지 않은 검은 점 (어느 덩어리에도 닿지 않은 검은 점은 색 있는 획의 가장자리)
    if (tint[p] || !owner[p] || !is_text[owner[p] - 1]) body[p] = 1;
  }

  // 4. 남은 것을 부풀려 묶고, 가장자리에 닿은 묶음은 버리고, 가장 큰 묶음에서 시작해 가까운 묶음을 더한다
  const groups = ink_parts(fatten(body, width, height, Math.max(1, Math.round(long_side * 0.0025))), width, height, body);
  const tinted = new Uint32Array(groups.parts.length);
  for (let p = 0; p < total; p += 1) if (body[p] && tint[p]) tinted[groups.label[p] - 1] += 1;
  // 아주 작은 조각(티끌): 긴 변의 0.4% 네모보다 작은 것. 그림에 많으면(15개 넘게) 종이가 지저분한 것이므로 모두 버린다
  const speck_area = Math.max(6, Math.round((long_side * 0.004) ** 2));
  const specks = groups.parts.filter((part) => part.area > 0 && part.area <= speck_area).length;
  const dirty = specks > 15;
  const inner = groups.parts.map((part, index) => ({ part, id: index + 1 })).filter((item) => item.part.area > 0 && !(drop_edge && item.part.edge) && !(dirty && item.part.area <= speck_area));
  if (!inner.length) {
    for (let p = 0; p < total; p += 1) rgba[p * 4 + 3] = 0;
    return null;
  }
  inner.sort((a, b) => b.part.area - a.part.area);
  const main_area = inner[0].part.area;
  const kept = new Set<number>([inner[0].id]);
  // 크고 색 있는 묶음(직인)은 떨어져 있어도 남긴다
  for (const item of inner) {
    const part = item.part;
    if (tinted[item.id - 1] >= part.area * 0.5 && part.area >= total * 0.001 && part.x1 - part.x0 + 1 >= long_side * 0.06 && part.y1 - part.y0 + 1 >= long_side * 0.06) kept.add(item.id);
    // 가장 큰 묶음의 5분의 1이 넘는 묶음도 (서명과 직인이 멀리 떨어진 문서)
    else if (part.area >= main_area * 0.2) kept.add(item.id);
  }
  const gap = Math.max(4, long_side * gap_ratio);
  let rest = inner.filter((item) => !kept.has(item.id));
  for (let grew = true; grew && rest.length; ) {
    grew = false;
    const kept_mask = new Uint8Array(total);
    for (let p = 0; p < total; p += 1) if (body[p] && kept.has(groups.label[p])) kept_mask[p] = 1;
    const dist = distance_to(kept_mask, width, height);
    const nearest = new Uint16Array(groups.parts.length).fill(60000);
    for (let p = 0; p < total; p += 1) if (body[p] && dist[p] < nearest[groups.label[p] - 1]) nearest[groups.label[p] - 1] = dist[p];
    const next: typeof rest = [];
    for (const item of rest) {
      // 작은 조각(가장 큰 묶음의 3% 미만)은 더 가까워야 남긴다: 글자의 점은 획 바로 옆에 있고, 종이의 티는 떨어져 있다
      if (nearest[item.id - 1] / 5 > (item.part.area < main_area * 0.03 ? gap * 0.4 : gap)) {
        next.push(item);
        continue;
      }
      kept.add(item.id);
      grew = true;
    }
    rest = next;
  }

  // 5. 남길 점: 남긴 묶음의 잉크 + 그 둘레 2점 안의 옅은 점 (획의 부드러운 가장자리)
  const keep = new Uint8Array(total);
  let x0 = width;
  let y0 = height;
  let x1 = -1;
  let y1 = -1;
  for (let p = 0; p < total; p += 1) {
    if (!body[p] || !kept.has(groups.label[p])) continue;
    keep[p] = 1;
    const x = p % width;
    const y = (p - x) / width;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  for (let round = 0; round < 2; round += 1) {
    const from = round + 1;
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const p = y * width + x;
        if (keep[p] || ink[p] || rule[p] || rgba[p * 4 + 3] === 0) continue;
        if ((x > 0 && keep[p - 1] === from) || (x < width - 1 && keep[p + 1] === from) || (y > 0 && keep[p - width] === from) || (y < height - 1 && keep[p + width] === from)) keep[p] = from + 1;
      }
    }
  }
  for (let p = 0; p < total; p += 1) if (!keep[p]) rgba[p * 4 + 3] = 0;
  return x1 < 0 ? null : { x0, y0, x1, y1 };
}

/** 이미지 창에서 끌어 고른 부분: 그림 전체에 대한 비율(0~1) */
export type SealCrop = { x: number; y: number; width: number; height: number };

export class SealError extends Error {}

/**
 * 흰(종이) 배경을 투명하게 (2026-12-11 담당자 요청 — 기업 서명은 스캔본·캡처로 받아, 밑줄 위에 겹치면 흰 네모가 밑줄과 옆 글자를 가렸음).
 * 이 브라우저에서 점 계산만 한다(서버·AI로 보내지 않음). rgba를 그 자리에서 바꾸고, 바꿨는지와 잉크가 있는 범위를 돌려준다.
 * - 종이 색: 가장자리 띠의 밝은 점들(밝기 상위 절반) 평균 — 약간 회색인 스캔 종이도 맞춘다. 가장자리가 어두우면(사진·색 바탕) 바꾸지 않는다
 * - 점마다 종이 색과의 차이(채널별 차이 중 가장 큰 것)로 투명도: clear_from 이하는 투명, solid_from 이상은 불투명, 사이는 점점
 * - 반투명 점은 종이 색이 섞인 만큼 빼서 잉크 색을 되살린다 (겹쳤을 때 흰 테두리가 남지 않게)
 * - 이미 투명한 곳이 있는 PNG(투명 서명)는 그대로
 */
export const clear_from = 26;
// 흰 종이 위에서는 반투명 점도 색을 되살려 원래와 똑같이 보이므로, 넉넉히 잡아 가장자리를 부드럽게 (짙은 잉크는 차이 200 이상이라 불투명)
export const solid_from = 160;
export function clear_paper(rgba: Uint8ClampedArray, width: number, height: number): { changed: boolean; box: { x0: number; y0: number; x1: number; y1: number } | null } {
  const total = width * height;
  if (!total) return { changed: false, box: null };
  let see_through = 0;
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i] < 250) see_through += 1;
  if (see_through > total * 0.02) return { changed: false, box: null };
  // 가장자리 띠 (긴 변의 3%, 최소 1px)
  const band = Math.max(1, Math.round(Math.max(width, height) * 0.0025));
  const edge: number[] = [];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (x >= band && x < width - band && y >= band && y < height - band) continue;
      edge.push((y * width + x) * 4);
    }
  }
  const lum = (at: number) => 0.299 * rgba[at] + 0.587 * rgba[at + 1] + 0.114 * rgba[at + 2];
  edge.sort((a, b) => lum(b) - lum(a));
  const bright = edge.slice(0, Math.max(1, Math.ceil(edge.length / 2)));
  const paper = [0, 1, 2].map((c) => bright.reduce((sum, at) => sum + rgba[at + c], 0) / bright.length);
  if (0.299 * paper[0] + 0.587 * paper[1] + 0.114 * paper[2] < 170) return { changed: false, box: null };
  let x0 = width;
  let y0 = height;
  let x1 = -1;
  let y1 = -1;
  for (let p = 0; p < total; p += 1) {
    const at = p * 4;
    const diff = Math.max(paper[0] - rgba[at], paper[1] - rgba[at + 1], paper[2] - rgba[at + 2], rgba[at] - paper[0], rgba[at + 1] - paper[1], rgba[at + 2] - paper[2]);
    const alpha = Math.min(1, Math.max(0, (diff - clear_from) / (solid_from - clear_from)));
    if (alpha <= 0) {
      rgba[at + 3] = 0;
      continue;
    }
    if (alpha < 1) for (let c = 0; c < 3; c += 1) rgba[at + c] = Math.min(255, Math.max(0, Math.round((rgba[at + c] - (1 - alpha) * paper[c]) / alpha)));
    rgba[at + 3] = Math.round(alpha * 255);
    const x = p % width;
    const y = (p - x) / width;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  return { changed: true, box: x1 < 0 ? null : { x0, y0, x1, y1 } };
}

/**
 * clear_white: 흰 배경을 투명하게 (이미지 창 체크, 기본 켬)
 * crop: 이미지 창 미리보기에서 끌어 고른 부분만 쓴다. 이때 배경은 주변 밝기 기준(clear_shade)으로 지운다 — 고른 부분은 가장자리가 종이라는 보장이 없고 그림자가 있을 수 있어서
 */
export async function read_seal_image(file: File, options: { clear_white?: boolean; crop?: SealCrop | null } = {}): Promise<SignatureImage> {
  if (!accepted.has(file.type)) throw new SealError("PNG·JPG·WEBP 이미지만 넣을 수 있습니다.");
  if (file.size > max_file_bytes) throw new SealError("20MB 이하 이미지만 넣을 수 있습니다.");
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new SealError("이미지를 읽지 못했습니다. 다른 파일로 다시 시도해 주세요.");
  }
  // 고른 부분(없으면 전체)의 원래 그림 안 자리
  const crop = options.crop ?? null;
  const from_x = crop ? Math.min(bitmap.width - 1, Math.max(0, Math.round(crop.x * bitmap.width))) : 0;
  const from_y = crop ? Math.min(bitmap.height - 1, Math.max(0, Math.round(crop.y * bitmap.height))) : 0;
  const from_w = crop ? Math.min(bitmap.width - from_x, Math.max(1, Math.round(crop.width * bitmap.width))) : bitmap.width;
  const from_h = crop ? Math.min(bitmap.height - from_y, Math.max(1, Math.round(crop.height * bitmap.height))) : bitmap.height;
  const scale = Math.min(1, max_side / Math.max(from_w, from_h));
  const width = Math.max(1, Math.round(from_w * scale));
  const height = Math.max(1, Math.round(from_h * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) {
    bitmap.close();
    throw new SealError("이 브라우저에서는 이미지를 처리할 수 없습니다.");
  }
  context.drawImage(bitmap, from_x, from_y, from_w, from_h, 0, 0, width, height);
  bitmap.close();
  const name = file.name.slice(0, 80);
  if (options.clear_white) {
    const pixels = context.getImageData(0, 0, width, height);
    const { changed, box } = crop ? { changed: true, box: clear_shade(pixels.data, width, height) } : clear_paper(pixels.data, width, height);
    if (changed) {
      if (!box) throw new SealError(crop ? "고른 부분에서 배경을 지우니 남는 것이 없습니다. 서명·직인이 들어가게 다시 고르거나 '흰 배경 투명하게'를 끄고 넣어 주세요." : "흰 배경을 지우니 남는 것이 없습니다. '흰 배경 투명하게'를 끄고 다시 넣어 주세요.");
      context.putImageData(pixels, 0, 0);
      // 투명해진 둘레 여백은 잘라 낸다 (잉크 둘레 2% 여유). 투명이 필요하므로 PNG로
      const pad = Math.round(Math.max(width, height) * 0.02);
      const left = Math.max(0, box.x0 - pad);
      const top = Math.max(0, box.y0 - pad);
      const crop_w = Math.min(width - 1, box.x1 + pad) - left + 1;
      const crop_h = Math.min(height - 1, box.y1 + pad) - top + 1;
      const out = document.createElement("canvas");
      out.width = crop_w;
      out.height = crop_h;
      const out_context = out.getContext("2d");
      if (!out_context) throw new SealError("이 브라우저에서는 이미지를 처리할 수 없습니다.");
      out_context.drawImage(canvas, left, top, crop_w, crop_h, 0, 0, crop_w, crop_h);
      return { data_url: out.toDataURL("image/png"), width: crop_w, height: crop_h, name };
    }
  }
  const data_url = canvas.toDataURL(file.type === "image/jpeg" ? "image/jpeg" : "image/png", 0.9);
  return { data_url, width, height, name };
}

/**
 * 서명만 남기기 (2026-12-11 담당자 요청 — 이미지 창에서 한 번 눌러 서명·직인만): 그림(고른 부분이 있으면 그 부분)에서 배경을 지우고(clear_shade)
 * 서명이 아닌 것(볼펜·스프링·가장자리 그림자)을 덜어 낸 뒤(keep_main_ink) 남은 범위만 잘라 투명 PNG로 돌려준다.
 * 가는 획이 흐려지지 않게 긴 변 auto_side까지 크게 놓고 처리한 뒤 저장 크기(max_side)로 줄인다. 이 브라우저 안에서만 처리
 */
export const auto_side = 1200;
export async function auto_seal_image(file: File, crop: SealCrop | null = null): Promise<SignatureImage> {
  if (!accepted.has(file.type)) throw new SealError("PNG·JPG·WEBP 이미지만 넣을 수 있습니다.");
  if (file.size > max_file_bytes) throw new SealError("20MB 이하 이미지만 넣을 수 있습니다.");
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new SealError("이미지를 읽지 못했습니다. 다른 파일로 다시 시도해 주세요.");
  }
  const from_x = crop ? Math.min(bitmap.width - 1, Math.max(0, Math.round(crop.x * bitmap.width))) : 0;
  const from_y = crop ? Math.min(bitmap.height - 1, Math.max(0, Math.round(crop.y * bitmap.height))) : 0;
  const from_w = crop ? Math.min(bitmap.width - from_x, Math.max(1, Math.round(crop.width * bitmap.width))) : bitmap.width;
  const from_h = crop ? Math.min(bitmap.height - from_y, Math.max(1, Math.round(crop.height * bitmap.height))) : bitmap.height;
  const scale = Math.min(1, auto_side / Math.max(from_w, from_h));
  const width = Math.max(1, Math.round(from_w * scale));
  const height = Math.max(1, Math.round(from_h * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) {
    bitmap.close();
    throw new SealError("이 브라우저에서는 이미지를 처리할 수 없습니다.");
  }
  context.drawImage(bitmap, from_x, from_y, from_w, from_h, 0, 0, width, height);
  bitmap.close();
  const pixels = context.getImageData(0, 0, width, height);
  const nothing = "서명·직인을 찾지 못했습니다. 서명 부분을 끌어서 고른 뒤 다시 눌러 주세요.";
  if (!clear_shade(pixels.data, width, height)) throw new SealError(nothing);
  // 가장자리에 닿은 것을 버리고 남는 것이 없으면(서명이 그림·고른 부분의 가장자리에 닿음) 가장자리 것도 후보로 두고 다시 한다
  const before = new Uint8ClampedArray(pixels.data);
  let box = keep_main_ink(pixels.data, width, height);
  if (!box) {
    pixels.data.set(before);
    box = keep_main_ink(pixels.data, width, height, false);
  }
  if (!box) throw new SealError(nothing);
  context.putImageData(pixels, 0, 0);
  const pad = Math.round(Math.max(width, height) * 0.01);
  const left = Math.max(0, box.x0 - pad);
  const top = Math.max(0, box.y0 - pad);
  const cut_w = Math.min(width - 1, box.x1 + pad) - left + 1;
  const cut_h = Math.min(height - 1, box.y1 + pad) - top + 1;
  const shrink = Math.min(1, max_side / Math.max(cut_w, cut_h));
  const out = document.createElement("canvas");
  out.width = Math.max(1, Math.round(cut_w * shrink));
  out.height = Math.max(1, Math.round(cut_h * shrink));
  const out_context = out.getContext("2d");
  if (!out_context) throw new SealError("이 브라우저에서는 이미지를 처리할 수 없습니다.");
  out_context.imageSmoothingQuality = "high";
  out_context.drawImage(canvas, left, top, cut_w, cut_h, 0, 0, out.width, out.height);
  return { data_url: out.toDataURL("image/png"), width: out.width, height: out.height, name: file.name.slice(0, 80) };
}

/**
 * 붙여넣기(Ctrl+V)·끌어 놓기 자료에서 이미지 파일 하나 (2026-12-11 담당자 요청 — 메일·카톡으로 받은 서명 이미지를 파일로 저장하지 않고 바로 넣게).
 * 넣을 수 있는 형식(PNG·JPG·WEBP)이 없으면 null
 */
export function image_file_of(data: Pick<DataTransfer, "items" | "files"> | null): File | null {
  if (!data) return null;
  for (const item of Array.from(data.items ?? [])) {
    if (item.kind === "file" && accepted.has(item.type)) {
      const file = item.getAsFile();
      if (file) return file;
    }
  }
  return Array.from(data.files ?? []).find((file) => accepted.has(file.type)) ?? null;
}

/** 이미지 대신 무엇이 들어 있는지 — 안내 글을 고르는 데 쓴다. other_file: 다른 형식 파일, link: 이미지 주소만(일부 메일 프로그램) */
export function pasted_kind(data: Pick<DataTransfer, "items" | "files" | "getData"> | null): "image" | "other_file" | "link" | "none" {
  if (!data) return "none";
  if (image_file_of(data)) return "image";
  if (Array.from(data.items ?? []).some((item) => item.kind === "file") || (data.files?.length ?? 0) > 0) return "other_file";
  return /<img\b/i.test(data.getData("text/html") ?? "") ? "link" : "none";
}

/** pasted_kind가 image가 아닐 때 이미지 창에 띄울 안내 */
export const paste_hint: Record<"other_file" | "link" | "none", string> = {
  other_file: "PNG·JPG·WEBP 이미지만 넣을 수 있습니다.",
  link: "이미지 주소만 복사되어 넣지 못했습니다. 이미지를 마우스 오른쪽 단추로 '이미지 복사'하거나, 파일로 저장해 올려 주세요.",
  none: "복사한 내용에 이미지가 없습니다. 이미지를 복사한 뒤 다시 Ctrl+V 해 주세요.",
};

export type Seal = SignatureImage & { id: string };

const is_seal = (value: unknown): value is Seal => {
  if (!value || typeof value !== "object") return false;
  const item = value as Record<string, unknown>;
  return (
    typeof item.id === "string" &&
    typeof item.name === "string" &&
    typeof item.data_url === "string" &&
    /^data:image\/(png|jpeg);base64,/.test(item.data_url) &&
    typeof item.width === "number" &&
    typeof item.height === "number" &&
    item.width > 0 &&
    item.height > 0
  );
};

export function list_seals(): Seal[] {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(seals_key) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter(is_seal).slice(0, max_seals) : [];
  } catch {
    return [];
  }
}

function write_seals(list: Seal[]) {
  try {
    window.localStorage.setItem(seals_key, JSON.stringify(list));
  } catch {
    throw new SealError("브라우저 저장 공간이 부족해 이미지를 등록하지 못했습니다. 안 쓰는 이미지를 지우고 다시 시도해 주세요.");
  }
}

/** 자주 쓰는 이미지 등록 (같은 이미지는 한 번만, 최대 max_seals개). 등록한 목록을 돌려준다 */
export function add_seal(image: SignatureImage): Seal[] {
  const list = list_seals();
  if (list.some((seal) => seal.data_url === image.data_url)) return list;
  if (list.length >= max_seals) throw new SealError(`자주 쓰는 이미지는 ${max_seals}개까지 등록할 수 있습니다. 안 쓰는 이미지를 지우고 다시 시도해 주세요.`);
  const next = [...list, { ...image, id: typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}` }];
  write_seals(next);
  return next;
}

export function remove_seal(id: string): Seal[] {
  const next = list_seals().filter((seal) => seal.id !== id);
  write_seals(next);
  return next;
}

/**
 * 직접 그린 서명(캔버스) → 이미지 (2026-12-08 담당자 요청 — 펜으로 서명 그리기).
 * 그린 곳만 남기고(투명 배경 PNG, 둘레 여백 조금) 긴 변 600px 이하로 줄인다. 아무것도 그리지 않았으면 null
 */
export function image_from_drawing(canvas: HTMLCanvasElement, name = "직접 그린 서명"): SignatureImage | null {
  const context = canvas.getContext("2d");
  if (!context) throw new SealError("이 브라우저에서는 그림을 처리할 수 없습니다.");
  const { width, height } = canvas;
  const pixels = context.getImageData(0, 0, width, height).data;
  let left = width;
  let top = height;
  let right = -1;
  let bottom = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (pixels[(y * width + x) * 4 + 3] < 8) continue;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
  }
  if (right < 0) return null;
  const pad = Math.round(Math.max(width, height) * 0.02);
  left = Math.max(0, left - pad);
  top = Math.max(0, top - pad);
  right = Math.min(width - 1, right + pad);
  bottom = Math.min(height - 1, bottom + pad);
  const crop_w = right - left + 1;
  const crop_h = bottom - top + 1;
  const scale = Math.min(1, max_side / Math.max(crop_w, crop_h));
  const out = document.createElement("canvas");
  out.width = Math.max(1, Math.round(crop_w * scale));
  out.height = Math.max(1, Math.round(crop_h * scale));
  const out_context = out.getContext("2d");
  if (!out_context) throw new SealError("이 브라우저에서는 그림을 처리할 수 없습니다.");
  out_context.drawImage(canvas, left, top, crop_w, crop_h, 0, 0, out.width, out.height);
  return { data_url: out.toDataURL("image/png"), width: out.width, height: out.height, name };
}
