"use client";

// 번역본 이미지(회사 직인·서명·로고 등) 읽기와 '자주 쓰는 이미지' 목록 (2026-12-07 서명 칸 → 2026-12-08 모든 칸, 담당자 요청).
// - 올린 이미지는 브라우저에서 긴 변 600px 이하로 줄여 data URL로 만든다(원본 파일은 남기지 않음). 투명 배경을 살리려고 PNG,
//   JPG 사진은 JPG로 줄여 크기를 줄인다.
// - 자주 쓰는 이미지(회사 직인·로고 등)는 이 브라우저(localStorage eyum_coa:seals)에 최대 12개(2026-12-08 6 → 12, 로고도 넣게) 등록해 두고 고르기만 한다. 다른 기기·팀원과는 공유되지 않는다
//   (CoA 저장 전체가 공용 DB 연결 전 임시 구조). 목록에서 지워도 이미 번역본에 넣은 이미지는 그대로 남는다.
import type { SignatureImage } from "./coa_document";

export const seal_accept = "image/png,image/jpeg,image/webp";
const accepted = new Set(seal_accept.split(","));
const max_file_bytes = 5 * 1024 * 1024;
const max_side = 600;
const seals_key = "eyum_coa:seals";
export const max_seals = 12;

export class SealError extends Error {}

export async function read_seal_image(file: File): Promise<SignatureImage> {
  if (!accepted.has(file.type)) throw new SealError("PNG·JPG·WEBP 이미지만 넣을 수 있습니다.");
  if (file.size > max_file_bytes) throw new SealError("5MB 이하 이미지만 넣을 수 있습니다.");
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
  const data_url = canvas.toDataURL(file.type === "image/jpeg" ? "image/jpeg" : "image/png", 0.9);
  return { data_url, width, height, name: file.name.slice(0, 80) };
}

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
