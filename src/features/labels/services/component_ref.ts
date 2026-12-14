// 12/4 박진혁: 구성품 식별. 제품 관리 PR #23(채주현, d3575c2)부터 구성품에 고유 id가 온다.
// - ref: AI 요청·응답·결과 연결용 식별자. id가 있으면 "id:<id>", 없으면 같은 원자료 스냅샷 안에서만 쓰는 순번 "idx:<순번>".
//   순번 식별자는 원자료 서명(source_signature)과 함께 쓰므로 순서·원자료가 바뀌면 이전 결과를 재사용하지 않는다.
// - label: 화면 표시용 이름. 같은 이름 구성품이 둘 이상이면 "소스 (1)", "소스 (2)"처럼 순번을 붙여 구분한다(라벨 문구 자체는 원래 이름 유지).
export type ComponentRef = { ref: string; label: string; name: string; index: number };
export function component_refs(components: { id?: string; name: string }[]): ComponentRef[] {
  const total = new Map<string, number>();
  for (const c of components) total.set(c.name, (total.get(c.name) ?? 0) + 1);
  const seen = new Map<string, number>();
  return components.map((c, index) => {
    const n = (seen.get(c.name) ?? 0) + 1;
    seen.set(c.name, n);
    return { ref: c.id ? `id:${c.id}` : `idx:${index}`, label: (total.get(c.name) ?? 0) > 1 ? `${c.name} (${n})` : c.name, name: c.name, index };
  });
}

// 2026-12-13(담당자 요청 — 회사 전성분표 대조): 원재료 줄의 구성품(떡·분말 소스 등 복합 원재료)은 제품에 들어간 무게가 많은 순서로 쓴다.
//  EU 1169/2011 제18조 제1항·부속서 VII Part E 제1항(복합 원재료는 전체 무게 기준 위치), 싱가포르 식품규정 5(4)(b)(투입 무게 내림차순, 2% 예외 없음).
//  무게 = 수량 × 개당 양(kg·L는 1000배). 모든 구성품이 질량(g·kg)이거나 모두 부피(mL·L)이고 값이 유효할 때만 정렬하고, 섞여 있으면 등록 순서 그대로 둔다(밀도 없이 g·mL 비교 안 함).
//  같은 무게는 등록 순서 유지. 구성품 안 원재료 순서는 배합비를 받지 않으므로(docs/db_rules.md) 제품 관리 등록 순서를 그대로 쓰고 [확인]으로 남긴다.
export function component_order(components: { amount: number; unit: string; quantity: number }[]): number[] {
  const index = components.map((_, i) => i);
  const mass = components.every(c => c.unit === 'g' || c.unit === 'kg'), volume = components.every(c => c.unit === 'mL' || c.unit === 'L');
  if (!mass && !volume) return index;
  const size = components.map(c => c.amount * c.quantity * (c.unit === 'kg' || c.unit === 'L' ? 1000 : 1));
  if (size.some(v => !Number.isFinite(v) || v <= 0)) return index;
  return index.sort((a, b) => size[b] - size[a] || a - b);
}
