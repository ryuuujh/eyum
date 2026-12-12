// 상세 화면 수출 · 물류 구역에 덧붙이는 줄 (12/12). 화면 전용이라 통로 · 할 일에는 영향 없음
export type ExtraRow = { label: string; value: string | null };
/** 팔레트 크기 · 자체 무게: 선택 칸이라 할 일에는 없고 상세 화면에만 보여 준다 */
export function pallet_rows(e: { pallet_l_cm?: number | null; pallet_w_cm?: number | null; pallet_h_cm?: number | null; pallet_layers?: number | null; pallet_kg?: number | null } | null | undefined): ExtraRow[] {
  const size = [e?.pallet_l_cm, e?.pallet_w_cm, e?.pallet_h_cm];
  const size_text = size.some((x) => x != null) ? `${size.map((x) => x ?? '—').join(' × ')} cm` : null;
  const layers = e?.pallet_layers != null ? `${e.pallet_layers}단` : null;
  return [
    { label: '팔레트 자체 크기와 단수', value: [size_text, layers].filter(Boolean).join(', ') || null },
    { label: '팔레트 자체 무게', value: e?.pallet_kg != null ? `${e.pallet_kg} kg` : null },
  ];
}
