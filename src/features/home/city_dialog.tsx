"use client";

// 현지 시각: [+ 국가 추가] 창. 편집 중인 현지 시각 카드의 [+ 국가 추가] 버튼을 누르면 바로 열린다 (2026-12-09, 그 전에는 드롭다운 목록을 거침).
// 국가(검색)를 골라 화면에 넣는다. 이름을 직접 쓰는 칸은 없다. 화면에는 한국 포함 최대 개수(strip_max)까지.
// 나라 안 시각이 하나인 나라(케냐·독일 등)는 국가만 고르면 시간대가 자동으로 들어가고 '독일'처럼 나라 이름만 보인다.
// 지역마다 시각이 다른 나라(미국·인도네시아 등)는 같은 시각끼리 묶은 지역 목록('UTC−6 · 시카고')에서 고르고 '미국(시카고)'처럼 보인다.
// 위 칸은 국가만 찾는다. 지역 칸에서 지역(같은 시각 묶음)·도시·주(휴스턴·텍사스 등, world_cities.ts)로 찾고 '미국(휴스턴)'처럼 보인다.
// 지역 이름은 주요 나라는 아래 한국어 도시명, 그 밖에는 브라우저가 주는 한국어 시간대 이름('크라스노야르스크 표준시' → '크라스노야르스크').
// 기본 13곳(home_constants.cities)은 그 이름(프랑스·미국(뉴욕))으로, 그 밖의 곳은 고른 이름으로 설정(custom_cities)에 남겨 화면에 보인다.
// 같은 시각이 이미 화면에 있으면 넣지 않고 알림. 드롭다운 목록과 [✎ 목록 편집]은 없앴다 (예전 설정 hidden_cities는 더 쓰지 않음).
// 저장은 HOME 화면 설정(브라우저 저장)이다. DB는 쓰지 않는다.
import { useMemo, useRef, useState, type FormEvent, type RefObject } from "react";
import styles from "../../app/home.module.css";
import { HomeDialog } from "./home_dialog";
import { cities, country_name } from "./home_constants";
import { custom_city_name_max, HomeStoreError, save_prefs, useHomePrefs } from "./home_store";
import { is_valid_time_zone } from "./home_time";
import { LocalNow } from "./local_now";
import { focus_first_option, PickAlert, PickList } from "./pick_list";
import { RegionPicker } from "./region_picker";
import { search_countries } from "./world_countries";
import { all_zones, canonical, country_regions, country_zones, offset_text, zone_place } from "./zone_regions";

// on_pick: 주면 화면에 띄울 목록(timezones)은 바로 저장하지 않고 새 목록만 넘긴다 (환율·현지 시각 설정 창: [저장]에서 한 번에 저장, PR #63 검토 2).
// 도시 이름(custom_cities)은 이름표라서 그때 저장한다 (설정 창을 [취소]해도 화면에 띄우는 목록은 그대로)
export function CityDialog({ strip, max, on_close, anchor, on_pick }: { strip: string[]; max: number; on_close: () => void; anchor?: RefObject<HTMLElement | null>; on_pick?: (next: string[]) => void }) {
  const custom = useHomePrefs().value.custom_cities;
  const [country, set_country] = useState("");
  const [query, set_query] = useState("");
  const input_ref = useRef<HTMLInputElement>(null);
  const list_ref = useRef<HTMLUListElement>(null);
  // 검색어를 쳐야 결과가 나온다 (처음에는 검색 칸만, 2026-12-09)
  const typed = query.trim() !== "";
  const matches = useMemo(() => (typed ? search_countries(query) : []), [query, typed]);
  // 지역 칸에서 고른 이름(시카고·텍사스·휴스턴). 저장하면 '미국(텍사스)'처럼 보인다
  const [region_name, set_region_name] = useState("");
  const [zone, set_zone] = useState("");
  const [error, set_error] = useState("");
  const now = useMemo(() => new Date(), []);
  const zones = useMemo(() => all_zones(), []);
  const regions = useMemo(() => country_regions(country_zones(country)), [country]);
  // 브라우저가 이 나라 시간대를 모르면 전체 시간대에서 고른다
  const unknown = Boolean(country) && regions.length === 0;
  const single = regions.length === 1;
  /** 같은 시각이 이미 화면에 있으면 알림 문구 (통화 추가 창과 같은 명사형). 화면에 없으면 null.
   *  지역을 골라 다른 이름의 같은 시각(보스턴 = 뉴욕)이면 '같은 시각인 미국(뉴욕)'으로 이유를 함께 */
  function duplicate_message(value: string, other_place = false) {
    const key = canonical(value);
    const shown = strip.find((item) => canonical(item) === key);
    if (!shown) return null;
    const label = city_label(shown, custom);
    return `${other_place ? `같은 시각인 ${label}` : label}: 이미 화면에 표시 중`;
  }

  /** 목록에서 국가를 고른다: 목록을 접고 칸에 이름을 남긴다.
   *  시각이 하나인 나라가 이미 화면에 있으면 고르지 않고 알림만 (통화 추가 창과 같은 방식) */
  function pick_country(code: string) {
    const list = country_regions(country_zones(code));
    const exists = list.length === 1 ? duplicate_message(list[0].zone) : null;
    if (exists) return set_error(exists);
    change_country(code);
    set_query(country_name(code));
  }

  function change_country(code: string) {
    set_country(code);
    set_region_name("");
    // 나라 안 시각이 하나인 나라만 자동으로 넣는다. 여러 곳이면 비워 두고 지역을 고르게 한다
    // (첫 시간대를 넣으면 미국은 America/Adak처럼 엉뚱한 곳이 들어간다)
    const list = country_regions(country_zones(code));
    set_zone(list.length === 1 ? list[0].zone : "");
    set_error("");
  }

  function save(patch: Parameters<typeof save_prefs>[0], fallback: string) {
    try {
      save_prefs(patch);
      return true;
    } catch (caught) {
      set_error(caught instanceof HomeStoreError ? caught.message : fallback);
      return false;
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!country) return set_error("국가를 고르세요.");
    if (!zone || !is_valid_time_zone(zone)) return set_error(unknown ? "시간대를 고르세요." : "지역을 고르세요.");
    // 시각 띠는 시간대가 키라서 같은 시간대(예: 보스턴 = 뉴욕)는 한 번만 넣는다
    const exists = duplicate_message(zone, !single);
    if (exists) return set_error(exists);
    if (strip.length >= max) return set_error(`최대 ${max}개까지 표시 가능 (×로 하나를 빼면 추가 가능)`);
    // 기본 13곳이면 그 이름 그대로 화면에 넣는다
    const key = canonical(zone);
    const preset = cities.find((item) => canonical(item.timezone) === key);
    if (preset) {
      if (on_pick) { on_pick([...strip, preset.timezone]); on_close(); }
      else if (save({ timezones: [...strip, preset.timezone] }, "저장하지 못했습니다.")) on_close();
      return;
    }
    // 도시를 골랐으면 그 도시 이름, 나라 안 시각이 하나면 나라 이름만, 여러 곳이면 지역 이름을 붙인다
    const city = (single ? "" : region_name || zone_place(zone)).slice(0, custom_city_name_max);
    // 예전에 넣었다가 화면에서 뺀 같은 시각의 이름은 새 이름으로 바꾼다 (휴스턴을 뺀 뒤 댈러스를 넣으면 '미국(댈러스)')
    const others = custom.filter((item) => canonical(item.timezone) !== key);
    const named = [...others, { timezone: zone, city, country_code: country }];
    if (on_pick) {
      if (save({ custom_cities: named }, "저장하지 못했습니다.")) { on_pick([...strip, zone]); on_close(); }
      return;
    }
    if (save({ custom_cities: named, timezones: [...strip, zone] }, "저장하지 못했습니다.")) on_close();
  }


  return (
    <HomeDialog
      title="국가 추가"
      on_close={on_close}
      anchor={anchor}
      compact
      class_name={styles.pick_dialog}
      hide_close
      footer={
        <>
          <button type="button" className={styles.button_small} onClick={on_close}>닫기</button>
          <button type="submit" form="home_city_form" className={styles.button_primary_small}>추가</button>
        </>
      }
    >
      <form id="home_city_form" className={styles.city_form} onSubmit={submit} noValidate>
        {/* 통화 추가 창과 같은 모양: 검색 칸 + 안내 + 국가 목록(창 안, 스크롤). 치면 목록이 그 자리에서 좁혀지고,
            국가를 고르면 목록을 접고 칸에 그 이름을 남긴다(지역마다 시각이 다른 나라는 아래에서 지역을 고름). 이름을 고치면 다시 목록 */}
        <input
          ref={input_ref}
          id="city_country"
          type="search"
          className={`${styles.input} ${styles.city_country_search}`}
          value={query}
          placeholder="국가 검색 (예: 프랑스)"
          aria-label="국가"
          aria-required="true"
          autoComplete="off"
          onChange={(e) => {
            set_query(e.target.value);
            set_error("");
            if (country) change_country("");
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" && !country && typed) {
              e.preventDefault();
              focus_first_option(list_ref.current);
            } else if (e.key === "Enter") {
              e.preventDefault();
              // 고른 뒤 Enter는 [추가]
              if (country) e.currentTarget.form?.requestSubmit();
              else if (matches[0]) pick_country(matches[0].code);
            }
          }}
          data-autofocus
        />
        {/* 검색 칸의 안내 글자와 같은 말이라 아래 안내 줄은 뺌 (2026-12-10 담당자 요청: 창을 최대한 작게) */}
        {!country && typed && (
          <PickList
            compact
            list_ref={list_ref}
            input_ref={input_ref}
            label="국가 검색 결과"
            on_pick={pick_country}
            items={matches.map((item) => ({ key: item.code, code: item.code, name: item.name }))}
          />
        )}
        {/* 브라우저가 나라 시간대를 모르면 전체 시간대에서 고른다 */}
        {unknown && (
          <select
            id="city_zone"
            className={styles.input}
            value={zone}
            aria-label="시간대"
            onChange={(e) => {
              set_zone(e.target.value);
              set_error("");
            }}
          >
            <option value="" disabled>시간대 선택</option>
            {zones.map((item) => (
              <option key={item} value={item}>{offset_text(item, now)} · {zone_place(item)}</option>
            ))}
          </select>
        )}
        {/* 지역마다 시각이 다른 나라: 지역(같은 시각 묶음)·주·도시로 고른다 (region_picker.tsx) */}
        {country && !single && !unknown && (
          <RegionPicker
            key={country}
            id="city_region"
            country={country}
            on_change={(value, name) => {
              set_zone(value);
              set_region_name(name);
              set_error("");
            }}
          />
        )}
        {zone && is_valid_time_zone(zone) && <LocalNow zone={zone} at={now} />}
        {error && <PickAlert message={error} />}
      </form>
    </HomeDialog>
  );
}

/** 직접 추가한 곳의 이름: 나라 안 시각이 하나인 나라는 '케냐', 여러 곳인 나라는 '미국(시카고)' */
export function custom_label(item: { city: string; country_code: string }) {
  const country = country_name(item.country_code);
  return item.city ? `${country}(${item.city})` : country;
}

/** 시각 띠·[+N] 목록에 쓰는 이름: 직접 추가한 곳 → 기본 목록(나라 이름, 미국·호주만 도시 덧붙임) → 시간대 이름 */
export function city_label(zone: string, custom: { timezone: string; city: string; country_code: string }[]) {
  const own = custom.find((item) => item.timezone === zone);
  return own ? custom_label(own) : (cities.find((item) => item.timezone === zone)?.label ?? zone);
}
