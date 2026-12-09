/** 팔레트 설명에서 치수나 단수 대신 명시된 상자 수만 읽는다. */
export function pallet_carton_count(value: string): number | null {
  const text = value.trim();
  // 12/9 PR #46 9차: '28 ± 2 CTN'에서 오차 2를 상자 수로 읽지 않게 오차 표기도 막는다
  if (/[<>≤≥~～±∓]|[+＋]\s*[\/／]?\s*[-−－]|미만|이하|이상|초과|또는|\d\s*(?:[-–—/]|부터)\s*\d/.test(text)) return null;
  const integer = '(?:\\d{1,3}(?:,\\d{3})+|\\d+)';
  const plain = new RegExp(`^${integer}$`).test(text);
  const counts = [...text.matchAll(new RegExp(`(?<![\\d.,+-])(${integer})\\s*(?:CTN\\b|상자)(?!당)`, 'gi'))];
  const count = plain ? text : counts.length === 1 ? counts[0][1] : null;
  if (count === null) return null;
  const parsed = Number(count.replaceAll(',', ''));
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

/** 무게 글을 정해진 단위(kg · g) 숫자로 (12/8 채채: 'Net weight: 1,760 g'이 CTN 순중량(kg)에서 제외됨).
 *  천 단위 쉼표 허용, 단위가 다르면 바꿈(1,760 g → 1.76 kg). 숫자 하나 + 단위(없어도 됨)만 읽고, 아니면 null */
export function weight_value(value: string, to: 'kg' | 'g'): string | null {
  const m = value.trim().match(/^(?:(?:N\.?\s*W|G\.?\s*W|net|gross)[^\d]*)?((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)\s*(kg|g)?\s*(?:\/(?!\s*\d).*)?$/i);
  if (!m) return null;
  const n = Number(m[1].replaceAll(',', ''));
  if (!Number.isFinite(n) || n <= 0) return null;
  const unit = (m[2] ?? to).toLowerCase();
  const out = unit === to ? n : unit === 'g' ? n / 1000 : n * 1000;
  return String(Math.round(out * 1e6) / 1e6);
}
