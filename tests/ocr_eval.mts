// 사진 받아 적기(AI 비전 OCR) 정확도 측정 (Claude, 12/7)
// 준비: private_data/ocr_eval/ 에 이미지 + 정답표.json (Git 제외, 시연용 가상 자료로 만듦)
// 실행: node --conditions=react-server --import ./tests/ts_resolve_hook.mjs tests/ocr_eval.mts [모델1,모델2] [--mock]
//   - 모델을 안 주면 환경 변수 OPENAI_MODEL 하나만. OPENAI_API_KEY 필요 (호출 1번 = 이미지 1장)
//   - --mock: AI를 부르지 않고 정답값을 이어 붙인 글로 채점 방식만 점검
// 결과: 값 맞은 수(must) · 가림과 흔적 검사를 모두 빠져나간 민감정보(masked) · [판독 불가] 수 · 걸린 시간. private_data/ocr_eval/결과_<시각>.json
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { transcribe_material } from '@/features/products/image_reader';
import { find_leftovers, mask_for_ai } from '@/lib/sanitize';

const dir = join(process.cwd(), 'private_data', 'ocr_eval');
const key = JSON.parse(readFileSync(join(dir, '정답표.json'), 'utf8')) as { docs: Record<string, { must: string[]; masked: string[] }> };
const mock = process.argv.includes('--mock');
const models = (process.argv.slice(2).find((a) => !a.startsWith('--')) ?? process.env.OPENAI_MODEL ?? '').split(',').filter(Boolean);
if (!mock && (!process.env.OPENAI_API_KEY || !models.length)) {
  console.log('OPENAI_API_KEY와 모델(인자 또는 OPENAI_MODEL)이 필요합니다. 채점 방식만 보려면 --mock');
  process.exit(1);
}
const squash = (s: string) => s.replace(/\s+/g, '').replace(/[×xX✕]/g, '×').replace(/[‐-―−]/g, '-');
const images = readdirSync(dir).filter((f) => /\.(png|jpe?g|webp)$/i.test(f)).sort();
const rows: Record<string, unknown>[] = [];
for (const model of mock ? ['mock'] : models) {
  process.env.OPENAI_MODEL = model;
  for (const f of images) {
    const doc = key.docs[f.slice(0, 2)];
    if (!doc) continue;
    const started = Date.now();
    let text = '';
    let error: string | null = null;
    try {
      const buf = readFileSync(join(dir, f));
      text = mock ? [...doc.must, ...doc.masked].join('\n') : await transcribe_material(f, buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer);
    } catch (e) { error = e instanceof Error ? e.message : String(e); }
    const all = squash(text);
    const missed = doc.must.filter((v) => !all.includes(squash(v)));
    // 가림 뒤에도 남았는데 흔적 검사(find_leftovers)도 못 잡은 것만 '샌 것'. 흔적 검사가 잡으면 AI로 안 보내므로 막힌 것
    const masked_text = mask_for_ai(text).text;
    const left = find_leftovers(masked_text, { allowPercent: true }).length;
    const leaked = left ? [] : doc.masked.filter((v) => squash(masked_text).includes(squash(v)));
    rows.push({ model, file: f, must: `${doc.must.length - missed.length}/${doc.must.length}`, missed, leaked, leftovers: left,
      unclear: (text.match(/\[판독 불가\]/g) ?? []).length, seconds: Math.round((Date.now() - started) / 100) / 10, error, text });
    const r = rows.at(-1)!;
    console.log([model, f, `값 ${r.must}`, `샘 ${leaked.length}`, `흔적 검사 ${left}`, `판독 불가 ${r.unclear}`, `${r.seconds}s`, error ?? ''].join(' | '));
  }
}
for (const model of mock ? ['mock'] : models) {
  const mine = rows.filter((r) => r.model === model);
  const [hit, total] = mine.reduce(([h, t], r) => { const [a, b] = String(r.must).split('/').map(Number); return [h + a, t + b]; }, [0, 0]);
  console.log(`== ${model}: 값 ${hit}/${total} (${Math.round((hit / Math.max(total, 1)) * 1000) / 10}%) · AI로 샐 민감정보 ${mine.reduce((n, r) => n + (r.leaked as string[]).length, 0)}건`);
}
const out = join(dir, `결과_${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
writeFileSync(out, JSON.stringify(rows, null, 2));
console.log('저장:', out);
