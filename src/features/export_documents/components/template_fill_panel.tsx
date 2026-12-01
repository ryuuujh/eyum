"use client";
// "다른 양식에 채우기" 버튼 + 확인 창 — 시험 기능 (Claude, 12/01). 규칙은 template_fill.ts
import { useState } from "react";
import { Modal } from "@/components/ui/modal";
import type { DocData } from "../calc";
import { fill_template, fill_values, scan_template, type Placement, type Scan } from "../template_fill";
import s from "../cipl.module.css";

const MODE_LABEL: Record<Placement["mode"], string> = { right: "오른쪽 칸", below: "아래 칸", inline: "같은 칸 뒤" };
const show = (v: string | number) => (typeof v === "number" ? v.toLocaleString("en-US", { maximumFractionDigits: 4 }) : v.replace(/\n/g, " / "));

type Props = { d: DocData; origin: string; disabled: boolean; onMessage: (title: string, text: string) => void; onDone: (file: string) => void };

export function TemplateFillButton({ d, origin, disabled, onMessage, onDone }: Props) {
  const [busy, set_busy] = useState(false);
  const [state, set_state] = useState<{ file: string; buf: ArrayBuffer; scan: Scan } | null>(null);

  async function pick(file: File) {
    const ext = (file.name.split(".").pop() ?? "").toLowerCase();
    if (ext !== "xlsx") { onMessage("지원하지 않는 파일 형식입니다.", "엑셀(.xlsx) 양식만 채울 수 있습니다. .xls는 .xlsx로 다시 저장한 후 업로드하세요."); return; }
    set_busy(true);
    try {
      const buf = await file.arrayBuffer();
      const scan = await scan_template(buf.slice(0), fill_values(d, origin), d);
      if (!scan.placements.length) { onMessage("채울 칸을 찾지 못했습니다.", "Invoice No., Consignee, Description 등 항목명이 있는 양식인지 확인하세요."); return; }
      set_state({ file: file.name, buf, scan });
    } catch (e) {
      onMessage("양식을 읽지 못했습니다.", e instanceof Error ? e.message : String(e));
    } finally {
      set_busy(false);
    }
  }

  async function download() {
    if (!state) return;
    try {
      const out = await fill_template(state.buf.slice(0), state.scan.placements);
      const base = state.file.replace(/\.xlsx$/i, "");
      const name = `${(d.inv_no || "CIPL").replace(/[\\/:*?"<>|]/g, "_")}_${base}.xlsx`;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([out], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      onDone(name);
      set_state(null);
    } catch (e) {
      onMessage("파일 생성에 실패했습니다.", e instanceof Error ? e.message : String(e));
    }
  }

  const toggle = (id: string) => set_state((p) => p && { ...p, scan: { ...p.scan, placements: p.scan.placements.map((x) => (x.id === id ? { ...x, on: !x.on } : x)) } });
  const fields = state?.scan.placements.filter((p) => p.key !== "item") ?? [];
  const items = state?.scan.placements.filter((p) => p.key === "item") ?? [];
  const count = state?.scan.placements.filter((p) => p.on).length ?? 0;

  return (
    <>
      <label className={`${s.btn} ${s.btn_small}`} aria-disabled={disabled || busy} style={disabled || busy ? { opacity: .55, pointerEvents: "none" } : undefined}>
        {busy ? "양식 읽는 중…" : "다른 양식에 채우기"}
        <input type="file" accept=".xlsx" hidden disabled={disabled || busy} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void pick(f); }} />
      </label>
      {state && (
        <Modal title="양식 채우기 확인" wide onClose={() => set_state(null)}>
          <p className={s.muted}>{state.file} · 시트 {state.scan.sheets.join(", ")} · 시험 기능: 결과 파일을 열어 칸 위치를 꼭 확인하세요.</p>

          <h3 style={{ fontSize: 14, margin: "12px 0 6px" }}>항목 {fields.length}개</h3>
          {fields.length ? (
            <div className={s.table_wrap}>
              <table className={s.table}>
                <thead><tr><th style={{ width: 34 }} /><th>항목</th><th>양식 라벨</th><th>넣을 칸</th><th>값</th></tr></thead>
                <tbody>
                  {fields.map((p) => (
                    <tr key={p.id}>
                      <td><input type="checkbox" checked={p.on} aria-label={`${p.name} 채우기`} onChange={() => toggle(p.id)} /></td>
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
          {state.scan.tables.length ? state.scan.tables.map((t) => (
            <div key={t.sheet} className={t.items > t.capacity || t.notes.length ? s.alert_fail : s.alert_good} style={{ marginBottom: 6, fontWeight: 400 }}>
              {t.sheet} · {t.header_row}행 머리글 ({t.columns.join(", ")}) · 빈 줄 {t.capacity}개 / 품목 {t.items}개
              {t.items > t.capacity && ` → ${t.items - t.capacity}개는 칸이 부족해 넣지 않습니다.`}
              {t.notes.map((x, i) => <div key={i}>{x}</div>)}
            </div>
          )) : <p className={s.muted}>품목 표를 찾지 못했습니다. Description·Quantity 등 머리글이 있는지 확인하세요.</p>}
          {items.length > 0 && (
            <label className={s.row} style={{ fontSize: 13, marginTop: 6 }}>
              <input type="checkbox" checked={items.every((p) => p.on)}
                onChange={(e) => { const on = e.target.checked; set_state((p) => p && { ...p, scan: { ...p.scan, placements: p.scan.placements.map((x) => (x.key === "item" ? { ...x, on } : x)) } }); }} />
              품목·합계 {items.length}칸 채우기
            </label>
          )}

          {(state.scan.missing.length > 0 || state.scan.empty_values.length > 0) && (
            <p className={s.muted} style={{ marginTop: 10 }}>
              {state.scan.missing.length > 0 && <>양식에서 찾지 못한 항목: {state.scan.missing.join(", ")}<br /></>}
              {state.scan.empty_values.length > 0 && <>값이 없어 비워 둔 항목: {state.scan.empty_values.join(", ")}</>}
            </p>
          )}

          <div className={s.dialog_foot}>
            <span className={s.dialog_note}>양식 파일은 이 브라우저 안에서만 읽습니다.</span>
            <button type="button" className={s.btn} onClick={() => set_state(null)}>취소</button>
            <button type="button" className={`${s.btn} ${s.btn_primary}`} disabled={!count} onClick={() => void download()}>{count}칸 채워 내려받기</button>
          </div>
        </Modal>
      )}
    </>
  );
}
