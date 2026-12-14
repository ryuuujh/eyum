// HOME 현지 시각 [+ 국가 추가] 창의 지역 칸 검색용 표 (국가를 고른 뒤 그 나라 안에서만 찾음).
// 지역마다 시각이 다른 나라(미국·캐나다·멕시코·브라질·호주·러시아·인도네시아 등)의 주요 도시와 주(州)·섬.
// 일정 장소(바이어·박람회·상담회 등)의 도시·주 이름으로 찾으면 시간대가 자동으로 정해지고 '미국(휴스턴)', '미국(텍사스)'처럼 들어간다.
// 표에 없으면 지역 목록에서 고른다. 시간대는 같은 시각 지역의 대표 시간대를 쓴다.
// 주 안에서 시각이 갈리는 곳(텍사스 엘패소, 플로리다 서쪽 끝 등)은 주 대부분의 시각을 쓴다.

export type WorldCity = { name: string; english: string; country_code: string; timezone: string; kind: "city" | "state" | "island" };

const table: [name: string, english: string, country_code: string, timezone: string][] = [
  // 미국 동부
  ["뉴욕", "New York", "US", "America/New_York"],
  ["워싱턴 D.C.", "Washington", "US", "America/New_York"],
  ["보스턴", "Boston", "US", "America/New_York"],
  ["필라델피아", "Philadelphia", "US", "America/New_York"],
  ["애틀랜타", "Atlanta", "US", "America/New_York"],
  ["마이애미", "Miami", "US", "America/New_York"],
  ["올랜도", "Orlando", "US", "America/New_York"],
  ["탬파", "Tampa", "US", "America/New_York"],
  ["디트로이트", "Detroit", "US", "America/New_York"],
  ["샬럿", "Charlotte", "US", "America/New_York"],
  ["롤리", "Raleigh", "US", "America/New_York"],
  ["피츠버그", "Pittsburgh", "US", "America/New_York"],
  ["볼티모어", "Baltimore", "US", "America/New_York"],
  ["클리블랜드", "Cleveland", "US", "America/New_York"],
  ["콜럼버스", "Columbus", "US", "America/New_York"],
  ["인디애나폴리스", "Indianapolis", "US", "America/New_York"],
  ["뉴어크", "Newark", "US", "America/New_York"],
  ["서배너", "Savannah", "US", "America/New_York"],
  ["노퍽", "Norfolk", "US", "America/New_York"],
  // 미국 중부
  ["시카고", "Chicago", "US", "America/Chicago"],
  ["휴스턴", "Houston", "US", "America/Chicago"],
  ["댈러스", "Dallas", "US", "America/Chicago"],
  ["오스틴", "Austin", "US", "America/Chicago"],
  ["샌안토니오", "San Antonio", "US", "America/Chicago"],
  ["뉴올리언스", "New Orleans", "US", "America/Chicago"],
  ["미니애폴리스", "Minneapolis", "US", "America/Chicago"],
  ["캔자스시티", "Kansas City", "US", "America/Chicago"],
  ["세인트루이스", "St. Louis", "US", "America/Chicago"],
  ["내슈빌", "Nashville", "US", "America/Chicago"],
  ["멤피스", "Memphis", "US", "America/Chicago"],
  ["밀워키", "Milwaukee", "US", "America/Chicago"],
  ["오클라호마시티", "Oklahoma City", "US", "America/Chicago"],
  // 미국 산악
  ["덴버", "Denver", "US", "America/Denver"],
  ["솔트레이크시티", "Salt Lake City", "US", "America/Denver"],
  ["앨버커키", "Albuquerque", "US", "America/Denver"],
  ["보이시", "Boise", "US", "America/Denver"],
  ["피닉스", "Phoenix", "US", "America/Phoenix"],
  ["투손", "Tucson", "US", "America/Phoenix"],
  // 미국 서부
  ["LA", "Los Angeles", "US", "America/Los_Angeles"],
  ["샌프란시스코", "San Francisco", "US", "America/Los_Angeles"],
  ["시애틀", "Seattle", "US", "America/Los_Angeles"],
  ["샌디에이고", "San Diego", "US", "America/Los_Angeles"],
  ["라스베이거스", "Las Vegas", "US", "America/Los_Angeles"],
  ["포틀랜드", "Portland", "US", "America/Los_Angeles"],
  ["새너제이", "San Jose", "US", "America/Los_Angeles"],
  ["새크라멘토", "Sacramento", "US", "America/Los_Angeles"],
  ["롱비치", "Long Beach", "US", "America/Los_Angeles"],
  ["어바인", "Irvine", "US", "America/Los_Angeles"],
  ["앵커리지", "Anchorage", "US", "America/Anchorage"],
  ["호놀룰루", "Honolulu", "US", "Pacific/Honolulu"],
  // 캐나다
  ["토론토", "Toronto", "CA", "America/Toronto"],
  ["오타와", "Ottawa", "CA", "America/Toronto"],
  ["몬트리올", "Montreal", "CA", "America/Toronto"],
  ["퀘벡시티", "Quebec City", "CA", "America/Toronto"],
  ["밴쿠버", "Vancouver", "CA", "America/Vancouver"],
  ["빅토리아", "Victoria", "CA", "America/Vancouver"],
  ["캘거리", "Calgary", "CA", "America/Edmonton"],
  ["에드먼턴", "Edmonton", "CA", "America/Edmonton"],
  ["위니펙", "Winnipeg", "CA", "America/Winnipeg"],
  ["리자이나", "Regina", "CA", "America/Regina"],
  ["새스커툰", "Saskatoon", "CA", "America/Regina"],
  ["핼리팩스", "Halifax", "CA", "America/Halifax"],
  ["세인트존스", "St. John's", "CA", "America/St_Johns"],
  // 멕시코
  ["멕시코시티", "Mexico City", "MX", "America/Mexico_City"],
  ["과달라하라", "Guadalajara", "MX", "America/Mexico_City"],
  ["몬테레이", "Monterrey", "MX", "America/Mexico_City"],
  ["메리다", "Merida", "MX", "America/Mexico_City"],
  ["칸쿤", "Cancun", "MX", "America/Cancun"],
  ["티후아나", "Tijuana", "MX", "America/Tijuana"],
  ["에르모시요", "Hermosillo", "MX", "America/Hermosillo"],
  // 브라질
  ["상파울루", "Sao Paulo", "BR", "America/Sao_Paulo"],
  ["리우데자네이루", "Rio de Janeiro", "BR", "America/Sao_Paulo"],
  ["브라질리아", "Brasilia", "BR", "America/Sao_Paulo"],
  ["쿠리치바", "Curitiba", "BR", "America/Sao_Paulo"],
  ["포르투알레그리", "Porto Alegre", "BR", "America/Sao_Paulo"],
  ["헤시피", "Recife", "BR", "America/Sao_Paulo"],
  ["포르탈레자", "Fortaleza", "BR", "America/Sao_Paulo"],
  ["사우바도르", "Salvador", "BR", "America/Sao_Paulo"],
  ["마나우스", "Manaus", "BR", "America/Manaus"],
  // 호주
  ["시드니", "Sydney", "AU", "Australia/Sydney"],
  ["멜버른", "Melbourne", "AU", "Australia/Sydney"],
  ["캔버라", "Canberra", "AU", "Australia/Sydney"],
  ["호바트", "Hobart", "AU", "Australia/Sydney"],
  ["브리즈번", "Brisbane", "AU", "Australia/Brisbane"],
  ["골드코스트", "Gold Coast", "AU", "Australia/Brisbane"],
  ["애들레이드", "Adelaide", "AU", "Australia/Adelaide"],
  ["다윈", "Darwin", "AU", "Australia/Darwin"],
  ["퍼스", "Perth", "AU", "Australia/Perth"],
  // 러시아
  ["모스크바", "Moscow", "RU", "Europe/Moscow"],
  ["상트페테르부르크", "Saint Petersburg", "RU", "Europe/Moscow"],
  ["칼리닌그라드", "Kaliningrad", "RU", "Europe/Kaliningrad"],
  ["예카테린부르크", "Yekaterinburg", "RU", "Asia/Yekaterinburg"],
  ["노보시비르스크", "Novosibirsk", "RU", "Asia/Novosibirsk"],
  ["이르쿠츠크", "Irkutsk", "RU", "Asia/Irkutsk"],
  ["블라디보스토크", "Vladivostok", "RU", "Asia/Vladivostok"],
  ["하바롭스크", "Khabarovsk", "RU", "Asia/Vladivostok"],
  ["나홋카", "Nakhodka", "RU", "Asia/Vladivostok"],
  ["카잔", "Kazan", "RU", "Europe/Moscow"],
  ["니즈니노브고로드", "Nizhny Novgorod", "RU", "Europe/Moscow"],
  ["크라스노다르", "Krasnodar", "RU", "Europe/Moscow"],
  ["로스토프나도누", "Rostov-on-Don", "RU", "Europe/Moscow"],
  ["사마라", "Samara", "RU", "Europe/Samara"],
  ["크라스노야르스크", "Krasnoyarsk", "RU", "Asia/Krasnoyarsk"],
  ["유즈노사할린스크", "Yuzhno-Sakhalinsk", "RU", "Asia/Sakhalin"],
  // 인도네시아
  ["자카르타", "Jakarta", "ID", "Asia/Jakarta"],
  ["수라바야", "Surabaya", "ID", "Asia/Jakarta"],
  ["반둥", "Bandung", "ID", "Asia/Jakarta"],
  ["메단", "Medan", "ID", "Asia/Jakarta"],
  ["발리", "Bali", "ID", "Asia/Makassar"],
  ["마카사르", "Makassar", "ID", "Asia/Makassar"],
  ["자야푸라", "Jayapura", "ID", "Asia/Jayapura"],
  // 그 밖에 지역마다 시각이 다른 나라
  ["마드리드", "Madrid", "ES", "Europe/Madrid"],
  ["바르셀로나", "Barcelona", "ES", "Europe/Madrid"],
  ["리스본", "Lisbon", "PT", "Europe/Lisbon"],
  ["포르투", "Porto", "PT", "Europe/Lisbon"],
  ["산티아고", "Santiago", "CL", "America/Santiago"],
  ["오클랜드", "Auckland", "NZ", "Pacific/Auckland"],
  ["웰링턴", "Wellington", "NZ", "Pacific/Auckland"],
  ["울란바토르", "Ulaanbaatar", "MN", "Asia/Ulaanbaatar"],
  ["킨샤사", "Kinshasa", "CD", "Africa/Kinshasa"],
];

const E = "America/New_York";
const C = "America/Chicago";
const M = "America/Denver";
const P = "America/Los_Angeles";
const MX_C = "America/Mexico_City"; // 멕시코 중부 UTC−6 (서머타임 없음)
const MX_W = "America/Hermosillo"; // 멕시코 태평양 UTC−7 (서머타임 없음)
const BR_3 = "America/Sao_Paulo"; // 브라질리아 시각 UTC−3
const BR_4 = "America/Manaus"; // 아마존 시각 UTC−4

/** 주(州)·준주·섬 */
const state_table: [name: string, english: string, country_code: string, timezone: string, kind?: "island"][] = [
  // 미국 동부
  ["뉴욕주", "New York State", "US", E], ["뉴저지", "New Jersey", "US", E], ["펜실베이니아", "Pennsylvania", "US", E],
  ["매사추세츠", "Massachusetts", "US", E], ["코네티컷", "Connecticut", "US", E], ["로드아일랜드", "Rhode Island", "US", E],
  ["버몬트", "Vermont", "US", E], ["뉴햄프셔", "New Hampshire", "US", E], ["메인", "Maine", "US", E],
  ["델라웨어", "Delaware", "US", E], ["메릴랜드", "Maryland", "US", E], ["버지니아", "Virginia", "US", E],
  ["웨스트버지니아", "West Virginia", "US", E], ["노스캐롤라이나", "North Carolina", "US", E], ["사우스캐롤라이나", "South Carolina", "US", E],
  ["조지아", "Georgia", "US", E], ["플로리다", "Florida", "US", E], ["오하이오", "Ohio", "US", E],
  ["미시간", "Michigan", "US", E], ["인디애나", "Indiana", "US", E], ["켄터키", "Kentucky", "US", E],
  // 미국 중부
  ["텍사스", "Texas", "US", C], ["일리노이", "Illinois", "US", C], ["위스콘신", "Wisconsin", "US", C],
  ["미네소타", "Minnesota", "US", C], ["아이오와", "Iowa", "US", C], ["미주리", "Missouri", "US", C],
  ["아칸소", "Arkansas", "US", C], ["루이지애나", "Louisiana", "US", C], ["미시시피", "Mississippi", "US", C],
  ["앨라배마", "Alabama", "US", C], ["테네시", "Tennessee", "US", C], ["오클라호마", "Oklahoma", "US", C],
  ["캔자스", "Kansas", "US", C], ["네브래스카", "Nebraska", "US", C], ["사우스다코타", "South Dakota", "US", C],
  ["노스다코타", "North Dakota", "US", C],
  // 미국 산악·서부
  ["콜로라도", "Colorado", "US", M], ["유타", "Utah", "US", M], ["와이오밍", "Wyoming", "US", M],
  ["몬태나", "Montana", "US", M], ["뉴멕시코", "New Mexico", "US", M], ["아이다호", "Idaho", "US", M],
  ["애리조나", "Arizona", "US", "America/Phoenix"],
  ["캘리포니아", "California", "US", P], ["네바다", "Nevada", "US", P], ["오리건", "Oregon", "US", P],
  ["워싱턴주", "Washington State", "US", P],
  ["알래스카", "Alaska", "US", "America/Anchorage"], ["하와이", "Hawaii", "US", "Pacific/Honolulu"],
  // 캐나다
  ["온타리오", "Ontario", "CA", "America/Toronto"], ["퀘벡", "Quebec", "CA", "America/Toronto"],
  ["누나부트", "Nunavut", "CA", "America/Toronto"],
  ["브리티시컬럼비아", "British Columbia", "CA", "America/Vancouver"], ["앨버타", "Alberta", "CA", "America/Edmonton"],
  ["노스웨스트 준주", "Northwest Territories", "CA", "America/Edmonton"], ["서스캐처원", "Saskatchewan", "CA", "America/Regina"],
  ["매니토바", "Manitoba", "CA", "America/Winnipeg"], ["노바스코샤", "Nova Scotia", "CA", "America/Halifax"],
  ["뉴브런즈윅", "New Brunswick", "CA", "America/Halifax"], ["프린스에드워드아일랜드", "Prince Edward Island", "CA", "America/Halifax"],
  ["뉴펀들랜드", "Newfoundland", "CA", "America/St_Johns"], ["유콘", "Yukon", "CA", "America/Whitehorse"],
  // 호주
  ["뉴사우스웨일스", "New South Wales", "AU", "Australia/Sydney"], ["빅토리아주", "Victoria State", "AU", "Australia/Sydney"],
  ["태즈메이니아", "Tasmania", "AU", "Australia/Sydney"], ["오스트레일리아 수도 준주", "Australian Capital Territory", "AU", "Australia/Sydney"],
  ["퀸즐랜드", "Queensland", "AU", "Australia/Brisbane"], ["남호주", "South Australia", "AU", "Australia/Adelaide"],
  ["노던 준주", "Northern Territory", "AU", "Australia/Darwin"], ["서호주", "Western Australia", "AU", "Australia/Perth"],
  // 멕시코 32곳 (멕시코시티는 지역 이름으로 이미 있음). 미국 국경 일부(시우다드후아레스·마타모로스 등)는 미국식 서머타임이라 지역 목록에서 고름
  ["아과스칼리엔테스", "Aguascalientes", "MX", MX_C], ["캄페체", "Campeche", "MX", MX_C], ["치아파스", "Chiapas", "MX", MX_C],
  ["치와와", "Chihuahua", "MX", MX_C], ["코아우일라", "Coahuila", "MX", MX_C], ["콜리마", "Colima", "MX", MX_C],
  ["두랑고", "Durango", "MX", MX_C], ["과나후아토", "Guanajuato", "MX", MX_C], ["게레로", "Guerrero", "MX", MX_C],
  ["이달고", "Hidalgo", "MX", MX_C], ["할리스코", "Jalisco", "MX", MX_C], ["멕시코주", "Estado de Mexico", "MX", MX_C],
  ["미초아칸", "Michoacan", "MX", MX_C], ["모렐로스", "Morelos", "MX", MX_C], ["누에보레온", "Nuevo Leon", "MX", MX_C],
  ["오악사카", "Oaxaca", "MX", MX_C], ["푸에블라", "Puebla", "MX", MX_C], ["케레타로", "Queretaro", "MX", MX_C],
  ["산루이스포토시", "San Luis Potosi", "MX", MX_C], ["타바스코", "Tabasco", "MX", MX_C], ["타마울리파스", "Tamaulipas", "MX", MX_C],
  ["틀락스칼라", "Tlaxcala", "MX", MX_C], ["베라크루스", "Veracruz", "MX", MX_C], ["유카탄", "Yucatan", "MX", MX_C],
  ["사카테카스", "Zacatecas", "MX", MX_C],
  ["바하칼리포르니아수르", "Baja California Sur", "MX", MX_W], ["나야리트", "Nayarit", "MX", MX_W], ["시날로아", "Sinaloa", "MX", MX_W],
  ["소노라", "Sonora", "MX", MX_W],
  ["킨타나로오", "Quintana Roo", "MX", "America/Cancun"], ["바하칼리포르니아", "Baja California", "MX", "America/Tijuana"],
  // 브라질 27곳 (26개 주 + 연방구)
  ["상파울루주", "Sao Paulo State", "BR", BR_3], ["리우데자네이루주", "Rio de Janeiro State", "BR", BR_3], ["미나스제라이스", "Minas Gerais", "BR", BR_3],
  ["이스피리투산투", "Espirito Santo", "BR", BR_3], ["파라나", "Parana", "BR", BR_3], ["산타카타리나", "Santa Catarina", "BR", BR_3],
  ["히우그란지두술", "Rio Grande do Sul", "BR", BR_3], ["브라질리아 연방구", "Distrito Federal", "BR", BR_3], ["고이아스", "Goias", "BR", BR_3],
  ["바이아", "Bahia", "BR", BR_3], ["세르지피", "Sergipe", "BR", BR_3], ["알라고아스", "Alagoas", "BR", BR_3],
  ["페르남부쿠", "Pernambuco", "BR", BR_3], ["파라이바", "Paraiba", "BR", BR_3], ["히우그란지두노르치", "Rio Grande do Norte", "BR", BR_3],
  ["세아라", "Ceara", "BR", BR_3], ["피아우이", "Piaui", "BR", BR_3], ["마라냥", "Maranhao", "BR", BR_3],
  ["파라", "Para", "BR", BR_3], ["아마파", "Amapa", "BR", BR_3], ["토칸칭스", "Tocantins", "BR", BR_3],
  ["마투그로수", "Mato Grosso", "BR", BR_4], ["마투그로수두술", "Mato Grosso do Sul", "BR", BR_4], ["혼도니아", "Rondonia", "BR", BR_4],
  ["호라이마", "Roraima", "BR", BR_4], ["아마조나스", "Amazonas", "BR", BR_4], ["아크리", "Acre", "BR", "America/Rio_Branco"],
  // 인도네시아
  ["자바", "Java", "ID", "Asia/Jakarta", "island"], ["수마트라", "Sumatra", "ID", "Asia/Jakarta", "island"],
  ["술라웨시", "Sulawesi", "ID", "Asia/Makassar", "island"], ["파푸아", "Papua", "ID", "Asia/Jayapura", "island"],
  // 스페인·포르투갈
  ["마요르카", "Mallorca", "ES", "Europe/Madrid", "island"], ["마데이라", "Madeira", "PT", "Europe/Lisbon", "island"],
];

export const world_cities: WorldCity[] = [
  ...table.map(([name, english, country_code, timezone]) => ({ name, english, country_code, timezone, kind: "city" as const })),
  ...state_table.map(([name, english, country_code, timezone, kind]) => ({ name, english, country_code, timezone, kind: kind ?? ("state" as const) })),
];

const normalize = (value: string) => value.toLowerCase().replace(/[\s.'-]/g, "");

/**
 * 도시·주 검색: 한국어 이름·영어 이름. 이름이 검색어로 시작 → 포함 순서. 빈 검색어면 없음.
 */
export function search_cities(query: string, limit = 8): WorldCity[] {
  const text = normalize(query.trim());
  if (!text) return [];
  const rank = (item: WorldCity) => {
    const name = normalize(item.name);
    const english = normalize(item.english);
    if (name.startsWith(text) || english.startsWith(text)) return 0;
    if (name.includes(text) || english.includes(text)) return 1;
    return 9;
  };
  return world_cities
    .map((item) => ({ item, score: rank(item) }))
    .filter((entry) => entry.score < 9)
    .sort((a, b) => a.score - b.score)
    .slice(0, limit)
    .map((entry) => entry.item);
}
