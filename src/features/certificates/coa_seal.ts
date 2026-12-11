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
 * 서명·직인만 남기기 (2026-12-11 담당자 요청 — 올린 사진에서 한 번 눌러 서명만): clear_shade로 배경을 지운 그림에서 서명이 아닌 것을 덜어 낸다.
 * 사진 속 볼펜·공책 스프링·종이 가장자리 그림자도 '진한 것'이라 clear_shade만으로는 같이 남는다. 색으로는 가릴 수 없어 자리로 가린다:
 * - 잉크 점을 조금 부풀려(긴 변의 0.25%) 가까운 조각끼리 한 묶음으로 본다 (볼펜·스프링은 안쪽이 지워져 조각나 있고, 글자도 획마다 떨어져 있음)
 * - 그림 가장자리에 닿은 묶음은 버린다 (서명은 보통 그림 안쪽에 있고, 볼펜·스프링·책상 무늬는 가장자리까지 이어짐)
 * - 남은 것 가운데 잉크가 가장 많은 묶음에서 시작해 가까운 묶음(긴 변의 gap_ratio 이내)을 차례로 더하고, 멀리 떨어진 묶음은 버린다
 * - 남긴 묶음의 잉크와 그 둘레 2점 안의 옅은 점(획 가장자리)만 두고 나머지는 투명
 * 부풀리는 폭은 사진 한 장(공책 위 서명 옆에 볼펜)으로 맞춘 값: 0.4%면 서명의 긴 꼬리가 볼펜과 한 묶음이 되어 같이 지워졌고 0.25%에서 꼬리가 남았다
 * drop_edge를 끄면 가장자리에 닿은 묶음도 후보로 둔다 (가장자리 규칙으로 남는 것이 없을 때 다시 해 보는 용도)
 * 남긴 범위를 돌려준다 (없으면 null). 서명이 그림 가장자리에 닿아 있으면 같이 지워진다 — 그때는 끌어서 고르는 방법을 쓴다
 */
export const ink_alpha = 48;
export function keep_main_ink(rgba: Uint8ClampedArray, width: number, height: number, drop_edge = true, gap_ratio = 0.07): { x0: number; y0: number; x1: number; y1: number } | null {
  const total = width * height;
  if (!total) return null;
  const ink = new Uint8Array(total);
  for (let p = 0; p < total; p += 1) if (rgba[p * 4 + 3] >= ink_alpha) ink[p] = 1;
  // 부풀리기: 가로로 r, 이어서 세로로 r (네모 모양)
  const r = Math.max(1, Math.round(Math.max(width, height) * 0.0025));
  const wide = new Uint8Array(total);
  for (let y = 0; y < height; y += 1) {
    let reach = -1;
    for (let x = 0; x < width; x += 1) {
      const p = y * width + x;
      if (ink[p]) {
        for (let i = Math.max(reach + 1, x - r); i <= Math.min(width - 1, x + r); i += 1) wide[y * width + i] = 1;
        reach = Math.min(width - 1, x + r);
      }
    }
  }
  const fat = new Uint8Array(total);
  for (let x = 0; x < width; x += 1) {
    let reach = -1;
    for (let y = 0; y < height; y += 1) {
      if (wide[y * width + x]) {
        for (let i = Math.max(reach + 1, y - r); i <= Math.min(height - 1, y + r); i += 1) fat[i * width + x] = 1;
        reach = Math.min(height - 1, y + r);
      }
    }
  }
  // 묶음 나누기 (부풀린 그림에서 이어진 것끼리)
  const label = new Int32Array(total);
  type Part = { area: number; x0: number; y0: number; x1: number; y1: number; edge: boolean };
  const parts: Part[] = [];
  const stack: number[] = [];
  for (let start = 0; start < total; start += 1) {
    if (label[start] || !fat[start]) continue;
    const id = parts.length + 1;
    const part: Part = { area: 0, x0: width, y0: height, x1: -1, y1: -1, edge: false };
    label[start] = id;
    stack.push(start);
    while (stack.length) {
      const p = stack.pop() as number;
      const x = p % width;
      const y = (p - x) / width;
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) part.edge = true;
      if (ink[p]) {
        part.area += 1;
        if (x < part.x0) part.x0 = x;
        if (x > part.x1) part.x1 = x;
        if (y < part.y0) part.y0 = y;
        if (y > part.y1) part.y1 = y;
      }
      if (x > 0 && fat[p - 1] && !label[p - 1]) { label[p - 1] = id; stack.push(p - 1); }
      if (x < width - 1 && fat[p + 1] && !label[p + 1]) { label[p + 1] = id; stack.push(p + 1); }
      if (y > 0 && fat[p - width] && !label[p - width]) { label[p - width] = id; stack.push(p - width); }
      if (y < height - 1 && fat[p + width] && !label[p + width]) { label[p + width] = id; stack.push(p + width); }
    }
    parts.push(part);
  }
  const inner = parts.map((part, index) => ({ part, id: index + 1 })).filter((item) => !(drop_edge && item.part.edge) && item.part.area > 0);
  if (!inner.length) {
    for (let p = 0; p < total; p += 1) rgba[p * 4 + 3] = 0;
    return null;
  }
  // 잉크가 가장 많은 묶음에서 시작해 가까운 묶음을 더한다
  const gap = Math.max(4, Math.max(width, height) * gap_ratio);
  inner.sort((a, b) => b.part.area - a.part.area);
  const main_area = inner[0].part.area;
  const kept = new Set<number>([inner[0].id]);
  const box = { x0: inner[0].part.x0, y0: inner[0].part.y0, x1: inner[0].part.x1, y1: inner[0].part.y1 };
  let rest = inner.slice(1);
  for (let grew = true; grew; ) {
    grew = false;
    const next: typeof rest = [];
    for (const item of rest) {
      const far_x = Math.max(0, item.part.x0 - box.x1, box.x0 - item.part.x1);
      const far_y = Math.max(0, item.part.y0 - box.y1, box.y0 - item.part.y1);
      // 작은 조각(가장 큰 묶음의 3% 미만)은 더 가까워야 남긴다: 글자의 점은 획 바로 옆에 있고, 종이의 티는 떨어져 있다
      if (Math.max(far_x, far_y) > (item.part.area < main_area * 0.03 ? gap * 0.35 : gap)) {
        next.push(item);
        continue;
      }
      kept.add(item.id);
      box.x0 = Math.min(box.x0, item.part.x0);
      box.y0 = Math.min(box.y0, item.part.y0);
      box.x1 = Math.max(box.x1, item.part.x1);
      box.y1 = Math.max(box.y1, item.part.y1);
      grew = true;
    }
    rest = next;
  }
  // 남길 점: 남긴 묶음의 잉크 + 그 둘레 2점 안의 옅은 점 (획의 부드러운 가장자리)
  const keep = new Uint8Array(total);
  for (let p = 0; p < total; p += 1) if (ink[p] && kept.has(label[p])) keep[p] = 1;
  for (let round = 0; round < 2; round += 1) {
    const from = round + 1;
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const p = y * width + x;
        if (keep[p] || ink[p]) continue;
        if ((x > 0 && keep[p - 1] === from) || (x < width - 1 && keep[p + 1] === from) || (y > 0 && keep[p - width] === from) || (y < height - 1 && keep[p + width] === from)) keep[p] = from + 1;
      }
    }
  }
  for (let p = 0; p < total; p += 1) if (!keep[p]) rgba[p * 4 + 3] = 0;
  return box;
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
