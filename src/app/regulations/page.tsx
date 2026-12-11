import { FeatureScreen } from "../../components/feature_screen";
import { SelectedProducts } from "../../features/regulations/selected_products";
import { SgRecheckList } from "../../features/regulations/sg_recheck_list";
import { RegulationChangeDetail } from "../../features/regulations/regulation_change_detail";
import { get_regulation_reference, regulation_reference_configured } from "../../features/regulations/reference_store";
import { parse_fr_reference } from "../../features/regulations/fr_reference";
import { load_sg_reference } from "../../features/regulations/sg_reference_server";
import type { ReviewReferences } from "../../features/regulations/screening";
import { find_country, type CountryQuery } from "../../lib/workspace_navigation";

// recheck: HOME ‘SFA 출처 재확인’ 알림이 붙이는 재확인 예정일(싱가포르에서만). 있으면 제품 검토 대신 그 날짜의 공식 자료 목록을 보인다.
type RegulationsQuery = CountryQuery & { recheck?: string | string[]; change?: string | string[] };

async function current_references(country: "sg" | "fr" | undefined, recheck_only: boolean): Promise<ReviewReferences | null | undefined> {
  if (!country || !regulation_reference_configured()) return undefined;
  try {
    if (recheck_only) return { sg_reference: await load_sg_reference() };
    // 현재 제품의 초안·준비 체크를 복원할 때 다른 국가의 저장값도 정리하므로 두 판본이 모두 필요하다.
    const [sg_reference, fr_payload] = await Promise.all([load_sg_reference(), get_regulation_reference("fr", "rules")]);
    return { sg_reference, fr_reference: parse_fr_reference(fr_payload) };
  } catch {
    return null;
  }
}

export default async function RegulationsPage({ searchParams }: { searchParams: Promise<RegulationsQuery> }) {
  const query = await searchParams;
  const country = find_country(query.country);
  if (country && query.change !== undefined) {
    return <FeatureScreen slug="regulations" searchParams={searchParams} show_heading={false}>
      <RegulationChangeDetail country={country} id={typeof query.change === "string" ? query.change : ""} />
    </FeatureScreen>;
  }
  const recheck = typeof query.recheck === "string" ? query.recheck : undefined;
  const show_recheck = country?.code === "sg" && recheck !== undefined;
  const references = await current_references(country?.code, show_recheck);
  return (
    <FeatureScreen slug="regulations" searchParams={searchParams} show_heading={false}>
      {show_recheck && references === null
        ? <div role="alert">싱가포르 공식 출처를 불러오지 못했어요. <a href={`/regulations?country=sg&recheck=${encodeURIComponent(recheck)}`}>다시 불러오기</a></div>
        : show_recheck ? <SgRecheckList due_on={recheck} sources={references?.sg_reference?.sources} />
          : <SelectedProducts country={country} references={references} />}
    </FeatureScreen>
  );
}
