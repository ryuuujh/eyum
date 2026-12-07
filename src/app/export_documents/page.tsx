import { FeatureScreen, type WorkspacePageProps } from "../../components/feature_screen";
import { find_country } from "../../lib/workspace_navigation";
import { CiplScreen } from "../../features/export_documents/components/cipl_screen";

export default async function ExportDocumentsPage({ searchParams }: WorkspacePageProps) {
  const query = (await searchParams) as Awaited<WorkspacePageProps["searchParams"]> & { view?: string | string[]; draft?: string | string[] };
  const country = find_country(query.country);
  // 수출신고서 탭 "CI/PL 탭에서 받기" → ?view=CI|PL 로 해당 미리보기를 연다
  const view = query.view === "CI" || query.view === "PL" ? query.view : undefined;
  // HOME '이어서 할 작업' → ?draft=<초안 id> 로 그 초안을 불러온다 (home_work_items.ts)
  const draft = typeof query.draft === "string" && query.draft ? query.draft : undefined;
  return (
    <FeatureScreen slug="export_documents" searchParams={searchParams} show_heading={false}>
      <CiplScreen country={country?.code ?? null} initial_view={view} initial_draft={draft} />

    </FeatureScreen>
  );
}
