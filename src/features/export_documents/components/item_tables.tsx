"use client";
// 수출 제품 표 · 부속물품 표 (Claude, 11/30 · 12/07 박스(Case) 표는 없앰 · 12/12 부속물품은 박스 번호(CTN No.)별 줄)
import { Fragment, useContext, useState } from "react";
import { ACC_BOX_KG, acc_box_groups, acc_cartons_keep_hidden, acc_merge_same_box, CASE_NO_MAX, acc_hidden_case_nos, acc_next_case_no, acc_row_kg, acc_box_tare, acc_box_total, acc_carton_rows, acc_ctn_overlaps, accessory_label, ctn_no_text, CURRENCIES, currency_info, doc_currency, hs_display, is_foc, money, n2, pallet_plan, round_to, type AccBoxGroup, type AccCartonRow, type AccessoryLine, type BoxSplit, type ProductLine } from "../calc";
import type { AccCarton, CiplDoc, SourceProduct } from "../types";
import { MarkMissing, NumField, InfoTip } from "./fields";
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

type BoxSource = Pick<SourceProduct, "units_per_ctn" | "ctn_net_kg" | "ctn_gross_kg">;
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
                  <td className={`${s.num} ${s.num_wide}`}>{n2(r.gw)} kg{r.calc ? <InfoTip align="right" label="덜 찬 박스 G.W. 계산" text={[`N.W = 박스 N.W × ${r.pks}/${l.p.units_per_ctn}`, `G.W = ${l.p.unit_gross_g ? `${r.pks}팩 × ${l.p.unit_gross_g}g + 빈 상자` : "N.W + (박스 G.W − 박스 N.W)"}`, "계산값 · 실측과 다르면 확인"]} /> : null}</td>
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

/** CTN No. 칸: 입력 중에는 칸 안에만 두고 벗어나거나 Enter를 누르면 반영 (형식이 틀려도 그대로 두고 빨간 표시) */
function CtnNoInput({ value, bad, error, label, onCommit }: { value: string; bad: boolean; error?: string; label: string; onCommit: (v: string) => void }) {
  const [draft, set_draft] = useState(value);
  const [seen, set_seen] = useState(value);
  if (seen !== value) { set_seen(value); set_draft(value); }
  const commit = () => { const v = draft.trim(); if (v !== value) onCommit(v); };
  return (
    <input className={`${s.input} ${s.ctn_no_input} ${bad ? s.missing : ""}`} value={draft} aria-label={label} aria-invalid={error ? true : undefined} placeholder="1-12" autoComplete="off"
      onChange={(e) => set_draft(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === "Enter") commit(); }} />
  );
}

export function AccessoryCard({ lines, doc, available, update, ack, onAck, onRetry, saved_count }: AccProps) {
  const { miss, miss_badge } = useMissClass();
  const mark = useContext(MarkMissing);
  const c = currency_info(doc_currency(doc));
  const cur = doc_currency(doc);
  // 12/13 요청: 박스 하나를 기본으로 두고 그 안에 물품을 넣는다. 저장은 지금처럼 줄 목록(CTN No. · 물품 · 개 수)이고, 같은 번호의 줄이 한 박스
  const rows = acc_carton_rows(lines.map((l) => l.a), doc);
  const by_id = new Map(lines.map((l) => [l.a.option_id, l]));
  const overlaps = acc_ctn_overlaps(rows);
  const hidden_nos = acc_hidden_case_nos(doc, lines.map((l) => l.a.option_id));
  // 직접 적은 번호가 수출 선택을 해제한 물품의 박스 번호와 같으면 알린다 (막지는 않음: 그 물품과 한 박스에 담는 경우도 있음)
  const hidden_used = [...new Set(rows.filter((r) => r.qty > 0).flatMap((r) => r.nos ?? []))].filter((n) => hidden_nos.includes(n)).sort((x, y) => x - y);
  const boxes = acc_box_total(rows);
  // 막 추가해 아직 물품이 없는 박스 (저장할 줄이 없어 화면에만 둔다)
  const [empty, set_empty] = useState<string[]>([]);
  // 기본 박스(박스가 하나도 없을 때)도 해제한 물품의 번호를 피한다 (PR #64 3차 ②)
  const groups = acc_box_groups(rows, empty, acc_next_case_no([], hidden_nos));
  const [box_msg, set_box_msg] = useState("");
  const placed = new Set(groups.flatMap((g) => g.items.map((x) => x.r.id)));
  const unplaced = lines.filter((l) => !placed.has(l.a.option_id));
  // 줄을 고치면 저장된 줄 목록(acc_cartons)으로 바꾸고, 물품별 수량(CI)을 줄 수량의 합으로 맞춘다. 박스에 넣지 않은 빈 줄은 저장하지 않는다
  // 지금 목록에 없는 물품(서류 포함 해제·제품 관리에서 안 보임)의 저장 줄은 그대로 둔다. 다시 포함하면 박스 번호·박스별 수량이 돌아온다 (PR #64 재검토 ②)
  const edit = (fn: (list: AccCarton[]) => AccCarton[], what: string) => update((d) => {
    // 같은 물품·같은 박스 번호 줄은 합친다 (번호를 같게 바꿨을 때 중복 줄이 남지 않게)
    const list = acc_merge_same_box(fn(rows.map((r) => ({ ctn: r.ctn, id: r.id, qty: r.qty }))).filter((r) => r.qty > 0 || r.ctn.trim()));
    d.acc_cartons = acc_cartons_keep_hidden(list, d.acc_cartons, lines.map((l) => l.a.option_id));
    for (const l of lines) {
      const id = l.a.option_id, prev = d.accessories[id] ?? { qty: 0, price: null };
      d.accessories[id] = { ...prev, qty: list.filter((r) => r.id === id).reduce((a, r) => a + r.qty, 0) };
    }
  }, `부속물품 수정: ${what}`);
  const [qty_err, set_qty_err] = useState<Record<number, { msg: string; n: number }>>({});
  const set_qty = (i: number, l: AccessoryLine, box: string, v: number | null) => {
    if (v != null && !Number.isInteger(v)) { set_qty_err((e) => ({ ...e, [i]: { msg: `수량은 정수로 입력하세요 (${v} 미반영)`, n: (e[i]?.n ?? 0) + 1 } })); return; }
    set_qty_err((e) => { const next = { ...e }; delete next[i]; return next; });
    edit((list) => list.map((r, j) => (j === i ? { ...r, qty: v ?? 0 } : r)), `박스 ${box} ${accessory_label(l.a)} 수량 ${(v ?? 0).toLocaleString("en-US")}개`);
  };
  // 단가는 물품마다 하나 (CI는 물품별 한 줄): 어느 박스에서 고쳐도 그 물품의 모든 줄에 같이 바뀐다
  const set_price = (l: AccessoryLine, v: number | null) => update((d) => {
    const prev = d.accessories[l.a.option_id] ?? { qty: l.qty, price: null };
    d.accessories[l.a.option_id] = { ...prev, price: v };
  }, `부속물품 수정: ${accessory_label(l.a)} 단가 → ${v ?? "미입력"}`);
  // 새 박스 번호: 지금 박스와 수출 선택을 해제한 물품이 쓰는 번호 다음 (PR #64 재재검토 ①: 그 물품을 다시 선택하면 같은 번호 박스로 합쳐지지 않게)
  const next_no = () => acc_next_case_no(groups, hidden_nos);
  const in_group = (g: AccBoxGroup, j: number) => g.items.some((x) => x.i === j);
  const add_item = (g: AccBoxGroup, id: string) => {
    const l = by_id.get(id);
    if (l) edit((list) => [...list, { ctn: g.ctn, id, qty: 0 }], `박스 ${g.ctn || "(번호 없음)"}에 ${accessory_label(l.a)} 넣기`);
  };
  const remove_item = (g: AccBoxGroup, i: number, l: AccessoryLine) => {
    // 12/13 요청: 박스를 지우는 단추는 두지 않고, 박스의 마지막 물품을 빼면 박스도 없어진다
    if (g.items.length === 1) set_empty((e) => e.filter((k) => k !== g.key));
    edit((list) => list.filter((_, j) => j !== i), `박스 ${g.ctn || "(번호 없음)"}에서 ${accessory_label(l.a)} 빼기`);
  };
  const set_box_ctn = (g: AccBoxGroup, v: string) => {
    // 물품을 넣기 전의 기본 박스 번호를 바꾸면 그 번호를 빈 박스로 기억한다 (PR #64 3차 ②: 물품을 넣으면 1번으로 돌아가던 것)
    set_empty((e) => (e.includes(g.key) ? e.map((k) => (k === g.key ? v : k)) : g.items.length ? e : [...e, v]));
    if (g.items.length) edit((list) => list.map((r, j) => (in_group(g, j) ? { ...r, ctn: v } : r)), `박스 번호 ${g.ctn || "(빈 칸)"} → ${v || "비움"}`);
  };
  // 빈 박스는 하나만 (물품을 넣지 않은 박스가 남아 있지 않게: 지울 단추가 없으므로)
  const has_empty = groups.some((g) => !g.items.length);
  const add_box = () => {
    if (has_empty) return;
    const n = next_no();
    // Case No.는 9999까지 (PR #64 3차 후속: 그 뒤로는 말없이 추가되지 않았음)
    if (n > CASE_NO_MAX) { set_box_msg(`Case No.는 ${CASE_NO_MAX}번까지 쓸 수 있어 새 박스를 만들 수 없어요. 비어 있는 번호를 Case No. 칸에 직접 적어 주세요.`); return; }
    set_box_msg("");
    set_empty((e) => [...e, String(n)]);
  };
  const sum = (k: "qty" | "amt" | "nw" | "gw") => lines.reduce((a, l) => a + l[k], 0);
  // 줄 중량 = 물품 중량을 줄 수량 비율로 나눈 값 (2026-12-13: 물품 중량 = 제품 관리 개당 순중량 × 수량, G.W = N.W).
  // PL과 같은 함수(acc_row_kg)로 나눠, 줄 값의 합이 물품 합계와 같다 (PR #64 재검토 ①)
  const kg_of = acc_row_kg(lines, rows, cur);
  const row_kg = (r: AccCartonRow, k: "nw" | "gw") => kg_of.get(r.key)?.[k] ?? 0;
  // 중량 계산에 쓰는 제품 관리 값 (개당 순중량). 없으면 "미등록"
  const weight_missing = (l: AccessoryLine) => (l.a.unit_net_g ? "" : "개당 순중량 미등록");
  const COLS = 9;

  return (
    <section className={s.card}>
      {/* 12/09 요청: 긴 설명은 지우고 F.O.C 안내만 제목 옆에 (수출 제품 제목과 같은 모양) */}
      <h2>부속물품 <span className={s.muted}>(단가 0 입력 시 CI에 F.O.C(No Commercial Value)로 표기)</span></h2>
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
              <th style={TIGHT}>Case No.<InfoTip label="Case No. 설명" text={["부속물품 박스 번호 (PL Case No.)", "같은 구성의 박스가 여러 개면 1-12처럼 입력", "[+ 물품]으로 이 박스에 물품 추가"]} /></th><th>물품명</th><th>HS Code</th><th className={`${s.num} ${s.num_wide}`} style={TIGHT}>Q&apos;TY (EA)</th>
              <th className={`${s.num} ${s.num_wide}`}>단가 ({c.code})<InfoTip align="right" label="단가 설명" text={["같은 물품은 박스가 달라도 단가 하나", "CI에는 물품별로 한 줄", "0 입력 시 F.O.C"]} /></th><th className={`${s.num} ${s.num_wide}`}>금액 ({c.code})</th>
              <th className={`${s.num} ${s.num_wide}`}>N.W. (KGS)<InfoTip align="right" label="N.W. 설명" text={["제품 관리 개당 순중량 × 수량", "계산값 · 실측과 다르면 확인"]} /></th><th className={`${s.num} ${s.num_wide}`}>G.W. (KGS)<InfoTip align="right" label="G.W. 설명" text={["물품 G.W. = 순중량", `빈 박스 ${ACC_BOX_KG} kg × 박스 수는 TOTAL G.W.·PL 박스 줄에 더함`]} /></th><th style={TIGHT} />
            </tr></thead>
            <tbody>
              {groups.map((g, gi) => {
                const n_box = g.nos?.length ?? 0;
                // 박스 묶음의 물품 수량 합 < 박스 수면 빈 박스가 생김 (PR #64 4차 ④, 저장 막힘과 같은 기준)
                const g_qty = g.items.reduce((a, { r }) => a + (r.qty > 0 ? r.qty : 0), 0);
                const too_few = g_qty > 0 && g_qty < n_box;
                const ctn_bad = g.nos == null || (mark && !g.nos.length) || (g.nos ?? []).some((n) => overlaps.includes(n)) || too_few;
                const choices = lines.filter((l) => !g.items.some((x) => x.r.id === l.a.option_id));
                const show_add = choices.length > 0 && !!g.ctn.trim();
                // 박스 G.W. = 물품 G.W. 합 + 빈 박스 무게 × 박스 수 (12/13, PL과 같은 값)
                const box_gw = g.items.reduce((a, { r }) => a + row_kg(r, "gw"), 0) + acc_box_tare(g.items.some((x) => x.r.qty > 0) ? n_box : 0);   // 수량 0만 든 박스는 박스 수(TOTAL CTN)에 안 들어가므로 빈 박스 무게도 빼고
                const label = g.ctn || `${gi + 1}번째 박스`;
                const ctn_err = g.nos == null ? "형식 확인 (예: 13, 1-12, 1, 3)" : !g.nos.length ? (mark ? "박스 번호 입력" : undefined) : too_few ? `${n_box}박스인데 물품이 모두 ${g_qty}개 — 박스 번호나 수량 확인` : undefined;
                // 12/13 요청: 박스는 맨 왼쪽 칸 하나로 (그 박스의 물품 줄을 세로로 합침). 물품 추가도 그 칸 안의 [+]로 (줄을 따로 쓰지 않음)
                const span = Math.max(1, g.items.length);
                // 박스 칸은 한 줄로 (12/13 요청: 물품이 하나여도 세로로 넓어지지 않게): Case No. 칸 옆에 [+](물품 추가). 12/13: 부속물품 박스 번호는 Case No.로
                // 박스 G.W.·박스 수 안내는 세로 공간이 있을 때(물품 2줄 이상)만 글자로, 아니면 칸에 마우스를 올리면 보임
                const box_info = [n_box > 1 ? `박스 ${n_box}개 (수량은 합계)` : "", g.items.length ? `G.W. ${n2(box_gw)} kg (빈 박스 ${ACC_BOX_KG} kg${n_box > 1 ? ` × ${n_box}` : ""} 포함)` : ""].filter(Boolean);
                const box_cell = (
                  <td rowSpan={span} className={s.acc_ctn_cell}>
                    <div className={s.acc_ctn_line}>
                      <CtnNoInput value={g.ctn} bad={ctn_bad} error={ctn_err} label={`박스 ${label} Case No.`} onCommit={(v) => set_box_ctn(g, v)} />
                      {show_add && (
                        <select className={s.acc_add_select} value="" aria-label={`박스 ${label}에 물품 추가`} onChange={(e) => add_item(g, e.target.value)}>
                          <option value="">+ 물품</option>
                          {choices.map((l) => <option key={l.a.option_id} value={l.a.option_id}>{accessory_label(l.a)}</option>)}
                        </select>
                      )}
                      {span === 1 && box_info.length > 0 && <InfoTip label={`박스 ${label} 정보`} text={box_info} />}
                    </div>
                    {/* 형식 오류는 칸 아래 글로 (12/14 26차: 마우스 올림 풍선 대신) */}
                    {ctn_err && <div className={s.field_err} role="alert">{ctn_err}</div>}
                    {span > 1 && box_info.map((x) => <div key={x} className={s.acc_box_note}>{x.replace(/ \(빈 박스.*\)$/, "")}</div>)}
                  </td>
                );
                return (
                  <Fragment key={g.key || `blank_${gi}`}>
                    {g.items.map(({ r, i }, k) => {
                      const l = by_id.get(r.id)!;
                      // 줄 금액 = 물품 금액(CI 한 줄)을 줄 수량 비율로 나눈 값 → 줄 합 = TOTAL (PR #64 3차 ⑧)
                      const amt = kg_of.get(r.key)?.amt ?? 0;
                      return (
                        <tr key={r.key} className={k === 0 ? s.acc_box_first : undefined}>
                          {k === 0 && box_cell}
                          <td>
                            {accessory_label(l.a)}
                            <div className={l.en ? s.sub_name : miss}>{l.en || "영문 품명 미등록 (제품 관리)"}</div>
                          </td>
                          <td style={{ whiteSpace: "nowrap" }}>{l.hs ? hs_display(l.hs) : <span className={`${s.badge} ${miss_badge}`}>{l.a.hs_pending ? `HS ${l.a.hs_pending}` : "HS Code 미등록"}</span>}</td>
                          <td className={`${s.num} ${s.num_wide}`}>
                            <NumField key={qty_err[i]?.n ?? 0} label={`박스 ${label} ${accessory_label(l.a)} 수량 (EA)`} value={r.qty} width={68} onCommit={(v) => set_qty(i, l, label, v)} />
                            {qty_err[i] && <div className={s.sub_name_fail} role="alert">{qty_err[i].msg}</div>}
                          </td>
                          <td className={`${s.num} ${s.num_wide}`}>
                            {/* 제품 관리 단가는 쓰지 않는다 (12/07 제품 관리 담당 합의). 비어 있으면 저장 막힘 */}
                            <NumField label={`박스 ${label} ${accessory_label(l.a)} 단가`} max_dp={4} prefix={c.symbol} step={c.dp ? "0.01" : "1"} width={72} value={l.entry.price} onCommit={(v) => set_price(l, v)} />
                          </td>
                          <td className={`${s.num} ${s.num_wide}`}>{l.price_pending ? <span className={miss}>단가 입력 필요</span> : is_foc(l) ? <span className={s.muted}>F.O.C</span> : money(amt, c.code)}</td>
                          {(["nw", "gw"] as const).map((k) => {
                            const m = weight_missing(l);
                            return <td key={k} className={`${s.num} ${s.num_wide}`}>{m ? <span className={`${s.badge} ${s.badge_warn}`}>{m}</span> : `${n2(row_kg(r, k))} kg`}</td>;
                          })}
                          <td>
                            <button type="button" className={`${s.row_btn} ${s.row_btn_del}`} aria-label={`박스 ${label}에서 ${accessory_label(l.a)} 빼기`} title="이 박스에서 빼기"
                              onClick={() => remove_item(g, i, l)}>×</button>
                          </td>
                        </tr>
                      );
                    })}
                    {!g.items.length && (
                      <tr className={s.acc_box_first}>
                        {box_cell}
                        <td colSpan={COLS - 1} className={s.muted}>왼쪽 [+]로 이 박스에 담을 물품을 고르세요.</td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
              <tr className={s.total_row}>
                <td style={{ whiteSpace: "nowrap", minWidth: 0 }}>{boxes ? `${boxes} CTN` : "-"}</td><td colSpan={2}>TOTAL</td><td className={`${s.num} ${s.num_wide}`}>{sum("qty").toLocaleString("en-US")}</td><td />
                <td className={`${s.num} ${s.num_wide}`}>{money(sum("amt"), c.code)}</td><td className={`${s.num} ${s.num_wide}`}>{n2(sum("nw"))} kg</td><td className={`${s.num} ${s.num_wide}`} title={`물품 G.W. 합 + 빈 박스 ${ACC_BOX_KG} kg × ${boxes}박스`}>{n2(sum("gw") + acc_box_tare(boxes))} kg</td><td />
              </tr>
            </tbody>
          </table>
          <div className={s.row} style={{ marginTop: 8, gap: 10 }}>
            <button type="button" className={`${s.btn} ${s.btn_small}`} onClick={add_box} disabled={has_empty} title={has_empty ? "빈 박스에 물품을 먼저 넣어 주세요" : undefined}>+ 박스 추가</button>
            {unplaced.length > 0 && <span className={miss}>아직 박스에 넣지 않은 물품: {unplaced.map((l) => accessory_label(l.a)).join(", ")}</span>}
          </div>
          {box_msg && <div className={s.sub_name_fail} role="alert" style={{ marginTop: 6 }}>{box_msg}</div>}
          {hidden_used.length > 0 && <div className={s.muted} role="status" style={{ marginTop: 6 }}>Case No. {ctn_no_text(hidden_used)}은(는) 수출 선택을 해제한 부속물품도 쓰는 번호예요. 그 물품을 다시 선택하면 같은 박스로 합쳐집니다. 따로 담았다면 다른 번호로 적어 주세요.</div>}
          {overlaps.length > 0 && <div className={s.sub_name_fail} role="alert" style={{ marginTop: 6 }}>Case No. {ctn_no_text(overlaps)}이(가) 여러 박스에 겹쳐 있어요. 박스마다 다른 번호로 적어 주세요 (예: &quot;1-12&quot;와 &quot;12&quot; → &quot;1-11&quot;과 &quot;12&quot;).</div>}
        </div>
      )}
    </section>
  );
}
