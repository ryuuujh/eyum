"use client";
// PI·PO 불러오기 카드 + "PI 내용 확인" 창 (Claude, 11/30)
// 명세 5장 합의: 수출 제품 선택은 제품 관리 탭에서만 한다 → PI 품목은 지금 고른 제품에만 연결하고, 선택 목록은 바꾸지 않는다.
import { useState } from "react";
import { Modal } from "@/components/ui/modal";
import { split_address } from "../address";
import { combine_pi_rows, grid_from_csv, grid_from_xlsx, match_product, parse_pi, sample_pi_xlsx, type PiItem, type PiResult } from "../pi_import";
import type { CiplDoc, CountryCode, SourceProduct } from "../types";
import { usd_price } from "../calc";
import s from "../cipl.module.css";

const PI_FIELDS: [string, string][] = [
  ["buyer.company", "바이어 회사명"], ["buyer.tax_code", "Tax code"], ["buyer.contact", "담당자"], ["buyer.email", "이메일"], ["buyer.phone", "전화"],
  ["buyer.line1", "주소 1"], ["buyer.line2", "주소 2"], ["buyer.city", "도시"], ["buyer.state", "주·지역"], ["buyer.postal", "우편번호"],
  ["incoterms", "Terms of delivery"], ["payment", "결제조건"], ["dest", "Final Destination"], ["pod", "Port of Discharge"],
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
type Review = { file: string; doc: string; rows: Row[]; prods: ProdRow[]; currency: string | null; basis: "unit" | "box" | null; ai: "" | "ok" };
// ctn·price가 null이면 그 값은 바꾸지 않는다 (정할 수 없는 값을 0이나 다른 통화 숫자로 덮어쓰지 않게)
export type PiApply = { file: string; fields: [string, string][]; items: { code: string; ctn: number | null; price: number | null; price_unresolved: boolean }[] };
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
    let grid: string[][];
    let name: string;
    if (!file) {
      name = `예시 PI (${country === "sg" ? "싱가포르" : "프랑스"}).xlsx`;
      set_scan({ file: name, msg: "파일 읽는 중…" });
      grid = await grid_from_xlsx(await sample_pi_xlsx(country, products));
    } else {
      name = file.name;
      const ext = (name.split(".").pop() ?? "").toLowerCase();
      if (ext === "xls") { onMessage("예전 엑셀 형식(.xls)은 읽을 수 없어요.", '엑셀에서 "다른 이름으로 저장 → Excel 통합 문서(.xlsx)"로 저장한 뒤 다시 올려 주세요.'); return; }
      if (ext !== "xlsx" && ext !== "csv") { onMessage("엑셀(.xlsx)·CSV만 읽을 수 있어요.", "PDF·사진은 아직 지원하지 않아요."); return; }
      set_scan({ file: name, msg: "파일 읽는 중…" });
      const buf = await file.arrayBuffer();
      grid = ext === "csv" ? grid_from_csv(new TextDecoder("utf-8").decode(buf)) : await grid_from_xlsx(buf);
    }
    const x: PiResult = parse_pi(grid, country);
    let ai: Review["ai"] = "";
    if (x.addr_raw) {
      set_scan({ file: name, msg: "주소 한 줄 나누는 중…" });
      const { result, via } = await split_address(x.addr_raw, country);
      if (via === "AI") {
        (["line1", "line2", "city", "state", "postal"] as const).forEach((k) => { if (result[k] || k !== "city") x.buyer[k] = result[k]; });
        ai = "ok";
      }
    }
    const read = x as unknown as Record<string, unknown>;
    const rows = PI_FIELDS.map(([path, label]) => {
      const new_value = get_path(read, path), old_value = get_path(doc, path);
      return { path, label, old_value, new_value, on: !!new_value && new_value !== old_value };
    }).filter((r) => r.path !== "buyer.state" || r.new_value);
    const prods = x.items.map((it) => { const code = match_product(it.name, products); return { ...it, code, on: !!code }; });
    set_scan(null);
    if (!rows.some((r) => r.new_value) && !prods.length) {
      onMessage("PI 내용을 찾지 못했어요.", "Buyer·Payment·Description 같은 칸 이름이 있는 PI 양식인지 확인해 주세요.");
      return;
    }
    set_review({ file: name, doc: x.doc, rows, prods, currency: null, basis: null, ai });
  }

  const start = (file: File | null) => run(file).catch((e: unknown) => {
    set_scan(null);
    onMessage("파일을 읽지 못했어요.", e instanceof Error ? e.message : String(e));
  });

  // 고른 PI 줄을 제품별로 합친 결과 = CI에 들어갈 값
  const totals = review ? combine_pi_rows(review.prods.filter((r) => r.on && r.code), products, review.currency, review.basis) : [];
  // 고를 칸은 "고르기 전 상태"를 기준으로 보여 준다 (고른 뒤에도 다시 바꿀 수 있게)
  const raw_totals = review ? combine_pi_rows(review.prods.filter((r) => r.on && r.code), products, null, null) : [];

  function apply() {
    if (!review) return;
    onApply({
      file: review.file,
      fields: review.rows.filter((r) => r.on).map((r) => [r.path, r.new_value]),
      items: totals.filter((x) => x.ctn).map((x) => ({ code: x.code, ctn: x.ctn, price: x.price, price_unresolved: x.price_unresolved })),
    });
    set_review(null);
  }

  const set_prod = (i: number, code: string) => set_review((rv) => rv && {
    ...rv, prods: rv.prods.map((r, j) => (j === i ? { ...r, code, on: !!code } : r)),
  });
  const unknown_currency = raw_totals.some((x) => x.need_currency);
  const unknown_basis = raw_totals.some((x) => x.need_basis);
  const count = review ? review.rows.filter((r) => r.on).length + totals.filter((x) => x.ctn).length : 0;
  const missing = review ? review.rows.filter((r) => !r.new_value).length : 0;

  return (
    <>
      <div className={`${s.pi} ${over ? s.pi_over : ""}`}
        onDragOver={(e) => { e.preventDefault(); set_over(true); }} onDragLeave={() => set_over(false)}
        onDrop={(e) => { e.preventDefault(); set_over(false); const f = e.dataTransfer.files[0]; if (f) void start(f); }}>
        <div>
          <div className={s.pi_title}>PI·PO 불러오기</div>
          <div className={s.muted} style={{ fontSize: 13 }}>바이어에게 받은 PI·PO 엑셀(.xlsx)·CSV를 끌어다 놓으면 바이어 정보·품목·조건을 채워 드려요. 파일은 이 컴퓨터 안에서만 읽어요.</div>
        </div>
        <div className={s.pi_actions}>
          <button type="button" className={s.link_btn} onClick={() => void start(null)}>예시 PI로 해보기</button>
          <label className={s.btn}>파일 선택
            <input type="file" accept=".xlsx,.csv,.xls" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void start(f); }} />
          </label>
        </div>
      </div>

      {scan && (
        <Modal title="PI 읽는 중" onClose={() => undefined}>
          <p><b>{scan.file}</b></p>
          <p className={s.muted} role="status">{scan.msg}</p>
        </Modal>
      )}

      {review && (
        <Modal title="PI 내용 확인" wide onClose={() => set_review(null)}>
          <p className={s.muted}>{review.file}{review.doc ? ` · 문서번호 ${review.doc}` : ""}</p>
          <h3 style={{ fontSize: 14, margin: "12px 0 6px" }}>바이어 · 거래 조건 {missing > 0 && <span className={s.muted}>· {missing}개 항목은 파일에서 찾지 못했어요</span>}</h3>
          <table className={s.dialog_table}>
            <thead><tr><th style={{ width: 34 }} /><th style={{ width: "22%" }}>항목</th><th>지금 값</th><th>PI에서 읽은 값</th></tr></thead>
            <tbody>
              {review.rows.map((r, i) => {
                const same = r.new_value === r.old_value;
                return (
                  <tr key={r.path} className={same || !r.new_value ? s.dim : ""}>
                    <td><input type="checkbox" aria-label={`${r.label} 채우기`} checked={r.on} disabled={same || !r.new_value}
                      onChange={(e) => set_review((rv) => rv && { ...rv, rows: rv.rows.map((x, j) => (j === i ? { ...x, on: e.target.checked } : x)) })} /></td>
                    <td>{r.label}</td>
                    <td>{r.old_value || "—"}</td>
                    <td>{!r.new_value ? "못 찾음" : same ? "같음" : <span className={s.new_value}>{r.new_value}</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <h3 style={{ fontSize: 14, margin: "16px 0 6px" }}>품목</h3>
          {review.prods.length ? (
            <>
              <table className={s.dialog_table}>
                <thead><tr><th style={{ width: 34 }} /><th>PI 품명</th><th style={{ width: "30%" }}>우리 제품</th><th>PI 수량</th><th>PI 단가</th></tr></thead>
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
                          {!r.code && <div className={s.sub_name_fail}>고른 제품에 없으면 제품 관리 탭에서 먼저 선택하세요</div>}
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
                  <label htmlFor="pi_currency">PI 단가 통화 <span className={s.muted}>· 파일에서 확실한 통화 표시를 찾지 못했어요. 고르기 전에는 단가를 채우지 않아요</span></label>
                  <select id="pi_currency" className={s.select} value={review.currency ?? ""} onChange={(e) => set_review((rv) => rv && { ...rv, currency: e.target.value || null })}>
                    <option value="">모름 (단가 채우지 않음)</option>
                    {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
              )}
              {unknown_basis && (
                <div className={s.field} style={{ marginTop: 10, maxWidth: 420 }}>
                  <label htmlFor="pi_basis">PI 단가 기준 <span className={s.muted}>· 수량이 박스 단위인데 단가가 박스당인지 개당인지 파일에서 알 수 없어요</span></label>
                  <select id="pi_basis" className={s.select} value={review.basis ?? ""} onChange={(e) => set_review((rv) => rv && { ...rv, basis: (e.target.value || null) as Review["basis"] })}>
                    <option value="">모름 (단가 채우지 않음)</option>
                    <option value="box">박스당 단가</option>
                    <option value="unit">개당 단가</option>
                  </select>
                </div>
              )}
              <h3 style={{ fontSize: 14, margin: "16px 0 6px" }}>CI에 들어갈 값 <span className={s.muted}>· 고른 줄을 제품별로 합쳐요</span></h3>
              {totals.length ? (
                <table className={s.dialog_table}>
                  <thead><tr><th>제품</th><th>박스 (개 수)</th><th>CI 단가 (개당 USD)</th><th>확인할 점</th></tr></thead>
                  <tbody>
                    {totals.map((x) => (
                      <tr key={x.code}>
                        <td>{products.find((p) => p.code === x.code)?.name_ko}</td>
                        <td>{x.ctn ? <b>{x.ctn}박스 ({(x.ctn * (products.find((p) => p.code === x.code)?.units_per_ctn ?? 0)).toLocaleString("en-US")}개)</b> : "채우지 않음"}</td>
                        <td>{x.price != null ? <b>{usd_price(x.price)}</b> : "채우지 않음"}</td>
                        <td className={x.notes.length ? s.sub_name_fail : s.sub_name}>{x.notes.join(" · ") || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : <p className={s.muted}>고른 품목이 없어요.</p>}
            </>
          ) : <p className={s.muted}>품목 표를 찾지 못했어요. Description·Quantity 머리글이 있는 표인지 확인해 주세요.</p>}
          <p className={s.muted} style={{ marginTop: 10 }}>박스 수는 PI 수량 ÷ 박스당 입수(제품 관리)로 계산해요. &quot;채우지 않음&quot;인 값은 지금 화면 값을 그대로 둬요. 선박명·출항일·PL 번호는 PI에 없어서 직접 입력해 주세요.</p>
          <div className={s.dialog_foot}>
            <span className={s.dialog_note}>
              {review.ai === "ok"
                ? "파일은 이 컴퓨터 안에서만 읽었어요. 주소 한 줄만 AI로 보내 나눴어요 (회사명·담당자·연락처는 보내지 않음)."
                : "파일은 이 컴퓨터 안에서만 읽었어요. 주소는 규칙으로 나눴어요 (AI 사용 안 함)."}
            </span>
            <button type="button" className={s.btn} onClick={() => set_review(null)}>취소</button>
            <button type="button" className={`${s.btn} ${s.btn_primary}`} disabled={!count} onClick={apply}>{count}개 항목 채우기</button>
          </div>
        </Modal>
      )}
    </>
  );
}
