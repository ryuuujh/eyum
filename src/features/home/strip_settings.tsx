"use client";

// 환율·현지 시각 설정 창 (2026-12-12 채채 시안 PopStripSettings).
// 띠 오른쪽 끝 설정 버튼 하나로 열고, 창 안에 '환율' 상자와 '현지 시각' 상자를 위아래로 둔다.
// 한 줄 = 띠의 한 칸: 왼쪽 손잡이(끌어서 순서), 코드·이름(현지 시각은 시차), 오른쪽 ×(빼기). 상자 아래 '+ 추가'는 지금의 통화 추가·도시 추가 창을 그대로 연다.
// 환율 1~4개, 현지 시각 2~4개(한국 포함). 한국은 기준이라 빼거나 옮기지 못하고 맨 위 고정.
// 순서·빼기는 창 안에서만 바뀌고 [저장]을 눌러야 띠에 반영된다. [취소]·×는 창을 연 때로 되돌린다.
// 끌기는 마우스·터치 모두 되도록 포인터 이벤트로 직접 옮긴다 (HTML 끌어 놓기는 창(dialog) 안에서 안 되는 경우가 있어 2026-12-12 바꿈).
import { CloseGlyph } from "./glyph_icons";
import { useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import styles from "../../app/home.module.css";
import { HomeDialog } from "./home_dialog";
import { CurrencyDialog } from "./currency_dialog";
import { CityDialog } from "./city_dialog";
import { cities, currency_of, hq_timezone, strip_max } from "./home_constants";
import { useHomePrefs } from "./home_store";
import { diff_short } from "./home_time";
import { zone_place } from "./zone_regions";

const min_rates = 1;
const min_clocks = 2;

/** 기본 도시의 나라 코드 (직접 추가한 곳은 저장된 country_code) */
const preset_codes: Record<string, string> = {
  "Asia/Seoul": "KR",
  "Asia/Singapore": "SG",
  "Europe/Paris": "FR",
  "Asia/Shanghai": "CN",
  "Asia/Dubai": "AE",
  "America/New_York": "US",
  "America/Los_Angeles": "US",
  "Asia/Tokyo": "JP",
  "Asia/Hong_Kong": "HK",
  "Asia/Ho_Chi_Minh": "VN",
  "Asia/Bangkok": "TH",
  "Europe/London": "GB",
  "Australia/Sydney": "AU",
};

function move<T>(list: T[], from: number, to: number) {
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

const same = (a: string[], b: string[]) => a.length === b.length && a.every((item, index) => item === b[index]);

/** 띠·설정 창에 쓰는 나라 코드 (기본 도시는 표, 직접 추가한 곳은 저장된 코드). 모르면 "" */
export function zone_code(zone: string, custom: { timezone: string; country_code: string }[]) {
  return custom.find((item) => item.timezone === zone)?.country_code ?? preset_codes[zone] ?? "";
}

/** '−1시간' / '+1시간 30분' / '같음' */
export function diff_text(zone: string, now: Date) {
  const short = diff_short(zone, now);
  if (!short) return "같음";
  const sign = short[0];
  const hours = Number(short.slice(1, -1));
  const whole = Math.floor(hours);
  const minutes = Math.round((hours - whole) * 60);
  return `${sign}${whole}시간${minutes ? ` ${minutes}분` : ""}`;
}

export function StripSettingsDialog({
  currencies,
  timezones,
  on_change_currencies,
  on_change_timezones,
  on_close,
  error,
}: {
  currencies: string[];
  timezones: string[];
  on_change_currencies: (next: string[]) => void;
  on_change_timezones: (next: string[]) => void;
  on_close: () => void;
  error?: string;
}) {
  const custom = useHomePrefs().value.custom_cities;
  const saved_rates = currencies.slice(0, strip_max);
  const saved_zones = timezones.slice(0, strip_max);
  // 창을 연 때 값 ([취소]면 여기로 되돌린다. 통화·도시 추가 창은 바로 저장하므로)
  const opened = useRef({ rates: saved_rates, zones: saved_zones });
  const [rates, set_rates] = useState(saved_rates);
  const [zones, set_zones] = useState(saved_zones);
  const [adding, set_adding] = useState<"rate" | "clock" | null>(null);
  const [now] = useState(() => new Date());

  // 추가 창은 [창 안 목록 + 새 항목]을 저장한다 → 저장된 값이 바뀌면 창 안 목록도 그 값으로
  const saved_key = `${saved_rates.join("|")}#${saved_zones.join("|")}`;
  const [seen_key, set_seen_key] = useState(saved_key);
  if (seen_key !== saved_key) {
    set_seen_key(saved_key);
    set_rates(saved_rates);
    set_zones(saved_zones);
  }

  function cancel() {
    if (!same(saved_rates, opened.current.rates)) on_change_currencies(opened.current.rates);
    if (!same(saved_zones, opened.current.zones)) on_change_timezones(opened.current.zones);
    on_close();
  }

  function save() {
    if (!same(rates, saved_rates)) on_change_currencies(rates);
    if (!same(zones, saved_zones)) on_change_timezones(zones);
    on_close();
  }

  const city_of = (zone: string) => {
    const own = custom.find((item) => item.timezone === zone);
    if (own) return { code: own.country_code, name: own.city || zone_place(zone) };
    const preset = cities.find((item) => item.timezone === zone);
    return { code: preset_codes[zone] ?? "", name: preset?.city ?? zone_place(zone) };
  };

  return (
    <HomeDialog
      title="환율·현지 시각 설정"
      on_close={cancel}
      class_name={styles.strip_set_dialog}
      footer={
        <>
          <span className={styles.foot_hint}>끌어서 순서 변경</span>
          <button type="button" className={styles.button_secondary} onClick={cancel}>
            취소
          </button>
          <button type="button" className={styles.button_primary} onClick={save}>
            저장
          </button>
        </>
      }
    >
      <div className={styles.strip_set}>
        <SettingBox
          title="환율"
          rows={rates.map((code) => ({ key: code, code, name: currency_of(code)?.name ?? "" }))}
          min={min_rates}
          on_change={set_rates}
          add_label="통화 추가"
          on_add={() => set_adding("rate")}
        />
        <SettingBox
          title="현지 시각"
          rows={zones.map((zone) => {
            const city = city_of(zone);
            const fixed = zone === hq_timezone;
            return { key: zone, code: city.code, name: city.name, side: fixed ? "" : diff_text(zone, now), fixed };
          })}
          min={min_clocks}
          on_change={set_zones}
          add_label="도시 추가"
          on_add={() => set_adding("clock")}
        />
        {error && <p className={styles.alert_error} role="alert">{error}</p>}
      </div>
      {adding === "rate" && <CurrencyDialog selected={rates} max={strip_max} on_close={() => set_adding(null)} />}
      {adding === "clock" && <CityDialog strip={zones} max={strip_max} on_close={() => set_adding(null)} />}
    </HomeDialog>
  );
}

type Row = { key: string; code: string; name: string; side?: string; fixed?: boolean };

function SettingBox({
  title,
  rows,
  min,
  on_change,
  add_label,
  on_add,
}: {
  title: string;
  rows: Row[];
  min: number;
  on_change: (next: string[]) => void;
  add_label: string;
  on_add: () => void;
}) {
  const list_ref = useRef<HTMLUListElement>(null);
  const [dragging, set_dragging] = useState<string | null>(null);
  const keys = rows.map((row) => row.key);
  // 고정 줄(한국) 위로는 옮기지 못한다
  const first_free = Math.max(0, rows.findIndex((row) => !row.fixed));

  function start(event: ReactPointerEvent<HTMLLIElement>, row: Row) {
    if (row.fixed || event.button !== 0) return;
    if ((event.target as HTMLElement).closest("button")) return;
    event.preventDefault();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // 포인터를 잡지 못해도 줄 위에서 움직이면 옮겨진다
    }
    set_dragging(row.key);
  }

  function drag(event: ReactPointerEvent<HTMLLIElement>) {
    if (!dragging || !list_ref.current) return;
    const items = [...list_ref.current.children] as HTMLElement[];
    const from = keys.indexOf(dragging);
    // 포인터가 지난 줄의 가운데를 넘으면 그 자리로
    let to = items.findIndex((item) => {
      const box = item.getBoundingClientRect();
      return event.clientY < box.top + box.height / 2;
    });
    if (to === -1) to = items.length - 1;
    else if (to > from) to -= 1;
    to = Math.max(first_free, to);
    if (to !== from && from !== -1) on_change(move(keys, from, to));
  }

  function end() {
    set_dragging(null);
  }

  return (
    <section className={styles.strip_set_box} aria-label={title}>
      <div className={styles.strip_set_head}>
        <h3>{title}</h3>
        <span>
          {rows.length} / {strip_max}개
        </span>
      </div>
      <ul className={styles.strip_set_list} ref={list_ref}>
        {rows.map((row) => (
          <li
            key={row.key}
            className={styles.strip_set_row}
            data-fixed={row.fixed || undefined}
            data-dragging={dragging === row.key || undefined}
            onPointerDown={(event) => start(event, row)}
            onPointerMove={drag}
            onPointerUp={end}
            onPointerCancel={end}
          >
            <span className={styles.strip_set_handle} aria-hidden="true">
              {row.fixed ? "" : "⋮⋮"}
            </span>
            {row.code && <span className={styles.strip_set_code}>{row.code}</span>}
            <span className={styles.strip_set_name}>{row.name}</span>
            {row.side && <span className={styles.strip_set_side}>{row.side}</span>}
            {row.fixed ? (
              <span className={styles.strip_set_fixed}>기준</span>
            ) : (
              <button
                type="button"
                className={styles.strip_set_remove}
                disabled={rows.length <= min}
                title={rows.length <= min ? `최소 ${min}개` : "빼기"}
                onClick={() => on_change(keys.filter((key) => key !== row.key))}
                aria-label={`${row.name} 빼기`}
              >
                <CloseGlyph />
              </button>
            )}
          </li>
        ))}
      </ul>
      <button type="button" className={styles.strip_set_add} onClick={on_add} disabled={rows.length >= strip_max}>
        + {add_label}
      </button>
    </section>
  );
}
