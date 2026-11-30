// CI/PL 계산·검사·서류 값 조립 (Claude, 11/30). 화면 없이 쓰는 순수 함수만 둔다.
// 데모(cipl_decl.html)의 계산 규칙을 옮기고, 제품·부속물품 값은 제품 관리 탭 통로에서 받는다.
import { format_hs_code } from "@/features/products/hs_format";
import { ADDRESS_FORMATS, BOX_LIBRARY, DEST_OPTIONS, MONTHS } from "./defaults";
import type { AccessoryEntry, Buyer, CaseEntry, CiplDoc, CountryCode, SourceAccessory, SourceProduct } from "./types";

const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
export const n2 = (v: number) => num(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const usd = (v: number) => `$ ${n2(v)}`;
const digits = (v: string | null | undefined) => String(v ?? "").replace(/\D/g, "");

/** 서류에 쓰는 HS: 10단위가 있으면 10단위, 없으면 6단위 (숫자만) */
export const hs_of = (x: { hs6: string | null; hsk10: string | null }) => digits(x.hsk10) || digits(x.hs6);
export const hs_display = (v: string) => format_hs_code(v) ?? "";

/** 제품 관리 기본 단가는 USD일 때만 CI 단가로 쓴다 (다른 통화는 담당자가 USD 단가를 넣어야 함, PR #11 리뷰) */
export const default_usd_price = (x: { unit_price: number | null; currency: string | null }) =>
  x.unit_price != null && x.currency === "USD" ? x.unit_price : null;
const foreign_price_note = (x: { unit_price: number | null; currency: string | null }) =>
  x.unit_price != null && x.currency !== "USD" ? `기본 단가가 ${x.currency || "통화 미등록"} 기준이라 USD 단가 입력 필요` : "";

// ---------- 제품 ----------
export type ProductLine = {
  p: SourceProduct; ctn: number; qty: number; price: number; amt: number; nw: number; gw: number; cbm: number; hs: string; desc: string;
};

export function product_desc(p: SourceProduct) {
  const name = p.name_en?.trim() || p.name_ko;
  const net = p.net_content ? ` ${p.net_content}${p.net_unit ?? "g"}` : "";
  return `${name}${net}`;
}

export function product_lines(products: SourceProduct[], doc: CiplDoc): ProductLine[] {
  return products.map((p) => {
    const entry = doc.items[p.code];
    const ctn = num(entry?.ctn);
    const price = num(entry?.price ?? default_usd_price(p) ?? 0);
    const qty = ctn * num(p.units_per_ctn);
    const s = p.ctn_size_cm;
    const cbm = s?.l && s.w && s.h ? (s.l * s.w * s.h / 1e6) * ctn : 0;
    return { p, ctn, qty, price, amt: qty * price, nw: ctn * num(p.ctn_net_kg), gw: ctn * num(p.ctn_gross_kg), cbm, hs: hs_of(p), desc: product_desc(p) };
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
};

export function accessory_lines(accessories: SourceAccessory[], doc: CiplDoc): AccessoryLine[] {
  const seen = new Set<number>();
  const first_case = doc.cases[0]?.no ?? 1;
  return accessories.map((a) => {
    const entry = accessory_entry(doc, a, first_case);
    const case_no = doc.cases.some((c) => c.no === entry.case_no) ? entry.case_no : first_case;
    const first = !seen.has(case_no);
    seen.add(case_no);
    const qty = num(entry.qty);
    const price = num(entry.price ?? default_usd_price(a) ?? 0);
    return {
      a, entry, case_no, en: a.name_en?.trim() ?? "", hs: hs_of(a), qty, price, amt: qty * price,
      nw: num(entry.nw), gw: num(entry.gw), box: first ? 1 : "",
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
    company: b.company.trim() ? "" : "회사명 필요",
    line1: b.line1.trim() ? "" : "도로명·번지 필요",
    city: b.city.trim() ? "" : "도시 필요",
    postal: !b.postal.trim() ? "우편번호 필요" : f.postal.test(b.postal.trim()) ? "" : `형식 오류 (예: ${f.postal_example})`,
    phone: !b.phone.trim() ? "전화번호 필요" : phone_info(b.phone, country).ok ? "" : `형식 오류 (예: ${f.phone_example})`,
    email: !b.email.trim() || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(b.email.trim()) ? "" : "이메일 형식 오류",
  };
}

// ---------- 누락·불일치 ----------
export function cipl_issues(doc: CiplDoc, country: CountryCode, lines: ProductLine[], acc: AccessoryLine[]): string[] {
  const out: string[] = [];
  const bc = buyer_check(doc.buyer, country);
  (Object.keys(bc) as BuyerKey[]).forEach((k) => { if (bc[k]) out.push(`바이어 ${BUYER_KEY_LABEL[k]}: ${bc[k]}`); });
  if (!doc.pl_no.trim()) out.push("Packing List No. 미입력");
  if (!doc.pl_date) out.push("Packing List Date 미입력");
  if (!doc.vessel.trim()) out.push("선박/항공편 미입력 (선적 확정 후 입력)");
  if (!doc.origin.trim()) out.push("Country of Origin 미입력");
  if (!doc.manufacturer.trim()) out.push("Manufacturer 미입력");
  lines.forEach((l) => {
    const n = l.p.name_ko;
    const entry_price = doc.items[l.p.code]?.price;
    if (!l.ctn) out.push(`${n}: 수량 0`);
    if (entry_price == null && foreign_price_note(l.p)) out.push(`${n}: ${foreign_price_note(l.p)}`);
    else if (!l.price) out.push(`${n}: 단가 없음`);
    if (!l.hs) out.push(l.p.hs_pending ? `${n}: HS Code 확인 전 (제품 관리: ${l.p.hs_pending})` : `${n}: HS Code 없음`);
    if (!l.p.name_en?.trim()) out.push(`${n}: 영문 품명 필요 (제품 관리)`);
    if (!l.p.units_per_ctn) out.push(`${n}: 박스당 입수 없음 (제품 관리)`);
    if (l.gw && l.nw && l.gw < l.nw) out.push(`${n}: 총중량 < 순중량 (불일치)`);
  });
  acc.forEach((l) => {
    const n = `부속물품 "${accessory_label(l.a)}"`;
    if (!l.hs) out.push(l.a.hs_pending ? `${n}: HS Code 확인 전 (제품 관리: ${l.a.hs_pending})` : `${n}: HS Code 확정 필요`);
    if (l.entry.price == null && foreign_price_note(l.a)) out.push(`${n}: ${foreign_price_note(l.a)}`);
    if (!l.en) out.push(`${n}: 영문 품명 필요`);
    if (!l.qty) out.push(`${n}: 수량 0`);
    if (!l.gw) out.push(`${n}: 중량 미입력`);
    else if (l.nw > l.gw) out.push(`${n}: 총중량 < 순중량 (불일치)`);
  });
  return out;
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
  ci: { desc: string; unit: string; qty: number; price: number; amt: number }[];
  pl: { acc: boolean; hs: string; desc: string; pks: number | ""; box: number | ""; pack: number; unit: string; nw: number; gw: number }[];
};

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
    inv_no: doc.inv_no, inv_date: format_date(doc.inv_date, "/"), pl_no: doc.pl_no, pl_date: format_date(doc.pl_date, "-"),
    payment: doc.payment, terms: doc.incoterms, notify: doc.notify, pol: doc.pol,
    dest: dest_full(doc.dest || dest_default(doc, country), country), pod: dest_full(doc.pod || pod_default(country), country),
    vessel: doc.vessel, sailing: format_date(doc.sailing, "-"),
    remark: `* COUNTRY OF ORIGIN: ${doc.origin}\n* MANUFACTURER:\n${mf}`,
    pl_remark: `* Terms of delivery : ${doc.incoterms}\n* COUNTRY OF ORIGIN: ${doc.origin}\n* MANUFACTURER: \n${mf}`,
    marks: doc.marks,
    footer: `${co.name} / ${co.addr}\nTel: ${co.tel} / E-mail: ${co.email}`,
    ci: [
      ...lines.map((l) => ({ desc: l.desc, unit: "Ea", qty: l.qty, price: l.price, amt: l.amt })),
      ...acc.map((l) => ({ desc: acc_desc(l) + (l.amt ? "" : " (F.O.C · No Commercial Value)"), unit: "PCS", qty: l.qty, price: l.price, amt: l.amt })),
    ],
    pl: [
      ...lines.map((l) => ({ acc: false, hs: hs_display(l.hs), desc: l.desc, pks: num(l.p.units_per_ctn), box: l.ctn, pack: l.qty, unit: "", nw: l.nw, gw: l.gw })),
      ...acc.map((l) => ({ acc: true, hs: hs_display(l.hs), desc: acc_desc(l), pks: "" as const, box: l.box, pack: l.qty, unit: "PCS", nw: l.nw, gw: l.gw })),
    ],
  };
}
