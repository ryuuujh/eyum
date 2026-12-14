// 12/6 박진혁(개발 묶음 A, E14): 라벨 사업자 소재국 코드(ISO 3166-1 두 글자) 목록과 검사.
// HOME 탭의 국가 목록(features/home/world_countries.ts)과 같은 코드를 쓴다. HOME 파일은 한국어 이름을 브라우저 기능으로 만들고 확장자 없는 가져오기를 써서
// Node 직접 실행 테스트에서 못 읽고 팀 파일과 묶이므로, 코드 문자열만 이 파일에 둔다. 두 목록이 같은지는 테스트(label_party_defaults.test.mjs)가 비교한다.
// 새 라이브러리 없음. 이름(한국어)은 화면에서 Intl.DisplayNames로 만든다(country_label).
const codes = (
  'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ ' +
  'CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR ' +
  'GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP ' +
  'KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT ' +
  'MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW ' +
  'SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG ' +
  'UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW'
).split(' ');

export const iso_country_codes: readonly string[] = codes;
const code_set = new Set(codes);
// 대문자 두 글자이고 목록에 있을 때만 정상 코드. 소문자·공백·"XX"·"ZZ" 같은 값은 정상으로 보지 않는다.
export const is_iso_country = (code: unknown): code is string => typeof code === 'string' && code_set.has(code);

// 화면용 이름: 한국어 국가명(Intl.DisplayNames). 지원하지 않으면 코드만 돌려준다.
let names: Intl.DisplayNames | null | undefined;
export function country_label(code: string): string {
  try { names ??= new Intl.DisplayNames(['ko'], { type: 'region' }); return names.of(code) ?? code; } catch { names = null; return code; }
}
