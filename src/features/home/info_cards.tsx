"use client";

// ③ 환율, ④ 현지 시각.
import { CloseGlyph } from "./glyph_icons";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import styles from "../../app/home.module.css";
import { currencies, hq_timezone, strip_max } from "./home_constants";
import { CityDialog, city_label } from "./city_dialog";
import { CurrencyDialog } from "./currency_dialog";
import { useHomePrefs } from "./home_store";
import { date_key_in_zone, diff_from_seoul, diff_short, format_clock, format_date_ko, format_date_time_ko, day_part, is_dst } from "./home_time";
import { RateDialog, type RatesResponse } from "./rate_detail";
import { StripFit } from "./strip_fit";
import { diff_text, zone_code } from "./strip_settings";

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
  // 2026-12-14(채채 요청): 기준 단위를 늘 보인다 (1 USD, 100 JPY)
  return { label: `${unit} ${code}`, name: meta?.name ?? "", value: typeof rate === "number" ? rate * unit : null, change };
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

export function RatesCard({ selected: saved, on_change, save_error, on_settings }: { selected: string[]; on_change: (next: string[]) => void; save_error: string; on_settings?: () => void }) {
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
          환율 <span className={styles.count}>{data ? `${mmdd(data.reference_date)} 고시 · 원화 기준` : "원화 기준"}</span>
        </h2>
        <div className={styles.card_actions}>
          {state.status === "not_configured" && (
            <span className={styles.state_badge} data-state="off" title={`${state.message} .env.local에 KOREAEXIM_API_KEY를 넣고 서버를 다시 시작하세요.`}>미연동</span>
          )}
          {data?.stale && (
            <span className={styles.state_badge} data-state="warn" title={data.notice}>갱신 실패</span>
          )}
          {/* 설정 창을 쓰면(2026-12-12 채채 시안) 환율 쪽 버튼은 두지 않고 띠 오른쪽 끝(현지 시각) 버튼 하나로 연다 */}
          {!on_settings && editing && <AddButton label="통화 추가" full={selected.length >= strip_max} on_click={() => set_adding(true)} />}
          {!on_settings && (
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
          )}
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
                <button type="button" className={styles.remove_button} onClick={() => remove(code)} aria-label={`${info.label} 삭제`}><CloseGlyph size={10} /></button>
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

let ink_canvas: CanvasRenderingContext2D | null = null;

/** 글자의 첫 텍스트 노드와 그 안 글자 범위 (앞뒤 빈칸 제외) */
function text_range(element: HTMLElement, first_only: boolean) {
  const node = document.createTreeWalker(element, NodeFilter.SHOW_TEXT, { acceptNode: (text) => (text.textContent?.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP) }).nextNode();
  const raw = node?.textContent ?? "";
  const start = raw.length - raw.trimStart().length;
  const end = first_only ? start + 1 : raw.trimEnd().length;
  if (!node || end <= start) return null;
  const range = document.createRange();
  range.setStart(node, start);
  range.setEnd(node, end);
  const rect = range.getBoundingClientRect();
  return rect.width ? { node, text: raw.slice(start, end), rect } : null;
}

/** 글자 상자의 왼쪽·오른쪽 끝 (화면 좌표) */
function text_box(element: HTMLElement) {
  const found = text_range(element, false);
  return found && { left: found.rect.left, right: found.rect.right };
}

/**
 * 첫 글자의 칠해진 획의 왼쪽·오른쪽 끝 (화면 좌표).
 * DOM은 글자 상자만 알려 주므로 같은 글꼴로 캔버스에서 획 끝을 재고, 고정폭 숫자처럼 상자가 더 넓으면 획이 상자 가운데 있다고 본다
 */
function ink_box(element: HTMLElement) {
  const found = text_range(element, true);
  if (!found) return null;
  const { node, rect } = found;
  ink_canvas ??= document.createElement("canvas").getContext("2d");
  const style = node.parentElement ? getComputedStyle(node.parentElement) : null;
  if (!ink_canvas || !style) return { left: rect.left, right: rect.right };
  ink_canvas.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  ink_canvas.letterSpacing = style.letterSpacing === "normal" ? "0px" : style.letterSpacing;
  const metrics = ink_canvas.measureText(found.text);
  // 대시보드를 줄여서 볼 때는 화면 좌표가 줄어 있으므로 캔버스 값(CSS 단위)에 같은 비율을 곱한다
  const zoom = element.getBoundingClientRect().width / element.offsetWidth || 1;
  const pad = (rect.width / zoom - metrics.width) / 2;
  return { left: rect.left + (pad - metrics.actualBoundingBoxLeft) * zoom, right: rect.left + (pad + metrics.actualBoundingBoxRight) * zoom };
}

function RemoveCity({ zone, name, timezones, on_change }: { zone: string; name: string; timezones: string[]; on_change: (next: string[]) => void }) {
  return (
    <button
      type="button"
      className={styles.remove_button}
      onClick={() => on_change(timezones.filter((item) => item !== zone))}
      aria-label={`${name} 삭제`}
    >
      <CloseGlyph size={10} />
    </button>
  );
}

export function ClockCard({ timezones: saved, on_change, save_error, on_settings }: { timezones: string[]; on_change: (next: string[]) => void; save_error: string; on_settings?: () => void }) {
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
      card.style.removeProperty("--clock_gap");
      card.style.removeProperty("--clock_base_shift");
      card.style.removeProperty("--clock_name_shift");
      const names = card.querySelectorAll<HTMLElement>(`.${styles.clock_item} .${styles.city_name}`);
      const clipped = () => [...names].some((name) => name.scrollWidth > name.clientWidth);
      if (clipped()) {
        card.dataset.compact = "";
        // 짧은 시차('−1h')로 바꾼 뒤에도 이름이 잘리면 자리 맞추기를 하지 않는다. 안 잘리면 아래에서 짧은 시차로 자리를 맞춘다 (2026-12-10)
        if (clipped()) return;
      }
      // 시각 자리 맞추기 (2026-12-09 담당자 요청: 칸마다 시각 위치가 다름): 이름 칸과 시차 칸의 폭을 모든 칸에서 가장 긴 글자에 맞춘다.
      // 이름은 시각 쪽(오른쪽)으로, 시차는 시각 쪽(왼쪽)으로 붙이므로 시각은 모든 칸에서 같은 자리, 글자 사이 간격도 같다.
      // 편집 중이거나 좁아서 짧은 시차로 바뀐 상태에는 쓰지 않는다
      if (card.querySelector(`.${styles.clock_item} > .${styles.remove_button}`)) return;
      const shown = `.${styles.strip_list} .${styles.clock_item}`;
      const widest = (selector: string) => Math.max(0, ...[...card.querySelectorAll<HTMLElement>(`${shown} ${selector}`)].map((element) => element.offsetWidth));
      const name_width = widest(`.${styles.city_name}`);
      // 보이는 시차: 칸이 넉넉하면 '1시간 느림'(clock_full), 좁으면 '−1h'(clock_short)
      const diff_width = widest(`.${styles.clock_full}`) || widest(`.${styles.clock_short}`);
      if (!name_width) return;
      // 시각을 칸 정중앙에 (2026-12-10 담당자 요청 — 이름 칸이 시차 칸보다 넓어 시각이 오른쪽으로 7px 치우침):
      // 이름 칸과 시차 칸을 둘 중 넓은 폭으로 같게 한다. 그만큼 칸 안에 들어가지 않으면 전처럼 각자 폭(시각은 모든 칸에서 같은 자리)
      // 늘린 쪽은 빈 자리라, 글자 끝이 칸 가장자리에서 4px 이상 떨어지면 된다(칸 안쪽 여백은 조금 써도 됨). 모자라면 글자 사이 간격을 8px에서 4px까지 줄인다
      const first_tile = card.querySelector<HTMLElement>(shown);
      const clock = first_tile?.querySelector<HTMLElement>(`.${styles.clock_line}`);
      const side = Math.max(name_width, diff_width) + 1;
      const half = first_tile && clock ? first_tile.clientWidth / 2 - 4 - clock.offsetWidth / 2 - side : -1;
      const centered_gap = Math.min(8, Math.floor(half));
      const fits = centered_gap >= 4;
      // 정중앙이 안 되면 간격 4px로 두고, 좁은 쪽 칸을 남는 자리만큼 늘려 가운데에 최대한 가깝게
      const room = first_tile && clock ? first_tile.clientWidth - 8 - clock.offsetWidth - 8 - side : 0;
      const narrow = Math.max(Math.min(name_width, diff_width) + 1, Math.min(side, Math.floor(room)));
      // 들어가면 이름 칸·시차 칸을 칸 끝(4px 안)까지 같은 폭으로 늘린다. 이름은 그 안 가운데라 칸 왼쪽 끝과 시각 사이의 가운데에 온다
      // (2026-12-10 담당자 요청 — '한국과 같음'처럼 시차가 길면 '일본' 왼쪽이 비어 보임)
      const full = fits && first_tile && clock ? Math.max(side, Math.floor(first_tile.clientWidth / 2 - 4 - clock.offsetWidth / 2 - centered_gap)) : side;
      const name_box = fits ? full : name_width >= diff_width ? side : narrow;
      const diff_box = fits ? full : diff_width > name_width ? side : narrow;
      card.style.setProperty("--clock_name_w", `${name_box}px`);
      card.style.setProperty("--clock_diff_w", `${diff_box}px`);
      card.style.setProperty("--clock_gap", `${fits ? centered_gap : 4}px`);
      card.dataset.aligned = "";
      // 이름 글자를 '칸 왼쪽 끝 ~ 시각 첫 글자'의 정확한 가운데로 (2026-12-10 담당자 확인 — 칸 안 가운데로만 두면 왼쪽이 4px 좁았다).
      // 그려진 글자 끝을 재서 양쪽 빈칸 차이의 절반만큼 민다. 칸마다 상자 모양이 같아 첫 칸에서 잰 값을 모두에 쓴다
      // 글자 상자가 아니라 실제로 칠해진 획 끝으로 잰다 (2026-12-10 담당자 확인 — 시각 숫자는 폭이 고정이라 '1'은 상자 안 왼쪽이 4px쯤 비어,
      // 상자로 맞추면 '본'~'1'이 더 넓어 보였다). 시각 숫자가 칸마다 달라 칸마다 잰다
      card.querySelectorAll<HTMLElement>(shown).forEach((item) => {
        item.style.removeProperty("--clock_name_shift");
        const name_el = item.querySelector<HTMLElement>(`.${styles.city_name}`);
        const value_el = item.querySelector<HTMLElement>(`.${styles.strip_value}`);
        // 이름(한글)은 글자 상자와 획 끝이 1px 안으로 같고 캔버스 값이 오히려 어긋나서 상자로, 시각은 첫 숫자의 획으로 잰다
        const name_ink = name_el && text_box(name_el);
        const value_ink = value_el && ink_box(value_el);
        if (!name_ink || !value_ink) return;
        const scale = item.getBoundingClientRect().width / item.offsetWidth || 1;
        // 왼쪽 끝은 칸 테두리 선(안쪽 그림자 1px)의 안쪽
        const left = (name_ink.left - item.getBoundingClientRect().left) / scale - 1;
        const right = (value_ink.left - name_ink.right) / scale;
        // 글자와 시각 사이는 4px 이상 남긴다
        const shift = Math.min((right - left) / 2, right - 4);
        if (Math.abs(shift) >= .5) item.style.setProperty("--clock_name_shift", `${Math.round(shift * 10) / 10}px`);
      });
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
          {!on_settings && editing && <AddButton label="국가 추가" full={timezones.length >= strip_max} on_click={() => set_adding(true)} />}
          <button
            type="button"
            className={styles.tool_button}
            aria-pressed={on_settings ? undefined : editing}
            aria-label={on_settings ? "환율·현지 시각 설정" : editing ? "현지 시각 편집 완료" : "현지 시각 편집"}
            title={on_settings ? "환율·현지 시각 설정" : editing ? "편집 완료" : "국가 추가·삭제"}
            onClick={() => (on_settings ? on_settings() : set_editing((value) => !value))}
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
          // 설정 창을 쓰는 한 줄 띠(2026-12-12 채채 시안): 이름 대신 나라 코드(KR·SG·FR), 시차는 '기준'·'−1시간' (이름은 마우스를 올리면)
          const code = on_settings ? zone_code(zone, custom) : "";
          const city_name = code || city_label(zone, custom);
          const is_seoul = zone === hq_timezone;
          const local_day = now ? date_key_in_zone(now, zone) : "";
          const diff = now && !is_seoul ? diff_from_seoul(zone, now).replace("한국보다 ", "") : "";
          // 한국 칸은 시차 자리에 '기준' (다른 칸의 '1시간 느림'이 한국 기준이라는 표시, 칸이 비어 보이지 않게)
          // 한국과 시각이 같은 곳(일본 등)은 '같음' — 비워 두면 그 칸만 시차 자리가 비어 어색했음 (2026-12-10 담당자). 마우스를 올리면 '한국과 같음'
          const short_diff = now ? (is_seoul ? "기준" : code ? diff_text(zone, now) : diff_short(zone, now) || "같음") : "";
          const part = now ? day_part(now, zone) : null;
          return (
            <li key={zone} className={`${styles.strip_item} ${styles.clock_item}`} data-tone={part?.tone} title={now ? `${is_seoul ? "" : `${diff_from_seoul(zone, now)} · `}${format_date_ko(local_day)}${part ? ` · ${part.label}` : ""}` : undefined}>
              {/* 넓은 화면은 한 줄: 이름 · 시차(칸이 좁으면 시차 숨김, 마우스를 올리면 보임) | 시각 + 하루 중 언제인지(낮·밤·주말 등) */}
              <span className={styles.strip_label}>
                <span className={styles.city_name} data-code={code ? "" : undefined} title={code ? city_label(zone, custom) : undefined}>{city_name}</span>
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
