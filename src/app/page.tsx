import { DashboardFrame } from "../components/dashboard_frame";
import { export_country_code } from "../features/home/home_constants";
import { HomeDashboard } from "../features/home/home_dashboard";
import { find_country } from "../lib/workspace_navigation";
import type { CountryQuery } from "../lib/workspace_navigation";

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
