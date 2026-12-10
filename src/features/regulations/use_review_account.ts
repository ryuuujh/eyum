"use client";

// 규제 탭의 계정 저장 상태. 로그인 확인이 끝난 사용자에게만 저장소(ReviewStore)와 자동 저장 대기열을 만든다.
//   - unconfigured: 계정 연결 설정 없음 · checking: 로그인 확인 중 · signed_out: 로그인 안 함 · error: 연결·확인 실패
//   - 이 경우들에도 규제 스크리닝은 그대로 쓸 수 있고, 계정 저장만 하지 않는다(브라우저 저장으로 대신하지 않는다).
//   - key: 사용자가 바뀌면 달라진다. 화면은 이 값으로 검토 상태를 새로 만들어 이전 사용자의 답·초안·이력이 남지 않게 한다.
import { useEffect, useMemo } from "react";
import { account_client, useAccount } from "@/features/login_management/account_session";
import { create_draft_saver, type DraftSaver } from "./draft_saver";
import type { DraftPayload } from "./review_draft";
import { supabase_review_store, type ReviewStore } from "./storage";

export type ReviewAccount =
  | { mode: "unconfigured" | "checking" | "signed_out" | "error"; key: string }
  | { mode: "ready"; key: string; user_id: string; store: ReviewStore; saver: DraftSaver<DraftPayload> };

// 페이지를 떠날 때의 저장 요청(keepalive)에 쓰는 공개 연결 정보. 로그인 파일과 같은 공개 환경변수다(비밀 키 아님).
const supabase_url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim().replace(/\/$/, "");
const publishable_key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();
const endpoint = supabase_url && publishable_key ? { url: supabase_url, key: publishable_key } : undefined;

export function useReviewAccount(): ReviewAccount {
  const { status, user_id } = useAccount();
  const ready = status === "ready" && user_id ? user_id : null;
  const bundle = useMemo(() => {
    const client = ready ? account_client() : null;
    return client && ready ? { store: supabase_review_store(client, ready, endpoint), saver: create_draft_saver<DraftPayload>() } : null;
  }, [ready]);
  useEffect(() => {
    if (!bundle) return;
    bundle.saver.start();
    // 새로고침·탭 닫기·다른 사이트로 이동: 보내지 않은 입력을 keepalive 요청으로 넘긴다. 넘기지 못했거나 이미 실패한 입력이 있으면
    // 브라우저의 ‘사이트에서 나가시겠습니까?’ 확인을 띄워 저장되지 않은 내용이 있음을 알린다(내용은 브라우저에 따로 남기지 않는다).
    const on_exit = (event: Event) => {
      const { at_risk } = bundle.saver.exit();
      if (event.type === "beforeunload" && at_risk) {
        event.preventDefault();
        (event as BeforeUnloadEvent).returnValue = "";
      }
    };
    window.addEventListener("beforeunload", on_exit);
    window.addEventListener("pagehide", on_exit);
    return () => {
      window.removeEventListener("beforeunload", on_exit);
      window.removeEventListener("pagehide", on_exit);
      bundle.saver.dispose();
    };
  }, [bundle]);
  if (bundle && ready) return { mode: "ready", key: `user:${ready}`, user_id: ready, ...bundle };
  const mode = status === "unconfigured" ? "unconfigured" : status === "loading" ? "checking" : status === "error" || ready ? "error" : "signed_out";
  return { mode, key: mode };
}

// 화면에 보일 계정 저장 안내(저장하지 않는 경우).
export const account_notice: Record<Exclude<ReviewAccount["mode"], "ready">, string> = {
  unconfigured: "계정 연결 설정이 없어 진행 상태와 검토 결과를 계정에 저장하지 않아요. 스크리닝은 그대로 이용할 수 있어요.",
  checking: "로그인 상태를 확인하는 중이에요.",
  signed_out: "로그인하면 진행 상태가 계정에 임시 저장되고 검토 결과를 검토 결과 보관함에 남길 수 있어요. 지금 입력은 이 화면에만 있어요.",
  error: "계정 연결을 확인하지 못해 계정에 저장하지 않아요. 지금 입력은 이 화면에만 있어요.",
};
