import { FeatureScreen, type WorkspacePageProps } from "../../components/feature_screen";
import { is_country_code } from "../../features/export_documents/countries";
import { CiplCountryPicker } from "../../features/export_documents/components/country_picker";
import { DeclarationScreen } from "../../features/export_declaration/components/declaration_screen";
import { UnipassSplit } from "../../features/export_declaration/components/unipass_split";

export default async function ExportDeclarationPage({ searchParams }: WorkspacePageProps) {
  // 12/08: CI/PL과 같은 [국가 선택] 버튼으로 싱가포르·프랑스 외 나라도 고른다 (마지막으로 고른 나라도 CI/PL과 같이 기억)
  const raw = (await searchParams).country;
  const country = is_country_code(raw) ? raw : null;
  return (
    <FeatureScreen slug="export_declaration" searchParams={searchParams} show_heading={false}>
      {/* 12/14 26차: 수출국은 CI/PL에서만 고르고 여기는 보여 주기만 (CI/PL 송장의 수출국을 따라감) */}
      <CiplCountryPicker country={country} readonly />
      {/* 12/09: 기업 요청 — 대시보드 안에서 왼쪽 안내 · 오른쪽 실제 UNI-PASS (새 창 없이) */}
      <UnipassSplit>
        <DeclarationScreen country={country} />
      </UnipassSplit>
    </FeatureScreen>
  );
}
