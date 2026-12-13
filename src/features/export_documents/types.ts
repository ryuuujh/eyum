// CI/PL 탭 데이터 모양 (Claude, 11/30). 수출신고서 탭도 같은 데이터(브라우저 저장)를 읽는다.

// 12/08: CI/PL은 싱가포르·프랑스 외 나라도 고른다 → ISO 3166-1 alpha-2 소문자 (countries.ts). 규칙이 따로 있는 나라는 KnownCountry
export type CountryCode = string;
export type KnownCountry = "sg" | "fr";

/** 제품 관리 탭에서 "수출할 제품"으로 고른 제품 (서류용 칸만) */
export type SourceProduct = {
  pending_fields?: string[];
  code: string;
  name_ko: string;
  name_en: string | null;
  net_content: number | null;
  net_unit: string | null;
  hs6: string | null;            // 숫자만. 제품 관리에서 확인됨(또는 해당 없음)일 때만 값이 있다
  hsk10: string | null;          // 숫자만. 위와 같음
  hs_pending: string | null;     // HS가 있지만 확인 전이면 상태 (예: "보류", "확인 필요")
  // 제품 관리 기본 단가·통화는 받지 않는다 (12/08: CI/PL에서 직접 입력, 제품 관리에서도 뺄 예정)
  origin_country?: string | null; // 제품 관리 완제품 제조국 (원문 그대로, 예: "대한민국"). 확인된 값만. FTA 원산지신고 문안에만 쓴다 (12/08)
  origin_pending?: string | null; // 원산지 값은 있지만 제품 관리에서 확인 전이면 상태 이름 (#39 5차 리뷰: 확인된 원산지만 신고 문안 판단에 씀)
  units_per_ctn: number | null;
  ctn_net_kg: number | null;
  ctn_gross_kg: number | null;
  ctn_size_cm: { l: number | null; w: number | null; h: number | null } | null;
  unit_gross_g?: number | null;   // 팩당 포장 포함 중량(g). 덜 찬 박스 총중량 = 팩 수 × 이 값 + 빈 상자 무게
  // 팔레트 (12/11 요청: 어느 팔레트에 몇 박스, 몇 팔레트). 제품 관리 "팔레트 적재"(팔레트 1개당 박스 수) 값 그대로 (확인 상태는 보지 않음).
  // 가로·세로·단수는 참고로만 보여 준다 (팔레트 수 계산에는 적재 박스 수만 씀)
  pallet_ctn?: number | null;
  pallet_size_cm?: { l: number | null; w: number | null } | null;
  pallet_layers?: number | null;
  // 팔레트 자체(빈 팔레트) 높이 cm · 무게 kg (12/11 제품 관리 packs.pallet.h_cm · weight_kg). CI/PL은 이 값만 쓴다(12/13 CI/PL 팔레트 칸 삭제)
  pallet_h_cm?: number | null;
  pallet_kg?: number | null;
};

/** 부속물품 탭에서 "수출 선택"한 옵션 */
// 12/07 제품 관리 담당 합의: 부속물품도 제품처럼 CTN 단위(입수·CTN 순중량·총중량·크기)로 PL을 계산한다.
// 값은 제품 관리에서 확인된 것(usable)만 쓴다. 부속물품 단가·통화는 서류 탭에서 직접 입력 → 제품 관리 단가·통화는 읽지 않는다
export type SourceAccessory = {
  pending_fields?: string[];     // 값은 있지만 제품 관리에서 확인 전인 칸 이름 (영문명·CTN 입수 등)
  option_id: string;
  name_ko: string;
  option_name: string;
  name_en: string | null;
  hs6: string | null;
  hsk10: string | null;
  hs_pending: string | null;
  // 2026-12-13(제품 관리 결정): 부속물품은 CTN 입수·CTN 순중량·총중량·크기를 받지 않고 개당 순중량(g)과 원산지만 받는다.
  // 통로의 packs.unit.gross_g(칸 unit_weight_g)로 오며, 이름은 gross지만 부속물품은 순중량 값이다. N.W = 개당 순중량 × 수량
  unit_net_g: number | null;
  origin_country?: string | null; // 제품 관리 부속물품 원산지 (원문 그대로). 확인된 값만. FTA 원산지신고 문안에만 쓴다 (12/08)
  origin_pending?: string | null; // 값은 있지만 확인 전이면 상태 이름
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

export type Shipper = { name: string; reg: string; addr: string; attn: string; tel: string; email: string };
export type Bank = { bank: string; branch: string; addr: string; name: string; no: string; swift: string };
/** 미리 등록한 계좌. 목록 순서 = 우선순위 (첫 번째가 새 서류 기본값). 부서·거래마다 다른 계좌를 쓸 수 있다 */
export type BankAccount = Bank & { id: string; label: string };

// price null = 제품 관리 기본 단가 · pi_price_check: PI로 수량은 채웠지만 PI 단가는 반영하지 못함 → 담당자가 단가를 넣을 때까지 저장 막음
// pack: 개 수(EA)로 넣었고 박스당 입수로 나누어떨어지지 않을 때만 둔다 → 가득 찬 박스 + 덜 찬 박스 1개 (ctn = 올림한 박스 수, 12/04 요청)
export type ItemEntry = { ctn: number; price: number | null; pi_price_check?: boolean; pack?: number };
// 부속물품: 개 수(PCS)와 CI 통화 단가만 입력. N.W·G.W는 제품 관리 개당 순중량으로, 박스 수·CBM은 부속물품 박스(45×30×30cm)로 계산 (12/07 · 12/13 개당 순중량 기준으로 바뀜)
export type AccessoryEntry = { qty: number; price: number | null };   // qty: 부속물품 표 줄(acc_cartons) 수량의 합 (12/12)
/** 부속물품 표 한 줄 (12/12): 박스 번호("13", "1-12") · 물품(option_id) · 그 박스(들)에 든 개 수. 같은 번호 여러 줄 = 혼합 박스 */
export type AccCarton = { ctn: string; id: string; qty: number };

export type CiplDoc = {
  dest_country: CountryCode | null;    // dest·pod를 고른 국가 (국가가 바뀌면 비움)
  inv_no: string;
  inv_date: string;                    // YYYY-MM-DD
  pl_no: string;
  pl_date: string;
  incoterms: string;
  legacy_terms: string;  // 12/07 전 저장값의 인도조건 코드+지정 장소 ("DAP LYON"). 그 코드의 장소 칸(DAP → Final Destination) 값과 다르면, 그 칸을 고르거나 [예전 장소 무시]를 누를 때까지 저장 막힘 (#36 2·3차 리뷰)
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
  addr_split_from: string;   // 마지막으로 [주소 분리]한 Address 한 줄. 지금 한 줄과 다르면 아직 안 나눈 것 (#36 리뷰)
  buyer: Buyer;
  shipper: Shipper;
  bank: Bank;
  // 은행 정보를 어디서 가져왔는지: 등록 계좌 id / "manual" = 직접 입력 / null = 아직 고르지 않음(1순위 계좌로 채울 수 있음).
  // 서류에는 bank에 복사된 값이 나간다 (계좌 목록이 나중에 바뀌어도 이 서류 값은 그대로)
  bank_id: string | null;
  // 저장한 문서를 불러왔을 때 그 문서에 있던 제품·부속물품 중 지금 수출 선택에 없는 것 (다시 선택하거나 "제외하고 계속" 전까지 저장 막음)
  restore_missing: RestoreMissing[] | null;
  // 수출국을 바꿨는데 이전 국가 기준 바이어 정보가 남아 있음 → 담당자가 "이 바이어로 계속"·비우기를 고를 때까지 저장 막음
  buyer_from: CountryCode | null;
  no_accessories_ok: boolean;
  // 빈 칸 빨간 표시·누락 목록을 보여 줄지 (12/07 요청: 처음 열면 표시 없이, PI를 반영하거나 [누락 확인]을 누른 뒤부터). 송장(초안)마다 따로
  review_on: boolean;   // 부속물품을 못 불러왔을 때 "이번 송장은 부속물품 없이 작성" 확인 (송장·초안마다 따로, PR #11 3차 리뷰)
  currency: string;                              // CI 통화 (단가·금액 모두 이 통화, 기본 USD)
  items: Record<string, ItemEntry>;              // 제품 code → 박스 수·단가
  accessories: Record<string, AccessoryEntry>;   // 부속물품 option_id → 수량(PCS)·단가
  // 팔레트로 선적 (12/11 요청): on이면 PL CBM을 팔레트 부피(가로 × 세로 × 적재 높이)로, 팔레트 무게를 G.W에 더한다.
  // l·w: 팔레트 크기(cm, 비우면 제품 관리 팔레트 크기), h: 빈 팔레트 높이(cm), kg: 빈 팔레트 1개 무게. 송장마다 따로
  pallet: PalletInfo;
  acc_cartons: AccCarton[];
  // 예전 저장본의 부속물품 혼합 박스 수(acc_boxes, 12/12 전). 박스 번호 줄이 없는 송장을 열면 0박스로 나가지 않게 번호를 다시 배정할 때까지 저장 막힘 안내에 쓴다 (PR #64 3차 ⑥)
  acc_boxes_legacy?: number | null;   // 부속물품 박스 번호별 줄 (45×30×30cm, 12/12). 화면은 같은 번호의 줄을 한 박스로 묶어 보임 (12/13). 줄이 없는 물품은 박스에 넣지 않은 물품
  // FTA 원산지신고 문안을 켠 협정 이름 (예: "한-EU FTA"). null = 끔 (기본, 담당자가 원산지 기준 확인 후 켬. #39 6차 리뷰 C2).
  // 협정 이름으로 저장해 수출국을 바꿔 협정이 달라지면 자동으로 꺼진다 — 같은 협정 안(프랑스 → 독일)에서는 유지 (#39 7차 리뷰 ②). 송장·초안마다 따로
  fta_decl_for: string | null;
  // 문안을 켤 때의 적용 범위: 수량 있는 품목과 그 원산지 (fta_scope). 켠 뒤 품목·원산지가 바뀌면 다시 확인할 때까지 문안을 넣지 않는다 (#39 7차 재확인 2)
  fta_decl_scope: string | null;
};

import type { DocData } from "./calc";

export type PalletInfo = { on: boolean; l: number | null; w: number | null; h: number | null; kg: number | null };

export type RestoreMissing = { kind: "product" | "accessory"; id: string; name: string };

export type Draft = {
  id: string;
  title: string;
  country: CountryCode;
  owner: string;
  saved_at: string;
  status?: "temp" | "saved";   // temp = 임시 저장(검증 없이), saved = 저장(누락 없음 + 확인 담당자). 예전 초안은 없음 → 임시 저장으로 본다
  checked_by?: string;         // 저장 시 입력한 확인 담당자 이름
  doc: CiplDoc;
  product_codes: string[];
  option_ids: string[];
  item_names?: Record<string, string>;
  // "저장"(확인자 입력)한 송장의 서류 값 그대로 (수량·금액·중량·품명). 제품 정보가 나중에 바뀌어도 이 값으로 엑셀·PDF를 만든다 (PR #14 리뷰)
  snapshot?: DocData;   // 제품 code·부속물품 옵션 ID → 이름 (불러올 때 빠진 품목을 이름으로 알리기 위해)
  // 임시 저장할 때마다 새로 정하는 표시. 이 화면이 마지막으로 본 임시 저장인지 알아보는 데 쓴다
  // (#48 415ee43 검토 4: 다른 창이 더 새로 임시 저장한 내용을 결과 저장하며 지우지 않게). 예전 임시 저장은 없음
  save_token?: string;
};

export type LogEntry = { at: string; who: string; msg: string };

/** 초안 목록은 따로 저장한다 (탭 두 개가 열려 있어도 서로 덮어쓰지 않게 매번 저장소에서 다시 읽고 고침) */
export type CiplStore = {
  doc: CiplDoc;
  view: "CI" | "PL";
  fold: { bank: boolean; shipper: boolean };
  log: LogEntry[];
};
