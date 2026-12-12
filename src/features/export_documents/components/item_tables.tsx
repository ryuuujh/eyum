"use client";
// 수출 제품 표 · 부속물품 표 (Claude, 11/30 · 12/07 박스(Case) 표는 없앰 · 12/12 부속물품은 박스 번호(CTN No.)별 줄)
import { Fragment, useContext, useState } from "react";
import { ACC_BOX_DIM, acc_box_total, acc_carton_rows, acc_ctn_overlaps, accessory_label, ctn_no_text, line_amount, CURRENCIES, currency_info, doc_currency, hs_display, is_foc, money, n2, pallet_geometry, PALLET_KEY_NAME, pallet_plan, pallet_size_of, round_to, type AccessoryLine, type BoxSplit, type ProductLine } from "../calc";
import type { AccCarton, CiplDoc, SourceAccessory } from "../types";
import { MarkMissing, NumField } from "./fields";
import s from "../cipl.module.css";

type Update = (fn: (d: CiplDoc) => void, msg?: string) => void;

/** CI 통화 고르기: 표 머리글 "단가 (KRW)" 안에서 바로 고른다 (송장 하나에 하나. 단가·금액·합계가 모두 이 통화) */
function CurrencySelect({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <select className={s.th_select} value={value} aria-label="CI 통화" title="CI 통화 (단가·금액 모두 이 통화)" onChange={(e) => onChange(e.target.value)}>
      {CURRENCIES.map((c) => <option key={c.code} value={c.code}>{c.code}</option>)}
    </select>
  );
}

/**
 * 미등록·미입력 글씨: PI 반영이나 [누락 확인] 전에는 회색, 그 뒤에는 빨강 (12/07 요청: PI 올리기 전에는 빨간 표시 없음).
 * 입력 형식 오류(qty_err)는 담당자가 넣은 값에 대한 것이라 언제나 빨강
 */
function useMissClass() {
  const mark = useContext(MarkMissing);
  return { miss: mark ? s.sub_name_fail : s.sub_name, miss_badge: mark ? s.badge_fail : s.badge_muted };
}

type BoxSource = Pick<SourceAccessory, "units_per_ctn" | "ctn_net_kg" | "ctn_gross_kg">;
/** 박스 종류별 줄: 입수만큼 든 박스 N개 + 남은 개 수가 든 박스 1개 (PL 두 줄과 같은 값, 제품) */
function box_rows(x: BoxSource, l: BoxSplit) {
  const upc = Number(x.units_per_ctn) || 0, net = Number(x.ctn_net_kg) || 0, gross = Number(x.ctn_gross_kg) || 0;
  return [
    ...(l.full ? [{ pks: upc, box: l.full, pack: l.full * upc, nw: round_to(l.full * net, 2), gw: round_to(l.full * gross, 2), calc: false }] : []),
    { pks: l.part, box: 1, pack: l.part, nw: l.part_nw, gw: l.part_gw, calc: true },
  ];
}

// Pallet 칸: 다른 숫자 칸처럼 오른쪽 정렬 (12/11 요청). 12/11 Box 앞으로 옮김 (HS Code 다음)
const PALLET_CELL = { textAlign: "right", paddingLeft: 12 } as const;   // HS Code와 붙어 보이지 않게 왼쪽 여백 (12/11, 후속 요청으로 24 → 12 · 열은 내용 폭에 맞춤)
// CTN · Q'TY/CTN · Q'TY (EA) 머리글(12/11 CI · PL과 통일): 내용만큼만 넓게 (남는 폭이 이 세 칸 사이로 벌어지지 않게, 12/11 요청)
const TIGHT = { width: "1%", whiteSpace: "nowrap" } as const;
/** 이 제품이 든 팔레트 줄: 번호 · 팔레트 1개에 든 이 제품 박스 수 · 혼합 여부 · 마우스 설명(함께 든 제품, 적재율) */
function pallet_rows(plan: ReturnType<typeof pallet_plan>, code: string) {
  return plan.groups.flatMap((g) => {
    const mine = g.items.find((i) => i.code === code);
    if (!mine) return [];
    const no = g.from === g.to ? `#${g.from}` : `#${g.from}–#${g.to}`;
    const pack = mine.pack_each != null ? ` · ${mine.pack_each.toLocaleString("en-US")} EA` : "";
    const title = g.mixed
      ? `${no} 혼합 팔레트: ${g.items.map((i) => `${i.name} ${i.ctn_each} CTN`).join(" + ")} · 적재율 ${Math.round(g.fill * 100)}%`
      : `${no}${g.count > 1 ? ` (${g.count}개)` : ""}: 팔레트 1개에 ${mine.ctn_each} CTN${pack}${g.partial ? ` · 적재율 ${Math.round(g.fill * 100)}%` : ""}`;
    return [{ no, ctn: mine.ctn_each, mixed: g.mixed, title }];
  });
}
/** Pallet 칸 (12/11 요청: 팔레트마다 줄을 나누면 길어서). 혼합 팔레트는 "#1 혼합" 한 줄, 그 사이 단독 팔레트는 이어 "#2–#3" 한 줄.
 *  팔레트별 박스 수·함께 든 제품·적재율은 마우스 설명 */
function pallet_cell(plan: ReturnType<typeof pallet_plan>, code: string) {
  const out: { from: string; to: string; mixed: boolean; titles: string[] }[] = [];
  for (const r of pallet_rows(plan, code)) {
    const [from, to = from] = r.no.split("–"), prev = out[out.length - 1];
    if (prev && !prev.mixed && !r.mixed) { prev.to = to; prev.titles.push(r.title); }
    else out.push({ from, to, mixed: r.mixed, titles: [r.title] });
  }
  return out.map((x) => ({ text: x.from === x.to ? x.from : `${x.from}–${x.to}`, mixed: x.mixed, title: x.titles.join("\n") }));
}
// Box 칸: 오른쪽 정렬 숫자를 조금 왼쪽으로 (12/11 요청), 앞 Pallet 칸과 붙어 보이지 않게 왼쪽 여백
const BOX_CELL = { paddingRight: 22, paddingLeft: 28, whiteSpace: "nowrap" } as const;   // 줄바꿈 없음 (12/11: TOTAL 300이 "30 / 0"으로 갈라짐)

/** 팔레트 크기 (제목 옆에 한 번). 제품마다 다르면 "제품 크기" 목록 */
function pallet_sizes(lines: ProductLine[]) {
  const by = new Map<string, string[]>();
  for (const l of lines) {
    const z = l.p.pallet_size_cm;
    if (!l.p.pallet_ctn || !z?.l || !z.w) continue;
    const k = `${z.l}×${z.w}cm${l.p.pallet_layers ? ` · ${l.p.pallet_layers}단` : ""}`;
    by.set(k, [...(by.get(k) ?? []), l.p.name_ko]);
  }
  if (by.size <= 1) return [...by.keys()][0] ?? "";
  return [...by].map(([k, names]) => `${names.join("·")} ${k}`).join(" / ");
}

export function ProductTable({ lines, update, currency, onCurrency, pallet_on }: { lines: ProductLine[]; update: Update; currency: string; onCurrency: (c: string) => void; pallet_on: boolean }) {
  const { miss, miss_badge } = useMissClass();
  const c = currency_info(currency);
  // 팔레트 칸·팔레트 수는 제목 줄 [팔레트 적재]를 켰을 때만 (12/11 요청: 끄면 팔레트 관련 표시를 모두 뺌)
  const plan = pallet_plan(lines);
  const sum = (k: "ctn" | "qty" | "amt" | "nw" | "gw") => lines.reduce((a, l) => a + l[k], 0);
  const set_price = (code: string, v: number | null, name: string) => update((d) => {
    const cur = d.items[code] ?? { ctn: 0, price: null };
    d.items[code] = { ...cur, price: v, pi_price_check: false };
  }, `CI/PL 수정: ${name} 단가 → ${v ?? "미입력"}`);
  // 수출 수량은 개 수(Pack, EA)로만 넣는다. 박스 수 = 개 수 ÷ 박스당 입수(올림), 나누어떨어지지 않으면 가득 찬 박스 + 덜 찬 박스 1개 (12/04 요청)
  // 소수는 반올림하지 않고 이전 값을 유지한 채 안내 (#20 리뷰: 23.6개가 24개·2박스로 저장됨)
  const [qty_err, set_qty_err] = useState<Record<string, { msg: string; n: number }>>({});
  const set_pack = (l: ProductLine, v: number | null) => {
    const code = l.p.code;
    if (v != null && !Number.isInteger(v)) { set_qty_err((e) => ({ ...e, [code]: { msg: `개 수는 정수로 입력하세요 (${v} 미반영)`, n: (e[code]?.n ?? 0) + 1 } })); return; }
    set_qty_err((e) => { const next = { ...e }; delete next[code]; return next; });
    const upc = Number(l.p.units_per_ctn) || 0, pack = v ?? 0;
    const full = upc ? Math.floor(pack / upc) : 0, part = upc ? pack - full * upc : 0;
    update((d) => {
      const cur = d.items[code] ?? { ctn: 0, price: null };
      d.items[code] = { ...cur, ctn: full + (part ? 1 : 0), pack };
    }, `CI/PL 수정: ${l.p.name_ko} ${pack.toLocaleString("en-US")}개${upc ? ` → ${full ? `${upc}개 든 박스 ${full}개` : ""}${full && part ? " + " : ""}${part ? `${part}개 든 박스 1개` : ""}` : " (박스당 입수 미등록, 박스 수 계산 불가)"}`);
  };
  return (
    <section className={s.card}>
      {/* 팔레트 적재 체크는 제목 줄 맨 오른쪽 (12/11 요청). 켜면 아래 팔레트 카드에서 크기·높이·무게를 넣는다 */}
      <div className={s.row} style={{ justifyContent: "space-between", alignItems: "baseline", flexWrap: "wrap", gap: 8 }}>
        <h2>수출 제품 <span className={s.muted}>({lines.length}건 · 제품 관리 선택 품목{pallet_on && pallet_sizes(lines) ? ` · 팔레트 ${pallet_sizes(lines)}` : ""})</span></h2>
        <label className={s.row} style={{ gap: 6, flexWrap: "nowrap", fontWeight: 600, fontSize: 13 }}>
          <input type="checkbox" checked={pallet_on} onChange={(e) => { const on = e.target.checked; update((d) => { d.pallet = { ...d.pallet, on }; }, on ? "팔레트 적재 켬" : "팔레트 적재 끔"); }} />
          팔레트 적재
        </label>
      </div>
      <div className={s.table_wrap}>
        <table className={`${s.table} ${s.table_wide}`}>
          <thead><tr>
            <th>제품</th><th>HS Code</th>{pallet_on && <th style={{ ...PALLET_CELL, width: "1%", whiteSpace: "nowrap" }}>Pallet</th>}<th className={s.num} style={{ ...BOX_CELL, ...TIGHT }}>CTN</th><th className={`${s.num} ${s.num_wide}`} style={TIGHT}>Q&apos;TY/CTN</th><th className={`${s.num} ${s.num_wide}`} style={TIGHT}>Q&apos;TY (EA)</th>
            <th className={`${s.num} ${s.num_wide}`}><span style={{ whiteSpace: "nowrap" }}>단가<CurrencySelect value={c.code} onChange={onCurrency} /></span></th><th className={`${s.num} ${s.num_wide}`}>금액 ({c.code})</th><th className={`${s.num} ${s.num_wide}`}>N.W. (KGS)</th><th className={`${s.num} ${s.num_wide}`}>G.W. (KGS)</th>
          </tr></thead>
          <tbody>
            {lines.map((l) => (<Fragment key={l.p.code}>
              <tr>
                <td>{l.p.name_ko}<div className={l.p.name_en ? s.sub_name : miss}>{l.p.name_en || "영문 품명 미등록 (제품 관리)"}</div></td>
                <td>{l.hs ? hs_display(l.hs) : <span className={`${s.badge} ${miss_badge}`}>{l.p.hs_pending ? `HS ${l.p.hs_pending}` : "HS Code 미등록"}</span>}</td>
                {/* 팔레트 구성을 이 칸에 녹임 (12/11 요청, 따로 있던 팔레트 구성 표 삭제): 혼합 팔레트는 "#1 혼합", 단독 팔레트는 이어서 "#2–#3",
                    팔레트별 박스 수·함께 든 제품·적재율은 마우스 설명. 적재 박스 수가 없으면 표시만 (저장은 막지 않음) */}
                {pallet_on && <td style={PALLET_CELL}>
                  {(() => {
                    const c = pallet_cell(plan, l.p.code);
                    return c.length ? c.map((g) => <div key={g.text} title={g.title} style={{ whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums", lineHeight: 1.5 }}>{g.text}{g.mixed && <span className={s.muted}> 혼합</span>}</div>)
                      : l.p.pallet_ctn ? <span className={s.muted}>—</span>
                      : <span className={`${s.badge} ${s.badge_muted}`} title="제품 관리 › 수출 · 물류 › 팔레트 적재">적재 미등록</span>;
                  })()}
                </td>}
                {/* Box는 개 수 ÷ 입수로 계산해 보여 주기만 한다 (입수가 없으면 계산 불가) */}
                <td className={s.num} style={BOX_CELL}>
                  {Number(l.p.units_per_ctn) > 0 ? <b>{l.ctn.toLocaleString("en-US")}</b> : <span className={s.muted} title="박스당 입수가 없어 박스 수를 계산할 수 없음 (제품 관리)">—</span>}
                </td>
                <td className={`${s.num} ${s.num_wide}`}>{l.p.units_per_ctn ?? <span className={`${s.badge} ${s.badge_warn}`}>미등록</span>}</td>
                <td className={`${s.num} ${s.num_wide}`}>
                  <NumField key={qty_err[l.p.code]?.n ?? 0} label={`${l.p.name_ko} 수량 (개)`} value={l.qty} width={68} onCommit={(v) => set_pack(l, v)} />
                  {qty_err[l.p.code] && <div className={s.sub_name_fail} role="alert">{qty_err[l.p.code].msg}</div>}
                </td>
                <td className={`${s.num} ${s.num_wide}`}>
                  <NumField label={`${l.p.name_ko} 단가`} max_dp={4} prefix={c.symbol} step={c.dp ? "0.01" : "1"} width={72} value={l.price_pending || l.pi_price_check ? null : l.price} onCommit={(v) => set_price(l.p.code, v, l.p.name_ko)} />
                </td>
                <td className={`${s.num} ${s.num_wide}`}>{l.pi_price_check && !l.price_pending ? <span className={s.sub_name_fail}>PI 단가 확인 필요</span> : l.price_pending ? <span className={miss}>단가 입력 필요</span> : is_foc(l) ? <span className={s.muted}>F.O.C</span> : money(l.amt, c.code)}</td>
                <td className={`${s.num} ${s.num_wide}`}>{n2(l.nw)} kg</td>
                <td className={`${s.num} ${s.num_wide}`}>{n2(l.gw)} kg</td>
              </tr>
              {/* 입수로 나누어떨어지지 않으면 PL처럼 박스 종류별로 한 줄씩: "100개 든 박스 10개" 아래 "50개 든 박스 1개" (12/04 요청) */}
              {l.part > 0 && box_rows(l.p, l).map((r) => (
                <tr key={r.pks} className={s.sub_row}>
                  <td colSpan={2}>└ {r.pks.toLocaleString("en-US")}개 든 박스</td>
                  {pallet_on && <td />}<td className={s.num} style={BOX_CELL}>{r.box}</td><td className={`${s.num} ${s.num_wide}`}>{r.pks}</td><td className={`${s.num} ${s.num_wide}`}>{r.pack.toLocaleString("en-US")}</td><td /><td />
                  <td className={`${s.num} ${s.num_wide}`}>{n2(r.nw)} kg</td>
                  <td className={`${s.num} ${s.num_wide}`} title={r.calc ? `계산값: N.W = 박스 N.W × ${r.pks}/${l.p.units_per_ctn}, G.W = ${l.p.unit_gross_g ? `${r.pks}팩 × ${l.p.unit_gross_g}g + 빈 상자` : "N.W + (박스 G.W − 박스 N.W)"} — 실측과 다르면 확인` : undefined}>{n2(r.gw)} kg{r.calc ? " *" : ""}</td>
                </tr>
              ))}
            </Fragment>))}
            <tr className={s.total_row}>
              <td colSpan={2}>TOTAL</td>{pallet_on && <td style={{ ...PALLET_CELL, whiteSpace: "nowrap" }}>{plan.total ? `${plan.total} PLT` : ""}</td>}<td className={s.num} style={BOX_CELL}>{sum("ctn").toLocaleString("en-US")}</td><td /><td className={`${s.num} ${s.num_wide}`} style={{ whiteSpace: "nowrap" }}>{sum("qty").toLocaleString("en-US")}</td><td />
              <td className={`${s.num} ${s.num_wide}`}>{money(sum("amt"), c.code)}</td><td className={`${s.num} ${s.num_wide}`}>{n2(sum("nw"))} kg</td><td className={`${s.num} ${s.num_wide}`}>{n2(sum("gw"))} kg</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}

type AccProps = {
  lines: AccessoryLine[]; doc: CiplDoc; available: boolean; update: Update;
  ack: boolean; onAck: (v: boolean) => void; onRetry: () => void;
  saved_count: number;   // 이 송장에 수량이 저장된 부속물품 수 (있으면 "없이 작성"을 고를 수 없음)
};

/**
 * 팔레트로 선적 (12/11 요청): 팔레트 크기·빈 팔레트 높이·무게를 이 탭에서 넣는다 (제품 관리에 칸이 생기기 전까지).
 * 켜면 PL Dimension·CBM이 팔레트(가로 × 세로 × 적재 높이) 기준이 되고, 빈 팔레트 무게 × 팔레트 수가 G.W에 더해진다
 */
export function PalletCard({ doc, lines, update }: { doc: CiplDoc; lines: ProductLine[]; update: Update }) {
  const plan = pallet_plan(lines);
  const pal = doc.pallet;
  const size = pallet_size_of(doc, lines);
  const { geo, missing } = pallet_geometry(doc, lines, plan);
  const set = (k: "l" | "w" | "h" | "kg", what: string) => (v: number | null) =>
    update((d) => { d.pallet = { ...d.pallet, [k]: v }; }, `팔레트 ${what} → ${v ?? "비움"}`);
  if (!pal.on) return null;   // 수출 제품 제목 줄의 [팔레트 적재]를 켰을 때만 (12/11)
  const tot_cbm = geo ? geo.groups.reduce((a, g, i) => a + round_to(g.cbm_each * plan.groups[i].count, 3), 0) : 0;
  return (
    <section className={s.card}>
      <h2>팔레트 <span className={s.muted}>(PL Dimension·CBM을 팔레트 크기·부피로, 빈 팔레트 무게를 G.W에 더함)</span></h2>
      {pal.on && (<>
        <div className={s.row} style={{ gap: 20, flexWrap: "wrap", marginTop: 10, alignItems: "center" }}>
          <span className={s.row} style={{ gap: 4, flexWrap: "nowrap" }}>
            크기 <NumField label="팔레트 가로 (cm)" value={size.l} width={64} max_dp={1} onCommit={set("l", "가로")} />
            × <NumField label="팔레트 세로 (cm)" value={size.w} width={64} max_dp={1} onCommit={set("w", "세로")} /> cm
          </span>
          <span className={s.row} style={{ gap: 4, flexWrap: "nowrap" }}>
            빈 팔레트 높이 <NumField label="빈 팔레트 높이 (cm)" value={size.h} width={64} max_dp={1} onCommit={set("h", "높이")} /> cm
          </span>
          <span className={s.row} style={{ gap: 4, flexWrap: "nowrap" }}>
            팔레트 1개 무게 <NumField label="팔레트 1개 무게 (kg)" value={size.kg} width={64} max_dp={2} onCommit={set("kg", "무게")} /> kg
          </span>
        </div>
        {/* 비운 칸은 제품 관리 팔레트 값 (12/11: 제품 관리에 빈 팔레트 높이·무게 추가). 고치면 이 송장만, 지우면 다시 제품 관리 값 */}
        {size.from.length > 0 && <div className={s.muted} style={{ marginTop: 4 }}>{size.from.map((k) => PALLET_KEY_NAME[k]).join(" · ").replace("가로 · 세로", "크기")}은(는) 제품 관리 팔레트 값 (고치면 이 송장만 바뀌고, 지우면 다시 제품 관리 값){size.differ.length ? ` — ${size.differ.map((k) => PALLET_KEY_NAME[k]).join(" · ")}이(가) 제품마다 달라 첫 제품 값` : ""}</div>}
        <div style={{ marginTop: 10 }}>
          {!plan.total ? <span className={`${s.badge} ${s.badge_warn}`}>팔레트 적재가 등록된 제품이 없음 (제품 관리 › 수출 · 물류 › 팔레트 적재)</span>
            : (<>
              {missing.map((m) => <div key={m} style={{ marginBottom: 4 }}><span className={`${s.badge} ${s.badge_warn}`}>{m}</span></div>)}
              {geo && (<>
              {plan.groups.map((g, i) => (
                <div key={g.from} className={s.muted} style={{ fontVariantNumeric: "tabular-nums" }}>
                  {g.from === g.to ? `#${g.from}` : `#${g.from}–#${g.to}`} · {geo.l}×{geo.w}×{geo.groups[i].h}cm · {round_to(geo.groups[i].cbm_each * g.count, 3).toFixed(3)} CBM{g.count > 1 ? ` (${g.count}개)` : ""}
                </div>
              ))}
              <div style={{ marginTop: 4 }}><b>{plan.total} PLT · {tot_cbm.toFixed(3)} CBM{geo.kg > 0 ? ` · 빈 팔레트 ${n2(geo.kg * plan.total)} kg` : ""}</b> <span className={s.muted}>(적재 높이 = 빈 팔레트 높이 + 단 수 × 박스 높이{geo.base_h > 0 ? "" : ", 빈 팔레트 높이 미입력이라 박스 높이만"})</span></div>
              </>)}
            </>)}
        </div>
      </>)}
    </section>
  );
}

/** CTN No. 칸: 입력 중에는 칸 안에만 두고 벗어나거나 Enter를 누르면 반영 (형식이 틀려도 그대로 두고 빨간 표시) */
function CtnNoInput({ value, bad, error, label, onCommit }: { value: string; bad: boolean; error?: string; label: string; onCommit: (v: string) => void }) {
  const [draft, set_draft] = useState(value);
  const [seen, set_seen] = useState(value);
  if (seen !== value) { set_seen(value); set_draft(value); }
  const commit = () => { const v = draft.trim(); if (v !== value) onCommit(v); };
  return (
    <input className={`${s.input} ${s.ctn_no_input} ${bad ? s.missing : ""}`} value={draft} aria-label={label} title={error} aria-invalid={error ? true : undefined} placeholder="1-12" autoComplete="off"
      onChange={(e) => set_draft(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === "Enter") commit(); }} />
  );
}

export function AccessoryCard({ lines, doc, available, update, ack, onAck, onRetry, saved_count }: AccProps) {
  const { miss, miss_badge } = useMissClass();
  const mark = useContext(MarkMissing);
  const c = currency_info(doc_currency(doc));
  const cur = doc_currency(doc);
  // 표 한 줄 = 박스 번호(CTN No.) · 물품 · 그 박스(들)에 든 개 수 (12/12 요청). 같은 번호를 여러 줄에 쓰면 그 박스에 섞어 담은 것
  const rows = acc_carton_rows(lines.map((l) => l.a), doc);
  const by_id = new Map(lines.map((l) => [l.a.option_id, l]));
  const overlaps = acc_ctn_overlaps(rows);
  const boxes = acc_box_total(rows);
  // 줄을 고치면 저장된 줄 목록(acc_cartons)으로 바꾸고, 물품별 수량(CI)을 줄 수량의 합으로 맞춘다
  const edit = (fn: (list: AccCarton[]) => AccCarton[], what: string) => update((d) => {
    const list = fn(rows.map((r) => ({ ctn: r.ctn, id: r.id, qty: r.qty })));
    d.acc_cartons = list;
    for (const l of lines) {
      const id = l.a.option_id, prev = d.accessories[id] ?? { qty: 0, price: null };
      d.accessories[id] = { ...prev, qty: list.filter((r) => r.id === id).reduce((a, r) => a + r.qty, 0) };
    }
  }, `부속물품 수정: ${what}`);
  const set_row = (i: number, patch: Partial<AccCarton>, what: string) => edit((list) => list.map((r, j) => (j === i ? { ...r, ...patch } : r)), what);
  const [qty_err, set_qty_err] = useState<Record<number, { msg: string; n: number }>>({});
  const set_qty = (i: number, v: number | null) => {
    if (v != null && !Number.isInteger(v)) { set_qty_err((e) => ({ ...e, [i]: { msg: `수량은 정수로 입력하세요 (${v} 미반영)`, n: (e[i]?.n ?? 0) + 1 } })); return; }
    set_qty_err((e) => { const next = { ...e }; delete next[i]; return next; });
    set_row(i, { qty: v ?? 0 }, `${i + 1}번째 줄 수량 ${(v ?? 0).toLocaleString("en-US")}개`);
  };
  // 단가는 물품마다 하나: 어느 줄에서 고쳐도 그 물품의 모든 줄에 같이 바뀐다
  const set_price = (l: AccessoryLine, v: number | null) => update((d) => {
    const prev = d.accessories[l.a.option_id] ?? { qty: l.qty, price: null };
    d.accessories[l.a.option_id] = { ...prev, price: v };
  }, `부속물품 수정: ${accessory_label(l.a)} 단가 → ${v ?? "미입력"}`);
  // 화면 줄 순서 (12/12 요청: 같은 CTN No.는 한 칸으로 합침): 박스 번호 순서, 번호가 비었거나 틀린 줄은 뒤. 같은 번호 묶음은 붙여 놓는다
  const group_key = (r: (typeof rows)[number]) => (r.nos?.length ? ctn_no_text(r.nos) : "");
  const shown = rows.map((r, i) => ({ r, i, key: group_key(r), first: r.nos?.length ? r.nos[0] : Infinity }))
    .sort((x, y) => x.first - y.first || (x.key === y.key ? 0 : x.key < y.key ? -1 : 1) || x.i - y.i);
  const set_group_ctn = (key: string, i: number, v: string) =>
    edit((list) => list.map((r, j) => ((key ? group_key(rows[j]) === key : j === i) ? { ...r, ctn: v } : r)), `CTN No. ${key || "(빈 칸)"} → ${v || "비움"}`);
  const next_no = () => { const all = rows.flatMap((r) => r.nos ?? []); return all.length ? Math.max(...all) + 1 : 1; };
  const sum = (k: "qty" | "amt" | "nw" | "gw") => lines.reduce((a, l) => a + l[k], 0);
  // 중량 계산에 쓰는 제품 관리 값 (CTN 중량 ÷ CTN 입수). 없으면 "미등록"
  const weight_missing = (l: AccessoryLine, kind: "nw" | "gw") =>
    !l.a.units_per_ctn ? "CTN 입수 미등록" : kind === "nw" ? (l.a.ctn_net_kg == null ? "CTN 중량 미등록" : "") : (l.a.ctn_gross_kg == null && !l.a.unit_gross_g ? "CTN 중량 미등록" : "");

  return (
    <section className={s.card}>
      {/* 12/09 요청: 긴 설명은 지우고 F.O.C 안내만 제목 옆에 (수출 제품 제목과 같은 모양) */}
      <h2>부속물품 <span className={s.muted}>(단가 0 입력 시 CI에 F.O.C(No Commercial Value)로 표기 · 박스 {ACC_BOX_DIM}cm)</span></h2>
      {!available && (
        <div className={s.alert_fail} role="alert">
          <b>부속물품 정보 조회 실패.</b> 수출 선택한 부속물품이 표와 서류에서 제외됩니다.
          <div className={s.row} style={{ marginTop: 6 }}>
            <button type="button" className={`${s.btn} ${s.btn_small}`} onClick={onRetry}>다시 불러오기</button>
            {saved_count > 0 ? (
              <span>이 송장에 저장된 부속물품 {saved_count}건이 있어 다시 불러온 후 저장할 수 있습니다.</span>
            ) : (
              <label className={s.row} style={{ gap: 6 }}>
                <input type="checkbox" checked={ack} onChange={(e) => onAck(e.target.checked)} />
                부속물품 없이 작성
              </label>
            )}
          </div>
        </div>
      )}
      {available && !lines.length && <p className={s.muted}>수출 선택된 부속물품이 없습니다.</p>}
      {lines.length > 0 && (
        <div className={s.table_wrap}>
          <table className={`${s.table} ${s.table_wide}`}>
            <thead><tr>
              <th style={TIGHT} title="박스 번호 (13, 1-12). 같은 번호를 여러 줄에 쓰면 그 박스에 섞어 담은 것">CTN No.</th><th>물품명</th><th>HS Code</th><th className={`${s.num} ${s.num_wide}`} style={TIGHT}>Q&apos;TY (EA)</th>
              <th className={`${s.num} ${s.num_wide}`}>단가 ({c.code})</th><th className={`${s.num} ${s.num_wide}`}>금액 ({c.code})</th><th className={`${s.num} ${s.num_wide}`}>N.W. (KGS)</th><th className={`${s.num} ${s.num_wide}`}>G.W. (KGS)</th><th style={TIGHT} />
            </tr></thead>
            <tbody>
              {shown.map(({ r, i, key }, k) => {
                const l = by_id.get(r.id)!;
                const head = !key || k === 0 || shown[k - 1].key !== key;
                let span = 1;
                if (head && key) while (k + span < shown.length && shown[k + span].key === key) span++;
                const ctn_bad = r.nos == null || (mark && r.qty > 0 && !r.nos.length) || (r.nos ?? []).some((n) => overlaps.includes(n));
                const amt = line_amount(r.qty, l.price, cur);
                return (
                  <tr key={r.key} className={!head ? s.acc_mixed_row : undefined}>
                    {head && (
                      <td rowSpan={span} className={s.acc_ctn_cell}>
                        <CtnNoInput value={r.ctn} bad={ctn_bad} error={r.nos == null ? "형식 확인 (예: 13, 1-12, 1, 3)" : undefined} label={`CTN No. ${key || `${k + 1}번째 줄`}`} onCommit={(v) => set_group_ctn(key, i, v)} />
                      </td>
                    )}
                    <td>
                      {accessory_label(l.a)}
                      <div className={l.en ? s.sub_name : miss}>{l.en || "영문 품명 미등록 (제품 관리)"}</div>
                    </td>
                    <td>{l.hs ? hs_display(l.hs) : <span className={`${s.badge} ${miss_badge}`}>{l.a.hs_pending ? `HS ${l.a.hs_pending}` : "HS Code 미등록"}</span>}</td>
                    <td className={`${s.num} ${s.num_wide}`}>
                      <NumField key={qty_err[i]?.n ?? 0} label={`${i + 1}번째 줄 ${accessory_label(l.a)} 수량 (EA)`} value={r.qty} width={68} onCommit={(v) => set_qty(i, v)} />
                      {qty_err[i] && <div className={s.sub_name_fail} role="alert">{qty_err[i].msg}</div>}
                    </td>
                    <td className={`${s.num} ${s.num_wide}`}>
                      {/* 제품 관리 단가는 쓰지 않는다 (12/07 제품 관리 담당 합의). 비어 있으면 저장 막힘. 물품마다 하나 (12/12) */}
                      <NumField label={`${i + 1}번째 줄 ${accessory_label(l.a)} 단가`} max_dp={4} prefix={c.symbol} step={c.dp ? "0.01" : "1"} width={72} value={l.entry.price} onCommit={(v) => set_price(l, v)} />
                    </td>
                    <td className={`${s.num} ${s.num_wide}`}>{l.price_pending ? <span className={miss}>단가 입력 필요</span> : is_foc(l) ? <span className={s.muted}>F.O.C</span> : money(amt, c.code)}</td>
                    {(["nw", "gw"] as const).map((k) => {
                      const m = weight_missing(l, k);
                      const v = l.qty ? l[k] * r.qty / l.qty : 0;
                      const how = k === "nw" ? `CTN N.W ${l.a.ctn_net_kg ?? "?"}kg × ${r.qty}/${l.a.units_per_ctn ?? "?"}` : l.a.unit_gross_g ? `${r.qty}개 × ${l.a.unit_gross_g}g` : `CTN G.W ${l.a.ctn_gross_kg ?? "?"}kg × ${r.qty}/${l.a.units_per_ctn ?? "?"}`;
                      return <td key={k} className={`${s.num} ${s.num_wide}`} title={m ? undefined : `계산값: ${how} — 실측과 다르면 확인`}>{m ? <span className={`${s.badge} ${s.badge_warn}`}>{m}</span> : `${n2(v)} kg`}</td>;
                    })}
                    <td>
                      <span className={s.row_actions}>
                        {/* 같은 물품을 다른 박스에도 담으면: 그 물품 줄을 하나 더 (다음 박스 번호) */}
                        <button type="button" className={s.row_btn} aria-label={`${accessory_label(l.a)} 다른 박스에 나눠 담기`} title="다른 박스에 나눠 담기"
                          onClick={() => edit((list) => [...list, { ctn: String(next_no()), id: r.id, qty: 0 }], `${accessory_label(l.a)} 박스 줄 추가`)}>+</button>
                        <button type="button" className={`${s.row_btn} ${s.row_btn_del}`} aria-label={`${i + 1}번째 줄 삭제`} title="줄 삭제"
                          onClick={() => edit((list) => list.filter((_, j) => j !== i), `${i + 1}번째 줄 삭제 (${accessory_label(l.a)})`)}>×</button>
                      </span>
                    </td>
                  </tr>
                );
              })}
              <tr className={s.total_row}>
                <td style={{ whiteSpace: "nowrap" }}>{boxes ? `${boxes} CTN` : "-"}</td><td colSpan={2}>TOTAL</td><td className={`${s.num} ${s.num_wide}`}>{sum("qty").toLocaleString("en-US")}</td><td />
                <td className={`${s.num} ${s.num_wide}`}>{money(sum("amt"), c.code)}</td><td className={`${s.num} ${s.num_wide}`}>{n2(sum("nw"))} kg</td><td className={`${s.num} ${s.num_wide}`}>{n2(sum("gw"))} kg</td><td />
              </tr>
            </tbody>
          </table>
          {overlaps.length > 0 && <div className={s.sub_name_fail} role="alert" style={{ marginTop: 6 }}>CTN No. {ctn_no_text(overlaps)}이(가) 서로 다른 번호 묶음에 겹쳐 있어요. 한 박스는 같은 번호로만 적어 주세요 (예: &quot;1-12&quot;와 &quot;12&quot; → &quot;1-11&quot;과 &quot;12&quot;).</div>}
        </div>
      )}
    </section>
  );
}
