// CI/PL 수출국 목록 (Claude, 12/08 · 3·4·5번 탭 국가 선택 확대 제안의 CI/PL 시범 적용)
// 상단 공통 드롭다운(싱가포르·프랑스) 대신 CI/PL 탭의 [국가 선택] 팝업에서 나라 이름을 입력해 고른다.
// 국가 코드는 ISO 3166-1 alpha-2 소문자(주소 ?country=jp). 이름은 브라우저 내장 국가명(Intl.DisplayNames, 한국어·영어)을 쓰고
// 국가번호만 이 표에 둔다. 수출국이 아닌 대한민국(kr)은 뺐다.
// 싱가포르·프랑스는 주소·전화·도착지 규칙이 따로 있고(defaults.ts ADDRESS_FORMATS·DEST_OPTIONS), 다른 나라는 일반 규칙을 쓴다.

/** 국가 코드 → 국가번호 (ITU-T E.164) */
const CALLING: Record<string, string> = Object.fromEntries(
  (
    "ad:376 ae:971 af:93 ag:1 al:355 am:374 ao:244 ar:54 at:43 au:61 az:994 ba:387 bb:1 bd:880 be:32 bf:226 bg:359 bh:973 bi:257 bj:229 " +
    "bn:673 bo:591 br:55 bs:1 bt:975 bw:267 by:375 bz:501 ca:1 cd:243 cf:236 cg:242 ch:41 ci:225 cl:56 cm:237 cn:86 co:57 cr:506 cu:53 " +
    "cv:238 cy:357 cz:420 de:49 dj:253 dk:45 dm:1 do:1 dz:213 ec:593 ee:372 eg:20 er:291 es:34 et:251 fi:358 fj:679 fm:691 fr:33 ga:241 " +
    "gb:44 gd:1 ge:995 gf:594 gh:233 gm:220 gn:224 gp:590 gq:240 gr:30 gt:502 gu:1 gw:245 gy:592 hk:852 hn:504 hr:385 ht:509 hu:36 id:62 " +
    "ie:353 il:972 in:91 iq:964 ir:98 is:354 it:39 jm:1 jo:962 jp:81 ke:254 kg:996 kh:855 ki:686 km:269 kn:1 kp:850 kw:965 kz:7 la:856 " +
    "lb:961 lc:1 li:423 lk:94 lr:231 ls:266 lt:370 lu:352 lv:371 ly:218 ma:212 mc:377 md:373 me:382 mg:261 mh:692 mk:389 ml:223 mm:95 " +
    "mn:976 mo:853 mq:596 mr:222 mt:356 mu:230 mv:960 mw:265 mx:52 my:60 mz:258 na:264 nc:687 ne:227 ng:234 ni:505 nl:31 no:47 np:977 " +
    "nr:674 nz:64 om:968 pa:507 pe:51 pf:689 pg:675 ph:63 pk:92 pl:48 pr:1 ps:970 pt:351 pw:680 py:595 qa:974 re:262 ro:40 rs:381 ru:7 " +
    "rw:250 sa:966 sb:677 sc:248 sd:249 se:46 sg:65 si:386 sk:421 sl:232 sm:378 sn:221 so:252 sr:597 ss:211 st:239 sv:503 sy:963 sz:268 " +
    "td:235 tg:228 th:66 tj:992 tl:670 tm:993 tn:216 to:676 tr:90 tt:1 tv:688 tw:886 tz:255 ua:380 ug:256 us:1 uy:598 uz:998 va:39 vc:1 " +
    "ve:58 vn:84 vu:678 ws:685 ye:967 yt:262 za:27 zm:260 zw:263"
  ).split(" ").map((p) => p.split(":")),
);

// 브라우저 국가명이 서류·검색에 어색한 것만 고친다 (브라우저에 따라 중국이 "중국 본토"·"China mainland"로 나옴, 12/08)
const KO_NAME: Record<string, string> = { cn: "중국", hk: "홍콩", mo: "마카오", ps: "팔레스타인" };
const EN_NAME: Record<string, string> = {
  cn: "CHINA", hk: "HONG KONG", mo: "MACAO", cd: "DEMOCRATIC REPUBLIC OF THE CONGO", cg: "REPUBLIC OF THE CONGO", ps: "PALESTINE",
};
/** 검색에서 같이 찾는 다른 이름 (공식 이름과 다르게 흔히 부르는 것) */
const ALIASES: Record<string, string[]> = {
  au: ["호주"], tr: ["터키", "turkey"], us: ["usa", "u.s.a.", "america", "미합중국"], gb: ["uk", "england", "great britain", "잉글랜드"],
  ae: ["uae", "두바이"], cd: ["콩고민주공화국", "dr congo"], cg: ["콩고공화국"], mm: ["버마", "burma"], cz: ["czech republic"],
  nl: ["holland", "홀랜드"], ci: ["ivory coast", "아이보리코스트"], tw: ["타이완"], va: ["바티칸"], sz: ["스와질란드", "swaziland"],
  mk: ["마케도니아"], cv: ["카보베르데"], tl: ["east timor"], vn: ["viet nam", "월남"], kp: ["조선"], ru: ["russian federation"],
  sg: ["republic of singapore"], fr: ["république française", "french republic"],
};

export type CountryInfo = { code: string; ko: string; en: string; calling_code: string };

const plain = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "");
let cache: CountryInfo[] | null = null;

/** 전체 목록 (한국어 이름 가나다순). 화면이 뜬 뒤(브라우저)에만 부른다 */
export function all_countries(): CountryInfo[] {
  if (cache) return cache;
  const ko = new Intl.DisplayNames(["ko"], { type: "region" });
  const en = new Intl.DisplayNames(["en"], { type: "region" });
  cache = Object.keys(CALLING).map((code) => {
    const up = code.toUpperCase();
    const en_name = EN_NAME[code] ?? plain(en.of(up) ?? up)
      .replace(/\s*\(.*\)$/, "").replace(/\bSt\.\s/g, "Saint ").replace(/\s*&\s*/g, " and ").replace(/[’‘]/g, "'").toUpperCase();
    return { code, ko: KO_NAME[code] ?? ko.of(up) ?? up, en: en_name, calling_code: `+${CALLING[code]}` };
  }).sort((a, b) => a.ko.localeCompare(b.ko, "ko"));
  return cache;
}

/** 주소 ?country= 값이 목록에 있는 국가 코드인지 (소문자 2글자) */
export const is_country_code = (v: unknown): v is string => typeof v === "string" && Object.hasOwn(CALLING, v);

export function country_info(code: string): CountryInfo | null {
  return is_country_code(code) ? all_countries().find((c) => c.code === code) ?? null : null;
}

/** 화면 표기용 한국어 이름 (모르는 코드는 대문자 코드) */
export const country_ko = (code: string) => country_info(code)?.ko ?? code.toUpperCase();

const norm = (s: string) => plain(s).toLowerCase().replace(/[\s.\-·,']/g, "");

/**
 * 나라 이름 검색 (한글·영문·코드). 이름이 입력으로 시작하는 나라를 먼저, 그다음 이름에 들어 있는 나라.
 * 두 글자 영문은 국가 코드로도 찾는다 (jp → 일본)
 */
export function search_countries(query: string, limit = 8): CountryInfo[] {
  const q = norm(query);
  if (!q) return [];
  const scored = all_countries().map((c) => {
    const names = [c.ko, c.en, ...(ALIASES[c.code] ?? [])].map(norm);
    const score = c.code === q ? 0 : names.some((n) => n === q) ? 1 : names.some((n) => n.startsWith(q)) ? 2 : names.some((n) => n.includes(q)) ? 3 : 9;
    return { c, score };
  }).filter((x) => x.score < 9);
  return scored.sort((a, b) => a.score - b.score).slice(0, limit).map((x) => x.c);
}

/** 주소에 쓰이는 영문 국가 이름들 (예: us → United States, usa, u.s.a., america) */
export const country_names_en = (code: string): string[] => {
  const c = country_info(code);
  return c ? [c.en, ...(ALIASES[c.code] ?? []).filter((a) => /^[a-z]/i.test(a))] : [];
};

/**
 * 주소 한 줄 끝에 적힌 국가 (예: "…, Tokyo 104-0061, Japan" → jp). 싱가포르·프랑스는 끝에 없어도 주소 안에서 찾는다 (address.ts).
 * 이름이 겹치면(Guinea·Papua New Guinea) 긴 이름을 쓴다. 없으면 null
 */
export function country_at_end(raw: string): string | null {
  // 영문·숫자만 남기고 단어 사이를 빈칸 하나로: "…Tokyo 104-0061, Japan." → " tokyo 104 0061 japan" (단어 단위로 비교해 Roman ≠ Oman)
  const words = (s: string) => ` ${plain(s).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()}`;
  const tail = words(String(raw || ""));
  if (tail === " ") return null;
  let best: { code: string; len: number } | null = null;
  for (const c of all_countries()) {
    for (const n of [c.en, ...(ALIASES[c.code] ?? []).filter((a) => /^[a-z]/i.test(a))].map(words)) {
      if (n !== " " && tail.endsWith(n) && (!best || n.length > best.len)) best = { code: c.code, len: n.length };
    }
  }
  return best?.code ?? null;
}
