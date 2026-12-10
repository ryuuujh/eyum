"use client";

// 12/8 박진혁(STEP 2·3): 라벨 탭의 저장 모드와 저장소를 정한다. 규제 탭의 use_review_account.ts와 같은 상태 구분을 쓴다.
//   - mock    : 계정 연결 설정이 없는 개발 환경(로그인 사이드바가 "연결 준비 중"). 브라우저 localStorage 모의 저장소(작업)와 모의 사업자 목록을 그대로 쓴다.
//   - db      : 계정 연결이 되어 있고 로그인한 사용자. 라벨 작업은 그 계정의 DB(label_works), 현지 사업자는 기업 공용 DB 목록(label_local_parties)에 저장한다.
//   - checking·signed_out·error : 계정 연결이 되어 있는데 로그인 확인 중·로그아웃·연결 오류. 저장소가 없다. 작성·미리보기·PDF는 쓸 수 있지만 저장·이전 작업·사업자 재사용은 하지 않는다
//     (브라우저 저장으로 대신하지 않는다 — 다른 계정의 작업과 섞이거나 DB 저장 실패가 성공처럼 보이는 것을 막는다).
//   - scope: 저장 범위 식별자(local · user:<id> · 모드 이름). 화면은 scope가 바뀌면(로그인·로그아웃·계정 전환) 작업 데이터를 모두 새로 만든다 — 이전 계정의 목록·초안·입력이 다음 계정에 남지 않는다.
import { useEffect, useMemo, useState } from "react";
import { account_client, useAccount } from "@/features/login_management/account_session";
import { create_party_store, local_party_repository, type PartyRepository } from "../services/local_party_store";
import { create_work_store } from "../services/label_storage";
import { local_work_repository, type WorkRepository } from "../services/work_repository";
import { supabase_work_repository } from "../services/supabase_work_repository";
import { supabase_party_repository } from "../services/supabase_party_repository";
import { probe_stores, type StoreKind } from "../services/store_readiness";
import { storage_law_repository, type LawConfirmRepository } from "../services/law_confirm";
import { supabase_law_confirm_repository } from "../services/supabase_law_confirm_repository";

export type LabelAccount =
  // laws = 2026-12-10 법령 확인 기록 저장소(mock은 이 브라우저, db는 팀 공유 · 팀 공유 DB 미적용이면 이 브라우저로 대신하고 화면에 표시). 로그인 전에는 없다.
  | { mode: "mock"; scope: "local"; works: WorkRepository; parties: PartyRepository; laws: LawConfirmRepository }
  // stores = 12/8(발견 사항 34) DB 객체 준비 상태 확인 결과(개인 작업 저장 / 기업 공용 사업자 목록을 따로). 'unverified'는 표를 읽을 수 있다는 뜻일 뿐 저장 함수·조직 소속 승인까지 확인된 것이 아니다.
  | { mode: "db"; scope: string; user_id: string; works: WorkRepository; parties: PartyRepository; laws: LawConfirmRepository; stores: { works: StoreKind; parties: StoreKind } }
  | { mode: "checking" | "signed_out" | "error"; scope: string; works: null; parties: null; laws: null };

function browser_backend(): Storage | null {
  if (typeof window === "undefined") return null;
  try { return window.localStorage; } catch { return null; }
}

export function useLabelAccount(): LabelAccount {
  const { status, user_id } = useAccount();
  const ready = status === "ready" && user_id ? user_id : null;
  const base = useMemo((): LabelAccount => {
    if (status === "unconfigured") {
      const backend = browser_backend();
      return { mode: "mock", scope: "local", works: local_work_repository(create_work_store(backend)), parties: local_party_repository(create_party_store(backend)), laws: storage_law_repository(backend) };
    }
    if (ready) {
      const client = account_client();
      if (!client) return { mode: "error", scope: "error", works: null, parties: null, laws: null };
      return { mode: "db", scope: `user:${ready}`, user_id: ready, works: supabase_work_repository(client, ready), parties: supabase_party_repository(client, ready), laws: supabase_law_confirm_repository(client, ready, storage_law_repository(browser_backend())), stores: { works: "checking", parties: "checking" } };
    }
    const mode = status === "loading" ? "checking" : status === "error" ? "error" : "signed_out";
    return { mode, scope: mode, works: null, parties: null, laws: null };
  }, [status, ready]);
  // 12/8(34): 계정 범위(scope)마다 한 번만 준비 상태를 읽기 전용으로 확인한다(저장·삭제 함수 호출 없음, 폴링 없음). 그 사이 계정이 바뀌면(effect 정리) 늦은 응답은 버린다.
  const [probed, set_probed] = useState<{ scope: string; works: StoreKind; parties: StoreKind } | null>(null);
  useEffect(() => {
    if (base.mode !== "db") return;
    let live = true;
    const scope = base.scope;
    void probe_stores({ works: base.works, parties: base.parties }, () => live).then(result => { if (live && result) set_probed({ scope, ...result }); });
    return () => { live = false; };
  }, [base]);
  return useMemo((): LabelAccount => (base.mode === "db" && probed?.scope === base.scope ? { ...base, stores: { works: probed.works, parties: probed.parties } } : base), [base, probed]);
}

// 저장소가 없을 때 화면에 보일 안내(저장하지 않는 이유).
export const account_notice: Record<"checking" | "signed_out" | "error", string> = {
  checking: "로그인 확인 중",
  signed_out: "로그인 시 계정 저장·공용 사업자 사용 가능 · 현재 입력은 이 화면에만 유지",
  error: "계정 연결 확인 실패 · 저장 안 됨",
};
