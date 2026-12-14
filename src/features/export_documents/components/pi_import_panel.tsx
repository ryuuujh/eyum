"use client";
// PI 불러오기 카드 + "PI 내용 확인" 창 (Claude, 11/30)
// PI 읽기에는 AI를 쓰지 않는다 (12/07): 주소는 나누지 않고 한 줄 그대로 바이어 "Address"(한 줄) 칸에 넣는다. 나누기는 담당자가 [주소 분리]를 누를 때만.
// 명세 5장 합의: 수출 제품 선택은 제품 관리 탭에서만 한다 → PI 품목은 지금 고른 제품에만 연결하고, 선택 목록은 바꾸지 않는다.
import { useState } from "react";
import { Modal } from "@/components/ui/modal";
import { combine_pi_rows, is_tbd_price, grid_from_csv, grid_from_xlsx, match_product, parse_pi, pi_price_plan, pi_row_default_on, pi_same_value, sample_pi_xlsx, type PiGrid, type PiItem, type PiResult } from "../pi_import";
import { country_name } from "../defaults";
import type { CiplDoc, CountryCode, SourceProduct } from "../types";
import { doc_currency, line_amount, money_price, round_money } from "../calc";
import s from "../cipl.module.css";

const PI_FIELDS: [string, string][] = [
  // 바이어 칸 이름은 CI/PL 화면과 같은 표기 (12/05 요청). 주소는 나누지 않고 한 줄(Address)만 (12/07)
  ["buyer.company", "Company"], ["buyer.tax_code", "Tax Code"], ["buyer.contact", "Attn"], ["buyer.email", "E-mail"], ["buyer.phone", "Tel"],
  ["addr_raw", "Address"],
  ["incoterms", "Terms of delivery"], ["payment", "결제조건"], ["pol", "Port of Loading"], ["dest", "Final Destination"], ["pod", "Port of Discharge"],
  ["manufacturer", "Manufacturer"],   // 12/07: PI Remark의 제조사 (한 줄에 하나)
  // 12/07 요청: 수출자 정보도 PI의 Seller·Shipper·Exporter 묶음에서 채운다. 지금 값과 같으면 체크하지 않는다
  ["shipper.name", "수출자 Company"], ["shipper.reg", "수출자 Registration No"], ["shipper.attn", "수출자 Attn"], ["shipper.tel", "수출자 Tel"], ["shipper.email", "수출자 E-mail"],
  ["shipper.addr", "수출자 Address"],
];

export const get_path = (o: unknown, path: string) => String(path.split(".").reduce<unknown>((x, k) => (x as Record<string, unknown> | undefined)?.[k], o) ?? "");
export function set_path(o: object, path: string, v: string) {
  const ks = path.split("."), last = ks.pop()!;
  (ks.reduce<Record<string, unknown>>((x, k) => x[k] as Record<string, unknown>, o as Record<string, unknown>))[last] = v;
}

type Row = { path: string; label: string; old_value: string; new_value: string; on: boolean };
type ProdRow = PiItem & { code: string; on: boolean };
// currency: 문서에서 찾은 통화. 못 찾으면 담당자가 확인 창에서 고를 수 있다 (고르기 전에는 단가를 채우지 않음)
// currency·basis: 파일에서 근거를 찾지 못한 줄에 담당자가 고른 통화·단가 기준 (고르기 전에는 단가를 채우지 않음)
// cur_switch: PI 통화가 CI 통화와 다를 때 CI 통화를 PI 통화로 바꿔 단가를 반영할지 (12/07 요청, 기본 켬)
// qty_only: PI 단가는 가져오지 않고 수량만 반영 (지금 단가·통화 유지, #39 4차 리뷰)
type Review = { file: string; doc: string; rows: Row[]; prods: ProdRow[]; currency: string | null; basis: "unit" | "box" | null; total: PiResult["total"]; cur_switch: boolean; qty_only: boolean };
// ctn·price가 null이면 그 값은 바꾸지 않는다 (정할 수 없는 값을 0이나 다른 통화 숫자로 덮어쓰지 않게)
// currency: CI 통화를 이 통화로 바꾼 뒤 반영 (PI 통화 ≠ CI 통화일 때. null이면 그대로)
export type PiApply = { file: string; currency: string | null; fields: [string, string][]; items: { code: string; ctn: number | null; pack: number | null; price: number | null; price_unresolved: boolean }[] };
const CURRENCIES = ["USD", "KRW", "EUR", "SGD", "JPY", "CNY"];

type Props = {
  country: CountryCode; products: SourceProduct[]; doc: CiplDoc;
  onApply: (a: PiApply) => void; onMessage: (title: string, text?: string) => void;
};

export function PiImportPanel({ country, products, doc, onApply, onMessage }: Props) {
  const [over, set_over] = useState(false);
  const [scan, set_scan] = useState<{ file: string; msg: string } | null>(null);
  const [review, set_review] = useState<Review | null>(null);

  async function run(file: File | null) {
    let grid: PiGrid;
    let name: string;
    if (!file) {
      name = `예시 PI (${country_name(country)}).xlsx`;
      set_scan({ file: name, msg: "파일 읽는 중…" });
      grid = await grid_from_xlsx(await sample_pi_xlsx(country, products));
    } else {
      name = file.name;
      const ext = (name.split(".").pop() ?? "").toLowerCase();
      if (ext === "xls") { onMessage(".xls 형식은 지원하지 않습니다.", "Excel 통합 문서(.xlsx)로 다시 저장한 후 업로드하세요."); return; }
      if (ext !== "xlsx" && ext !== "csv") { onMessage("지원하지 않는 파일 형식입니다.", "엑셀(.xlsx) 또는 CSV 파일을 업로드하세요."); return; }
      set_scan({ file: name, msg: "파일 읽는 중…" });
      const buf = await file.arrayBuffer();
      grid = ext === "csv" ? grid_from_csv(new TextDecoder("utf-8").decode(buf)) : await grid_from_xlsx(buf);
    }
    const x: PiResult = parse_pi(grid, country);
    const read = x as unknown as Record<string, unknown>;
    const old_company = get_path(doc, "shipper.name"), new_company = get_path(read, "shipper.name");
    const rows = PI_FIELDS.map(([path, label]) => {
      const new_value = get_path(read, path), old_value = get_path(doc, path);
      // 수출자 칸은 이미 값이 있거나 PI 회사가 지금 Company와 다르면 기본 체크를 끈다 (#39 리뷰, pi_row_default_on)
      return { path, label, old_value, new_value, on: pi_row_default_on(path, old_value, new_value, old_company, new_company, country) };
    });
    const prods = x.items.map((it) => { const code = match_product(it.name, products); return { ...it, code, on: !!code }; });
    set_scan(null);
    if (!rows.some((r) => r.new_value) && !prods.length) {
      onMessage("PI 내용을 인식하지 못했습니다.", "Buyer, Payment, Description 등 항목명이 포함된 PI 양식인지 확인하세요.");
      return;
    }
    set_review({ file: name, doc: x.doc, rows, prods, currency: null, basis: null, total: x.total, cur_switch: true, qty_only: false });
  }

  const start = (file: File | null) => run(file).catch((e: unknown) => {
    set_scan(null);
    onMessage("파일을 읽지 못했습니다.", e instanceof Error ? e.message : String(e));
  });

  // PI 단가 통화: 단가가 적힌 줄의 통화가 하나로 정해지면 그 통화 (줄에 없으면 문서·담당자가 고른 통화)
  const now_cur = doc_currency(doc);
  // 반영하려고 고른 품목 기준 (고른 품목이 없으면 통화 바꾸기 선택도 띄우지 않음, #39 3차 리뷰)
  // PI 통화 ≠ CI 통화면 CI 통화를 PI 통화로 바꿔 반영 (환율 환산은 하지 않음. 끄면 단가 미반영, 12/07 요청).
  // 반영할 품목을 고르지 않았거나(#39 3차 리뷰) 수량만 반영하거나, 바꿔도 반영할 새 단가가 없으면(#39 7차 재확인 1) 바꾸지 않는다.
  // 담당자가 단가를 가져오지 않기로 한 경우(수량만, 통화 바꾸기 끔)는 지금 단가·통화를 그대로 두고 "PI 단가 미반영"(저장 막힘)도 붙이지 않는다 (#39 4차 리뷰)
  const plan = review ? pi_price_plan(review.prods, products, review.currency, review.basis, now_cur, review.cur_switch, review.qty_only) : null;
  const pi_price_cur = plan?.pi_price_cur ?? null;
  const switch_to = plan?.switch_to ?? null;
  const ci_cur = plan?.ci_cur ?? now_cur;
  const keep_price = !!plan?.keep_price;
  const no_new_price = !!plan?.no_new_price;
  // 통화를 바꾸면 지금 통화로 직접 넣은 단가(무상 0 제외)는 비운다 (수출 제품 표에서 통화를 바꿀 때와 같음)
  const cleared = switch_to ? [...Object.values(doc.items), ...Object.values(doc.accessories)].filter((e) => e.price != null && e.price !== 0).length : 0;
  // 고른 PI 줄을 제품별로 합친 결과 = CI에 들어갈 값
  const totals = plan?.totals ?? [];
  // 고를 칸은 "고르기 전 상태"를 기준으로 보여 준다 (고른 뒤에도 다시 바꿀 수 있게)
  const raw_totals = review ? combine_pi_rows(review.prods.filter((r) => r.on && r.code), products, null, null, plan?.try_cur ?? ci_cur) : [];

  // 통화·합계 확인: PI Total ↔ PI 품목 금액 합 ↔ CI 반영 후 금액 (PI 통화 = CI 통화일 때만 금액 비교)
  const money = (v: number, cur: string | null) => `${cur ?? ""} ${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`.trim();
  const row_amount = (r: ProdRow) => (r.amount != null ? r.amount : r.free ? 0 : r.price != null && r.price_text.trim() ? line_amount(r.qty, r.price, r.currency ?? review?.currency ?? undefined) : null);
  const checks: { ok: boolean; text: string }[] = [];
  if (review) {
    const all_amounts = review.prods.map(row_amount);
    // 단가가 미정(TBD)인 줄은 통화 비교에서 뺀다 (단가를 가져오지 않으므로 통화 차이 경고가 맞지 않음, #39 7차 리뷰 ①)
    const row_cur = [...new Set(review.prods.filter((r) => !is_tbd_price(r.price_text)).map((r) => r.currency ?? review.currency))];
    const pi_cur = row_cur.length === 1 ? row_cur[0] : null;
    const sum_all = all_amounts.every((v) => v != null) ? Math.round(all_amounts.reduce<number>((a, v) => a + (v ?? 0), 0) * 100) / 100 : null;
    if (review.total?.amount != null && sum_all != null) {
      const ok = Math.abs(review.total.amount - sum_all) < 0.005;
      checks.push({ ok, text: ok ? `PI Total ${money(review.total.amount, review.total.currency ?? pi_cur)} = 품목 금액 합` : `PI Total(${review.total.text})과 품목 금액 합(${money(sum_all, pi_cur)})이 다릅니다. PI 원본을 확인하세요.` });
    }
    const conflicts = review.prods.filter((r) => r.currency_conflict);
    if (conflicts.length) checks.push({ ok: false, text: `통화 표시가 서로 다른 품목 ${conflicts.length}개 (${conflicts.map((r) => r.name).join(", ")}): 단가를 넣지 않습니다. PI 원본에서 통화를 확인한 뒤 단가를 직접 입력하세요.` });
    if (row_cur.length > 1) checks.push({ ok: false, text: `PI 안 통화가 섞여 있습니다 (${row_cur.map((c) => c ?? "미확인").join(", ")}).` });
    else if (pi_cur && pi_cur !== ci_cur && no_new_price) checks.push({ ok: false, text: `PI에서 반영할 수 있는 새 단가가 없어 CI 통화 ${ci_cur}와 지금 단가를 그대로 둡니다 (수량만 반영). 단가를 읽지 못한 품목은 PI 원본을 확인하세요.` });
    else if (pi_cur && pi_cur !== ci_cur && !keep_price) checks.push({ ok: false, text: `PI 통화 ${pi_cur} ≠ CI 통화 ${ci_cur}: 단가를 반영하지 않습니다. 위의 "CI 통화를 ${pi_cur}로 바꿔 반영"을 켜거나, 단가를 ${ci_cur}로 직접 입력하세요.` });
    const sel = review.prods.filter((r) => r.on && r.code);
    const sel_amounts = sel.map(row_amount);
    const applied = totals.length > 0 && totals.every((x) => x.pack != null && (x.price != null || keep_price || !x.price_unresolved));
    if (sel.length && pi_cur === ci_cur && applied && !keep_price && sel_amounts.every((v) => v != null)) {
      const pi_sum = Math.round(sel_amounts.reduce<number>((a, v) => a + (v ?? 0), 0) * 100) / 100;
      const ci_sum = round_money(totals.reduce((a, x) => a + line_amount(x.pack ?? 0, x.price ?? 0, ci_cur), 0), ci_cur);
      const ok = Math.abs(pi_sum - ci_sum) < 0.005;
      checks.push({ ok, text: ok ? `CI 반영 합계 ${money(ci_sum, ci_cur)} = PI 선택 품목 금액` : `CI 반영 합계 ${money(ci_sum, ci_cur)} ≠ PI 선택 품목 금액 ${money(pi_sum, ci_cur)}. 수량·단가를 확인하세요.` });
    } else if (sel.length && !applied) checks.push({ ok: false, text: "일부 품목의 수량·단가가 미반영되어 합계를 비교하지 않았습니다. 반영 후 CI 금액을 확인하세요." });
  }

  function apply() {
    if (!review) return;
    onApply({
      file: review.file, currency: switch_to,
      fields: review.rows.filter((r) => r.on).map((r) => [r.path, r.new_value]),
      // 개 수를 정할 수 있는 제품만 반영 (입수가 없어도 개 수는 반영, 박스 수는 계산 불가로 남음)
      items: totals.filter((x) => x.pack != null).map((x) => ({ code: x.code, ctn: x.ctn, pack: x.pack, price: x.price, price_unresolved: x.price_unresolved })),
    });
    set_review(null);
  }

  const set_prod = (i: number, code: string) => set_review((rv) => rv && {
    ...rv, prods: rv.prods.map((r, j) => (j === i ? { ...r, code, on: !!code } : r)),
  });
  const unknown_currency = raw_totals.some((x) => x.need_currency);
  const unknown_basis = raw_totals.some((x) => x.need_basis);
  const count = review ? review.rows.filter((r) => r.on).length + totals.filter((x) => x.pack != null).length : 0;
  const missing = review ? review.rows.filter((r) => !r.new_value).length : 0;

  return (
    <>
      <div className={`${s.pi} ${over ? s.pi_over : ""}`}
        onDragOver={(e) => { e.preventDefault(); set_over(true); }} onDragLeave={() => set_over(false)}
        onDrop={(e) => { e.preventDefault(); set_over(false); const f = e.dataTransfer.files[0]; if (f) void start(f); }}>
        <div>
          <div className={s.pi_title}>PI 불러오기</div>
          <div className={s.muted} style={{ fontSize: 13 }}>바이어 PI 파일(.xlsx, CSV)을 업로드하면 바이어 정보·품목·거래 조건을 자동 입력합니다.</div>
        </div>
        <div className={s.pi_actions}>
          <label className={s.btn}>파일 선택
            <input type="file" accept=".xlsx,.csv,.xls" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void start(f); }} />
          </label>
        </div>
      </div>

      {scan && (
        <Modal title="PI 읽는 중" onClose={() => undefined}>
          <p><b>{scan.file}</b></p>
          <p><span className="ai_busy" role="status">{scan.msg}</span></p>
        </Modal>
      )}

      {review && (
        <Modal title="PI 내용 확인" wide onClose={() => set_review(null)}>
          <p className={s.muted}>{review.file}{review.doc ? ` · PI No. ${review.doc}` : ""}</p>
          <h3 style={{ fontSize: 14, margin: "12px 0 6px" }}>바이어 · 거래 조건 {missing > 0 && <span className={s.muted}>· 미확인 {missing}건</span>}</h3>
          <table className={s.dialog_table}>
            <thead><tr><th style={{ width: 34 }} /><th style={{ width: "22%" }}>항목</th><th>현재 값</th><th>PI 값</th></tr></thead>
            <tbody>
              {review.rows.map((r, i) => {
                const same = pi_same_value(r.path, r.old_value, r.new_value, country);
                return (
                  <tr key={r.path} className={same || !r.new_value ? s.dim : ""}>
                    <td><input type="checkbox" aria-label={`${r.label} 채우기`} checked={r.on} disabled={same || !r.new_value}
                      onChange={(e) => set_review((rv) => rv && { ...rv, rows: rv.rows.map((x, j) => (j === i ? { ...x, on: e.target.checked } : x)) })} /></td>
                    <td>{r.label}</td>
                    <td>{r.old_value || "—"}</td>
                    <td>{!r.new_value ? "미확인" : same ? "동일" : <span className={s.new_value}>{r.new_value}</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <h3 style={{ fontSize: 14, margin: "16px 0 6px" }}>품목</h3>
          {review.prods.length ? (
            <>
              <table className={s.dialog_table}>
                <thead><tr><th style={{ width: 34 }} /><th>PI 품명</th><th style={{ width: "30%" }}>연결 제품</th><th>PI 수량</th><th>PI 단가</th></tr></thead>
                <tbody>
                  {review.prods.map((r, i) => {
                    const cur = r.currency ?? review.currency;
                    return (
                      <tr key={i}>
                        <td><input type="checkbox" aria-label={`${r.name} 채우기`} checked={r.on && !!r.code} disabled={!r.code}
                          onChange={(e) => set_review((rv) => rv && { ...rv, prods: rv.prods.map((x, j) => (j === i ? { ...x, on: e.target.checked } : x)) })} /></td>
                        <td>{r.name}</td>
                        <td>
                          <select className={s.select} value={r.code} onChange={(e) => set_prod(i, e.target.value)} aria-label={`${r.name}에 연결할 제품`}>
                            <option value="">- 제품 선택 -</option>
                            {products.map((p) => <option key={p.code} value={p.code}>{p.name_ko}</option>)}
                          </select>
                          {!r.code && <div className={s.sub_name_fail}>목록에 없는 제품은 제품 관리 탭에서 먼저 선택하세요</div>}
                        </td>
                        <td>{r.qty.toLocaleString("en-US")} {r.unit}</td>
                        <td>{r.price_text ? `${r.price_text}${r.currency ? ` · ${r.currency}` : ""}${r.price_basis ? ` · ${r.price_basis === "box" ? "박스당" : "개당"}` : ""}` : "—"}{!r.currency && cur ? ` · ${cur} (선택)` : ""}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {unknown_currency && (
                <div className={s.field} style={{ marginTop: 10, maxWidth: 420 }}>
                  <label htmlFor="pi_currency">PI 단가 통화 <span className={s.muted}>· 통화 확인 불가, 선택 전 단가 미반영</span></label>
                  <select id="pi_currency" className={s.select} value={review.currency ?? ""} onChange={(e) => set_review((rv) => rv && { ...rv, currency: e.target.value || null })}>
                    <option value="">선택 안 함 (단가 미반영)</option>
                    {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
              )}
              {unknown_basis && (
                <div className={s.field} style={{ marginTop: 10, maxWidth: 420 }}>
                  <label htmlFor="pi_basis">PI 단가 기준 <span className={s.muted}>· 박스 단위 수량, 단가 기준 확인 불가</span></label>
                  <select id="pi_basis" className={s.select} value={review.basis ?? ""} onChange={(e) => set_review((rv) => rv && { ...rv, basis: (e.target.value || null) as Review["basis"] })}>
                    <option value="">선택 안 함 (단가 미반영)</option>
                    <option value="box">박스당 단가</option>
                    <option value="unit">개당 단가</option>
                  </select>
                </div>
              )}
              {review.prods.some((r) => r.on && r.code && r.price_text.trim()) && (
                <label className={s.row} style={{ gap: 8, marginTop: 12, alignItems: "flex-start" }}>
                  <input type="checkbox" checked={review.qty_only} onChange={(e) => set_review((rv) => rv && { ...rv, qty_only: e.target.checked })} />
                  <span><b>단가는 가져오지 않고 수량만 반영</b><span className={s.muted}> · 지금 CI 단가·통화({now_cur})를 그대로 둡니다.</span></span>
                </label>
              )}
              {!review.qty_only && pi_price_cur && pi_price_cur !== now_cur && !no_new_price && (
                <label className={s.row} style={{ gap: 8, marginTop: 12, alignItems: "flex-start" }}>
                  <input type="checkbox" checked={review.cur_switch} onChange={(e) => set_review((rv) => rv && { ...rv, cur_switch: e.target.checked })} />
                  <span>
                    <b>CI 통화를 {now_cur} → {pi_price_cur}로 바꿔 PI 단가 반영</b>
                    <span className={s.muted}> · PI 단가 통화가 {pi_price_cur}입니다. 환율로 바꾸지 않습니다.{cleared > 0 && ` 지금 ${now_cur}로 넣은 단가 ${cleared}개는 비워집니다(무상 0은 유지).`} 끄면 단가는 반영하지 않고 지금 단가를 그대로 둡니다.</span>
                  </span>
                </label>
              )}
              <h3 style={{ fontSize: 14, margin: "16px 0 6px" }}>CI 반영 값 <span className={s.muted}>· 선택한 행을 제품별로 합산</span></h3>
              {totals.length ? (
                <table className={s.dialog_table}>
                  <thead><tr><th>제품</th><th>수량 (박스)</th><th>CI 단가 (개당 {ci_cur})</th><th>비고</th></tr></thead>
                  <tbody>
                    {totals.map((x) => (
                      <tr key={x.code}>
                        <td>{products.find((p) => p.code === x.code)?.name_ko}</td>
                        <td>{x.pack != null ? <b>{x.pack.toLocaleString("en-US")}개{x.ctn ? ` (${x.ctn}박스)` : " (박스당 입수 미등록, 박스 수 계산 불가)"}</b> : "미반영"}</td>
                        <td>{x.price === 0 ? <b>F.O.C ({money_price(0, ci_cur)})</b> : x.price != null ? <b>{money_price(x.price, ci_cur)}</b> : keep_price || !x.price_unresolved ? (switch_to ? (doc.items[x.code]?.price === 0 ? `F.O.C 유지 (${money_price(0, ci_cur)})` : "비워짐 (통화 변경 · 직접 입력)") : "지금 단가 유지") : "미반영"}</td>
                        <td className={x.notes.length ? s.sub_name_fail : s.sub_name}>{x.notes.join(" · ") || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : <p className={s.muted}>선택한 품목이 없습니다.</p>}
              {checks.length > 0 && (
                <>
                  <h3 style={{ fontSize: 14, margin: "16px 0 6px" }}>통화·합계 확인</h3>
                  {checks.map((c, i) => <div key={i} className={c.ok ? s.alert_good : s.alert_fail} style={{ marginBottom: 6, fontWeight: 400 }}>{c.text}</div>)}
                </>
              )}
            </>
          ) : <p className={s.muted}>품목 표를 인식하지 못했습니다. Description, Quantity 열이 있는지 확인하세요.</p>}
          <p className={s.muted} style={{ marginTop: 10 }}>수량은 PI 개 수 그대로, 박스 수 = 개 수 ÷ 박스당 입수(제품 관리). 나누어떨어지지 않으면 남은 개 수를 담은 박스 1개를 따로 적습니다. &quot;미반영&quot; 항목은 현재 값을 유지합니다. Vessel / Flight, 출항일, Packing List No.는 직접 입력하세요.</p>
          <div className={s.dialog_foot}>
            <span className={s.dialog_note}>
              주소는 한 줄 그대로 가져와 서류에도 그대로 씁니다 · 나눠 적고 싶으면 반영 후 바이어 정보의 [주소 분리] (선택)
            </span>
            <button type="button" className={s.btn} onClick={() => set_review(null)}>취소</button>
            <button type="button" className={`${s.btn} ${s.btn_primary}`} disabled={!count} onClick={apply}>{count}개 항목 반영</button>
          </div>
        </Modal>
      )}
    </>
  );
}
