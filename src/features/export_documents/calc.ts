// CI/PL 계산·검사·서류 값 조립 (Claude, 11/30). 화면 없이 쓰는 순수 함수만 둔다.
// 데모(cipl_decl.html)의 계산 규칙을 옮기고, 제품·부속물품 값은 제품 관리 탭 통로에서 받는다.
import { format_hs_code } from "@/features/products/hs_format";
import { addr_country } from "./address";
import { NON_ORIGIN_MARK, is_korea_origin, type FtaDecision } from "./fta_origin";
import { all_countries } from "./countries";
import { MONTHS, ORIGIN, address_format, country_name, dest_options, incoterm_code, terms_place_of } from "./defaults";
import type { AccessoryEntry, Buyer, CiplDoc, CountryCode, SourceAccessory, SourceProduct } from "./types";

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

// ---------- 부속물품 · 박스 ----------
export const accessory_label = (a: SourceAccessory) => (a.option_name ? `${a.name_ko} · ${a.option_name}` : a.name_ko);

export function accessory_entry(doc: CiplDoc, a: SourceAccessory): AccessoryEntry {
  return doc.accessories[a.option_id] ?? { qty: 0, price: null };
}

/**
 * 부속물품은 품목별 박스로 나누지 않고 한 박스(들)에 섞어 담는다 (12/08 결정). 박스 크기는 45×30×30cm 고정, 박스 수는 송장마다(acc_boxes, 기본 1).
 * 빈 혼합 박스 무게는 아직 모름 → G.W에 넣지 않는다 (명세 7장 미정)
 */
export const ACC_BOX_CM = { l: 45, w: 30, h: 30 } as const;
export const ACC_BOX_DIM = `${ACC_BOX_CM.l}×${ACC_BOX_CM.w}×${ACC_BOX_CM.h}`;
export const acc_box_cbm = (boxes: number) => round_to((ACC_BOX_CM.l * ACC_BOX_CM.w * ACC_BOX_CM.h / 1e6) * num(boxes), 3);

/**
 * 부속물품 줄: 수량(PCS)·단가와 품목별 중량. N.W = CTN 순중량 × 수량/CTN 입수, G.W = 개당 포장 포함 중량 × 수량 (없으면 CTN 총중량 × 수량/입수).
 * ctn·cbm은 혼합 박스 수·부피를 수량 있는 첫 줄에만 둔다 (합계와 신고 탭 박스 수가 맞게. 나머지 줄은 0)
 */
export type AccessoryLine = {
  a: SourceAccessory; entry: AccessoryEntry; en: string; hs: string; qty: number; price: number; amt: number;
  nw: number; gw: number; ctn: number; cbm: number;
  price_pending: boolean;   // 단가를 안 넣음 (제품 관리 단가는 쓰지 않음, 12/07). 무상(F.O.C)은 0을 직접 넣었을 때만
};

export function accessory_lines(accessories: SourceAccessory[], doc: CiplDoc): AccessoryLine[] {
  const cur = doc_currency(doc);
  const boxes = Math.max(1, Math.round(num(doc.acc_boxes ?? 1)));
  let box_line = -1;
  const out = accessories.map((a, i) => {
    const entry = accessory_entry(doc, a);
    const qty = Math.max(0, Math.round(num(entry.qty)));
    const price = num(entry.price ?? 0);
    const upc = num(a.units_per_ctn), unit_g = num(a.unit_gross_g);
    const nw = upc > 0 ? kg2(num(a.ctn_net_kg) * qty / upc) : 0;
    const gw = unit_g > 0 ? kg2(unit_g * qty / 1000) : upc > 0 ? kg2(num(a.ctn_gross_kg) * qty / upc) : 0;
    if (box_line < 0 && qty > 0) box_line = i;
    return {
      a, entry, en: a.name_en?.trim() ?? "", hs: hs_of(a), qty, price, amt: line_amount(qty, price, cur),
      nw, gw, ctn: 0, cbm: 0,
      price_pending: entry.price == null,
    };
  });
  if (box_line >= 0) out[box_line] = { ...out[box_line], ctn: boxes, cbm: acc_box_cbm(boxes) };
  return out;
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
const acc_gross_known = (l: AccessoryLine) => !!l.a.unit_gross_g || l.a.ctn_gross_kg != null;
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
  });
  // 부속물품도 제품과 같은 기준 (12/07): 값은 제품 관리에서 확인된 것만 들어온다. 단가는 이 탭에서 직접 입력
  acc.forEach((l) => {
    const n = `부속물품 "${accessory_label(l.a)}"`;
    if (!l.qty) out.push(`${n}: 수량 0`);
    if (l.a.pending_fields?.length) out.push(`${n}: 제품 관리 확인 필요 · ${l.a.pending_fields.join(", ")}`);
    if (l.price_pending) out.push(`${n}: 단가 미입력 (무상은 0 입력)`);
    if (!l.hs) out.push(l.a.hs_pending ? `${n}: HS Code 확인 전 (제품 관리: ${l.a.hs_pending})` : `${n}: HS Code 미등록`);
    if (!l.en) out.push(`${n}: 영문 품명 미등록 (제품 관리)`);
    if (!l.a.units_per_ctn) out.push(`${n}: CTN 입수 미등록, 중량 계산 불가 (제품 관리)`);
    if (l.a.ctn_net_kg == null || (l.a.ctn_gross_kg == null && !l.a.unit_gross_g)) out.push(`${n}: CTN 순중량·총중량 미등록 (제품 관리)`);
    if (acc_gross_known(l) && weight_mismatch(l)) out.push(`${n}: 총중량 < 순중량 (불일치, 제품 관리에서 박스·개당 중량 확인)`);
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
  const unclear = origin_unclear(lines, acc);
  if (unclear.length) out.push(`원산지 국가 확인 필요: ${unclear.join(", ")} (제품 관리에서 국가명으로 입력)`);
  lines.forEach((l) => {
    const n = l.p.name_ko;
    if (!l.qty && !l.ctn) out.push(`${n}: 수량 0 (미선적 시 제품 관리에서 선택 해제)`);
    if ((l.qty || l.ctn) && !l.p.units_per_ctn) out.push(`${n}: 박스당 입수 미등록, 박스 수 계산 불가 (제품 관리)`);
    if ((l.qty || l.ctn) && (l.p.ctn_net_kg == null || l.p.ctn_gross_kg == null)) out.push(`${n}: 박스 중량 미등록, PL 중량 계산 불가 (제품 관리)`);
    if (l.price_pending) out.push(`${n}: 단가 미입력 (무상은 0 입력)`);
    if (l.pi_price_check) out.push(`${n}: PI 단가 미반영 (단가 확인 후 입력)`);
    if ((l.qty || l.ctn) && product_gross_known(l) && weight_mismatch(l)) out.push(`${n}: 총중량 < 순중량 (불일치, 제품 관리에서 박스·개당 중량 확인)`);
  });
  acc.forEach((l) => {
    const n = `부속물품 "${accessory_label(l.a)}"`;
    if (!l.qty) out.push(`${n}: 수량 0`);
    // 박스는 혼합 박스라 입수가 없어도 박스 수는 정해지지만, 품목 중량(CTN 중량 ÷ 입수)을 계산하려면 입수·CTN 중량이 필요하다
    if (l.qty && !l.a.units_per_ctn) out.push(`${n}: CTN 입수 미등록, PL 중량 계산 불가 (제품 관리)`);
    if (l.qty && (l.a.ctn_net_kg == null || (l.a.ctn_gross_kg == null && !l.a.unit_gross_g))) out.push(`${n}: CTN 중량 미등록, PL 중량 계산 불가 (제품 관리)`);
    if (l.price_pending) out.push(`${n}: 단가 미입력 (무상은 0 입력)`);
    if (l.qty && acc_gross_known(l) && weight_mismatch(l)) out.push(`${n}: 총중량 < 순중량 (불일치, 제품 관리에서 박스·개당 중량 확인)`);
  });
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
export type PlPart = { pks: number; box: number; pack: number; nw: number; gw: number; dim: string; cbm: number };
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
  }[];
};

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
  return { acc, hs: hs_display(hs), desc, pks: upc, box: l.ctn, pack, unit, nw: l.nw, gw: l.gw, dim, cbm, ...(parts ? { parts } : {}) };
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
      ...lines.map((l) => ({ desc: l.desc + non_origin(l.p.origin_country) + (is_foc(l) ? FOC_NOTE : ""), hs: hs_display(l.hs), unit: "Ea", qty: l.qty, price: l.price, amt: l.amt })),
      // 무상 표기는 단가가 0으로 정해졌을 때만 (CI 통화 단가 입력 전인 다른 통화 단가 물품은 무상이 아님, PR #11 리뷰)
      ...acc.map((l) => ({ desc: acc_desc(l) + non_origin(l.a.origin_country) + (is_foc(l) ? FOC_NOTE : ""), hs: hs_display(l.hs), unit: "PCS", qty: l.qty, price: l.price, amt: l.amt })),
    ],
    pl: [
      ...lines.map((l) => pl_line(false, l.desc, l.hs, "", l.p, l, l.qty)),
      // 부속물품은 섞어 담은 혼합 박스 (12/08): 품목마다 수량·중량, Pks/box는 "-", Box·Dimension·CBM은 첫 줄에 모아 적고 아래 줄과 병합
      ...acc.map((l, i): DocData["pl"][number] => {
        const boxes = acc.reduce((a, x) => a + x.ctn, 0);
        const head = i === 0;
        return {
          acc: true, hs: hs_display(l.hs), desc: acc_desc(l), pks: "", box: head ? boxes : "", pack: l.qty, unit: "PCS", nw: l.nw, gw: l.gw,
          dim: head && boxes ? ACC_BOX_DIM : "", cbm: head ? acc_box_cbm(boxes) : 0,
          ...(head ? { box_span: acc.length } : { box_merged: true }),
        };
      }),
    ],
  };
}
