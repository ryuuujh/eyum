// CI · PL 엑셀 열 너비 (Claude, 12/11 요청: "Dimension (CM)" 같은 머리글·값이 절대 잘리지 않게).
// 엑셀은 글자 폭을 재지 않으므로 Verdana 10pt 글자별 폭을 넉넉하게 잡아 칸마다 가장 긴 글자(머리글·값·TOTAL)의 너비를 구하고,
// 기본 너비가 그보다 좁으면 넓힌다. 늘어난 만큼은 품명 칸(flex)에서 줄이고(품명은 줄바꿈되므로), 품명도 최소 폭 아래로는 줄이지 않는다.
// 미리보기도 같은 너비를 쓴다.
import { currency_info, n2, type DocData } from "./calc";

// 굵은 Verdana 글자 폭 (em, 실제보다 조금 넓게). 보통 글씨는 0.92배
const EM: Record<string, number> = {
  i: 0.4, l: 0.4, j: 0.42, I: 0.5, "!": 0.45, "|": 0.45, ".": 0.4, ",": 0.4, ":": 0.45, ";": 0.45, "'": 0.4, " ": 0.36,
  "(": 0.56, ")": 0.56, "[": 0.56, "]": 0.56, "-": 0.5, "–": 0.72, "/": 0.72, "×": 0.86, "#": 0.86, "&": 0.86, "%": 1.3,
  f: 0.5, t: 0.5, r: 0.52, m: 1.08, w: 0.95, M: 0.98, W: 1.12,
  C: 0.86, D: 0.86, G: 0.88, H: 0.88, N: 0.88, O: 0.88, Q: 0.88, U: 0.86,
};
const em_of = (ch: string) => EM[ch] ?? (/[0-9]/.test(ch) ? 0.72 : /[a-z]/.test(ch) ? 0.7 : /[A-Z]/.test(ch) ? 0.82 : /[€£$¥₩]/.test(ch) ? 0.74 : ch.charCodeAt(0) > 0x2e80 ? 1.02 : 0.8);
/** 글자가 한 줄에 다 보이는 엑셀 열 너비 (기본 글꼴 숫자 폭 7px 기준, 양옆 여백 포함) */
export function text_width(t: string, bold = false): number {
  const em = [...t].reduce((a, ch) => a + em_of(ch), 0) * (bold ? 1 : 0.92);
  return (em * 13.33 + 14) / 7;
}

type T = { t: string; bold?: boolean };
export type ColNeed = { cols: number[]; texts: T[] };   // cols: 1부터, 병합된 칸이면 여러 개(합친 폭으로 비교)

/** base 너비를 needs를 만족하게 넓히고, 넘친 만큼 flex 칸에서 줄여 전체 total을 맞춘다 (flex도 자기 최소 폭 아래로는 안 줄임) */
export function fit_widths(base: number[], needs: ColNeed[], flex: number[], total: number): number[] {
  const w = [...base];
  const need_of = (n: ColNeed) => Math.max(0, ...n.texts.filter((x) => x.t).map((x) => text_width(x.t, x.bold)));
  const flex_min = new Map<number, number>();
  for (const n of needs) {
    const req = need_of(n), idx = n.cols.map((c) => c - 1);
    const have = idx.reduce((a, i) => a + w[i], 0);
    if (n.cols.some((c) => flex.includes(c))) { idx.forEach((i) => flex_min.set(i, (req * base[i]) / idx.reduce((a, j) => a + base[j], 0))); }
    if (have < req) idx.forEach((i) => (w[i] += ((req - have) * base[i]) / idx.reduce((a, j) => a + base[j], 0)));
  }
  const fi = flex.map((c) => c - 1);
  const sum = () => w.reduce((a, b) => a + b, 0);
  const extra = sum() - total;
  const flex_sum = fi.reduce((a, i) => a + w[i], 0);
  if (extra > 0) {
    const room = fi.reduce((a, i) => a + Math.max(0, w[i] - (flex_min.get(i) ?? 0)), 0);
    const cut = Math.min(extra, room);
    if (room > 0) fi.forEach((i) => (w[i] -= (cut * Math.max(0, w[i] - (flex_min.get(i) ?? 0))) / room));
  } else if (extra < 0 && flex_sum > 0) fi.forEach((i) => (w[i] += (-extra * w[i]) / flex_sum));
  return w.map((x) => Math.ceil(x * 100 - 1e-6) / 100);   // 올림 (반올림하면 필요한 폭보다 조금 좁아질 수 있음)
}

const int = (v: number) => Math.round(v).toLocaleString("en-US");
const lines = (v: string | undefined) => (v ?? "").split("\n").map((t) => ({ t }));

/** CI 열 너비: No. · Description · HS · Unit · Q'TY · Unit Price · Amount (전체 149.8) */
export function ci_widths(d: DocData): number[] {
  const c = currency_info(d.currency), tag = c.code !== "USD" ? ` (${c.code})` : "";
  const money = (v: number, dp: number) => `${c.symbol} ${v.toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp })} `;
  const total = d.ci.reduce((a, x) => a + x.amt, 0);
  const H = (t: string) => ({ t, bold: true });
  return fit_widths([9.2, 63, 18.2, 10.7, 11.8, 17.7, 19.2], [
    { cols: [1], texts: [H("No."), H(String(d.ci.length))] },
    { cols: [2], texts: [H("Description of Goods")] },
    { cols: [3], texts: [H("HS Code"), ...d.ci.map((x) => ({ t: x.hs ?? "" }))] },
    { cols: [4], texts: [H("Unit"), ...d.ci.map((x) => ({ t: x.unit }))] },
    { cols: [5], texts: [H("Q'TY"), ...d.ci.map((x) => ({ t: int(x.qty) }))] },
    { cols: [6], texts: [H(`Unit Price${tag}`), ...d.ci.map((x) => ({ t: money(x.price, 4) }))] },
    { cols: [7], texts: [H(`Amount${tag}`), ...d.ci.map((x) => ({ t: money(x.amt, c.dp) })), H(money(total, c.dp))] },
  ], [2], 149.8);
}

/**
 * PL 열 너비. 팔레트별: Pallet No. · No. · 품명 · HS · CTN/PLT · Q'TY/CTN · Q'TY · Dimension(2칸) · CBM · N.W. · G.W.
 * 지금 형식: No. · 품명(3칸) · HS · CTN · Q'TY/CTN · Q'TY · Dimension · CBM · N.W. · G.W. (전체 149.8)
 */
export function pl_widths(d: DocData): number[] {
  const pal = !!d.pl_by_pallet;
  type Row = { pks: number | ""; pack: number; nw: number; gw: number; dim?: string; cbm?: number };
  const rows: Row[] = d.pl.flatMap((x): Row[] => x.parts ?? [x]);
  const sum = (k: "box" | "nw" | "gw" | "cbm") => d.pl.reduce((a, x) => a + (Number(x[k]) || 0), 0);
  const H = (t: string) => ({ t, bold: true });
  const nums = (f: (r: Row) => string) => rows.map((r) => ({ t: f(r) }));
  const pack = d.pl.filter((x) => !x.acc).reduce((a, x) => a + x.pack, 0);
  const o = pal ? 1 : 0;   // 팔레트별은 맨 앞에 Pallet No. 칸이 하나 더 있다
  const desc = pal ? [3] : [2, 3, 4];
  const base = pal ? [11, 5.5, 30, 14, 11, 11, 12, 7.2, 7.2, 11.4, 14, 15] : [6, 13, 13, 12.5, 13, 12, 11.5, 12.5, 15.5, 12, 14.5, 14.5];
  const box_of = (x: (typeof d.pl)[number]) => (x.box === "" ? "-" : int(x.pallet_count ? Number(x.box) / x.pallet_count : Number(x.box)));
  const needs: ColNeed[] = [
    ...(pal ? [{ cols: [1], texts: [H("Pallet No."), ...d.pl.flatMap((x) => lines(x.pallet_no)), H(d.pallet_total ? `${d.pallet_total} PLT` : "")] }] : []),
    { cols: [1 + o], texts: [H("No."), H(String(d.pl.length))] },
    { cols: desc, texts: [H("Description of Goods")] },
    { cols: [desc[desc.length - 1] + 1], texts: [H("HS Code"), ...d.pl.map((x) => ({ t: x.hs }))] },
    { cols: [desc[desc.length - 1] + 2], texts: [H(pal ? "CTN/PLT" : "CTN"), ...d.pl.map((x) => ({ t: box_of(x) })), H(`${int(sum("box"))} CTNS`)] },
    { cols: [desc[desc.length - 1] + 3], texts: [H("Q'TY/CTN"), ...nums((r) => (r.pks === "" ? "-" : int(Number(r.pks))))] },
    { cols: [desc[desc.length - 1] + 4], texts: [H("Q'TY (EA)"), ...nums((r) => int(r.pack)), H(`${int(pack)} EA`)] },
    { cols: pal ? [8, 9] : [9], texts: [H("Dimension (CM)"), ...nums((r) => r.dim ?? ""), ...d.pl.map((x) => ({ t: x.dim ?? "" }))] },
    { cols: [10], texts: [H("CBM"), ...nums((r) => (r.cbm ? r.cbm.toFixed(3) : "")), H(`${sum("cbm").toFixed(3)} CBM`)] },
    { cols: [11], texts: [H("N.W. (KGS)"), ...nums((r) => n2(r.nw)), H(`${n2(sum("nw"))} KGS`)] },
    { cols: [12], texts: [H("G.W. (KGS)"), ...nums((r) => n2(r.gw)), H(`${n2(sum("gw") + (d.pallet_kg ?? 0))} KGS`)] },
  ];
  return fit_widths(base, needs, desc, 149.8);
}
