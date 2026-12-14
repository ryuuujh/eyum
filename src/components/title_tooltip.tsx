"use client";

// 12/14 35차(채채: 마우스를 올리면 뜨는 브라우저 기본 글 풍선이 대시보드와 안 어울림)
// 화면 전체에서 title 속성을 가진 요소에 마우스를 올리면, 브라우저 기본 풍선 대신 서비스 모양(흰 카드) 풍선을 띄운다.
// 각 화면 코드는 그대로 title을 쓰고, 마우스가 올라가 있는 동안만 title을 떼어 두어 기본 풍선이 뜨지 않게 한다(벗어나면 되돌림).
// 글자가 없는 아이콘 단추는 title이 이름 역할도 해서, 떼어 둔 동안 aria-label이 없으면 같은 글을 aria-label로 잠시 둔다.
import { useEffect, useRef, useState } from "react";

type Tip = { text: string; x: number; y: number; above: boolean };

const delay_ms = 350;
const gap = 8;

function tip_source(target: EventTarget | null, current: HTMLElement | null): HTMLElement | null {
  let el = target instanceof Element ? target : null;
  while (el && el !== document.body) {
    if (el === current) return current;
    if (el instanceof HTMLElement && el.tagName !== "IFRAME" && el.getAttribute("title")) return el;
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
  if (el.dataset.tipTitle === undefined) return;
  if (!el.hasAttribute("title")) el.setAttribute("title", el.dataset.tipTitle);
  if (el.dataset.tipLabel !== undefined) { el.removeAttribute("aria-label"); delete el.dataset.tipLabel; }
  delete el.dataset.tipTitle;
}

export function TitleTooltip() {
  const [tip, set_tip] = useState<Tip | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [shift, set_shift] = useState(0);

  useEffect(() => {
    let timer: number | undefined;
    let current: HTMLElement | null = null;
    const hide = () => { window.clearTimeout(timer); if (current) give_back(current); current = null; set_tip(null); };
    const over = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      const el = tip_source(event.target, current);
      if (!el || el === current) return;
      hide();
      current = el;
      const text = take_title(el);
      if (!text) return;
      timer = window.setTimeout(() => {
        if (current !== el || !el.isConnected) return;
        const r = el.getBoundingClientRect();
        const above = r.bottom + 80 > window.innerHeight;
        set_shift(0);
        set_tip({ text, x: r.left + r.width / 2, y: above ? r.top - gap : r.bottom + gap, above });
      }, delay_ms);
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

  // 화면 양 끝 밖으로 나가면 안쪽으로 당긴다
  useEffect(() => {
    const el = box.current;
    if (!tip || !el) return;
    const r = el.getBoundingClientRect();
    const right = window.innerWidth - 8;
    if (r.right > right) set_shift(right - r.right);
    else if (r.left < 8) set_shift(8 - r.left);
  }, [tip]);

  if (!tip) return null;
  return (
    <div ref={box} className="title_tip" role="tooltip" data-above={tip.above || undefined}
      style={{ left: tip.x + shift, top: tip.y }}>
      {tip.text}
    </div>
  );
}
