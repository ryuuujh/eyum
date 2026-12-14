import { redirect } from "next/navigation";
import type { WorkspacePageProps } from "../../components/feature_screen";
import { find_country, workspace_href } from "../../lib/workspace_navigation";

// 12/11: 내 계정 페이지는 사이드바 계정 메뉴로 바뀌었다. 예전 주소(다른 탭의 '로그인' 링크 등)로 오면 홈으로 보낸다.
// 로그인 전이면 홈 대신 로그인 화면이 먼저 보인다 (src/features/login_management/login_gate.tsx).
export default async function LoginManagementPage({ searchParams }: WorkspacePageProps) {
  redirect(workspace_href("/", find_country((await searchParams).country)));
}
