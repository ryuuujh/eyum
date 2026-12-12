// 동그라미·알약 버튼 안의 ×·+ (2026-12-12 채채: 글자 '×' '+'는 글꼴마다 높이가 달라 버튼 가운데에서 어긋나 보임 → 선 아이콘으로)
export function CloseGlyph({ size = 12 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true" style={{ display: "block" }}>
      <path d="M2.5 2.5l7 7M9.5 2.5l-7 7" />
    </svg>
  );
}

export function PlusGlyph({ size = 12 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true" style={{ display: "block" }}>
      <path d="M6 2v8M2 6h8" />
    </svg>
  );
}
