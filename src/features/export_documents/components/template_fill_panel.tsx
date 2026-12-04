"use client";
// 다른 양식 업로드 → 미리보기 · 내려받기 — 시험 기능 (Claude, 12/01 · 12/02 미리보기)
// 규칙은 template_fill.ts(칸 찾기 · 채우기), template_view.ts(화면 표로 바꾸기)
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Modal } from "@/components/ui/modal";
import type { DocData } from "../calc";
import { safe_name, save_xlsx } from "../excel_export";
import { fill_template, fill_values, filled_workbook, placement_key, scan_template, TEMPLATE_KIND_LABEL, type Placement, type Scan, type TemplateKind } from "../template_fill";
import { sheet_views, type SheetView } from "../template_view";
import s from "../cipl.module.css";

const MODE_LABEL: Record<Placement["mode"], string> = { right: "오른쪽 칸", below: "아래 칸", inline: "같은 칸 뒤" };
const show = (v: string | number) => (typeof v === "number" ? v.toLocaleString("en-US", { maximumFractionDigits: 4 }) : v.replace(/\n/g, " / "));

export type Template = { id: number; file: string; buf: ArrayBuffer; kind: TemplateKind };   // id: 같은 파일을 다시 올려도 새로 시작

const KINDS: { kind: TemplateKind; desc: string }[] = [
  { kind: "CI", desc: "Commercial Invoice만 있는 파일" },
  { kind: "PL", desc: "Packing List만 있는 파일" },
  { kind: "CIPL", desc: "CI·PL을 한 시트에 쓰거나 두 시트가 같이 있는 파일" },
];

/** [다른 양식 업로드 ▾] 버튼: 양식 종류(CI · PL · 통합)를 먼저 고른 뒤 .xlsx만 받아 원본 내용을 넘긴다 */
export function TemplateUploadButton({ onPick, onMessage }: { onPick: (t: Template) => void; onMessage: (title: string, text: string) => void }) {
  const [busy, set_busy] = useState(false);
  const [menu, set_menu] = useState(false);
  const kind = useRef<TemplateKind>("CIPL");
  const input = useRef<HTMLInputElement>(null);
  const seq = useRef(0);   // 올릴 때마다 새 id (같은 파일을 다시 올려도 새로 시작)
  async function pick(file: File) {
    const ext = (file.name.split(".").pop() ?? "").toLowerCase();
    if (ext !== "xlsx") { onMessage("지원하지 않는 파일 형식입니다.", "엑셀(.xlsx) 양식만 채울 수 있습니다. .xls는 .xlsx로 다시 저장한 후 업로드하세요."); return; }
    set_busy(true);
    try { onPick({ id: ++seq.current, file: file.name, buf: await file.arrayBuffer(), kind: kind.current }); }
    catch (e) { onMessage("양식을 읽지 못했습니다.", e instanceof Error ? e.message : String(e)); }
    finally { set_busy(false); }
  }
  return (
    <div className={s.menu_wrap} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) set_menu(false); }}
      onKeyDown={(e) => { if (e.key === "Escape") set_menu(false); }}>
      <button type="button" className={`${s.btn} ${s.btn_small}`} disabled={busy} aria-haspopup="menu" aria-expanded={menu} onClick={() => set_menu((v) => !v)}>
        {busy ? "양식 읽는 중…" : "다른 양식 업로드 ▾"}
      </button>
      {menu && (
        <div className={s.menu} role="menu" style={{ minWidth: 260 }}>
          <div className={s.menu_head}>올릴 양식 종류</div>
          {KINDS.map((k) => (
            <button key={k.kind} type="button" role="menuitem" className={s.menu_item}
              onClick={() => { kind.current = k.kind; set_menu(false); input.current?.click(); }}>
              <b style={{ fontWeight: 600 }}>{TEMPLATE_KIND_LABEL[k.kind]}</b>
              <span className={s.menu_desc}>{k.desc}</span>
            </button>
          ))}
        </div>
      )}
      <input ref={input} type="file" accept=".xlsx" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void pick(f); }} />
    </div>
  );
}

type PanelProps = {
  d: DocData; origin: string; tpl: Template; blocked: boolean;
  onClose: () => void; onBack: () => void; onMessage: (title: string, text: string) => void; onDone: (file: string) => void;
  onKind: (k: TemplateKind) => void;   // 양식 종류를 잘못 골랐을 때 다시 올리지 않고 바꾸기
};

/** 미리보기 칸: 업로드한 양식에 지금 CI/PL 값을 채운 모습. CI/PL을 고치면 다시 채운다 */
export function TemplatePreview({ d, origin, tpl, blocked, onClose, onBack, onMessage, onDone, onKind }: PanelProps) {
  const [off, set_off] = useState<string[]>([]);              // 담당자가 끈 칸 (시트!주소)
  const [scan, set_scan] = useState<Scan | null>(null);
  const [views, set_views] = useState<SheetView[] | null>(null);
  const [sheet, set_sheet] = useState(0);
  const [error, set_error] = useState("");
  const [pick_open, set_pick_open] = useState(false);
  const latest = useRef({ d, origin });
  useEffect(() => { latest.current = { d, origin }; });   // 아래 채우기 effect보다 먼저 돈다 (선언 순서)
  // DocData는 화면을 그릴 때마다 새로 만들어지므로, 실제 값이 바뀌었을 때만 다시 채운다
  const sig = JSON.stringify([fill_values(d, origin), d.ci, d.pl]);
  const off_sig = off.join("|");
  // 지금 화면 값 · 양식 종류 · 칸 선택으로 다시 채우기가 끝났는지. 끝나기 전에는 내려받지 않는다 (#20 리뷰: CI → PL로 바꾼 직후 내려받으면 이전 계좌번호가 남음)
  const want = JSON.stringify([tpl.id, tpl.kind, sig, off_sig]);
  const [done, set_done] = useState("");
  const pending = done !== want;

  useEffect(() => {
    let stale = false;
    (async () => {
      try {
        const { d: cur, origin: org } = latest.current;
        const key = want;
        const sc = await scan_template(tpl.buf.slice(0), fill_values(cur, org), cur, tpl.kind);
        const placements = sc.placements.map((p) => ({ ...p, on: !off.includes(placement_key(p)) }));
        const wb = await filled_workbook(tpl.buf.slice(0), placements);
        const v = sheet_views(wb, new Set(placements.filter((p) => p.on).map(placement_key)));
        if (stale) return;
        set_scan({ ...sc, placements }); set_views(v); set_error(""); set_done(key);
      } catch (e) {
        if (!stale) set_error(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => { stale = true; };
  }, [tpl, sig, off_sig, want]); // eslint-disable-line react-hooks/exhaustive-deps

  async function download() {
    if (!scan || pending || scan.formula_issues.length) return;
    try {
      const out = await fill_template(tpl.buf.slice(0), scan.placements);
      const base = safe_name(tpl.file.replace(/\.xlsx$/i, ""));
      const name = `${safe_name(d.inv_no) || "CIPL"}_${base}.xlsx`;
      save_xlsx(out, name);
      onDone(name);
    } catch (e) {
      onMessage("파일 생성에 실패했습니다.", e instanceof Error ? e.message : String(e));
    }
  }

  const toggle = (keys: string[], on: boolean) => set_off((prev) => (on ? prev.filter((k) => !keys.includes(k)) : [...new Set([...prev, ...keys])]));
  if (error) return <div className={s.alert_fail} role="alert">양식을 읽지 못했습니다: {error} <button type="button" className={`${s.btn} ${s.btn_small}`} onClick={onClose}>양식 닫기</button></div>;
  if (!scan || !views) return <p className={s.muted} role="status">양식에 CI/PL 값을 채우는 중…</p>;

  const fields = scan.placements.filter((p) => p.key !== "item");
  const items = scan.placements.filter((p) => p.key === "item");
  const count = scan.placements.filter((p) => p.on).length;
  const view = views[Math.min(sheet, views.length - 1)];
  // 양식 수식이 엑셀에서 CI와 다른 값을 내거나 계산할 수 없으면 내려받지 않는다 (#25 리뷰: 화면 2개·$20, 엑셀 10개·$100)
  const formula_bad = scan.formula_issues.length > 0;

  return (
    <div>
      <div className={s.row} style={{ marginTop: 6 }}>
        <select className={s.th_select} style={{ marginLeft: 0 }} value={tpl.kind} aria-label="양식 종류" title="양식 종류 (바꾸면 다시 채웁니다)"
          onChange={(e) => onKind(e.target.value as TemplateKind)}>
          {(Object.keys(TEMPLATE_KIND_LABEL) as TemplateKind[]).map((k) => <option key={k} value={k}>{TEMPLATE_KIND_LABEL[k]}</option>)}
        </select>
        <span className={s.muted}>{tpl.file} · 채운 칸 {count}/{scan.placements.length} (노란 칸) · 시험 기능: 내려받은 파일에서 칸 위치를 꼭 확인하세요.</span>
        <div className={s.spacer} />
        <button type="button" className={`${s.btn} ${s.btn_small}`} onClick={onBack} title="올린 양식은 그대로 두고 혜윰 CI/PL 양식 미리보기로 돌아갑니다">기본 양식으로 보기</button>
        <button type="button" className={`${s.btn} ${s.btn_small}`} onClick={() => set_pick_open(true)}>채울 칸 고르기</button>
        <button type="button" className={`${s.btn} ${s.btn_primary} ${s.btn_small}`} disabled={blocked || !count || pending || formula_bad}
          title={blocked ? "저장 불가 사유를 해결한 후 내려받을 수 있습니다." : pending ? "양식을 다시 채우는 중입니다." : formula_bad ? "양식의 금액·수식이 CI와 다르거나 확인할 수 없습니다 (아래 안내)." : undefined} onClick={() => void download()}>{pending ? "다시 채우는 중…" : "이 양식으로 내려받기"}</button>
        <button type="button" className={`${s.btn} ${s.btn_small}`} onClick={onClose}>양식 닫기</button>
      </div>
      {formula_bad && (
        <div className={s.alert_fail} style={{ marginTop: 8, fontWeight: 400 }} role="alert">
          <b>양식 금액·수식 확인 필요 {scan.formula_issues.length}건 — 내려받기 불가</b> (내려받은 엑셀에서 아래 칸이 CI와 다른 값이 됨)
          <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>{scan.formula_issues.map((x, i) => <li key={i}>{x}</li>)}</ul>
        </div>
      )}
      {scan.formula_kept.length > 0 && (
        <div className={s.muted} style={{ marginTop: 6 }}>양식 수식 칸이라 값을 넣지 않고 그대로 둔 항목: {scan.formula_kept.join(", ")} — 내려받은 파일에서 값 확인</div>
      )}
      {!scan.placements.length && <div className={s.alert_fail} style={{ marginTop: 8 }}>채울 칸을 찾지 못했습니다. Invoice No., Consignee, Description 등 항목명이 있는 양식인지 확인하세요.</div>}
      {scan.tables.map((t) => (t.items > t.capacity || t.notes.length > 0) && (
        <div key={t.sheet} className={s.alert_fail} style={{ marginTop: 8, fontWeight: 400 }}>
          {t.sheet} · 품목 빈 줄 {t.capacity}개 / 품목 {t.items}개{t.items > t.capacity && ` → ${t.items - t.capacity}개는 칸이 부족해 넣지 않습니다.`}
          {t.notes.map((x, i) => <div key={i}>{x}</div>)}
        </div>
      ))}

      {views.length > 1 && (
        <div className={s.tabs} role="tablist" style={{ marginTop: 8 }}>
          {views.map((v, i) => (
            <button key={v.name} type="button" role="tab" aria-selected={view === v} className={`${s.tab} ${view === v ? s.tab_on : ""}`} onClick={() => set_sheet(i)}>{v.name}</button>
          ))}
        </div>
      )}
      <div className={s.doc_wrap}>
        <table className={s.tpl} style={{ width: view.widths.reduce((a, b) => a + b, 0) }}>
          <colgroup>{view.widths.map((w, i) => <col key={i} style={{ width: w }} />)}</colgroup>
          <tbody>
            {view.rows.map((r, ri) => (
              <tr key={ri} style={{ height: r.height }}>
                {r.cells.map((c, ci) => c && (
                  <td key={ci} colSpan={c.col_span} rowSpan={c.row_span} style={c.style as CSSProperties} className={c.filled ? s.tpl_filled : undefined}>{c.text}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {view.cut && <p className={s.muted}>시트가 커서 앞부분(300줄 · 40열)만 보여 줍니다. 내려받은 파일에는 전체가 있습니다.</p>}
      <p className={s.muted}>미리보기에는 그림(로고) · 테마 색 · 조건부 서식이 보이지 않을 수 있습니다. 양식 파일은 이 브라우저 안에서만 읽습니다.</p>

      {pick_open && (
        <Modal title="채울 칸 고르기" wide onClose={() => set_pick_open(false)}>
          <p className={s.muted}>{tpl.file} · 시트 {scan.sheets.join(", ")} · 체크를 바꾸면 미리보기에 바로 반영돼요.</p>
          <h3 style={{ fontSize: 14, margin: "12px 0 6px" }}>항목 {fields.length}개</h3>
          {fields.length ? (
            <div className={s.table_wrap}>
              <table className={s.table}>
                <thead><tr><th style={{ width: 34 }} /><th>항목</th><th>양식 라벨</th><th>넣을 칸</th><th>값</th></tr></thead>
                <tbody>
                  {fields.map((p) => (
                    <tr key={p.id}>
                      <td><input type="checkbox" checked={p.on} aria-label={`${p.name} 채우기`} onChange={(e) => toggle([placement_key(p)], e.target.checked)} /></td>
                      <td>{p.name}</td>
                      <td className={s.muted}>{p.sheet} · {p.label}</td>
                      <td>{p.target} <span className={s.muted}>({MODE_LABEL[p.mode]})</span></td>
                      <td style={{ maxWidth: 260, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={String(p.value)}>{show(p.value)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className={s.muted}>찾은 항목이 없습니다.</p>}

          <h3 style={{ fontSize: 14, margin: "16px 0 6px" }}>품목 표</h3>
          {scan.tables.length ? scan.tables.map((t) => (
            <div key={t.sheet} className={t.items > t.capacity || t.notes.length ? s.alert_fail : s.alert_good} style={{ marginBottom: 6, fontWeight: 400 }}>
              {t.sheet} · {t.header_row}행 머리글 ({t.columns.join(", ")}) · 빈 줄 {t.capacity}개 / 품목 {t.items}개
              {t.items > t.capacity && ` → ${t.items - t.capacity}개는 칸이 부족해 넣지 않습니다.`}
              {t.notes.map((x, i) => <div key={i}>{x}</div>)}
            </div>
          )) : <p className={s.muted}>품목 표를 찾지 못했습니다. Description·Quantity 등 머리글이 있는지 확인하세요.</p>}
          {items.length > 0 && (
            <label className={s.row} style={{ fontSize: 13, marginTop: 6 }}>
              <input type="checkbox" checked={items.every((p) => p.on)} onChange={(e) => toggle(items.map(placement_key), e.target.checked)} />
              품목·합계 {items.length}칸 채우기
            </label>
          )}

          {(scan.missing.length > 0 || scan.empty_values.length > 0) && (
            <p className={s.muted} style={{ marginTop: 10 }}>
              {scan.missing.length > 0 && <>양식에서 찾지 못한 항목: {scan.missing.join(", ")}<br /></>}
              {scan.empty_values.length > 0 && <>값이 없어 비워 둔 항목: {scan.empty_values.join(", ")}</>}
            </p>
          )}
          <div className={s.dialog_foot}>
            <span className={s.dialog_note}>양식 파일은 이 브라우저 안에서만 읽습니다.</span>
            <button type="button" className={`${s.btn} ${s.btn_primary}`} onClick={() => set_pick_open(false)}>닫기</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

