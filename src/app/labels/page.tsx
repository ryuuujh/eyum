import { FeatureScreen, type WorkspacePageProps } from "../../components/feature_screen";
import { find_country } from "../../lib/workspace_navigation";
import { LabelWorkspace } from "../../features/labels/components/label_workspace";

export default async function LabelsPage({ searchParams }: WorkspacePageProps) {
  const country = find_country((await searchParams).country);
  return (
    <FeatureScreen slug="labels" searchParams={searchParams} show_heading={false}>
      <LabelWorkspace country_code={country?.code} />
    </FeatureScreen>
  );
}
