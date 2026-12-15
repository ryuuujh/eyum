import type { Metadata } from "next";
import { headers } from "next/headers";
import type { ReactNode } from "react";
import { SidebarProvider } from "../components/sidebar_toggle";
import { TitleTooltip } from "../components/title_tooltip";
import { TabNoteButton } from "../features/home/tab_note_button";
import { AccountProvider } from "../features/login_management/account_session";
import { LoginGate } from "../features/login_management/login_gate";
import { demo_access_enabled } from "../features/login_management/demo_access";
import "./globals.css";
// 공통 틀(사이드바·제목 줄)도 Noto Sans KR을 쓴다 (12/13, 글꼴 파일은 저장소 안 public/fonts/noto_sans_kr)
import "./home_fonts.css";

export const metadata: Metadata = {
  title: { default: "E:YUM | 혜윰 수출 대시보드", template: "%s | E:YUM" },
  description: "혜윰의 제품 관리와 국가별 식품 수출 준비를 위한 업무 공간",
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const request_headers = await headers();
  const demo_only = demo_access_enabled();
  return (
    <html lang="ko">
      <body>
        <AccountProvider demo_only={demo_only}>
          {/* 팀 DB 설정이 있으면 로그인 전에는 로그인 화면만 보인다 (12/11, src/features/login_management/login_gate.tsx). 개발 모드는 그대로 열림 */}
          <LoginGate login_only={demo_only && request_headers.get("x-eyum-login-screen") === "1"}>
            <SidebarProvider>{children}</SidebarProvider>
            {/* 각 탭 오른쪽 아래 메모 아이콘 (HOME 담당, HOME·내 계정 화면에는 안 보임). 코드는 src/features/home/에서 관리 */}
            <TabNoteButton />
          </LoginGate>
          {/* 마우스를 올리면 뜨는 설명(title)을 브라우저 기본 풍선 대신 서비스 모양으로 (12/14 35차) */}
          <TitleTooltip />
        </AccountProvider>
      </body>
    </html>
  );
}
