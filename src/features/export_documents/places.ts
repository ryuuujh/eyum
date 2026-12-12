// CI/PL Final Destination·Port of Discharge 후보 읽기·찾기 (Claude, 12/08)
// 서버(/api/export_documents/places)에서 고른 나라 목록을 한 번 받아 두고, 입력하는 대로 그 안에서 찾는다.
// 빈 칸이면 나라별 유명한 곳, 입력하면 유명한 곳 → 이름이 입력으로 시작하는 곳 → 이름에 들어 있는 곳 (12/08 · 12/11 요청).
import { useEffect, useState } from "react";

export type Place = [code: string, name: string, kind: string];   // "JPTYO", "TOKYO", "pa"
export type PlaceKind = "pod" | "dest";

const loaded = new Map<string, Promise<Place[]>>();

function fetch_places(country: string, kind: PlaceKind): Promise<Place[]> {
  const key = `${country}:${kind}`;
  if (!loaded.has(key)) {
    loaded.set(key, fetch(`/api/export_documents/places?country=${encodeURIComponent(country)}&kind=${kind}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { items: [] }))
      .then((d: { items?: Place[] }) => {
        const items = Array.isArray(d.items) ? d.items : [];
        if (!items.length) loaded.delete(key);   // 목록이 없으면 기억하지 않는다 (스크립트를 돌린 뒤 다시 열면 받게)
        return items;
      })
      .catch(() => { loaded.delete(key); return []; }));   // 실패하면 다음에 다시 시도
  }
  return loaded.get(key)!;
}

/** 나라 목록 (받는 중이거나 없으면 빈 배열). country가 null이면 받지 않는다 */
export function usePlaces(country: string | null, kind: PlaceKind): Place[] {
  const [got, set_got] = useState<{ key: string; items: Place[] } | null>(null);
  const key = country ? `${country}:${kind}` : "";
  useEffect(() => {
    if (!country) return;
    let live = true;
    void fetch_places(country, kind).then((items) => { if (live) set_got({ key: `${country}:${kind}`, items }); });
    return () => { live = false; };
  }, [country, kind]);
  return got && got.key === key ? got.items : [];
}

const KIND_KO: Record<string, string> = { p: "항구", a: "공항", pa: "항구·공항" };

/**
 * 나라별 잘 알려진 항구·도시 (12/11 요청: 빈 칸을 눌러도 유명한 곳 위주로 후보). UN/LOCODE에는 규모 정보가 없어 직접 고른 목록이다.
 * 이름은 UN/LOCODE 표기 그대로 (예: "NAGOYA, AICHI", "MUMBAI (EX BOMBAY)"). 목록 파일에 없는 이름은 보이지 않는다.
 * 한국 식품 주요 수출국 위주. 없는 나라는 항구·공항을 함께 가진 곳(대개 큰 도시)부터 보여 준다
 */
export const FAMOUS_PLACES: Record<string, string[]> = {
  us: ["LOS ANGELES", "LONG BEACH", "NEW YORK", "NEWARK", "OAKLAND", "SEATTLE", "TACOMA", "SAVANNAH", "HOUSTON", "NORFOLK", "CHARLESTON", "CHICAGO", "SAN FRANCISCO", "MIAMI", "HONOLULU", "ATLANTA", "DALLAS"],
  cn: ["SHANGHAI", "NINGBO", "SHENZHEN", "YANTIAN PT", "SHEKOU PT", "QINGDAO", "TIANJIN", "TIANJIN XINGANG PT", "GUANGZHOU", "NANSHA PT", "XIAMEN", "DALIAN", "BEIJING"],
  jp: ["TOKYO", "YOKOHAMA", "OSAKA", "KOBE", "NAGOYA, AICHI", "HAKATA/FUKUOKA", "FUKUOKA", "MOJI/KITAKYUSHU", "SHIMONOSEKI", "NIIGATA", "SENDAI, MIYAGI", "NAHA, OKINAWA", "TOMAKOMAI", "SAPPORO", "HIROSHIMA"],
  vn: ["HO CHI MINH CITY", "CAI MEP", "HAIPHONG", "HANOI", "DA NANG", "VUNG TAU"],
  th: ["BANGKOK", "LAEM CHABANG"],
  ph: ["MANILA", "CEBU", "DAVAO, MINDANAO"],
  my: ["PORT KLANG (PELABUHAN KLANG)", "KUALA LUMPUR", "PENANG (GEORGETOWN)", "PASIR GUDANG, JOHOR", "TANJUNG PELEPAS"],
  id: ["JAKARTA, JAVA", "TANJUNG PRIOK", "SURABAYA", "SEMARANG", "BELAWAN, SUMATRA"],
  tw: ["KAOHSIUNG", "KEELUNG (CHILUNG)", "TAICHUNG", "TAIPEI"],
  hk: ["HONG KONG"],
  au: ["SYDNEY", "MELBOURNE", "BRISBANE", "FREMANTLE", "PERTH", "ADELAIDE"],
  nz: ["AUCKLAND", "TAURANGA", "CHRISTCHURCH", "WELLINGTON"],
  ca: ["VANCOUVER", "TORONTO", "MONTREAL", "PRINCE RUPERT", "HALIFAX", "CALGARY"],
  gb: ["FELIXSTOWE", "SOUTHAMPTON", "LONDON GATEWAY PORT", "LONDON", "LIVERPOOL", "MANCHESTER"],
  de: ["HAMBURG", "BREMERHAVEN", "FRANKFURT AM MAIN", "BERLIN", "MUNCHEN", "DUSSELDORF"],
  nl: ["ROTTERDAM", "AMSTERDAM"],
  be: ["ANTWERPEN", "BRUXELLES (BRUSSEL)"],
  es: ["VALENCIA", "BARCELONA", "ALGECIRAS", "MADRID"],
  it: ["GENOVA", "LA SPEZIA", "NAPOLI", "MILANO", "ROME (ROMA)"],
  ae: ["JEBEL ALI", "DUBAI", "ABU DHABI"],
  sa: ["JEDDAH", "AD DAMMAM", "RIYADH"],
  in: ["NHAVA SHEVA (JAWAHARLAL NEHRU)", "MUMBAI (EX BOMBAY)", "CHENNAI (EX MADRAS)", "MUNDRA", "DELHI"],
  mx: ["MANZANILLO", "LAZARO CARDENAS", "VERACRUZ", "CIUDAD DE MEXICO"],
  br: ["SANTOS", "SAO PAULO", "RIO DE JANEIRO"],
  ru: ["VLADIVOSTOK", "SAINT PETERSBURG (EX LENINGRAD)", "MOSKVA"],
  mn: ["ULAANBAATAR"],
  kh: ["PHNOM PENH", "KAMPONG SAOM"],
  mm: ["YANGON"],
  tr: ["ISTANBUL", "MERSIN"],
  cl: ["SAN ANTONIO", "VALPARAISO"],
  pl: ["GDANSK", "WARSZAWA"],
};

/**
 * 후보 (최대 limit개). 이름이 같은 지명(SHANGHAI가 항구·공항 코드와 공항 코드로 따로 있음)은 하나로 합치고 종류도 합친다.
 * 서류에는 이름만 들어가므로 코드는 보여 주지 않는다 (12/08 요청).
 * 빈 입력: 그 나라 유명한 곳(FAMOUS_PLACES 순서), 없으면 항구·공항을 함께 가진 곳 → 항구 → 공항 순 (12/11 요청).
 * 입력: 유명한 곳 중 맞는 것 먼저, 그다음 이름이 입력으로 시작하는 곳, 이름에 들어 있는 곳
 */
export function match_places(items: Place[], typed: string, limit = 20, country: string | null = null): { value: string; label?: string }[] {
  const q = typed.trim().toUpperCase();
  const kinds = new Map<string, Set<string>>();
  for (const [, name, kind] of items) {
    const k = kinds.get(name) ?? new Set<string>();
    for (const c of kind) k.add(c);
    kinds.set(name, k);
  }
  const famous = (country ? FAMOUS_PLACES[country.toLowerCase()] ?? [] : []).filter((n) => kinds.has(n));
  const codes = new Map<string, string>(items.map((p) => [p[0], p[1]]));
  let names: string[];
  if (!q) {
    const rank = (n: string) => { const k = kinds.get(n)!; return k.has("p") && k.has("a") ? 0 : k.has("p") ? 1 : k.has("a") ? 2 : 3; };
    names = famous.length ? famous : [...kinds.keys()].filter((n) => rank(n) < 3).sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  } else {
    const hit = (n: string) => n.includes(q);
    const by_code = codes.get(q);
    const starts = [...kinds.keys()].filter((n) => n.startsWith(q) || n === by_code);
    const inside = [...kinds.keys()].filter((n) => !n.startsWith(q) && hit(n));
    names = [...new Set([...famous.filter(hit), ...starts, ...inside])];
  }
  return names.slice(0, limit).map((name) => {
    const k = kinds.get(name)!;
    const kind = (k.has("p") ? "p" : "") + (k.has("a") ? "a" : "");
    return KIND_KO[kind] ? { value: name, label: KIND_KO[kind] } : { value: name };
  });
}
