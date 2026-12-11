"use client";

// 로그인 전에는 탭 화면 대신 로그인 화면을 보여 주는 문 (12/11).
// - 주소는 그대로 두므로 로그인하면 열려던 탭이 바로 나온다.
// - 개발 모드(팀 DB 연결 설정 없음, status "unconfigured")에서는 막지 않는다.
// - 여기서 가리는 것은 화면뿐이다. 데이터 보호는 각 탭의 서버 통로 · DB 정책이 로그인 쿠키 · 토큰으로 따로 확인한다.
import { useEffect, useRef, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { has_access_cookie, useAccount } from "./account_session";
import { LoginCheckFailed, LoginChecking, LoginScreen } from "./login_screen";

export function LoginGate({ children }: { children: ReactNode }) {
  const { status, user_id } = useAccount();
  const router = useRouter();
  // 서버가 로그인 쿠키 없이 그린 화면이면(로그인 전이었거나 쿠키가 만료됨) 로그인이 확인된 뒤 서버 화면을 한 번 다시 불러온다.
  // undefined = 아직 안 봄. 이 effect는 계정 확인(AccountProvider effect)보다 먼저 돌아서 처음 값이 '서버가 받은 쿠키'와 같다.
  const drawn_without_cookie = useRef<boolean | undefined>(undefined);

  useEffect(() => {
    if (status === "unconfigured") return;
    if (drawn_without_cookie.current === undefined) drawn_without_cookie.current = !has_access_cookie();
    if (status !== "ready") return;
    if (!user_id) { drawn_without_cookie.current = true; return; }
    if (drawn_without_cookie.current) {
      drawn_without_cookie.current = false;
      router.refresh();
    }
  }, [status, user_id, router]);

  if (status === "unconfigured") return children;
  if (status === "loading") return <LoginChecking />;
  if (status === "error") return <LoginCheckFailed />;
  if (!user_id) return <LoginScreen />;
  return children;
}
