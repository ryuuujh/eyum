// CI/PL Final Destination·Port of Discharge 후보 읽기·찾기 (Claude, 12/08)
// 서버(/api/export_documents/places)에서 고른 나라 목록을 한 번 받아 두고, 입력하는 대로 그 안에서 찾는다.
// 규모 순서는 따지지 않는다: 이름이 입력으로 시작하는 곳 먼저, 그다음 이름에 들어 있는 곳 (12/08 요청).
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
 * 입력과 맞는 후보 (최대 limit개). 빈 입력이면 없음.
 * 이름이 같은 지명(SHANGHAI가 항구·공항 코드와 공항 코드로 따로 있음)은 하나로 합치고 종류도 합친다.
 * 서류에는 이름만 들어가므로 코드는 보여 주지 않는다 (12/08 요청)
 */
export function match_places(items: Place[], typed: string, limit = 20): { value: string; label?: string }[] {
  const q = typed.trim().toUpperCase();
  if (!q) return [];
  const starts = new Map<string, Set<string>>(), inside = new Map<string, Set<string>>();
  const add = (m: Map<string, Set<string>>, [, name, kind]: Place) => {
    const k = m.get(name) ?? new Set<string>();
    for (const c of kind) k.add(c);
    m.set(name, k);
  };
  for (const p of items) {
    if (p[1].startsWith(q) || p[0] === q) add(starts, p);
    else if (p[1].includes(q)) add(inside, p);
  }
  return [...starts, ...[...inside].filter(([name]) => !starts.has(name))].slice(0, limit).map(([name, kinds]) => {
    const kind = (kinds.has("p") ? "p" : "") + (kinds.has("a") ? "a" : "");
    return KIND_KO[kind] ? { value: name, label: KIND_KO[kind] } : { value: name };
  });
}
