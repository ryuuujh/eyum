import { DashboardFrame } from "../../components/dashboard_frame";
import { CoaWorkspace } from "../../features/certificates/coa_workspace";
import { features, find_country, type CountryQuery } from "../../lib/workspace_navigation";

// CoA 등록 및 번역 탭. 공통 틀(사이드바·상단 수출국)은 그대로 쓰고, 제목·버튼은 문서 비교 공간을 넓히려고 CoA 화면 안에서 작게 그린다.
export default async function CertificatesPage({ searchParams }: { searchParams: Promise<CountryQuery> }) {
  const country = find_country((await searchParams).country);
  const feature = features.find((item) => item.slug === "certificates");
  return (
    <DashboardFrame country={country} active={feature}>
      <CoaWorkspace top_country={country ? country.code.toUpperCase() : null} />
    </DashboardFrame>
  );
}
