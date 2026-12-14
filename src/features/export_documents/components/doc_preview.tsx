// 혜윰 양식 CI / PL 미리보기 (Claude, 11/30). 칸 배치는 HYEYUM_CI_PL.xlsx와 같고, 엑셀 내보내기와 같은 DocData를 쓴다.
import { useState, type ReactNode } from "react";
import { money, money_price, n2, type DocData, type PlHow } from "../calc";
import { decl_lines } from "../fta_origin";
import { ci_widths, pl_widths } from "../col_widths";
import s from "../cipl.module.css";

const NOWRAP = { whiteSpace: "nowrap" } as const;
const lines = (v: string): ReactNode => v.split("\n").map((t, i) => <span key={i}>{i > 0 && <br />}{t}</span>);
const pairs = (p: [string, string][]): ReactNode => p.map(([l, v], i) => <span key={i}>{i > 0 && <br />}<b>{l}</b>{v}</span>);
const block = (t: string, v: string) => <><b>{t}</b><br />{lines(v)}</>;
const cols = (w: number[]) => {
  const t = w.reduce((a, b) => a + b);
  return <colgroup>{w.map((x, i) => <col key={i} style={{ width: `${((x / t) * 100).toFixed(2)}%` }} />)}</colgroup>;
};
const k = (...names: string[]) => names.map((n) => s[n] ?? n).join(" ");

export function CiPreview({ d }: { d: DocData }) {
  const total = d.ci.reduce((a, x) => a + x.amt, 0);
  return (
    <table className={k("xf", "xci")}>
      {/* 품명 오른쪽에 HS Code (품명 칸 폭을 나눠 전체 폭은 그대로) */}
      {cols(ci_widths(d))}
      <tbody>
        <tr><td colSpan={7} className={s.ttl}>COMMERCIAL INVOICE</td></tr>
        <tr><td colSpan={3} rowSpan={2}>{pairs(d.shipper)}</td><td colSpan={4}>{pairs([["Invoice No: ", d.inv_no], ["Invoice Date: ", d.inv_date]])}</td></tr>
        <tr><td colSpan={4}>{block("Method and term of payment", d.payment)}</td></tr>
        <tr><td colSpan={3} className={s.mid}>{pairs(d.consignee)}</td><td colSpan={4} className={k("mid", "b")}>{pairs(d.bank)}</td></tr>
        <tr><td colSpan={3}>{block("Notify Party", d.notify)}</td><td colSpan={4}>{block("Terms of delivery", d.terms)}</td></tr>
        <tr><td colSpan={3}>{block("Port of Loading", d.pol)}</td><td colSpan={4}>{block("Final Destination", d.dest)}</td></tr>
        <tr><td colSpan={3}>{block("Vessel", d.vessel)}</td><td colSpan={4}>{block("Sailing on or about", d.sailing)}</td></tr>
        <tr><td colSpan={3} /><td colSpan={4}>{block("Remark", d.remark)}</td></tr>
        <tr><td colSpan={7} className={s.gap} /></tr>
        <tr className={s.th}><td>No.</td><td>Description of Goods</td><td>HS Code</td><td>Unit</td><td>Q&apos;TY</td><td>Unit Price{d.currency && d.currency !== "USD" ? ` (${d.currency})` : ""}</td><td>Amount{d.currency && d.currency !== "USD" ? ` (${d.currency})` : ""}</td></tr>
        {d.ci.map((x, i) => (
          <tr key={i} className={s.it}>
            <td className={k("c", "b")}>{i + 1}</td><td>{x.desc}</td>
            {/* HS가 아직 없으면 화면에만 "(미확정)" — 인쇄·PDF·엑셀에는 빈칸 (PL과 같음) */}
            <td className={s.c}>{x.hs || <span className={s.screen_only}>(미확정)</span>}</td>
            <td className={s.c}>{x.unit}</td>
            <td className={s.c}>{x.qty.toLocaleString("en-US")}</td><td className={s.c}>{money_price(x.price, d.currency)}</td><td className={s.r}>{money(x.amt, d.currency)}</td>
          </tr>
        ))}
        <tr className={s.it}><td colSpan={6} className={k("c", "b")}>Total Amount</td><td className={k("r", "b")}>{money(total, d.currency)}</td></tr>
        <tr><td colSpan={7} className={s.gap} /></tr>
        {/* FTA 원산지신고 문안 (12/08): 제목 없이 문안만 따옴표·굵게·가운데 (회사 예시 송장 모양). 장소와 날짜는 서류에 이미 있어 적지 않는다.
            서명은 아래 SIGNED BY 칸에 손으로, 서명자 성명은 그 칸 아래쪽에 */}
        {d.origin_decl && <tr><td colSpan={7} className={k("decl", "c", "mid", "b")}>{lines(decl_lines(d.origin_decl.text).filter(Boolean).join("\n"))}</td></tr>}
        <tr><td colSpan={3} className={k("r", "mid", "sign")}>SIGNED BY</td>
          <td colSpan={4} className={k("sign", "sign_name")}>{d.origin_decl && <><b>Name: </b>{d.origin_decl.name}</>}</td></tr>
        <tr><td colSpan={7} className={k("c", "mid")}>{lines(d.footer)}</td></tr>
      </tbody>
    </table>
  );
}

export function PlPreview({ d }: { d: DocData }) {
  const sum = (key: "box" | "nw" | "gw" | "cbm") => d.pl.reduce((a, x) => a + (Number(x[key]) || 0), 0);
  const pack = d.pl.filter((x) => !x.acc).reduce((a, x) => a + x.pack, 0);
  const cbm3 = (v: number | undefined) => (v ? v.toFixed(3) : "");
  const pal = !!d.pl_by_pallet;
  // 계산 설명 (12/11 요청): Dimension · CBM · N.W. · G.W. 칸을 누르면 그 칸 아래에 어떻게 구했는지 보여 준다 (마우스를 올려도 보임). 인쇄·PDF에는 안 나옴
  const [open, set_open] = useState<string | null>(null);
  const gw_how = d.pallet_kg && d.pallet_total
    ? `위 줄 G.W. 합 ${n2(sum("gw"))}kg + 빈 팔레트 ${n2(d.pallet_kg / d.pallet_total)}kg × ${d.pallet_total}개 = ${n2(sum("gw") + d.pallet_kg)}kg`
    : "위 줄 G.W.를 모두 더한 값";
  const NAMES: Record<keyof PlHow, string> = { dim: "Dimension", cbm: "CBM", nw: "N.W.", gw: "G.W." };
  const tip = (id: string, key: keyof PlHow, text: string | undefined, base: object = {}) => (text ? {
    title: `${NAMES[key]} 계산: ${text}`, onClick: () => set_open((o) => (o === id ? null : id)),
    style: { ...base, cursor: "help", position: "relative" as const },
  } : { style: base });
  const pop = (id: string, key: keyof PlHow, text: string | undefined) => (text && open === id
    ? <span className={`${s.screen_only} ${s.how_pop}`} role="note"><b>{NAMES[key]} 계산</b><br />{text}</span> : null);
  // 위쪽 왼쪽·오른쪽 칸 수 (팔레트별 PL은 50:50), Port of Loading 등 왼쪽·오른쪽 칸 수, Dimension 칸 수
  // 위쪽 왼쪽 | 오른쪽 칸 수, Port 줄 왼쪽 | 오른쪽, Dimension 칸 수. 팔레트별 A:F | G:L · A:C | D:F, 지금 형식 A:G | H:L · A:D | E:G (12/11 요청: Q'TY/CTN까지 왼쪽)
  const [lw, rw, hl, hr, dc] = pal ? [6, 6, 3, 3, 2] : [7, 5, 4, 3, 1];
  return (
    <table className={k("xf", "xpl")}>
      {/* 오른쪽 7칸: Box · Pks/box · Pack · Dimension · CBM · N.W.(Kgs) · G.W.(Kgs) (12/04: 박스 크기·부피 추가, 12/11 Box·Pks/box 자리 바꿈) */}
      {/* 팔레트별 PL(12/11 요청): 위쪽 왼쪽(SHIPPER 등)·오른쪽(Packing List No. 등) 50:50, 왼쪽 아래에 Pallet No.~Pack 일곱 칸,
          오른쪽 아래에 Dimension(두 칸)·CBM·N.W.·G.W. Port of Loading | Final Destination 등은 반반 (엑셀과 같음) */}
      {cols(pl_widths(d))}
      <tbody>
        <tr><td colSpan={12} className={k("ttl", "box")}>PACKING LIST</td></tr>
        <tr><td colSpan={lw} rowSpan={5} className={k("box", "mid")}>{pairs(d.pl_shipper)}</td><td colSpan={rw} className={k("bl", "br", "bt", "b", "c", "cp")}>Packing List No. &amp; Date ;</td></tr>
        <tr><td colSpan={rw} className={k("bl", "br", "c", "cp")}>{d.pl_no}&nbsp;</td></tr>
        <tr><td colSpan={rw} className={k("bl", "br", "bb", "c", "cp")}>{d.pl_date}&nbsp;</td></tr>
        <tr><td colSpan={rw} className={k("bl", "br", "b", "c", "cp")}>Terms of Payment ;</td></tr>
        <tr><td colSpan={rw} className={k("bl", "br", "bb", "cp")}>{lines(d.payment)}</td></tr>
        <tr><td colSpan={lw} rowSpan={6} className={k("box", "mid")}>{pairs(d.consignee)}</td><td colSpan={rw} className={k("bl", "br", "bt", "b", "c")}>Remarks ;</td></tr>
        <tr><td colSpan={rw} rowSpan={13} className={k("bl", "br", "bb")}>{lines(d.pl_remark)}</td></tr>
        <tr /><tr /><tr /><tr />
        <tr><td colSpan={lw} className={k("bl", "br", "bt", "b")}>Notify Party ;</td></tr>
        <tr><td colSpan={lw} className={k("bl", "br", "bb")}>{d.notify}</td></tr>
        <tr><td colSpan={hl} className={k("bl", "br", "bt", "b")}>Port of Loading ;</td><td colSpan={hr} className={k("br", "bt", "b")}>Final Destination ;</td></tr>
        <tr><td colSpan={hl} className={k("bl", "br", "bb")}>{d.pol}</td><td colSpan={hr} className={k("br", "bb")}>{d.dest}</td></tr>
        <tr><td colSpan={hl} className={k("bl", "br", "bt", "b")}>Vessel/Flight ;</td><td colSpan={hr} className={k("br", "bt", "b")}>Sailing on or about ;</td></tr>
        <tr><td colSpan={hl} className={k("bl", "br", "bb")}>{d.vessel}&nbsp;</td><td colSpan={hr} className={k("br", "bb")}>{d.sailing}</td></tr>
        <tr><td colSpan={hl} className={k("bl", "br", "bt", "b")}>Port of Discharge ;</td><td colSpan={hr} className={k("br", "bt", "b")}>Marks &amp; Numbers ;</td></tr>
        <tr><td colSpan={hl} className={k("bl", "br", "bb")}>{d.pod}</td><td colSpan={hr} className={k("br", "bb")}>{lines(d.marks)}</td></tr>
        <tr className={s.th2}>
          <td className={k("c", "bl", "bt")}>{d.pl_by_pallet ? "Pallet No." : "No."}</td>
          {/* 팔레트별 PL(12/11): 품목 No.(CI 번호) 칸 */}
          {pal && <td className={k("c", "bt", "bl")}>No.</td>}
          <td colSpan={pal ? 1 : 3} className={k("bt", "bl")}>Description of Goods</td>
          {["HS Code", pal ? "CTN/PLT" : "CTN", "Q'TY/CTN", "Q'TY (EA)", "Dimension (CM)", "CBM", "N.W. (KGS)", "G.W. (KGS)"].map((t) => <td key={t} colSpan={pal && t.startsWith("Dimension") ? 2 : undefined} className={k("c", "bt", "bl", "br")} style={{ whiteSpace: "nowrap" }}>{t}</td>)}
        </tr>
        {d.pl.flatMap((x, i) => (x.parts ?? [x]).map((r, j) => (
          // 덜 찬 박스가 있는 품목은 가득 찬 박스 줄 · 덜 찬 박스 줄로 나눠 적고, No. · Description · HS Code는 세로로 병합 (12/07 요청)
          <tr key={`${i}-${j}`} className={k("it", "grid")}>
            {/* 팔레트별 PL(12/11): 맨 왼쪽 칸은 팔레트 번호, 그 팔레트의 줄 전체를 세로로 합침. 아니면 품목 번호 */}
            {j === 0 && d.pl_by_pallet && x.pallet_rows && <td rowSpan={x.pallet_rows} className={k("c", "mid")}>{lines(x.pallet_no ?? "")}</td>}
            {j === 0 && (<>
              <td rowSpan={x.parts?.length} className={k("c", "mid")}>{d.pl_by_pallet ? (x.item_no ?? "") : i + 1}</td>
              <td rowSpan={x.parts?.length} colSpan={pal ? 1 : 3} className={s.mid}>{x.desc}</td>
              <td rowSpan={x.parts?.length} className={k("c", "mid")}>{x.hs || <span className={s.screen_only}>(미확정)</span>}</td>
            </>)}
            {/* 부속물품 혼합 박스(12/08): 첫 부속물품 줄의 Box·Dimension·CBM을 아래 부속물품 줄까지 세로로 병합 */}
            {/* 팔레트별 PL(12/11): CTN/PLT는 팔레트 1개당 박스 수 (#1–#3처럼 묶은 줄도 숫자만, "28 × 3" 표기는 12/11 요청으로 뺌) */}
            {!x.box_merged && <td rowSpan={x.box_span} className={k("c", "mid")} style={{ whiteSpace: "nowrap" }}>{r.box === "" ? "-" : x.pallet_count ? Number(r.box) / x.pallet_count : r.box}</td>}
            <td className={s.c}>{r.pks === "" ? "-" : r.pks}</td>
            {/* 품목 줄은 숫자만, 단위는 TOTAL 숫자 옆에만 (12/11 요청) */}
            <td className={s.c}>{r.pack.toLocaleString("en-US")}</td>
            {/* 팔레트로 선적(12/11): Dimension·CBM은 팔레트 묶음 첫 줄에 팔레트 크기·부피를 적고 그 팔레트 줄 전체를 세로로 병합 */}
            {x.dim_span != null || x.dim_merged ? (j === 0 && !x.dim_merged && (<>
              <td rowSpan={x.dim_span} colSpan={dc} className={k("c", "mid")} {...tip(`${i}d`, "dim", x.how?.dim)}>{x.dim ?? ""}{pop(`${i}d`, "dim", x.how?.dim)}</td>
              <td rowSpan={x.dim_span} className={k("c", "mid")} {...tip(`${i}c`, "cbm", x.how?.cbm)}>{cbm3(x.cbm)}{pop(`${i}c`, "cbm", x.how?.cbm)}</td>
            </>)) : (<>
              {!x.box_merged && <td rowSpan={x.box_span} colSpan={dc} className={k("c", "mid")} {...tip(`${i}-${j}d`, "dim", (r as { how?: PlHow }).how?.dim ?? x.how?.dim)}>{r.dim ?? x.dim ?? ""}{pop(`${i}-${j}d`, "dim", (r as { how?: PlHow }).how?.dim ?? x.how?.dim)}</td>}
              {!x.box_merged && <td rowSpan={x.box_span} className={k("c", "mid")} {...tip(`${i}-${j}c`, "cbm", (r as { how?: PlHow }).how?.cbm ?? x.how?.cbm)}>{cbm3(r.cbm ?? x.cbm)}{pop(`${i}-${j}c`, "cbm", (r as { how?: PlHow }).how?.cbm ?? x.how?.cbm)}</td>}
            </>)}
            <td className={s.c} {...tip(`${i}-${j}n`, "nw", (r as { how?: PlHow }).how?.nw)}>{n2(r.nw)}{pop(`${i}-${j}n`, "nw", (r as { how?: PlHow }).how?.nw)}</td>
            <td className={s.c} {...tip(`${i}-${j}g`, "gw", (r as { how?: PlHow }).how?.gw)}>{n2(r.gw)}{pop(`${i}-${j}g`, "gw", (r as { how?: PlHow }).how?.gw)}</td>
          </tr>
        )))}
        <tr><td colSpan={12} className={k("bl", "br")}>&nbsp;</td></tr>
        <tr className={s.it}>
          <td className={k("bl", "c", "b")}>{d.pl_by_pallet && d.pallet_total ? `${d.pallet_total} PLT` : ""}</td><td colSpan={pal ? 3 : 4} className={s.b}>TOTAL</td>
          {/* 숫자와 단위를 한 칸에 한 줄로 (12/11 요청, 단위 줄 없음). TOTAL G.W.는 품목 G.W. 합 + 빈 팔레트 무게 × 팔레트 수 (내역 줄 없음) */}
          <td className={k("c", "b")} style={NOWRAP}>{sum("box").toLocaleString("en-US")} CTNS</td><td /><td className={k("c", "b")} style={NOWRAP}>{pack.toLocaleString("en-US")} EA</td><td colSpan={dc} />
          <td className={k("c", "b")} {...tip("tc", "cbm", "위 줄 CBM을 모두 더한 값", NOWRAP)}>{sum("cbm").toFixed(3)} CBM{pop("tc", "cbm", "위 줄 CBM을 모두 더한 값")}</td>
          <td className={k("c", "b")} {...tip("tn", "nw", "위 줄 N.W.를 모두 더한 값", NOWRAP)}>{n2(sum("nw"))} KGS{pop("tn", "nw", "위 줄 N.W.를 모두 더한 값")}</td>
          <td className={k("c", "b", "br")} {...tip("tg", "gw", gw_how, NOWRAP)}>{n2(sum("gw") + (d.pallet_kg ?? 0))} KGS{pop("tg", "gw", gw_how)}</td>
        </tr>
        <tr><td colSpan={12} className={k("bl", "br")}>&nbsp;</td></tr>
        {/* SIGNED BY는 두 칸에 오른쪽 정렬·줄바꿈 없이 (12/11 요청: 팔레트별 PL에서 CTN/PLT 칸이 좁아 줄바꿈됨) */}
        <tr><td colSpan={3} className={s.bl} /><td colSpan={2} className={s.mid} style={{ ...NOWRAP, textAlign: "right" }}>SIGNED BY</td><td colSpan={7} className={k("br", "sign")} /></tr>
        <tr><td colSpan={12} className={k("box", "c", "mid")}>{lines(d.footer)}</td></tr>
      </tbody>
    </table>
  );
}
