// 혜윰 양식 CI / PL 미리보기 (Claude, 11/30). 칸 배치는 HYEYUM_CI_PL.xlsx와 같고, 엑셀 내보내기와 같은 DocData를 쓴다.
import type { ReactNode } from "react";
import { money, money_price, n2, type DocData } from "../calc";
import { decl_lines } from "../fta_origin";
import s from "../cipl.module.css";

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
      {cols([9.2, 63, 18.2, 10.7, 11.8, 17.7, 19.2])}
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
        <tr className={s.th}><td>No.</td><td>Description of goods</td><td>HS Code</td><td>Unit</td><td>Qty</td><td>Unit Price{d.currency && d.currency !== "USD" ? ` (${d.currency})` : ""}</td><td>Line Total{d.currency && d.currency !== "USD" ? ` (${d.currency})` : ""}</td></tr>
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
  return (
    <table className={k("xf", "xpl")}>
      {/* 오른쪽 7칸: Pks/box · Box · Pack · Dimension · CBM · N/kgs · G/Kgs (12/04: 박스 크기·부피 추가) */}
      {cols([9, 16, 14, 13.7, 13, 10.5, 9, 11, 16.5, 11, 13, 13])}
      <tbody>
        <tr><td colSpan={12} className={k("ttl", "box")}>PACKING LIST</td></tr>
        <tr><td colSpan={5} rowSpan={5} className={k("box", "mid")}>{pairs(d.pl_shipper)}</td><td colSpan={7} className={k("bl", "br", "bt", "b", "c", "cp")}>Packing List No. &amp; Date ;</td></tr>
        <tr><td colSpan={7} className={k("bl", "br", "c", "cp")}>{d.pl_no}&nbsp;</td></tr>
        <tr><td colSpan={7} className={k("bl", "br", "bb", "c", "cp")}>{d.pl_date}&nbsp;</td></tr>
        <tr><td colSpan={7} className={k("bl", "br", "b", "c", "cp")}>Terms of Payment ;</td></tr>
        <tr><td colSpan={7} className={k("bl", "br", "bb", "cp")}>{lines(d.payment)}</td></tr>
        <tr><td colSpan={5} rowSpan={6} className={k("box", "mid")}>{pairs(d.consignee)}</td><td colSpan={7} className={k("bl", "br", "bt", "b", "c")}>Remarks ;</td></tr>
        <tr><td colSpan={7} rowSpan={13} className={k("bl", "br", "bb")}>{lines(d.pl_remark)}</td></tr>
        <tr /><tr /><tr /><tr />
        <tr><td colSpan={5} className={k("bl", "br", "bt", "b")}>Notify Party ;</td></tr>
        <tr><td colSpan={5} className={k("bl", "br", "bb")}>{d.notify}</td></tr>
        <tr><td colSpan={2} className={k("bl", "br", "bt", "b")}>Port of Loading ;</td><td colSpan={3} className={k("br", "bt", "b")}>Final Destination ;</td></tr>
        <tr><td colSpan={2} className={k("bl", "br", "bb")}>{d.pol}</td><td colSpan={3} className={k("br", "bb")}>{d.dest}</td></tr>
        <tr><td colSpan={2} className={k("bl", "br", "bt", "b")}>Vessel/Flight ;</td><td colSpan={3} className={k("br", "bt", "b")}>Sailing on or about ;</td></tr>
        <tr><td colSpan={2} className={k("bl", "br", "bb")}>{d.vessel}&nbsp;</td><td colSpan={3} className={k("br", "bb")}>{d.sailing}</td></tr>
        <tr><td colSpan={2} className={k("bl", "br", "bt", "b")}>Port of Discharge ;</td><td colSpan={3} className={k("br", "bt", "b")}>Marks &amp; Numbers ;</td></tr>
        <tr><td colSpan={2} className={k("bl", "br", "bb")}>{d.pod}</td><td colSpan={3} className={k("br", "bb")}>{lines(d.marks)}</td></tr>
        <tr className={s.th2}>
          <td className={k("c", "bl", "bt")}>No.</td><td colSpan={3} className={k("bt", "bl")}>Description of Goods</td>
          {["HS Code", "Pks/box", "Box", "Pack", "Dimension (cm)", "CBM", "N/kgs", "G/Kgs"].map((t) => <td key={t} className={k("c", "bt", "bl", "br")}>{t}</td>)}
        </tr>
        {d.pl.flatMap((x, i) => (x.parts ?? [x]).map((r, j) => (
          // 덜 찬 박스가 있는 품목은 가득 찬 박스 줄 · 덜 찬 박스 줄로 나눠 적고, No. · Description · HS Code는 세로로 병합 (12/07 요청)
          <tr key={`${i}-${j}`} className={k("it", "grid")}>
            {j === 0 && (<>
              <td rowSpan={x.parts?.length} className={k("c", "mid")}>{i + 1}</td>
              <td rowSpan={x.parts?.length} colSpan={3} className={s.mid}>{x.desc}</td>
              <td rowSpan={x.parts?.length} className={k("c", "mid")}>{x.hs || <span className={s.screen_only}>(미확정)</span>}</td>
            </>)}
            {/* 부속물품 혼합 박스(12/08): 첫 부속물품 줄의 Box·Dimension·CBM을 아래 부속물품 줄까지 세로로 병합 */}
            <td className={s.c}>{r.pks === "" ? "-" : r.pks}</td>
            {!x.box_merged && <td rowSpan={x.box_span} className={k("c", "mid")}>{r.box === "" ? "-" : r.box}</td>}
            <td className={s.c}>{r.pack.toLocaleString("en-US")}{x.unit ? ` ${x.unit}` : ""}</td>
            {!x.box_merged && <td rowSpan={x.box_span} className={k("c", "mid")}>{r.dim ?? x.dim ?? ""}</td>}
            {!x.box_merged && <td rowSpan={x.box_span} className={k("c", "mid")}>{cbm3(r.cbm ?? x.cbm)}</td>}
            <td className={s.c}>{n2(r.nw)}</td><td className={s.c}>{n2(r.gw)}</td>
          </tr>
        )))}
        <tr><td colSpan={12} className={k("bl", "br")}>&nbsp;</td></tr>
        <tr className={s.it}>
          <td className={s.bl} /><td colSpan={4} className={s.b}>TOTAL</td><td />
          <td className={k("c", "b")}>{sum("box")}</td><td className={k("c", "b")}>{pack.toLocaleString("en-US")}</td><td />
          <td className={k("c", "b")}>{sum("cbm").toFixed(3)}</td>
          <td className={k("c", "b")}>{n2(sum("nw"))}</td><td className={k("c", "b", "br")}>{n2(sum("gw"))}</td>
        </tr>
        <tr><td colSpan={9} className={s.bl} /><td className={s.c}>CBM</td><td className={s.c}>KGS</td><td className={k("c", "br")}>KGS</td></tr>
        <tr><td colSpan={4} className={s.bl} /><td className={k("c", "mid")}>SIGNED BY</td><td colSpan={7} className={k("br", "sign")} /></tr>
        <tr><td colSpan={12} className={k("box", "c", "mid")}>{lines(d.footer)}</td></tr>
      </tbody>
    </table>
  );
}
