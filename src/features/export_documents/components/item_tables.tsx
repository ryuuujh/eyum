"use client";
// 수출 제품 표 · 부속물품 표 · 박스(Case) 표 (Claude, 11/30)
import { Fragment, useState } from "react";
import { BOX_LIBRARY } from "../defaults";
import { accessory_label, case_cbm, case_gw, case_spec, CURRENCIES, currency_info, default_price, doc_currency, hs_display, is_foc, money, n2, round_to, type AccessoryLine, type ProductLine } from "../calc";
import type { AccessoryEntry, CiplDoc } from "../types";
import { NumField } from "./fields";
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

/** 박스 종류별 줄: 입수만큼 든 박스 N개 + 남은 개 수가 든 박스 1개 (PL 두 줄과 같은 값) */
function box_rows(l: ProductLine) {
  const upc = Number(l.p.units_per_ctn) || 0, net = Number(l.p.ctn_net_kg) || 0, gross = Number(l.p.ctn_gross_kg) || 0;
  return [
    ...(l.full ? [{ pks: upc, box: l.full, pack: l.full * upc, nw: round_to(l.full * net, 2), gw: round_to(l.full * gross, 2), calc: false }] : []),
    { pks: l.part, box: 1, pack: l.part, nw: l.part_nw, gw: l.part_gw, calc: true },
  ];
}

export function ProductTable({ lines, update, currency, onCurrency }: { lines: ProductLine[]; update: Update; currency: string; onCurrency: (c: string) => void }) {
  const c = currency_info(currency);
  const sum = (k: "ctn" | "qty" | "amt" | "nw" | "gw") => lines.reduce((a, l) => a + l[k], 0);
  const set_price = (code: string, v: number | null, name: string) => update((d) => {
    const cur = d.items[code] ?? { ctn: 0, price: null };
    d.items[code] = { ...cur, price: v, pi_price_check: false };
  }, `CI/PL 수정: ${name} 단가 → ${v ?? "기본값"}`);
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
      <h2>수출 제품 <span className={s.muted}>({lines.length}건 · 제품 관리 선택 품목)</span></h2>
      <div className={s.table_wrap}>
        <table className={`${s.table} ${s.table_wide}`}>
          <thead><tr>
            <th>제품</th><th>HS Code</th><th className={s.num}>Box (CTN)</th><th className={s.num}>Pks/box</th><th className={s.num}>Pack (EA)</th>
            <th className={`${s.num} ${s.num_wide}`}><span style={{ whiteSpace: "nowrap" }}>단가<CurrencySelect value={c.code} onChange={onCurrency} /></span></th><th className={`${s.num} ${s.num_wide}`}>금액 ({c.code})</th><th className={`${s.num} ${s.num_wide}`}>N.W (kg)</th><th className={`${s.num} ${s.num_wide}`}>G.W (kg)</th>
          </tr></thead>
          <tbody>
            {lines.map((l) => (<Fragment key={l.p.code}>
              <tr>
                <td>{l.p.name_ko}<div className={l.p.name_en ? s.sub_name : s.sub_name_fail}>{l.p.name_en || "영문 품명 미등록 (제품 관리)"}</div></td>
                <td>{l.hs ? hs_display(l.hs) : <span className={`${s.badge} ${s.badge_fail}`}>{l.p.hs_pending ? `HS ${l.p.hs_pending}` : "HS Code 미등록"}</span>}</td>
                {/* Box는 개 수 ÷ 입수로 계산해 보여 주기만 한다 (입수가 없으면 계산 불가) */}
                <td className={s.num}>
                  {Number(l.p.units_per_ctn) > 0 ? <b>{l.ctn.toLocaleString("en-US")}</b> : <span className={s.muted} title="박스당 입수가 없어 박스 수를 계산할 수 없음 (제품 관리)">—</span>}
                </td>
                <td className={s.num}>{l.p.units_per_ctn ?? <span className={`${s.badge} ${s.badge_warn}`}>미등록</span>}</td>
                <td className={s.num}>
                  <NumField key={qty_err[l.p.code]?.n ?? 0} label={`${l.p.name_ko} 수량 (개)`} value={l.qty} width={88} onCommit={(v) => set_pack(l, v)} />
                  {qty_err[l.p.code] && <div className={s.sub_name_fail} role="alert">{qty_err[l.p.code].msg}</div>}
                </td>
                <td className={`${s.num} ${s.num_wide}`}>
                  <NumField label={`${l.p.name_ko} 단가`} max_dp={4} prefix={c.symbol} step={c.dp ? "0.01" : "1"} width={80} value={l.price_pending || l.pi_price_check ? null : l.price} onCommit={(v) => set_price(l.p.code, v, l.p.name_ko)} />
                </td>
                <td className={`${s.num} ${s.num_wide}`}>{l.pi_price_check && !l.price_pending ? <span className={s.sub_name_fail}>PI 단가 확인 필요</span> : l.price_pending ? <span className={s.sub_name_fail}>{l.p.unit_price != null && l.p.currency !== c.code ? `${c.code} 단가 입력 필요` : "단가 입력 필요"}</span> : is_foc(l) ? <span className={s.muted}>F.O.C</span> : money(l.amt, c.code)}</td>
                <td className={`${s.num} ${s.num_wide}`}>{n2(l.nw)} kg</td>
                <td className={`${s.num} ${s.num_wide}`}>{n2(l.gw)} kg</td>
              </tr>
              {/* 입수로 나누어떨어지지 않으면 PL처럼 박스 종류별로 한 줄씩: "100개 든 박스 10개" 아래 "50개 든 박스 1개" (12/04 요청) */}
              {l.part > 0 && box_rows(l).map((r) => (
                <tr key={r.pks} className={s.sub_row}>
                  <td colSpan={2}>└ {r.pks.toLocaleString("en-US")}개 든 박스</td>
                  <td className={s.num}>{r.box}</td><td className={s.num}>{r.pks}</td><td className={s.num}>{r.pack.toLocaleString("en-US")}</td><td /><td />
                  <td className={`${s.num} ${s.num_wide}`}>{n2(r.nw)} kg</td>
                  <td className={`${s.num} ${s.num_wide}`} title={r.calc ? `계산값: N.W = 박스 N.W × ${r.pks}/${l.p.units_per_ctn}, G.W = ${l.p.unit_gross_g ? `${r.pks}팩 × ${l.p.unit_gross_g}g + 빈 상자` : "N.W + (박스 G.W − 박스 N.W)"} — 실측과 다르면 확인` : undefined}>{n2(r.gw)} kg{r.calc ? " *" : ""}</td>
                </tr>
              ))}
            </Fragment>))}
            <tr className={s.total_row}>
              <td colSpan={2}>TOTAL</td><td className={s.num}>{sum("ctn")}</td><td /><td className={s.num}>{sum("qty").toLocaleString("en-US")}</td><td />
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

export function AccessoryCard({ lines, doc, available, update, ack, onAck, onRetry, saved_count }: AccProps) {
  const set = (l: AccessoryLine, patch: Partial<AccessoryEntry>, what: string) => update((d) => {
    d.accessories[l.a.option_id] = { ...l.entry, case_no: l.case_no, ...patch };
  }, `부속물품 수정: ${accessory_label(l.a)} ${what}`);
  const c = currency_info(doc_currency(doc));
  // 수량은 정수만 (소수는 이전 값 유지 + 안내)
  const [qty_err, set_qty_err] = useState<Record<string, { msg: string; n: number }>>({});
  const set_qty = (l: AccessoryLine, v: number | null) => {
    const id = l.a.option_id;
    if (v != null && !Number.isInteger(v)) { set_qty_err((e) => ({ ...e, [id]: { msg: `수량은 정수로 입력하세요 (${v} 미반영)`, n: (e[id]?.n ?? 0) + 1 } })); return; }
    set_qty_err((e) => { const next = { ...e }; delete next[id]; return next; });
    set(l, { qty: v ?? 0 }, "수량");
  };
  const tot = { amt: lines.reduce((a, l) => a + l.amt, 0), nw: lines.reduce((a, l) => a + l.nw, 0), gw: lines.reduce((a, l) => a + l.gw, 0) };
  const cbm = doc.cases.reduce((a, c) => a + case_cbm(c), 0);

  return (
    <section className={s.card}>
      <h2>부속물품</h2>
      <p className={s.desc}>단가 0 입력 시 CI에 F.O.C(No Commercial Value)로 표기되며, 단가 미입력 시 저장할 수 없습니다.</p>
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
        <>
          <div className={s.table_wrap}>
            <table className={`${s.table} ${s.table_wide}`}>
              <thead><tr>
                <th>물품명</th><th>HS Code</th><th title="이 물품이 들어 있는 박스 번호 (아래 박스 표)">박스 번호</th><th className={s.num}>수량</th><th>단위</th>
                <th className={`${s.num} ${s.num_wide}`}>단가 ({c.code})</th><th className={`${s.num} ${s.num_wide}`}>금액 ({c.code})</th><th className={`${s.num} ${s.num_wide}`}>N.W (kg)</th><th className={`${s.num} ${s.num_wide}`}>G.W (kg)</th>
              </tr></thead>
              <tbody>
                {lines.map((l) => (
                  <tr key={l.a.option_id}>
                    <td><b>{accessory_label(l.a)}</b><div className={l.en ? s.sub_name : s.sub_name_fail}>{l.en || "영문 이름 미등록 (제품 관리)"}</div></td>
                    <td>{l.hs ? hs_display(l.hs) : <span className={`${s.badge} ${s.badge_fail}`}>{l.a.hs_pending ? `HS ${l.a.hs_pending}` : "HS 미확정"}</span>}</td>
                    <td>
                      <select className={s.select} style={{ width: 70 }} value={l.case_no} aria-label={`${accessory_label(l.a)} 박스 번호`}
                        onChange={(e) => set(l, { case_no: Number(e.target.value) }, "박스 번호")}>
                        {doc.cases.map((c) => <option key={c.no} value={c.no}>{c.no}</option>)}
                      </select>
                    </td>
                    <td className={s.num}>
                      <NumField key={qty_err[l.a.option_id]?.n ?? 0} label={`${accessory_label(l.a)} 수량`} value={l.qty} width={64} onCommit={(v) => set_qty(l, v)} />
                      {qty_err[l.a.option_id] && <div className={s.sub_name_fail} role="alert">{qty_err[l.a.option_id].msg}</div>}
                    </td>
                    <td>PCS</td>
                    <td className={`${s.num} ${s.num_wide}`}>
                      <NumField label={`${accessory_label(l.a)} 단가`} max_dp={4} prefix={c.symbol} step={c.dp ? "0.01" : "1"} width={80} value={l.entry.price ?? default_price(l.a, c.code)} onCommit={(v) => set(l, { price: v }, "단가")} />
                    </td>
                    <td className={`${s.num} ${s.num_wide}`}>{l.price_pending ? <span className={s.sub_name_fail}>{l.a.unit_price != null && l.a.currency !== c.code ? `${c.code} 단가 입력 필요` : "단가 입력 필요"}</span> : is_foc(l) ? <span className={s.muted}>F.O.C</span> : money(l.amt, c.code)}</td>
                    <td className={`${s.num} ${s.num_wide}`}><NumField label={`${accessory_label(l.a)} 순중량`} suffix="kg" step="0.01" value={l.entry.nw} onCommit={(v) => set(l, { nw: v }, "N.W")} /></td>
                    <td className={`${s.num} ${s.num_wide}`}><NumField label={`${accessory_label(l.a)} 총중량`} suffix="kg" step="0.01" value={l.entry.gw} onCommit={(v) => set(l, { gw: v }, "G.W")} /></td>
                  </tr>
                ))}
                <tr className={s.total_row}>
                  <td colSpan={6}>TOTAL</td><td className={`${s.num} ${s.num_wide}`}>{money(tot.amt, c.code)}</td><td className={`${s.num} ${s.num_wide}`}>{n2(tot.nw)} kg</td><td className={`${s.num} ${s.num_wide}`}>{n2(tot.gw)} kg</td>
                </tr>
              </tbody>
            </table>
          </div>

          <h3>박스 (Case) <span className={s.muted}>· 크기: 등록 규격에서 선택 · G.Weight: 포장 물품 G.W 합계</span></h3>
          <div className={s.table_wrap}>
            <table className={s.table}>
              <thead><tr><th>박스 번호 (Case No.)</th><th>크기 L×W×H (cm)</th><th className={s.num}>Volume (CBM)</th><th className={s.num}>G.Weight (kg)</th><th>담긴 물품</th></tr></thead>
              <tbody>
                {doc.cases.map((c, i) => {
                  const spec = case_spec(c);
                  const inside = lines.filter((l) => l.case_no === c.no);
                  return (
                    <tr key={c.no}>
                      <td><b>{c.no}</b></td>
                      <td>
                        <select className={s.select} style={{ width: 150 }} value={spec?.id ?? ""} aria-label={`박스 ${c.no} 크기`}
                          onChange={(e) => update((d) => { d.cases[i] = { ...d.cases[i], type: e.target.value }; }, `박스 수정: Case ${c.no} 크기`)}>
                          {!spec && <option value="">- 선택 -</option>}
                          {BOX_LIBRARY.map((b) => <option key={b.id} value={b.id}>{b.l}×{b.w}×{b.h}</option>)}
                        </select>
                      </td>
                      <td className={s.num}>{case_cbm(c).toFixed(2)}</td>
                      <td className={s.num}>{n2(case_gw(c, lines))}</td>
                      <td className={s.muted}>{inside.map((l) => l.en || accessory_label(l.a)).join(", ") || "-"}</td>
                    </tr>
                  );
                })}
                <tr className={s.total_row}>
                  <td>{doc.cases.length} CASES</td><td /><td className={s.num}>{cbm.toFixed(2)}</td><td className={s.num}>{n2(tot.gw)}</td>
                  <td style={{ textAlign: "right" }}>
                    <button type="button" className={`${s.btn} ${s.btn_small}`} onClick={() => update((d) => {
                      const no = d.cases.reduce((m, x) => Math.max(m, x.no), 0) + 1;
                      d.cases.push({ no, type: d.cases[d.cases.length - 1]?.type ?? "" });
                    }, "박스 추가")}>+ 박스 추가</button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
