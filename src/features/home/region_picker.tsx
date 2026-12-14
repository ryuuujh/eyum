"use client";

// 지역마다 시각이 다른 나라(미국·캐나다 등)에서 지역을 고르는 검색 칸.
// 시간대 지역(같은 시각 묶음, 예: 시카고)과 그 나라의 주·섬·도시(world_cities.ts, 예: 텍사스·휴스턴)를 한 목록에 가나다순으로 보여 주고,
// 치면 그 안에서 찾는다. 결과 목록은 검색어를 쳤을 때만 창 위에 겹쳐 띄운다(popover, 빈 칸에서는 안 보임). 표에 없으면 안내와 지역 목록.
// 국가 추가 창(city_dialog.tsx)과 일정 등록 창(event_dialogs.tsx)이 함께 쓴다. 나라가 바뀌면 key로 새로 만든다.
// 지역은 결과 목록에서 골라야(누르거나 Enter) 확정된다(PR #37 리뷰). 칸 글자를 고치면 확정이 풀려 저장할 때 '지역 선택 필요'로 막힌다
// (수정 창에서 저장된 지역도 처음부터 확정된 것으로 본다). Enter는 검색어에 맞는 결과가 있을 때만 고르고(같은 이름이 있으면 그것),
// 결과가 없을 때 보여 주는 전체 지역 목록이나 빈 칸·이미 고른 이름에서는 고르지 않는다.
import { useEffect, useMemo, useRef, useState } from "react";
import styles from "../../app/home.module.css";
import { is_valid_time_zone } from "./home_time";
import { search_cities, world_cities, type WorldCity } from "./world_cities";
import { country_regions, country_zones, offset_text, toggle_list, type Region } from "./zone_regions";

/** 지역 칸 결과 한 줄: 시간대 지역(region) 또는 도시·주·섬(place) */
type RegionOption = { key: string; name: string; zone: string; region?: Region; place?: WorldCity };

export function RegionPicker({
  id,
  country,
  initial_name = "",
  on_change,
  invalid = false,
}: {
  id: string;
  country: string;
  /** 처음 칸에 보일 이름 (수정할 때 저장된 지역 이름) */
  initial_name?: string;
  /** 고르면 (시간대, 이름), 칸을 고쳐 고른 것이 풀리면 ("", "") */
  on_change: (zone: string, name: string) => void;
  invalid?: boolean;
}) {
  const [query, set_query] = useState(initial_name);
  const [open, set_open] = useState(false);
  // 확정된 지역 이름. 수정할 때는 저장된 지역이 이미 확정된 상태
  const [picked, set_picked] = useState<string | null>(initial_name || null);
  const input_ref = useRef<HTMLInputElement>(null);
  const list_ref = useRef<HTMLUListElement>(null);
  const now = useMemo(() => new Date(), []);
  const list_id = `${id}_list`;



  const regions = useMemo(() => country_regions(country_zones(country)), [country]);
  const text = query.trim();
  // 고른 이름이 칸에 그대로 있으면 전체 목록을 보여 준다 (다시 열었을 때 한 줄만 보이지 않게)
  const search = picked !== null && text === picked ? "" : text;
  const region_matches = useMemo(
    () => (search ? regions.filter((item) => item.place.toLowerCase().includes(search.toLowerCase())) : regions),
    [regions, search],
  );
  const places = useMemo(() => {
    const list = search ? search_cities(search, world_cities.length) : world_cities.filter((item) => item.country_code === country);
    return list
      .filter((item) => item.country_code === country && is_valid_time_zone(item.timezone))
      .filter((item) => !region_matches.some((region) => region.place === item.name));
  }, [search, country, region_matches]);
  const none = Boolean(search) && region_matches.length === 0 && places.length === 0;
  // 검색어를 쳐야 결과 목록이 열린다 (빈 칸·이미 고른 이름에서는 긴 전체 목록을 띄우지 않음, 2026-12-09)
  const shown = open && Boolean(search);
  useEffect(() => toggle_list(list_ref.current, input_ref.current, shown), [shown]);
  const options: RegionOption[] = useMemo(() => {
    const list: RegionOption[] = [
      ...(none ? regions : region_matches).map((item) => ({ key: `zone:${item.zone}`, name: item.place, zone: item.zone, region: item })),
      ...(none ? [] : places).map((item) => ({ key: `${item.kind}:${item.english}`, name: item.name, zone: item.timezone, place: item })),
    ];
    // 검색어가 있으면 이름이 검색어로 시작하는 것 먼저, 그다음 가나다순
    const lower = search.toLowerCase();
    const starts = (item: RegionOption) => (lower && item.name.toLowerCase().startsWith(lower) ? 0 : 1);
    return list.sort((a, b) => starts(a) - starts(b) || a.name.localeCompare(b.name, "ko"));
  }, [regions, region_matches, places, none, search]);

  function pick(item: RegionOption) {
    set_query(item.name);
    set_picked(item.name);
    set_open(false);
    on_change(item.zone, item.name);
  }

  return (
    <>
      <input
        ref={input_ref}
        id={id}
        type="search"
        className={`${styles.input} ${styles.city_country_search}`}
        value={query}
        placeholder="지역·도시·주 이름 입력"
        aria-label="지역 또는 도시"
        aria-invalid={invalid || undefined}
        autoComplete="off"
        role="combobox"
        aria-expanded={shown}
        aria-controls={list_id}
        onChange={(e) => {
          set_query(e.target.value);
          set_open(true);
          // 글자를 고치면 확정이 풀린다 (저장된 지역 이름이 없던 예전 일정도 여기서 풀림)
          set_picked(null);
          on_change("", "");
        }}
        onFocus={() => set_open(true)}
        onClick={() => set_open(true)}
        onBlur={() => set_open(false)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            // 검색어에 맞는 결과가 있을 때만: 이름이 똑같은 것, 없으면 첫 결과
            if (!search || none) return;
            const exact = options.find((item) => item.name.toLowerCase() === search.toLowerCase());
            const target = exact ?? options[0];
            if (target) pick(target);
          } else if (e.key === "Escape" && shown) {
            e.preventDefault();
            e.stopPropagation();
            set_open(false);
          }
        }}
      />
      <ul ref={list_ref} id={list_id} popover="manual" className={`${styles.country_list} ${styles.city_country_list}`} role="listbox" aria-label="지역 검색 결과">
        {none && <li className={styles.country_none}>목록에 없는 곳입니다. 아래 지역에서 고르세요.</li>}
        {options.map((item) => (
          <li key={item.key}>
            {/* 누르는 동안 검색 칸의 커서를 유지한다(칸을 벗어나면 목록이 닫히므로) */}
            <button type="button" className={styles.country_option} aria-current={item.name === picked || undefined} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(item)}>
              <span>{item.name}</span>
              <span className={styles.country_code}>{offset_text(item.zone, now)}</span>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
