import { FeatureScreen, type WorkspacePageProps } from "../../components/feature_screen";
import { is_country_code } from "../../features/export_documents/countries";
import { CiplScreen } from "../../features/export_documents/components/cipl_screen";
import { CiplCountryPicker } from "../../features/export_documents/components/country_picker";

export default async function ExportDocumentsPage({ searchParams }: WorkspacePageProps) {
  const query = (await searchParams) as Awaited<WorkspacePageProps["searchParams"]> & { view?: string | string[]; draft?: string | string[] };
  // 12/08: CI/PL은 상단 [국가 선택]으로 싱가포르·프랑스 외 나라도 고른다 (countries.ts 목록의 국가 코드)
  const country = is_country_code(query.country) ? query.country : null;
  // 수출신고서 탭 "CI/PL 탭에서 받기" → ?view=CI|PL 로 해당 미리보기를 연다
  const view = query.view === "CI" || query.view === "PL" ? query.view : undefined;
  // HOME '이어서 할 작업' → ?draft=<초안 id> 로 그 초안을 불러온다 (home_work_items.ts)
  const draft = typeof query.draft === "string" && query.draft ? query.draft : undefined;
  return (
    <FeatureScreen slug="export_documents" searchParams={searchParams} show_heading={false}>
      <CiplCountryPicker country={country} />
      <CiplScreen country={country} initial_view={view} initial_draft={draft} />
    </FeatureScreen>
  );
}
