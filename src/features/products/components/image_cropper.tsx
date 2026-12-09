'use client';
// 사진 조각 자르기 · 돌리기 (Claude, 12/7 채채 요청): 전개도처럼 넓은 사진에서 필요한 면만 네모로 자르고, 옆으로 누운 글은 90도씩 돌린다.
// 조각마다 따로 AI가 받아 적고, 확인 화면에서 "조각 사진 | 받아 적은 글"을 나란히 대조한다. 자르기 · 돌리기는 브라우저에서만 한다(원본은 서버에 저장 안 함).
import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { cx, ui } from '@/components/ui';
import styles from './image_cropper.module.css';
import { BLUR_LIMIT, BLUR_NOTICE, measure_sharpness } from './blur_check';

export const MAX_PIECES = 6;
type Rect = { x: number; y: number; w: number; h: number };   // 원본 픽셀 기준
type Draft = Rect & { rotate: 0 | 90 | 180 | 270 };
export type Piece = { file: File; url: string };

/** 원본에서 네모를 잘라 돌린 jpg. 작은 조각은 긴 변 2400px가 되도록 3배까지 키우고, 큰 조각은 3600px까지 (AI가 작은 글씨를 읽기 쉽게) */
async function cut(bitmap: ImageBitmap, r: Draft, name: string): Promise<Piece> {
  const long = Math.max(r.w, r.h);
  const scale = Math.min(3, Math.max(2400 / long, 1), 3600 / long);
  const w = Math.round(r.w * scale), h = Math.round(r.h * scale);
  const side = r.rotate % 180 === 0;
  const canvas = document.createElement('canvas');
  canvas.width = side ? w : h; canvas.height = side ? h : w;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((r.rotate * Math.PI) / 180);
  ctx.drawImage(bitmap, r.x, r.y, r.w, r.h, -w / 2, -h / 2, w, h);
  // 6조각을 한 번에 보내도 서버 본문 한도(11MB) 안에 들도록 조각당 1.8MB 이하로
  let blob: Blob | null = null;
  for (const quality of [0.9, 0.82, 0.72, 0.6]) {
    blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
    if (blob && blob.size <= 1_800_000) break;
  }
  if (!blob) throw new Error('조각을 만들지 못했습니다');
  const file = new File([blob], name, { type: 'image/jpeg' });
  return { file, url: URL.createObjectURL(file) };
}

export function ImageCropper({ file, notice, busy, onSend, onCancel }: {
  file: File; notice?: string; busy?: boolean;
  /** pieces가 비어 있으면 사진 전체를 보낸다 */
  onSend: (pieces: Piece[]) => void; onCancel: () => void;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [bitmap, setBitmap] = useState<ImageBitmap | null>(null);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [drawing, setDrawing] = useState<Rect | null>(null);
  const [previews, setPreviews] = useState<string[]>([]);
  const [error, setError] = useState('');
  const img = useRef<HTMLImageElement>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  // 12/8: 흐린 사진이면 미리 안내 (기준은 blur_check.ts)
  const blurry = useMemo(() => {
    if (!bitmap) return false;
    const v = measure_sharpness(bitmap);
    return v !== null && v < BLUR_LIMIT;
  }, [bitmap]);

  useEffect(() => {
    const next = URL.createObjectURL(file);
    setUrl(next); // eslint-disable-line react-hooks/set-state-in-effect
    let bm: ImageBitmap | null = null;
    createImageBitmap(file, { imageOrientation: 'from-image' }).then((b) => { bm = b; setBitmap(b); }).catch(() => setError('사진을 열 수 없습니다. png나 jpg로 다시 저장해 올려 주세요.'));
    return () => { URL.revokeObjectURL(next); bm?.close(); };
  }, [file]);

  // 조각 미리보기 (돌린 모양 그대로)
  useEffect(() => {
    if (!bitmap) return;
    let alive = true; const made: string[] = [];
    (async () => {
      for (const [i, d] of drafts.entries()) made.push((await cut(bitmap, d, `조각${i + 1}.jpg`)).url);
      if (alive) setPreviews(made); else made.forEach((u) => URL.revokeObjectURL(u));
    })();
    return () => { alive = false; };
  }, [bitmap, drafts]);
  useEffect(() => () => previews.forEach((u) => URL.revokeObjectURL(u)), [previews]);

  // 화면 좌표 → 원본 픽셀
  const to_px = (e: PointerEvent) => {
    const box = img.current!.getBoundingClientRect();
    const W = bitmap!.width, H = bitmap!.height; const k = W / box.width;
    return { x: Math.max(0, Math.min(W, (e.clientX - box.left) * k)), y: Math.max(0, Math.min(H, (e.clientY - box.top) * k)) };
  };
  const down = (e: PointerEvent) => {
    if (drafts.length >= MAX_PIECES || !img.current || !bitmap) return;
    e.currentTarget.setPointerCapture(e.pointerId); start.current = to_px(e);
  };
  const move = (e: PointerEvent) => {
    const s = start.current; if (!s) return; const p = to_px(e);
    setDrawing({ x: Math.min(s.x, p.x), y: Math.min(s.y, p.y), w: Math.abs(p.x - s.x), h: Math.abs(p.y - s.y) });
  };
  const up = () => {
    if (drawing && drawing.w > 20 && drawing.h > 20) setDrafts([...drafts, { ...drawing, rotate: 0 }]);
    start.current = null; setDrawing(null);
  };
  const turn = (i: number, by: 90 | -90) => setDrafts(drafts.map((d, j) => (j === i ? { ...d, rotate: (((d.rotate + by) % 360 + 360) % 360) as Draft['rotate'] } : d)));
  const send = async () => {
    if (!bitmap) return;
    try { onSend(await Promise.all(drafts.map((d, i) => cut(bitmap, d, `${file.name.replace(/\.[^.]+$/, '')}_조각${i + 1}.jpg`)))); }
    catch { setError('조각을 만들지 못했습니다. 다시 시도해 주세요.'); }
  };
  // 원본 픽셀 → 화면 비율 (사진 크기는 bitmap 기준: 회전 정보까지 반영된 크기)
  const pct = (r: Rect) => {
    if (!bitmap) return {};
    return { left: `${(r.x / bitmap.width) * 100}%`, top: `${(r.y / bitmap.height) * 100}%`, width: `${(r.w / bitmap.width) * 100}%`, height: `${(r.h / bitmap.height) * 100}%` };
  };

  return <div>
    {notice && <p className={styles.notice}>{notice}</p>}
    {blurry && <p className={styles.blur} role="status"><b>흐린 사진</b> {BLUR_NOTICE}</p>}
    <p className={styles.help}>읽을 부분을 끌어서 네모로 자르세요(최대 {MAX_PIECES}개). 글이 옆으로 누워 있으면 아래 조각에서 ⟲ ⟳로 바로 세워 주세요. 자르지 않으면 사진 전체를 보냅니다.</p>
    <div className={styles.stage}>
      {url && <div className={styles.frame} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img ref={img} src={url} alt={`${file.name} 원본`} draggable={false} />
        {drafts.map((d, i) => <div key={i} className={styles.rect} style={pct(d)}><span>{i + 1}</span></div>)}
        {drawing && <div className={`${styles.rect} ${styles.drawing}`} style={pct(drawing)} />}
      </div>}
    </div>
    {drafts.length > 0 && <ol className={styles.pieces}>
      {drafts.map((d, i) => <li key={i}>
        <div className={styles.piece_head}>
          <b>조각 {i + 1}</b>
          <button type="button" onClick={() => turn(i, -90)} aria-label={`조각 ${i + 1} 왼쪽으로 돌리기`}>⟲</button>
          <button type="button" onClick={() => turn(i, 90)} aria-label={`조각 ${i + 1} 오른쪽으로 돌리기`}>⟳</button>
          <button type="button" onClick={() => setDrafts(drafts.filter((_, j) => j !== i))} aria-label={`조각 ${i + 1} 지우기`}>×</button>
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {previews[i] && <img src={previews[i]} alt={`조각 ${i + 1} 미리보기`} />}
      </li>)}
    </ol>}
    {error && <p className={styles.error}>{error}</p>}
    {/* 12/9 채채: 자르지 않고 사진 전체를 보내려 할 때만 한 줄 안내 (실제 전개도: 통사진은 파우더 원재료 · 영양값을 자주 못 읽음). 막지는 않는다 */}
    {drafts.length === 0 && bitmap && <p className={styles.blur} role="status">전개도처럼 면이 여러 개인 사진은 면별로 잘라 올리면 더 정확합니다.</p>}
    <div className={styles.actions}>
      <button type="button" onClick={onCancel} className={cx("text-sm text-slate-500 hover:underline")}>← 다른 자료 고르기</button>
      <div className={styles.action_right}>
        {drafts.length > 0 && <button type="button" onClick={() => setDrafts([])} className={cx(ui.btnSmallSecondary)}>조각 모두 지우기</button>}
        <button type="button" disabled={busy || !bitmap} onClick={send} className={cx(ui.btnPrimary)}>
          {busy ? 'AI가 받아 적는 중…' : drafts.length ? `조각 ${drafts.length}개 AI로 보내기` : '사진 전체 AI로 보내기'}
        </button>
      </div>
    </div>
  </div>;
}
