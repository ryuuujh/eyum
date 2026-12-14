// '항목 이름<탭>값' 줄 묶음의 값 자리 (2026-12-10 담당자 요청 — 원본처럼 값이 한 열로 맞게).
// 묶음 안 가장 긴 이름의 폭 + 간격을 글자 크기(em) 단위로 재어, 화면(tab-size)·PDF(tab-size)·Word(탭 위치)에 같이 쓴다.
// 폭은 브라우저 글꼴로 잰다 (서버 등 잴 수 없으면 글자 수로 어림)

import { label_groups, shown_bold, split_label, text_scale_of, type DocBlock } from "./coa_document";

/** 이름과 값 사이 최소 간격 (em) */
const label_gap_em = 1.5;

let canvas: HTMLCanvasElement | null = null;

/** 글 폭 (글자 크기 1em 기준) */
export function text_em(text: string, family: string, bold = false) {
  if (typeof document === "undefined") return [...text].length * 0.55;
  canvas ??= document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) return [...text].length * 0.55;
  context.font = `${bold ? "700 " : ""}100px ${family}`;
  return context.measureText(text).width / 100;
}

/**
 * 칸 id → 값이 시작할 자리 (본문 글자 크기의 em — 글자 크기가 다른 줄은 text_scale_of로 나눠 쓴다). extra: 같은 줄에 함께 맞출 다른 글(화면의 원문·한국어 뜻 줄)과 그 글의 글자 크기 비율
 */
export function label_tab_stops(blocks: DocBlock[], family: string, extra?: (block: DocBlock) => { text: string; scale: number }[]) {
  const stops = new Map<string, number>();
  const by_id = new Map(blocks.map((block) => [block.id, block]));
  for (const group of label_groups(blocks)) {
    let widest = 0;
    for (const id of group) {
      const block = by_id.get(id);
      if (!block || block.kind === "table") continue;
      const label = split_label(block.target)?.[0];
      // 이름이 굵으면(원본 모양) 굵은 글자로 잰다
      // 글자 크기를 옮겨 온 줄(원본 크기)은 그 크기만큼 넓게 — 자리는 본문 글자 크기 기준으로 하나 (2026-12-10 담당자 지적: 큰 줄만 값이 오른쪽으로 밀려
      // 한국어 뜻·원문 줄과 어긋났음). 각 줄은 이 자리를 자기 글자 크기로 나눠 쓴다
      if (label) widest = Math.max(widest, text_em(label, family, Boolean(shown_bold(block))) * text_scale_of(block));
      for (const item of extra?.(block) ?? []) {
        const other = split_label(item.text)?.[0];
        if (other) widest = Math.max(widest, text_em(other, family) * item.scale);
      }
    }
    const stop = Math.ceil((widest + label_gap_em) * 4) / 4;
    for (const id of group) stops.set(id, stop);
  }
  return stops;
}
