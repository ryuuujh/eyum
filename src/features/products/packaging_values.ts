/** 팔레트 설명에서 치수나 단수 대신 명시된 상자 수만 읽는다. */
export function pallet_carton_count(value: string): number | null {
  const text = value.trim();
  // 12/9 PR #46 9차: '28 ± 2 CTN'에서 오차 2를 상자 수로 읽지 않게 오차 표기도 막는다
  // 11차: '허용오차 2 CTN'의 2, '약 30 CTN'처럼 오차 · 범위 · 어림을 뜻하는 말이 붙은 수도 상자 수로 읽지 않는다
  // 12/9 채채 결정: '최대 30 CTN' · 'max 30 CTN' · '30 CTN까지'처럼 한도로 적힌 수도 상자 수로 읽지 않는다
  if (/[<>≤≥~∼～〜±∓]|[+＋]\s*[\/／]?\s*[-−－]|미만|이하|이상|초과|또는|내외|안팎|오차|편차|공차|범위|최대(?!한)|최소(?!한)|최고(?!급)|최저|상한|하한|한도|까지|이내|\b(?:max(?:imum)?|min(?:imum)?|up\s+to|limit|exceed(?:ing)?|or\s+(?:less|more|fewer)|(?:more|less|fewer|greater)\s+than)\b|(?<![가-힣])(?:약|대략)\s*\d|tolerance|deviation|\brange\b|approx|\babout\b|\baround\b|between|\d\s*(?:[-–—/]|부터|에서|to\b)\s*\d/i.test(text)) return null;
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
