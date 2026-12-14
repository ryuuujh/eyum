import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { NoticesBell } from "../features/home/notices_card";
import { SidebarAccount } from "../features/login_management/sidebar_account";
import { features, workspace_href } from "../lib/workspace_navigation";
import type { Country, Feature } from "../lib/workspace_navigation";
import { CountrySelect } from "./country_select";
import { SidebarBackdrop, SidebarDrawerClose, SidebarToggle } from "./sidebar_toggle";

const common_pages = features.filter((feature) => !feature.country_scoped && feature.slug !== "login_management");
const country_tasks = features.filter((feature) => feature.country_scoped);
const brand_name = "E:YUM";
const brand_byline = "by Hyeyum";
const dashboard_name = `${brand_name} ${brand_byline}`;
// 위 줄에 탭 이름을 적지 않는 화면: 홈(이름 없이 씀, 종도 사이드바로 가서 위 줄이 빔, 12/13 담당자 요청), 제품 관리(본문 제목 줄에 설명·버튼이 함께 있어 위 줄을 접고 본문 제목을 그 자리에 둠).
// 식품 규제는 위 줄에 이름을 적고, 본문에 있는 같은 제목은 globals.css가 화면에서만 가린다 (규제 폴더는 고치지 않음)
const tabs_without_top_title = ["products"];

type FrameProps = {
  country?: Country;
  active?: Feature;
  children: ReactNode;
};

export function DashboardFrame({ country, active, children }: FrameProps) {
  const top_title = active && !tabs_without_top_title.includes(active.slug) ? active.title : null;
  // 위 줄에 이름도 국가 선택도 없는 화면(홈 · 제품 관리)은 넓은 화면에서 위 줄을 접는다 (globals.css .top_bar[data-empty])
  // 홈은 국가 선택도 쓰지 않는다 (12/09부터 홈 화면이 가려 왔음)
  const top_empty = !top_title && (!active || active.country_picker === "none");
  return (
    <div className="app_shell" data-tab={active?.slug ?? "home"}>
      <a href="#main_content" className="skip_link">본문 바로가기</a>
      <aside className="sidebar" aria-label="사이드바">
        <div className="sidebar_header">
          <Link className="wordmark" href={workspace_href("/", country)} aria-label={`${dashboard_name} 홈`}>
            <Image className="brand_logo" src="/images/eyum_wordmark.png" alt="" width={94} height={24} priority style={{ display: "block" }} />
          </Link>
          <SidebarToggle />
        </div>
        <nav id="sidebar_menu" aria-label="업무 메뉴">
          {/* 800px 이하 서랍 메뉴의 머리 줄(로고 · 닫기). 넓은 화면에서는 globals.css가 숨긴다 (12/14 반응형) */}
          <div className="drawer_head">
            <Image className="brand_logo" src="/images/eyum_wordmark.png" alt={dashboard_name} width={94} height={24} style={{ display: "block" }} />
            <SidebarDrawerClose />
          </div>
          <Link href={workspace_href("/", country)} aria-label="홈" title="홈" aria-current={active ? undefined : "page"}>
            <svg className="menu_icon" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M3 10.5 12 3l9 7.5V21h-6v-8H9v8H3z" />
            </svg>
            <span className="menu_label">홈</span>
          </Link>
          <hr className="menu_divider" />
          {/* '수출국 · 나라' 줄은 뺌 (12/13 담당자 결정: 수출국은 각 탭 제목 줄에서 고름). 메뉴 주소의 ?country= 는 그대로 */}
          <ol className="country_menu" aria-label="국가별 수출 업무">
            {country_tasks.map((feature, index) => (
              <li key={feature.slug}>
                <Link
                  href={workspace_href(`/${feature.slug}`, country)}
                  aria-label={feature.title}
                  title={feature.title}
                  aria-current={active?.slug === feature.slug ? "page" : undefined}
                >
                  <span className="task_number" aria-hidden="true">{index + 1}</span>
                  <span className="menu_label">{feature.slug === "export_documents" ? "CI / PL" : feature.title}</span>
                </Link>
              </li>
            ))}
          </ol>
          <div className="sidebar_footer">
            {common_pages.map((page) => (
              <Link
                key={page.slug}
                href={workspace_href(`/${page.slug}`, country)}
                aria-label={page.title}
                title={page.title}
                aria-current={active?.slug === page.slug ? "page" : undefined}
              >
                <svg className="menu_icon" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="m3 7 9-5 9 5v10l-9 5-9-5z M3 7l9 5 9-5 M12 12v10" />
                </svg>
                <span className="menu_label">{page.title}</span>
              </Link>
            ))}
            <hr className="menu_divider" />
            {/* 계정 줄 오른쪽(접으면 계정 위)에 알림 종. 모든 탭에서 보인다 (12/13 담당자 요청, 종 코드는 src/features/home/notices_card.tsx) */}
            <div className="sidebar_account_row">
              <SidebarAccount />
              <NoticesBell />
            </div>
          </div>
        </nav>
      </aside>
      <SidebarBackdrop />
      <header className="top_bar" data-empty={top_empty ? "" : undefined}>
        {/* 위 줄 = 제목 줄 (12/13 겉모양만 변경: 'E:YUM by Hyeyum > 탭' 경로 대신 탭 이름). 홈과 제품 관리는 이름을 적지 않는다.
            오른쪽 자리(#top_bar_tools, 국가 선택)와 줄 높이는 그대로라 각 탭이 끼워 넣는 버튼은 전과 같이 동작한다 */}
        <span className="dashboard_name">
          {top_title && <strong>{top_title}</strong>}
        </span>
        {/* 자기 국가 선택을 쓰는 탭(country_picker: "own")은 이 자리에 탭 화면이 버튼을 띄운다 (CI/PL [국가 선택], 12/08) */}
        {!active ? null : active.country_picker === "own" ? <div id="top_bar_tools" /> : active.country_picker === "none" ? null : (
          // 공통 국가 선택을 쓰는 탭: 국가 선택 오른쪽에 탭이 자기 도구를 끼워 넣는 자리 (식품 규제의 검토 제품 · 보관함, 12/13)
          <div className="top_bar_right">
            <CountrySelect country_code={country?.code} />
            <div id="top_bar_tools" />
          </div>
        )}
      </header>
      <main id="main_content" className="main_content">{children}</main>
    </div>
  );
}
