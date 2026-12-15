"use client";

// 로그인 전에는 탭 화면 대신 로그인 화면을 보여 주는 문 (12/11).
// - 주소는 그대로 두므로 로그인하면 열려던 탭이 바로 나온다.
// - 개발 모드(팀 DB 연결 설정 없음, status "unconfigured")에서는 막지 않는다.
// - 여기서 가리는 것은 화면뿐이다. 데이터 보호는 각 탭의 서버 통로 · DB 정책이 로그인 쿠키 · 토큰으로 따로 확인한다.
// - 12/11 PR #58 리뷰 ①: 로그아웃 화면을 거치지 않고 계정이 바뀌어도(다른 창에서 다른 계정으로 로그인 등) 탭 화면을 새로 만들고 서버 화면을 다시 불러온다.
// - 12/11 PR #58 리뷰 ②: 로그인 재확인 중이거나 재확인이 실패한 동안에는 탭 화면을 없애지 않고 가려만 둔다.
//   같은 계정으로 다시 확인되면 작성 중이던 내용이 그대로 나오고, 다른 계정이면 새로 만든다. 로그아웃하면 없앤다.
//   가려진 동안 안쪽 탭은 마지막으로 확인된 계정 정보를 그대로 받는다(KeptAccountScope). 계정 상태에 따라 편집 화면을 새로 만드는 탭(라벨링 · 식품 규제)도 입력이 남는다.
import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { has_access_cookie, KeptAccountScope, useAccount } from "./account_session";
import { server_refresh_needed } from "./login_gate_rules";
import { LoginCheckFailed, LoginChecking, LoginCover, LoginScreen } from "./login_screen";

export function LoginGate({ children, login_only = false }: { children: ReactNode; login_only?: boolean }) {
  const { status, user_id, kept_user_id, recheck } = useAccount();
  const router = useRouter();
  const [, start_refresh] = useTransition();
  // kept_user_id = 마지막으로 확인된 계정(account_session.tsx). 같은 계정의 재확인 중 · 실패 동안에만 남아서 그 계정의 탭 화면을 가린 채 유지한다.
  // 서버가 로그인 쿠키 없이 그린 화면이면(로그인 전이었거나 쿠키가 만료됨) 로그인이 확인된 뒤 서버 화면을 한 번 다시 불러온다.
  // undefined = 아직 안 봄. 이 effect는 계정 확인(AccountProvider effect)보다 먼저 돌아서 처음 값이 '서버가 받은 쿠키'와 같다.
  const drawn_without_cookie = useRef<boolean | undefined>(undefined);
  // 지금 서버 화면이 어느 계정 기준으로 그려졌는지. 로그아웃해도 남겨서, 다음에 다른 계정이 들어오면 알아챈다.
  const [server_user_id, set_server_user_id] = useState<string | null>(null);
  const confirmed = status === "ready" && Boolean(user_id);
  if (confirmed && server_user_id === null) set_server_user_id(user_id);
  // 서버 화면이 다른 계정 기준이면, 새 계정 기준으로 다시 불러올 때까지 탭 화면을 만들지 않는다(앞 계정의 목록이 비치지 않게).
  const switched = confirmed && server_user_id !== null && server_user_id !== user_id;

  useEffect(() => {
    if (status === "unconfigured") return;
    if (drawn_without_cookie.current === undefined) drawn_without_cookie.current = login_only || !has_access_cookie();
    if (status !== "ready") return;
    if (!user_id) { drawn_without_cookie.current = true; return; }
    const refresh = server_refresh_needed(drawn_without_cookie.current, server_user_id, user_id);
    drawn_without_cookie.current = false;
    if (!refresh) return;
    if (server_user_id !== null && server_user_id !== user_id) {
      // 계정이 바뀜: 다시 불러오기가 끝난 뒤에 새 계정의 탭 화면을 만든다(전환이 끝나야 server_user_id가 바뀜).
      start_refresh(() => { router.refresh(); set_server_user_id(user_id); });
    } else {
      // 같은 계정(또는 첫 로그인): 탭 화면은 그대로 두고 서버 화면만 다시 불러온다.
      router.refresh();
    }
  }, [status, user_id, router, server_user_id, login_only]);

  if (status === "unconfigured") return children;
  const visible = confirmed && !switched;
  const tab_user_id = status === "ready" ? user_id : kept_user_id;
  // 탭 화면을 가린 채 남겨 두는 동안인지(같은 계정의 재확인 중 · 실패)
  const keeping = Boolean(tab_user_id) && tab_user_id === server_user_id;
  const screen = status === "error" ? <LoginCheckFailed on_retry={() => void recheck()} />
    : status === "ready" && !user_id ? <LoginScreen />
      : <LoginChecking />;
  return (
    <>
      {/* 가려 둔 탭에 팝업이 열려 있어도 [다시 시도]를 누를 수 있게, 그동안의 화면은 맨 위 층(LoginCover)에 올린다 */}
      {!visible && (keeping ? <LoginCover>{screen}</LoginCover> : screen)}
      {/* 처음 만들 때는 항상 보이는 상태로 만든다(가려진 채 만들면 크기를 재는 화면이 0으로 잰다). 가리는 것은 이미 만든 뒤의 재확인 때뿐 */}
      {keeping && (
        <div key={tab_user_id} style={{ display: visible ? "contents" : "none" }} inert={!visible}><KeptAccountScope>{children}</KeptAccountScope></div>
      )}
    </>
  );
}
