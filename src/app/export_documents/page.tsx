import { FeatureScreen, type WorkspacePageProps } from "../../components/feature_screen";
import { find_country } from "../../lib/workspace_navigation";
import { CiplScreen } from "../../features/export_documents/components/cipl_screen";

export default async function ExportDocumentsPage({ searchParams }: WorkspacePageProps) {
  const query = (await searchParams) as Awaited<WorkspacePageProps["searchParams"]> & { view?: string | string[] };
  const country = find_country(query.country);
  // 수출신고서 탭 "CI/PL 탭에서 받기" → ?view=CI|PL 로 해당 미리보기를 연다
  const view = query.view === "CI" || query.view === "PL" ? query.view : undefined;
  return (
    <FeatureScreen slug="export_documents" searchParams={searchParams} show_heading={false}>
      <CiplScreen country={country?.code ?? null} initial_view={view} />

    </FeatureScreen>
  );
}
