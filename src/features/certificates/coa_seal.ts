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
  const band = Math.max(1, Math.round(Math.max(width, height) * 0.03));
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

/** clear_white: 흰 배경을 투명하게 (이미지 창 체크, 기본 켬) */
export async function read_seal_image(file: File, options: { clear_white?: boolean } = {}): Promise<SignatureImage> {
  if (!accepted.has(file.type)) throw new SealError("PNG·JPG·WEBP 이미지만 넣을 수 있습니다.");
  if (file.size > max_file_bytes) throw new SealError("20MB 이하 이미지만 넣을 수 있습니다.");
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new SealError("이미지를 읽지 못했습니다. 다른 파일로 다시 시도해 주세요.");
  }
  const scale = Math.min(1, max_side / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) {
    bitmap.close();
    throw new SealError("이 브라우저에서는 이미지를 처리할 수 없습니다.");
  }
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const name = file.name.slice(0, 80);
  if (options.clear_white) {
    const pixels = context.getImageData(0, 0, width, height);
    const { changed, box } = clear_paper(pixels.data, width, height);
    if (changed) {
      if (!box) throw new SealError("흰 배경을 지우니 남는 것이 없습니다. '흰 배경 투명하게'를 끄고 다시 넣어 주세요.");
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
