// 원본의 서명·직인을 누끼 따서 번역문 서명 칸에 넣는다 (2026-12-10 담당자 요청 — 'AI 번역 때 원문 서명·직인을 그대로 번역문에, 자동으로').
// 모두 이 브라우저 안에서 한다: 원본 파일을 쪽 그림으로 그리고, 서명·직인 자리를 잘라 종이 바탕을 투명하게 지운다(서버·AI로 보내는 것 없음).
//
// 자리 찾기
// - AI가 원본 파일(스캔 PDF·사진)을 직접 봤으면 번역 응답의 marks(서명 칸 id → 쪽·천분율 자리)를 조금 넓혀 그 안을 본다.
// - 글자를 읽은 PDF(AI는 글자만 봄)는 그 쪽의 글자 위치에서 서명 칸 이름표('Signature & Seal' 등)를 찾아 그 둘레를 본다.
// - 둘 다 없으면(Word·Excel·글자 파일, 이름표를 못 찾음) 넣지 않는다 — 엉뚱한 로고·표를 옮기지 않게.
// 잉크 고르기 (찾은 자리 안)
// - 색 잉크(빨간·파란·보라 직인, 파란 서명)는 조각이 작아도 남긴다.
// - 검은 잉크는 큰 획(5mm 이상, 손글씨 서명)만 남기고, 인쇄 글자(작은 조각)·표 선·밑줄(가늘고 긴 조각)·칠한 상자는 뺀다.
// 누끼: 종이 색(밝은 쪽 92%)과의 차이로 투명도를 정하고 색을 되살려(가장자리 부드럽게) 직인이 번역문 글 위에 자연스럽게 겹친다.
import { image_offset_limit_mm, with_free_image_space, type DocBlock, type SignatureImage } from "./coa_document";

/** label: 서명 칸 이름표 글자 줄 자리(천분율) — 있으면 번역문에서 원문과 같은 자리에 놓는다 */
export type MarkHint = { id: string; page: number; box: [number, number, number, number]; label?: [number, number, number, number] };

/** 원문 이름표 글자 줄의 왼쪽 끝·기준선(글자 아래 끝)의 쪽 그림 px */
type LabelPoint = { x: number; baseline: number };

/**
 * 번역문 서명 칸 글 시작점(편집 칸 글 첫 줄 위 끝)에서 글자 기준선까지(mm). 줄 높이 1.5·글자 약 3.4mm(번역문 본문)일 때 반쪽 여백 + 글자 윗부분.
 * 원문의 '이름표 기준선 → 서명·직인' 거리를 번역문의 같은 기준선에서 재기 위해 더한다
 */
const target_baseline_mm = 4;

/** 원본 쪽 그림 해상도 (dpi). 직인 글자가 뭉개지지 않을 만큼 */
const render_dpi = 200;
/** 사진 원본은 쪽 크기를 몰라 A4 폭(210mm)으로 본다 */
const photo_page_mm = 210;
/** 잘라 낸 그림의 최대 폭(px). 넘으면 줄인다 (저장 크기) */
const max_out_px = 1600;

type PageImage = { canvas: HTMLCanvasElement; mm_per_px: number };
type Region = { x0: number; y0: number; x1: number; y1: number; mode: "box" | "label" };

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** 서명 칸 이름표 비교용: 밑줄·기호·빈칸을 빼고 소문자 */
const label_key = (text: string) => text.toLowerCase().replace(/_{2,}|[.…:：]+$/g, "").replace(/[\s_.:：…]+/g, "");

/**
 * AI 번역 결과의 서명 칸(kind "signature")마다 원본에서 서명·직인 그림을 만들어 붙인다.
 * 만들지 못한 칸은 그대로. 원본을 그릴 수 없는 형식이면 blocks 그대로 돌려준다
 */
export async function attach_original_marks(blocks: DocBlock[], file: Blob, mime: string, hints: MarkHint[]): Promise<DocBlock[]> {
  const targets = blocks.filter((block) => block.kind === "signature" && !block.image);
  if (!targets.length) return blocks;
  const is_pdf = mime === "application/pdf";
  if (!is_pdf && !mime.startsWith("image/")) return blocks;
  const source = is_pdf ? await pdf_source(file) : await photo_source(file);
  if (!source) return blocks;
  const images = new Map<string, SignatureImage>();
  const used = new Set<string>();
  try {
    for (const block of targets) {
      const hint = hints.find((item) => item.id === block.id);
      // 다른 서명 칸 이름표: 같은 줄 오른쪽에 있으면 그 앞에서 찾기를 멈춘다 (두 서명 칸이 나란히 있는 양식)
      const others = targets.filter((other) => other !== block && other.kind !== "table").map((other) => (other.kind === "table" ? "" : other.source));
      const found = hint ? await source.box_region(hint) : await source.label_region(block.kind === "table" ? "" : block.source, used, others);
      if (!found) continue;
      const cut = cut_marks_at(found.page, found.region);
      if (!cut) continue;
      // 원문과 같은 자리 (2026-12-10 담당자 요청): 이름표 글자 줄 왼쪽 끝·기준선에서 서명·직인 왼쪽 위까지 원문 mm 그대로, 떠 있는 이미지로.
      // 이름표 자리를 모르면(사진·AI가 이름표를 못 짚음) 전처럼 밑줄 위
      const label = found.label;
      if (label) {
        const mm = found.page.mm_per_px;
        const x_mm = Math.round((cut.left - label.x) * mm * 2) / 2;
        const y_mm = Math.round(((cut.top - label.baseline) * mm + target_baseline_mm) * 2) / 2;
        if (Math.abs(x_mm) <= image_offset_limit_mm && Math.abs(y_mm) <= image_offset_limit_mm) {
          images.set(block.id, { ...cut.image, position: "free", ...(x_mm ? { offset_x_mm: x_mm } : {}), ...(y_mm ? { offset_y_mm: y_mm } : {}) });
          continue;
        }
      }
      images.set(block.id, cut.image);
    }
  } finally {
    source.close();
  }
  if (!images.size) return blocks;
  // 그림 높이만큼 칸 사이에 빈 줄 (PDF에서 위·아래 줄 글자에 겹치지 않게)
  return with_free_image_space(blocks.map((block) => (images.has(block.id) ? { ...block, image: images.get(block.id) } : block)), new Set(images.keys()));
}

type Found = { page: PageImage; region: Region; label?: LabelPoint };
type Source = {
  box_region: (hint: MarkHint) => Promise<Found | null>;
  label_region: (label: string, used: Set<string>, others: string[]) => Promise<Found | null>;
  close: () => void;
};

/** AI가 짚은 이름표 글자 줄(천분율) → 왼쪽 끝·기준선(아래 끝) px */
function label_from_box(page: PageImage, box: MarkHint["label"]): LabelPoint | undefined {
  if (!box) return undefined;
  return { x: (box[0] / 1000) * page.canvas.width, baseline: (box[3] / 1000) * page.canvas.height };
}

/** AI가 짚은 자리(천분율)를 쪽 그림 px로, 사방 4%(쪽 폭 기준) 넓혀서 — AI 자리는 몇 mm씩 어긋난다 */
function region_from_box(page: PageImage, box: MarkHint["box"]): Region {
  const { width, height } = page.canvas;
  const pad = width * 0.04;
  return {
    x0: clamp(Math.floor((box[0] / 1000) * width - pad), 0, width),
    y0: clamp(Math.floor((box[1] / 1000) * height - pad), 0, height),
    x1: clamp(Math.ceil((box[2] / 1000) * width + pad), 0, width),
    y1: clamp(Math.ceil((box[3] / 1000) * height + pad), 0, height),
    mode: "box",
  };
}

async function pdf_source(file: Blob): Promise<Source | null> {
  const { open_pdf } = await import("./coa_pdf_render");
  let doc: Awaited<ReturnType<typeof open_pdf>>;
  try {
    doc = await open_pdf(file);
  } catch {
    return null;
  }
  const pages = new Map<number, PageImage>();
  async function page_image(index: number) {
    if (index < 0 || index >= doc.sizes.length) return null;
    const cached = pages.get(index);
    if (cached) return cached;
    const page = await doc.proxy.getPage(index + 1);
    const viewport = page.getViewport({ scale: render_dpi / 72 });
    const canvas = document.createElement("canvas");
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    await page.render({ canvas, viewport }).promise;
    const image = { canvas, mm_per_px: 25.4 / render_dpi };
    pages.set(index, image);
    return image;
  }
  return {
    async box_region(hint) {
      const page = await page_image(hint.page - 1);
      return page ? { page, region: region_from_box(page, hint.box), label: label_from_box(page, hint.label) } : null;
    },
    async label_region(label, used, others) {
      const key = label_key(label);
      if (key.length < 3) return null;
      // 앞 12글자로 찾는다 (이름표 뒤 밑줄·설명은 원본 글자 조각과 다르게 나뉘어 있을 수 있음)
      const head = key.slice(0, 12);
      const other_heads = others.map((text) => label_key(text).slice(0, 12)).filter((text) => text.length >= 4 && text !== head);
      for (let index = doc.sizes.length - 1; index >= 0; index--) {
        const page = await doc.proxy.getPage(index + 1);
        const content = await page.getTextContent();
        for (const item of content.items) {
          if (!("str" in item)) continue;
          const text = label_key(item.str);
          // 'Signature & Seal: ____' 한 조각이거나, 'Signature' 처럼 이름표 앞부분만 한 조각인 경우
          if (text.length < 4 || !(text.startsWith(head) || head.startsWith(text))) continue;
          const spot = `${index}:${Math.round(item.transform[4])}:${Math.round(item.transform[5])}`;
          if (used.has(spot)) continue;
          used.add(spot);
          const image = await page_image(index);
          if (!image) return null;
          const viewport = page.getViewport({ scale: render_dpi / 72 });
          const [x, y] = viewport.convertToViewportPoint(item.transform[4], item.transform[5]);
          const mm = 1 / image.mm_per_px;
          const { width, height } = image.canvas;
          // 이름표 둘레: 왼쪽 8mm·오른쪽은 쪽 오른쪽 끝까지, 위 35mm·아래 30mm (직인은 이름표 옆·위·아래 어디에나 찍힌다.
          // 2026-12-10 담당자 요청 — 이름표에서 160mm쯤 떨어진 오른쪽 끝 빨간 직인이 120mm 밖이라 옮겨지지 않았음).
          // 같은 줄(위아래 8mm 안) 오른쪽에 다른 서명 칸 이름표가 있으면 그 2mm 앞까지만
          let right = width;
          for (const other of content.items) {
            if (!("str" in other) || other === item) continue;
            const text = label_key(other.str);
            if (text.length < 4 || !other_heads.some((head_other) => text.startsWith(head_other) || head_other.startsWith(text))) continue;
            const [ox, oy] = viewport.convertToViewportPoint(other.transform[4], other.transform[5]);
            if (ox > x + 10 * mm && Math.abs(oy - y) < 8 * mm) right = Math.min(right, ox - 2 * mm);
          }
          return {
            page: image,
            region: { x0: clamp(Math.floor(x - 8 * mm), 0, width), y0: clamp(Math.floor(y - 35 * mm), 0, height), x1: clamp(Math.ceil(right), 0, width), y1: clamp(Math.ceil(y + 30 * mm), 0, height), mode: "label" },
            // 글자 조각의 왼쪽 끝·기준선 (PDF 글자 위치는 기준선)
            label: { x, baseline: y },
          };
        }
      }
      return null;
    },
    close() {
      void doc.proxy.cleanup();
    },
  };
}

async function photo_source(file: Blob): Promise<Source | null> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return null;
  }
  const scale = Math.min(1, 2400 / bitmap.width);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const page: PageImage = { canvas, mm_per_px: photo_page_mm / canvas.width };
  return {
    async box_region(hint) {
      return hint.page === 1 ? { page, region: region_from_box(page, hint.box), label: label_from_box(page, hint.label) } : null;
    },
    // 사진은 글자 위치를 모른다 (AI 자리가 없으면 넣지 않음)
    async label_region() {
      return null;
    },
    close() {},
  };
}

/**
 * 자리 안에서 서명·직인 잉크만 골라 배경을 지운 그림을 만든다. 고를 잉크가 없으면 null
 */
export function cut_marks(page: PageImage, region: Region): SignatureImage | null {
  return cut_marks_at(page, region)?.image ?? null;
}

/** cut_marks + 잘라 낸 그림 왼쪽 위의 쪽 그림 px (원문과 같은 자리에 놓을 때) */
export function cut_marks_at(page: PageImage, region: Region): { image: SignatureImage; left: number; top: number } | null {
  const width = region.x1 - region.x0;
  const height = region.y1 - region.y0;
  if (width < 8 || height < 8) return null;
  const context = page.canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return null;
  const pixels = context.getImageData(region.x0, region.y0, width, height).data;
  const count = width * height;
  const mm = page.mm_per_px;

  // 종이 색: 채널마다 밝은 쪽 92% 값 (흰 종이·누런 스캔 모두)
  const paper = [0, 1, 2].map((channel) => {
    const histogram = new Uint32Array(256);
    for (let i = channel; i < pixels.length; i += 4) histogram[pixels[i]]++;
    let seen = 0;
    for (let value = 0; value < 256; value++) {
      seen += histogram[value];
      if (seen >= count * 0.92) return value;
    }
    return 255;
  });

  // 잉크: 종이보다 충분히 진한 칸. 색 잉크: 채도가 있는 칸 (빨강·파랑·보라)
  const darkness = new Uint8Array(count);
  const colored = new Uint8Array(count);
  const ink = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    const r = pixels[i * 4];
    const g = pixels[i * 4 + 1];
    const b = pixels[i * 4 + 2];
    const d = Math.max(paper[0] - r, paper[1] - g, paper[2] - b, 0);
    darkness[i] = d;
    const high = Math.max(r, g, b);
    const low = Math.min(r, g, b);
    if (d > 38) ink[i] = 1;
    if (d > 28 && high - low > 40 && (high - low) / Math.max(1, high) > 0.28) {
      colored[i] = 1;
      ink[i] = 1;
    }
  }

  // 곧은 검은 선(표 선·밑줄)은 잉크에서 뺀다: 가로·세로로 8mm 넘게 곧게 이어진 색 없는 칸.
  // 직인을 가로지르는 표 선이 직인과 한 덩어리로 묶여 같이 옮겨지던 것을 막는다 (색 잉크는 그대로)
  const run_min = Math.round(8 / mm);
  const straight = new Uint8Array(count);
  for (let y = 0; y < height; y++) {
    let run = 0;
    for (let x = 0; x <= width; x++) {
      const at = y * width + x;
      if (x < width && ink[at] && !colored[at]) run++;
      else {
        if (run >= run_min) for (let k = x - run; k < x; k++) straight[y * width + k] = 1;
        run = 0;
      }
    }
  }
  for (let x = 0; x < width; x++) {
    let run = 0;
    for (let y = 0; y <= height; y++) {
      const at = y * width + x;
      if (y < height && ink[at] && !colored[at]) run++;
      else {
        if (run >= run_min) for (let k = y - run; k < y; k++) straight[k * width + x] = 1;
        run = 0;
      }
    }
  }
  for (let i = 0; i < count; i++) if (straight[i]) ink[i] = 0;

  // 잉크 덩어리 (8방향으로 이어진 칸)
  const label = new Int32Array(count).fill(-1);
  // hue: 색 잉크 칸의 색 방향 합(r·g·b에서 밝기를 뺀 것)과 크기 합 — 직인은 한 색으로 모이고, 글자 가장자리의 색 번짐(주황·파랑이 섞임)은 서로 지워진다
  const comps: { x0: number; y0: number; x1: number; y1: number; size: number; color: number; hue: [number, number, number]; hue_size: number }[] = [];
  const queue = new Int32Array(count);
  for (let start = 0; start < count; start++) {
    if (!ink[start] || label[start] >= 0) continue;
    const id = comps.length;
    const comp = { x0: width, y0: height, x1: 0, y1: 0, size: 0, color: 0, hue: [0, 0, 0] as [number, number, number], hue_size: 0 };
    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    label[start] = id;
    while (head < tail) {
      const at = queue[head++];
      const x = at % width;
      const y = (at - x) / width;
      comp.size++;
      if (colored[at]) {
        comp.color++;
        const r = pixels[at * 4];
        const g = pixels[at * 4 + 1];
        const b = pixels[at * 4 + 2];
        const mean = (r + g + b) / 3;
        comp.hue[0] += r - mean;
        comp.hue[1] += g - mean;
        comp.hue[2] += b - mean;
        comp.hue_size += Math.hypot(r - mean, g - mean, b - mean);
      }
      if (x < comp.x0) comp.x0 = x;
      if (x > comp.x1) comp.x1 = x;
      if (y < comp.y0) comp.y0 = y;
      if (y > comp.y1) comp.y1 = y;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= width || (dx === 0 && dy === 0)) continue;
          const next = ny * width + nx;
          if (ink[next] && label[next] < 0) {
            label[next] = id;
            queue[tail++] = next;
          }
        }
      }
    }
    comps.push(comp);
  }

  // 색 잉크 덩어리: 색 칸이 35% 넘고 색 방향이 한쪽으로 모인 것 (글자 가장자리 색 번짐은 방향이 흩어져 빠진다)
  const is_colored = (comp: (typeof comps)[number]) => comp.color / comp.size >= 0.35 && comp.hue_size > 0 && Math.hypot(...comp.hue) / comp.hue_size >= 0.6;

  // 남길 덩어리
  const keep = new Uint8Array(comps.length);
  const big_dark: number[] = [];
  comps.forEach((comp, id) => {
    const w_mm = (comp.x1 - comp.x0 + 1) * mm;
    const h_mm = (comp.y1 - comp.y0 + 1) * mm;
    const long = Math.max(w_mm, h_mm);
    const short = Math.min(w_mm, h_mm);
    // 표 선·밑줄·쪽 테두리 (가늘고 긴 것)는 뺀다
    if (long > 12 && short < 1) return;
    // 칠한 상자(표 머리 칸 바탕 등)는 뺀다
    const fill = comp.size / ((comp.x1 - comp.x0 + 1) * (comp.y1 - comp.y0 + 1));
    if (long > 8 && fill > 0.6) return;
    if (long > 120) return;
    if (is_colored(comp)) {
      if (comp.size >= 6) keep[id] = 1;
      return;
    }
    // 검은 잉크: 손글씨 서명처럼 크고 성긴 획만. 인쇄 글자는 낱말째 한 덩어리로 이어져도 높이가 낮다(10pt 한 줄 ≈ 3.5mm)
    if (long >= 6 && h_mm >= 4.5 && fill < 0.35) {
      keep[id] = 1;
      big_dark.push(id);
    }
  });
  // 인쇄 글자 줄: 높이가 비슷한(1.2~4.5mm) 색 없는 작은 조각이 같은 높이에 4개 넘게 늘어선 줄.
  // 서명 획 끝이나 직인 테두리가 위·아래 글자 줄(주소 등)에 닿으면 그 줄 글자가 서명·직인으로 따라 옮겨졌다 (2026-12-10 담당자 지적)
  // → 그 줄의 조각은 서명 옆이라도 남기지 않고, 직인 덩어리 안이라도 그 줄 높이의 색 없는 칸은 지운다
  const in_line = new Uint8Array(comps.length);
  const band = new Uint8Array(count);
  const line_boxes: { top: number; bottom: number; left: number; right: number }[] = [];
  {
    const letters: number[] = [];
    comps.forEach((comp, id) => {
      if (comp.size < 4 || is_colored(comp) || big_dark.includes(id)) return;
      const h_mm = (comp.y1 - comp.y0 + 1) * mm;
      const w_mm = (comp.x1 - comp.x0 + 1) * mm;
      if (h_mm >= 1.2 && h_mm <= 4.5 && w_mm <= 30) letters.push(id);
    });
    // 같은 줄: 세로로 겹치는 부분이 낮은 쪽 높이의 60% 이상
    const group = letters.map((_, index) => index);
    const root = (index: number): number => (group[index] === index ? index : (group[index] = root(group[index])));
    for (let a = 0; a < letters.length; a++) {
      const first = comps[letters[a]];
      for (let b = a + 1; b < letters.length; b++) {
        const second = comps[letters[b]];
        const overlap = Math.min(first.y1, second.y1) - Math.max(first.y0, second.y0) + 1;
        if (overlap >= 0.6 * Math.min(first.y1 - first.y0 + 1, second.y1 - second.y0 + 1)) group[root(a)] = root(b);
      }
    }
    const lines = new Map<number, number[]>();
    letters.forEach((id, index) => lines.set(root(index), [...(lines.get(root(index)) ?? []), id]));
    const side = Math.round(3 / mm);
    for (const members of lines.values()) {
      if (members.length < 4) continue;
      // 줄 높이: 위 끝은 높은 쪽 15%(대문자·l·d 같은 올림 글자 끝), 아래 끝은 낮은 쪽 80%(g·y 내림 글자 끝) — 동떨어진 조각 하나에 끌려 넓어지지 않게
      const tops = members.map((id) => comps[id].y0).sort((a, b) => a - b);
      const bottoms = members.map((id) => comps[id].y1).sort((a, b) => a - b);
      const top = tops[Math.floor(tops.length * 0.15)] - 1;
      const bottom = bottoms[Math.floor(bottoms.length * 0.8)] + 1;
      const left = Math.max(0, Math.min(...members.map((id) => comps[id].x0)) - side);
      const right = Math.min(width - 1, Math.max(...members.map((id) => comps[id].x1)) + side);
      for (const id of members) in_line[id] = 1;
      line_boxes.push({ top: Math.max(0, top), bottom: Math.min(height - 1, bottom), left, right });
      for (let y = Math.max(0, top); y <= Math.min(height - 1, bottom); y++) band.fill(1, y * width + left, y * width + right + 1);
    }
    // 줄 안의 더 작은 조각(하이픈·쉼표·i 점 등, 글자 높이 기준에 못 미침)도 그 줄 글자로 본다
    comps.forEach((comp, id) => {
      if (in_line[id] || is_colored(comp) || big_dark.includes(id)) return;
      const middle_y = (comp.y0 + comp.y1) / 2;
      const middle_x = (comp.x0 + comp.x1) / 2;
      if (line_boxes.some((line) => middle_y >= line.top - 2 && middle_y <= line.bottom + 2 && middle_x >= line.left && middle_x <= line.right)) in_line[id] = 1;
    });
  }
  // 큰 서명 획에 바짝 붙은 작은 조각(점·끊긴 획, 획에서 0.8mm 안)만 서명으로 본다.
  // 서명 테두리(네모) 안이면 다 남겼더니, 서명 위·옆 인쇄 글자 줄의 조각이 같이 옮겨졌다 (2026-12-10 담당자 지적)
  const near_px = Math.max(2, Math.round(0.8 / mm));
  const near_stroke = (comp: (typeof comps)[number]) => {
    for (let y = Math.max(0, comp.y0 - near_px); y <= Math.min(height - 1, comp.y1 + near_px); y++) {
      for (let x = Math.max(0, comp.x0 - near_px); x <= Math.min(width - 1, comp.x1 + near_px); x++) {
        const id = label[y * width + x];
        if (id >= 0 && big_dark.includes(id)) return true;
      }
    }
    return false;
  };
  comps.forEach((comp, id) => {
    if (keep[id] || comp.size < 4 || !big_dark.length || in_line[id]) return;
    if ((comp.x1 - comp.x0 + 1) * mm > 6 || (comp.y1 - comp.y0 + 1) * mm > 4) return;
    if (near_stroke(comp)) keep[id] = 1;
  });
  // 직인 테두리 안의 조각(직인 속 글자)은 직인과 같은 색이어야 남긴다 (색 번짐 몇 칸뿐인 인쇄 글자는 뺀다)
  comps.forEach((comp, id) => {
    if (keep[id] || comp.size < 3 || in_line[id]) return;
    if (comp.color / comp.size < 0.3 || comp.hue_size <= 0 || Math.hypot(...comp.hue) / comp.hue_size < 0.5) return;
    const inside = comps.some((other, other_id) => keep[other_id] && is_colored(other) && comp.x0 >= other.x0 && comp.x1 <= other.x1 && comp.y0 >= other.y0 && comp.y1 <= other.y1);
    if (inside) keep[id] = 1;
  });

  // 뺀 곧은 선 위에서 남긴 획이 위아래(또는 좌우)로 이어지는 칸은 되살린다: 서명·직인이 밑줄·표 선을 가로지른 자리에 틈이 생기지 않게
  // 직인 덩어리 안의 검은 칸은 직인 색 칸 바로 옆(1칸)만 남긴다: 직인 테두리에 닿은 인쇄 글자가 직인과 한 덩어리로 묶여 따라오던 것을 뺀다 (2026-12-10 담당자 지적)
  const colored_comp = comps.map((comp, id) => keep[id] === 1 && is_colored(comp));

  // 서명 획에 바로 닿아 한 덩어리가 된 글자 줄 글자('o,'·'a' 등)를 뺀다 (2026-12-10 담당자 지적):
  // 글자 줄 높이 안의 서명 덩어리 칸을 그 줄 안에서만 다시 이어 보고, 줄 위·아래 밖의 서명 획에 둘 다 이어지는(줄을 가로지르는) 것만 남긴다.
  // 서명 획 끝이 글자 줄 안까지 올라간 부분은 글자와 구분할 수 없어 같이 빠진다
  const big_set = new Set(big_dark);
  const through = new Uint8Array(count);
  {
    const seen = new Uint8Array(count);
    const stack: number[] = [];
    const big_at = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height && big_set.has(label[y * width + x]) && !band[y * width + x];
    for (const line of line_boxes) {
      for (let y = line.top; y <= line.bottom; y++) {
        for (let x = line.left; x <= line.right; x++) {
          const start = y * width + x;
          if (seen[start] || !band[start] || !big_set.has(label[start])) continue;
          const part: number[] = [];
          let up = false;
          let down = false;
          seen[start] = 1;
          stack.push(start);
          while (stack.length) {
            const at = stack.pop() as number;
            part.push(at);
            const px = at % width;
            const py = (at - px) / width;
            for (let dx = -1; dx <= 1; dx++) {
              up ||= big_at(px + dx, py - 1) && py - 1 < line.top;
              down ||= big_at(px + dx, py + 1) && py + 1 > line.bottom;
            }
            for (let dy = -1; dy <= 1; dy++) {
              for (let dx = -1; dx <= 1; dx++) {
                const nx = px + dx;
                const ny = py + dy;
                if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
                const next = ny * width + nx;
                if (!seen[next] && band[next] && big_set.has(label[next])) {
                  seen[next] = 1;
                  stack.push(next);
                }
              }
            }
          }
          if (up && down) for (const at of part) through[at] = 1;
        }
      }
    }
  }

  // 직인 속 흐린 글씨·무늬(바랜 인주): 직인 틀 안에서 직인과 같은 색 쪽인 옅은 칸도 직인으로 (2026-12-10 담당자 지적 — 원문 도장 속 내용이 번역문에서 안 보임).
  // 색 잉크 기준(채도 비율)에 못 미쳐 작은 글자 조각으로 빠지던 것. 검은 인쇄 글자(색 없음)는 들어오지 않는다
  const faint_owner = new Int32Array(count).fill(-1);
  const faint_values = new Map<number, number[]>();
  comps.forEach((comp, id) => {
    if (!colored_comp[id]) return;
    if ((comp.x1 - comp.x0 + 1) * mm < 5 || (comp.y1 - comp.y0 + 1) * mm < 5) return;
    const length = Math.hypot(...comp.hue);
    if (length <= 0) return;
    const hue = comp.hue.map((value) => value / length);
    for (let y = comp.y0; y <= comp.y1; y++) {
      for (let x = comp.x0; x <= comp.x1; x++) {
        const at = y * width + x;
        if (colored[at] || darkness[at] <= 12 || (label[at] >= 0 && keep[label[at]])) continue;
        const r = pixels[at * 4];
        const g = pixels[at * 4 + 1];
        const b = pixels[at * 4 + 2];
        const mean = (r + g + b) / 3;
        const vector = [r - mean, g - mean, b - mean];
        const size = Math.hypot(...vector);
        if (size < 10) continue;
        if ((vector[0] * hue[0] + vector[1] * hue[1] + vector[2] * hue[2]) / size >= 0.85) {
          faint_owner[at] = id;
          faint_values.set(id, [...(faint_values.get(id) ?? []), darkness[at]]);
        }
      }
    }
  });
  const near_color = (x: number, y: number) => {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx >= 0 && ny >= 0 && nx < width && ny < height && colored[ny * width + nx]) return true;
      }
    }
    return false;
  };
  const kept_ink = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return false;
    const id = label[y * width + x];
    if (id < 0 || keep[id] !== 1) return false;
    // 직인 덩어리: 직인 색 칸 바로 옆만, 인쇄 글자 줄 높이에서는 색 칸만
    if (colored_comp[id]) return band[y * width + x] ? colored[y * width + x] === 1 : near_color(x, y);
    if (band[y * width + x] && big_set.has(id) && !through[y * width + x]) return false;
    return true;
  };
  // 검은 손글씨 획만 (색 직인 옆에서 검은 선을 되살리면 직인 둘레에 검은 토막이 남았다)
  const kept_dark = (x: number, y: number) => kept_ink(x, y) && !is_colored(comps[label[y * width + x]]);
  const bridge = new Uint8Array(count);
  const reach = Math.max(2, Math.round(0.6 / mm));
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!straight[y * width + x]) continue;
      let up = false;
      let down = false;
      let left = false;
      let right = false;
      for (let k = 1; k <= reach; k++) {
        up ||= kept_ink(x, y - k);
        down ||= kept_ink(x, y + k);
        left ||= kept_ink(x - k, y);
        right ||= kept_ink(x + k, y);
      }
      if ((up && down) || (left && right)) bridge[y * width + x] = 1;
    }
  }
  // 획이 선을 따라 스치는 곳(서명 아랫부분이 밑줄에 얹힌 곳): 남긴 획 바로 위·아래 줄에 닿은 선 칸(좌우 0.6mm 안)을 되살리고,
  // 선 두께만큼 위아래로만 넓힌다 (옆으로 이어 넓히면 선 전체가 되살아났다)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = y * width + x;
      if (!straight[at] || bridge[at]) continue;
      let touch = false;
      for (let dx = -reach; dx <= reach && !touch; dx++) touch = kept_dark(x + dx, y - 1) || kept_dark(x + dx, y + 1);
      if (touch) bridge[at] = 1;
    }
  }
  for (let pass = 0; pass < 3; pass++) {
    const before = bridge.slice();
    for (let y = 1; y < height - 1; y++) {
      for (let x = 0; x < width; x++) {
        const at = y * width + x;
        if (straight[at] && !before[at] && (before[at - width] || before[at + width])) bridge[at] = 1;
      }
    }
  }

  let x0 = width;
  let y0 = height;
  let x1 = -1;
  let y1 = -1;
  // 실제로 남긴 칸으로 틀을 잡는다 (덩어리 테두리로 잡으면 뺀 글자 자리까지 빈 여백이 생긴다)
  comps.forEach((comp, id) => {
    if (!keep[id]) return;
    for (let y = comp.y0; y <= comp.y1; y++) {
      for (let x = comp.x0; x <= comp.x1; x++) {
        if (label[y * width + x] !== id || !kept_ink(x, y)) continue;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  });
  for (let at = 0; at < count; at++) {
    if (faint_owner[at] < 0) continue;
    const x = at % width;
    const y = (at - x) / width;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  if (x1 < 0) return null;
  // 너무 작으면(먼지·점) 넣지 않는다
  if ((x1 - x0 + 1) * mm < 4 && (y1 - y0 + 1) * mm < 4) return null;
  const pad = Math.round(1 / mm);
  x0 = Math.max(0, x0 - pad);
  y0 = Math.max(0, y0 - pad);
  x1 = Math.min(width - 1, x1 + pad);
  y1 = Math.min(height - 1, y1 + pad);
  const out_w = x1 - x0 + 1;
  const out_h = y1 - y0 + 1;

  // 남긴 덩어리와 그 둘레 1칸(부드러운 가장자리)만 그린다. 투명도 = 종이와의 차이, 색 = 종이를 걷어 낸 잉크 색
  const out = new ImageData(out_w, out_h);
  const kept_at = (x: number, y: number) => kept_ink(x, y) || (x >= 0 && y >= 0 && x < width && y < height && (bridge[y * width + x] === 1 || faint_owner[y * width + x] >= 0));
  // 직인 덩어리의 평균 잉크 색: 직인과 글자가 겹친 검은 칸은 이 색으로 칠한다 (검은 글자 토막이 직인 둘레에 남지 않게)
  const stamp_rgb = new Map<number, [number, number, number]>();
  const stamp_color = (id: number) => {
    let rgb = stamp_rgb.get(id);
    if (rgb) return rgb;
    const comp = comps[id];
    const sum = [0, 0, 0];
    let n = 0;
    for (let y = comp.y0; y <= comp.y1; y++) {
      for (let x = comp.x0; x <= comp.x1; x++) {
        const at = y * width + x;
        if (label[at] !== id || !colored[at]) continue;
        const alpha = clamp((darkness[at] - 10) / 110, 0.2, 1);
        for (let channel = 0; channel < 3; channel++) sum[channel] += clamp((pixels[at * 4 + channel] - (1 - alpha) * paper[channel]) / alpha, 0, 255);
        n++;
      }
    }
    rgb = [Math.round(sum[0] / Math.max(1, n)), Math.round(sum[1] / Math.max(1, n)), Math.round(sum[2] / Math.max(1, n))];
    stamp_rgb.set(id, rgb);
    return rgb;
  };
  // 흐린 직인 칸은 흐린 칸끼리의 진한 쪽 75% 값을 꽉 찬 색으로 (바랜 속 글씨를 직인 테두리만큼 보이게)
  const faint_ref = new Map<number, number>();
  for (const [id, values] of faint_values) {
    values.sort((a, b) => a - b);
    faint_ref.set(id, Math.max(30, values[Math.floor(values.length * 0.75)] ?? 30));
  }
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const at = y * width + x;
      const own = label[at];
      const kept_here = kept_at(x, y);
      // 둘레 1칸은 잉크가 아닌 흐린 가장자리만 (뺀 글자 칸은 둘레로도 그리지 않는다)
      if (!kept_here && own >= 0 && faint_owner[at] < 0) continue;
      let near = kept_here;
      for (let dy = -1; dy <= 1 && !near; dy++) for (let dx = -1; dx <= 1 && !near; dx++) near = kept_at(x + dx, y + dy);
      if (!near) continue;
      const o = ((y - y0) * out_w + (x - x0)) * 4;
      // 직인 칸(직인 덩어리·흐린 직인 칸): 직인 평균 색, 투명도는 그 직인 진하기 기준으로 (바랜 속 글씨도 보이게, 직인 테두리와 겹친 글자 자국도 직인 색으로)
      // 색 칸은 제 색 그대로(직인에 겹친 파란 서명이 직인 색으로 바뀌지 않게) — 아래 일반 칸처럼
      const stamp = own >= 0 && colored_comp[own] ? (colored[at] && !band[at] ? -1 : own) : faint_owner[at];
      if (stamp >= 0) {
        // 흐린 직인 칸은 흐린 칸 기준으로 진하게, 직인 덩어리의 검은 칸·글자 줄 칸은 전처럼 종이와의 차이로
        const faint = !(own >= 0 && colored_comp[own]);
        const alpha = faint ? clamp((darkness[at] - 8) / ((faint_ref.get(stamp) ?? 30) - 8), 0, 1) : clamp((darkness[at] - 10) / 110, 0, 1);
        if (alpha <= 0) continue;
        const rgb = stamp_color(stamp);
        out.data[o] = rgb[0];
        out.data[o + 1] = rgb[1];
        out.data[o + 2] = rgb[2];
        out.data[o + 3] = Math.round(alpha * 255);
        continue;
      }
      const alpha = clamp((darkness[at] - 10) / 110, 0, 1);
      if (alpha <= 0) continue;
      {
        for (let channel = 0; channel < 3; channel++) {
          const value = pixels[at * 4 + channel];
          out.data[o + channel] = clamp(Math.round((value - (1 - alpha) * paper[channel]) / alpha), 0, 255);
        }
      }
      out.data[o + 3] = Math.round(alpha * 255);
    }
  }
  const full = document.createElement("canvas");
  full.width = out_w;
  full.height = out_h;
  full.getContext("2d")?.putImageData(out, 0, 0);
  const scale = Math.min(1, max_out_px / out_w);
  const result = document.createElement("canvas");
  result.width = Math.max(1, Math.round(out_w * scale));
  result.height = Math.max(1, Math.round(out_h * scale));
  result.getContext("2d")?.drawImage(full, 0, 0, result.width, result.height);
  const width_mm = Math.round(out_w * mm * 10) / 10;
  // 서명과 멀리 떨어진 직인을 한 그림에 담으면 넓어진다 (쪽 글 폭 190mm까지)
  if (width_mm < 4 || width_mm > 190) return null;
  return { image: { data_url: result.toDataURL("image/png"), width: result.width, height: result.height, name: "원본 서명·직인", width_mm }, left: region.x0 + x0, top: region.y0 + y0 };
}
