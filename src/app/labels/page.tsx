import { FeatureScreen, type WorkspacePageProps } from "../../components/feature_screen";
import { find_country } from "../../lib/workspace_navigation";
import { LabelWorkspace } from "../../features/labels/components/label_workspace";
import { SavedRetailLabels } from "../../features/labels/components/saved_retail_labels";

// 2026-12-13(최유진): 라벨 4종의 제조원 줄 값(혜윰 영문 이름·주소)은 공개 저장소에 두지 않고 서버 환경변수 LABEL_MANUFACTURER에서 읽어 넘긴다.
// 같은 날: 주정 원재료 함량(배합비)도 저장소·팀 DB에 두지 않고 LABEL_ALCOHOL_PCT("원재료명=구성품 기준 %")에서 읽어 FR 열량 계산에 넘긴다.
// 12/8: HOME [이어서] 링크 /labels?country=SG&work=<작업 키>. 국가 코드는 대문자(SG·FR)도 받아 소문자로 맞춘다(기존 화면은 소문자 코드). work는 문자열 하나일 때만 쓴다.
export default async function LabelsPage({ searchParams }: WorkspacePageProps) {
  const query = (await searchParams) as { country?: string | string[]; work?: string | string[]; product?: string | string[] };
  const raw_country = Array.isArray(query.country) ? query.country[0] : query.country;
  const normalized = typeof raw_country === "string" ? raw_country.toLowerCase() : raw_country;
  const country = find_country(normalized as never);
  const work_key = typeof query.work === "string" && query.work.length > 0 && query.work.length <= 600 ? query.work : undefined;
  return (
    <FeatureScreen slug="labels" searchParams={Promise.resolve({ ...query, country: normalized } as never)} show_heading={false}>
      {query.product === undefined || work_key ? <LabelWorkspace country_code={country?.code} work_key={work_key} manufacturer={process.env.LABEL_MANUFACTURER} alcohol_pct={process.env.LABEL_ALCOHOL_PCT} />
        : (country?.code === "sg" && typeof query.product === "string" && query.product.trim() && query.product.length <= 200)
          ? <SavedRetailLabels product_code={query.product} />
          : <p role="alert">저장된 영문 라벨을 확인할 제품과 수출국을 확인해 주세요.</p>}
    </FeatureScreen>
  );
}
