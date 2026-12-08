// 원재료 원산지 확인서 (Claude, 12/09). 제품별 한 장 — 제품 상세의 [원산지 확인서] 버튼(OriginStatementLink)으로 연다.
// 제품 관리 데이터는 읽기만 한다 (get_product_detail). 화면은 제품 관리 탭 틀 안에 보여 준다.
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { ProductsScreen } from "@/components/ui/products_screen";
import { get_product_detail } from "@/features/products/data";
import { OriginStatementScreen } from "@/features/export_documents/components/origin_statement_screen";
import { origin_rows, product_title } from "@/features/export_documents/origin_statement";

export const dynamic = "force-dynamic";

export default async function OriginStatementPage({ params, searchParams }: { params: Promise<{ code: string }>; searchParams: Promise<unknown> }) {
  const { code } = await params;
  const d = await get_product_detail(code);
  if (!d) notFound();
  const p = d.product;
  // 화면에 넘기는 값은 확인서에 쓰는 것만 (단가 등 내부 값은 넘기지 않음)
  const base = {
    title: product_title(p.name_ko, p.name_en),
    food_type: p.food_type_kr ?? "",
    rows: origin_rows(d.components, d.ingredients),
  };
  return (
    <ProductsScreen searchParams={searchParams}>
      <PageHeader back={{ href: `/products/${encodeURIComponent(p.code)}`, label: p.name_ko }} title="원재료 원산지 확인서" sub="제품별 한 장 · 수출국과 상관없음 · 출력 후 도장" />
      <OriginStatementScreen code={p.code} base={base} />
    </ProductsScreen>
  );
}
