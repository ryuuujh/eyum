"use client";

// ③ 환율, ④ 현지 시각.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import styles from "../../app/home.module.css";
import { always_visible, cities, city_of, currencies, hq_timezone, max_cities } from "./home_constants";
import { date_key_in_zone, diff_from_seoul, format_clock, format_date_ko, format_date_time_ko, is_dst } from "./home_time";
import { StripFit } from "./strip_fit";

// ---------------- 띠 도구 버튼 아이콘 (선 아이콘, 글자색을 따름) ----------------

const icon_paths = {
  settings: "M4 7h9 M17 7h3 M4 17h3 M11 17h9 M15 5v4 M9 15v4",
  check: "M5 12.5l4.5 4.5L19 7.5",
} as const;

function StripIcon({ name }: { name: keyof typeof icon_paths }) {
  return (
    <svg className={styles.strip_icon} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={icon_paths[name]} />
    </svg>
  );
}

// ---------------- ③ 환율 ----------------

/** /api/home/rates 응답 (서버: rates_server.ts) */
type RatesResponse = {
  rates: Record<string, number>;
  ttb: Record<string, number>;
  tts: Record<string, number>;
  reference_date: string;
  fetched_at: string;
  stale: boolean;
  notice?: string;
  previous?: { reference_date: string; rates: Record<string, number> };
  source: { name: string; url: string; basis: string };
};

type RatesState =
  | { status: "loading"; data: RatesResponse | null }
  | { status: "ok"; data: RatesResponse }
  | { status: "not_configured"; message: string }
  | { status: "error"; message: string; data: RatesResponse | null };

const auto_refresh_ms = 30 * 60 * 1000; // 수출입은행은 영업일 1일 1회 고시
const retry_ms = 5 * 60 * 1000; // 갱신 실패·오류면 5분 뒤 다시
const krw = new Intl.NumberFormat("ko-KR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const mmdd = (date: string) => date.slice(5).replace("-", "/");

async function request_rates(): Promise<RatesState> {
  try {
    const response = await fetch("/api/home/rates", { cache: "no-store" });
    const body = await response.json().catch(() => ({}));
    if (response.status === 503 && body.code === "not_configured") return { status: "not_configured", message: body.error };
    if (!response.ok) return { status: "error", message: body.error ?? `환율 정보를 가져오지 못했습니다 (${response.status})`, data: null };
    return { status: "ok", data: body as RatesResponse };
  } catch {
    return { status: "error", message: "환율 서버에 연결하지 못했습니다.", data: null };
  }
}

type RateInfo = { label: string; value: number | null; change: number | null; tip: string };

/** 통화 하나의 표시 값: 원화 환율(JPY는 100엔), 전 영업일 대비, 마우스 설명 */
function rate_info(code: string, data: RatesResponse | null): RateInfo {
  const meta = currencies.find((currency) => currency.code === code);
  const unit = meta?.unit ?? 1;
  const rate = data?.rates[code];
  const previous = data?.previous?.rates[code];
  const ttb = data?.ttb[code];
  const tts = data?.tts[code];
  // 전 영업일 대비 (오르면 빨강 ▲, 내리면 파랑 ▼). 비교 값이 있을 때만
  const change = typeof rate === "number" && typeof previous === "number" ? Math.round((rate - previous) * unit * 100) / 100 : null;
  const tip = [
    meta?.name ?? code,
    typeof ttb === "number" && typeof tts === "number" ? `송금 받을 때 ${krw.format(ttb * unit)}원 · 보낼 때 ${krw.format(tts * unit)}원` : "",
    typeof previous === "number" && data?.previous ? `전 영업일(${mmdd(data.previous.reference_date)}) ${krw.format(previous * unit)}원` : "",
  ].filter(Boolean).join("\n");
  return { label: `${unit !== 1 ? `${unit} ` : ""}${code}`, value: typeof rate === "number" ? rate * unit : null, change, tip };
}

function RateValue({ info, has_data }: { info: RateInfo; has_data: boolean }) {
  return (
    <>
      {info.value !== null ? (
        <span className={styles.strip_value}>{krw.format(info.value)}</span>
      ) : (
        <span className={styles.strip_empty}>{has_data ? "고시 없음" : "값 없음"}</span>
      )}
      {info.change !== null && (
        <span className={styles.rate_change} data-dir={info.change > 0 ? "up" : info.change < 0 ? "down" : "same"}>
          {info.change > 0 ? "▲" : info.change < 0 ? "▼" : "–"}
          {info.change !== 0 && <span className={styles.rate_amount}>{krw.format(Math.abs(info.change))}</span>}
        </span>
      )}
    </>
  );
}

/**
 * 한국수출입은행 매매기준율을 서버(/api/home/rates)에서 받아 표시한다. 인증키는 서버에만 있다.
 * 실패하면 임의 값을 만들지 않고, 이전에 받은 실제 값은 고시일과 함께 유지한다.
 */
export function RatesCard({ selected, on_change, save_error }: { selected: string[]; on_change: (next: string[]) => void; save_error: string }) {
  const [editing, set_editing] = useState(false);
  const [state, set_state] = useState<RatesState>({ status: "loading", data: null });

  const apply = useCallback((next: RatesState) => {
    // 새로 받지 못했으면 이전에 받은 실제 값은 남긴다
    set_state((current) => (next.status === "error" && "data" in current && current.data ? { ...next, data: current.data } : next));
  }, []);

  // 정상이면 30분마다, 갱신 실패·오류면 5분 뒤 다시 받는다. 다른 탭에 있다가 돌아와도 5분 넘게 지났으면 바로 다시 받는다
  useEffect(() => {
    let active = true;
    let timer = 0;
    let last_run = 0;
    const run = () => {
      window.clearTimeout(timer);
      last_run = Date.now();
      request_rates().then((next) => {
        if (!active) return;
        apply(next);
        const failed = next.status === "error" || (next.status === "ok" && next.data.stale);
        timer = window.setTimeout(run, failed ? retry_ms : auto_refresh_ms);
      });
    };
    const on_visible = () => {
      if (document.visibilityState === "visible" && Date.now() - last_run > retry_ms) run();
    };
    run();
    document.addEventListener("visibilitychange", on_visible);
    return () => {
      active = false;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", on_visible);
    };
  }, [apply]);

  function toggle(code: string) {
    if (selected.includes(code)) {
      if (selected.length > 1) on_change(selected.filter((item) => item !== code));
    } else {
      on_change([...selected, code]);
    }
  }

  const data = "data" in state ? state.data : null;
  const basis = data
    ? `${data.source.name} · 고시일 ${format_date_ko(data.reference_date)} · 갱신 ${format_date_time_ko(data.fetched_at)} (30분마다 자동 확인)\n${data.source.basis}`
    : undefined;

  return (
    <section className={`${styles.card} ${styles.strip_card}`} aria-labelledby="home_rates_heading">
      <div className={styles.card_head}>
        <h2 id="home_rates_heading" title={basis}>
          환율 <span className={styles.count}>{data ? `${mmdd(data.reference_date)} 고시` : "원화 기준"}</span>
        </h2>
        <div className={styles.card_actions}>
          {state.status === "not_configured" && (
            <span className={styles.state_badge} data-state="off" title={`${state.message} .env.local에 KOREAEXIM_API_KEY를 넣고 서버를 다시 시작하세요.`}>미연동</span>
          )}
          {data?.stale && (
            <span className={styles.state_badge} data-state="warn" title={data.notice}>갱신 실패</span>
          )}
          <button type="button" className={styles.tool_button} aria-pressed={editing} aria-label="통화 선택" title="통화 선택" onClick={() => set_editing((value) => !value)}>
            <StripIcon name="settings" />
          </button>
        </div>
      </div>
      <StripFit
        keys={selected}
        label="관심 통화 환율 (원화)"
        more_label="통화"
        pinned={always_visible}
        render_item={(code) => {
          const info = rate_info(code, data);
          return (
            <li key={code} className={styles.strip_item} title={info.tip}>
              <span className={styles.strip_label}>{info.label}</span>
              <RateValue info={info} has_data={Boolean(data)} />
            </li>
          );
        }}
        render_detail={(code) => {
          const info = rate_info(code, data);
          return (
            // 한 줄로 작게. 송금 받을 때·보낼 때·전 영업일 값은 마우스를 올리면(title) 본다
            <span className={styles.popover_rate} title={info.tip}>
              <strong>{info.label}</strong>
              <RateValue info={info} has_data={Boolean(data)} />
            </span>
          );
        }}
      />
      {state.status === "not_configured" && (
        <p className={styles.alert_warn}>환율 API 인증키가 서버에 없어 환율을 표시하지 않습니다. .env.local에 KOREAEXIM_API_KEY를 넣고 서버를 다시 시작하세요.</p>
      )}
      {state.status === "error" && (
        <p className={styles.alert_error} role="alert">
          {state.message}
          {state.data && " · 이전에 받은 값을 표시합니다."}
        </p>
      )}
      {data && !data.stale && state.status !== "error" && (
        <p className={styles.card_note}>
          {data.source.name} · 고시일 {format_date_ko(data.reference_date)} · 갱신 {format_clock(new Date(data.fetched_at), hq_timezone)}
        </p>
      )}
      {editing && (
        <div className={styles.chip_row} role="group" aria-label="표시할 통화">
          {currencies.map((currency) => (
            <button
              key={currency.code}
              type="button"
              className={styles.chip}
              aria-pressed={selected.includes(currency.code)}
              onClick={() => toggle(currency.code)}
              title={currency.name}
            >
              {currency.code}
            </button>
          ))}
        </div>
      )}
      {save_error && <p className={styles.alert_error} role="alert">{save_error}</p>}
    </section>
  );
}

// ---------------- ④ 현지 시각 ----------------

function subscribe_second(callback: () => void) {
  const id = window.setInterval(callback, 1000);
  return () => window.clearInterval(id);
}

/** 실제 현재 시각 (서버 렌더 때는 null → 자리표시) */
function useNow() {
  const second = useSyncExternalStore(subscribe_second, () => Math.floor(Date.now() / 1000), () => null);
  return second === null ? null : new Date(second * 1000);
}

function RemoveCity({ zone, name, timezones, on_change, inline = false }: { zone: string; name: string; timezones: string[]; on_change: (next: string[]) => void; inline?: boolean }) {
  return (
    <button
      type="button"
      className={inline ? styles.remove_inline : styles.remove_button}
      onClick={() => on_change(timezones.filter((item) => item !== zone))}
      aria-label={`${name} 삭제`}
    >
      ×
    </button>
  );
}

/** 띠에 보이는 칸 중 하나라도 '도시 시각 시차'가 한 줄에 안 들어가면 true.
 *  숨은 측정용 복사본(strip_fit.tsx, 늘 시차까지 그린 원래 폭)과 실제 칸 폭을 비교한다 */
function useClockTight(ref: RefObject<HTMLElement | null>, signature: string, editing: boolean) {
  const [value, set_value] = useState(false);
  useEffect(() => {
    const box = ref.current;
    if (!box || editing) return set_value(false);
    const check = () => {
      const shown = [...box.querySelectorAll<HTMLElement>(`.${styles.strip_list} > .${styles.clock_item}`)];
      const natural = [...box.querySelectorAll<HTMLElement>(`.${styles.strip_measure} > .${styles.clock_item}`)];
      set_value(shown.some((item, index) => (natural[index]?.getBoundingClientRect().width ?? 0) > item.getBoundingClientRect().width + 0.5));
    };
    const observer = new ResizeObserver(check);
    observer.observe(box);
    box.querySelectorAll(`.${styles.strip_measure}, .${styles.strip_list}`).forEach((element) => observer.observe(element));
    check();
    return () => observer.disconnect();
  }, [ref, signature, editing]);
  return value;
}

export function ClockCard({ timezones, on_change, save_error }: { timezones: string[]; on_change: (next: string[]) => void; save_error: string }) {
  const now = useNow();
  const [editing, set_editing] = useState(false);
  const available = cities.filter((city) => !timezones.includes(city.timezone));
  const card_ref = useRef<HTMLElement>(null);
  const tight = useClockTight(card_ref, timezones.join("|"), editing);

  return (
    <section ref={card_ref} className={`${styles.card} ${styles.strip_card}`} data-tight={tight || undefined} aria-labelledby="home_clock_heading">
      <div className={styles.card_head}>
        <h2 id="home_clock_heading">
          현지 시각
        </h2>
        <div className={styles.card_actions}>
          {editing && available.length > 0 && timezones.length < max_cities && (
            <select
              className={styles.select_small}
              value=""
              aria-label="추가할 도시"
              onChange={(e) => {
                if (e.target.value) on_change([...timezones, e.target.value]);
              }}
            >
              <option value="" disabled>도시 추가</option>
              {available.map((city) => (
                <option key={city.timezone} value={city.timezone}>{city.city} ({city.country})</option>
              ))}
            </select>
          )}
          <button
            type="button"
            className={styles.tool_button}
            aria-pressed={editing}
            aria-label={editing ? "도시 편집 완료" : "도시 편집"}
            title={editing ? "도시 편집 완료" : "도시 추가·삭제"}
            onClick={() => set_editing((value) => !value)}
          >
            <StripIcon name={editing ? "check" : "settings"} />
          </button>
        </div>
      </div>
      <StripFit
        keys={timezones}
        label="도시별 현재 시각"
        more_label="도시"
        pinned={always_visible}
        render_item={(zone) => {
          const city = city_of(zone);
          const is_seoul = zone === hq_timezone;
          const local_day = now ? date_key_in_zone(now, zone) : "";
          const diff = now && !is_seoul ? diff_from_seoul(zone, now).replace("서울보다 ", "") : "";
          return (
            <li key={zone} className={`${styles.strip_item} ${styles.clock_item}`} title={now ? `${is_seoul ? "" : `${diff_from_seoul(zone, now)} · `}${format_date_ko(local_day)}` : undefined}>
              <span className={styles.clock_main}>
                <span className={styles.strip_label}>
                  <span className={styles.city_name}>{city?.city ?? zone}</span>
                  {now && is_dst(zone, now) && <abbr className={styles.dst} title="서머타임 적용 중">DST</abbr>}
                </span>
                <span className={styles.strip_value}>{now ? format_clock(now, zone) : "--:--"}</span>
              </span>
              {/* 도시 편집(× 버튼) 중에는 시차를 빼서 이름·시각·× 만 보인다 */}
              {!editing && (
                <span className={styles.strip_sub}>
                  {is_seoul ? "기준" : diff}
                </span>
              )}
              {editing && zone !== hq_timezone && <RemoveCity zone={zone} name={city?.city ?? zone} timezones={timezones} on_change={on_change} />}
            </li>
          );
        }}
        render_detail={(zone) => {
          const city = city_of(zone);
          const local_day = now ? date_key_in_zone(now, zone) : "";
          // 한 줄: 도시 · 시각 (왼쪽) / 몇 시간 느림 · × (오른쪽). 날짜는 마우스를 올리면(title) 본다
          // ×는 편집 모드가 아니어도 늘 보여 [+N] 목록에서 바로 지운다 (서울은 늘 띠에 있어 이 목록에 오지 않음)
          return (
            <span className={styles.popover_clock} title={now ? format_date_ko(local_day) : undefined}>
              <strong>{city?.city ?? zone}</strong>
              <span className={styles.strip_value}>{now ? format_clock(now, zone) : "--:--"}</span>
              {now && is_dst(zone, now) && <abbr className={styles.dst} title="서머타임 적용 중">DST</abbr>}
              <span className={styles.popover_diff}>{now ? diff_from_seoul(zone, now).replace("서울보다 ", "") : ""}</span>
              {zone !== hq_timezone && <RemoveCity zone={zone} name={city?.city ?? zone} timezones={timezones} on_change={on_change} inline />}
            </span>
          );
        }}
      />
      {save_error && <p className={styles.alert_error} role="alert">{save_error}</p>}
    </section>
  );
}
