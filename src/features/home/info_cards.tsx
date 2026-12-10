"use client";

// ③ 환율, ④ 현지 시각.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import styles from "../../app/home.module.css";
import { currencies, hq_timezone, strip_max } from "./home_constants";
import { CityDialog, city_label } from "./city_dialog";
import { CurrencyDialog } from "./currency_dialog";
import { useHomePrefs } from "./home_store";
import { date_key_in_zone, diff_from_seoul, diff_short, format_clock, format_date_ko, format_date_time_ko, day_part, is_dst } from "./home_time";
import { RateDialog, type RatesResponse } from "./rate_detail";
import { StripFit } from "./strip_fit";

// ---------------- 띠 도구 버튼 아이콘 (선 아이콘, 글자색을 따름) ----------------

const icon_paths = {
  // 편집(연필): 슬라이더 모양은 무엇을 하는 버튼인지 알기 어려워 바꿈 (2026-12-09)
  settings: "M4 20h4L19 9l-4-4L4 16z M13 7l4 4",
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

type RateInfo = { label: string; name: string; value: number | null; change: number | null };

/** 통화 하나의 표시 값: 원화 환율(JPY는 100엔), 전 영업일 대비 (마우스 설명은 두지 않음: 누르면 상세 창, 2026-12-07) */
function rate_info(code: string, data: RatesResponse | null): RateInfo {
  const meta = currencies.find((currency) => currency.code === code);
  const unit = meta?.unit ?? 1;
  const rate = data?.rates[code];
  const previous = data?.previous?.rates[code];
  // 전 영업일 대비 (오르면 빨강 ▲, 내리면 파랑 ▼). 비교 값이 있을 때만
  const change = typeof rate === "number" && typeof previous === "number" ? Math.round((rate - previous) * unit * 100) / 100 : null;
  return { label: `${unit !== 1 ? `${unit} ` : ""}${code}`, name: meta?.name ?? "", value: typeof rate === "number" ? rate * unit : null, change };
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
/** 편집 중에 보이는 [+ 통화 추가]·[+ 국가 추가] 버튼. 누르면 검색 창이 바로 열린다 (2026-12-09, 그 전에는 드롭다운).
 *  최대 개수가 차면 버튼을 보이지 않는다 ('최대 4개' 글자는 두지 않음. ×로 하나를 빼면 다시 나타남) */
function AddButton({ label, full, on_click }: { label: string; full: boolean; on_click: () => void }) {
  if (full) return null;
  return (
    <button type="button" className={styles.strip_add} onClick={on_click}>
      + {label}
    </button>
  );
}

export function RatesCard({ selected: saved, on_change, save_error }: { selected: string[]; on_change: (next: string[]) => void; save_error: string }) {
  // 최대 개수까지만 보인다 (예전에 더 넣어 둔 통화는 앞에서부터. 하나를 빼거나 넣으면 보이는 것만 저장)
  const selected = saved.slice(0, strip_max);
  const [editing, set_editing] = useState(false);
  const [adding, set_adding] = useState(false);
  const card_ref = useRef<HTMLElement>(null);
  const [state, set_state] = useState<RatesState>({ status: "loading", data: null });
  // 상세 창을 연 통화 (환율을 누르면)
  const [detail, set_detail] = useState<string | null>(null);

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

  // 최소 1개는 남긴다
  const remove = (code: string) => selected.length > 1 && on_change(selected.filter((item) => item !== code));

  const data = "data" in state ? state.data : null;
  const basis = data
    ? `${data.source.name} · 고시일 ${format_date_ko(data.reference_date)} · 갱신 ${format_date_time_ko(data.fetched_at)} (30분마다 자동 확인)\n${data.source.basis}`
    : undefined;

  return (
    <section ref={card_ref} className={`${styles.card} ${styles.strip_card}`} aria-labelledby="home_rates_heading">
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
          {editing && <AddButton label="통화 추가" full={selected.length >= strip_max} on_click={() => set_adding(true)} />}
          <button
            type="button"
            className={styles.tool_button}
            aria-pressed={editing}
            aria-label={editing ? "환율 편집 완료" : "환율 편집"}
            title={editing ? "편집 완료" : "통화 추가·삭제"}
            onClick={() => set_editing((value) => !value)}
          >
            <StripIcon name={editing ? "check" : "settings"} />
          </button>
        </div>
      </div>
      <StripFit
        keys={selected}
        label="관심 통화 환율 (원화)"
        more_label="통화"
        pinned={strip_max}
        render_item={(code) => {
          const info = rate_info(code, data);
          return (
            <li key={code} className={styles.strip_item} title={info.name || undefined}>
              {/* 누르면 상세 창 (편집 중에는 이름·값과 ×만) */}
              <button type="button" className={styles.rate_open} disabled={editing || !data} onClick={() => set_detail(code)} aria-label={`${info.label} 환율 상세 보기`}>
                {/* 넓은 화면은 한 줄: 코드 | 환율 + 전일 대비 (통화 이름은 숨기고 칸의 마우스 설명으로, 2026-12-09). 좁은 화면(1200px 이하)은 예전 모양 */}
                <span className={styles.strip_label}>
                  {info.label}
                  {info.name && <span className={styles.strip_name}>{info.name}</span>}
                </span>
                <RateValue info={info} has_data={Boolean(data)} />
              </button>
              {editing && selected.length > 1 && (
                <button type="button" className={styles.remove_button} onClick={() => remove(code)} aria-label={`${info.label} 삭제`}>×</button>
              )}
            </li>
          );
        }}
        render_detail={() => null /* 최대 개수 안에서는 [+N]이 생기지 않는다 */}
      />
      {state.status === "not_configured" && (
        <p className={styles.state_line} title="서버에 환율 API 인증키가 없습니다. .env.local에 KOREAEXIM_API_KEY를 넣고 서버를 다시 시작하세요.">환율 연결 전 · 서버에 인증키 필요</p>
      )}
      {state.status === "error" && (
        <p className={styles.state_line} role="alert" title={state.message}>
          환율을 불러오지 못함{state.data && " · 이전 값 표시 중"}
        </p>
      )}
      {data && !data.stale && state.status !== "error" && (
        <p className={styles.card_note}>
          {data.source.name} · 고시일 {format_date_ko(data.reference_date)} · 갱신 {format_clock(new Date(data.fetched_at), hq_timezone)}
        </p>
      )}
      {adding && <CurrencyDialog selected={selected} max={strip_max} on_close={() => set_adding(false)} anchor={card_ref} />}
      {detail && data && <RateDialog code={detail} data={data} on_close={() => set_detail(null)} />}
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

function RemoveCity({ zone, name, timezones, on_change }: { zone: string; name: string; timezones: string[]; on_change: (next: string[]) => void }) {
  return (
    <button
      type="button"
      className={styles.remove_button}
      onClick={() => on_change(timezones.filter((item) => item !== zone))}
      aria-label={`${name} 삭제`}
    >
      ×
    </button>
  );
}

export function ClockCard({ timezones: saved, on_change, save_error }: { timezones: string[]; on_change: (next: string[]) => void; save_error: string }) {
  // 최대 개수(한국 포함)까지만 보인다
  const timezones = saved.slice(0, strip_max);
  const now = useNow();
  const [editing, set_editing] = useState(false);
  const [adding, set_adding] = useState(false);
  const custom = useHomePrefs().value.custom_cities;
  const card_ref = useRef<HTMLElement>(null);

  // '1시간 느림'까지 넣으면 이름이 '…'로 줄어드는 칸이 하나라도 있으면, 모든 칸이 짧은 시차('−1h')를 쓴다 (home.module.css의 data-compact).
  // 칸 폭만으로는 이름·시차 길이를 알 수 없어 실제로 재서 정한다. 폭이 바뀔 때마다 긴 문구로 되돌려 다시 잰다
  const zone_key = timezones.join(",");
  const minute = now ? Math.floor(now.getTime() / 60000) : 0;
  useEffect(() => {
    const card = card_ref.current;
    if (!card) return;
    const measure = () => {
      delete card.dataset.compact;
      delete card.dataset.aligned;
      card.style.removeProperty("--clock_name_w");
      card.style.removeProperty("--clock_diff_w");
      card.style.removeProperty("--clock_base_shift");
      const names = card.querySelectorAll<HTMLElement>(`.${styles.clock_item} .${styles.city_name}`);
      if ([...names].some((name) => name.scrollWidth > name.clientWidth)) {
        card.dataset.compact = "";
        return;
      }
      // 시각 자리 맞추기 (2026-12-09 담당자 요청: 칸마다 시각 위치가 다름): 이름 칸과 시차 칸의 폭을 모든 칸에서 가장 긴 글자에 맞춘다.
      // 이름은 시각 쪽(오른쪽)으로, 시차는 시각 쪽(왼쪽)으로 붙이므로 시각은 모든 칸에서 같은 자리, 글자 사이 간격도 같다.
      // 편집 중이거나 좁아서 짧은 시차로 바뀐 상태에는 쓰지 않는다
      if (card.querySelector(`.${styles.clock_item} > .${styles.remove_button}`)) return;
      const shown = `.${styles.strip_list} .${styles.clock_item}`;
      const widest = (selector: string) => Math.max(0, ...[...card.querySelectorAll<HTMLElement>(`${shown} ${selector}`)].map((element) => element.offsetWidth));
      const name_width = widest(`.${styles.city_name}`);
      const diff_width = widest(`.${styles.clock_full}`);
      if (!name_width) return;
      card.style.setProperty("--clock_name_w", `${name_width + 1}px`);
      card.style.setProperty("--clock_diff_w", `${diff_width + 1}px`);
      card.dataset.aligned = "";
      // 대한민국 칸의 '기준'은 시각 끝과 칸 오른쪽 끝의 가운데에 (2026-12-10 담당자 제안: 두 글자뿐이라 오른쪽이 비어 보임).
      // 시차 칸 안에서 가운데로 두고(CSS), 칸 오른쪽에 남는 여백과 글자 사이 간격의 차이 절반만큼 더 민다
      card.style.removeProperty("--clock_base_shift");
      const base = card.querySelector<HTMLElement>(`${shown} .${styles.clock_full}[data-base]`);
      const tile = base?.closest<HTMLElement>(`.${styles.clock_item}`);
      const time = tile?.querySelector<HTMLElement>(`.${styles.clock_line}`);
      if (base && tile && time && base.offsetWidth) {
        // 대시보드를 줄여서 볼 때는 getBoundingClientRect가 줄어든 값을 주므로 CSS 단위로 되돌린다
        const scale = tile.getBoundingClientRect().width / tile.offsetWidth || 1;
        const base_rect = base.getBoundingClientRect();
        const room = (tile.getBoundingClientRect().right - base_rect.right) / scale;
        const gap = (base_rect.left - time.getBoundingClientRect().right) / scale;
        card.style.setProperty("--clock_base_shift", `${Math.round(((room - gap) / 2) * 10) / 10}px`);
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(card);
    card.querySelectorAll(`.${styles.clock_item}`).forEach((item) => observer.observe(item));
    return () => observer.disconnect();
  }, [zone_key, minute, editing, custom]);

  return (
    <section ref={card_ref} className={`${styles.card} ${styles.strip_card}`} aria-labelledby="home_clock_heading">
      <div className={styles.card_head}>
        <h2 id="home_clock_heading">
          현지 시각
        </h2>
        <div className={styles.card_actions}>
          {editing && <AddButton label="국가 추가" full={timezones.length >= strip_max} on_click={() => set_adding(true)} />}
          <button
            type="button"
            className={styles.tool_button}
            aria-pressed={editing}
            aria-label={editing ? "현지 시각 편집 완료" : "현지 시각 편집"}
            title={editing ? "편집 완료" : "국가 추가·삭제"}
            onClick={() => set_editing((value) => !value)}
          >
            <StripIcon name={editing ? "check" : "settings"} />
          </button>
        </div>
      </div>
      {adding && <CityDialog strip={timezones} max={strip_max} on_close={() => set_adding(false)} anchor={card_ref} />}
      <StripFit
        keys={timezones}
        label="국가별 현재 시각"
        more_label="국가"
        pinned={strip_max}
        render_item={(zone) => {
          const city_name = city_label(zone, custom);
          const is_seoul = zone === hq_timezone;
          const local_day = now ? date_key_in_zone(now, zone) : "";
          const diff = now && !is_seoul ? diff_from_seoul(zone, now).replace("서울보다 ", "") : "";
          // 한국 칸은 시차 자리에 '기준' (다른 칸의 '1시간 느림'이 한국 기준이라는 표시, 칸이 비어 보이지 않게)
          const short_diff = now ? (is_seoul ? "기준" : diff_short(zone, now)) : "";
          const part = now ? day_part(now, zone) : null;
          return (
            <li key={zone} className={`${styles.strip_item} ${styles.clock_item}`} data-tone={part?.tone} title={now ? `${is_seoul ? "" : `${diff_from_seoul(zone, now)} · `}${format_date_ko(local_day)}${part ? ` · ${part.label}` : ""}` : undefined}>
              {/* 넓은 화면은 한 줄: 이름 · 시차(칸이 좁으면 시차 숨김, 마우스를 올리면 보임) | 시각 + 하루 중 언제인지(낮·밤·주말 등) */}
              <span className={styles.strip_label}>
                <span className={styles.city_name}>{city_name}</span>
                {now && <span className={styles.clock_diff}> · {is_seoul ? "기준" : diff}</span>}
                {/* 넓은 화면의 한 줄 칸에서는 위 문구 대신 짧은 시차(−1h)를 보인다 (home.module.css) */}
                {short_diff && <span className={styles.clock_short}>{short_diff}</span>}
                {/* 칸이 넉넉하면 짧은 시차 대신 '1시간 느림' (home.module.css) */}
                {(diff || is_seoul) && now && <span className={styles.clock_full} data-base={is_seoul || undefined}>{is_seoul ? "기준" : diff}</span>}
                {now && is_dst(zone, now) && <abbr className={styles.dst} title="서머타임 적용 중">DST</abbr>}
              </span>
              <span className={styles.clock_line}>
                <span className={styles.strip_value}>{now ? format_clock(now, zone) : "--:--"}</span>
                {part && (
                  <span className={styles.clock_state} data-tone={part.tone} title="현지 시각 기준: 새벽 0~6시 · 아침 6~9시 · 낮 9~18시 · 저녁 18~22시 · 밤 22~24시, 토·일은 주말">
                    {part.label}
                  </span>
                )}
              </span>
              {editing && zone !== hq_timezone && <RemoveCity zone={zone} name={city_name} timezones={timezones} on_change={on_change} />}
            </li>
          );
        }}
        render_detail={() => null /* 최대 개수 안에서는 [+N]이 생기지 않는다 */}
      />
      {save_error && <p className={styles.alert_error} role="alert">{save_error}</p>}
    </section>
  );
}
