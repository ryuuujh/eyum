import type { SharedField } from "@/features/products/share";

export type Hs6Field = Pick<SharedField, "key" | "value" | "raw" | "status" | "status_label" | "usable" | "wait_label">;

export type Hs6Reading =
  | { kind: "not_registered"; status_label: string | null; wait_label: string | null; code: null }
  | { kind: "registered"; value: string; status_label: string; wait_label: string | null; confirmed: boolean; code: string | null };

// 규제 탭 2단계: 제품 관리의 export.hs6 칸을 읽어 화면용으로 정리한다.
// raw가 숫자 6자리이고 confirmed·usable일 때만 확인된 코드(code)로 본다.
export function read_hs6(fields: Hs6Field[] | undefined): Hs6Reading {
  const field = fields?.find((item) => item.key === "export.hs6");
  const value = field?.value?.trim();
  if (!field || !value) {
    return { kind: "not_registered", status_label: field?.status_label ?? null, wait_label: field?.wait_label ?? null, code: null };
  }
  const confirmed = typeof field.raw === "string" && /^\d{6}$/.test(field.raw)
    && field.status === "confirmed" && field.usable === true;
  return {
    kind: "registered", value, status_label: field.status_label, wait_label: field.wait_label, confirmed,
    code: confirmed ? field.raw as string : null,
  };
}

// HS 6자리가 없을 때의 안내. 국가 공통 문구와 국가별 문구를 나눈다.
// ‘조회 대기’는 싱가포르 후보 조회(싱가포르 HS 카드)에만 쓴다. 프랑스는 자동 조회가 없고, CN 8자리 검토는 HS 등록과 관계없이 제품 특성 단계에서 직접 입력한다.
export const hs_missing_notice = "제품 관리에 HS 6자리가 아직 등록되지 않았어요. 기본 서류와 원료 검토는 계속할 수 있어요.";
export const hs_country_notice = {
  sg: "확인된 HS 6자리가 있어야 싱가포르 8자리 후보를 조회할 수 있어요.",
  fr: "필요한 경우 제품 특성 단계에서 CN 8자리와 대조 근거를 직접 입력할 수 있어요.",
} as const;
export type HsNoticeCountry = keyof typeof hs_country_notice;

// 화면에 붙일 짧은 상태 표시. 예: "미등록 · 미확인", "등록 · 확인 필요"
export function hs6_state_label(hs6: Hs6Reading) {
  return `${hs6.kind === "registered" ? "등록" : "미등록"} · ${hs6.status_label ?? "미확인"}`;
}
