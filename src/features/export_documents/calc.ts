// CI/PL 계산·검사·서류 값 조립 (Claude, 11/30). 화면 없이 쓰는 순수 함수만 둔다.
// 데모(cipl_decl.html)의 계산 규칙을 옮기고, 제품·부속물품 값은 제품 관리 탭 통로에서 받는다.
import { format_hs_code } from "@/features/products/hs_format";
import { ADDRESS_FORMATS, BOX_LIBRARY, COUNTRY_KO, DEST_OPTIONS, MONTHS } from "./defaults";
import type { AccessoryEntry, Buyer, CaseEntry, CiplDoc, CountryCode, SourceAccessory, SourceProduct } from "./types";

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

/** 제품 관리 기본 단가는 통화가 CI 통화와 같을 때만 CI 단가로 쓴다 (다른 통화는 담당자가 CI 통화 단가를 넣어야 함, PR #11 리뷰) */
export const default_price = (x: { unit_price: number | null; currency: string | null }, cur: string) =>
  x.unit_price != null && x.currency === cur ? x.unit_price : null;
const foreign_price_note = (x: { unit_price: number | null; currency: string | null }, cur: string) =>
  x.unit_price != null && x.currency !== cur ? `기본단가 통화 ${x.currency || "미등록"} (${cur} 단가 입력 필요)` : "";

// ---------- 제품 ----------
export type ProductLine = {
  p: SourceProduct; ctn: number; qty: number; price: number; amt: number; nw: number; gw: number; cbm: number; hs: string; desc: string;
  price_pending: boolean;   // 담당자가 단가를 안 넣었고 쓸 수 있는 CI 통화 기본 단가도 없음 → 금액을 정할 수 없음 (서류 저장 막음)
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
    const ctn = num(entry?.ctn);
    const price = num(entry?.price ?? default_price(p, cur) ?? 0);
    const qty = ctn * num(p.units_per_ctn);
    const s = p.ctn_size_cm;
    const cbm = s?.l && s.w && s.h ? (s.l * s.w * s.h / 1e6) * ctn : 0;
    // 단가를 넣지 않았고 CI 통화 기본 단가도 없으면 0으로 찍지 않고 "단가 입력 필요" (무상이면 0을 직접 넣음)
    const price_pending = entry?.price == null && default_price(p, cur) == null;
    return { p, ctn, qty, price, amt: line_amount(qty, price, cur), nw: kg2(ctn * num(p.ctn_net_kg)), gw: kg2(ctn * num(p.ctn_gross_kg)), cbm, hs: hs_of(p), desc: product_desc(p), price_pending, pi_price_check: !!entry?.pi_price_check };
  });
}

// ---------- 부속물품 · 박스 ----------
export const accessory_label = (a: SourceAccessory) => (a.option_name ? `${a.name_ko} · ${a.option_name}` : a.name_ko);

export function accessory_entry(doc: CiplDoc, a: SourceAccessory, first_case: number): AccessoryEntry {
  return doc.accessories[a.option_id] ?? { qty: 0, price: null, case_no: first_case, nw: null, gw: null };
}

export type AccessoryLine = {
  a: SourceAccessory; entry: AccessoryEntry; en: string; hs: string; qty: number; price: number; amt: number;
  nw: number; gw: number; box: number | ""; case_no: number;
  price_pending: boolean;   // 단가를 안 넣었고 CI 통화 기본 단가도 없음. 무상(F.O.C)은 0을 직접 넣었거나 기본 단가가 0일 때만
};

export function accessory_lines(accessories: SourceAccessory[], doc: CiplDoc): AccessoryLine[] {
  const seen = new Set<number>();
  const first_case = doc.cases[0]?.no ?? 1;
  const cur = doc_currency(doc);
  return accessories.map((a) => {
    const entry = accessory_entry(doc, a, first_case);
    const case_no = doc.cases.some((c) => c.no === entry.case_no) ? entry.case_no : first_case;
    const first = !seen.has(case_no);
    seen.add(case_no);
    const qty = num(entry.qty);
    const price = num(entry.price ?? default_price(a, cur) ?? 0);
    return {
      a, entry, case_no, en: a.name_en?.trim() ?? "", hs: hs_of(a), qty, price, amt: line_amount(qty, price, cur),
      nw: kg2(num(entry.nw)), gw: kg2(num(entry.gw)), box: first ? 1 : "",
      price_pending: entry.price == null && default_price(a, cur) == null,
    };
  });
}

export const case_spec = (c: CaseEntry) => BOX_LIBRARY.find((b) => b.id === c.type) ?? null;
export const case_cbm = (c: CaseEntry) => { const s = case_spec(c); return s ? (s.l * s.w * s.h) / 1e6 : 0; };
export const case_gw = (c: CaseEntry, lines: AccessoryLine[]) => lines.filter((l) => l.case_no === c.no).reduce((t, l) => t + l.gw, 0);

// ---------- 바이어 검사 ----------
/** 전화번호 → 형식 맞음 여부와 서류용 국제 형식. 다른 나라 번호(+국가번호)는 그대로 둔다 */
export function phone_info(raw: string, country: CountryCode): { ok: boolean; intl: string } {
  const v = raw.trim();
  if (!v) return { ok: false, intl: "" };
  let d = digits(v);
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

export type BuyerKey = "company" | "line1" | "city" | "postal" | "phone" | "email";
export const BUYER_KEY_LABEL: Record<BuyerKey, string> = { company: "회사명", line1: "주소", city: "도시", postal: "우편번호", phone: "전화번호", email: "이메일" };

export function buyer_check(b: Buyer, country: CountryCode): Record<BuyerKey, string> {
  const f = ADDRESS_FORMATS[country];
  return {
    company: b.company.trim() ? "" : "미입력",
    line1: b.line1.trim() ? "" : "미입력",
    city: b.city.trim() ? "" : "미입력",
    postal: !b.postal.trim() ? "미입력" : f.postal.test(b.postal.trim()) ? "" : `형식 오류 (예: ${f.postal_example})`,
    phone: !b.phone.trim() ? "미입력" : phone_info(b.phone, country).ok ? "" : `형식 오류 (예: ${f.phone_example})`,
    email: !b.email.trim() || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(b.email.trim()) ? "" : "이메일 형식 오류",
  };
}

// ---------- 누락·불일치 ----------
export function cipl_issues(doc: CiplDoc, country: CountryCode, lines: ProductLine[], acc: AccessoryLine[]): string[] {
  const out: string[] = [];
  const cur = doc_currency(doc);
  const bc = buyer_check(doc.buyer, country);
  (Object.keys(bc) as BuyerKey[]).forEach((k) => { if (bc[k]) out.push(`바이어 ${BUYER_KEY_LABEL[k]}: ${bc[k]}`); });
  if (!doc.inv_no.trim()) out.push("Invoice No. 미입력");
  if (!doc.inv_date) out.push("Invoice Date 미입력");
  if (!doc.pl_no.trim()) out.push("Packing List No. 미입력");
  if (!doc.pl_date) out.push("Packing List Date 미입력");
  if (!doc.incoterms.trim()) out.push("Terms of delivery 미입력");
  if (!doc.payment.trim()) out.push("결제조건 (Method and term of payment) 미입력");
  if (!doc.vessel.trim()) out.push("Vessel / Flight 미입력");
  if (!doc.origin.trim()) out.push("Country of Origin 미입력");
  if (!doc.manufacturer.trim()) out.push("Manufacturer 미입력");
  lines.forEach((l) => {
    const n = l.p.name_ko;
    if (!l.ctn) out.push(`${n}: 박스 수 0`);
    if (l.price_pending) out.push(`${n}: ${foreign_price_note(l.p, cur) || "단가 미입력 (무상은 0 입력)"}`);
    if (!l.hs) out.push(l.p.hs_pending ? `${n}: HS Code 확인 전 (제품 관리: ${l.p.hs_pending})` : `${n}: HS Code 미등록`);
    if (!l.p.name_en?.trim()) out.push(`${n}: 영문 품명 미등록 (제품 관리)`);
    if (!l.p.units_per_ctn) out.push(`${n}: 박스당 입수 미등록 (제품 관리)`);
    if (l.p.ctn_net_kg == null || l.p.ctn_gross_kg == null) out.push(`${n}: 박스 순중량·총중량 미등록 (제품 관리)`);
    if (l.gw && l.nw && l.gw < l.nw) out.push(`${n}: 총중량 < 순중량 (불일치)`);
  });
  acc.forEach((l) => {
    const n = `부속물품 "${accessory_label(l.a)}"`;
    if (!l.hs) out.push(l.a.hs_pending ? `${n}: HS Code 확인 전 (제품 관리: ${l.a.hs_pending})` : `${n}: HS Code 확정 필요`);
    if (l.price_pending) out.push(`${n}: ${foreign_price_note(l.a, cur) || "단가 미입력 (무상은 0 입력)"}`);
    if (!l.en) out.push(`${n}: 영문 품명 미입력`);
    if (!l.qty) out.push(`${n}: 수량 0`);
    if (!l.nw) out.push(`${n}: 순중량 미입력`);
    if (!l.gw) out.push(`${n}: 총중량 미입력`);
    else if (l.nw > l.gw) out.push(`${n}: 총중량 < 순중량 (불일치)`);
  });
  return out;
}

/**
 * 서류(엑셀·PDF)에 틀린 숫자가 나가는 경우. 하나라도 있으면 저장을 막는다 (PR #11 리뷰 원칙: 확정된 값만 서류에).
 * 그 밖의 누락(바이어 정보, PL 번호 등)은 cipl_issues로 안내만 하고 막지 않는다 (명세 6장)
 */
export const SHIPPER_LABEL: Record<string, string> = { name: "회사명", reg: "Registration No", addr: "Address", attn: "Attn", tel: "Tel (CI)", pl_tel: "Tel (PL)", email: "E-mail" };
/** 수출자 정보에서 비어 있거나 예전 자리표시([등록번호] 등)가 남은 칸 */
export const shipper_placeholders = (doc: CiplDoc) =>
  Object.entries(doc.shipper)
    // PL Tel은 비우면 CI Tel을 쓰므로 빈 칸은 괜찮다
    .filter(([k, v]) => /^\s*\[.*\]\s*$/.test(String(v)) || (!String(v).trim() && k !== "pl_tel"))
    .map(([k]) => SHIPPER_LABEL[k] ?? k);

export function output_blockers(doc: CiplDoc, lines: ProductLine[], acc: AccessoryLine[]): string[] {
  const out: string[] = [];
  const cur = doc_currency(doc);
  // 수출국을 바꾼 뒤 이전 국가 바이어가 남아 있으면 다른 나라 주소·전화가 CONSIGNEE로 나간다
  if (doc.buyer_from) out.push(`바이어 정보가 ${COUNTRY_KO[doc.buyer_from]} 기준 (수출국 변경 후 바이어 확인 필요)`);
  const ph = shipper_placeholders(doc);
  if (ph.length) out.push(`수출자 정보 미입력: ${ph.join(", ")}`);
  lines.forEach((l) => {
    const n = l.p.name_ko;
    if (!l.ctn) out.push(`${n}: 박스 수 0 (미선적 시 제품 관리에서 선택 해제)`);
    if (l.ctn && !l.p.units_per_ctn) out.push(`${n}: 박스당 입수 미등록, 수량 계산 불가 (제품 관리)`);
    if (l.ctn && (l.p.ctn_net_kg == null || l.p.ctn_gross_kg == null)) out.push(`${n}: 박스 중량 미등록, PL 중량 계산 불가 (제품 관리)`);
    if (l.price_pending) out.push(`${n}: ${foreign_price_note(l.p, cur) ? `${cur} 단가 입력 필요` : "단가 미입력 (무상은 0 입력)"}`);
    if (l.pi_price_check) out.push(`${n}: PI 단가 미반영 (단가 확인 후 입력)`);
  });
  acc.forEach((l) => {
    const n = `부속물품 "${accessory_label(l.a)}"`;
    if (!l.qty) out.push(`${n}: 수량 0`);
    if (l.qty && !l.nw) out.push(`${n}: 순중량 미입력`);
    if (l.qty && !l.gw) out.push(`${n}: 총중량 미입력`);
    if (l.price_pending) out.push(`${n}: ${foreign_price_note(l.a, cur) ? `${cur} 단가 입력 필요` : "단가 미입력 (무상은 0 입력)"}`);
  });
  return out;
}

/** 이 송장에 수량이 저장된 부속물품 수 */
export const saved_accessory_count = (doc: CiplDoc) => Object.values(doc.accessories).filter((e) => Number(e.qty) > 0).length;

/**
 * CI/PL 서류 저장을 막는 문제 전체 (조회 실패 + output_blockers). CI/PL 탭과 수출신고서 탭이 같은 함수를 써서 판단이 어긋나지 않게 한다.
 * 다른 탭 변경(stale)처럼 화면에만 있는 이유는 각 화면이 덧붙인다.
 */
type BlockerSource = { products: SourceProduct[]; accessories: SourceAccessory[]; failed_products: string[]; accessories_available: boolean };

/** 불러온 문서에서 빠진 품목 중 아직 다시 선택되지 않은 것 (부속물품은 조회에 성공했을 때만 판단) */
export const restore_gap = (doc: CiplDoc, source: BlockerSource) =>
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
    ...output_blockers(doc, lines, acc),
  ];
}

// ---------- 서류 값 ----------
export function format_date(iso: string, sep: "/" | "-") {
  const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}${sep}${MONTHS[Number(m[2]) - 1]}${sep}${m[1]}` : iso || "";
}

/** Final Destination은 도시만 고르고 서류에는 ", 국가명"을 붙인다 (싱가포르는 그대로) */
export const dest_city = (v: string, country: CountryCode) =>
  String(v || "").replace(new RegExp(`\\s*,\\s*${ADDRESS_FORMATS[country].country}$`, "i"), "");
export const dest_full = (v: string, country: CountryCode) => {
  const c = dest_city(v, country);
  return !c || DEST_OPTIONS[country].dest.length === 1 ? c : `${c}, ${ADDRESS_FORMATS[country].country}`;
};
export function dest_default(doc: CiplDoc, country: CountryCode) {
  const opts = DEST_OPTIONS[country].dest;
  const city = doc.buyer.city.trim().toUpperCase();
  if (opts.length === 1) return opts[0];
  return opts.includes(city) ? city : city && city !== "SINGAPORE" ? city : opts[0];
}
export const pod_default = (country: CountryCode) => DEST_OPTIONS[country].pod[0];

/** 저장된 도착지·양하항은 지금 국가에서 고른 값일 때만 쓴다 (다른 국가 값이 서류에 찍히지 않게, PR #11 리뷰) */
export function chosen_dest(doc: CiplDoc, country: CountryCode) {
  const own = doc.dest_country === country;
  return { dest: own ? doc.dest : "", pod: own ? doc.pod : "" };
}

export function consignee_address(b: Buyer, country: CountryCode) {
  const f = ADDRESS_FORMATS[country];
  const parts = country === "sg"
    ? [b.line1, b.line2, b.postal ? `SINGAPORE ${b.postal}` : ""]
    : [b.line1, b.line2, [b.postal, b.city].filter(Boolean).join(" "), b.line1 ? f.country : ""];
  return parts.filter(Boolean).join(", ");
}

type Pair = [string, string];
export type DocData = {
  shipper: Pair[]; pl_shipper: Pair[]; consignee: Pair[]; bank: Pair[];
  inv_no: string; inv_date: string; pl_no: string; pl_date: string;
  payment: string; terms: string; notify: string; pol: string; dest: string; pod: string; vessel: string; sailing: string;
  remark: string; pl_remark: string; marks: string; footer: string;
  currency?: string;   // CI 통화. 예전 저장본(스냅숏)에는 없음 → USD
  ci: { desc: string; unit: string; qty: number; price: number; amt: number }[];
  pl: { acc: boolean; hs: string; desc: string; pks: number | ""; box: number | ""; pack: number; unit: string; nw: number; gw: number }[];
};

const FOC_NOTE = " (F.O.C · No Commercial Value)";
/** 무상: 단가를 0으로 정한 경우만 (단가 미정·원화 단가 입력 전은 무상이 아님, PR #11 리뷰) */
export const is_foc = (l: { price_pending: boolean; price: number }) => !l.price_pending && l.price === 0;

export function form_data(doc: CiplDoc, country: CountryCode, lines: ProductLine[], acc: AccessoryLine[]): DocData {
  const b = doc.buyer, co = doc.shipper, bk = doc.bank;
  const tel = phone_info(b.phone, country).intl;
  const mf = doc.manufacturer.split("\n").map((x) => x.trim()).filter(Boolean).map((m, i) => `${i + 1}. ${m}`).join("\n");
  const acc_desc = (l: AccessoryLine) => l.en || l.a.name_ko;
  return {
    shipper: [["SHIPPER: ", co.name], ["Registration No: ", co.reg], ["Address: ", co.addr], ["Attn: ", co.attn], ["Tel: ", co.tel], ["E-mail: ", co.email]],
    pl_shipper: [["SHIPPER: ", co.name], ["Registration No: ", co.reg], ["Address: ", co.addr], ["Attn: ", co.attn], ["Tel: ", co.pl_tel || co.tel], ["E-mail: ", co.email]],
    consignee: [["CONSIGNEE: ", b.company], ["Tax code: ", b.tax_code], ["Address: ", consignee_address(b, country)], ["Attn: ", b.contact], ["Tel: ", tel], ["E-mail: ", b.email]],
    bank: [["Bank Account Info:", ""], ["Bank: ", bk.bank], ["Branch: ", bk.branch], ["Bank Address: ", bk.addr], ["Account Name: ", bk.name], ["Account No: ", bk.no], ["SWIFT CODE: ", bk.swift]],
    currency: doc_currency(doc),
    inv_no: doc.inv_no, inv_date: format_date(doc.inv_date, "/"), pl_no: doc.pl_no, pl_date: format_date(doc.pl_date, "-"),
    payment: doc.payment, terms: doc.incoterms, notify: doc.notify, pol: doc.pol,
    dest: dest_full(chosen_dest(doc, country).dest || dest_default(doc, country), country),
    pod: dest_full(chosen_dest(doc, country).pod || pod_default(country), country),
    vessel: doc.vessel, sailing: format_date(doc.sailing, "-"),
    remark: `* COUNTRY OF ORIGIN: ${doc.origin}\n* MANUFACTURER:\n${mf}`,
    pl_remark: `* Terms of delivery : ${doc.incoterms}\n* COUNTRY OF ORIGIN: ${doc.origin}\n* MANUFACTURER: \n${mf}`,
    marks: doc.marks,
    footer: `${co.name} / ${co.addr}\nTel: ${co.tel} / E-mail: ${co.email}`,
    ci: [
      // 무상 샘플(단가 0으로 정한 제품)도 부속물품처럼 F.O.C 표기 (단가 미정은 저장이 막혀 여기 오지 않음)
      ...lines.map((l) => ({ desc: l.desc + (is_foc(l) ? FOC_NOTE : ""), unit: "Ea", qty: l.qty, price: l.price, amt: l.amt })),
      // 무상 표기는 단가가 0으로 정해졌을 때만 (CI 통화 단가 입력 전인 다른 통화 단가 물품은 무상이 아님, PR #11 리뷰)
      ...acc.map((l) => ({ desc: acc_desc(l) + (is_foc(l) ? FOC_NOTE : ""), unit: "PCS", qty: l.qty, price: l.price, amt: l.amt })),
    ],
    pl: [
      ...lines.map((l) => ({ acc: false, hs: hs_display(l.hs), desc: l.desc, pks: num(l.p.units_per_ctn), box: l.ctn, pack: l.qty, unit: "", nw: l.nw, gw: l.gw })),
      ...acc.map((l) => ({ acc: true, hs: hs_display(l.hs), desc: acc_desc(l), pks: "" as const, box: l.box, pack: l.qty, unit: "PCS", nw: l.nw, gw: l.gw })),
    ],
  };
}
