'use client';
// 사진을 보내기 전에 브라우저에서 줄인다 (12/7): 휴대폰 · 디자인 원본 사진은 크기가 크고, AI 받아 적기에는 긴 변 2000px 안팎이면 충분하다.
// 원본 파일은 화면 대조용으로만 쓰고 서버에는 줄인 jpg만 보낸다.
import { MAX_UPLOAD_BYTES } from './upload_limits';

// 12/7: AI에 원래 해상도(detail original, 최대 6000px)로 보내므로 3000px까지 둔다 (작은 글씨 판독)
const LONG_SIDE = 3000;

export async function shrink_image(file: File): Promise<File> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    const long = Math.max(bitmap.width, bitmap.height);
    if (long <= LONG_SIDE && file.size <= MAX_UPLOAD_BYTES) return file;
    const base = file.name.replace(/\.[^.]+$/, '');
    // 크기를 넘으면 조금씩 더 줄여 다시 만든다
    for (const [side, quality] of [[LONG_SIDE, 0.9], [LONG_SIDE, 0.8], [2400, 0.8], [2000, 0.8], [1600, 0.75]] as const) {
      const scale = Math.min(1, side / long);
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(bitmap.width * scale); canvas.height = Math.round(bitmap.height * scale);
      const ctx = canvas.getContext('2d');
      if (!ctx) break;
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);   // 투명 png 배경을 흰색으로
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
      if (blob && blob.size <= MAX_UPLOAD_BYTES) return new File([blob], `${base}.jpg`, { type: 'image/jpeg' });
    }
    return file;
  } finally {
    bitmap.close();
  }
}
