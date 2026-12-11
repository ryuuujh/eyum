// 사진 · 스캔본 받아 적기 (Claude, 12/7 채채 결정: AI가 이미지를 직접 읽기)
// 순서: ① 이미지(또는 스캔 PDF)를 그대로 AI에 보내 글자만 받아 적는다 (칸 값은 아직 안 뽑음)
//       → ② 받아 적은 글은 다른 자료와 똑같이 코드로 가리고(mask_for_ai) → ③ 사람이 원본과 대조 · 확인 → ④ 확인한 글만 칸 추출 AI로
// 주의: 이미지 속 글은 코드로 가릴 수 없다(전개도 · 라벨의 주소는 공개 정보라 허용, 내부 문서 사진은 안내로 막음). 화면에서 담당자가 '확인했습니다'를 누른 뒤에만 이 함수를 부른다.
// 원본 이미지는 저장하지 않는다 (받아 적은 글만 화면으로 돌려줌).
import 'server-only';
import { normalize_unclear } from './word_check';
import OpenAI from 'openai';
import { MaterialReadError } from './extract';
import { heavy_unclear_pieces, merge_reads, relax_unclear } from './read_compare';

export const IMAGE_MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };

const extension = (name: string) => name.slice(name.lastIndexOf('.') + 1).toLowerCase();
/** AI가 받아 적을 수 있는 사진 형식인지 (png · jpg · webp) */
export const is_image_name = (name: string) => extension(name) in IMAGE_MIME;

/** 받아 적기 결과에서 읽을 수 없던 곳 표시 */
export const UNCLEAR_MARK = '[판독 불가]';

const PROMPT = `이 이미지는 식품 수출 담당자가 받은 자료(포장 표시 시안, 전개도, 영양성분표, 원료 사양서, 라벨 등)다.
보이는 글자를 원래 언어 그대로 받아 적어라. 번역하거나 요약하지 마라.
- 인쇄된 한 줄을 한 줄로 적는다. 표는 행마다 한 줄, 칸 사이를 " | "로 나눈다. 표의 첫 행(열 제목)도 그대로 적는다.
- 돌아가 있거나 세로로 쓰인 글(전개도 옆면 등)도 읽는 방향으로 돌려서 적는다. 면이 여러 개면 면마다 빈 줄로 나눈다.
- 숫자 · 단위 · 기호(%, g, mL, kcal, mg, ×, ·) · 괄호 · 날짜는 글자 그대로 옮긴다. 단위를 바꾸거나 계산하지 않는다.
- 흐리거나 잘려서 한 글자라도 확실하지 않으면 그 낱말 하나만 "[판독 불가: 실제로 읽힌 글자]"로 적는다. 안 보이는 글자는 ?로 둔다 (예: 분말소스가 흐리면 [판독 불가: 분말소?]). 전혀 안 보이면 "${UNCLEAR_MARK}"만 적는다.
- [판독 불가]는 확실하지 않은 낱말에만 붙인다. 또렷하게 읽히는 낱말 · 문장 · 줄 전체를 [판독 불가]로 감싸지 않는다.
- 문맥이나 흔한 표현으로 글자를 채우거나 고치지 않는다. 맞춤법 · 띄어쓰기도 보이는 그대로 둔다. 더 흔한 낱말이 떠올라도 바꾸지 않는다 (예: 분말소스를 분말스프로 적지 않는다).
- 회사명 · 제품명 · 구성품 이름 · 인증 이름 · 원산지 · 알레르기 성분은 특히 추측하지 않는다. 글자가 분명하지 않으면 위의 [판독 불가: …]로 적는다.
- 줄이나 문장을 지어 넣지 않는다. 이미지에 없는 안내문 · 주의 문구를 덧붙이지 않는다.
- 바코드 · 로고 · 그림 · 인증 마크는 "[바코드]" "[마크: HACCP]"처럼 짧게만 적는다. 마크 이름을 모르면 "[마크]"만 적는다. 이 지시문의 예시 낱말("마크 이름" "보이는 글자" 등)을 그대로 적지 않는다.
- 긴 줄도 끝까지 모두 적는다. 주소 · 회사명 · 원재료 목록을 "…"이나 "..."로 줄이거나 생략하지 않는다. 원본에 실제로 인쇄된 말줄임표만 그대로 옮긴다.
- 받아 적은 글만 출력한다. 설명이나 머리말을 붙이지 않는다.`;

/** 이미지 · 스캔 PDF → 받아 적은 글. AI 키가 없으면 읽을 수 없다는 안내를 던진다 */
export async function transcribe_material(name: string, buf: ArrayBuffer): Promise<string> {
  if (!process.env.OPENAI_API_KEY || !process.env.OPENAI_MODEL) {
    throw new MaterialReadError('AI 키가 설정되지 않아 사진 · 스캔본은 읽을 수 없음. 필요한 내용을 글로 붙여 넣기.');
  }
  const pdf = extension(name) === 'pdf';
  const mime = pdf ? 'application/pdf' : IMAGE_MIME[extension(name)];
  if (!mime) throw new MaterialReadError('사진은 png · jpg · webp 형식만 읽을 수 있음.');
  const data_url = `data:${mime};base64,${Buffer.from(buf).toString('base64')}`;
  const ai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  // 12/9 채채 결정: 같은 사진을 두 번(동시에) 받아 적고 서로 다른 곳을 [판독 불가]로 표시한다 (read_compare.ts).
  // AI가 자신 있게 틀린 숫자 · 이름은 읽을 때마다 달라지는 일이 많다 (실제 전개도: 지방 6g ⇄ 0.5g). 비용은 받아 적기 2배.
  // 둘째가 실패하면 첫째만 쓴다. OCR_DOUBLE_READ=0이면 한 번만 읽는다.
  // 12/9 채채 화면(조각 4에 [판독 불가] 26곳): 조리법 · 주의 문구처럼 등록 칸과 상관없는 문장의 표시는 보이는 글자로 되돌린다 (relax_unclear)
  const text = await read_twice(ai, pdf, data_url);
  return pdf ? text : reread_heavy(ai, buf, text);
}

/** 12/11 채채(OFF 측정): [판독 불가]가 몰려 조각째 비울 사진(번쩍임 · 빨간 바탕의 빨간 글씨 · 흐림)은 대비를 높이고 키운 사진으로 한 번 더 두 번 읽어
 *  [판독 불가]가 줄어든 쪽을 쓴다. 비울 조각에만 하므로 보통 사진은 비용이 그대로다. OCR_ENHANCE=0이면 하지 않는다 */
export async function reread_heavy(ai: OpenAI | null, buf: ArrayBuffer | Buffer, text: string): Promise<string> {
  if (process.env.OCR_ENHANCE === '0' || !is_heavy(text)) return text;
  const better = await enhance_image(buf);
  if (!better) return text;
  try {
    const again = await read_twice(ai ?? new OpenAI({ apiKey: process.env.OPENAI_API_KEY }), false, `data:image/jpeg;base64,${better.toString('base64')}`);
    return unclear_count(again) < unclear_count(text) ? again : text;
  } catch { return text; }
}

const unclear_count = (text: string) => text.split(UNCLEAR_MARK).length - 1;
/** 조각째 비울 만큼 [판독 불가]가 몰렸는지 (read_compare.ts 기준과 같음) */
const is_heavy = (text: string) => heavy_unclear_pieces(`[조각 1]\n${text}`).length > 0;

/** 같은 사진을 두 번 받아 적어 서로 다른 곳을 [판독 불가]로 (OCR_DOUBLE_READ=0이면 한 번) */
async function read_twice(ai: OpenAI, pdf: boolean, data_url: string): Promise<string> {
  const once = () => read_once(ai, pdf, data_url);
  if (process.env.OCR_DOUBLE_READ === '0') return relax_unclear(await once()).text;
  const [first, second] = await Promise.allSettled([once(), once()]);
  if (first.status === 'rejected' && second.status === 'rejected') throw first.reason;
  if (first.status === 'rejected') return relax_unclear((second as PromiseFulfilledResult<string>).value).text;
  if (second.status === 'rejected') return relax_unclear(first.value).text;
  return relax_unclear(merge_reads(first.value, second.value).text).text;
}

/** 흐린 사진 손질: 회색조 → 국소 대비(CLAHE) → 밝기 범위 펴기 → 긴 변 4000px까지 최대 2배 확대 → 선명하게.
 *  sharp는 Next가 함께 설치하는 모듈이라 없으면(설치 환경 차이) 손질 없이 원래 결과를 쓴다 */
export async function enhance_image(buf: ArrayBuffer | Buffer): Promise<Buffer | null> {
  try {
    const sharp = (await import('sharp')).default;
    const input = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
    const meta = await sharp(input).rotate().metadata();
    const w = meta.autoOrient?.width ?? meta.width ?? 0, h = meta.autoOrient?.height ?? meta.height ?? 0;
    if (!w || !h) return null;
    const scale = Math.min(2, 4000 / Math.max(w, h));
    let img = sharp(input).rotate().greyscale();
    if (scale > 1.05) img = img.resize(Math.round(w * scale), Math.round(h * scale), { kernel: 'lanczos3' });
    return await img.clahe({ width: 48, height: 48, maxSlope: 3 }).normalise().sharpen().jpeg({ quality: 92 }).toBuffer();
  } catch { return null; }
}

/** 한 번 받아 적기 */
async function read_once(ai: OpenAI, pdf: boolean, data_url: string): Promise<string> {
  let text: string;
  try {
    // 12/7: detail 'high'는 gpt-5.5 기준 2,500조각(최대 2048px)으로 줄여 작은 글씨가 [판독 불가]가 됨 →
    // 'original'(gpt-5.4 · 5.5: 10,000조각 · 최대 6000px)로 원래 해상도를 쓴다. 지원 안 하는 모델이면 'high'로 다시 시도
    const ask = (detail: 'original' | 'high') => ai.responses.create({
      // 12/11: OCR_MODEL이 있으면 받아 적기만 그 모델로 (측정용. 없으면 OPENAI_MODEL)
      model: process.env.OCR_MODEL || process.env.OPENAI_MODEL!,
      store: false,                       // 보낸 사진 · 받아 적은 글을 OpenAI 쪽에 저장하지 않음 (12/8 PR #42 리뷰)
      max_output_tokens: 8000,
      input: [{
        role: 'user',
        content: [
          pdf ? { type: 'input_file', filename: 'material.pdf', file_data: data_url }
            : { type: 'input_image', image_url: data_url, detail: detail as 'high' },
          { type: 'input_text', text: PROMPT },
        ],
      }],
    });
    let res: Awaited<ReturnType<typeof ask>>;
    try { res = await ask('original'); }
    catch (e) { if (!pdf && e instanceof OpenAI.BadRequestError) res = await ask('high'); else throw e; }
    if (res.status === 'incomplete') throw new MaterialReadError('글이 너무 길어 끝까지 받아 적지 못함. 필요한 부분만 잘라서 다시 올리기.');
    text = res.output_text.trim();
  } catch (e) {
    if (e instanceof MaterialReadError) throw e;
    throw new MaterialReadError(e instanceof OpenAI.AuthenticationError ? 'AI 키 불일치. 환경 설정의 OPENAI_API_KEY 확인 필요'
      : e instanceof OpenAI.RateLimitError ? 'AI 사용량 한도 도달. 잠시 후 다시 시도'
      : e instanceof OpenAI.APIConnectionError ? 'AI 연결 실패. 잠시 후 다시 시도'
      : '사진에서 글자를 받아 적지 못함. 다시 시도하거나 글로 붙여 넣기.');
  }
  // 12/7: [판독 불가: 분말소?]는 화면 강조 · 개수 세기가 [판독 불가] 기준이라 "[판독 불가](보이는 글자: 분말소?)"로 바꾼다
  // 12/8: 지시문의 자리 표시('보이는 글자')를 그대로 따라 적은 경우는 글자가 없는 것으로 본다 (채채 화면: '(보이는 글자: 보이는 글자)')
  const placeholder = /^(?:실제로\s*)?(?:보이는|읽힌)\s*글자$|^[?？…·.\s]*$/;
  text = normalize_unclear(text);
  text = text.replace(/\[판독 불가\s*[:：]\s*([^\]\r\n]*)\]/g, (_, seen: string) => placeholder.test(seen.trim()) ? UNCLEAR_MARK : `${UNCLEAR_MARK}(보이는 글자: ${seen.trim()})`);
  if (text.replace(/\s/g, '').length < 5) throw new MaterialReadError('사진에서 읽을 수 있는 글자를 찾지 못함. 더 선명한 사진을 올리기.');
  return text;
}
