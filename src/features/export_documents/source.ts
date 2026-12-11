// 제품 관리 탭 통로에서 CI/PL에 쓸 값 읽기 (Claude, 11/30)
// 제품: GET /api/products?selected=1 → 제품마다 GET /api/products/{code}?for=서류
// 부속물품: GET /api/accessories?selected=1 (로그인 토큰 필요. 연결 없음 503 · 로그인 안 함 401 → 부속물품 없이 진행)
// PR #11 리뷰 반영: 통화를 함께 읽고, HS는 확인된 값만 쓰며, 상세 조회에 실패한 제품은 빼지 않고 이름을 알린다.
import type { SourceAccessory, SourceProduct } from "./types";
import { account_access_token } from "@/features/login_management/account_session";

type Field = { doc_key: string | null; field: string; raw: unknown; usable?: boolean; status_label?: string };
type Packs = {
  unit: { net_content: number | null; net_unit: string | null; gross_g?: number | null };
  outer: { units_per_ctn: number | null; net_kg: number | null; gross_kg: number | null; size_cm: { l: number | null; w: number | null; h: number | null } | null };
  pallet?: { l_cm: number | null; w_cm: number | null; layers: number | null; ctn_count: number | null };
};
type SharedProduct = { code: string; name_ko: string; fields: Field[]; packs: Packs };
type SharedAccessory = { option_id: string; name_ko: string; option_name: string | null; fields: Field[]; packs?: Packs };

const field_of = (fields: Field[], key: string) => fields.find((f) => f.doc_key === key || f.field === key);
const pick = (fields: Field[], key: string) => field_of(fields, key)?.raw ?? null;
const confirmed = (fields: Field[], key: string) => field_of(fields, key)?.usable === true;
const text = (v: unknown) => (v == null || v === "" ? null : String(v));
const number = (v: unknown) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
const digits = (v: unknown) => text(v)?.replace(/\D/g, "") || null;

/** 확인됨(또는 해당 없음)인 HS만 서류에 쓴다. 값은 있는데 확인 전이면 상태 이름을 남긴다 */
function hs_of(fields: Field[]) {
  const out = { hs6: null as string | null, hsk10: null as string | null, hs_pending: null as string | null };
  for (const key of ["hsk10", "hs6"] as const) {
    const f = field_of(fields, key);
    const v = digits(f?.raw);
    if (!v) continue;
    if (f?.usable) out[key] = v;
    else out.hs_pending ??= f?.status_label || "확인 전";
  }
  if (out.hsk10 || out.hs6) out.hs_pending = null;
  return out;
}

/**
 * 원산지: 제품 관리에서 확인된 값만 쓴다. 값이 있는데 확인 전이면 상태 이름을 남겨 FTA 원산지신고 문안을 넣지 않게 한다
 * (#39 5차 리뷰: "원산지 판정을 확인했을 때만 넣고, 빈칸은 넣지 않게". 처음(12/08)에는 확인 전 값도 읽었음)
 */
function origin_of(fields: Field[]) {
  const f = field_of(fields, "origin_country");
  const v = text(f?.raw);
  return { origin_country: v && f?.usable ? v : null, origin_pending: v && !f?.usable ? f?.status_label || "확인 전" : null };
}

export function to_source_product(p: SharedProduct): SourceProduct {
  return {
    code: p.code, name_ko: p.name_ko,
    pending_fields: Object.entries({ units_per_ctn: "외박스 입수", ctn_net_kg: "외박스 순중량", ctn_gross_kg: "외박스 총중량", ctn_size: "외박스 크기" })
      .filter(([key]) => pick(p.fields, key) != null && !confirmed(p.fields, key)).map(([, label]) => label),
    name_en: text(pick(p.fields, "name_en")),
    net_content: p.packs.unit.net_content, net_unit: p.packs.unit.net_unit,
    ...hs_of(p.fields),
    units_per_ctn: confirmed(p.fields, "units_per_ctn") ? p.packs.outer.units_per_ctn : null,
    ctn_net_kg: confirmed(p.fields, "ctn_net_kg") ? p.packs.outer.net_kg : null,
    ctn_gross_kg: confirmed(p.fields, "ctn_gross_kg") ? p.packs.outer.gross_kg : null,
    ctn_size_cm: confirmed(p.fields, "ctn_size") ? p.packs.outer.size_cm : null,
    ...origin_of(p.fields),
    ...pallet_of(p),
  };
}

/**
 * 팔레트 (12/11 요청): 팔레트 1개당 박스 수는 제품 관리 "팔레트 적재" 값을 그대로 쓴다.
 * 12/11 후속 요청: 확인 상태(확인됨·확인 필요)는 보지 않는다 — 선택 칸이라 제품 관리에 확인 체크가 없어 '확인 필요'를 풀 수 없었음.
 * 가로·세로·단수는 적재 박스 수를 쓸 때만 참고로 같이 보여 준다
 */
function pallet_of(p: SharedProduct): Pick<SourceProduct, "pallet_ctn" | "pallet_size_cm" | "pallet_layers" | "pallet_h_cm" | "pallet_kg"> {
  // h_cm · weight_kg는 제품 관리 통로에 12/11 추가(빈 팔레트 높이·무게). 예전 통로에는 없어서 없으면 null
  const pal = p.packs.pallet as (SharedProduct["packs"]["pallet"] & { h_cm?: number | null; weight_kg?: number | null }) | undefined;
  const pos = (v: unknown) => { const x = number(v); return x != null && x > 0 ? x : null; };
  const count = number(pal?.ctn_count ?? field_of(p.fields, "pallet_ctn_count")?.raw);
  const ok = count != null && count > 0 && Number.isInteger(count);
  return {
    pallet_ctn: ok ? count : null,
    pallet_size_cm: ok && (pal?.l_cm || pal?.w_cm) ? { l: pal?.l_cm ?? null, w: pal?.w_cm ?? null } : null,
    pallet_layers: ok ? pal?.layers ?? null : null,
    pallet_h_cm: ok ? pos(pal?.h_cm) : null,
    pallet_kg: ok ? pos(pal?.weight_kg) : null,
  };
}

/**
 * 부속물품 (12/07 제품 관리 담당 합의): 영문 품명·HS·CTN 입수·CTN 순중량·총중량(박스 1개 kg)·CTN 크기를 제품 관리에서 가져오고,
 * 확인된 값(usable)만 쓴다. 단가·통화는 서류 탭에서 직접 입력하므로 제품 관리 값은 읽지 않는다
 */
export function to_source_accessory(a: SharedAccessory): SourceAccessory {
  const outer = a.packs?.outer;
  const unit_g = field_of(a.fields, "unit_gross_g");
  return {
    option_id: a.option_id, name_ko: a.name_ko, option_name: a.option_name ?? "",
    pending_fields: Object.entries({ name_en: "영문 품명", units_per_ctn: "CTN 입수", ctn_net_kg: "CTN 순중량", ctn_gross_kg: "CTN 총중량", ctn_size: "CTN 크기" })
      .filter(([key]) => pick(a.fields, key) != null && !confirmed(a.fields, key)).map(([, label]) => label),
    name_en: confirmed(a.fields, "name_en") ? text(pick(a.fields, "name_en")) : null,
    ...hs_of(a.fields),
    units_per_ctn: confirmed(a.fields, "units_per_ctn") ? number(outer?.units_per_ctn ?? pick(a.fields, "units_per_ctn")) : null,
    ctn_net_kg: confirmed(a.fields, "ctn_net_kg") ? number(outer?.net_kg ?? pick(a.fields, "ctn_net_kg")) : null,
    ctn_gross_kg: confirmed(a.fields, "ctn_gross_kg") ? number(outer?.gross_kg ?? pick(a.fields, "ctn_gross_kg")) : null,
    ctn_size_cm: confirmed(a.fields, "ctn_size") ? outer?.size_cm ?? null : null,
    unit_gross_g: unit_g?.usable === true ? number(a.packs?.unit.gross_g ?? unit_g.raw) : null,
    ...origin_of(a.fields),
  };
}

export type SourceData = {
  products: SourceProduct[];
  failed_products: string[];          // 상세 조회에 실패한 제품 이름 (서류에서 빠지면 안 되므로 화면에서 알린다)
  accessories: SourceAccessory[];
  accessories_available: boolean;
};

/** 팩당 포장 포함 중량(g): 덜 찬 박스 총중량 계산용 (회사 계산: 팩 180g × 16 + 빈 상자 700g = 3.58kg). 확인 필요로 표시된 값은 쓰지 않음 */
function with_unit_gross(p: SharedProduct): SourceProduct {
  const f = field_of(p.fields, "unit_gross_g");
  return { ...to_source_product(p), unit_gross_g: f?.usable === false ? null : number(p.packs.unit.gross_g) };
}

export async function load_source(): Promise<SourceData> {
  const list = await fetch("/api/products?selected=1", { cache: "no-store" });
  if (!list.ok) throw new Error("제품 목록을 불러오지 못했습니다.");
  const selected = (await list.json()) as { code: string; name_ko: string }[];
  const details = await Promise.all(selected.map(async (p) => {
    try {
      const res = await fetch(`/api/products/${encodeURIComponent(p.code)}?for=${encodeURIComponent("서류")}`, { cache: "no-store" });
      return res.ok ? with_unit_gross((await res.json()) as SharedProduct) : p.name_ko;
    } catch {
      return p.name_ko;
    }
  }));

  let accessories: SourceAccessory[] = [];
  let accessories_available = false;
  try {
    // 12/8: 팀 DB에서는 로그인한 팀원만 읽을 수 있어 로그인 토큰을 같이 보낸다
    const token = await account_access_token().catch(() => undefined);
    const res = await fetch("/api/accessories?selected=1", { cache: "no-store", headers: token ? { Authorization: `Bearer ${token}` } : undefined });
    if (res.ok) {
      accessories = ((await res.json()) as SharedAccessory[]).map(to_source_accessory);
      accessories_available = true;
    }
  } catch {
    // 부속물품 통로 없음 → 빈 목록
  }
  return {
    products: details.filter((p): p is SourceProduct => typeof p !== "string"),
    failed_products: details.filter((p): p is string => typeof p === "string"),
    accessories, accessories_available,
  };
}
