"use client";

// 환율 상세 창: 환율 카드에서 통화를 누르면 연다.
//   왼쪽: 오늘 매매기준율과 전 영업일 대비, 송금 받을 때(TTB)·보낼 때(TTS)와 그 차이, 장부가격, 환산 계산기
//   오른쪽: 매매기준율 추이(기간 [1주]·[1개월]·[3개월], 선 그래프, 마우스·키보드로 날짜별 값), 최고·최저·평균·기간 변동 한 줄
//   닫기는 위 ×·Esc·바깥 클릭, 아래 줄에는 출처 링크만 (2026-12-07)
// 값은 모두 한국수출입은행 고시(서버 /api/home/rates, /api/home/rates/history). 화면에서 값을 만들지 않는다.
// 오르면 빨강 ▲, 내리면 파랑 ▼ (환율 카드와 같음).
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import styles from "../../app/home.module.css";
import { currencies } from "./home_constants";
import { HomeDialog } from "./home_dialog";
import { format_date_ko } from "./home_time";

/** /api/home/rates 응답 (서버: rates_server.ts). 값은 외화 1단위 = N원 (JPY·IDR도 1단위, 화면에서 100을 곱함) */
export type RatesResponse = {
  rates: Record<string, number>;
  ttb: Record<string, number>;
  tts: Record<string, number>;
  book: Record<string, number>;
  reference_date: string;
  fetched_at: string;
  stale: boolean;
  notice?: string;
  previous?: { reference_date: string; rates: Record<string, number> };
  source: { name: string; url: string; basis: string };
};

type Point = { date: string; value: number };
/** 기간을 바꾸는 동안에는 앞 그래프를 흐리게 남겨 창 높이가 출렁이지 않게 한다 */
type HistoryState =
  | { status: "loading"; points: Point[] | null }
  | { status: "ok"; points: Point[] }
  | { status: "error"; message: string };

const periods = [
  { key: "1w", label: "1주" },
  { key: "1m", label: "1개월" },
  { key: "3m", label: "3개월" },
] as const;
type Period = (typeof periods)[number]["key"];

const krw = new Intl.NumberFormat("ko-KR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const whole = new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 0 });
const amount_format = new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 2 });
const mmdd = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;
const percent = (value: number) => `${Math.abs(value).toFixed(2)}%`;
const direction = (value: number) => (value > 0 ? "up" : value < 0 ? "down" : "same");
const arrow = (value: number) => (value > 0 ? "▲" : value < 0 ? "▼" : "–");
/** 그래프 선 색: 앱 초록 계열에서 그래프용으로 밝기·채도를 맞춘 값 (색 검사 통과) */
const line_color = "#38643f"; // 2026-12-12 채채 B안: 대시보드 강조색과 같게

export function RateDialog({ code, data, on_close }: { code: string; data: RatesResponse; on_close: () => void }) {
  const meta = currencies.find((currency) => currency.code === code);
  const unit = meta?.unit ?? 1;
  const per_one = data.rates[code];
  const rate = typeof per_one === "number" ? per_one * unit : null;
  const previous = data.previous?.rates[code];
  const change = rate !== null && typeof previous === "number" ? rate - previous * unit : null;
  const ttb = typeof data.ttb[code] === "number" ? data.ttb[code] * unit : null;
  const tts = typeof data.tts[code] === "number" ? data.tts[code] * unit : null;
  const book = typeof data.book?.[code] === "number" ? data.book[code] * unit : null;
  const [period, set_period] = useState<Period>("1m");
  const [history, set_history] = useState<HistoryState>({ status: "loading", points: null });

  function change_period(next: Period) {
    if (next === period) return;
    set_history((current) => ({ status: "loading", points: current.status === "error" ? null : current.points }));
    set_period(next);
  }

  useEffect(() => {
    let active = true;
    fetch(`/api/home/rates/history?code=${encodeURIComponent(code)}&period=${period}`, { cache: "no-store" })
      .then(async (response) => {
        const body = await response.json().catch(() => ({}));
        if (!active) return;
        if (!response.ok) return set_history({ status: "error", message: body.error ?? `추이를 가져오지 못했습니다 (${response.status})` });
        const points = (body.points as { date: string; rate: number }[]).map((point) => ({ date: point.date, value: point.rate * unit }));
        set_history({ status: "ok", points });
      })
      .catch(() => active && set_history({ status: "error", message: "환율 서버에 연결하지 못했습니다." }));
    return () => {
      active = false;
    };
  }, [code, unit, period]);

  const unit_label = `${unit !== 1 ? `${unit} ` : "1 "}${code}`;
  const shown_points = history.status === "error" ? null : history.points;

  return (
    <HomeDialog
      title={`${code} 환율`}
      on_close={on_close}
      class_name={styles.rate_dialog}
      footer={
        <>
          <a className={styles.rate_source_link} href={data.source.url} target="_blank" rel="noreferrer">
            한국수출입은행 환율 ↗
          </a>
          {/* 2026-12-12 채채 B안(두 열 760): 다른 팝업처럼 오른쪽 아래 [닫기] */}
          <button type="button" className={styles.button_secondary} onClick={on_close}>닫기</button>
        </>
      }
    >
      <div className={styles.rate_body}>
        <section className={styles.rate_left} aria-label="오늘 환율">
          <p className={styles.rate_headline}>
            <span className={styles.rate_big}>{rate !== null ? krw.format(rate) : "고시 없음"}</span>
            {rate !== null && <span className={styles.rate_won}>원</span>}
            {change !== null && previous && (
              <span className={styles.rate_delta} data-dir={direction(change)}>
                {arrow(change)} {krw.format(Math.abs(change))}원 ({percent((change / (previous * unit)) * 100)})
              </span>
            )}
          </p>
          <p className={styles.rate_basis}>
            {unit_label} 매매기준율 · {mmdd(data.reference_date)} 고시
            {data.previous && ` · ${mmdd(data.previous.reference_date)} 대비`}
          </p>
          <div className={styles.rate_tiles}>
            <RateTile label="송금 받을 때" value={ttb} sub="TTB · 외화 → 원화" />
            <RateTile label="송금 보낼 때" value={tts} sub="TTS · 원화 → 외화" />
            <RateTile label="장부가격" value={book} sub="회계 장부 기준" />
          </div>
          {/* 받을 때와 보낼 때의 차이(스프레드)는 칸 바로 아래에 (장부가격 설명으로 읽히지 않게) */}
          {ttb !== null && tts !== null && <p className={styles.rate_spread}>보낼 때와 받을 때 차이 {krw.format(tts - ttb)}원</p>}
          {typeof per_one === "number" && <Converter code={code} unit={unit} per_one={per_one} />}
        </section>
        <section className={styles.rate_right} aria-label="매매기준율 추이">
          <div className={styles.rate_section_head}>
            <h3>매매기준율 추이</h3>
            <div className={styles.rate_periods} role="group" aria-label="그래프 기간">
              {periods.map((item) => (
                <button key={item.key} type="button" aria-pressed={item.key === period} onClick={() => change_period(item.key)}>
                  {item.label}
                </button>
              ))}
            </div>
          </div>
          <p className={styles.rate_range}>
            {shown_points ? `${mmdd(shown_points[0].date)} ~ ${mmdd(shown_points[shown_points.length - 1].date)} · 단위 원` : "\u00a0"}
            {history.status === "loading" && shown_points && " · 불러오는 중…"}
          </p>
          {history.status === "loading" && !shown_points && (
            <p className={styles.rate_chart_status}>{period === "3m" ? "추이 불러오는 중… (처음에는 몇 초 걸릴 수 있음)" : "추이 불러오는 중…"}</p>
          )}
          {history.status === "error" && <p className={styles.alert_error} role="alert">{history.message}</p>}
          {shown_points && (
            <div className={styles.rate_chart_wrap} data-loading={history.status === "loading" || undefined}>
              <RateChart points={shown_points} />
              <RateStats points={shown_points} />
            </div>
          )}
        </section>
      </div>
    </HomeDialog>
  );
}

function RateTile({ label, value, sub }: { label: string; value: number | null; sub: string }) {
  return (
    <div className={styles.rate_tile}>
      <span className={styles.rate_tile_label}>{label}</span>
      <strong>{value !== null ? krw.format(value) : "–"}</strong>
      <span className={styles.rate_tile_sub} title={sub}>{sub}</span>
    </div>
  );
}

/** 환산 계산기: 외화 ↔ 원화, 어느 칸을 고쳐도 다른 칸이 바뀐다 (매매기준율 기준) */
function Converter({ code, unit, per_one }: { code: string; unit: number; per_one: number }) {
  const [foreign, set_foreign] = useState(amount_format.format(unit === 1 ? 1000 : 10000));
  const [won, set_won] = useState(whole.format((unit === 1 ? 1000 : 10000) * per_one));
  const parse = (text: string) => {
    const number = Number(text.replace(/,/g, "").trim());
    return text.trim() && Number.isFinite(number) && number >= 0 ? number : null;
  };
  return (
    <div className={styles.rate_converter}>
      <div className={styles.rate_section_head}>
        <h3>환산 계산기</h3>
        <span title="실제 송금·환전 금액은 은행 우대율·수수료에 따라 다를 수 있음 (참고용)">매매기준율 기준 · 참고용</span>
      </div>
      <div className={styles.rate_convert_row}>
        <label>
          <span>{code}</span>
          <input
            className={styles.rate_amount_input}
            inputMode="decimal"
            value={foreign}
            onChange={(e) => {
              set_foreign(e.target.value);
              const number = parse(e.target.value);
              set_won(number === null ? "" : whole.format(number * per_one));
            }}
            onBlur={() => {
              const number = parse(foreign);
              if (number !== null) set_foreign(amount_format.format(number));
            }}
          />
        </label>
        <span className={styles.rate_equals} aria-hidden="true">=</span>
        <label>
          <span>원</span>
          <input
            className={styles.rate_amount_input}
            inputMode="numeric"
            value={won}
            onChange={(e) => {
              set_won(e.target.value);
              const number = parse(e.target.value);
              set_foreign(number === null ? "" : amount_format.format(number / per_one));
            }}
            onBlur={() => {
              const number = parse(won);
              if (number !== null) set_won(whole.format(number));
            }}
          />
        </label>
      </div>
    </div>
  );
}

/** 4~5칸 눈금: 1·2·5 × 10^k 간격 */
function nice_ticks(low: number, high: number) {
  const raw = (high - low) / 4 || Math.abs(high) * 0.01 || 1;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * power).find((value) => value >= raw) ?? raw;
  const ticks: number[] = [];
  for (let value = Math.ceil(low / step) * step; value <= high + step * 1e-9; value += step) ticks.push(Number(value.toFixed(10)));
  return { ticks, step };
}

/**
 * 선 그래프 한 줄 (선 2px, 값 축은 0부터가 아니라 기간 범위라 면은 칠하지 않음, 가로 눈금선은 옅은 실선).
 * 마지막 날 값은 선 끝에 바로 쓰고, 다른 날은 마우스를 올리거나 그래프에 초점을 두고 ←→로 본다
 */
function RateChart({ points }: { points: Point[] }) {
  const box_ref = useRef<HTMLDivElement>(null);
  const [width, set_width] = useState(400);
  // 마우스·키보드로 가리킨 날. 어느 기간의 그래프에서 가리켰는지(points)도 함께 둔다:
  // 기간을 바꿔 점 수가 줄면(3개월 62점 → 1주 5점) 예전 번호(예: 61)가 남아 없는 점을 읽다가 HOME 전체가 오류로 바뀌었다(PR #37 리뷰)
  const [hover, set_hover_state] = useState<{ points: Point[]; index: number } | null>(null);
  const set_hover = (index: number | null) => set_hover_state(index === null ? null : { points, index });
  const tip_id = useId();
  const height = 150; // 2026-12-12 채채 B안: 왼쪽 계산기와 아래 끝이 비슷하게
  // 오른쪽 여백: 마지막 값을 선 끝 점 오른쪽에 써서 선과 겹치지 않게
  const pad = { top: 14, right: 64, bottom: 24, left: 56 };

  useEffect(() => {
    const box = box_ref.current;
    if (!box) return;
    const observer = new ResizeObserver(() => set_width(Math.max(240, box.clientWidth)));
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  const chart = useMemo(() => {
    const values = points.map((point) => point.value);
    const min = Math.min(...values);
    const max = Math.max(...values);
    const margin = (max - min) * 0.15 || max * 0.002;
    const { ticks, step } = nice_ticks(min - margin, max + margin);
    const low = Math.min(ticks[0], min - margin);
    const high = Math.max(ticks[ticks.length - 1], max + margin);
    const plot_w = width - pad.left - pad.right;
    const plot_h = height - pad.top - pad.bottom;
    const x = (index: number) => pad.left + (points.length === 1 ? plot_w / 2 : (index / (points.length - 1)) * plot_w);
    const y = (value: number) => pad.top + (1 - (value - low) / (high - low)) * plot_h;
    const path = points.map((point, index) => `${index ? "L" : "M"}${x(index).toFixed(1)},${y(point.value).toFixed(1)}`).join(" ");
    const tick_format = new Intl.NumberFormat("ko-KR", { minimumFractionDigits: step < 1 ? 2 : 0, maximumFractionDigits: step < 1 ? 2 : 0 });
    // 날짜 눈금 5개 (처음·끝 포함)
    const label_index = [...new Set([0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(f * (points.length - 1))))];
    return { ticks, x, y, path, tick_format, label_index };
  }, [points, width, pad.left, pad.right, pad.top, pad.bottom]);

  const last = points.length - 1;
  // 다른 기간에서 가리킨 번호이거나 범위를 벗어나면 가리키지 않은 것으로 본다
  const shown = hover && hover.points === points && hover.index >= 0 && hover.index <= last ? hover.index : null;

  function pick(event: PointerEvent<SVGRectElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = (event.clientX - rect.left) / rect.width;
    set_hover(Math.max(0, Math.min(last, Math.round(ratio * last))));
  }

  function on_key(event: KeyboardEvent<SVGSVGElement>) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight" && event.key !== "Home" && event.key !== "End") return;
    event.preventDefault();
    const at = shown ?? last;
    if (event.key === "Home") return set_hover(0);
    if (event.key === "End") return set_hover(last);
    set_hover(Math.max(0, Math.min(last, at + (event.key === "ArrowLeft" ? -1 : 1))));
  }

  const first = points[0];
  const end = points[last];
  const summary = `${mmdd(first.date)} ${krw.format(first.value)}원에서 ${mmdd(end.date)} ${krw.format(end.value)}원. 그래프에 초점을 두고 왼쪽·오른쪽 화살표로 날짜별 값을 봅니다.`;

  return (
    <div ref={box_ref} className={styles.rate_chart}>
      <svg
        width={width}
        height={height}
        role="img"
        aria-label={`${points.length}영업일 매매기준율 추이. ${summary}`}
        aria-describedby={shown !== null ? tip_id : undefined}
        tabIndex={0}
        onKeyDown={on_key}
        onBlur={() => set_hover(null)}
      >
        {chart.ticks.map((tick) => (
          <g key={tick}>
            <line x1={pad.left} x2={width - pad.right} y1={chart.y(tick)} y2={chart.y(tick)} className={styles.rate_grid} />
            <text x={pad.left - 8} y={chart.y(tick)} className={styles.rate_axis} textAnchor="end" dominantBaseline="middle">
              {chart.tick_format.format(tick)}
            </text>
          </g>
        ))}
        {chart.label_index.map((index) => (
          <text key={index} x={chart.x(index)} y={height - 6} className={styles.rate_axis} textAnchor={index === 0 ? "start" : index === last ? "end" : "middle"}>
            {mmdd(points[index].date)}
          </text>
        ))}
        <path d={chart.path} fill="none" stroke={line_color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        {/* 마지막 날: 점 + 값 (점 오른쪽, 선은 점 왼쪽에만 있어 겹치지 않음) */}
        <circle cx={chart.x(last)} cy={chart.y(end.value)} r={4} fill={line_color} stroke="#fff" strokeWidth={2} />
        {shown === null && (
          <text x={chart.x(last) + 8} y={chart.y(end.value)} className={styles.rate_end_label} textAnchor="start" dominantBaseline="middle">
            {krw.format(end.value)}
          </text>
        )}
        {shown !== null && (
          <g pointerEvents="none">
            <line x1={chart.x(shown)} x2={chart.x(shown)} y1={pad.top} y2={height - pad.bottom} className={styles.rate_crosshair} />
            <circle cx={chart.x(shown)} cy={chart.y(points[shown].value)} r={4.5} fill={line_color} stroke="#fff" strokeWidth={2} />
          </g>
        )}
        {/* 마우스 받는 판 (점보다 넓게, 가장 가까운 날로 붙음) */}
        <rect x={pad.left} y={pad.top} width={width - pad.left - pad.right} height={height - pad.top - pad.bottom} fill="transparent" onPointerMove={pick} onPointerLeave={() => set_hover(null)} />
      </svg>
      {shown !== null && (
        <div
          id={tip_id}
          className={styles.rate_tooltip}
          role="status"
          style={{ left: Math.min(Math.max(chart.x(shown), 70), width - 70), top: Math.max(0, chart.y(points[shown].value) - 52) }}
        >
          <strong>{krw.format(points[shown].value)}원</strong>
          <span>{format_date_ko(points[shown].date)}</span>
        </div>
      )}
    </div>
  );
}

/** 기간 요약 한 줄: 최고·최저(날짜)·평균·기간 변동(첫날 → 마지막 날) */
function RateStats({ points }: { points: Point[] }) {
  const values = points.map((point) => point.value);
  const high = points.reduce((best, point) => (point.value > best.value ? point : best));
  const low = points.reduce((best, point) => (point.value < best.value ? point : best));
  const average = values.reduce((sum, value) => sum + value, 0) / values.length;
  const period = ((values[values.length - 1] - values[0]) / values[0]) * 100;
  return (
    <dl className={styles.rate_stats}>
      <div>
        <dt>최고</dt>
        <dd>{krw.format(high.value)}</dd>
        <dd className={styles.rate_stat_sub}>{mmdd(high.date)}</dd>
      </div>
      <div>
        <dt>최저</dt>
        <dd>{krw.format(low.value)}</dd>
        <dd className={styles.rate_stat_sub}>{mmdd(low.date)}</dd>
      </div>
      <div>
        <dt>평균</dt>
        <dd>{krw.format(average)}</dd>
        <dd className={styles.rate_stat_sub}>{points.length}영업일</dd>
      </div>
      <div>
        <dt>기간 변동</dt>
        <dd className={styles.rate_delta} data-dir={direction(period)}>
          {arrow(period)} {percent(period)}
        </dd>
        <dd className={styles.rate_stat_sub}>
          {mmdd(points[0].date)} → {mmdd(points[points.length - 1].date)}
        </dd>
      </div>
    </dl>
  );
}
