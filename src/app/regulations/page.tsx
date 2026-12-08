import { FeatureScreen } from "../../components/feature_screen";
import { SelectedProducts } from "../../features/regulations/selected_products";
import { SgRecheckList } from "../../features/regulations/sg_recheck_list";
import { find_country, type CountryQuery } from "../../lib/workspace_navigation";

// recheck: HOME ‘SFA 출처 재확인’ 알림이 붙이는 재확인 예정일(싱가포르에서만). 있으면 제품 검토 대신 그 날짜의 공식 자료 목록을 보인다.
type RegulationsQuery = CountryQuery & { recheck?: string | string[] };

export default async function RegulationsPage({ searchParams }: { searchParams: Promise<RegulationsQuery> }) {
  const query = await searchParams;
  const country = find_country(query.country);
  const recheck = typeof query.recheck === "string" ? query.recheck : undefined;
  return (
    <FeatureScreen slug="regulations" searchParams={searchParams} show_heading={false}>
      {country?.code === "sg" && recheck !== undefined ? <SgRecheckList due_on={recheck} /> : <SelectedProducts country={country} />}
    </FeatureScreen>
  );
}
