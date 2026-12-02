import { FeatureScreen, type WorkspacePageProps } from "../../components/feature_screen";
import { SelectedProducts } from "../../features/regulations/selected_products";
import { find_country } from "../../lib/workspace_navigation";

export default async function RegulationsPage({ searchParams }: WorkspacePageProps) {
  const country = find_country((await searchParams).country);
  return (
    <FeatureScreen slug="regulations" searchParams={searchParams} show_heading={false}>
      <SelectedProducts country={country} />
    </FeatureScreen>
  );
}
