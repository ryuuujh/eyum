import { FeatureScreen, type WorkspacePageProps } from "../../components/feature_screen";
import { find_country } from "../../lib/workspace_navigation";
import { CiplScreen } from "../../features/export_documents/components/cipl_screen";

export default async function ExportDocumentsPage({ searchParams }: WorkspacePageProps) {
  const country = find_country((await searchParams).country);
  return (
    <FeatureScreen slug="export_documents" searchParams={searchParams} show_heading={false}>
      <CiplScreen country={country?.code ?? null} />
    </FeatureScreen>
  );
}
