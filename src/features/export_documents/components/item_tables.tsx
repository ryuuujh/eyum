"use client";
// 수출 제품 표 · 부속물품 표 · 박스(Case) 표 (Claude, 11/30)
import { BOX_LIBRARY } from "../defaults";
import { accessory_label, case_cbm, case_gw, case_spec, default_usd_price, hs_display, n2, type AccessoryLine, type ProductLine } from "../calc";
import type { AccessoryEntry, CiplDoc } from "../types";
import { NumField } from "./fields";
import s from "../cipl.module.css";

type Update = (fn: (d: CiplDoc) => void, msg?: string) => void;

/** 기본 단가가 USD가 아니면 원래 값과 통화를 작게 보여 준다 (CI에는 쓰지 않음) */
function ForeignPrice({ x }: { x: { unit_price: number | null; currency: string | null } }) {
  if (x.unit_price == null || x.currency === "USD") return null;
  return <div className={s.sub_name_fail}>기본 {x.unit_price.toLocaleString("en-US")} {x.currency || "(통화 미등록)"} · USD로 입력</div>;
}

export function ProductTable({ lines, update }: { lines: ProductLine[]; update: Update }) {
  const sum = (k: "ctn" | "qty" | "amt" | "nw" | "gw") => lines.reduce((a, l) => a + l[k], 0);
  const set = (code: string, key: "ctn" | "price", v: number | null, name: string) => update((d) => {
    const cur = d.items[code] ?? { ctn: 0, price: null };
    d.items[code] = { ...cur, [key]: key === "ctn" ? Math.round(v ?? 0) : v, ...(key === "price" ? { pi_price_check: false } : {}) };
  }, `CI/PL 수정: ${name} ${key === "ctn" ? "박스 수" : "단가"} → ${v ?? "기본값"}`);
  return (
    <section className={s.card}>
      <h2>수출 제품 <span className={s.muted}>({lines.length}개 · 제품 관리 탭에서 고른 제품)</span></h2>
      <div className={s.table_wrap}>
        <table className={s.table}>
          <thead><tr>
            <th>제품</th><th>HS Code</th><th className={s.num}>Box (CTN)</th><th className={s.num}>Pks/box</th><th className={s.num}>Pack (EA)</th>
            <th className={s.num}>단가 (USD)</th><th className={s.num}>금액 (USD)</th><th className={s.num}>N.W (kg)</th><th className={s.num}>G.W (kg)</th>
          </tr></thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.p.code}>
                <td>{l.p.name_ko}<div className={l.p.name_en ? s.sub_name : s.sub_name_fail}>{l.p.name_en || "영문 품명 미등록 (제품 관리)"}</div></td>
                <td>{l.hs ? hs_display(l.hs) : <span className={`${s.badge} ${s.badge_fail}`}>{l.p.hs_pending ? `HS ${l.p.hs_pending}` : "HS Code 없음"}</span>}</td>
                <td className={s.num}><NumField label={`${l.p.name_ko} 박스 수`} value={l.ctn} width={70} onCommit={(v) => set(l.p.code, "ctn", v, l.p.name_ko)} /></td>
                <td className={s.num}>{l.p.units_per_ctn ?? <span className={`${s.badge} ${s.badge_warn}`}>미등록</span>}</td>
                <td className={s.num}>{l.qty.toLocaleString("en-US")}</td>
                <td className={s.num}>
                  <NumField label={`${l.p.name_ko} 단가`} prefix="$" step="0.01" width={90} value={l.price_pending || l.pi_price_check ? null : l.price} onCommit={(v) => set(l.p.code, "price", v, l.p.name_ko)} />
                  <ForeignPrice x={l.p} />
                </td>
                <td className={s.num}>{l.pi_price_check && !l.price_pending ? <span className={s.sub_name_fail}>PI 단가 확인 필요</span> : l.price_pending ? <span className={s.sub_name_fail}>{l.p.unit_price != null && l.p.currency !== "USD" ? "USD 단가 입력 필요" : "단가 입력 필요"}</span> : `$ ${n2(l.amt)}`}</td>
                <td className={s.num}>{n2(l.nw)} kg</td>
                <td className={s.num}>{n2(l.gw)} kg</td>
              </tr>
            ))}
            <tr className={s.total_row}>
              <td colSpan={2}>TOTAL</td><td className={s.num}>{sum("ctn")}</td><td /><td className={s.num}>{sum("qty").toLocaleString("en-US")}</td><td />
              <td className={s.num}>$ {n2(sum("amt"))}</td><td className={s.num}>{n2(sum("nw"))} kg</td><td className={s.num}>{n2(sum("gw"))} kg</td>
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
  const tot = { amt: lines.reduce((a, l) => a + l.amt, 0), nw: lines.reduce((a, l) => a + l.nw, 0), gw: lines.reduce((a, l) => a + l.gw, 0) };
  const cbm = doc.cases.reduce((a, c) => a + case_cbm(c), 0);

  return (
    <section className={s.card}>
      <h2>부속물품 (박람회 카탈로그·판촉물)</h2>
      <p className={s.desc}>부속물품 탭에서 &quot;수출 선택&quot;한 물품이 나와요. 단가에 0을 넣으면 CI에 무상(F.O.C · No Commercial Value)으로 표기돼요. 단가를 비워 두면 서류를 저장할 수 없어요.</p>
      {!available && (
        <div className={s.alert_fail} role="alert">
          <b>부속물품 정보를 불러오지 못했어요.</b> 수출 선택한 부속물품이 있어도 아래 표와 서류에 들어가지 않아요.
          <div className={s.row} style={{ marginTop: 6 }}>
            <button type="button" className={`${s.btn} ${s.btn_small}`} onClick={onRetry}>다시 불러오기</button>
            {saved_count > 0 ? (
              <span>이 송장에는 부속물품 {saved_count}건이 저장돼 있어 다시 불러와야 서류를 저장할 수 있어요.</span>
            ) : (
              <label className={s.row} style={{ gap: 6 }}>
                <input type="checkbox" checked={ack} onChange={(e) => onAck(e.target.checked)} />
                이번 송장은 부속물품 없이 작성할게요
              </label>
            )}
          </div>
        </div>
      )}
      {available && !lines.length && <p className={s.muted}>수출 선택한 부속물품이 없어요.</p>}
      {lines.length > 0 && (
        <>
          <div className={s.table_wrap}>
            <table className={s.table}>
              <thead><tr>
                <th>물품명</th><th>HS Code</th><th title="이 물품이 들어 있는 박스 번호 (아래 박스 표)">박스 번호</th><th className={s.num}>수량</th><th>단위</th>
                <th className={s.num}>단가 (USD)</th><th className={s.num}>금액 (USD)</th><th className={s.num}>N.W (kg)</th><th className={s.num}>G.W (kg)</th>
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
                    <td className={s.num}><NumField label={`${accessory_label(l.a)} 수량`} value={l.qty} width={72} onCommit={(v) => set(l, { qty: Math.round(v ?? 0) }, "수량")} /></td>
                    <td>PCS</td>
                    <td className={s.num}>
                      <NumField label={`${accessory_label(l.a)} 단가`} prefix="$" step="0.01" value={l.entry.price ?? default_usd_price(l.a)} onCommit={(v) => set(l, { price: v }, "단가")} />
                      <ForeignPrice x={l.a} />
                    </td>
                    <td className={s.num}>{l.price_pending ? <span className={s.sub_name_fail}>{l.a.unit_price != null && l.a.currency !== "USD" ? "USD 단가 입력 필요" : "단가 입력 필요"}</span> : l.amt ? `$ ${n2(l.amt)}` : <span className={s.muted}>F.O.C</span>}</td>
                    <td className={s.num}><NumField label={`${accessory_label(l.a)} 순중량`} suffix="kg" step="0.01" value={l.entry.nw} onCommit={(v) => set(l, { nw: v }, "N.W")} /></td>
                    <td className={s.num}><NumField label={`${accessory_label(l.a)} 총중량`} suffix="kg" step="0.01" value={l.entry.gw} onCommit={(v) => set(l, { gw: v }, "G.W")} /></td>
                  </tr>
                ))}
                <tr className={s.total_row}>
                  <td colSpan={6}>TOTAL</td><td className={s.num}>$ {n2(tot.amt)}</td><td className={s.num}>{n2(tot.nw)} kg</td><td className={s.num}>{n2(tot.gw)} kg</td>
                </tr>
              </tbody>
            </table>
          </div>

          <h3>박스 (Case) <span className={s.muted}>· 박스 크기는 등록된 규격에서 선택 · G.Weight는 담긴 물품의 G.W 합계</span></h3>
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
