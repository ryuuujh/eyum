import { FeatureScreen, type WorkspacePageProps } from "../../components/feature_screen";
import { find_country } from "../../lib/workspace_navigation";
import { DeclarationScreen } from "../../features/export_declaration/components/declaration_screen";

export default async function ExportDeclarationPage({ searchParams }: WorkspacePageProps) {
  const country = find_country((await searchParams).country);
  return (
    <FeatureScreen slug="export_declaration" searchParams={searchParams} show_heading={false}>
      <DeclarationScreen country={country?.code ?? null} />
    </FeatureScreen>
  );
}
