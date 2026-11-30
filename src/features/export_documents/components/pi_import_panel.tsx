"use client";
// PI·PO 불러오기 카드 + "PI 내용 확인" 창 (Claude, 11/30)
// 명세 5장 합의: 수출 제품 선택은 제품 관리 탭에서만 한다 → PI 품목은 지금 고른 제품에만 연결하고, 선택 목록은 바꾸지 않는다.
import { useState } from "react";
import { Modal } from "@/components/ui/modal";
import { split_address } from "../address";
import { grid_from_csv, grid_from_xlsx, match_product, parse_pi, pi_ctn, pi_is_box, pi_unit_price, sample_pi_xlsx, type PiItem, type PiResult } from "../pi_import";
import type { CiplDoc, CountryCode, SourceProduct } from "../types";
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
type ProdRow = PiItem & { code: string; ctn: number; unit_price: number | null; on: boolean };
type Review = { file: string; doc: string; rows: Row[]; prods: ProdRow[]; ai: "" | "ok" };
export type PiApply = { file: string; fields: [string, string][]; items: { code: string; ctn: number; price: number | null }[] };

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
    const prods = x.items.map((it) => {
      const code = match_product(it.name, products);
      const p = products.find((x) => x.code === code);
      return { ...it, code, ctn: pi_ctn(it, p), unit_price: pi_unit_price(it, p), on: !!code };
    });
    set_scan(null);
    if (!rows.some((r) => r.new_value) && !prods.length) {
      onMessage("PI 내용을 찾지 못했어요.", "Buyer·Payment·Description 같은 칸 이름이 있는 PI 양식인지 확인해 주세요.");
      return;
    }
    set_review({ file: name, doc: x.doc, rows, prods, ai });
  }

  const start = (file: File | null) => run(file).catch((e: unknown) => {
    set_scan(null);
    onMessage("파일을 읽지 못했어요.", e instanceof Error ? e.message : String(e));
  });

  function apply() {
    if (!review) return;
    onApply({
      file: review.file,
      fields: review.rows.filter((r) => r.on).map((r) => [r.path, r.new_value]),
      items: review.prods.filter((r) => r.on && r.code).map((r) => ({ code: r.code, ctn: r.ctn, price: r.unit_price })),
    });
    set_review(null);
  }

  const set_prod = (i: number, code: string) => set_review((rv) => rv && {
    ...rv, prods: rv.prods.map((r, j) => {
      if (j !== i) return r;
      const p = products.find((x) => x.code === code);
      return { ...r, code, on: !!code, ctn: pi_ctn(r, p), unit_price: pi_unit_price(r, p) };
    }),
  });
  const count = review ? review.rows.filter((r) => r.on).length + review.prods.filter((r) => r.on && r.code).length : 0;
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
            <table className={s.dialog_table}>
              <thead><tr><th style={{ width: 34 }} /><th>PI 품명</th><th style={{ width: "28%" }}>우리 제품</th><th>수량</th><th>박스</th><th>CI 단가 (개당 USD)</th></tr></thead>
              <tbody>
                {review.prods.map((r, i) => (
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
                    <td>{r.code ? <b>{r.ctn}</b> : "—"}</td>
                    <td>
                      {r.unit_price != null ? <b>${r.unit_price.toFixed(2)}</b> : "—"}
                      {pi_is_box(r) && r.price > 0 && (
                        <div className={r.unit_price != null ? s.sub_name : s.sub_name_fail}>
                          {r.unit_price != null ? `PI 박스당 $${r.price.toFixed(2)} ÷ 입수` : `PI 박스당 $${r.price.toFixed(2)} · 입수 미등록이라 단가는 채우지 않아요`}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <p className={s.muted}>품목 표를 찾지 못했어요. Description·Quantity 머리글이 있는 표인지 확인해 주세요.</p>}
          <p className={s.muted} style={{ marginTop: 10 }}>박스 수는 PI 수량 ÷ 박스당 입수(제품 관리)로 계산해요. 선박명·출항일·PL 번호는 PI에 없어서 직접 입력해 주세요.</p>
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
