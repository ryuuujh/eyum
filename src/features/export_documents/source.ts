// 제품 관리 탭 통로에서 CI/PL에 쓸 값 읽기 (Claude, 11/30)
// 제품: GET /api/products?selected=1 → 제품마다 GET /api/products/{code}?for=서류
// 부속물품: GET /api/accessories?selected=1 (로컬 DB가 없으면 503 → 부속물품 없이 진행)
import type { SourceAccessory, SourceProduct } from "./types";

type Field = { doc_key: string | null; field: string; raw: unknown };
type Packs = {
  unit: { net_content: number | null; net_unit: string | null };
  outer: { units_per_ctn: number | null; net_kg: number | null; gross_kg: number | null; size_cm: { l: number | null; w: number | null; h: number | null } | null };
};
type SharedProduct = { code: string; name_ko: string; fields: Field[]; packs: Packs };
type SharedAccessory = { option_id: string; name_ko: string; option_name: string | null; fields: Field[] };

const pick = (fields: Field[], key: string) => fields.find((f) => f.doc_key === key || f.field === key)?.raw ?? null;
const text = (v: unknown) => (v == null || v === "" ? null : String(v));
const number = (v: unknown) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
const hs = (v: unknown) => text(v)?.replace(/\D/g, "") || null;

export function to_source_product(p: SharedProduct): SourceProduct {
  return {
    code: p.code, name_ko: p.name_ko,
    name_en: text(pick(p.fields, "name_en")),
    net_content: p.packs.unit.net_content, net_unit: p.packs.unit.net_unit,
    hs6: hs(pick(p.fields, "hs6")), hsk10: hs(pick(p.fields, "hsk10")),
    unit_price: number(pick(p.fields, "unit_price")),
    units_per_ctn: p.packs.outer.units_per_ctn, ctn_net_kg: p.packs.outer.net_kg, ctn_gross_kg: p.packs.outer.gross_kg,
    ctn_size_cm: p.packs.outer.size_cm,
  };
}

export function to_source_accessory(a: SharedAccessory): SourceAccessory {
  return {
    option_id: a.option_id, name_ko: a.name_ko, option_name: a.option_name ?? "",
    name_en: text(pick(a.fields, "name_en")),
    hs6: hs(pick(a.fields, "hs6")), hsk10: hs(pick(a.fields, "hsk10")),
    unit_price: number(pick(a.fields, "unit_price")),
  };
}

export type SourceData = { products: SourceProduct[]; accessories: SourceAccessory[]; accessories_available: boolean };

export async function load_source(): Promise<SourceData> {
  const list = await fetch("/api/products?selected=1", { cache: "no-store" });
  if (!list.ok) throw new Error("제품 목록을 불러오지 못했어요.");
  const selected = (await list.json()) as { code: string }[];
  const details = await Promise.all(selected.map(async (p) => {
    const res = await fetch(`/api/products/${encodeURIComponent(p.code)}?for=${encodeURIComponent("서류")}`, { cache: "no-store" });
    return res.ok ? to_source_product((await res.json()) as SharedProduct) : null;
  }));

  let accessories: SourceAccessory[] = [];
  let accessories_available = false;
  try {
    const res = await fetch("/api/accessories?selected=1", { cache: "no-store" });
    if (res.ok) {
      accessories = ((await res.json()) as SharedAccessory[]).map(to_source_accessory);
      accessories_available = true;
    }
  } catch {
    // 부속물품 통로 없음 → 빈 목록
  }
  return { products: details.filter((p): p is SourceProduct => p !== null), accessories, accessories_available };
}
