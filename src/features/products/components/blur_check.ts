// 사진 선명도 재기 (Claude, 12/8 채채 요청: 흐린 사진이면 안내)
// ① 긴 변 3600px까지만 브라우저가 고품질로 줄이고 ② 흑백으로 바꿔 정수 k×k칸 평균으로 긴 변 약 1200px을 만든 뒤
// ③ 라플라시안(글자 가장자리의 날카로움) 분산을 8×8칸마다 구해 글이 많은 상위 16칸의 가운데 값을 쓴다(흰 여백이 넓어도 낮아지지 않게).
// 12/8 수정: 처음엔 브라우저 drawImage로 바로 1200px까지 줄였는데, 브라우저는 크게 줄일 때 픽셀을 건너뛰어(계단 현상) 흐린 사진도 점수가 높게 나와
// '흐림 중' 가상 전개도에서 안내가 안 떴다 → 크게 줄이는 단계는 직접 칸 평균으로 계산한다.
// 기준 150: 측정 사진(시연 자료 16장 + 흐림 15장 + 가상 전개도 4장)에서 끝까지 잘 읽힌 사진은 313 이상, 값을 놓친 흐린 사진은 67 이하.
export const BLUR_LIMIT = 150;
const FIRST_SIDE = 3600;
const LONG_SIDE = 1200;

export function sharpness_of(gray: Float32Array, w: number, h: number): number {
  const n = 8; const vars: number[] = [];
  for (let ti = 0; ti < n; ti++) for (let tj = 0; tj < n; tj++) {
    const y0 = Math.max(1, Math.floor((ti * (h - 2)) / n) + 1), y1 = Math.floor(((ti + 1) * (h - 2)) / n) + 1;
    const x0 = Math.max(1, Math.floor((tj * (w - 2)) / n) + 1), x1 = Math.floor(((tj + 1) * (w - 2)) / n) + 1;
    let sum = 0, sq = 0, cnt = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const i = y * w + x;
      const v = gray[i - w] + gray[i + w] + gray[i - 1] + gray[i + 1] - 4 * gray[i];
      sum += v; sq += v * v; cnt++;
    }
    if (cnt) vars.push(sq / cnt - (sum / cnt) ** 2);
  }
  vars.sort((a, b) => b - a);
  const top = vars.slice(0, Math.max(1, Math.round(vars.length / 4)));
  return top[Math.floor(top.length / 2)] ?? 0;
}

/** 브라우저에서 사진 선명도. 큰 값일수록 선명. 계산 못 하면 null */
export function measure_sharpness(bitmap: ImageBitmap): number | null {
  const s = Math.min(1, FIRST_SIDE / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(3, Math.round(bitmap.width * s)), h = Math.max(3, Math.round(bitmap.height * s));
  const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bitmap, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);
  canvas.width = canvas.height = 0;
  // k×k칸 평균으로 긴 변 약 1200px
  const k = Math.max(1, Math.round(Math.max(w, h) / LONG_SIDE));
  const W = Math.floor(w / k), H = Math.floor(h / k);
  if (W < 3 || H < 3) return null;
  const gray = new Float32Array(W * H);
  for (let y = 0; y < H * k; y++) {
    const row = Math.floor(y / k) * W;
    for (let x = 0; x < W * k; x++) {
      const i = (y * w + x) * 4;
      gray[row + Math.floor(x / k)] += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    }
  }
  const area = k * k;
  for (let i = 0; i < gray.length; i++) gray[i] /= area;
  return sharpness_of(gray, W, H);
}

export const BLUR_NOTICE = '사진이 흐려 보입니다. 흐린 글씨는 AI가 비슷한 다른 말로 잘못 적을 수 있습니다. 가능하면 디자인 원본 파일이나 초점이 맞은 사진으로 다시 올려 주세요. 이 사진을 그대로 쓰신다면 자르지 말고 사진 전체로 보내는 편이 더 정확합니다.';
