"use client";

// 증빙 파일 열기(지금 검토·내 검토 이력 공통). 그 제품·국가의 내 파일일 때만 60초짜리 서명 주소를 받아 새 탭으로 연다(storage.ts open_evidence).
//   - 팝업 차단을 피하려고 누른 순간 빈 탭을 먼저 열고, 주소를 받은 뒤 그 탭을 이동한다. 새 탭은 이 화면(opener)에 접근하지 못하게 끊는다.
//   - 열 수 없으면(다른 계정·다른 제품·국가, 파일 없음) 빈 탭을 닫고 그 파일 옆에 안내를 보인다.
import { useState } from "react";
import type { Country } from "@/lib/workspace_navigation";
import type { EvidenceRef } from "./evidence";
import { AccountChangedError, type ReviewStore } from "./storage";

export type EvidenceOpening = { id: string; status: "opening" | "failed"; message?: string } | null;

export function useEvidenceOpen(store: ReviewStore | null, expect: { product_code: string; country: Country["code"] }) {
  const [opening, set_opening] = useState<EvidenceOpening>(null);
  function open(ref: EvidenceRef) {
    if (!store) return;
    const tab = typeof window !== "undefined" ? window.open("", "_blank") : null;
    if (tab) tab.opener = null;
    set_opening({ id: ref.id, status: "opening" });
    store.open_evidence(ref.id, expect).then((url) => {
      if (!url) {
        tab?.close();
        set_opening({ id: ref.id, status: "failed", message: "이 계정의 이 제품·국가 파일이 아니라 열 수 없어요." });
        return;
      }
      if (tab) tab.location.href = url; else window.location.assign(url);
      set_opening(null);
    }, (error) => {
      tab?.close();
      if (error instanceof AccountChangedError) { set_opening(null); return; }
      set_opening({ id: ref.id, status: "failed", message: "열지 못했어요. 다시 눌러 주세요." });
    });
  }
  return { open, opening };
}
