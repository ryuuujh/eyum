// CI/PL 계산·검사·서류 값 조립 (Claude, 11/30). 화면 없이 쓰는 순수 함수만 둔다.
// 데모(cipl_decl.html)의 계산 규칙을 옮기고, 제품·부속물품 값은 제품 관리 탭 통로에서 받는다.
import { format_hs_code } from "@/features/products/hs_format";
import { addr_country } from "./address";
import { NON_ORIGIN_MARK, is_korea_origin, type FtaDecision } from "./fta_origin";
import { all_countries, country_info } from "./countries";
import { MONTHS, ORIGIN, address_format, country_name, dest_options, incoterm_code, terms_place_of } from "./defaults";
import type { AccCarton, AccessoryEntry, Buyer, CiplDoc, CountryCode, SourceAccessory, SourceProduct } from "./types";

const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
export const n2 = (v: number) => num(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** CI 통화 (송장 하나에 하나). 단가·금액·합계가 모두 이 통화다. KRW·JPY는 소수 없이 */
export const CURRENCIES = [
  { code: "USD", symbol: "$", name: "US Dollar", dp: 2 },
  { code: "KRW", symbol: "₩", name: "Korean Won", dp: 0 },
  { code: "EUR", symbol: "€", name: "Euro", dp: 2 },
  { code: "SGD", symbol: "S$", name: "Singapore Dollar", dp: 2 },
  { code: "JPY", symbol: "¥", name: "Japanese Yen", dp: 0 },
  { code: "CNY", symbol: "CN¥", name: "Chinese Yuan", dp: 2 },
] as const;
export const DEFAULT_CURRENCY = "USD";
export const currency_info = (code: string | null | undefined) => CURRENCIES.find((c) => c.code === code) ?? CURRENCIES[0];
export const doc_currency = (doc: { currency?: string | null }) => currency_info(doc.currency).code;
/** 금액 표기: "$ 1,234.50", "₩ 12,000" */
export const money = (v: number, cur: string = DEFAULT_CURRENCY) => {
  const c = currency_info(cur);
  return `${c.symbol} ${num(v).toLocaleString("en-US", { minimumFractionDigits: c.dp, maximumFractionDigits: c.dp })}`;
};
/** 단가가 통화 최소 단위로 떨어지지 않으면(예: 박스당 $10 ÷ 12 = 0.8333) 소수 4자리까지 보여 줘 단가 × 수량 = 금액이 맞게 */
export const is_cents = (v: number) => Math.abs(num(v) * 100 - Math.round(num(v) * 100)) < 1e-6;
const is_whole = (v: number, dp: number) => Math.abs(num(v) * 10 ** dp - Math.round(num(v) * 10 ** dp)) < 1e-6;
export const money_price = (v: number, cur: string = DEFAULT_CURRENCY) => {
  const c = currency_info(cur);
  return `${c.symbol} ${num(v).toLocaleString("en-US", { minimumFractionDigits: c.dp, maximumFractionDigits: is_whole(v, c.dp) ? c.dp : 4 })}`;
};
/** 줄 금액은 통화 최소 단위(센트, 원)로 반올림해 두고 합계는 반올림한 줄 금액을 더한다 (줄 금액 합 = Total, 엑셀은 ROUND 수식) */
/** 소수 곱셈 오차를 걷어낸 뒤 반올림한다 (25 × 2.3 = 57.49999… → 57이 아니라 57.5 → 58원, #20 후속 리뷰) */
export const round_to = (v: number, dp: number) => {
  const f = 10 ** dp;
  return Math.round(Number((num(v) * f).toPrecision(12))) / f;
};
export const line_amount = (qty: number, price: number, cur: string = DEFAULT_CURRENCY) => round_to(num(qty) * num(price), currency_info(cur).dp);
/** 합계도 같은 자리로 (부동소수 오차 제거) */
export const round_money = (v: number, cur: string = DEFAULT_CURRENCY) => line_amount(v, 1, cur);
const digits = (v: string | null | undefined) => String(v ?? "").replace(/\D/g, "");
/** 줄 중량도 소수 둘째 자리로 맞춰 두고 합계는 그 값을 더한다 (PL 줄 중량 합 = TOTAL) */
const kg2 = (v: number) => round_to(v, 2);

/** 서류에 쓰는 HS: 10단위가 있으면 10단위, 없으면 6단위 (숫자만) */
export const hs_of = (x: { hs6: string | null; hsk10: string | null }) => digits(x.hsk10) || digits(x.hs6);
export const hs_display = (v: string) => format_hs_code(v) ?? "";

// 단가는 이 탭에서 직접 넣거나 PI에서 가져온 값만 쓴다. 제품 관리 기본 단가는 읽지 않는다 (12/08: 제품 관리에서 단가 칸을 뺄 예정, PR #39 리뷰 5)

// ---------- 박스 나누기 (제품·부속물품 공통) ----------
/**
 * 개 수 → 가득 찬 박스 + 덜 찬 박스 1개와 중량 (1050개 · 입수 100 → 10박스 + 50개 든 1박스, 12/04 요청).
 * 덜 찬 박스 N.W = 박스 N.W × 개 수/입수. G.W는 개당 포장 포함 중량이 있으면 회사 계산 방식(개 수 × 개당 중량 + 빈 상자 무게,
 * 빈 상자 = 박스 G.W − 입수 × 개당 중량), 없으면 순중량 + (박스 G.W − 박스 N.W). 입수가 없으면 박스 0 (계산 불가)
 */
export type BoxSplit = { full: number; part: number; ctn: number; part_nw: number; part_gw: number; nw: number; gw: number; cbm: number };
export function split_boxes(pack: number, x: { units_per_ctn: number | null; ctn_net_kg: number | null; ctn_gross_kg: number | null; ctn_size_cm: SourceProduct["ctn_size_cm"]; unit_gross_g?: number | null }): BoxSplit {
  const upc = num(x.units_per_ctn);
  const full = upc > 0 ? Math.floor(pack / upc) : 0;
  const part = upc > 0 ? pack - full * upc : 0;
  return box_weights(full, part, x);
}
function box_weights(full: number, part: number, x: Parameters<typeof split_boxes>[1]): BoxSplit {
  const upc = num(x.units_per_ctn);
  const ctn = full + (part ? 1 : 0);
  const s = x.ctn_size_cm;
  const cbm = s?.l && s.w && s.h ? (s.l * s.w * s.h / 1e6) * ctn : 0;
  const box_nw = num(x.ctn_net_kg), box_gw = num(x.ctn_gross_kg);
  const part_nw = part ? kg2(box_nw * part / upc) : 0;
  const unit_g = num(x.unit_gross_g);
  const empty_box = unit_g > 0 && box_gw > 0 ? Math.max(0, box_gw - (upc * unit_g) / 1000) : null;
  const part_gw = part ? kg2(empty_box != null ? (part * unit_g) / 1000 + empty_box : part_nw + Math.max(0, box_gw - box_nw)) : 0;
  return { full, part, ctn, part_nw, part_gw, nw: kg2(kg2(full * box_nw) + part_nw), gw: kg2(kg2(full * box_gw) + part_gw), cbm };
}

// ---------- 제품 ----------
export type ProductLine = {
  p: SourceProduct; ctn: number; qty: number; price: number; amt: number; nw: number; gw: number; cbm: number; hs: string; desc: string;
  // 덜 찬 박스: full = 가득 찬 박스 수, part = 마지막 박스에 든 개 수(없으면 0). 중량은 박스 중량을 개 수 비율로 나누고 빈 박스 무게를 더한 값
  full: number; part: number; part_nw: number; part_gw: number;
  price_pending: boolean;   // 담당자가 단가를 안 넣음(PI 단가도 없음) → 금액을 정할 수 없음 (서류 저장 막음). 무상은 0을 직접 넣음
  pi_price_check: boolean;  // PI로 수량만 채우고 PI 단가는 반영하지 못함 → 단가 확인 전까지 저장 막음
};

/**
 * 저장 문서 이름 기본값 (12/11 요청): "날짜 - 국가 - 제품" 영어로. 예: "2026-12-11 - FRANCE - TOTTEOK GF, CUP-TOTTEOK" (국가는 서류와 같은 대문자 영문).
 * 날짜는 Invoice Date, 없으면 오늘. 제품은 수량이 있는 것만 영문 품명(없으면 한글), 셋 넘으면 "외 N"을 "+N"으로
 */
export function doc_title(doc: CiplDoc, country: CountryCode, lines: ProductLine[], today = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const date = /^\d{4}-\d{2}-\d{2}$/.test(doc.inv_date) ? doc.inv_date : `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
  const nation = country_info(country)?.en ?? country.toUpperCase();
  const names = lines.filter((l) => l.qty > 0 || l.ctn > 0).map((l) => l.p.name_en?.trim() || l.p.name_ko);
  const items = names.length > 3 ? `${names.slice(0, 3).join(", ")} +${names.length - 3}` : names.join(", ");
  // 12/11 요청: 국가 뒤에 바이어 회사명 (비어 있으면 생략)
  const buyer = doc.buyer?.company?.replace(/\s+/g, " ").trim() ?? "";
  return [date, nation, buyer, items].filter(Boolean).join(" - ");
}

export function product_desc(p: SourceProduct) {
  const name = p.name_en?.trim() || p.name_ko;
  const net = p.net_content ? ` ${p.net_content}${p.net_unit ?? "g"}` : "";
  return `${name}${net}`;
}

export function product_lines(products: SourceProduct[], doc: CiplDoc): ProductLine[] {
  const cur = doc_currency(doc);
  return products.map((p) => {
    const entry = doc.items[p.code];
    const upc = num(p.units_per_ctn);
    // 수량은 개 수(EA)가 기준: 박스 수 = 개 수 ÷ 입수, 나누어떨어지지 않으면 가득 찬 박스 + 덜 찬 박스 1개 (1050개 · 입수 100 → 10박스 + 50개 든 1박스, 12/04 요청)
    // 입수가 없으면 개 수만 쓰고 박스 수는 0(계산 불가 → 저장 막힘). 예전 저장값(박스 수만 있음)은 박스 × 입수
    const pack = entry?.pack != null ? Math.max(0, Math.round(num(entry.pack))) : null;
    // 덜 찬 박스 총중량 계산은 split_boxes 설명 (팩 포장재 무게까지 빈 상자로 보는 대안 방식은 조금 무겁게 나온다)
    const b = pack != null ? split_boxes(pack, p) : box_weights(num(entry?.ctn), 0, p);
    const price = num(entry?.price ?? 0);
    const qty = pack ?? b.ctn * upc;
    // 단가를 넣지 않았으면 0으로 찍지 않고 "단가 입력 필요" (무상이면 0을 직접 넣음)
    const price_pending = entry?.price == null;
    return {
      p, ctn: b.ctn, qty, price, amt: line_amount(qty, price, cur),
      nw: b.nw, gw: b.gw, cbm: b.cbm, hs: hs_of(p), desc: product_desc(p),
      full: b.full, part: b.part, part_nw: b.part_nw, part_gw: b.part_gw, price_pending, pi_price_check: !!entry?.pi_price_check,
    };
  });
}

// ---------- 팔레트 (12/11 요청) ----------
/**
 * 팔레트에 박스를 채운다: 수출 제품 표 순서대로 #1부터 이어서 채운다 (12/11 후속: 위 제품이 앞 번호, 아래 제품이 뒤 번호 — 표를 위에서 아래로 읽으면 번호가 이어짐).
 * 한 제품의 남은 박스가 든 팔레트에 다음 제품을 이어 담는다 (제품끼리 섞어도 됨). 제품마다 적재 수가 달라 박스 1개 = 팔레트의 1/적재 수 자리로 본다.
 * 덜 찬 박스(입수보다 적게 든 박스)는 그 제품의 마지막 박스로 보고, 그 박스가 든 칸의 개 수만 줄인다.
 * 부속물품 혼합 박스는 팔레트에 넣지 않는다 (미정). 적재 박스 수가 없는 제품은 건너뛰고 missing에 이름만 남긴다
 */
// item: 팔레트 1개에 든 그 제품의 박스·개 수 (입수 없으면 pack_each null)
export type PalletItem = { code: string; name: string; ctn_each: number; pack_each: number | null };
// from–to: 같은 구성의 팔레트 번호 범위. mixed: 여러 제품이 섞인 팔레트. partial: 자리가 남았거나 덜 찬 박스가 든 팔레트. fill: 적재율(0–1, 박스 자리 기준)
export type PalletGroup = { from: number; to: number; count: number; items: PalletItem[]; mixed: boolean; partial: boolean; fill: number };
export type PalletPlan = { groups: PalletGroup[]; total: number; missing: { name: string; why: string }[] };
const EPS = 1e-9;
export function pallet_plan(lines: ProductLine[]): PalletPlan {
  const missing: PalletPlan["missing"] = [];
  // 팔레트 1개씩 채운다
  type Pal = { items: PalletItem[]; space: number; cut: boolean };
  const pals: Pal[] = [];
  let cur: Pal | null = null;
  for (const l of lines) {
    if (l.ctn <= 0) continue;
    const per = num(l.p.pallet_ctn);
    if (!(per > 0)) { missing.push({ name: l.p.name_ko, why: "팔레트 적재 미등록" }); continue; }
    const upc = num(l.p.units_per_ctn);
    const short = upc > 0 && l.part > 0 ? upc - l.part : 0;   // 덜 찬 박스에서 모자란 개 수
    let left = l.ctn;
    while (left > 0) {
      const fit = cur ? Math.floor((cur.space + EPS) * per) : 0;
      if (!cur || fit <= 0) { cur = { items: [], space: 1, cut: false }; pals.push(cur); continue; }
      const take = Math.min(fit, left);
      left -= take;
      const cut = left === 0 ? short : 0;   // 마지막 묶음에 덜 찬 박스가 들어감
      if (cut) cur.cut = true;
      cur.items.push({ code: l.p.code, name: l.p.name_ko, ctn_each: take, pack_each: upc > 0 ? take * upc - cut : null });
      cur.space -= take / per;
    }
  }
  // 같은 제품 · 같은 박스 수로 꽉 찬 팔레트가 이어지면 한 묶음 (#1–#4)
  const groups: PalletGroup[] = [];
  pals.forEach((p, i) => {
    const partial = p.space > EPS || p.cut;
    const fill = Math.min(1, Math.max(0, 1 - p.space));
    const prev = groups.at(-1);
    const one = p.items.length === 1 ? p.items[0] : null;
    const same = prev && !prev.mixed && !prev.partial && !partial && one
      && prev.items[0].code === one.code && prev.items[0].ctn_each === one.ctn_each && prev.items[0].pack_each === one.pack_each;
    if (same) { prev.to = i + 1; prev.count++; return; }
    groups.push({ from: i + 1, to: i + 1, count: 1, items: p.items, mixed: p.items.length > 1, partial, fill });
  });
  return { groups, total: pals.length, missing };
}
/**
 * 팔레트 부피·무게 (12/11 요청: CI/PL 탭에서 팔레트 정보를 넣고 "팔레트로 선적"을 켜면 PL CBM을 팔레트 기준으로).
 * 크기 = 입력값, 비우면 제품 관리 팔레트 크기. 적재 높이 = 빈 팔레트 높이 + 그 팔레트에 든 제품별 (단 수 × 박스 높이).
 * 한 단 박스 수: 제품 관리 단 수가 있으면 올림(적재 수 ÷ 단 수), 없으면 팔레트 바닥에 박스를 가로·세로(90° 돌린 것 포함) 놓아 들어가는 수.
 * 섞인 팔레트는 제품마다 단을 따로 쌓는다고 보고 올림한다 (반 단이 남아도 한 단 높이).
 */
// stack: 적재 높이 설명 ("박스 30cm × 4단(28박스, 한 단 7박스)", 박스 크기별로 + 로 이음, PL 계산 설명용)
export type PalletGeo = { l: number; w: number; base_h: number; kg: number; groups: { h: number; cbm_each: number; stack: string }[] };
/**
 * 팔레트 크기·빈 팔레트 높이·무게: 제품 관리 값(팔레트 적재가 등록된 첫 제품).
 * 12/13 담당자 결정: 제품 관리에서 팔레트 값을 등록하므로 CI/PL 팔레트 칸을 없앴다. 예전 저장본에 남은 송장별 값(doc.pallet.l·w·h·kg)은
 * 화면에서 고칠 수 없어 읽지 않는다(보이지 않는 값이 서류에 찍히지 않게).
 * from: 제품 관리 값을 쓴 항목, differ: 팔레트에 실리는 제품끼리 제품 관리 값이 다른 항목 (12/11)
 */
export type PalletKey = "l" | "w" | "h" | "kg";
export const PALLET_KEY_NAME: Record<PalletKey, string> = { l: "가로", w: "세로", h: "빈 팔레트 높이", kg: "팔레트 1개 무게" };
export function pallet_size_of(_doc: CiplDoc, lines: ProductLine[]): Record<PalletKey, number | null> & { from: PalletKey[]; differ: PalletKey[] } {
  const ps = lines.filter((l) => (l.qty > 0 || l.ctn > 0) && l.p.pallet_ctn).map((l) => l.p);
  const all = ps.length ? ps : lines.map((l) => l.p);
  const sized = all.filter((p) => p.pallet_size_cm?.l && p.pallet_size_cm.w);
  const of: Record<PalletKey, (p: SourceProduct) => number | null | undefined> = {
    l: (p) => p.pallet_size_cm?.l, w: (p) => p.pallet_size_cm?.w, h: (p) => p.pallet_h_cm, kg: (p) => p.pallet_kg };
  const out = { l: null, w: null, h: null, kg: null, from: [] as PalletKey[], differ: [] as PalletKey[] } as Record<PalletKey, number | null> & { from: PalletKey[]; differ: PalletKey[] };
  for (const k of ["l", "w", "h", "kg"] as const) {
    // 가로·세로는 둘 다 있는 제품에서 같이 가져온다
    const vals = (k === "l" || k === "w" ? sized : all).map(of[k]).filter((v): v is number => v != null && v > 0);
    if (!vals.length) continue;
    out[k] = vals[0];
    out.from.push(k);
    if (vals.some((v) => v !== vals[0])) out.differ.push(k);
  }
  return out;
}
/**
 * 팔레트에 싣는 제품(수량 있음·팔레트 적재 등록)의 제품 관리 팔레트 값 비교 (PR #64 3차 ④).
 * differ: 같은 항목이 제품마다 다름 → 어떤 값을 쓰느냐(제품 순서)에 따라 총중량·CBM이 달라지므로 저장을 막는다 (예: X 20kg · Y 30kg → 326.40kg / 346.40kg).
 * missing: 일부 제품만 등록 → 등록된 값(하나뿐이라 순서와 무관)을 쓰고 알린다
 */
export function pallet_value_gaps(lines: ProductLine[]): { differ: string[]; missing: string[] } {
  const ps = lines.filter((l) => (l.qty > 0 || l.ctn > 0) && l.p.pallet_ctn).map((l) => l.p);
  const of: Record<PalletKey, (p: SourceProduct) => number | null | undefined> = {
    l: (p) => p.pallet_size_cm?.l, w: (p) => p.pallet_size_cm?.w, h: (p) => p.pallet_h_cm, kg: (p) => p.pallet_kg };
  const unit: Record<PalletKey, string> = { l: "cm", w: "cm", h: "cm", kg: "kg" };
  const differ: string[] = [], missing: string[] = [];
  const label = (k: PalletKey) => (k === "l" || k === "w" ? `팔레트 ${PALLET_KEY_NAME[k]}` : PALLET_KEY_NAME[k]);
  for (const k of ["l", "w", "h", "kg"] as const) {
    const have = ps.filter((p) => num(of[k](p)) > 0);
    if (!have.length) continue;
    const vals = [...new Set(have.map((p) => num(of[k](p))))];
    if (vals.length > 1) differ.push(`${label(k)}가 제품마다 다름 (${have.map((p) => `${p.name_ko} ${num(of[k](p))}${unit[k]}`).join(", ")}) — 제품 관리에서 실제 쓰는 팔레트 값으로 맞추기`);
    const none = ps.filter((p) => !(num(of[k](p)) > 0));
    if (none.length) missing.push(`${label(k)}: ${none.map((p) => p.name_ko).join(", ")}에 제품 관리 값이 없어 ${have[0].name_ko} 값 ${vals[0]}${unit[k]}을(를) 씀`);
  }
  return { differ, missing };
}
export function pallet_geometry(doc: CiplDoc, lines: ProductLine[], plan: PalletPlan): { geo: PalletGeo | null; missing: string[] } {
  const pal = doc.pallet, missing: string[] = [];
  if (!pal?.on || !plan.total) return { geo: null, missing };
  const { l: L, w: W, h: H, kg: KG } = pallet_size_of(doc, lines);
  const need = ([["팔레트 가로", L], ["팔레트 세로", W], ["빈 팔레트 높이", H], ["팔레트 1개 무게", KG]] as const).filter(([, v]) => !(num(v) > 0)).map(([n]) => n);
  if (need.length) missing.push(`팔레트 정보 미입력: ${need.join(", ")} (제품 관리 › 수출 · 물류 › 팔레트)`);
  // 가로·세로만 있으면 Dimension·CBM은 바로 팔레트 기준으로 보인다 (12/11 요청: 체크하면 바로 팔레트 크기). 높이·무게가 비면 저장은 막힘
  if (!(num(L) > 0 && num(W) > 0)) return { geo: null, missing };
  const by = new Map(lines.map((x) => [x.p.code, x.p]));
  const bad = new Set<string>();
  const per_layer = (p: SourceProduct) => {
    const layers = num(p.pallet_layers), per = num(p.pallet_ctn);
    if (layers > 0 && per > 0) return Math.ceil(per / layers);
    const bl = num(p.ctn_size_cm?.l), bw = num(p.ctn_size_cm?.w);
    if (!(bl > 0 && bw > 0)) return 0;
    return Math.max(Math.floor(L! / bl) * Math.floor(W! / bw), Math.floor(L! / bw) * Math.floor(W! / bl));
  };
  const groups = plan.groups.map((g) => {
    let h = num(H);
    // 박스 크기(가로×세로×높이)가 같은 품목은 한 층에 섞어 쌓을 수 있어 박스 수를 합쳐 층수를 센다 (12/11 검토: 9+1+18=28박스면 7박스×4단)
    const stacks = new Map<string, { bh: number; n: number; ctn: number }>();
    for (const it of g.items) {
      const p = by.get(it.code);
      const bh = num(p?.ctn_size_cm?.h), n = p ? per_layer(p) : 0;
      if (!p || !(bh > 0) || !(n > 0)) { bad.add(it.name); continue; }
      const key = [num(p.ctn_size_cm?.l), num(p.ctn_size_cm?.w), bh].sort((a, b) => a - b).join("x");
      const st = stacks.get(key);
      if (st) { st.ctn += it.ctn_each; st.n = Math.min(st.n, n); } else stacks.set(key, { bh, n, ctn: it.ctn_each });
    }
    const parts: string[] = [];
    for (const st of stacks.values()) {
      const layers = Math.ceil(st.ctn / st.n);
      h += layers * st.bh;
      parts.push(`박스 ${st.bh}cm × ${layers}단(${st.ctn}박스, 한 단 ${st.n}박스)`);
    }
    h = round_to(h, 1);
    return { h, cbm_each: (L! * W! * h) / 1e6, stack: parts.join(" + ") };
  });
  if (bad.size) return { geo: null, missing: [...missing, `팔레트 적재 높이 계산 불가: ${[...bad].join(", ")} (제품 관리 박스 크기 미등록이거나 박스가 팔레트보다 큼)`] };
  return { geo: { l: L!, w: W!, base_h: num(H), kg: num(KG), groups }, missing };
}
/** 그 제품이 들어간 팔레트 번호 (예: [1, 2, 5]) */
export const pallet_nos = (plan: PalletPlan, code: string) =>
  plan.groups.filter((g) => g.items.some((i) => i.code === code)).flatMap((g) => Array.from({ length: g.count }, (_, k) => g.from + k));
/** 번호 목록을 짧게: [1,2,3,5] → "#1–#3, #5" */
export function pallet_range_text(nos: number[]): string {
  const out: string[] = [];
  for (let i = 0; i < nos.length; ) {
    let j = i;
    while (j + 1 < nos.length && nos[j + 1] === nos[j] + 1) j++;
    out.push(i === j ? `#${nos[i]}` : `#${nos[i]}–#${nos[j]}`);
    i = j + 1;
  }
  return out.join(", ");
}

// ---------- 부속물품 · 박스 ----------
export const accessory_label = (a: SourceAccessory) => (a.option_name ? `${a.name_ko} · ${a.option_name}` : a.name_ko);

export function accessory_entry(doc: CiplDoc, a: SourceAccessory): AccessoryEntry {
  return doc.accessories[a.option_id] ?? { qty: 0, price: null };
}

/**
 * 부속물품 박스 (12/12 요청): 박스는 모두 45×30×30cm. 부속물품 표 한 줄 = "CTN No.(박스 번호) · 물품 · 그 박스(들)에 든 개 수".
 * 같은 번호를 여러 줄에 쓰면 그 박스에 섞어 담은 것(혼합 박스). 물품별 수량(CI)은 줄 수량의 합.
 * CTN No.는 "13", "1-12", "1, 3, 5-7"처럼. 총 박스 수 = 서로 다른 박스 번호 개수.
 * 빈 박스 무게는 1.2kg (12/13 담당자 결정). 물품 G.W는 내용물 무게만이고, PL에서 박스 칸이 있는 줄(그 박스 묶음의 첫 줄)의 G.W에 1.2kg × 박스 수를 더한다
 */
export const ACC_BOX_CM = { l: 45, w: 30, h: 30 } as const;
export const ACC_BOX_DIM = `${ACC_BOX_CM.l}×${ACC_BOX_CM.w}×${ACC_BOX_CM.h}`;
export const ACC_BOX_KG = 1.2;
export const acc_box_tare = (boxes: number) => kg2(ACC_BOX_KG * num(boxes));
export const acc_box_cbm = (boxes: number) => round_to((ACC_BOX_CM.l * ACC_BOX_CM.w * ACC_BOX_CM.h / 1e6) * num(boxes), 3);
const CTN_NO_MAX = 9999;

/** CTN No. 글자 → 박스 번호 목록 (오름차순, 중복 없음). 빈 값 []. 형식이 틀리면 null */
export function parse_ctn_no(v: string): number[] | null {
  const t = String(v ?? "").trim();
  if (!t) return [];
  const out = new Set<number>();
  for (const part of t.split(/\s*,\s*/)) {
    const m = part.match(/^(\d{1,4})(?:\s*[-~–—]\s*(\d{1,4}))?$/);
    if (!m) return null;
    const from = Number(m[1]), to = m[2] ? Number(m[2]) : from;
    if (from < 1 || to < from || to > CTN_NO_MAX) return null;
    for (let n = from; n <= to; n++) out.add(n);
  }
  return [...out].sort((x, y) => x - y);
}
/** 박스 번호 목록 → "1-12, 15" */
export function ctn_no_text(nos: number[]): string {
  const out: string[] = [];
  for (let i = 0; i < nos.length; i++) {
    let j = i;
    while (j + 1 < nos.length && nos[j + 1] === nos[j] + 1) j++;
    out.push(i === j ? `${nos[i]}` : `${nos[i]}-${nos[j]}`);
    i = j;
  }
  return out.join(", ");
}

/**
 * 부속물품 표를 고친 줄 목록(edited, 지금 목록에 있는 물품만)을 저장할 값으로. 지금 목록에 없는 물품(제품 관리에서 수출 선택 해제 등)의
 * 예전 저장 줄(prev)은 지우지 않고 뒤에 붙인다. 다시 선택하면 박스 번호·박스별 수량이 그대로 돌아온다 (PR #64 재검토 ②)
 */
export function acc_cartons_keep_hidden(edited: AccCarton[], prev: AccCarton[] | undefined, shown: Iterable<string>): AccCarton[] {
  const ids = new Set(shown);
  return [...edited, ...(prev ?? []).filter((r) => !ids.has(r.id))];
}

/**
 * 지금 목록에 없는 물품(수출 선택 해제 등)의 저장 줄이 쓰는 박스 번호 (PR #64 재재검토 ①).
 * 새 박스 번호를 정할 때 이 번호를 피한다. 피하지 않으면 그 물품을 다시 선택할 때 다른 물품과 한 박스로 합쳐져 박스 수·빈 박스 무게가 줄어든다
 */
export function acc_hidden_case_nos(doc: CiplDoc, shown: Iterable<string>): number[] {
  const ids = new Set(shown);
  const out = new Set<number>();
  for (const r of (doc.acc_cartons ?? []) as AccCarton[]) {
    if (ids.has(r.id) || !(num(r.qty) > 0 || String(r.ctn ?? "").trim())) continue;
    for (const n of parse_ctn_no(r.ctn) ?? []) out.add(n);
  }
  return [...out].sort((x, y) => x - y);
}

/** 부속물품 표 줄. virtual: 저장된 줄이 없는 물품에 보여 주는 빈 줄 (물품 수량 그대로, CTN No. 비움) */
export type AccCartonRow = { key: string; id: string; ctn: string; nos: number[] | null; qty: number; virtual: boolean };
export function acc_carton_rows(accessories: SourceAccessory[], doc: CiplDoc): AccCartonRow[] {
  const ids = new Set(accessories.map((a) => a.option_id));
  const saved = ((doc.acc_cartons ?? []) as AccCarton[]).filter((r) => ids.has(r.id));
  // 수량은 저장값 그대로 (PR #64 3차 ⑥: 소수·음수를 말없이 반올림하지 않고 저장 막힘으로 알린다)
  const rows: AccCartonRow[] = saved.map((r, i) => ({ key: `r${i}`, id: r.id, ctn: r.ctn, nos: parse_ctn_no(r.ctn), qty: num(r.qty), virtual: false }));
  for (const a of accessories) {
    if (!saved.some((r) => r.id === a.option_id)) rows.push({ key: `v_${a.option_id}`, id: a.option_id, ctn: "", nos: [], qty: num(accessory_entry(doc, a).qty), virtual: true });
  }
  return rows;
}
/**
 * 부속물품 입력 화면의 박스 묶음 (12/13 요청: 박스를 먼저 두고 그 안에 물품을 넣는 방식).
 * 같은 CTN No.의 줄이 한 박스. 번호도 수량도 없는 줄(저장 안 된 빈 줄, 예전 화면이 저장한 빈 줄)은 어느 박스에도 넣지 않은 물품으로 보고 빼며,
 * 예전 저장본의 번호 없는 줄(수량 있음)은 번호 빈 박스로 묶는다. empty: 화면에서 막 추가해 아직 물품이 없는 박스 번호.
 * 박스가 하나도 없으면 1번 박스 하나를 기본으로 둔다
 */
export type AccBoxGroup = { key: string; ctn: string; nos: number[] | null; items: { r: AccCartonRow; i: number }[] };
export function acc_box_groups(rows: AccCartonRow[], empty: string[] = [], first_no = 1): AccBoxGroup[] {
  const map = new Map<string, AccBoxGroup>();
  rows.forEach((r, i) => {
    if (!r.qty && r.nos != null && !r.nos.length) return;
    const key = r.nos == null ? `?${r.ctn}` : r.nos.length ? ctn_no_text(r.nos) : "";
    const g = map.get(key) ?? { key, ctn: r.nos?.length ? key : r.ctn, nos: r.nos, items: [] };
    g.items.push({ r, i });
    map.set(key, g);
  });
  for (const e of empty) {
    const nos = parse_ctn_no(e);
    if (!nos?.length) continue;
    const key = ctn_no_text(nos);
    if (!map.has(key)) map.set(key, { key, ctn: key, nos, items: [] });
  }
  const first = (g: AccBoxGroup) => (g.nos?.length ? g.nos[0] : Infinity);
  const out = [...map.values()].sort((a, b) => first(a) - first(b) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  // 기본 박스 번호도 새 박스와 같은 규칙 (PR #64 3차 ②: 해제한 물품이 1번을 쓰면 2번부터, first_no = acc_next_case_no([], 해제한 물품 번호))
  const k = String(first_no);
  return out.length ? out : [{ key: k, ctn: k, nos: [first_no], items: [] }];
}
/**
 * 같은 물품이 같은 박스 번호로 두 줄 이상이면 한 줄로 합친다 (수량 합, 처음 줄 자리). PR #64 3차 후속: 박스 번호를 같게 바꾸면 중복 줄이 남던 것.
 * 번호 형식이 맞으면 "1-2"와 "1, 2"처럼 같은 박스 목록도 같은 번호로 본다
 */
export function acc_merge_same_box(list: AccCarton[]): AccCarton[] {
  const out: AccCarton[] = [];
  const at = new Map<string, number>();
  for (const r of list) {
    const nos = parse_ctn_no(r.ctn);
    const k = `${r.id}\u0000${nos?.length ? ctn_no_text(nos) : r.ctn.trim()}`;
    const i = at.get(k);
    if (i == null || !r.ctn.trim()) { at.set(k, out.length); out.push({ ...r }); continue; }
    out[i] = { ...out[i], qty: num(out[i].qty) + num(r.qty) };
  }
  return out;
}
/** Case No. 최댓값 (이보다 큰 새 박스는 만들 수 없음) */
export const CASE_NO_MAX = CTN_NO_MAX;
/**
 * 수출신고서 란별 포장개수에 쓸 부속물품별 박스 수 (PR #64 3차 ③). 박스(같은 Case No. 묶음, 수량 있는 줄만)마다 한 물품에 그 박스 수를 매긴다.
 * 한 물품만 든 박스는 그 물품. 섞어 담은 박스는 그 박스 안 순중량(개당 순중량 × 개 수)이 가장 큰 물품, 같으면 HS Code, 옵션 ID 순.
 * 목록 순서와 관계없이 같은 결과이고, 합은 전체 박스 수(acc_box_total)와 같다
 */
export function acc_box_owner_counts(accessories: SourceAccessory[], rows: AccCartonRow[]): Map<string, number> {
  const by_id = new Map(accessories.map((a) => [a.option_id, a]));
  const groups = new Map<string, { n: number; grams: Map<string, number> }>();
  for (const r of rows) {
    if (!(r.qty > 0) || !r.nos?.length) continue;
    const key = ctn_no_text(r.nos);
    const g = groups.get(key) ?? { n: r.nos.length, grams: new Map<string, number>() };
    g.grams.set(r.id, (g.grams.get(r.id) ?? 0) + Math.round(num(by_id.get(r.id)?.unit_net_g) * r.qty * 1000));   // mg 정수 (더하는 순서와 무관)
    groups.set(key, g);
  }
  const out = new Map<string, number>();
  for (const g of groups.values()) {
    const owner = [...g.grams.entries()].sort(([ia, ga], [ib, gb]) => gb - ga
      || hs_of_id(by_id.get(ia)).localeCompare(hs_of_id(by_id.get(ib))) || (ia < ib ? -1 : ia > ib ? 1 : 0))[0][0];
    out.set(owner, (out.get(owner) ?? 0) + g.n);
  }
  return out;
}
const hs_of_id = (a: SourceAccessory | undefined) => (a ? hs_of(a) : "");

/**
 * 부속물품 박스 번호 검사 (PR #64 3차 ①): 수량 있는 줄의 Case No.가 비었거나 형식이 틀리면(문자·역순·0·9999 초과),
 * 서로 다른 번호 묶음에 같은 번호가 겹치면(A "1-2" · B "2-3": 실제 3박스인데 PL은 4박스, 업로드 양식은 3박스),
 * 수량이 0 이상 정수가 아니면 출력을 막는다. legacy: 예전 저장본의 혼합 박스 수 (박스 번호 없이 저장된 송장)
 */
export function acc_box_problems(accessories: SourceAccessory[], doc: CiplDoc): string[] {
  const rows = acc_carton_rows(accessories, doc);
  const name = (id: string) => { const a = accessories.find((x) => x.option_id === id); return a ? accessory_label(a) : id; };
  const out: string[] = [];
  const legacy = num(doc.acc_boxes_legacy);
  for (const r of rows) {
    const n = `부속물품 "${name(r.id)}"`;
    if (!Number.isFinite(r.qty) || r.qty < 0 || !Number.isInteger(r.qty)) { out.push(`${n}: 수량 ${r.qty}은(는) 0 이상 정수만 (Case No. ${r.ctn || "빈칸"})`); continue; }
    if (!(r.qty > 0)) continue;
    if (r.nos == null) out.push(`${n}: Case No. "${r.ctn}" 형식 오류 (예: 13, 1-12, 1, 3 · 번호는 1~${CTN_NO_MAX}, 앞 번호 ≤ 뒤 번호)`);
    else if (!r.nos.length) out.push(`${n}: Case No. 미입력 (${r.qty}개를 담은 박스 번호를 넣어야 PL 박스 수·빈 박스 무게가 계산됨${legacy > 0 ? `. 예전 저장본 박스 수 ${legacy}개: 박스마다 번호를 다시 배정` : ""})`);
  }
  // 박스 묶음(같은 Case No.)의 물품 수량 합이 박스 수보다 적으면 빈 박스가 생긴다 → 박스 수·빈 박스 무게·부피가 실제보다 큼 (PR #64 4차 ④: 1-3번에 3개 → 1개로 줄였을 때)
  const per = new Map<string, { n: number; q: number }>();
  for (const r of rows) {
    if (!(r.qty > 0) || !r.nos?.length) continue;
    const k = ctn_no_text(r.nos);
    const g = per.get(k) ?? { n: r.nos.length, q: 0 };
    g.q += r.qty;
    per.set(k, g);
  }
  for (const [k, g] of per) if (g.q < g.n) out.push(`부속물품 Case No. ${k}: ${g.n}박스인데 든 물품이 모두 ${g.q}개 (빈 박스가 생김) — 박스 번호나 수량 확인`);
  const ov = acc_ctn_overlaps(rows);
  if (ov.length) out.push(`부속물품 Case No. ${ctn_no_text(ov)}이(가) 서로 다른 박스 묶음에 겹침 (박스마다 다른 번호로, 예: "1-2"와 "2-3" → "1-2"와 "3")`);
  return out;
}

/** 새 박스 번호: 화면의 박스(빈 박스 포함)와 지금 목록에 없는 물품(hidden, acc_hidden_case_nos)이 쓰는 번호 중 가장 큰 것 다음 (PR #64 재재검토 ①) */
export function acc_next_case_no(groups: AccBoxGroup[], hidden: number[]): number {
  const all = [...groups.flatMap((g) => g.nos ?? []), ...hidden];
  return all.length ? Math.max(...all) + 1 : 1;
}
/** 서로 다른 박스 번호 수 (수량 있는 줄만) */
export const acc_box_total = (rows: AccCartonRow[]) => new Set(rows.filter((r) => r.qty > 0).flatMap((r) => r.nos ?? [])).size;
/** 같은 박스 번호가 서로 다른 번호 묶음에 함께 들어간 곳 (예: "1-12"와 "12-13"). PL에서 박스 칸을 합칠 수 없어 고쳐야 함 */
export function acc_ctn_overlaps(rows: AccCartonRow[]): number[] {
  const owner = new Map<number, string>(), bad = new Set<number>();
  for (const r of rows) {
    if (!r.nos?.length || !r.qty) continue;
    const key = ctn_no_text(r.nos);
    for (const n of r.nos) { const o = owner.get(n); if (o != null && o !== key) bad.add(n); else owner.set(n, key); }
  }
  return [...bad].sort((x, y) => x - y);
}

/**
 * 물품 합계(kg, 소수 둘째 자리)를 줄 수량 비율로 나눈다 (PR #64 재검토 ①).
 * 줄마다 따로 반올림하면 합이 물품 합계와 달라진다(14g × 1개씩 3박스: 0.01 × 3 = 0.03 ≠ 0.04).
 * 누적 수량까지의 몫을 반올림하고 앞 줄과의 차이를 그 줄 값으로 써서, 줄 값의 합이 항상 물품 합계와 같고 각 줄은 실제 값과 0.01kg 안에서 다르다
 */
export function split_kg(total: number, qtys: number[]): number[] {
  return split_round(total, qtys, 2);
}
/**
 * 실제 값(0.01kg 단위 실수, 예: 4g → 0.4)들을 0.01kg 단위 정수로 나눈다: 합계 = 실제 합의 반올림, 각 값은 내림 + 나머지가 큰 순서로 1씩 (최대 나머지 방식).
 * 나머지가 같으면 ids 순(사전순)이라 목록 순서와 관계없이 같은 결과 (PR #64 4차 ③). 결과는 kg
 */
export function alloc_cents(exact: number[], ids: string[]): number[] {
  // 0.01kg를 10000으로 나눈 정수 단위(1mg)로 바꿔 더한다. 소수 kg를 그대로 더하면 순서에 따라 1.1 + 1.2 + 8.2 = 10.5, 8.2 + 1.2 + 1.1 = 10.4999…가 되어
  // 합계 반올림이 0.11 / 0.10으로 갈린다 (PR #64 5차 ①). 정수 합은 순서와 무관하고, 마지막에 한 번만 반올림한다
  const U = 10000;
  const mg = exact.map((v) => Math.max(0, Math.round(num(v) * U)));
  const total = Math.floor((mg.reduce((a, v) => a + v, 0) + U / 2) / U);
  const base = mg.map((v) => Math.floor(v / U));
  let left = total - base.reduce((a, v) => a + v, 0);
  const order = mg.map((_, i) => i).sort((x, y) => (mg[y] % U) - (mg[x] % U) || (ids[x] < ids[y] ? -1 : ids[x] > ids[y] ? 1 : 0));
  for (const i of order) { if (left <= 0) break; if (mg[i] > 0) { base[i]++; left--; } }
  return base.map((c) => c / 100);
}
/** split_kg와 같은 방식으로 소수 dp 자리까지 나눈다 (부피는 셋째 자리, PR #64 재재검토 ②) */
export function split_round(total: number, weights: number[], dp: number): number[] {
  const unit = 10 ** dp;
  const all = weights.reduce((a, q) => a + num(q), 0);
  const units = Math.round(num(total) * unit);
  let cum = 0, prev = 0;
  return weights.map((q) => {
    cum += num(q);
    const now = all ? Math.round((units * cum) / all) : 0;
    const v = (now - prev) / unit;
    prev = now;
    return v;
  });
}
/**
 * 부속물품 표 줄(CTN No.별)의 N.W·G.W (kg). 물품마다 그 물품 줄들에 split_kg로 나눈다.
 * 줄 순서는 저장 순서(acc_carton_rows)라 PL·부속물품 표가 같은 값을 쓴다. 키는 AccCartonRow.key
 */
export function acc_row_kg(acc: AccessoryLine[], rows: AccCartonRow[], cur: string = DEFAULT_CURRENCY): Map<string, { nw: number; gw: number; amt: number }> {
  const out = new Map<string, { nw: number; gw: number; amt: number }>();
  const dp = currency_info(cur).dp;
  for (const l of acc) {
    const mine = rows.filter((r) => r.id === l.a.option_id);
    const q = mine.map((r) => r.qty);
    // 금액도 물품 금액(CI 한 줄)을 박스 줄에 나눈다 (PR #64 3차 ⑧: $0.005 × 1개씩 3박스가 줄마다 $0.01인데 TOTAL $0.02)
    const nw = split_kg(l.nw, q), gw = split_kg(l.gw, q), amt = split_round(l.amt, q, dp);
    mine.forEach((r, i) => out.set(r.key, { nw: nw[i], gw: gw[i], amt: amt[i] }));
  }
  return out;
}

/**
 * 부속물품 줄 계산 설명 (12/11 요청, PL 미리보기에서 칸을 누르면). boxes: 박스 수(그 줄이 박스 칸을 가질 때만). w: 그 줄에 적는 N.W·G.W (없으면 물품 합계).
 * cbm: 그 줄에 적는 부피와 부속물품 전체 부피 (전체에 맞춰 나눈 값이 그 줄만 계산한 값과 다를 때 까닭을 붙인다)
 */
function acc_how(l: AccessoryLine, boxes: number, qty = l.qty, w: { nw: number; gw: number } = l, cbm?: { shown: number; total: number }): PlHow {
  const unit_g = num(l.a.unit_net_g);
  const one = round_to(ACC_BOX_CM.l * ACC_BOX_CM.w * ACC_BOX_CM.h / 1e6, 4);
  const exact = (unit_g * qty) / 1000;
  // 박스 칸이 있는 줄이면 빈 박스 무게를 더한다 (12/13)
  const tare = boxes ? ` + 빈 박스 ${ACC_BOX_KG}kg × ${boxes}박스 = ${kg2(w.gw + acc_box_tare(boxes)).toFixed(2)}kg` : "";
  // 박스별로 나눈 값이 그 줄만 반올림한 값과 다르면 까닭을 붙인다 (줄 합 = 물품 합계)
  const fit = kg2(exact) !== w.nw ? ` → ${w.nw.toFixed(2)}kg (박스 줄 합이 물품 합계 ${l.nw.toFixed(2)}kg와 같도록 반올림)` : "";
  return {
    ...(boxes ? { dim: `부속물품 박스 규격 ${ACC_BOX_DIM}cm`, cbm: `${ACC_BOX_DIM}cm = ${one} CBM/박스 × ${boxes}박스 = ${cbm && cbm.shown !== acc_box_cbm(boxes) ? `${round_to(one * boxes, 4)} → ${cbm.shown.toFixed(3)} CBM (박스 줄 합이 부속물품 전체 ${cbm.total.toFixed(3)} CBM과 같도록 반올림)` : `${acc_box_cbm(boxes).toFixed(3)} CBM`}` } : {}),
    // 2026-12-13: N.W = 개당 순중량 × 수량. 물품 G.W = N.W(내용물), 빈 박스 무게는 박스 칸이 있는 줄에 더한다
    nw: `개당 순중량 ${unit_g}g × ${qty}개 = ${fit ? `${round_to(exact, 3)}kg${fit}` : `${kg2(exact).toFixed(2)}kg`}`,
    gw: `순중량과 같음 ${w.gw.toFixed(2)}kg` + tare,
  };
}

/**
 * 부속물품 줄 (물품별, CI 순서): 수량(PCS)·단가와 품목별 중량.
 * 2026-12-13(제품 관리가 부속물품 입수·CTN 중량을 없애고 개당 순중량만 받기로 함 · 담당자 결정):
 *   N.W = 개당 순중량(g) × 수량. 물품 G.W = N.W(부속물품은 개별 포장 무게를 받지 않음).
 *   포장 무게는 지금처럼 빈 박스 1.2kg × 박스 수를 PL 박스 칸이 있는 줄의 G.W에 더해 반영한다(서류에서 직접 입력하지 않음).
 *   개당 순중량이 없으면 N.W·G.W는 0이고 누락 목록·저장 막힘으로 알린다.
 * 수량은 부속물품 표 줄(CTN No.별) 합 (12/12). ctn·cbm은 부속물품 전체 박스 수·부피를 수량 있는 첫 줄에만 둔다 (합계와 신고 탭 박스 수가 맞게)
 */
export type AccessoryLine = {
  a: SourceAccessory; entry: AccessoryEntry; en: string; hs: string; qty: number; price: number; amt: number;
  nw: number; gw: number; ctn: number; cbm: number;
  price_pending: boolean;   // 단가를 안 넣음 (제품 관리 단가는 쓰지 않음, 12/07). 무상(F.O.C)은 0을 직접 넣었을 때만
};

export function accessory_lines(accessories: SourceAccessory[], doc: CiplDoc): AccessoryLine[] {
  const cur = doc_currency(doc);
  const rows = acc_carton_rows(accessories, doc);
  const boxes = acc_box_total(rows);
  // 박스 수·부피는 박스마다 한 물품에 매긴다 (신고서 란별 포장개수, PR #64 3차 ③). 부피는 전체를 먼저 정하고 박스 수 비율로 나눔
  const owners = acc_box_owner_counts(accessories, rows);
  const own = accessories.map((a) => owners.get(a.option_id) ?? 0);
  const cbm = split_round(acc_box_cbm(boxes), own, 3);
  // N.W는 부속물품 전체 실제 무게(g 합)를 먼저 정하고 물품에 나눈다 (PR #64 3차 ⑧: 4g 물품 10종이 0.00 × 10 = 0kg으로 나가던 것 → 합 0.04kg).
  // 나누는 방식은 목록 순서와 무관한 최대 나머지 방식 (PR #64 4차 ③: 누적 반올림은 4g·12g 순서에 따라 0·0.02 / 0.01·0.01로 달라짐)
  const qtys = accessories.map((a) => rows.filter((r) => r.id === a.option_id).reduce((x, r) => x + r.qty, 0));
  const nws = alloc_cents(accessories.map((a, i) => (num(a.unit_net_g) > 0 && qtys[i] > 0 ? num(a.unit_net_g) * qtys[i] / 10 : 0)), accessories.map((a) => a.option_id));
  return accessories.map((a, i) => {
    const entry = accessory_entry(doc, a);
    const qty = qtys[i];
    const price = num(entry.price ?? 0);
    const nw = nws[i];
    return {
      a, entry, en: a.name_en?.trim() ?? "", hs: hs_of(a), qty, price, amt: line_amount(qty, price, cur),
      nw, gw: nw, ctn: own[i], cbm: cbm[i],
      price_pending: entry.price == null,
    };
  });
}

// ---------- 바이어 검사 ----------
/** 전화번호 → 형식 맞음 여부와 서류용 국제 형식. 다른 나라 번호(+국가번호)는 그대로 둔다 */
export function phone_info(raw: string, country: CountryCode): { ok: boolean; intl: string } {
  const v = raw.trim();
  if (!v) return { ok: false, intl: "" };
  let d = digits(v);
  // 00으로 시작하는 국제전화: 국가번호가 수출국과 다르면 "+국가번호 …"로 그대로 쓴다 (#39 3차 리뷰: 0044를 국내 번호로 보던 문제)
  const own_cc = country === "sg" ? "65" : country === "fr" ? "33" : address_format(country).calling_code.replace("+", "");
  if (!v.startsWith("+") && d.startsWith("00") && !(own_cc && d.startsWith("00" + own_cc))) {
    const rest = d.slice(2);
    return { ok: rest.length >= 8 && rest.length <= 15, intl: v.replace(/^00[\s.-]*/, "+") };
  }
  // 싱가포르·프랑스 외 나라: 자릿수 규칙을 따지지 않고 숫자 6~15자리만 본다. 서류에는 "+국가번호 번호" (12/08)
  if (country !== "sg" && country !== "fr") {
    const cc = own_cc;
    if (v.startsWith("+") || (cc && d.startsWith("00" + cc))) {
      if (!v.startsWith("+")) d = d.slice(2);
      // 00 + 수출국 국가번호는 국내 번호와 같은 모양으로 ("0081 3 1234 5678" → "+81 312345678")
      return { ok: d.length >= 8 && d.length <= 15, intl: v.startsWith("+") ? v : `+${cc} ${d.slice(cc.length)}` };
    }
    const local = d.replace(/^0/, "");
    return local.length >= 6 && local.length <= 15 ? { ok: true, intl: `+${cc} ${local}` } : { ok: false, intl: v };
  }
  const cc = country === "sg" ? "65" : "33";
  if (v.startsWith("+") && !d.startsWith(cc)) return { ok: d.length >= 8 && d.length <= 15, intl: v };
  if (d.startsWith("00" + cc)) d = d.slice(4);
  else if ((v.startsWith("+") || d.length > 9 + (country === "fr" ? 1 : 0)) && d.startsWith(cc)) d = d.slice(2);
  if (country === "sg") {
    return /^[3689]\d{7}$/.test(d) ? { ok: true, intl: `+65 ${d.slice(0, 4)} ${d.slice(4)}` } : { ok: false, intl: v };
  }
  d = d.replace(/^0/, "");
  return /^[1-9]\d{8}$/.test(d)
    ? { ok: true, intl: `+33 ${d[0]} ${d.slice(1, 3)} ${d.slice(3, 5)} ${d.slice(5, 7)} ${d.slice(7)}` }
    : { ok: false, intl: v };
}

// 12/07 요청: 필수는 Address(한 줄)이고 주소 분리(Address 1·2·도시·우편번호)는 선택 → 나눈 칸은 "미입력"으로 보지 않는다
export type BuyerKey = "company" | "address" | "postal" | "phone" | "email";
export const BUYER_KEY_LABEL: Record<BuyerKey, string> = { company: "Company", address: "Address", postal: "Postal Code", phone: "Tel", email: "E-mail" };

/**
 * Address 한 줄을 서류에 그대로 쓰는지 (12/07: 주소 분리는 필수가 아님).
 * 한 줄이 있고, 그 한 줄을 [주소 분리]로 나눈 결과(Address 1)가 없거나 나눈 뒤 한 줄을 고쳤으면 한 줄을 쓴다
 */
export const addr_one_line = (doc: Pick<CiplDoc, "addr_raw" | "addr_split_from" | "buyer">) => {
  const raw = doc.addr_raw.trim();
  return !!raw && (!doc.buyer.line1.trim() || doc.addr_split_from !== raw);
};

/**
 * 바이어 칸 검사. Address는 한 줄(addr_raw)이 필수이고, 예전처럼 Address 1만 넣은 송장도 주소가 있는 것으로 본다.
 * 우편번호는 나눈 칸을 서류에 쓸 때만, 값이 있을 때 형식만 본다 (분리는 선택, 12/07)
 */
export function buyer_check(doc: Pick<CiplDoc, "addr_raw" | "addr_split_from" | "buyer">, country: CountryCode): Record<BuyerKey, string> {
  const f = address_format(country), b = doc.buyer;
  const postal = b.postal.trim();
  return {
    company: b.company.trim() ? "" : "미입력",
    address: doc.addr_raw.trim() || b.line1.trim() ? "" : "미입력",
    postal: addr_one_line(doc) || !postal || !f.postal || f.postal.test(postal) ? "" : `형식 오류 (예: ${f.postal_example})`,
    phone: !b.phone.trim() ? "미입력" : phone_info(b.phone, country).ok ? "" : f.phone_example ? `형식 오류 (예: ${f.phone_example})` : "형식 오류 (숫자 6~15자리)",
    email: !b.email.trim() || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(b.email.trim()) ? "" : "형식 오류 (예: name@company.com)",
  };
}

// ---------- 누락·불일치 ----------
/**
 * PL에 총중량이 순중량보다 작게 나가는 줄 (덜 찬 박스 줄 포함). 입력·계산이 충돌하면 PL 출력을 막는다 (#39 7차 재확인 5).
 * 총중량 0kg도 비교한다 — 개당 포장 포함 4g·순중량 6g처럼 등록값이 모순이면 반올림 뒤 N.W 0.01 · G.W 0이 된다 (#39 61b0e0a 재확인 ④).
 * 총중량 등록값 자체가 없는 줄은 "중량 미등록"으로 따로 막으므로 여기서는 보지 않는다 (gross_known)
 */
export const weight_mismatch = (l: { nw: number; gw: number; part_nw?: number; part_gw?: number }) =>
  (l.nw > 0 && l.gw < l.nw) || (!!l.part_nw && l.part_nw > 0 && (l.part_gw ?? 0) < l.part_nw);
const product_gross_known = (l: ProductLine) => l.p.ctn_gross_kg != null;
/**
 * 제품 관리 박스 값끼리 앞뒤가 안 맞는 경우 (12/11 외부 검토: 또떡GF 220g × 24개인데 박스 순중량·총중량·개당 총중량이
 * 컵또떡(110g × 16) 값 그대로라 PL 순중량이 1/3로 나가고 총중량 < 실제 순중량).
 * ① 박스 순중량 ≠ 입수 × 내용량(g·kg만, ml 등은 비중을 몰라 건너뜀, 5% 넘게 차이): 많은 쪽은 안내만 (표시 내용량과 실제 순중량이 다를 수 있음),
 *    20% 넘게 적으면 내용물이 표시량보다 적다는 뜻이라 저장을 막는다 (12/11 검토: 220g × 16 = 3.52kg인데 1.76kg — 다른 제품 값을 복사한 경우)
 * ② 개당 총중량 < 내용량  ③ 개당 총중량 × 입수 > 박스 총중량 (빈 상자 무게가 음수 → 덜 찬 박스가 가득 찬 박스보다 무거워짐):
 *    물리적으로 불가능해 저장을 막는다 (hard = true)
 */
const kg_txt = (v: number) => `${round_to(v, 3)}kg`;
export function product_weight_conflicts(p: SourceProduct, hard = false): string[] {
  const out: string[] = [];
  const upc = num(p.units_per_ctn), unit = (p.net_unit ?? "g").trim().toLowerCase();
  const net_g = p.net_content && (unit === "g" || unit === "kg") ? p.net_content * (unit === "kg" ? 1000 : 1) : 0;
  const unit_g = num(p.unit_gross_g), box_nw = p.ctn_net_kg, box_gw = p.ctn_gross_kg;
  if (upc > 0 && net_g > 0 && box_nw != null && box_nw > 0) {
    const want = (upc * net_g) / 1000;
    if (hard ? box_nw < want * 0.8 : Math.abs(box_nw - want) > want * 0.05) out.push(`박스 순중량 ${kg_txt(box_nw)} ≠ 입수 ${upc} × 내용량 ${p.net_content}${p.net_unit ?? "g"} = ${kg_txt(want)}`);
  }
  if (unit_g > 0 && net_g > 0 && unit_g < net_g) out.push(`개당 총중량 ${unit_g}g < 내용량 ${net_g}g`);
  if (unit_g > 0 && upc > 0 && box_gw != null && box_gw > 0 && (unit_g * upc) / 1000 > box_gw + 1e-9) out.push(`개당 총중량 ${unit_g}g × 입수 ${upc} = ${kg_txt((unit_g * upc) / 1000)} > 박스 총중량 ${kg_txt(box_gw)}`);
  return out;
}
const weight_conflict_msg = (n: string, p: SourceProduct, hard = false) => {
  const c = product_weight_conflicts(p, hard);
  return c.length ? `${n}: 제품 관리 박스 값이 서로 안 맞음 (${c.join(" · ")}) — 제품 관리에서 실측값 확인` : null;
};
const ORIGIN_NOTICE = "Country of Origin: 제품 관리 원산지에 따라 ";
/**
 * 누락·불일치 목록 중 화면에서 고칠 수 없는 안내 (외국산 품목이 있어 Country of Origin을 품목 원산지로 적었다는 알림).
 * [저장]을 막지 않는다 — 막으면 외국산 품목이 있는 송장은 엑셀·PDF는 나가는데 저장(완료)만 영영 못 함 (2026-12-10 CI/PL 실행 점검)
 */
export const is_notice = (issue: string) => issue.startsWith(ORIGIN_NOTICE);
export function cipl_issues(doc: CiplDoc, country: CountryCode, lines: ProductLine[], acc: AccessoryLine[]): string[] {
  const out: string[] = [];
  const bc = buyer_check(doc, country);
  // 빈 칸은 한 줄로 모으고 ("바이어 정보 미입력: Company, Tel", 12/07 요청), 형식 오류는 칸마다 따로
  const keys = Object.keys(bc) as BuyerKey[];
  const buyer_empty = keys.filter((k) => bc[k] === "미입력").map((k) => BUYER_KEY_LABEL[k]);
  if (buyer_empty.length) out.push(`바이어 정보 미입력: ${buyer_empty.join(", ")}`);
  keys.forEach((k) => { if (bc[k] && bc[k] !== "미입력") out.push(`바이어 ${BUYER_KEY_LABEL[k]}: ${bc[k]}`); });
  // 은행 정보 빈 칸 (12/07 요청: 누락 목록에 안 나오던 문제). 수출자 정보와 달리 저장은 막지 않는다 (무상 샘플 등 계좌가 필요 없는 송장)
  const bank_empty = (Object.keys(BANK_LABEL) as (keyof CiplDoc["bank"])[]).filter((k) => !String(doc.bank[k] ?? "").trim()).map((k) => BANK_LABEL[k]);
  if (bank_empty.length) out.push(`은행 정보 미입력: ${bank_empty.join(", ")}`);
  // 선적 정보 빈 칸도 한 줄로 모은다 (12/07 요청: "선적 정보 미입력: Invoice No., Vessel / Flight"). 칸 이름은 화면 표기와 같음
  const ship_empty = ([
    ["Invoice No.", doc.inv_no.trim()], ["Invoice Date", doc.inv_date], ["Packing List No.", doc.pl_no.trim()], ["Packing List Date", doc.pl_date],
    ["Terms of delivery", doc.incoterms.trim()], ["Notify Party", doc.notify.trim()],
    ["Port of Loading", doc.pol.trim()], ["Final Destination", dest_default_or_chosen(doc, country, "dest")], ["Port of Discharge", dest_default_or_chosen(doc, country, "pod")],
    ["Vessel / Flight", doc.vessel.trim()], ["Country of Origin", doc.origin.trim()],
    ["Method and term of payment", doc.payment.trim()], ["Manufacturer", doc.manufacturer.trim()], ["Marks & Numbers", doc.marks.trim()],
  ] as [string, string][]).filter(([, v]) => !v).map(([label]) => label);
  if (ship_empty.length) out.push(`선적 정보 미입력: ${ship_empty.join(", ")}`);
  const org = doc_origin(doc, lines, acc);
  if (org !== doc.origin) out.push(`${ORIGIN_NOTICE}"${org}"로 적었습니다 (외국산 품목 표기 방식은 팀·기업과 확인 필요)`);
  const no_origin = origin_undecided(lines, acc).missing;
  if (no_origin.length) out.push(`Country of Origin: 원산지가 입력되지 않은 품목(${no_origin.join(", ")})은 넣지 않았습니다 (제품 관리에서 원산지 입력)`);
  // 팔레트로 선적 (12/11): 팔레트 정보가 비었거나 높이를 못 구하면 PL CBM·G.W가 박스 기준으로 나간다
  if (doc.pallet?.on) {
    const plan = pallet_plan(lines);
    if (!plan.total) out.push("팔레트 적재: 팔레트 적재가 등록된 제품이 없어 팔레트 CBM·무게를 넣지 못함 (제품 관리 › 팔레트 적재)");
    else {
      out.push(...pallet_geometry(doc, lines, plan).missing);
      // 팔레트 값이 제품마다 다르면 저장을 막는다 (output_blockers, PR #64 3차 ④). 일부 제품만 등록했으면 등록된 값을 쓰고 알린다
      for (const m of pallet_value_gaps(lines).missing) out.push(m);
    }
  }
  lines.forEach((l) => {
    const n = l.p.name_ko;
    if (!l.qty && !l.ctn) out.push(`${n}: 수량 0`);
    const pending = l.p.pending_fields;
    if (pending?.length) out.push(`${n}: 제품 관리 확인 필요 · ${pending.join(', ')}`);
    if (l.price_pending) out.push(`${n}: 단가 미입력 (무상은 0 입력)`);
    if (!l.hs) out.push(l.p.hs_pending ? `${n}: HS Code 확인 전 (제품 관리: ${l.p.hs_pending})` : `${n}: HS Code 미등록`);
    if (!l.p.name_en?.trim()) out.push(`${n}: 영문 품명 미등록 (제품 관리)`);
    if (!l.p.units_per_ctn) out.push(`${n}: 박스당 입수 미등록 (제품 관리)`);
    if (l.p.ctn_net_kg == null || l.p.ctn_gross_kg == null) out.push(`${n}: 박스 순중량·총중량 미등록 (제품 관리)`);
    if (product_gross_known(l) && weight_mismatch(l)) out.push(`${n}: 총중량 < 순중량 (불일치, 제품 관리에서 박스·개당 중량 확인)`);
    const wc = weight_conflict_msg(n, l.p);
    if (wc) out.push(wc);
  });
  // 부속물품도 제품과 같은 기준 (12/07): 값은 제품 관리에서 확인된 것만 들어온다. 단가는 이 탭에서 직접 입력
  acc.forEach((l) => {
    const n = `부속물품 "${accessory_label(l.a)}"`;
    if (!l.qty) out.push(`${n}: 수량 0`);
    if (l.a.pending_fields?.length) out.push(`${n}: 제품 관리 확인 필요 · ${l.a.pending_fields.join(", ")}`);
    if (l.price_pending) out.push(`${n}: 단가 미입력 (무상은 0 입력)`);
    if (!l.hs) out.push(l.a.hs_pending ? `${n}: HS Code 확인 전 (제품 관리: ${l.a.hs_pending})` : `${n}: HS Code 미등록`);
    if (!l.en) out.push(`${n}: 영문 품명 미등록 (제품 관리)`);
    if (!l.a.unit_net_g) out.push(`${n}: 개당 순중량 미등록, 중량 계산 불가 (제품 관리)`);   // 2026-12-13: CTN 입수·중량 대신 개당 순중량
  });
  return out;
}

/**
 * 서류(엑셀·PDF)에 틀린 숫자가 나가는 경우. 하나라도 있으면 저장을 막는다 (PR #11 리뷰 원칙: 확정된 값만 서류에).
 * 그 밖의 누락(바이어 정보, PL 번호 등)은 cipl_issues로 안내만 하고 막지 않는다 (명세 6장)
 */
/** 은행 정보 칸 이름 (bank_section.tsx 화면 표기와 같음) */
export const BANK_LABEL: Record<keyof CiplDoc["bank"], string> = { bank: "Bank", branch: "Branch", addr: "Bank Address", name: "Account Name", no: "Account No", swift: "SWIFT CODE" };
export const SHIPPER_LABEL: Record<string, string> = { name: "Company", reg: "Registration No", addr: "Address", attn: "Attn", tel: "Tel", email: "E-mail" };
/** 수출자 정보에서 비어 있거나 예전 자리표시([등록번호] 등)가 남은 칸 */
export const shipper_placeholders = (doc: CiplDoc) =>
  Object.entries(doc.shipper)
    .filter(([, v]) => /^\s*\[.*\]\s*$/.test(String(v)) || !String(v).trim())
    .map(([k]) => SHIPPER_LABEL[k] ?? k);

export function output_blockers(doc: CiplDoc, lines: ProductLine[], acc: AccessoryLine[], country?: CountryCode): string[] {
  const out: string[] = [];
  // 수출국을 바꾼 뒤 이전 국가 바이어가 남아 있으면 다른 나라 주소·전화가 CONSIGNEE로 나간다
  if (doc.buyer_from) out.push(`바이어 정보가 ${country_name(doc.buyer_from)} 기준 (수출국 변경 후 바이어 확인 필요)`);
  // 주소에 적힌 국가가 수출국과 다르면 다른 나라 주소가 CONSIGNEE로 나간다 (12/07)
  const ac = addr_country(doc.addr_raw);
  if (country && ac && ac !== country) out.push(`바이어 주소가 ${country_name(ac)} 주소 (수출국 ${country_name(country)}와 다름: 상단 [국가 선택]이나 Address 확인)`);
  const tp = terms_place_check(doc, country);
  if (tp) out.push(`인도조건 장소 확인: 예전 값 "${tp.old}" ↔ 지금 "${tp.now}" (${tp.field} 칸에서 고르거나 [예전 장소 무시])`);
  const ph = shipper_placeholders(doc);
  if (ph.length) out.push(`수출자 정보 미입력: ${ph.join(", ")}`);
  const undecided = origin_undecided(lines, acc).pending;
  if (undecided.length) out.push(`Country of Origin 결정 불가: 한국 외 원산지 품목과 원산지 확인 전 품목(${undecided.join(", ")})이 함께 있음 (제품 관리에서 원산지 확인)`);
  // 어느 나라인지 정할 수 없는 원산지 값("/"·"Vietnam (KR)" 등)은 Country of Origin에 그대로 찍히지 않게 막는다 (#48 415ee43 검토 ②)
  // 팔레트로 선적을 켰는데 팔레트 정보가 없으면 팔레트 무게가 빠진 G.W · 박스 CBM이 나가므로 저장을 막는다 (12/11)
  if (doc.pallet?.on) { const plan = pallet_plan(lines); if (plan.total) out.push(...pallet_geometry(doc, lines, plan).missing, ...pallet_value_gaps(lines).differ); }
  const unclear = origin_unclear(lines, acc);
  if (unclear.length) out.push(`원산지 국가 확인 필요: ${unclear.join(", ")} (제품 관리에서 국가명으로 입력)`);
  lines.forEach((l) => {
    const n = l.p.name_ko;
    if (!l.qty && !l.ctn) out.push(`${n}: 수량 0 (미선적 시 제품 관리에서 선택 해제)`);
    if ((l.qty || l.ctn) && !l.p.units_per_ctn) out.push(`${n}: 박스당 입수 미등록, 박스 수 계산 불가 (제품 관리)`);
    if ((l.qty || l.ctn) && (l.p.ctn_net_kg == null || l.p.ctn_gross_kg == null)) out.push(`${n}: 박스 중량 미등록, PL 중량 계산 불가 (제품 관리)`);
    if (l.price_pending) out.push(`${n}: 단가 미입력 (무상은 0 입력)`);
    if (!l.price_pending && !(l.price >= 0)) out.push(`${n}: 단가 ${l.price}은(는) 음수 (0 이상, 무상은 0)`);
    if (!Number.isInteger(l.qty) || l.qty < 0) out.push(`${n}: 수량 ${l.qty}은(는) 0 이상 정수만`);
    if (l.pi_price_check) out.push(`${n}: PI 단가 미반영 (단가 확인 후 입력)`);
    if ((l.qty || l.ctn) && product_gross_known(l) && weight_mismatch(l)) out.push(`${n}: 총중량 < 순중량 (불일치, 제품 관리에서 박스·개당 중량 확인)`);
    const wc = (l.qty || l.ctn) ? weight_conflict_msg(n, l.p, true) : null;
    if (wc) out.push(wc);
  });
  acc.forEach((l) => {
    const n = `부속물품 "${accessory_label(l.a)}"`;
    if (!l.qty) out.push(`${n}: 수량 0`);
    // 2026-12-13: 품목 중량 = 개당 순중량 × 수량이라 개당 순중량이 없으면 PL 중량을 계산할 수 없다(G.W = N.W라 총중량 < 순중량 불일치는 생기지 않음)
    if (l.qty && !l.a.unit_net_g) out.push(`${n}: 개당 순중량 미등록, PL 중량 계산 불가 (제품 관리)`);
    if (l.price_pending) out.push(`${n}: 단가 미입력 (무상은 0 입력)`);
    if (!l.price_pending && !(l.price >= 0)) out.push(`${n}: 단가 ${l.price}은(는) 음수 (0 이상, 무상은 0)`);
  });
  // 박스 번호(Case No.) 빈칸·형식 오류·겹침, 소수·음수 수량 (PR #64 3차 ①⑥)
  out.push(...acc_box_problems(acc.map((l) => l.a), doc));
  return out;
}

/** 이 송장에 수량이 저장된 부속물품 수 */
export const saved_accessory_count = (doc: CiplDoc) => Object.values(doc.accessories).filter((e) => Number(e.qty) > 0).length;

/**
 * CI/PL 서류 저장을 막는 문제 전체 (조회 실패 + output_blockers). CI/PL 탭과 수출신고서 탭이 같은 함수를 써서 판단이 어긋나지 않게 한다.
 * 다른 탭 변경(stale)처럼 화면에만 있는 이유는 각 화면이 덧붙인다.
 */
type BlockerSource = { products: SourceProduct[]; accessories: SourceAccessory[]; failed_products: string[]; accessories_available: boolean; country: CountryCode };

/** 불러온 문서에서 빠진 품목 중 아직 다시 선택되지 않은 것 (부속물품은 조회에 성공했을 때만 판단) */
export const restore_gap = (doc: CiplDoc, source: Omit<BlockerSource, "country">) =>
  (doc.restore_missing ?? []).filter((m) => m.kind === "product"
    ? !source.products.some((p) => p.code === m.id)
    : source.accessories_available && !source.accessories.some((a) => a.option_id === m.id));

export function cipl_blockers(doc: CiplDoc, lines: ProductLine[], acc: AccessoryLine[], source: BlockerSource): string[] {
  const saved_acc = saved_accessory_count(doc);
  return [
    ...source.failed_products.map((n) => `${n}: 제품 정보를 불러오지 못함`),
    // 부속물품을 못 불러왔으면: 이 송장에 저장된 부속물품이 있으면 무조건 막고, 없으면 이 송장에서 "없이 작성"을 확인해야 풀린다
    ...(!source.accessories_available && saved_acc > 0 ? [`이 송장에 저장된 부속물품 ${saved_acc}건을 불러오지 못함 (다시 불러오기 필요)`] : []),
    ...(!source.accessories_available && saved_acc === 0 && !doc.no_accessories_ok ? ["부속물품 정보를 불러오지 못함 (다시 불러오기, 또는 이 송장은 부속물품 없이 작성 확인)"] : []),
    ...restore_gap(doc, source).map((m) => `불러온 문서의 ${m.kind === "product" ? "제품" : "부속물품"} "${m.name}" 누락 (다시 선택하거나 제외)`),
    ...output_blockers(doc, lines, acc, source.country),
  ];
}

// ---------- 서류 값 ----------
export function format_date(iso: string, sep: "/" | "-") {
  const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}${sep}${MONTHS[Number(m[2]) - 1]}${sep}${m[1]}` : iso || "";
}

/** Final Destination은 도시만 고르고 서류에는 ", 국가명"을 붙인다 (싱가포르는 그대로) */
export const dest_city = (v: string, country: CountryCode) =>
  String(v || "").replace(new RegExp(`\\s*,\\s*${address_format(country).country.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i"), "");
export const dest_full = (v: string, country: CountryCode) => {
  const c = dest_city(v, country);
  return !c || dest_options(country).dest.length === 1 ? c : `${c}, ${address_format(country).country}`;
};
export function dest_default(doc: CiplDoc, country: CountryCode) {
  const opts = dest_options(country).dest;
  const city = doc.buyer.city.trim().toUpperCase();
  if (opts.length === 1) return opts[0];
  // 고를 곳이 여럿이면 바이어 도시만 따르고, 없으면 비워 둔다 (12/07: 예전에는 PARIS·LE HAVRE를 기본으로 채움)
  return city && city !== "SINGAPORE" ? city : "";
}
/** 양하항: 하나뿐이면(싱가포르) 그 값, 여럿이면 비워 둔다 (12/07) */
export const pod_default = (country: CountryCode) => (dest_options(country).pod.length === 1 ? dest_options(country).pod[0] : "");

/** 서류에 찍힐 도착지·양하항 (고른 값, 없으면 바이어 도시·하나뿐인 값). 없으면 "" */
const dest_default_or_chosen = (doc: CiplDoc, country: CountryCode, f: "dest" | "pod") =>
  chosen_dest(doc, country)[f] || (f === "dest" ? dest_default(doc, country) : pod_default(country));

/** 저장된 도착지·양하항은 지금 국가에서 고른 값일 때만 쓴다 (다른 국가 값이 서류에 찍히지 않게, PR #11 리뷰) */
export function chosen_dest(doc: CiplDoc, country: CountryCode) {
  const own = doc.dest_country === country;
  return { dest: own ? doc.dest : "", pod: own ? doc.pod : "" };
}

/**
 * 서류에 찍는 Terms of delivery = 인코텀즈 코드 + 지정 장소 (12/07). 저장값은 코드만.
 * EXW·FCA·FAS·FOB → Port of Loading (FOB + BUSAN, R.O.KOREA → "FOB BUSAN"), CFR·CIF → Port of Discharge, CPT·CIP·DAP·DPU·DDP → Final Destination.
 * 장소가 정해지지 않았으면 코드만 쓴다.
 */
export function terms_text(doc: CiplDoc, country: CountryCode) {
  const code = incoterm_code(doc.incoterms);
  if (!code) return doc.incoterms.trim();
  const place = terms_place_for(doc, country, code);
  return place ? `${code} ${place}` : code;
}

/** 인코텀즈 코드의 지정 장소 칸: E·F조건 → 적재항, CFR·CIF → 양하항, 나머지 → 최종 도착지 */
export const terms_field = (code: string): "pol" | "pod" | "dest" =>
  ["EXW", "FCA", "FAS", "FOB"].includes(code) ? "pol" : ["CFR", "CIF"].includes(code) ? "pod" : "dest";
const TERMS_FIELD_LABEL = { pol: "Port of Loading", pod: "Port of Discharge", dest: "Final Destination" } as const;

/** 코드의 지정 장소 칸에서 서류에 찍힐 장소. 끝의 국가명만 떼고 쉼표가 있어도 자르지 않는다 (#36 리뷰) */
export function terms_place_for(doc: CiplDoc, country: CountryCode, code: string) {
  const city = (v: string) => dest_city(v, country).trim().toUpperCase();
  const f = terms_field(code);
  return f === "pol" ? doc.pol.replace(/,\s*(R\.?\s?O\.?\s?KOREA|REPUBLIC OF KOREA|SOUTH KOREA|KOREA)$/i, "").trim().toUpperCase()
    : f === "pod" ? city(chosen_dest(doc, country).pod || pod_default(country))
    : city(chosen_dest(doc, country).dest || dest_default(doc, country));
}

/**
 * 예전 저장값의 인도조건("DAP LYON")과 그 코드의 장소 칸(Final Destination) 값이 다르면 { old, now, field, path }.
 * 다른 칸(적재항 등)이나 인도조건 코드를 바꿔도 풀리지 않고, 그 장소 칸을 고르거나 [예전 장소 무시]를 눌러야 풀린다 (#36 2·3차 리뷰)
 */
export function terms_place_check(doc: CiplDoc, country?: CountryCode) {
  const old_code = incoterm_code(doc.legacy_terms);
  const old_place = old_code ? terms_place_of(doc.legacy_terms, old_code) : "";
  if (!country || !old_place) return null;
  if (terms_place_for(doc, country, old_code) === old_place) return null;
  const path = terms_field(old_code);
  return { old: `${old_code} ${old_place}`, now: terms_text(doc, country), field: TERMS_FIELD_LABEL[path], path };
}

export function consignee_address(b: Buyer, country: CountryCode) {
  const f = address_format(country);
  // 싱가포르: "SINGAPORE 079903", 프랑스: "75002 Paris, FRANCE", 그 밖의 나라: "도시 주 우편번호, 국가" (12/08 일반 형식)
  const parts = country === "sg"
    ? [b.line1, b.line2, b.postal ? `SINGAPORE ${b.postal}` : ""]
    : country === "fr"
      ? [b.line1, b.line2, [b.postal, b.city].filter(Boolean).join(" "), b.line1 ? f.country : ""]
      : [b.line1, b.line2, [b.city, b.state, b.postal].filter(Boolean).join(" "), b.line1 ? f.country : ""];
  return parts.filter(Boolean).join(", ");
}

/**
 * 서류 CONSIGNEE 주소. [주소 분리]한 결과가 지금 한 줄과 맞으면 나눈 칸으로 만들고,
 * 나누지 않았으면 Address 한 줄을 그대로 쓴다 (12/07: 분리는 필수가 아님). 한 줄에 국가명이 없으면 끝에 붙인다
 */
export function consignee_addr(doc: CiplDoc, country: CountryCode) {
  if (!addr_one_line(doc)) return consignee_address(doc.buyer, country);
  const raw = doc.addr_raw.trim().replace(/[\s,]+$/, "");
  // 국가명이 이미 있으면(다른 나라여도) 그대로 둔다. 다른 나라면 저장 막힘으로 알린다 (output_blockers)
  return addr_country(raw) ? raw : `${raw}, ${address_format(country).country}`;
}

type Pair = [string, string];
// dim: 박스 크기 "L×W×H"(cm, 모르면 "") · cbm: 이 줄 박스들의 부피 합 (소수 셋째 자리)
// how: PL 미리보기에서 칸을 누르면 보여 줄 계산 설명 (12/11 요청, 엑셀·서류에는 안 들어감)
export type PlHow = { dim?: string; cbm?: string; nw?: string; gw?: string };
export type PlPart = { pks: number; box: number; pack: number; nw: number; gw: number; dim: string; cbm: number; how?: PlHow };
export type DocData = {
  shipper: Pair[]; pl_shipper: Pair[]; consignee: Pair[]; bank: Pair[];
  inv_no: string; inv_date: string; pl_no: string; pl_date: string;
  payment: string; terms: string; notify: string; pol: string; dest: string; pod: string; vessel: string; sailing: string;
  remark: string; pl_remark: string; marks: string; footer: string;
  origin?: string;     // Country of Origin (doc_origin). 예전 저장본(스냅숏)에는 없음 → KOREA
  currency?: string;   // CI 통화. 예전 저장본(스냅숏)에는 없음 → USD
  // FTA 원산지신고 문안 (12/08, fta_origin.ts). 넣지 않는 송장·예전 저장본에는 없음. 서명은 출력 후 손으로, 서명자 성명은 수출자 Attn.
  // 장소와 날짜는 서류에 이미 있어(수출자 주소·Invoice Date) 따로 적지 않는다 (12/08 담당자)
  origin_decl?: { fta: string; text: string; name: string };
  ci: { desc: string; hs?: string; unit: string; qty: number; price: number; amt: number }[];   // hs: 예전 저장본(스냅숏)에는 없음
  pl: {
    acc: boolean; hs: string; desc: string; pks: number | ""; box: number | ""; pack: number; unit: string; nw: number; gw: number;
    dim?: string; cbm?: number;   // 박스 크기·부피 (12/04 요청: PL에 Dimension·CBM). 예전 저장본에는 없음
    parts?: PlPart[];   // 덜 찬 박스가 있으면 PL에 나눠 적을 줄 (가득 찬 박스 줄 + 덜 찬 박스 줄). 위 값은 그 합계
    // 부속물품 혼합 박스 (12/08): 첫 부속물품 줄에 box_span(병합할 줄 수)과 박스 수·크기·부피, 나머지 부속물품 줄은 box_merged (Box·Dimension·CBM 칸을 세로로 병합)
    box_span?: number; box_merged?: boolean;
    case_no?: string;   // 부속물품 박스 번호 (Case No.). 외부 양식의 Case No. 칸에 넣는다 (PR #64 3차 ⑤). 제품 줄은 없음
    // 팔레트별 PL (12/11 요청): 맨 왼쪽 Pallet No. 칸. 그 팔레트의 첫 줄에 pallet_no와 pallet_rows(세로로 합칠 줄 수), 나머지 줄은 pallet_merged
    pallet_no?: string; pallet_rows?: number; pallet_merged?: boolean;
    // 팔레트로 선적 (12/11): 그 팔레트 묶음 첫 줄에 dim_span(Dimension·CBM을 세로로 합칠 줄 수)과 팔레트 크기·부피, 나머지 줄은 dim_merged.
    dim_span?: number; dim_merged?: boolean;
    // 같은 구성 팔레트를 묶은 줄(#1–#4)의 팔레트 수 (12/11 요청): Box 칸은 팔레트 1개당 박스 수(box ÷ pallet_count)로 적고,
    // Pack·중량·CBM과 box 값은 묶음 전체. 엑셀 Pack = 팔레트 수 × Box/PLT × Pks/box
    pallet_count?: number;
    how?: PlHow;   // 계산 설명 (12/11 요청, 화면 미리보기만)
    item_no?: number;   // 팔레트별 PL의 품목 번호 = CI 품목 번호 (12/11 요청, 한 제품이 여러 팔레트에 나뉘면 같은 번호가 반복)
  }[];
  // 팔레트별 PL (12/11 요청): 팔레트 적재가 있는 제품이 하나라도 있으면 줄을 팔레트 순서로 놓고 맨 왼쪽 No. 칸을 Pallet No.로.
  // 없거나 예전 저장본이면 지금 형식(품목 순서 · No.)
  pl_by_pallet?: boolean;
  pallet_total?: number;   // TOTAL 줄 Pallet No. 칸 "7 PLT"
  // 팔레트별 PL일 때 지금 형식(품목 순서, CI 줄과 같은 순서) PL 줄. 업로드 양식 채우기는 CI 줄과 PL 줄을 같은 번호로 짝지어 이것을 쓴다 (12/11)
  pl_plain?: DocData["pl"];
  pallet_kg?: number;   // 빈 팔레트 무게 합 (팔레트 1개 무게 × 팔레트 수). 품목 줄에는 없고 TOTAL G.W에만 더함 (12/11)
};

/**
 * 팔레트별 PL 줄 (12/11 요청): 팔레트(같은 구성 묶음 #1–#4) 순서대로, 그 팔레트에 든 제품마다 한 줄(덜 찬 박스가 있으면 두 줄).
 * 수량 · 박스 · 중량 · CBM은 그 묶음 전체(팔레트 수 × 팔레트당). 팔레트에 안 든 제품(적재 미등록 · 수량 0)은 뒤에 Pallet No. "-"
 */
/**
 * 제품별 줄(업로드 양식)의 CBM을 팔레트 부피로 (PR #64 4차 ①). 팔레트 묶음마다 PL과 같은 부피(round(팔레트 1개 부피 × 팔레트 수, 셋째 자리))를
 * 그 묶음 제품의 박스 수 비율로 나눠 더하고, 팔레트에 안 든 제품은 박스 부피 그대로. 합 = 팔레트별 PL TOTAL CBM
 */
function with_pallet_cbm(rows: DocData["pl"], lines: ProductLine[], plan: PalletPlan, geo: PalletGeo): DocData["pl"] {
  const add = new Map<string, number>();
  plan.groups.forEach((g, gi) => {
    const gg = geo.groups[gi];
    if (!gg) return;
    const share = split_round(round_to(gg.cbm_each * g.count, 3), g.items.map((it) => it.ctn_each * g.count), 3);
    g.items.forEach((it, i) => add.set(it.code, round_to((add.get(it.code) ?? 0) + share[i], 3)));
  });
  return rows.map((x, i) => {
    const code = lines[i]?.p.code;
    if (!code || !add.has(code)) return x;
    const cbm = add.get(code)!;
    return { ...x, cbm, dim: "", how: { ...x.how, dim: undefined, cbm: `팔레트 부피를 그 팔레트 묶음 제품의 박스 수 비율로 나눈 값 ${cbm.toFixed(3)} CBM (팔레트별 PL과 합계가 같음)` } };
  });
}
function pl_pallet_rows(lines: ProductLine[], plan: PalletPlan, geo: PalletGeo | null = null): DocData["pl"] {
  const by = new Map(lines.map((l) => [l.p.code, l]));
  const no_of = new Map(lines.map((l, i) => [l.p.code, i + 1]));
  const out: DocData["pl"] = [];
  const rows_of = (x: DocData["pl"][number]) => x.parts?.length ?? 1;
  for (const g of plan.groups) {
    const block = g.items.flatMap((it) => {
      const l = by.get(it.code);
      if (!l) return [];
      const pack = it.pack_each != null ? it.pack_each * g.count : 0;
      const split = it.pack_each != null ? split_boxes(pack, l.p) : box_weights(it.ctn_each * g.count, 0, l.p);
      return [{ ...pl_line(false, l.desc, l.hs, "", l.p, split, pack), item_no: no_of.get(it.code) }];
    });
    if (!block.length) continue;
    const no = g.from === g.to ? `#${g.from}` : `#${g.from}–#${g.to}\n(${g.count} PLT)`;
    const span = block.reduce((a, y) => a + rows_of(y), 0);
    block.forEach((x, i) => Object.assign(x, i === 0 ? { pallet_no: no, pallet_rows: span } : { pallet_merged: true }, g.count > 1 ? { pallet_count: g.count } : {}));
    // 팔레트로 선적: Dimension·CBM은 박스가 아니라 팔레트 (가로 × 세로 × 적재 높이, 묶음 팔레트 수만큼)
    const gg = geo?.groups[plan.groups.indexOf(g)];
    if (gg) block.forEach((x, i) => {
      x.parts?.forEach((q) => { q.dim = ""; q.cbm = 0; if (q.how) { delete q.how.dim; delete q.how.cbm; } });
      const cbm = round_to(gg.cbm_each * g.count, 3);
      const m = (v: number) => round_to(v / 100, 3);
      const how = i === 0 ? {
        dim: `팔레트 ${geo!.l}×${geo!.w}cm, 높이 ${gg.h}cm = 빈 팔레트 ${geo!.base_h}cm + ${gg.stack}`,
        cbm: `${m(geo!.l)} × ${m(geo!.w)} × ${m(gg.h)} m = ${round_to(gg.cbm_each, 3).toFixed(3)} CBM/팔레트${g.count > 1 ? ` × ${g.count}팔레트 = ${cbm.toFixed(3)} CBM` : ""}`,
      } : {};
      Object.assign(x, i === 0 ? { dim: `${geo!.l}×${geo!.w}×${gg.h}`, cbm, dim_span: span } : { dim: "", cbm: 0, dim_merged: true });
      x.how = { ...x.how, dim: undefined, cbm: undefined, ...how };
    });
    out.push(...block);
  }
  const placed = new Set(plan.groups.flatMap((g) => g.items.map((i) => i.code)));
  for (const l of lines) if (!placed.has(l.p.code)) {
    const x = pl_line(false, l.desc, l.hs, "", l.p, l, l.qty);
    out.push({ ...x, item_no: no_of.get(l.p.code), pallet_no: "-", pallet_rows: rows_of(x) });
  }
  return out;
}

const FOC_NOTE = " (F.O.C · No Commercial Value)";
/** 무상: 단가를 0으로 정한 경우만 (단가 미정·원화 단가 입력 전은 무상이 아님, PR #11 리뷰) */
export const is_foc = (l: { price_pending: boolean; price: number }) => !l.price_pending && l.price === 0;

/** PL 제품 한 줄. 덜 찬 박스가 있으면 "입수 × 가득 찬 박스"와 "남은 개 수 × 1박스" 두 줄로 나눠 적는다 (CI는 품목당 한 줄 그대로) */
function pl_line(acc: boolean, desc: string, hs: string, unit: string, x: Parameters<typeof split_boxes>[1], l: BoxSplit, pack: number): DocData["pl"][number] {
  const upc = num(x.units_per_ctn);
  const sz = x.ctn_size_cm;
  const dim = sz?.l && sz.w && sz.h ? `${sz.l}×${sz.w}×${sz.h}` : "";
  const box_cbm = sz?.l && sz.w && sz.h ? (sz.l * sz.w * sz.h) / 1e6 : 0;
  const cbm3 = (boxes: number) => round_to(box_cbm * boxes, 3);
  const parts: PlPart[] | undefined = l.part ? [
    ...(l.full ? [{ pks: upc, box: l.full, pack: l.full * upc, nw: kg2(l.full * num(x.ctn_net_kg)), gw: kg2(l.full * num(x.ctn_gross_kg)), dim, cbm: cbm3(l.full) }] : []),
    { pks: l.part, box: 1, pack: l.part, nw: l.part_nw, gw: l.part_gw, dim, cbm: cbm3(1) },
  ] : undefined;
  const cbm = parts ? round_to(parts.reduce((a, p) => a + p.cbm, 0), 3) : cbm3(l.ctn);
  // 계산 설명 (12/11 요청): 박스 크기 · 부피 · 순중량 · 총중량을 어떻게 구했는지
  const box_nw = num(x.ctn_net_kg), box_gw = num(x.ctn_gross_kg), unit_g = num(x.unit_gross_g);
  const how_full = (n: number, nw: number, gw: number, c: number): PlHow => ({
    dim: dim ? `제품 관리 외박스 크기 (가로×세로×높이 cm)` : undefined,
    cbm: box_cbm ? `${dim}cm = ${round_to(box_cbm, 4)} CBM/박스 × ${n}박스 = ${c.toFixed(3)} CBM` : undefined,
    nw: `박스 N.W. ${box_nw}kg × ${n}박스 = ${nw.toFixed(2)}kg`,
    gw: `박스 G.W. ${box_gw}kg × ${n}박스 = ${gw.toFixed(2)}kg`,
  });
  const empty_box = unit_g > 0 && box_gw > 0 ? round_to(Math.max(0, box_gw - (upc * unit_g) / 1000), 3) : null;
  const how_part = (q: PlPart): PlHow => ({
    dim: dim ? `제품 관리 외박스 크기 (가로×세로×높이 cm)` : undefined,
    cbm: box_cbm ? `${dim}cm = ${round_to(box_cbm, 4)} CBM/박스 × 1박스 = ${q.cbm.toFixed(3)} CBM` : undefined,
    nw: `박스 N.W. ${box_nw}kg × ${q.pks}개/${upc}개 = ${q.nw.toFixed(2)}kg (덜 찬 박스)`,
    gw: empty_box != null
      ? `${q.pks}개 × ${unit_g}g + 빈 상자 ${empty_box}kg = ${q.gw.toFixed(2)}kg (빈 상자 = 박스 G.W. ${box_gw}kg − ${upc}개 × ${unit_g}g)`
      : `N.W. ${q.nw.toFixed(2)}kg + 포장 무게 (박스 G.W. ${box_gw} − 박스 N.W. ${box_nw})kg = ${q.gw.toFixed(2)}kg`,
  });
  parts?.forEach((q) => { q.how = q.box === 1 && q.pks !== upc ? how_part(q) : how_full(q.box, q.nw, q.gw, q.cbm); });
  const how = acc ? undefined : parts ? undefined : how_full(l.ctn, l.nw, l.gw, cbm);
  return { acc, hs: hs_display(hs), desc, pks: upc, box: l.ctn, pack, unit, nw: l.nw, gw: l.gw, dim, cbm, ...(parts ? { parts } : {}), ...(how ? { how } : {}) };
}

/**
 * 제품 관리 원산지가 비었거나 확인 전인 품목 이름 (FTA 원산지신고 문안 판단, 수량 0 품목은 뺌). 확인 전이면 "이름(확인 전)"
 * (#39 5차 리뷰: 원산지 판정을 확인했을 때만 문안을 넣는다)
 */
const origin_gap = (o: { origin_country?: string | null; origin_pending?: string | null }, name: string) => {
  const kind = origin_kind(o.origin_country);
  // 국가를 정할 수 없는 원산지 값도 한국산인지 몰라 문안을 넣지 않는다 (#39 5029ef8 후속 ①)
  if (kind === "unclear") return `${name}(국가 확인 불가: "${String(o.origin_country).trim()}")`;
  return kind !== "none" ? null : o.origin_pending ? `${name}(${o.origin_pending})` : `${name}(미입력)`;
};
export const origin_unknown = (lines: ProductLine[], acc: AccessoryLine[]) => [
  ...lines.filter((l) => l.qty || l.ctn).map((l) => origin_gap(l.p, l.p.name_ko)),
  ...acc.filter((l) => l.qty).map((l) => origin_gap(l.a, accessory_label(l.a))),
].filter((x): x is string => !!x);
/** 수량 있는 품목 중 원산지 값은 있는데 어느 나라인지 정할 수 없는 품목: 이름("값") */
export const origin_unclear = (lines: ProductLine[], acc: AccessoryLine[]) =>
  shipped_origins(lines, acc).filter((x) => x.origin && origin_kind(x.origin) === "unclear").map((x) => `${x.name}("${x.origin}")`);
/** 서류에 들어가는 품목이 모두 한국 외 원산지(확인된 값)인지. 품목이 없거나 원산지를 모르는 품목이 있으면 false (#39 6차 리뷰 C2) */
export function origin_all_foreign(lines: ProductLine[], acc: AccessoryLine[]) {
  const origins = [...lines.filter((l) => l.qty || l.ctn).map((l) => l.p.origin_country), ...acc.filter((l) => l.qty).map((l) => l.a.origin_country)];
  return origins.length > 0 && origins.every((o) => origin_kind(o) === "foreign");
}

/**
 * 원산지신고 문안의 적용 범위: 수량 있는 품목(제품 code·부속물품 옵션)과 그 원산지. 문안을 켤 때 함께 저장하고,
 * 켠 뒤 품목이 늘거나 빠지거나 원산지가 바뀌면 담당자가 다시 확인할 때까지 문안을 넣지 않는다 (#39 7차 재확인 2).
 * 수량·단가만 바뀐 같은 품목은 그대로 유지
 */
export function fta_scope(lines: ProductLine[], acc: AccessoryLine[]) {
  const o = (v: string | null | undefined) => String(v ?? "").trim();
  return [
    ...lines.filter((l) => l.qty || l.ctn).map((l) => `p:${l.p.code}=${o(l.p.origin_country)}`),
    ...acc.filter((l) => l.qty).map((l) => `a:${l.a.option_id}=${o(l.a.origin_country)}`),
  ].sort().join("|");
}
/** 저장된 문안 켬(fta_decl_for)이 지금 품목·원산지 범위와 맞을 때만 그 협정 이름. 범위가 다르면 null */
export const fta_on_for = (doc: Pick<CiplDoc, "fta_decl_for" | "fta_decl_scope">, lines: ProductLine[], acc: AccessoryLine[]) =>
  doc.fta_decl_for && doc.fta_decl_scope != null && doc.fta_decl_scope === fta_scope(lines, acc) ? doc.fta_decl_for : null;
/** 문안을 켰는데 그 뒤 품목·원산지가 바뀌어 다시 확인해야 하는지 */
export const fta_scope_changed = (doc: Pick<CiplDoc, "fta_decl_for" | "fta_decl_scope">, lines: ProductLine[], acc: AccessoryLine[]) =>
  !!doc.fta_decl_for && !fta_on_for(doc, lines, acc);

/** 제품 관리 원산지 값 → 서류 영문 국가명 ("중국"·"중국산"·"China" → CHINA). 한국이면 KOREA, 모르는 값은 대문자 그대로 */
export function origin_en(v: string): string {
  const raw = v.trim().replace(/^made\s+in\s+/i, "");
  if (is_korea_origin(raw)) return ORIGIN;
  return origin_country(raw)?.en ?? raw.toUpperCase();
}
/**
 * 제품 관리 원산지 값 → 국가 (코드·한국어·영문 이름). 한국은 목록에 없어 따로, 모르는 값은 null.
 * "Vietnam (VN)"·"중국(CN)"처럼 괄호 안 코드가 붙어도 찾고, 이름과 괄호 코드가 서로 다른 나라면 null (#39 5029ef8 후속 ①)
 */
export function origin_country(v: string | null | undefined): { code: string; ko: string; en: string } | null {
  const raw = String(v ?? "").normalize("NFKC").trim().replace(/^made\s+in\s+/i, "");
  if (!raw) return null;
  if (is_korea_origin(raw)) return { code: "kr", ko: "대한민국", en: ORIGIN };
  const find = (x: string) => {
    const t = x.trim(), ko = t.replace(/산$/, ""), low = t.toLowerCase();
    return t ? all_countries().find((c) => c.ko === ko || c.ko === t || c.en.toLowerCase() === low || c.code === low) ?? null : null;
  };
  const direct = find(raw);
  if (direct) return direct;
  const m = raw.match(/^(.*?)\s*[(（]\s*([^()（）]+?)\s*[)）]\s*$/);
  if (!m) return null;
  // 괄호 안 코드도 한국 표기를 알아본다. 이름·코드가 서로 다른 나라거나 한쪽을 알 수 없으면 정하지 않는다
  // (#48 415ee43 검토 ②: "Vietnam (KR)"이 VIETNAM으로 확정됨)
  const KOREA_C = { code: "kr", ko: "대한민국", en: ORIGIN };
  const pick = (x: string) => (x.trim() && is_korea_origin(x) ? KOREA_C : find(x));
  const name = pick(m[1]), code = pick(m[2]);
  if (!m[1].trim()) return code;
  return name && code && name.code === code.code ? name : null;
}
/**
 * 원산지 값의 종류: korea 한국 · foreign 확인된 한국 외 국가 · unclear 값은 있는데 어느 나라인지 정할 수 없음 · none 비었음.
 * unclear는 한국산인지 판단할 수 없어 비원산지로 자동 처리하지 않고 확인을 요청한다 (#39 5029ef8 후속 ①)
 */
export function origin_kind(v: string | null | undefined): "korea" | "foreign" | "unclear" | "none" {
  if (!String(v ?? "").trim()) return "none";
  if (is_korea_origin(v)) return "korea";
  return origin_country(v) ? "foreign" : "unclear";
}
/** 수량 있는 품목의 (이름, 확인된 원산지). 확인 전·빈 값은 null */
const shipped_origins = (lines: ProductLine[], acc: AccessoryLine[]) => [
  ...lines.filter((l) => l.qty || l.ctn).map((l) => ({ name: l.p.name_ko, origin: String(l.p.origin_country ?? "").trim() || null, pending: l.p.origin_pending ?? null })),
  ...acc.filter((l) => l.qty).map((l) => ({ name: accessory_label(l.a), origin: String(l.a.origin_country ?? "").trim() || null, pending: l.a.origin_pending ?? null })),
];
/**
 * 한국 외 원산지 품목이 있는 송장에서 원산지를 정할 수 없는 품목 (#39 61b0e0a 재확인 ①: 확인 전 품목을 KOREA 고정값으로 채움).
 * pending: 제품 관리에 원산지 값은 있지만 확인 전(확인 필요·보류 등) → 다른 나라일 수 있어 CI/PL 출력을 막는다.
 * missing: 원산지가 아예 입력되지 않음(부속물품 등) → Country of Origin에서 빼고 안내만 한다 (막지 않음).
 * 한국 외 원산지가 없으면 둘 다 빈 목록 — 예전대로 고정값 KOREA (혜윰 제품은 한국산, 12/07 담당자 결정)
 */
export function origin_undecided(lines: ProductLine[], acc: AccessoryLine[]): { pending: string[]; missing: string[] } {
  const list = shipped_origins(lines, acc);
  if (!list.some((x) => x.origin && !is_korea_origin(x.origin))) return { pending: [], missing: [] };
  return {
    pending: list.filter((x) => !x.origin && x.pending).map((x) => `${x.name}(${x.pending})`),
    missing: list.filter((x) => !x.origin && !x.pending).map((x) => x.name),
  };
}
/**
 * 서류 Country of Origin. 수량 있는 품목의 확인된 원산지가 모두 한국(또는 확인 전)이면 고정값 KOREA,
 * 한국 외 원산지가 있으면 품목 원산지 국가를 모두 적는다 (중국산만 → CHINA, 한국·중국 → KOREA, CHINA).
 * 확인 전 품목은 고정값(KOREA)으로 본다. 외국산 표기 방식은 팀·기업과 확인 중 (#39 7차 재확인 3)
 */
export function doc_origin(doc: Pick<CiplDoc, "origin">, lines: ProductLine[], acc: AccessoryLine[]) {
  const origins = shipped_origins(lines, acc).map((x) => x.origin);
  if (!origins.some((o) => o && !is_korea_origin(o))) return doc.origin;
  // 확인 전 품목은 한국으로 채우지 않는다 — 그런 송장은 origin_undecided로 출력이 막힌다 (#39 61b0e0a 재확인 ①)
  // 국가를 정할 수 없는 값은 적지 않는다(출력은 origin_unclear로 막힘)
  return [...new Set(origins.filter((o): o is string => !!o && origin_kind(o) !== "unclear").map(origin_en))].join(", ");
}

/**
 * 가액을 알 수 없는 무상 원산지 품목 이름: 단가 0(F.O.C)이고 확인된 원산지가 한국인 품목 (#39 61b0e0a 재확인 ③).
 * 6,000유로 기준은 같은 탁송 원산지 물품의 가액이라, 청구액 0인 원산지 품목의 물품가액을 모르면 기준 이하인지 판단할 수 없다
 */
export function free_origin_items(lines: ProductLine[], acc: AccessoryLine[]): string[] {
  return [
    ...lines.filter((l) => (l.qty || l.ctn) && is_foc(l) && String(l.p.origin_country ?? "").trim() && is_korea_origin(l.p.origin_country)).map((l) => l.p.name_ko),
    ...acc.filter((l) => l.qty && is_foc(l) && String(l.a.origin_country ?? "").trim() && is_korea_origin(l.a.origin_country)).map((l) => accessory_label(l.a)),
  ];
}

/**
 * 서류 값. fta: 원산지신고 문안 판단 (fta_decision). 문안을 넣을 때만 CI 아래에 문안·서명자 성명을 넣고,
 * 제품 관리 원산지가 한국이 아닌 품목은 품명 옆에 (Non-originating)을 붙인다 (12/08)
 */
export function form_data(doc: CiplDoc, country: CountryCode, lines: ProductLine[], acc: AccessoryLine[], fta?: FtaDecision | null): DocData {
  const b = doc.buyer, co = doc.shipper, bk = doc.bank;
  // 문안을 켠 송장(fta_decl_for)은 켤 때의 품목·원산지 범위가 지금과 같을 때만 넣는다 (#39 7차 재확인 2)
  // 금액 기준이 있는 협정(EU 등)은 가액을 모르는 무상 원산지 품목이 있으면 문안을 보류한다 (#39 61b0e0a 재확인 ③)
  const decl = !!fta?.add && (!doc.fta_decl_for || fta_on_for(doc, lines, acc) === fta.rule.fta)
    && !(fta.rule.limit_eur != null && free_origin_items(lines, acc).length);
  const origin = doc_origin(doc, lines, acc);
  const non_origin = (v: string | null | undefined) => (decl && !is_korea_origin(v) ? NON_ORIGIN_MARK : "");
  const tel = phone_info(b.phone, country).intl;
  const mf = doc.manufacturer.split("\n").map((x) => x.trim()).filter(Boolean).map((m, i) => `${i + 1}. ${m}`).join("\n");
  const acc_desc = (l: AccessoryLine) => l.en || l.a.name_ko;
  // 팔레트별 PL은 [팔레트 적재]를 켠 송장만 (12/11 요청: 끄면 지금 형식, 팔레트 관련 표시 없음)
  const plan = doc.pallet?.on ? pallet_plan(lines) : { groups: [], total: 0, missing: [] };
  // 부속물품 줄 (pal: 팔레트별 PL이면 Pallet No. "-"와 품목 No.)
  // PL (12/12 요청): 부속물품 표처럼 박스 번호(CTN No.)별 줄. 박스 번호 순서로 놓고, 같은 번호 묶음의 줄은 Box·Dimension·CBM 칸을 세로로 합친다
  // (그 박스에 섞어 담은 물품). 품명 뒤에 "(Case No. 13)" (12/13: 제품 박스(Carton)와 번호가 헷갈리지 않게 부속물품 박스는 Case No.로).
  // Pks/box는 "-". 중량은 물품 중량을 줄 수량 비율로 나눔
  const acc_src = acc.map((l) => l.a);
  const carton = acc_carton_rows(acc_src, doc);
  const row_kg = acc_row_kg(acc, carton);
  const acc_rows = (pal: boolean): DocData["pl"] => {
    const by_id = new Map(acc.map((l, i) => [l.a.option_id, { l, i }]));
    const rows = carton.filter((r) => r.qty > 0 || (by_id.get(r.id)?.l.qty ?? 0) === 0)
      .filter((r, i, all) => r.qty > 0 || all.findIndex((x) => x.id === r.id) === i)
      .map((r, order) => ({ r, order, first: r.nos?.length ? r.nos[0] : Infinity, key: r.nos?.length ? ctn_no_text(r.nos) : "" }))
      .sort((x, y) => x.first - y.first || x.order - y.order);
    // 박스 칸이 있는 줄(박스 묶음의 첫 줄)과 그 박스 수, 묶음 줄 수
    const heads = rows.map(({ r, key }, i) => {
      if (!key || (i > 0 && rows[i - 1].key === key)) return { span: 0, boxes: 0, head: false };
      let span = 0;
      while (i + span < rows.length && rows[i + span].key === key) span++;
      // 수량 0만 든 박스는 박스 수(TOTAL CTN·신고 탭 포장 개수)에 들지 않으므로 박스 수·빈 박스 무게·부피도 넣지 않는다 (PR #64 재검토)
      return { span, boxes: rows.slice(i, i + span).some((x) => x.r.qty > 0) ? r.nos!.length : 0, head: true };
    });
    // 부피는 부속물품 전체 박스 수로 먼저 계산하고 박스 줄에 나눈다 (PR #64 재재검토 ②: 1박스씩 50줄이면 0.041 × 50 = 2.050, "1-50" 한 줄이면 2.025로 달랐음).
    // 줄 값의 합 = 업로드 양식·CI 부속물품 줄과 같은 acc_box_cbm(전체 박스 수)
    const cbm_total = acc_box_cbm(heads.reduce((a, h) => a + h.boxes, 0));
    const cbm_of = split_round(cbm_total, heads.map((h) => h.boxes), 3);
    // 팔레트별 PL의 No.(CI 품목 번호)는 같은 물품이 처음 나오는 줄에만 (12/13: 박스마다 3, 4, 3, 4로 되풀이되지 않게)
    const seen = new Set<string>();
    return rows.map(({ r, key }, i): DocData["pl"][number] => {
      const { l, i: item } = by_id.get(r.id)!;
      const first_of_item = !seen.has(r.id);
      seen.add(r.id);
      const { head, span, boxes } = heads[i];
      const { nw, gw } = row_kg.get(r.key) ?? { nw: 0, gw: 0 };
      return {
        acc: true, hs: hs_display(l.hs), desc: key ? `${acc_desc(l)} (Case No. ${key})` : acc_desc(l), pks: "", box: boxes || "", pack: r.qty, unit: "EA", nw, ...(key ? { case_no: key } : {}),
        gw: boxes ? kg2(gw + acc_box_tare(boxes)) : gw,   // 빈 박스 무게는 그 박스 묶음의 첫 줄에 (12/13)
        dim: boxes ? ACC_BOX_DIM : "", cbm: boxes ? cbm_of[i] : 0,
        how: acc_how(l, boxes, r.qty, { nw, gw }, { shown: cbm_of[i], total: cbm_total }),
        ...(head ? { box_span: span } : key ? { box_merged: true } : {}),
        // 팔레트별 PL이면 부속물품 박스는 팔레트에 없음 → Pallet No. "-" 한 칸으로 합침
        ...(pal ? { item_no: first_of_item ? lines.length + item + 1 : undefined, ...(i === 0 ? { pallet_no: "-", pallet_rows: rows.length } : { pallet_merged: true }) } : {}),
      };
    });
  };
  // 업로드 양식 채우기용 물품별 부속물품 줄 (CI 줄과 같은 순서): 박스 수·부피는 첫 줄에 모아 적고 아래 줄과 병합 (12/08 형식)
  // PR #64 4차 추가 확인: 박스 수·빈 박스 무게·CBM은 그 물품이 맡은 박스(acc_box_owner_counts, 신고서 란과 같은 기준)만큼 그 물품 줄에 적는다.
  // 예전에는 부속물품 전체를 첫 물품 줄에 모아 Case No.별 표시(다른 물품의 박스 번호)와 맞지 않았음. 합계는 같다
  const acc_item_rows: DocData["pl"] = acc.map((l) => {
    const boxes = l.ctn;
    return {
      acc: true, hs: hs_display(l.hs), desc: acc_desc(l), pks: "", box: boxes || "", pack: l.qty, unit: "EA", nw: l.nw,
      case_no: ctn_no_text([...new Set(carton.filter((r) => r.id === l.a.option_id && r.qty > 0).flatMap((r) => r.nos ?? []))].sort((x, y) => x - y)),
      gw: boxes ? kg2(l.gw + acc_box_tare(boxes)) : l.gw,
      dim: boxes ? ACC_BOX_DIM : "", cbm: l.cbm, how: acc_how(l, boxes, l.qty, l, { shown: l.cbm, total: acc_box_cbm(acc.reduce((a, x) => a + x.ctn, 0)) }),
    };
  });
  const product_plain = lines.map((l) => pl_line(false, l.desc, l.hs, "", l.p, l, l.qty));
  const plain = [...product_plain, ...acc_rows(false)];
  const geo = plan.total ? pallet_geometry(doc, lines, plan).geo : null;
  const by_pallet = plan.total ? pl_pallet_rows(lines, plan, geo) : null;
  const pl_rows = by_pallet ? [...by_pallet, ...acc_rows(true)] : plain;
  // 업로드 양식은 CI 줄과 같은 순서(제품 · 물품별 부속물품)로 채운다. 부속물품이 있으면 PL 줄(박스 번호별)과 달라 따로 둔다
  // 팔레트로 선적하면 업로드 양식의 제품 줄 CBM도 팔레트 부피 (PR #64 4차 ①: 기본 PL 1.140 CBM인데 양식은 박스 부피 0.960). 팔레트 묶음 부피를 그 묶음 제품의 박스 수 비율로 나눈다
  const plain_products = by_pallet && geo ? with_pallet_cbm(product_plain, lines, plan, geo) : product_plain;
  const pl_plain = by_pallet || acc.length ? [...plain_products, ...acc_item_rows] : null;
  // 빈 팔레트 무게 (12/11 요청): PL에 팔레트 줄을 적지 않고 품목 G.W도 그대로, TOTAL G.W(와 수출신고서 총중량·업로드 양식 합계)에만 더한다
  const pallet_kg = geo && geo.kg > 0 ? kg2(geo.kg * plan.total) : 0;
  return {
    shipper: [["SHIPPER: ", co.name], ["Registration No: ", co.reg], ["Address: ", co.addr], ["Attn: ", co.attn], ["Tel: ", co.tel], ["E-mail: ", co.email]],
    pl_shipper: [["SHIPPER: ", co.name], ["Registration No: ", co.reg], ["Address: ", co.addr], ["Attn: ", co.attn], ["Tel: ", co.tel], ["E-mail: ", co.email]],
    consignee: [["CONSIGNEE: ", b.company], ["Tax code: ", b.tax_code], ["Address: ", consignee_addr(doc, country)], ["Attn: ", b.contact], ["Tel: ", tel], ["E-mail: ", b.email]],
    bank: [["Bank Account Info:", ""], ["Bank: ", bk.bank], ["Branch: ", bk.branch], ["Bank Address: ", bk.addr], ["Account Name: ", bk.name], ["Account No: ", bk.no], ["SWIFT CODE: ", bk.swift]],
    currency: doc_currency(doc),
    inv_no: doc.inv_no, inv_date: format_date(doc.inv_date, "/"), pl_no: doc.pl_no, pl_date: format_date(doc.pl_date, "-"),
    payment: doc.payment, terms: terms_text(doc, country), notify: doc.notify, pol: doc.pol,
    dest: dest_full(chosen_dest(doc, country).dest || dest_default(doc, country), country),
    pod: dest_full(chosen_dest(doc, country).pod || pod_default(country), country),
    vessel: doc.vessel, sailing: format_date(doc.sailing, "-"),
    remark: `* COUNTRY OF ORIGIN: ${origin}\n* MANUFACTURER:\n${mf}`,
    pl_remark: `* Terms of delivery : ${terms_text(doc, country)}\n* COUNTRY OF ORIGIN: ${origin}\n* MANUFACTURER: \n${mf}`,
    origin,
    marks: doc.marks,
    ...(decl ? { origin_decl: { fta: fta!.rule.fta, text: fta!.rule.text, name: co.attn.trim() } } : {}),
    footer: `${co.name} / ${co.addr}\nTel: ${co.tel} / E-mail: ${co.email}`,
    ci: [
      // 무상 샘플(단가 0으로 정한 제품)도 부속물품처럼 F.O.C 표기 (단가 미정은 저장이 막혀 여기 오지 않음)
      ...lines.map((l) => ({ desc: l.desc + non_origin(l.p.origin_country) + (is_foc(l) ? FOC_NOTE : ""), hs: hs_display(l.hs), unit: "EA", qty: l.qty, price: l.price, amt: l.amt })),
      // 무상 표기는 단가가 0으로 정해졌을 때만 (CI 통화 단가 입력 전인 다른 통화 단가 물품은 무상이 아님, PR #11 리뷰)
      ...acc.map((l) => ({ desc: acc_desc(l) + non_origin(l.a.origin_country) + (is_foc(l) ? FOC_NOTE : ""), hs: hs_display(l.hs), unit: "EA", qty: l.qty, price: l.price, amt: l.amt })),
    ],
    pl: pl_rows,
    ...(pl_plain ? { pl_plain } : {}),
    ...(pallet_kg ? { pallet_kg } : {}),
    ...(plan.total ? { pl_by_pallet: true, pallet_total: plan.total } : {}),
  };
}
