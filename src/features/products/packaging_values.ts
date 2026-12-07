/** 팔레트 설명에서 치수나 단수 대신 명시된 상자 수만 읽는다. */
export function pallet_carton_count(value: string): number | null {
  const text = value.trim();
  if (/[<>≤≥~～]|미만|이하|이상|초과|또는|\d\s*(?:[-–—/]|부터)\s*\d/.test(text)) return null;
  const integer = '(?:\\d{1,3}(?:,\\d{3})+|\\d+)';
  const plain = new RegExp(`^${integer}$`).test(text);
  const counts = [...text.matchAll(new RegExp(`(?<![\\d.,+-])(${integer})\\s*(?:CTN\\b|상자)(?!당)`, 'gi'))];
  const count = plain ? text : counts.length === 1 ? counts[0][1] : null;
  if (count === null) return null;
  const parsed = Number(count.replaceAll(',', ''));
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}
