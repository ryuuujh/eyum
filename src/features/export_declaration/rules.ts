// 수출신고서 작성 안내 규칙 (Claude, 12/01). 데모 cipl_decl.html의 수출신고서 화면을 옮겼다.
// CI/PL 탭과 같은 저장값·계산(export_documents/calc)을 읽기만 한다. 이 탭은 자기 데이터를 갖지 않는다 (명세 4장).
// CI/PL 리뷰에서 정한 원칙을 따른다: 확정된 값만 "복사할 값"으로 보여 주고, 정할 수 없으면 추측하지 않고 보완 필요·유니패스에서 처리로 둔다.
import { country_info } from "@/features/export_documents/countries";
import { POL_OPTIONS } from "@/features/export_documents/defaults";
import { currency_info, form_data, origin_country, type AccessoryLine, type ProductLine } from "@/features/export_documents/calc";
import { is_korea_origin } from "@/features/export_documents/fta_origin";
import type { CiplDoc, CountryCode } from "@/features/export_documents/types";

export type Cell =
  | { kind: "copy"; value: string; why?: string; unit?: string }   // 클릭해서 복사
  | { kind: "code"; code: string; name: string; why?: string }     // 유니패스 목록에서 선택
  | { kind: "unipass"; text: string; why?: string }                // 유니패스에서 조회·채번·자동 계산
  | { kind: "blank"; text?: string }                               // 비워둠
  | { kind: "check"; text: string }                                // 품목마다 유니패스에서 해당 여부를 확인하고 입력 (건너뛰지 않게 안내만)
  | { kind: "fix"; text: string; value?: string };                 // CI/PL 보완 필요 (value: 참고로 보여 줄 CI 입력값)

// 화면은 유니패스처럼 한 줄에 두 칸씩 놓는다. full = 한 줄을 혼자 쓰는 칸 (새 줄에서 시작)
// more = 유니패스에서 한 칸에 같이 있는 입력 (예: 상호/대표자성명). 값 옆에 나란히 보여 준다
export type Field = { label: string; cell: Cell; more?: Cell[]; req?: boolean; help?: string; full?: boolean };
// row_sizes = 줄마다 칸 개수 (예: [3, 2] → 첫 줄 3칸, 둘째 줄 2칸). 없으면 두 칸씩
export type Section = { title: string; fields: Field[]; row_sizes?: number[] };

const copy = (value: string, why?: string, unit?: string): Cell => ({ kind: "copy", value, why, unit });
const code = (c: string, name: string, why?: string): Cell => ({ kind: "code", code: c, name, why });
const unipass = (text: string, why?: string): Cell => ({ kind: "unipass", text, why });
const blank = (text?: string): Cell => ({ kind: "blank", text });
const check = (text: string): Cell => ({ kind: "check", text });
const fix = (text: string, value?: string): Cell => ({ kind: "fix", text, value });

// 목적국 코드·영문 이름: CI/PL 국가 표(countries.ts)에서 (12/08 [국가 선택]으로 싱가포르·프랑스 외 나라도 옴)
const country_code_name = (c: CountryCode): [string, string] => [c.toUpperCase(), (country_info(c)?.en ?? c).toUpperCase()];
const PLACEHOLDER = /^\s*\[.*\]\s*$/;
const INCOTERMS = ["EXW", "FCA", "FAS", "FOB", "CFR", "CIF", "CPT", "CIP", "DAP", "DPU", "DDP"];
const n2 = (v: number) => v.toFixed(2);
const digits = (v: string) => String(v ?? "").replace(/\D/g, "");

/** 단가를 유니패스에 붙여 넣을 글자. 센트로 떨어지지 않으면 소수 4자리까지 (CI와 같은 표기) */
export const price_text = (v: number) => {
  const cents = Math.abs(v * 100 - Math.round(v * 100)) < 1e-6;
  return cents ? v.toFixed(2) : String(Number(v.toFixed(4)));
};

// ---------- 자동 판단 ----------
/** CI 통화 금액 글자 (KRW·JPY는 소수 없이) */
const cur_amt = (v: number, cur: string | undefined) => {
  const c = currency_info(cur);
  return `${c.code} ${v.toLocaleString("en-US", { minimumFractionDigits: c.dp, maximumFractionDigits: c.dp })}`;
};

export function trade_type(total: number, cur = "USD") {
  return total > 0 ? code("11", "일반형태 수출", `CI 금액 ${cur_amt(total, cur)}`) : code("92", "무상견품", "CI 금액 0 (무상 샘플)");
}

// 일람출급이라고 분명히 적은 문구만 LS로 본다 ("일람" 한 단어만으로는 판단하지 않음: "일람 후 3개월 지급"은 기한부)
const SIGHT = /\bat\s+sight\b|\bsight\s+(L\s*\/\s*C|credit)\b|일람\s*출급|일람불/i;
// 기한부 신호: usance·deferred·acceptance, "after sight", 기간(○○ days·months·일·개월), "일람 후", "후 지급", 기한부
const USANCE = /usance|deferred|acceptance|after\s+(sight|b\s*\/\s*l|shipment|invoice)|\d+\s*(days?|months?|weeks?)\b|\d+\s*(일|개월|달|주)|기한부|일람\s*후|후\s*지급|\bD\s*\/\s*[AP]\b/i;

/**
 * 결제방법: 금액 0 → GN, T/T 문구 → TT, 일람출급 L/C("at sight", "일람출급") → LS.
 * 기한부(usance·after sight·○○ days·○개월 후 지급) L/C나 일람·기한부를 알 수 없는 L/C, T/T·L/C가 둘 다 있거나 둘 다 없으면 추측하지 않고 직접 선택
 */
export function pay_method(total: number, payment: string): Cell {
  if (total === 0) return code("GN", "무상거래", "CI 금액 0");
  const lc = /\bL\s*\/\s*C\b|letter\s+of\s+credit|신용장/i.test(payment);
  const tt = /\bT\s*\/\s*T\b|telegraphic|wire\s+transfer|remittance|송금/i.test(payment);
  const why = `CI 결제조건 "${payment || "-"}"`;
  if (tt && !lc) return code("TT", "단순송금방식", why);
  if (lc && !tt) {
    const sight = SIGHT.test(payment);
    const usance = USANCE.test(payment);
    if (sight && !usance) return code("LS", "일람출급 L/C", why);
    return unipass("목록에서 직접 선택", `${why} · ${usance ? "기한부 L/C (LS 아님)" : "일람출급·기한부 불명확"}`);
  }
  return unipass("목록에서 직접 선택", `${why} · T/T·L/C 판정 불가`);
}

/** 적재항: CI/PL 목록 값일 때만 코드로 바꾼다. 목록에 없으면 코드로 바꾸지 않고 CI 값을 그대로 보여 준다 (명세 3장) */
export function port_of(doc: CiplDoc) {
  return POL_OPTIONS.find((o) => o.value === doc.pol) ?? null;
}

export const incoterm_of = (doc: CiplDoc) => {
  const t = String(doc.incoterms || "").trim().split(/\s+/)[0]?.toUpperCase() ?? "";
  return INCOTERMS.includes(t) ? t : "";
};

/**
 * CI/PL을 실제로 작성했는지: 국가를 정했고 제품 수량(개 수·예전 박스 수)이나 부속물품 수량을 하나 이상 넣었을 때.
 * 저장값이 없으면 CI/PL 기본값(오늘 날짜 송장번호·FOB·T/T 등)이 들어 있으므로 신고서 값으로 쓰지 않는다
 */
export const cipl_written = (doc: CiplDoc) =>
  doc.dest_country !== null &&
  (Object.values(doc.items).some((e) => Number(e?.ctn) > 0 || Number(e?.pack) > 0) || Object.values(doc.accessories).some((e) => Number(e?.qty) > 0));   // 제품 수량은 개 수(pack) 또는 예전 박스 수

// ---------- 란 ----------
// origin: 제품 관리에서 확인된 원산지(완제품 제조국·부속물품 원산지), 확인 전·빈 값은 null · origin_pending: 확인 전 상태 이름
export type LaneRow = { desc: string; en: boolean; qty: number; unit: string; price: number; amt: number; origin: string | null; origin_pending: string | null };
export type Lane = {
  hs: string;              // 숫자만. 확인된 HS가 없으면 ""
  hs_note: string;         // 확인 전이면 제품 관리 상태 (예: 보류)
  food: boolean;
  rows: LaneRow[];
  nw: number;
  nw_exact: number;        // 란 품목의 원래 순중량 합(kg, 반올림 전). nw = 이 값의 반올림 (PR #64 4차 ③)
  nw_mg: number;           // 같은 값을 mg 정수로 (더하는 순서와 무관, PR #64 5차 ①)
  boxes: number;
  amt: number;
  // 송장(수량 있는 품목 전체)에 한국 외 원산지가 있음 → 원산지를 모르는 란을 KR(고정값)로 채우지 않는다 (#39 5029ef8 후속 ②)
  shipment_foreign?: boolean;
};

/**
 * 제품·부속물품을 확인된 HS 10단위로 묶는다 (명세 3장).
 * 확인된 HS가 없거나 6단위까지만 확인된 품목은 10단위가 서로 다를 수 있으므로 합치지 않고 품목마다 따로 한 란
 */
export function build_lanes(lines: ProductLine[], acc: AccessoryLine[]): Lane[] {
  const lanes: Lane[] = [];
  // 란 순중량은 원래 중량(부속물품은 개당 순중량 g × 수량)을 란별로 더한 뒤 한 번 반올림한다 (PR #64 4차 ③: 물품마다 나눠 반올림한 값을 더하면
  // 4g·12g 물품의 란 순중량이 목록 순서에 따라 0·0.02 / 0.01·0.01로 달라지고 정상 물품 란이 0이 됨)
  const add = (key: string, hs: string, hs_note: string, food: boolean, row: LaneRow, nw: number, boxes: number) => {
    let lane = key.length === 10 ? lanes.find((l) => l.food === food && l.hs === key) : undefined;
    if (!lane) { lane = { hs, hs_note, food, rows: [], nw: 0, nw_exact: 0, nw_mg: 0, boxes: 0, amt: 0 }; lanes.push(lane); }
    lane.rows.push(row);
    // mg 정수로 더해 순서와 무관하게 (PR #64 5차 ①), 반올림은 마지막에 한 번
    lane.nw_mg += Math.round(nw * 1e6);
    lane.nw_exact = lane.nw_mg / 1e6;
    lane.nw = Math.floor((lane.nw_mg + 5000) / 10000) / 100;
    lane.boxes += boxes;
    lane.amt = Math.round((lane.amt + row.amt) * 100) / 100;
  };
  lines.forEach((l) => add(l.hs, l.hs, l.p.hs_pending ?? "", true,
    { desc: l.desc.toUpperCase(), en: !!l.p.name_en?.trim(), qty: l.qty, unit: "PK", price: l.price, amt: l.amt,
      origin: String(l.p.origin_country ?? "").trim() || null, origin_pending: l.p.origin_pending ?? null }, l.nw, l.ctn));
  acc.forEach((l) => add(l.hs, l.hs, l.a.hs_pending ?? "", false,
    { desc: (l.en || l.a.name_ko).toUpperCase(), en: !!l.en, qty: l.qty, unit: "PC", price: l.price, amt: l.amt,
      origin: String(l.a.origin_country ?? "").trim() || null, origin_pending: l.a.origin_pending ?? null },
    Number(l.a.unit_net_g) > 0 && l.qty > 0 ? (Number(l.a.unit_net_g) * l.qty) / 1000 : 0, l.ctn));
  // CI/PL Country of Origin(doc_origin)과 같은 기준: 수량 있는 품목에 한국 외 원산지 값이 하나라도 있으면 KOREA 고정값을 쓰지 않는다
  const foreign = [...lines.filter((l) => l.qty || l.ctn).map((l) => l.p.origin_country), ...acc.filter((l) => l.qty).map((l) => l.a.origin_country)]
    .some((o) => String(o ?? "").trim() && !is_korea_origin(o));
  lanes.forEach((l) => { l.shipment_foreign = foreign; });
  return lanes;
}

// ---------- 공통사항1 · 공통사항2 · 란사항 ----------
export type DeclInput = {
  doc: CiplDoc; country: CountryCode; lines: ProductLine[]; acc: AccessoryLine[];
  cipl_blocked: boolean;   // CI/PL에 엑셀·PDF 저장을 막는 문제가 있음 → 금액·수량·중량에 기댄 값은 보여 주지 않는다
};

export type DeclData = {
  total: number;
  common1: Section[]; common2: Section[];
  lanes: Lane[];
  gaps: { c1: string[]; c2: string[]; lan: string[] };
};

const AFTER_CIPL = "저장 막힘 해결 후 표시 (상단 목록)";

export function build_declaration({ doc, country, lines, acc, cipl_blocked }: DeclInput): DeclData {
  const D = form_data(doc, country, lines, acc);
  const total = Math.round(D.ci.reduce((a, x) => a + x.amt, 0) * 100) / 100;
  const cur = currency_info(D.currency);   // CI 통화 (CI/PL 단가 머리글에서 고름, #20 리뷰: KRW 송장이 USD로 나옴)
  const gw = Math.round((D.pl.reduce((a, x) => a + x.gw, 0) + (D.pallet_kg ?? 0)) * 100) / 100;   // 팔레트 적재 시 빈 팔레트 무게 포함 (PL TOTAL G.W와 같게, 12/11)
  const boxes = D.pl.reduce((a, x) => a + (Number(x.box) || 0), 0);
  const gaps = { c1: [] as string[], c2: [] as string[], lan: [] as string[] };
  if (cipl_blocked) { gaps.c1.push("CI/PL 저장 막힘 (금액·수량)"); gaps.c2.push("CI/PL 저장 막힘 (중량·포장)"); gaps.lan.push("CI/PL 저장 막힘 (란 값)"); }

  const port = port_of(doc);
  if (!port) gaps.c1.push("적재항 코드 확인 (CI/PL Port of Loading)");
  const buyer = doc.buyer.company.trim();
  // 수출국을 바꾼 뒤 CI/PL에서 바이어를 확인하지 않았으면 이전 나라 회사명이라 복사값으로 주지 않는다 (#25 리뷰)
  const buyer_unconfirmed = !!doc.buyer_from;
  if (buyer_unconfirmed) gaps.c1.push("구매자 상호 (CI/PL 바이어 확인 필요 · 수출국 변경)");
  else if (!buyer) gaps.c1.push("구매자 상호 (CI/PL 바이어 회사명)");
  const reg = doc.shipper.reg.trim();
  const reg_ok = !!reg && !PLACEHOLDER.test(reg);
  if (!reg_ok) gaps.c1.push("수출화주 식별번호 (CI/PL 수출자 Registration No)");
  const [cc, cname] = country_code_name(country);
  const inco = incoterm_of(doc);
  if (!inco) gaps.c1.push("인도조건 (CI/PL Terms of delivery)");
  const fob = inco === "FOB";
  if (inco && !fob) gaps.c2.push("운임·보험료 (FOB가 아님)");
  const payment = pay_method(total, doc.payment);
  // 신용장번호: L/C 결제면 (일람·기한부 상관없이) 번호 입력 안내
  const lc = total > 0 && /\bL\s*\/\s*C\b|letter\s+of\s+credit|신용장/i.test(doc.payment);

  const incoterm_cell: Cell = inco ? code(inco, doc.incoterms, "CI Terms of delivery") : fix("CI/PL Terms of delivery를 인코텀즈로 입력 필요", doc.incoterms || undefined);
  const lc_cell: Cell = cipl_blocked ? fix(AFTER_CIPL) : lc ? unipass("L/C 번호 입력") : blank("L/C 결제 아님");

  // 칸 순서 = 유니패스 공통사항1 화면에서 왼쪽 → 오른쪽, 위 → 아래 (한 줄에 두 칸)
  const common1: Section[] = [
    { title: "", fields: [
      { label: "수출신고번호", req: true, cell: unipass("[채번] 클릭 → 자동 생성") },
      { label: "전송구분", req: true, cell: code("9", "원본") },
    ] },
    { title: "신고인", fields: [
      { label: "신고인부호", req: true, full: true, cell: unipass("목록에서 혜윰 부호 선택"), help: "유니패스 사용자등록 시 \"업체화주직접신고\" 추가하면 부여" },
      { label: "상호/대표자성명", req: true, full: true, cell: copy("혜윰", "상호 · 고정값 (화주 직접 신고)"),
        more: [unipass("대표자성명: 사용자 정보의 대표자명", "기업 확인 전 · 고정값 없음")],
        help: "직접 신고 시 신고인·수출대행자·수출화주 상호 동일" },
    ] },
    { title: "수출대행자", fields: [
      { label: "상호", req: true, full: true, cell: copy("혜윰", "고정값") },
      { label: "수출자구분", req: true, full: true, cell: code("A", "수출대행자가 제조자와 동일", "혜윰이 직접 제조"), help: "A 제조자와 동일 · B 수출대행만 · C 완제품 공급받아 수출 · D 화주와 제조자가 본·지사" },
      { label: "통관고유부호", req: true, cell: unipass("상호 조회 시 자동 입력") },
      { label: "사업장일련번호", cell: blank() },
    ] },
    { title: "수출화주", fields: [
      { label: "상호", cell: copy("혜윰", "고정값") },
      { label: "대표자명", req: true, cell: unipass("신고인 대표자성명과 동일") },
      { label: "식별부호구분", req: true, cell: code("사업자등록번호", "") },
      { label: "식별번호", req: true, cell: reg_ok ? copy(reg, "CI/PL 수출자 Registration No") : fix("CI/PL 수출자 Registration No 입력 필요", reg || undefined) },
      { label: "통관고유부호", req: true, cell: unipass("상호 조회 시 자동 입력") },
      { label: "사업장일련번호", cell: blank() },
      { label: "소재지주소", req: true, full: true, cell: unipass("돋보기로 조회 (사업자등록증 주소)") },
    ] },
    { title: "제조자", row_sizes: [3, 2], fields: [
      { label: "상호", req: true, cell: copy("혜윰", "고정값") },
      { label: "통관고유부호", req: true, cell: unipass("수출화주와 동일") },
      { label: "사업장일련번호", cell: blank() },
      { label: "우편번호", req: true, cell: unipass("수출화주 소재지 우편번호 5자리") },
      { label: "산업단지코드", req: true, cell: code("999", "기타", "고정값") },
    ] },
    { title: "구매자", fields: [
      { label: "상호", req: true, cell: buyer_unconfirmed ? fix("수출국 변경 후 CI/PL에서 바이어 확인 필요")
        : buyer ? copy(buyer, "CI/PL 바이어 회사명") : fix("CI/PL에 바이어 회사명 입력 필요") },
      { label: "구매업체부호", req: true, cell: unipass("돋보기로 조회 · 없으면 해외거래처부호 신청"), help: "업무지원 > 해외거래처부호 > 조회/신청 · 국가·상호·주소 기재된 CI 필요" },
    ] },
    { title: "기본신고사항", fields: [
      { label: "신고세관/과", req: true, cell: unipass("물품 소재지 관할 세관 · 통관지원과"), help: "이전 혜윰 필증: 021-D9 (수원세관) · 고정값 여부 미정" },
      { label: "신고구분", req: true, cell: code("H", "일반 P/L신고 (Paperless)", "고정값") },
      { label: "거래구분", req: true, cell: cipl_blocked ? fix(AFTER_CIPL) : trade_type(total, cur.code), help: "CI 합계 > 0 → 11 · 0 → 92" },
      { label: "수출종류", req: true, cell: code("A", "일반수출", "고정값") },
      { label: "결제방법", req: true, cell: cipl_blocked ? fix(AFTER_CIPL) : payment, help: "T/T → TT · 일람출급(at sight) L/C → LS · 금액 0 → GN · 기한부·불명확 L/C → 직접 선택" },
      { label: "인도조건", req: true, cell: incoterm_cell, help: "CI Terms of delivery의 인코텀즈 (예: FOB BUSAN → FOB)" },
      { label: "목적국", req: true, cell: code(cc, cname, "상단 국가 선택") },
      { label: "적재항", req: true, cell: port ? code(port.code, port.name_ko, `CI Port of Loading "${doc.pol}"`) : fix("적재항 코드 확인 필요", doc.pol || "(비어 있음)") },
      { label: "운송수단", req: true, cell: !port ? fix("적재항 코드 확인 필요") : port.air ? code("40", "항공기", "적재항 인천공항") : code("10", "선박", `적재항 ${port.name_ko}`), help: "인천공항 → 40 항공기 · 그 외 목록 항구 → 10 선박" },
      { label: "운송용기", req: true, cell: !port ? fix("적재항 코드 확인 필요") : port.air ? code("ETC", "기타", "항공") : code("LC", "LCL", "해상 LCL (시연 범위)") },
      { label: "검사희망일", req: true, cell: unipass("출항 전 날짜 선택", doc.sailing ? `출항예정 ${doc.sailing}` : undefined) },
      { label: "물품소재지", req: true, cell: unipass("돋보기로 조회 (물품 보관 주소)") },
      { label: "반입지역", cell: blank() },
      { label: "보세구역부호", cell: blank() },
      { label: "반입번호", cell: blank() },
      { label: "신용장번호", cell: lc_cell },
      { label: "물품상태", req: true, cell: code("N", "신품", "고정값") },
      { label: "환급신청인", cell: blank("환급 신청 시만") },
      { label: "자동간이정액환급신청", req: true, cell: code("NO", "미신청", "해당 없음") },
      { label: "임시개청사전통보여부", req: true, cell: code("N", "아님", "해당 없음") },
      { label: "수출반송사유", full: true, cell: blank() },
    ] },
  ];

  // 칸 순서 = 유니패스 공통사항2 화면 (한 줄에 두 칸). 인도조건은 공통사항1에만 있다
  const common2: Section[] = [
    { title: "", fields: [
      { label: "적용환율", cell: unipass("통화코드 옆 [환율조회] → 자동") },
      { label: "남북교역여부", cell: blank("해당 없음") },
      { label: "총중량", req: true, cell: cipl_blocked ? fix(AFTER_CIPL) : gw ? copy(n2(gw), "PL G.W 합계", "KG") : fix("CI/PL에 총중량 입력 필요"), help: "포장용기 포함 · 소수 둘째 자리" },
      { label: "전체포장개수", req: true, cell: cipl_blocked ? fix(AFTER_CIPL) : boxes ? copy(String(boxes), "PL 박스 수 합계 · 단위 [CT] Carton") : fix("CI/PL에 박스 수 입력 필요"), help: "PL상 총 외포장 개수" },
      { label: "통화코드 · 결제금액", req: true, cell: code(cur.code, cur.name, `CI 통화 · 결제금액은 란사항 입력 후 [수출신고금액계산] → 자동${cipl_blocked ? "" : ` (CI 합계 ${cur_amt(total, cur.code)})`}`) },
      { label: "신고총액", req: true, cell: unipass("[수출신고금액계산] → 자동", cipl_blocked ? AFTER_CIPL : `CI 합계 ${cur_amt(total, cur.code)} 일치 확인`) },
      { label: "운임", cell: !inco ? fix("인도조건 확인 후 (공통사항1)") : fob ? blank("FOB 조건") : fix("운임 확인 필요") },
      { label: "운송보험료", cell: !inco ? fix("인도조건 확인 후 (공통사항1)") : fob ? blank("FOB 조건") : fix("보험료 확인 필요") },
      { label: "컨테이너적입여부", cell: !port ? fix("적재항 코드 확인 필요") : port.air ? code("N", "아님", "항공") : unipass("목록에서 선택", "해상 LCL은 포워더 확인") },
      { label: "화물번호전송구분", cell: blank() },
      { label: "화물관리번호", cell: blank() },
      { label: "화물식별번호(UCR번호)", cell: blank() },
      { label: "컨테이너번호등록", full: true, cell: unipass("컨테이너번호 있을 시 [행추가] 후 입력", "포워더 제공 번호") },
    ] },
    { title: "", fields: [
      { label: "보세운송신고인구분", full: true, cell: code("×", "해당 없음") },
      { label: "보세운송신고인", full: true, cell: blank() },
      { label: "보세운송신고기간", full: true, cell: blank() },
      { label: "선박회사(항공사)", cell: blank("확정 시 입력") },
      { label: "선박명(편명)", cell: doc.vessel.trim() ? copy(doc.vessel.trim(), "CI Vessel") : blank("선적 확정 후 (CI에도 입력)") },
      { label: "출항예정일자", cell: doc.sailing ? copy(digits(doc.sailing), `CI Sailing on ${doc.sailing}`) : blank("선적 확정 후") },
      { label: "적재예정보세구역", cell: blank() },
      { label: "신고인기재란", full: true, cell: blank() },
    ] },
  ];

  const lanes = build_lanes(lines, acc);
  lanes.forEach((l, i) => {
    const no = i + 1;
    if (!l.hs) gaps.lan.push(`${no}란 HS ${l.hs_note ? `확인 전 (${l.hs_note})` : "미확정"}`);
    else if (l.hs.length !== 10) gaps.lan.push(`${no}란 HS 10단위 확정`);
    l.rows.filter((r) => !r.en).forEach((r) => gaps.lan.push(`${no}란 "${r.desc}" 영문 품명`));
  });
  if (!doc.inv_no.trim()) gaps.lan.push("송장부호 (CI/PL Invoice No.)");
  // 원산지국가는 란 품목의 원산지를 따른다 (#39 61b0e0a 재확인 ②). 정할 수 없는 란은 확인 대상으로
  lanes.forEach((l, i) => { const o = lane_origin(l, doc); if (o.kind === "fix") gaps.lan.push(`${i + 1}란 원산지국가 (${o.text})`); });

  return { total, common1, common2, lanes, gaps };
}

/**
 * 란의 원산지국가 (#39 61b0e0a 재확인 ②: 중국산만 담아도 CI Country of Origin "KOREA" 고정값으로 KR이 나옴).
 * 수량 있는 품목의 확인된 원산지에 한국 외 국가가 없으면 예전대로 CI Country of Origin(KOREA 고정) → KR.
 * 한국 외 원산지가 있으면 그 국가가 하나로 정해질 때만 그 국가 코드, 확인 전 품목이 섞였거나 원산지가 서로 다르거나 코드를 모르면 확인 대상
 */
export function lane_origin(lane: Lane, doc: CiplDoc): Cell {
  const rows = lane.rows.some((r) => r.qty) ? lane.rows.filter((r) => r.qty) : lane.rows;
  // 다른 란에 한국 외 원산지가 있는 송장이면, 원산지를 모르는 란도 KR로 채우지 않고 확인 대상 (#39 5029ef8 후속 ②: 별도 란으로 나뉘면 KR이 뜸)
  if (lane.shipment_foreign && rows.some((r) => !r.origin)) {
    const unknown = rows.filter((r) => !r.origin);
    return fix(`란 품목 원산지 확인 필요: ${unknown.map((r) => `${r.desc}(${r.origin_pending ?? "미입력"})`).join(", ")}`);
  }
  if (!rows.some((r) => r.origin && !is_korea_origin(r.origin))) {
    const origin = doc.origin.trim();
    return /^(KOREA|REPUBLIC OF KOREA|R\.?O\.?KOREA|SOUTH KOREA)$/i.test(origin)
      ? code("KR", "대한민국", `CI Country of Origin "${origin}"`) : fix("CI/PL Country of Origin 확인 필요", origin || undefined);
  }
  const unknown = rows.filter((r) => !r.origin);
  if (unknown.length) return fix(`란 품목 원산지 확인 필요: ${unknown.map((r) => `${r.desc}(${r.origin_pending ?? "미입력"})`).join(", ")}`);
  const found = rows.map((r) => ({ raw: r.origin as string, c: origin_country(r.origin) }));
  const missing = found.filter((x) => !x.c);
  if (missing.length) return fix("원산지 국가 코드 확인 필요 (제품 관리 원산지 값)", missing.map((x) => x.raw).join(", "));
  const codes = [...new Set(found.map((x) => x.c!.code))];
  if (codes.length > 1) return fix(`한 란에 원산지가 다른 품목 (${[...new Set(found.map((x) => x.c!.en))].join(", ")}) — 원산지별 란 구분은 관세사 확인`);
  const c = found[0].c!;
  return code(c.code.toUpperCase(), c.ko, `제품 관리 원산지 "${[...new Set(found.map((x) => x.raw))].join(", ")}"`);
}

/** 고른 란의 칸. 유니패스 란사항 화면처럼 위(품목·중량·가격)와 아래(송장·원산지) 두 구역 */
export function lane_fields(lane: Lane, no: number, count: number, doc: CiplDoc, cipl_blocked: boolean): Section[] {
  const single = lane.rows.length === 1 ? lane.rows[0] : null;
  const all_en = lane.rows.every((r) => r.en);
  const hs_cell: Cell = !lane.hs
    ? fix(lane.hs_note ? `HS 확인 전 (제품 관리: ${lane.hs_note})` : "HS 미확정 (제품 관리에서 확정)")
    : lane.hs.length !== 10 ? fix("제품 관리에서 HSK 10단위 확정 필요", lane.hs)
    : copy(lane.hs, `제품 관리 HS · 란번호 ${String(no).padStart(3, "0")} / 총란수 ${String(count).padStart(3, "0")}`);
  return [
    { title: "", fields: [
      { label: "HS부호", req: true, cell: hs_cell, help: "10단위 입력 · 세번부호별 란 구분" },
      { label: "자동선적여부", cell: blank() },
      // 수출물품명은 관세율표 품명이라 CI 품명으로 채우지 않는다 (식품은 이전 필증 기준 FOOD)
      { label: "수출물품명", req: true, full: true, cell: lane.food ? copy("FOOD", "이전 혜윰 필증 기준 · 관세율표 품명 전환 여부 미정")
        : unipass("HS 조회 결과의 관세율표 품명 (영문)", "CI 품명 아님"), help: "관세율표 품명 (영문)" },
      { label: "거래품명", req: true, full: true, cell: single ? (single.en ? copy(single.desc, "단일 품목 란 → CI 품명") : fix("영문 품명 필요 (제품 관리)"))
        : lane.food ? copy("FOOD", "여러 품목 란 · 이전 혜윰 필증 기준") : !all_en ? fix("영문 품명 필요 (제품 관리)") : unipass("대표 품명 영문 입력"), help: "CI 등 무역서류 품명 (영문)" },
      { label: "상표명", full: true, cell: copy("NO", "이전 혜윰 필증 기준") },
      { label: "순중량/단위", req: true, cell: cipl_blocked ? fix(AFTER_CIPL)
        // 원래 순중량이 0.01kg 미만인 란(예: 4g, 5~9g 물품 하나)은 반올림 값(0 또는 0.01)으로 적지 않고 실제 값을 보여 확인하게 한다
        // (명세와 같은 기준 — 반올림 값이 0일 때만이 아님, PR #64 5차 ③. 유니패스에 넣을 자릿수는 확인 전)
        : lane.nw_mg > 0 && lane.nw_mg < 10000 ? fix(`실제 ${Number(lane.nw_exact.toFixed(4))}kg (0.01kg 미만) — 유니패스에 넣을 값 확인`)
        : lane.nw ? copy(n2(lane.nw), "란 품목 원래 순중량 합을 반올림 · 단위 KG", "KG") : fix("CI/PL에 순중량 입력 필요"), help: "포장용기 제외 중량" },
      { label: "신고가격", req: true, cell: unipass("자동 입력", cipl_blocked ? undefined : `CI ${cur_amt(lane.amt, doc.currency)}`) },
      { label: "포장개수", cell: cipl_blocked ? fix(AFTER_CIPL) : lane.boxes ? copy(String(lane.boxes), "란 품목 PL 박스 수 합 · 단위 [CT]") : blank("포장개수 0") },
      { label: "신고수량", cell: check("HS별 수량단위 확인 · 지정 시 해당 단위로 입력") },
    ] },
    { title: "", fields: [
      { label: "재수출면세물품", full: true, cell: blank("해당 없음") },
      { label: "송장부호", cell: doc.inv_no.trim() ? copy(doc.inv_no.trim(), "CI Invoice No.") : fix("CI/PL Invoice No. 입력 필요") },
      { label: "Attach여부", req: true, cell: code(lane.rows.length > 99 ? "Y" : "N", "", `모델·규격 ${lane.rows.length}행 (99행 초과 시 Y)`) },
      { label: "원산지국가", req: true, cell: lane_origin(lane, doc) },
      { label: "원산지결정기준", cell: check("기재 대상 여부 확인 · 해당 시 선택") },
      { label: "원산지표시여부", cell: check("기재 대상 여부 확인 · 해당 시 선택") },
      { label: "원산지증명서발급구분", req: true, cell: unipass("목록에서 선택 (관세사 확인)") },
    ] },
  ];
}
