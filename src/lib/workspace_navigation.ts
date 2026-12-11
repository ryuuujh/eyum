export const countries = [
  { code: "sg", name: "싱가포르" },
  { code: "fr", name: "프랑스" },
] as const;

// country_picker: "top" = 상단 공통 드롭다운(싱가포르·프랑스), "own" = 탭이 상단 바 오른쪽 자리(#top_bar_tools)에 자기 국가 선택을 띄움, "none" = 국가 선택 없음(제품 관리, 12/09)
// (12/08 CI/PL 시범: 나라 이름을 입력해 아무 나라나 고름. 3·4·5번 탭 국가 선택 확대 제안)
export const features = [
  { slug: "products", title: "제품 관리", country_scoped: false, country_picker: "none" },
  { slug: "regulations", title: "식품 규제", country_scoped: true, country_picker: "top" },
  { slug: "labels", title: "라벨링", country_scoped: true, country_picker: "top" },
  { slug: "export_documents", title: "CI/PL", country_scoped: true, country_picker: "own" },
  { slug: "export_declaration", title: "수출신고서", country_scoped: true, country_picker: "own" },
  { slug: "certificates", title: "CoA 번역", country_scoped: true, country_picker: "top" },
  { slug: "login_management", title: "내 계정", country_scoped: false, country_picker: "top" },
] as const;

export type Country = (typeof countries)[number];
export type Feature = (typeof features)[number];
export type CountryQuery = { country?: string | string[] };

export function find_country(value: CountryQuery["country"]) {
  return countries.find((country) => country.code === value);
}

export function workspace_href(path: string, country: Country | undefined) {
  return country ? `${path}?country=${country.code}` : path;
}
