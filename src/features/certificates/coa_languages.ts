// CoA 언어·사용 국가 설정 (브라우저·서버 공용).
// 번역 언어를 늘리려면 target_languages에 한 줄 추가한다.
// target_languages는 번역 언어 칸에 늘 보이는 기본 언어이고, source_languages의 나머지 언어는 [+ 언어 추가]로 번역 언어에 넣을 수 있다 (coa_target_select.tsx).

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

/**
 * [+ 언어 추가]에서 검색해 넣을 수 있는 그 밖의 언어. 자동 대조(판정 낱말·날짜 읽기)는 source_languages만 언어별 규칙이 있고,
 * 이 언어들은 숫자·단위·기호·LOT 위주로 대조된다.
 */
export const more_languages: LanguageOption[] = [
  { code: "zh-Hant", label: "중국어(번체)", english: "Chinese (Traditional)" },
  { code: "ar", label: "아랍어", english: "Arabic" },
  { code: "ru", label: "러시아어", english: "Russian" },
  { code: "pt", label: "포르투갈어", english: "Portuguese" },
  { code: "hi", label: "힌디어", english: "Hindi" },
  { code: "fil", label: "필리핀어(타갈로그어)", english: "Filipino (Tagalog)" },
  { code: "nl", label: "네덜란드어", english: "Dutch" },
  { code: "pl", label: "폴란드어", english: "Polish" },
  { code: "tr", label: "튀르키예어", english: "Turkish" },
  { code: "sv", label: "스웨덴어", english: "Swedish" },
  { code: "da", label: "덴마크어", english: "Danish" },
  { code: "no", label: "노르웨이어", english: "Norwegian" },
  { code: "fi", label: "핀란드어", english: "Finnish" },
  { code: "cs", label: "체코어", english: "Czech" },
  { code: "sk", label: "슬로바키아어", english: "Slovak" },
  { code: "hu", label: "헝가리어", english: "Hungarian" },
  { code: "ro", label: "루마니아어", english: "Romanian" },
  { code: "bg", label: "불가리아어", english: "Bulgarian" },
  { code: "el", label: "그리스어", english: "Greek" },
  { code: "uk", label: "우크라이나어", english: "Ukrainian" },
  { code: "hr", label: "크로아티아어", english: "Croatian" },
  { code: "sr", label: "세르비아어", english: "Serbian" },
  { code: "sl", label: "슬로베니아어", english: "Slovenian" },
  { code: "lt", label: "리투아니아어", english: "Lithuanian" },
  { code: "lv", label: "라트비아어", english: "Latvian" },
  { code: "et", label: "에스토니아어", english: "Estonian" },
  { code: "ca", label: "카탈루냐어", english: "Catalan" },
  { code: "is", label: "아이슬란드어", english: "Icelandic" },
  { code: "ga", label: "아일랜드어", english: "Irish" },
  { code: "he", label: "히브리어", english: "Hebrew" },
  { code: "fa", label: "페르시아어", english: "Persian" },
  { code: "ur", label: "우르두어", english: "Urdu" },
  { code: "bn", label: "벵골어", english: "Bengali" },
  { code: "ta", label: "타밀어", english: "Tamil" },
  { code: "te", label: "텔루구어", english: "Telugu" },
  { code: "mr", label: "마라티어", english: "Marathi" },
  { code: "gu", label: "구자라트어", english: "Gujarati" },
  { code: "pa", label: "펀자브어", english: "Punjabi" },
  { code: "ne", label: "네팔어", english: "Nepali" },
  { code: "si", label: "싱할라어", english: "Sinhala" },
  { code: "my", label: "미얀마어", english: "Burmese" },
  { code: "km", label: "크메르어", english: "Khmer" },
  { code: "lo", label: "라오어", english: "Lao" },
  { code: "mn", label: "몽골어", english: "Mongolian" },
  { code: "kk", label: "카자흐어", english: "Kazakh" },
  { code: "uz", label: "우즈베크어", english: "Uzbek" },
  { code: "ka", label: "조지아어", english: "Georgian" },
  { code: "hy", label: "아르메니아어", english: "Armenian" },
  { code: "az", label: "아제르바이잔어", english: "Azerbaijani" },
  { code: "sw", label: "스와힐리어", english: "Swahili" },
  { code: "am", label: "암하라어", english: "Amharic" },
  { code: "af", label: "아프리칸스어", english: "Afrikaans" },
];

/** 고를 수 있는 모든 언어 (목록에 없는 언어는 이름을 직접 적어 'x:이름'으로 넣는다) */
export const all_languages: LanguageOption[] = [...source_languages, ...more_languages];

/** 직접 적어 넣은 언어: 'x:스와힐리어'처럼 이름을 그대로 코드로 쓴다 (AI에는 그 이름을 그대로 전한다) */
export const custom_language_prefix = "x:";
export const custom_language_name_max = 30;
export function custom_language_code(name: string) {
  // 글자 단위로 자른다 (UTF-16 단위로 자르면 확장 문자가 반쪽으로 남아 [추가]가 꺼졌다, 2026-12-11 무작위 시험)
  return `${custom_language_prefix}${Array.from(name.trim().replace(/\s+/g, " ")).slice(0, custom_language_name_max).join("")}`;
}
/** 화면·서버에서 받아들이는 언어 코드인지 (목록의 언어 또는 글자로 된 직접 입력 이름) */
export function is_known_language(code: string) {
  if (all_languages.some((language) => language.code === code)) return true;
  const name = code.startsWith(custom_language_prefix) ? code.slice(custom_language_prefix.length) : "";
  const count = Array.from(name).length;
  return count > 0 && count <= custom_language_name_max && /^[\p{L}\p{M}][\p{L}\p{M} ()'-]*$/u.test(name);
}

/**
 * 검출·불검출·적합·음성 같은 판정 낱말을 자동으로 대조할 수 있는 언어 (coa_document에 낱말이 들어 있는 언어).
 * 그 밖의 언어(러시아어·우크라이나어·아랍어 등)는 판정을 대조하지 못하므로 화면에 '판정 직접 확인'을 띄운다 (PR #22 9차 리뷰)
 */
const judged_languages = new Set([...source_languages.map((language) => language.code), "zh-Hant"]);

/** 원본·번역 언어 중 판정을 자동 대조하지 못하는 언어의 이름 (미확인 언어는 뺀다) */
export function unjudged_languages(codes: (string | null | undefined)[]) {
  const out: string[] = [];
  for (const code of codes) {
    if (!code || code === "unknown" || judged_languages.has(code)) continue;
    const label = language_label(code);
    if (!out.includes(label)) out.push(label);
  }
  return out;
}

export function language_label(code: string | null | undefined) {
  if (!code || code === "unknown") return "미확인";
  if (code.startsWith(custom_language_prefix)) return code.slice(custom_language_prefix.length);
  return all_languages.find((language) => language.code === code)?.label ?? code;
}

export function language_english(code: string) {
  if (code.startsWith(custom_language_prefix)) return code.slice(custom_language_prefix.length);
  return all_languages.find((language) => language.code === code)?.english ?? code;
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
    // 라틴 문자 언어: 언어마다 흔한 낱말이 몇 개 들어 있는지 세어 가장 많은 언어 (전에는 프랑스어가 아니면 모두 영어로 보아
    // 독일어·스페인어·이탈리아어·인도네시아어·말레이어 원본이 '영어'가 되고 번역 언어에서 영어가 빠졌다)
    const lower = ` ${text.toLowerCase().replace(/[\s\p{P}]+/gu, " ")} `;
    const score = (words: string[]) => words.filter((word) => lower.includes(word)).length;
    const scores: [string, number][] = [
      ["fr", score([" le ", " la ", " les ", " des ", " du ", "résultat", "échantillon", "méthode", " analyse ", "è", " et "])],
      ["es", score([" el ", " los ", " las ", " del ", "resultado", "muestra", "método", "análisis", " y ", "fecha", "ñ"])],
      ["it", score([" il ", " gli ", " della ", " dei ", "risultat", "campione", "metodo", "analisi", " di ", "data di"])],
      ["de", score([" der ", " die ", " das ", " und ", "ergebnis", "probe", "methode", "datum", "ß", "ä", "ö", "ü"])],
      ["id", score([" dan ", " yang ", "hasil", "sampel", "metode", "tanggal", "pengujian", "tidak "])],
      ["ms", score([" dan ", " yang ", "keputusan", "sampel", "kaedah", "tarikh", "ujian", "tidak "])],
    ];
    const english = score([" the ", " of ", " and ", "result", "analysis", "sample", " date ", "method", " batch ", " test"]);
    const [best, best_score] = scores.reduce((a, b) => (b[1] > a[1] ? b : a));
    const runner_up = Math.max(...scores.filter(([code]) => code !== best).map(([, value]) => value));
    if (best_score >= 3 && best_score > english && best_score > runner_up) return best;
    // 어느 쪽도 뚜렷하지 않으면 영어가 아닌 언어일 수 있어 담당자·AI가 정하게 둔다
    if (best_score >= 3 && best_score >= english) return "unknown";
    return "en";
  }
  return "unknown";
}
