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
