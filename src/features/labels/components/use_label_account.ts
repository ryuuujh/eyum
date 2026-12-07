"use client";

// 12/8 박진혁(STEP 2·3): 라벨 탭의 저장 모드와 저장소를 정한다. 규제 탭의 use_review_account.ts와 같은 상태 구분을 쓴다.
//   - mock    : 계정 연결 설정이 없는 개발 환경(로그인 사이드바가 "연결 준비 중"). 브라우저 localStorage 모의 저장소(작업)와 모의 사업자 목록을 그대로 쓴다.
//   - db      : 계정 연결이 되어 있고 로그인한 사용자. 라벨 작업은 그 계정의 DB(label_works), 현지 사업자는 기업 공용 DB 목록(label_local_parties)에 저장한다.
//   - checking·signed_out·error : 계정 연결이 되어 있는데 로그인 확인 중·로그아웃·연결 오류. 저장소가 없다. 작성·미리보기·PDF는 쓸 수 있지만 저장·이전 작업·사업자 재사용은 하지 않는다
//     (브라우저 저장으로 대신하지 않는다 — 다른 계정의 작업과 섞이거나 DB 저장 실패가 성공처럼 보이는 것을 막는다).
//   - scope: 저장 범위 식별자(local · user:<id> · 모드 이름). 화면은 scope가 바뀌면(로그인·로그아웃·계정 전환) 작업 데이터를 모두 새로 만든다 — 이전 계정의 목록·초안·입력이 다음 계정에 남지 않는다.
import { useMemo } from "react";
import { account_client, useAccount } from "@/features/login_management/account_session";
import { create_party_store, local_party_repository, type PartyRepository } from "../services/local_party_store";
import { create_work_store } from "../services/label_storage";
import { local_work_repository, type WorkRepository } from "../services/work_repository";
import { supabase_work_repository } from "../services/supabase_work_repository";
import { supabase_party_repository } from "../services/supabase_party_repository";

export type LabelAccount =
  | { mode: "mock"; scope: "local"; works: WorkRepository; parties: PartyRepository }
  | { mode: "db"; scope: string; user_id: string; works: WorkRepository; parties: PartyRepository }
  | { mode: "checking" | "signed_out" | "error"; scope: string; works: null; parties: null };

function browser_backend(): Storage | null {
  if (typeof window === "undefined") return null;
  try { return window.localStorage; } catch { return null; }
}

export function useLabelAccount(): LabelAccount {
  const { status, user_id } = useAccount();
  const ready = status === "ready" && user_id ? user_id : null;
  return useMemo((): LabelAccount => {
    if (status === "unconfigured") {
      const backend = browser_backend();
      return { mode: "mock", scope: "local", works: local_work_repository(create_work_store(backend)), parties: local_party_repository(create_party_store(backend)) };
    }
    if (ready) {
      const client = account_client();
      if (!client) return { mode: "error", scope: "error", works: null, parties: null };
      return { mode: "db", scope: `user:${ready}`, user_id: ready, works: supabase_work_repository(client, ready), parties: supabase_party_repository(client, ready) };
    }
    const mode = status === "loading" ? "checking" : status === "error" ? "error" : "signed_out";
    return { mode, scope: mode, works: null, parties: null };
  }, [status, ready]);
}

// 저장소가 없을 때 화면에 보일 안내(저장하지 않는 이유).
export const account_notice: Record<"checking" | "signed_out" | "error", string> = {
  checking: "로그인 상태를 확인하는 중이에요. 확인되면 라벨 작업을 계정에 저장할 수 있어요.",
  signed_out: "로그인하면 라벨 작업(임시저장·저장·이전 작업)이 계정에 저장되고 현지 사업자를 기업 공용 목록에서 고를 수 있어요. 지금 입력은 이 화면에만 있어요.",
  error: "계정 연결을 확인하지 못해 저장하지 않아요. 지금 입력은 이 화면에만 있어요.",
};
