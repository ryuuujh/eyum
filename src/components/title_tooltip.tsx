"use client";

// 12/14 35차(채채: 마우스를 올리면 뜨는 브라우저 기본 글 풍선이 대시보드와 안 어울림)
// 화면 전체에서 title 속성을 가진 요소에 마우스를 올리면, 브라우저 기본 풍선 대신 서비스 모양(흰 카드) 풍선을 띄운다.
// 각 화면 코드는 그대로 title을 쓰고, 마우스가 올라가 있는 동안만 title을 떼어 두어 기본 풍선이 뜨지 않게 한다(벗어나면 되돌림).
// 글자가 없는 아이콘 단추는 title이 이름 역할도 해서, 떼어 둔 동안 aria-label이 없으면 같은 글을 aria-label로 잠시 둔다.
// 12/14 37차(채채: 창을 누르면 다른 상자 뒤로 숨는 것이 많음): 각 화면이 CSS로 띄우는 설명 풍선(role=tooltip 자식, 라벨 미리보기·ⓘ 등)도
// 스크롤 상자 안에서 잘리거나 옆 카드 뒤로 숨지 않게, 마우스를 올린 동안 원래 풍선은 감추고 같은 글을 화면 맨 위 층(이 풍선)에 띄운다.
import { useEffect, useRef, useState } from "react";

type Tip = { text: string; lines: string[] | null; x: number; y: number; above: boolean };
type Source = { el: HTMLElement; kind: "title" | "lifted"; tip?: HTMLElement };

const delay_ms = 350;
const lifted_delay_ms = 150;
const gap = 8;

function inline_tip(el: Element): HTMLElement | null {
  for (const child of Array.from(el.children)) {
    if (child instanceof HTMLElement && child.getAttribute("role") === "tooltip" && !child.classList.contains("title_tip")) return child;
  }
  return null;
}

function tip_source(target: EventTarget | null, current: HTMLElement | null): Source | null {
  let el = target instanceof Element ? target : null;
  while (el && el !== document.body) {
    if (el === current) return { el: current, kind: "title" };
    if (el instanceof HTMLElement && el.tagName !== "IFRAME") {
      const tip = inline_tip(el);
      if (tip) return { el, kind: "lifted", tip };
      if (el.getAttribute("title")) return { el, kind: "title" };
    }
    el = el.parentElement;
  }
  return null;
}

function take_title(el: HTMLElement): string {
  const text = el.getAttribute("title") ?? "";
  el.removeAttribute("title");
  el.dataset.tipTitle = text;
  if (!el.getAttribute("aria-label") && !el.textContent?.trim()) { el.setAttribute("aria-label", text); el.dataset.tipLabel = ""; }
  return text;
}

function give_back(el: HTMLElement) {
  delete el.dataset.tipLifted;
  if (el.dataset.tipTitle === undefined) return;
  if (!el.hasAttribute("title")) el.setAttribute("title", el.dataset.tipTitle);
  if (el.dataset.tipLabel !== undefined) { el.removeAttribute("aria-label"); delete el.dataset.tipLabel; }
  delete el.dataset.tipTitle;
}

export function TitleTooltip() {
  const [tip, set_tip] = useState<Tip | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [shift, set_shift] = useState<{ x: number; y: number | null }>({ x: 0, y: null });

  useEffect(() => {
    let timer: number | undefined;
    let current: HTMLElement | null = null;
    let pointer = { x: 0, y: 0 };
    const hide = () => { window.clearTimeout(timer); if (current) give_back(current); current = null; set_tip(null); };
    const place = (el: HTMLElement, text: string, lines: string[] | null) => {
      const r = el.getBoundingClientRect();
      // 세로로 긴 요소(폭 조절 막대 등)는 요소 아래·위가 화면 밖일 수 있어 마우스 자리 옆에 띄운다
      const tall = r.height > 120;
      const anchor_bottom = tall ? pointer.y + 12 : r.bottom;
      const anchor_top = tall ? pointer.y - 12 : r.top;
      const above = anchor_bottom + 80 > window.innerHeight && anchor_top > 80;
      set_shift({ x: 0, y: null });
      set_tip({ text, lines, x: tall ? pointer.x : r.left + r.width / 2, y: above ? anchor_top - gap : anchor_bottom + gap, above });
    };
    const over = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      pointer = { x: event.clientX, y: event.clientY };
      const source = tip_source(event.target, current);
      if (!source || source.el === current) return;
      const el = source.el;
      if (source.kind === "lifted" && source.tip) {
        // 원래 풍선이 지금 보이는 상황(수정 중 등으로 감춰 둔 게 아님)일 때만 옮긴다
        if (getComputedStyle(source.tip).display === "none") return;
        const kids = Array.from(source.tip.children).filter((c) => c instanceof HTMLElement && (c.innerText || "").trim());
        const lines = kids.length > 1 && kids.length === source.tip.children.length ? kids.map((c) => (c as HTMLElement).innerText.trim()) : null;
        const text = (source.tip.innerText || source.tip.textContent || "").trim();
        hide();
        if (!text) return;
        current = el;
        el.dataset.tipLifted = "";
        timer = window.setTimeout(() => { if (current === el && el.isConnected) place(el, text, lines); }, lifted_delay_ms);
        return;
      }
      hide();
      current = el;
      const text = take_title(el);
      if (!text) return;
      timer = window.setTimeout(() => { if (current === el && el.isConnected) place(el, text, null); }, delay_ms);
    };
    const out = (event: PointerEvent) => {
      if (current && !current.contains(event.relatedTarget as Node | null)) hide();
    };
    document.addEventListener("pointerover", over);
    document.addEventListener("pointerout", out);
    document.addEventListener("pointerdown", hide, true);
    document.addEventListener("keydown", hide, true);
    window.addEventListener("scroll", hide, true);
    window.addEventListener("blur", hide);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("pointerover", over);
      document.removeEventListener("pointerout", out);
      document.removeEventListener("pointerdown", hide, true);
      document.removeEventListener("keydown", hide, true);
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("blur", hide);
    };
  }, []);

  // 화면 끝 밖으로 나가면 안쪽으로 당긴다(좌우, 아래)
  useEffect(() => {
    const el = box.current;
    if (!tip || !el) return;
    const r = el.getBoundingClientRect();
    const right = window.innerWidth - 8;
    const x = r.right > right ? right - r.right : r.left < 8 ? 8 - r.left : 0;
    const y = r.bottom > window.innerHeight - 8 ? Math.max(8, window.innerHeight - 8 - r.height) : r.top < 8 ? 8 : null;
    if (x || y !== null) set_shift({ x, y });
  }, [tip]);

  if (!tip) return null;
  const fixed_y = shift.y !== null;
  return (
    <div ref={box} className="title_tip" role="tooltip" data-above={(tip.above && !fixed_y) || undefined} data-list={tip.lines ? "" : undefined}
      style={{ left: tip.x + shift.x, top: fixed_y ? shift.y! : tip.y, transform: fixed_y ? "translateX(-50%)" : undefined }}>
      {tip.lines ? tip.lines.map((line, i) => <span key={i}>{line}</span>) : tip.text}
    </div>
  );
}
