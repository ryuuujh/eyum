import { DashboardFrame } from "../components/dashboard_frame";
import { export_country_code } from "../features/home/home_constants";
import { HomeDashboard } from "../features/home/home_dashboard";
import { find_country } from "../lib/workspace_navigation";
import type { CountryQuery } from "../lib/workspace_navigation";

// HOME 글씨체 (서비스 전체 UI 규격: Noto Sans KR). 저장소 안 글꼴 파일(public/fonts/noto_sans_kr)이라 빌드 때 외부 접속이 필요 없다.
// 예전 next/font/google은 빌드 때 Google Fonts에서 받아서 인터넷이 막힌 곳에서는 빌드가 실패할 수 있었다 (2026-12-12)
import "./home_fonts.css";

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<CountryQuery>;
}) {
  const country = find_country((await searchParams).country);
  return (
    <DashboardFrame country={country}>
      {/* 상단 수출국은 새 일정·메모의 기본 관련 국가로만 쓴다. 캘린더 국가 필터는 HOME 안에서 따로 고른다. */}
      <HomeDashboard export_country={export_country_code(country)} />
    </DashboardFrame>
  );
}
