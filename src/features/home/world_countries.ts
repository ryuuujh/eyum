// 국가 추가 목록: ISO 3166-1 두 글자 국가 코드 전체. 한국어 이름은 브라우저·서버의 Intl.DisplayNames로 만든다.
import { country_name } from "./home_constants";

const codes = (
  "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ " +
  "CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR " +
  "GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP " +
  "KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT " +
  "MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW " +
  "SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG " +
  "UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW"
).split(" ");

/** 영어 국가명 (검색용: 'emirates', 'kenya' 등) */
function english_name(code: string) {
  try {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? "";
  } catch {
    return "";
  }
}

/** 한국어 이름 가나다순 */
export const world_countries = codes
  .map((code) => ({ code, name: country_name(code), english: english_name(code) }))
  .sort((a, b) => a.name.localeCompare(b.name, "ko"));

/** 흔히 쓰는 약칭·다른 이름 → 국가 코드 (두 글자 코드와 다른 것만. 예: UAE는 코드가 AE) */
const aliases: Record<string, string> = {
  uae: "AE",
  uk: "GB",
  usa: "US",
  ksa: "SA",
  prc: "CN",
  rok: "KR",
  한국: "KR",
  남한: "KR",
  영국: "GB",
  미국: "US",
  에미리트: "AE",
  두바이: "AE",
};

/**
 * 국가 검색 (HOME 관련 국가 검색 창과 현지 시각 국가 추가 창이 같이 씀).
 * 찾는 곳: 한국어 이름, 두 글자 코드(KE), 약칭(UAE·UK·USA), 영어 이름(emirates).
 * 순서: 코드·약칭이 딱 맞는 나라 → 이름이 검색어로 시작 → 이름에 포함 → 영어 이름에 포함
 */
export function search_countries(query: string) {
  const text = query.trim().toLowerCase().replace(/\./g, "");
  if (!text) return world_countries;
  const alias = aliases[text];
  const rank = (item: (typeof world_countries)[number]) => {
    const name = item.name.toLowerCase();
    if (item.code.toLowerCase() === text || item.code === alias) return 0;
    if (name.startsWith(text)) return 1;
    if (name.includes(text)) return 2;
    if (item.english.toLowerCase().includes(text)) return 3;
    return 9;
  };
  return world_countries
    .map((item) => ({ item, score: rank(item) }))
    .filter((entry) => entry.score < 9)
    .sort((a, b) => a.score - b.score)
    .map((entry) => entry.item);
}

export const world_country_codes = new Set(codes);
