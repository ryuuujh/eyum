// login_gate.tsx의 판단 규칙 (12/11 PR #58 리뷰). 시험: tests/login_gate_rules_test.mts

/** 로그인이 확인됐을 때 서버 화면(제품 목록 · 상세 등)을 다시 불러와야 하는지.
 *  - 서버가 로그인 쿠키 없이 그린 화면이면 다시 불러온다.
 *  - 서버 화면이 다른 계정 기준이면 다시 불러온다(로그아웃 화면을 거치지 않고 계정이 바뀐 경우 포함). */
export function server_refresh_needed(drawn_without_cookie: boolean | undefined, server_user_id: string | null, user_id: string) {
  return Boolean(drawn_without_cookie) || (server_user_id !== null && server_user_id !== user_id);
}
