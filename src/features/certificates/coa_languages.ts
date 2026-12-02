// CoA 언어·사용 국가 설정 (브라우저·서버 공용).
// 번역 언어를 늘리려면 target_languages에 한 줄 추가한다.

export type LanguageOption = { code: string; label: string; english: string };

/** 번역할 수 있는 언어 */
export const target_languages: LanguageOption[] = [
  { code: "en", label: "영어", english: "English" },
  { code: "fr", label: "프랑스어", english: "French" },
  { code: "ko", label: "한국어", english: "Korean" },
  { code: "zh", label: "중국어", english: "Chinese (Simplified)" },
  { code: "ja", label: "일본어", english: "Japanese" },
  { code: "vi", label: "베트남어", english: "Vietnamese" },
];

/** 원본 언어로 고를 수 있는 언어 */
export const source_languages: LanguageOption[] = [
  ...target_languages,
  { code: "th", label: "태국어", english: "Thai" },
  { code: "id", label: "인도네시아어", english: "Indonesian" },
  { code: "ms", label: "말레이어", english: "Malay" },
  { code: "de", label: "독일어", english: "German" },
  { code: "es", label: "스페인어", english: "Spanish" },
  { code: "it", label: "이탈리아어", english: "Italian" },
];

export function language_label(code: string | null | undefined) {
  if (!code || code === "unknown") return "미확인";
  return source_languages.find((language) => language.code === code)?.label ?? code;
}

export function language_english(code: string) {
  return source_languages.find((language) => language.code === code)?.english ?? code;
}

/**
 * 번역본을 쓸 국가 (사용 목적 기록용. 그 나라 기준에 맞는다는 뜻이 아니다).
 * 두 글자 ISO 코드로 저장하고 화면에만 이름을 보여 준다.
 */
export const use_countries = [
  { code: "SG", name: "싱가포르" },
  { code: "FR", name: "프랑스" },
] as const;

export function country_label(code: string | null | undefined) {
  if (!code) return "선택 안 함";
  return use_countries.find((country) => country.code === code)?.name ?? code;
}

/** 번역 언어를 고르면 처음에 제안하는 사용 국가 (바꿀 수 있음) */
export function suggested_country(target: string, top_country: string | null) {
  if (top_country && ((top_country === "SG" && target === "en") || (top_country === "FR" && target === "fr"))) return top_country;
  if (target === "en") return "SG";
  if (target === "fr") return "FR";
  return null;
}

/**
 * 원본 언어 추정 (글자 모양 규칙). 확실하지 않으면 "unknown" → 담당자가 고른다.
 * 베트남어 같은 라틴 문자 언어는 성조 기호로 구분한다.
 */
export function detect_language(text: string): string {
  const letters = text.replace(/[\s\d\p{P}\p{S}]/gu, "");
  if (letters.length < 20) return "unknown";
  const count = (pattern: RegExp) => (letters.match(pattern) ?? []).length;
  const total = letters.length;
  if (count(/[가-힣]/g) / total > 0.2) return "ko";
  if (count(/[぀-ヿ]/g) / total > 0.1) return "ja";
  if (count(/[一-鿿]/g) / total > 0.3) return "zh";
  if (count(/[฀-๿]/g) / total > 0.2) return "th";
  if (count(/[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/gi) / total > 0.03) return "vi";
  if (count(/[A-Za-zÀ-ÿ]/g) / total > 0.6) {
    const lower = ` ${text.toLowerCase()} `;
    const french = [" le ", " la ", " les ", " des ", " du ", "résultat", "échantillon", "méthode", " analyse ", "é", "è"].filter((word) => lower.includes(word)).length;
    return french >= 3 ? "fr" : "en";
  }
  return "unknown";
}
