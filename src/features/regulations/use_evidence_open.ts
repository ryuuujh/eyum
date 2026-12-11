"use client";

// 증빙 파일 열기(현재 검토·팀 보관함). 저장된 결과는 그 결과 작성자의 파일을 60초짜리 서명 주소로 연다.
//   - 팝업 차단을 피하려고 누른 순간 빈 탭을 먼저 열고, 주소를 받은 뒤 그 탭을 이동한다. 새 탭은 이 화면(opener)에 접근하지 못하게 끊는다.
//   - 열람 권한이 없거나 제품·국가·파일이 일치하지 않으면 빈 탭을 닫고 해당 파일 옆에 안내한다.
import { useState } from "react";
import type { EvidenceRef } from "./evidence";
import { AccountChangedError, type EvidenceScope, type ReviewStore } from "./storage";

export type EvidenceOpening = { id: string; status: "opening" | "failed"; message?: string } | null;

export function useEvidenceOpen(store: ReviewStore | null, expect: EvidenceScope) {
  const [opening, set_opening] = useState<EvidenceOpening>(null);
  function open(ref: EvidenceRef) {
    if (!store) return;
    const tab = typeof window !== "undefined" ? window.open("", "_blank") : null;
    if (tab) tab.opener = null;
    set_opening({ id: ref.id, status: "opening" });
    store.open_evidence(ref.id, expect, ref.archive).then((url) => {
      if (!url) {
        tab?.close();
        set_opening({ id: ref.id, status: "failed", message: "이 검토에 연결된 증빙을 열 수 없어요. 파일과 열람 권한을 확인해 주세요." });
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
