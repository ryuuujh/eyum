import { Noto_Sans_KR } from "next/font/google";
import { DashboardFrame } from "../components/dashboard_frame";
import { export_country_code } from "../features/home/home_constants";
import { HomeDashboard } from "../features/home/home_dashboard";
import { find_country } from "../lib/workspace_navigation";
import type { CountryQuery } from "../lib/workspace_navigation";

// HOME 글씨체 (서비스 전체 UI 규격: Noto Sans KR). home.module.css .dashboard가 --font_home_noto를 쓴다
const noto_sans_kr = Noto_Sans_KR({ subsets: ["latin"], weight: ["400", "500", "600", "700", "800"], display: "swap", variable: "--font_home_noto" });

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<CountryQuery>;
}) {
  const country = find_country((await searchParams).country);
  return (
    <DashboardFrame country={country}>
      {/* 상단 수출국은 새 일정·메모의 기본 관련 국가로만 쓴다. 캘린더 국가 필터는 HOME 안에서 따로 고른다. */}
      <div className={noto_sans_kr.variable}>
        <HomeDashboard export_country={export_country_code(country)} />
      </div>
    </DashboardFrame>
  );
}
