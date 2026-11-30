// CI/PL 탭 데이터 모양 (Claude, 11/30). 수출신고서 탭도 같은 데이터(브라우저 저장)를 읽는다.

export type CountryCode = "sg" | "fr";

/** 제품 관리 탭에서 "수출할 제품"으로 고른 제품 (서류용 칸만) */
export type SourceProduct = {
  code: string;
  name_ko: string;
  name_en: string | null;
  net_content: number | null;
  net_unit: string | null;
  hs6: string | null;            // 숫자만
  hsk10: string | null;          // 숫자만
  unit_price: number | null;     // 제품 관리 기본 단가 (USD)
  units_per_ctn: number | null;
  ctn_net_kg: number | null;
  ctn_gross_kg: number | null;
  ctn_size_cm: { l: number | null; w: number | null; h: number | null } | null;
};

/** 부속물품 탭에서 "수출 선택"한 옵션 */
export type SourceAccessory = {
  option_id: string;
  name_ko: string;
  option_name: string;
  name_en: string | null;
  hs6: string | null;
  hsk10: string | null;
  unit_price: number | null;
};

export type Buyer = {
  company: string;
  tax_code: string;
  contact: string;
  line1: string;
  line2: string;
  city: string;
  state: string;
  postal: string;
  phone: string;
  email: string;
};

export type Shipper = { name: string; reg: string; addr: string; attn: string; tel: string; pl_tel: string; email: string };
export type Bank = { bank: string; branch: string; addr: string; name: string; no: string; swift: string };

export type ItemEntry = { ctn: number; price: number | null };   // price null = 제품 관리 기본 단가
export type AccessoryEntry = { qty: number; price: number | null; case_no: number; nw: number | null; gw: number | null };
export type CaseEntry = { no: number; type: string };          // type = BOX_LIB id ('' = 선택 전)

export type CiplDoc = {
  dest_country: CountryCode | null;    // dest·pod를 고른 국가 (국가가 바뀌면 비움)
  inv_no: string;
  inv_date: string;                    // YYYY-MM-DD
  pl_no: string;
  pl_date: string;
  incoterms: string;
  payment: string;
  notify: string;
  pol: string;
  dest: string;
  pod: string;
  vessel: string;
  sailing: string;
  origin: string;
  manufacturer: string;                // 한 줄에 하나
  marks: string;
  addr_raw: string;
  buyer: Buyer;
  shipper: Shipper;
  bank: Bank;
  items: Record<string, ItemEntry>;              // 제품 code → 박스 수·단가
  accessories: Record<string, AccessoryEntry>;   // 부속물품 option_id → 수량·단가·박스·중량
  cases: CaseEntry[];
};

export type Draft = {
  id: string;
  title: string;
  country: CountryCode;
  owner: string;
  saved_at: string;
  doc: CiplDoc;
  product_codes: string[];
  option_ids: string[];
};

export type LogEntry = { at: string; who: string; msg: string };

export type CiplStore = {
  doc: CiplDoc;
  view: "CI" | "PL";
  fold: { bank: boolean; shipper: boolean };
  drafts: Draft[];
  log: LogEntry[];
};
