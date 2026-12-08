// 사진 선명도 재기 (Claude, 12/8 채채 요청: 흐린 사진이면 안내)
// 긴 변 1200px 흑백으로 줄인 뒤 라플라시안(글자 가장자리의 날카로움) 분산을 8×8칸마다 구하고,
// 글이 많은 상위 16칸의 가운데 값을 쓴다(흰 여백이 넓어도 값이 낮아지지 않게).
// 기준 60: 측정 세트에서 끝까지 잘 읽힌 사진(휴대폰 사진 포함)은 106 이상, 값을 많이 놓친 흐린 사진(중 · 강)은 33 이하였다.
export const BLUR_LIMIT = 60;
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
  const s = Math.min(1, LONG_SIDE / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(3, Math.round(bitmap.width * s)), h = Math.max(3, Math.round(bitmap.height * s));
  const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bitmap, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);
  const gray = new Float32Array(w * h);
  for (let i = 0; i < gray.length; i++) gray[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
  return sharpness_of(gray, w, h);
}

export const BLUR_NOTICE = '사진이 흐려 보입니다. 흐린 글씨는 AI가 비슷한 다른 말로 잘못 적을 수 있습니다. 가능하면 디자인 원본 파일이나 초점이 맞은 사진으로 다시 올려 주세요. 이 사진을 그대로 쓰신다면 자르지 말고 사진 전체로 보내는 편이 더 정확합니다.';
