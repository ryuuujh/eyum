// CI/PL 기본값과 선택지 (Claude, 11/30). 혜윰 실제 등록번호·연락처는 코드에 넣지 않고 자리표시로 둔다.
import type { Bank, Buyer, CiplDoc, CiplStore, CountryCode, Shipper } from "./types";

/** Country of Origin 고정값 (12/07: 혜윰 수출품은 모두 한국산) */
export const ORIGIN = "KOREA";

/** 인코텀즈 2020 코드. Terms of delivery에는 코드만 저장하고, 서류에 찍을 때 장소를 붙인다 (calc.ts terms_text, 12/07) */
export const INCOTERM_CODES = ["EXW", "FCA", "FAS", "FOB", "CFR", "CIF", "CPT", "CIP", "DAP", "DPU", "DDP"] as const;
/** 글에서 인코텀즈 코드만 꺼낸다 ("FOB Busan" → "FOB"). 없으면 "" */
export const incoterm_code = (v: string) => String(v ?? "").toUpperCase().match(/\b(EXW|FCA|FAS|FOB|CFR|CIF|CPT|CIP|DAP|DPU|DDP)\b/)?.[1] ?? "";

// 장소 칸: 끝의 국가명만 떼고 나머지는 쉼표가 있어도 그대로 둔다 ("Fos-sur-Mer, Marseille, France" → "FOS-SUR-MER, MARSEILLE", #36 리뷰)
const COUNTRY_TAIL = /,\s*(france|french republic|republic of singapore|singapore|republic of korea|r\.?\s?o\.?\s?korea|south korea|korea)\.?$/i;
/**
 * 앞의 "Port of"·뒤의 "Port"처럼 항구를 꾸미는 말만 뗀다 ("Port of Incheon" → INCHEON, "Incheon Port, Korea" → INCHEON).
 * 이름 안의 PORT는 남긴다 ("Port-la-Nouvelle" → PORT-LA-NOUVELLE, "Port Louis" → PORT LOUIS, #36 4차 리뷰)
 */
export function place_name(v: string) {
  let s = String(v || "").split("\n")[0].replace(/\s+/g, " ").trim().replace(/^(the\s+)?(sea)?port\s+of\s+/i, "");
  while (COUNTRY_TAIL.test(s)) s = s.replace(COUNTRY_TAIL, "").trim();
  s = s.replace(/[\s,]+$/, "").replace(/(?<=\S)\s+(sea)?port$/i, "");
  return s.trim().toUpperCase();
}
/** 적재항 → 선택 목록 값 ("Incheon, Korea" → "INCHEON, R.O.KOREA", "ICN" → 인천공항). 목록에 없으면 "도시, R.O.KOREA" */
export function pol_value(v: string) {
  const city = place_name(String(v || "").replace(/\b(r\.?\s?o\.?\s?korea|republic of korea|south korea|korea)\.?$/i, ""));
  if (!city) return "";
  const hit = POL_OPTIONS.find((o) => o.value.split(",")[0] === city || o.code === city);
  return hit ? hit.value : `${city}, R.O.KOREA`;
}
/**
 * 인도조건 글의 지정 장소 ("CIF Marseille-Fos, France" → "MARSEILLE-FOS", "DDP Lyon Incoterms 2020" → "LYON", "FOB (Busan)" → "BUSAN"). 없으면 ""
 * "FOB (Incoterms 2020)"처럼 Incoterms 표기를 떼고 남은 빈 괄호·기호는 장소가 아니다 (#36 3차 리뷰)
 */
export function terms_place_of(text: string, code: string) {
  const after = String(text ?? "").toUpperCase().split(code.toUpperCase())[1] ?? "";
  const s = after.replace(/\bINCOTERMS?\s*(®|\(R\))?\s*(\d{4})?/gi, "").replace(/[(\[]\s*[)\]]/g, "")
    .replace(/^[\s,:;\-–]+|[\s,:;\-–]+$/g, "").replace(/^[(\[]\s*(.*?)\s*[)\]]$/, "$1");
  return /[A-Z0-9]/.test(s) ? place_name(s) : "";
}

export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** 한국 적재항 (해상 5개 + 인천공항). code는 수출신고서 적재항 코드 */
export const POL_OPTIONS = [
  { value: "BUSAN, R.O.KOREA", code: "KRPUS", name_ko: "부산항", air: false },
  { value: "INCHEON, R.O.KOREA", code: "KRINC", name_ko: "인천항", air: false },
  { value: "GWANGYANG, R.O.KOREA", code: "KRKAN", name_ko: "광양항", air: false },
  { value: "PYEONGTAEK, R.O.KOREA", code: "KRPTK", name_ko: "평택항", air: false },
  { value: "ULSAN, R.O.KOREA", code: "KRUSN", name_ko: "울산항", air: false },
  { value: "INCHEON AIRPORT, R.O.KOREA", code: "ICN", name_ko: "인천공항", air: true },
] as const;

export const DEST_OPTIONS: Record<CountryCode, { dest: string[]; pod: string[] }> = {
  sg: { dest: ["SINGAPORE"], pod: ["SINGAPORE"] },
  fr: {
    dest: ["PARIS", "LYON", "MARSEILLE", "LILLE", "BORDEAUX", "TOULOUSE", "NICE", "NANTES", "STRASBOURG", "LE HAVRE"],
    pod: ["LE HAVRE", "MARSEILLE-FOS", "DUNKERQUE", "PARIS CDG AIRPORT"],
  },
};

export const COUNTRY_KO: Record<CountryCode, string> = { sg: "싱가포르", fr: "프랑스" };

/** 국가별 주소·전화 형식 (우편번호 형식은 구글 주소 데이터 libaddressinput 기준) */
export const ADDRESS_FORMATS: Record<CountryCode, {
  country: string; postal: RegExp; postal_example: string; phone_example: string; calling_code: string;
  line1_hint: string; line2_hint: string; city_hint: string; address_sample: string;
}> = {
  sg: {
    country: "SINGAPORE", postal: /^\d{6}$/, postal_example: "546080", phone_example: "6123 4567", calling_code: "+65",
    line1_hint: "10 Anson Road", line2_hint: "#20-05 International Plaza", city_hint: "Singapore",
    address_sample: "10 Anson Road, #20-05 International Plaza, Singapore 079903",
  },
  fr: {
    country: "FRANCE", postal: /^\d{2} ?\d{3}$/, postal_example: "33380", phone_example: "1 23 45 67 89", calling_code: "+33",
    line1_hint: "12 Rue de la Paix", line2_hint: "Bâtiment B, 3e étage", city_hint: "Paris",
    address_sample: "12 Rue de la Paix, Bâtiment B, 75002 Paris, France",
  },
};

/** 박스 규격 (명세 5장: 제품 관리 탭 등록 여부 미정 → 지금은 CI/PL 안 기본값) */
export const BOX_LIBRARY = [
  { id: "L", name: "대박스", l: 57, w: 42, h: 30 },
  { id: "M", name: "중박스", l: 45, w: 32, h: 15 },
  { id: "S", name: "소박스", l: 30, w: 22, h: 15 },
] as const;

export const blank_buyer = (): Buyer => ({
  company: "", tax_code: "", contact: "", line1: "", line2: "", city: "", state: "", postal: "", phone: "", email: "",
});

/** 혜윰 양식 기본값. 회사명 외 칸은 비워 두고 화면에는 회색 예시만 보인다. 실제 값은 담당자가 넣으면 이 브라우저에 저장된다 */
export const default_shipper = (): Shipper => ({
  name: "HYEYUM", reg: "", addr: "", attn: "", tel: "", email: "",
});

export const blank_bank = (): Bank => ({ bank: "", branch: "", addr: "", name: "", no: "", swift: "" });

const pad = (n: number) => String(n).padStart(2, "0");
export const today_iso = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export function fresh_doc(now = new Date()): CiplDoc {
  return {
    dest_country: null,
    inv_no: `${now.getFullYear()}-${MONTHS[now.getMonth()]}-001`,
    inv_date: today_iso(now),
    pl_no: "", pl_date: "",
    incoterms: "FOB", legacy_terms: "",
    payment: "Payment via T/T within 30 days after receipt of goods.",
    notify: "same as consignee",
    pol: POL_OPTIONS[0].value, dest: "", pod: "", vessel: "", sailing: "",
    // 제조사는 담당자가 확인해 넣기 전까지 비워 둔다 (PR #11 리뷰: 확인 전 값이 확정값처럼 출력되지 않게)
    // 원산지는 혜윰 제품이 모두 한국산이라 KOREA로 고정한다 (12/07 담당자 결정, 화면에서 고칠 수 없음)
    origin: ORIGIN, manufacturer: "", marks: "FRONT AND BACK SIDES",
    addr_raw: "", addr_split_from: "",
    buyer: blank_buyer(), shipper: default_shipper(), bank: blank_bank(), bank_id: null, restore_missing: null,
    buyer_from: null,
    no_accessories_ok: false,
    currency: "USD",
    items: {}, accessories: {},
    cases: [{ no: 1, type: "" }],
  };
}

export const fresh_store = (): CiplStore => ({
  doc: fresh_doc(), view: "CI", fold: { bank: false, shipper: false }, log: [],
});
