// 저장한 검토 이력 → 공유용 ‘수출 준비 서류 목록’ PDF(2026-12-09 5차).
//   혜윰이 제조사·공급처·수입자에게 보내는 제품별 목록이다. 대시보드의 준비 상태 관리(체크·진행 수·증빙)는 화면에만 둔다.
//   - 데이터: 출력 직전 다시 읽은 저장 스냅샷만 사용한다. 현재 제품·규칙으로 다시 판정하지 않는다.
//   - 본문 ‘준비할 서류 | 담당자 | 준비 시점’: 저장 당시 ‘필수’ 항목을 준비 완료 여부와 관계없이 한 번씩.
//     SFA처럼 하위 자료가 있는 묶음은 묶음명을 소제목으로, 요청할 자료를 한 줄씩. 서류 제출과 성격이 다른 일은 묶음 안 ‘확인할 업무’로.
//     싱가포르·프랑스 ‘기본 선적서류’ 앞 그룹은 서류와 담당자를 나란히, 나머지 그룹은 준비 시점을 포함한 세 열로 표시한다.
//   - ‘적용 여부 확인 필요’: 판정 대기·추가 조사 항목과, 봉지별 판정이 다른 행의 아직 확인할 대상(확정된 대상의 서류는 본문). 해당 없음은 싣지 않는다.
//   - 공식 규칙 표시와 ‘시연 예시’ 안내는 체크리스트 화면과 같은 기준(official_note).
//   - 빼는 것: 완료·미완료, 체크 칸, 진행 수(2/5), 증빙 파일명, 판단 근거·출처·질문. 담당자·준비 시점은 저장된 값만, 없으면 ‘—’.
//   - 종이: A4 세로. 규제 탭 글꼴·색·구분선. 넘치면 글씨를 줄이지 않고 다음 쪽에서 열 제목을 반복한다.
//   - 인쇄는 이력 창(dialog) 안의 보이지 않는 틀(iframe)에 문서를 넣고 그 틀만 인쇄한다. 저장 요청은 보내지 않는다.
import { local_date, normalize_result_title, title_of } from "./result_title";
import { snapshot_rule_checked_on } from "./snapshot_rule_dates";
import { format_sg_code } from "./sg_hs_view";
import { official_labels, official_note, type ChecklistRow } from "./checklist";
import { comp_owner_list } from "./eu_composite";
import { parse_snapshot, type ReviewSnapshot, type SnapshotDocument, type SnapshotRow } from "./review_snapshot";
import type { ResultSummary, ReviewStore } from "./storage";
import { countries } from "@/lib/workspace_navigation";

export const print_label = "수출 준비 체크리스트";
const none = "—";

const esc = (value: unknown) => String(value ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);
const shown = (value?: string | null) => value?.trim() ? value.trim() : none;
// 이력 상세와 같은 기기 현지 시각을 쓴다. 재출력해도 저장 시각은 같다.
function saved_datetime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const time = [date.getHours(), date.getMinutes(), date.getSeconds()].map((part) => String(part).padStart(2, "0")).join(":");
  return `${local_date(date)} ${time}`;
}
const country_name = (code: string) => countries.find((item) => item.code === code)?.name ?? code;

// ── 목록 만들기(순수 함수) ──

export type ExportLine = { key: string; name: string; owner: string; timing: string };
export type ExportItem =
  | { kind: "line"; row: string; line: ExportLine; official?: string }
  | { kind: "bundle"; row: string; name: string; official?: string; docs: ExportLine[]; tasks: ExportLine[]; timing_note?: string; split_note?: string };
export type ExportCheck = { key: string; name: string; owner: string; why?: string; official?: string };
export type ExportList = { sections: { title: string; items: ExportItem[] }[]; checks: ExportCheck[]; official_note: string; official_labels: string[] };

// 하위 자료 중 ‘확인할 업무’(서류를 내는 일이 아니라 사실·등록·검사 준비를 확인하는 일).
//   저장된 kind가 있으면 그대로(prep = 확인할 업무, submit = 서류). 그 밖의 kind 없는 자료(SFA 평가 자료 등)는 서류다.
//   kind가 없는 프랑스 COMP(eu_comp) 자료는 저장 당시 항목으로 나눈다. 서류 ID가 있으면 ID로(현재 ID와 옛 ID 모두), 없거나 모르는 ID면 저장된 서류명으로.
//     확인할 업무: 승인 시설·원산국 확인(comp_origin), 잔류물질 관리계획 등재 확인(comp_residue), TSE 요건 확인(comp_tse),
//       국경검사 대비(옛 comp_bcp, 현재 comp_bcp_{입국지}).
//     준비할 서류: COMP 증명서(comp_certificate), 사적증명서(private_attestation), TRANSIT-COMP(transit_comp),
//       CHED-P 사전통지(comp_chedp_{입국지}), 경유 국경검사·CHED-P 사전 제출(transit_bcp_{입국지}).
//   서류 ID가 없던 이력(준비 체크 기능 전, 2026-12-07 이전)에도 같은 서류명이 저장돼 있다.
const comp_task_id = /^comp_(origin|residue|tse|bcp)(_|$)/;
const comp_doc_id = /^(comp_certificate|private_attestation|transit_comp|comp_chedp|transit_bcp)(_|$)/;
const comp_task_name = /^(가공 동물성 원료가 EU 승인 시설|생산국의 EU 승인 잔류물질 관리계획|반추동물 뼈 유래 젤라틴·콜라겐의 TSE 요건|EU 국경검사소\(BCP\) 검사 대비)/;
export function is_task(doc: Pick<SnapshotDocument, "id" | "kind" | "name">, row_id = "eu_comp") {
  if (doc.kind) return doc.kind === "prep";
  if (row_id !== "eu_comp") return false;
  if (doc.id && comp_task_id.test(doc.id)) return true;
  if (doc.id && comp_doc_id.test(doc.id)) return false;
  return comp_task_name.test(doc.name);
}

const wait_why: Record<NonNullable<ChecklistRow["wait_kind"]>, string> = {
  info: "제품 정보 확인 필요",
  official: "현지 수입자·당국 확인 필요",
  research: "추가 조사 필요",
  conflict: "제품 정보 불일치 확인 필요",
};
// 공유용 문서의 그룹 제목(2026-12-09). 대시보드 그룹 ‘추가 확인’은 확정된 품목별 서류를 담아 받는 사람이 ‘확인이 필요한 항목’으로
// 읽지 않도록 PDF에서만 바꿔 부른다. 저장된 이력의 그룹 제목과 화면 문구는 그대로다. 미확정 항목은 아래 ‘적용 여부 확인 필요’.
export const print_group_titles: Record<string, string> = { "추가 확인": "품목별 준비 사항" };
// 저장된 공식 여부(row.official)와 배지명(행 → 이력의 official_label → 화면 OfficialTag 기본값 순).
const official_of = (row: SnapshotRow, label: string | null) => row.official ? (row.official_label ?? label ?? "SFA 공식 규칙") : undefined;

export function export_list(snapshot: ReviewSnapshot): ExportList {
  const checks: ExportCheck[] = [];
  const sections = snapshot.groups.map((group) => {
    const items: ExportItem[] = [];
    for (const row of group.rows) {
      const units = row.units ?? [];
      const confirmed = units.filter((unit) => unit.status === "필수");
      const pending = units.filter((unit) => unit.status === "판정 대기");
      const required = row.status === "필수" || confirmed.length > 0;
      const official = official_of(row, snapshot.official_label);
      const owner = row.id === "eu_comp" ? comp_owner_list(shown(row.owner)) : shown(row.owner);
      if (required) {
        if (row.documents?.length) {
          const lines = row.documents.map((doc, index) => ({
            doc, line: { key: `${row.id}:${doc.id ?? index}`, name: doc.name, owner: shown(doc.owner), timing: shown(doc.timing) },
          }));
          const group_timing = row.timing?.trim();
          const french_comp = snapshot.country.code.toLowerCase() === "fr" && row.id === "eu_comp";
          items.push({
            kind: "bundle", row: row.id, name: row.name, official,
            docs: lines.filter(({ doc }) => !is_task(doc, row.id)).map(({ line }) => line),
            tasks: lines.filter(({ doc }) => is_task(doc, row.id)).map(({ line }) => line),
            // 프랑스 COMP는 증명서 묶음 자체에 저장한 기한을 하위 자료의 시점과 별개로 안내한다.
            ...(group_timing && group_timing !== none && (french_comp || row.documents.some((doc) => !doc.timing?.trim()))
              ? { timing_note: group_timing } : {}),
            ...(confirmed.length && pending.length ? {
              split_note: `확정 · ${confirmed.map((unit) => unit.name).join(", ")} / 아직 확인할 대상 · ${pending.map((unit) => unit.name).join(", ")}(아래 ‘적용 여부 확인 필요’)`,
            } : {}),
          });
        } else items.push({ kind: "line", row: row.id, official, line: { key: row.id, name: row.name, owner, timing: shown(row.timing) } });
        // 한 제품 안에서 봉지별 판정이 다르면 확정되지 않은 대상만 확인 목록으로(확정된 대상의 서류는 위 본문)
        for (const unit of pending) checks.push({ key: `${row.id}|${unit.name}`, name: `${row.name} · ${unit.name}`, owner, why: "적용 대상 확인 필요", ...(official ? { official } : {}) });
      } else if (row.status === "판정 대기") {
        // 판정은 대기 그대로. 저장된 공식 여부·배지명이 있으면 본문과 같은 공식 배지를 붙인다(시연 항목은 배지 없음).
        checks.push({ key: row.id, name: row.name, owner, ...(row.wait_kind ? { why: wait_why[row.wait_kind] } : {}), ...(official ? { official } : {}) });
      }
      // 해당 없음은 싣지 않는다
    }
    return { title: print_group_titles[group.title] ?? group.title, items };
  }).filter((section) => section.items.length);
  const rows = snapshot.groups.flatMap((group) => group.rows);
  return { sections, checks, official_note: official_note(rows, snapshot.official_label), official_labels: official_labels(rows, snapshot.official_label) };
}

// ── 인쇄 문서 ──

const tag = (label?: string) => label ? ` <span class="official">${esc(label)}</span>` : "";
const line_row = (line: ExportLine, attr: string, cls = "", official?: string) =>
  `<tr ${attr}="${esc(line.key)}"${cls ? ` class="${cls}"` : ""}><th scope="row">${esc(line.name)}${tag(official)}</th><td>${esc(line.owner)}</td><td>${esc(line.timing)}</td></tr>`;
function item_html(item: ExportItem) {
  if (item.kind === "line") return `<tbody class="single">${line_row(item.line, "data-export-row", "", item.official)}</tbody>`;
  const notes = [item.timing_note && `묶음 준비 시점 · ${esc(item.timing_note)}`, item.split_note && esc(item.split_note)].filter(Boolean);
  return `<tbody class="bundle" data-export-bundle="${esc(item.row)}">
<tr class="bundle_head"><th colspan="3" scope="rowgroup"><b>${esc(item.name)}</b>${tag(item.official)}${notes.map((note) => `<small>${note}</small>`).join("")}</th></tr>
${item.docs.map((line) => line_row(line, "data-export-doc", "sub")).join("\n")}
${item.tasks.length ? `<tr class="task_head"><th colspan="3" scope="rowgroup">확인할 업무<small>서류 제출이 아니라 사실·등록·검사 준비를 확인하는 일</small></th></tr>
${item.tasks.map((line) => line_row(line, "data-export-task", "sub")).join("\n")}` : ""}
</tbody>`;
}

// 품목별 준비 사항은 서류명·공식 배지와 담당자를 두 열로 표시한다.
//   싱가포르 준비 시점은 묶음 안 하위 자료에 저장된 값만 쓴다(list_timing):
//     - 모든 하위 자료에 같은 값이 기록돼 있으면 묶음 제목 아래 ‘준비 시점: …’ 한 번.
//     - 값이 다르거나 일부만 기록돼 있으면 기록된 자료의 담당자 아래에 그 자료의 값. 빈 값은 비워 두고 다른 자료 값으로 채우지 않는다.
//     - 단독 행은 기록돼 있으면 담당자 아래에. 프랑스에서는 COMP 묶음에 저장된 시점만 제목 아래 한 번 표시한다.
const recorded = (timing: string) => timing !== none ? timing : "";
export function list_timing(lines: ExportLine[]) {
  const values = lines.map((line) => recorded(line.timing));
  const shared = values.length > 0 && values.every((value) => value && value === values[0]) ? values[0] : "";
  return { shared, each: shared ? lines.map(() => "") : values };
}
const list_line = (line: ExportLine, attr: string, official?: string, timing = "") =>
  `<li ${attr}="${esc(line.key)}"><span class="name">${esc(line.name)}${tag(official)}</span><span class="owner">${attr === "data-export-row" ? "담당자: " : ""}${esc(line.owner)}</span>${timing ? `<span class="timing" data-export-timing>준비 시점: ${esc(timing)}</span>` : ""}</li>`;
function list_item_html(item: ExportItem, show_doc_timing: boolean) {
  if (item.kind === "line") return `<ul class="lines single">${list_line(item.line, "data-export-row", item.official, show_doc_timing ? recorded(item.line.timing) : "")}</ul>`;
  const { shared, each } = show_doc_timing
    ? list_timing([...item.docs, ...item.tasks])
    : { shared: item.row === "eu_comp" ? item.timing_note : undefined, each: [] };
  const line_head = (label: string) => `<li class="column_names"><span>${label}</span><span>담당자</span></li>`;
  const docs = item.docs.map((line, index) => list_line(line, "data-export-doc", undefined, each[index]));
  const tasks = item.tasks.map((line, index) => list_line(line, "data-export-task", undefined, each[item.docs.length + index]));
  return `<div class="bundle" data-export-bundle="${esc(item.row)}">
<p class="bundle_head"><b>${esc(item.name)}</b>${tag(item.official)}${item.split_note ? `<small>${esc(item.split_note)}</small>` : ""}</p>
${shared ? `<p class="bundle_timing" data-export-bundle-timing>준비 시점: ${esc(shared)}</p>\n` : ""}${docs.length ? `<ul class="lines">${line_head("준비할 자료")}${docs.join("\n")}</ul>` : ""}
${tasks.length ? `<ul class="lines"><li class="column_names"><p class="task_head">확인할 업무<small>서류 제출이 아니라 사실·등록·검사 준비를 확인하는 일</small></p><span>담당자</span></li>${tasks.join("\n")}</ul>` : ""}
</div>`;
}
// ‘기본 선적서류’를 기준으로 나눈다(위 = 목록, 아래 = 3열 표). 싱가포르·프랑스 모두, 그 그룹이 없는 이력은 모두 표.
export const table_start_title = "기본 선적서류";
const list_countries = new Set(["fr", "sg"]);
export function split_sections(country: string, sections: ExportList["sections"]) {
  const at = list_countries.has(country.toLowerCase()) ? sections.findIndex((section) => section.title === table_start_title) : -1;
  return at > 0 ? { upper: sections.slice(0, at), table: sections.slice(at) } : { upper: [], table: sections };
}

const brand_logo = `<img class="brand_logo" data-print-logo src="/images/eyum_print_logo.png" alt="E:YUM" onerror="this.remove()">`;
const print_font = `"Pretendard", "Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans KR", system-ui, sans-serif`;
const print_css = `
@page {
  size: A4 portrait; margin: 9mm 0 15mm;
  @bottom-left {
    content: "E:YUM  ·  식품 규제"; width: 50%; border-top: .5pt solid #cfdcd5;
    margin: 3mm 0 4mm 17mm; vertical-align: middle; font: 8pt ${print_font}; color: #576d61;
  }
  @bottom-right {
    content: counter(page, decimal-leading-zero) " / " counter(pages, decimal-leading-zero);
    width: 50%; margin: 3mm 17mm 4mm 0; border-top: .5pt solid #cfdcd5;
    vertical-align: middle; text-align: right; font: 8.5pt ${print_font}; color: #263c31;
  }
}
@page :first { margin-top: 0; }
* { box-sizing: border-box; }
.page_frame { padding: 0 17mm; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0; color: #18242a; font-family: ${print_font}; font-size: 9.5pt; line-height: 1.32; word-break: keep-all; overflow-wrap: anywhere; }
.meta { break-inside: avoid; }
.meta::before { content: ""; display: block; margin: 0 -17mm; height: 2.1mm; background: linear-gradient(90deg, #73b399, #a0d6c0 62%, #d9ebac); }
.running { display: flex; align-items: center; justify-content: space-between; padding: 6.6mm 0 2.8mm; border-bottom: .6pt solid #d3dfd7; font-size: 8pt; font-weight: 600; }
.running span { color: #50655b; font-weight: 450; }
h1 { margin: 9.5mm 0 4.6mm; font-size: 25pt; font-weight: 420; letter-spacing: normal; line-height: 1.13; }
.brand_logo { display: block; width: 44.2mm; height: 11.3mm; object-fit: contain; }
.history { margin: 2.6mm 0 5.7mm; color: #263931; font-size: 13pt; }
.history b { font-weight: 550; }
.facts { display: grid; grid-template-columns: 30.5% 38.5% 31%; margin: 0; border: .6pt solid #ccdcd2; border-radius: 1.8mm; }
.facts div { min-width: 0; display: grid; grid-template-rows: auto 1fr; }
.facts dt, .facts dd { margin: 0; padding: 3mm 3mm; }
.facts dt { background: #e9f5ee; color: #21684f; font-size: 9pt; font-weight: 550; }
.facts div:first-child dt { border-top-left-radius: 1.8mm; }
.facts div:last-child dt { border-top-right-radius: 1.8mm; }
.facts dd { font-size: 9.1pt; }
.sheet { counter-reset: section; }
.note { margin: 1.5mm 0 0; font-size: 8.4pt; color: #52645b; }
.hs_candidates { margin: 3mm 0; }
.hs_candidates h2 { margin: 0; padding: 1mm 2.2mm; background: #e9f5ee; color: #21684f; font-size: 10pt; break-after: avoid; }
.hs_candidates ul { margin: 0; padding: 0; list-style: none; }
.hs_candidates li { display: grid; grid-template-columns: 25mm 1fr; gap: 2mm; padding: 1mm 2.2mm; border-bottom: .5pt solid #d5e0d9; break-inside: avoid; }
.group_title { display: flex; align-items: baseline; gap: 2mm; margin: 3.4mm 0 1.6mm; font-size: 14pt; line-height: 1.15; font-weight: 550; break-after: avoid; counter-increment: section; }
.group_title::before { content: counter(section, decimal-leading-zero); background: #367e60; color: white; min-width: 6mm; border-radius: 1.6mm; padding: .3mm 1mm; text-align: center; font: 600 8.6pt/1.15 ${print_font}; }
.official { display: inline-block; margin-left: 1.4mm; padding: .12mm 1.4mm; border-radius: 3mm; color: #17553d; background: #d7ebdc; font-size: 8.1pt; font-weight: 600; white-space: nowrap; }
.upper .bundle_head { margin: 0; padding: 1.4mm 2.2mm; background: #e9f5ee; border-radius: 1.8mm; font-size: 10pt; break-after: avoid; }
.upper .bundle_head:has(+ .bundle_timing) { padding-bottom: 0; border-radius: 1.8mm 1.8mm 0 0; }
.upper .bundle_timing { margin: 0; padding: .7mm 2.2mm 1.2mm; background: #e9f5ee; border-radius: 0 0 1.8mm 1.8mm; color: #395649; font-size: 8.8pt; break-after: avoid; }
.bundle_head small { display: block; margin-top: .4mm; font-size: 8.6pt; font-weight: 400; }
.task_head { color: #205c45; font-weight: 650; break-after: avoid; }
.upper .task_head { margin: 0; font-size: 9.5pt; }
.task_head small { margin-left: 1.5mm; font-size: 8.5pt; color: #516258; font-weight: 400; }
.upper .lines { margin: .8mm 0 0; padding: 0; list-style: none; }
.upper .lines li { display: grid; grid-template-columns: 2.4fr 1.15fr; gap: 0 3mm; padding: .75mm 2.2mm; border: .5pt solid #d5e0d9; border-top: 0; break-inside: avoid; }
.upper .lines li:nth-child(odd):where(:not(.column_names)) { background: #f5f8f6; }
.upper .lines li:first-child { border-top: .5pt solid #d5e0d9; border-radius: 1.6mm 1.6mm 0 0; }
.upper .lines li:last-child { border-radius: 0 0 1.6mm 1.6mm; }
.upper .lines .column_names { color: #21684f; background: #e9f5ee; font-size: 8.6pt; font-weight: 600; break-after: avoid; }
.upper .name { font-size: 9.5pt; font-weight: 480; }
.upper .owner, .upper .timing { font-size: 9pt; color: #41544a; }
.upper .timing { grid-column: 2; }
table { width: 100%; border-collapse: separate; border-spacing: 0; table-layout: fixed; }
col.owner { width: 27%; } col.timing { width: 19%; }
thead { display: table-header-group; }
tr { break-inside: avoid; }
th, td { padding: .8mm 2.2mm; border-bottom: .5pt solid #d5e0d9; text-align: left; vertical-align: top; }
tr > :first-child { border-left: .5pt solid #d5e0d9; }
tr > :last-child { border-right: .5pt solid #d5e0d9; }
thead th { border-top: .5pt solid #d5e0d9; color: #21684f; background: #e9f5ee; font-size: 8.6pt; font-weight: 600; }
thead th:first-child { border-top-left-radius: 1.6mm; }
thead th:last-child { border-top-right-radius: 1.6mm; }
tbody:last-child tr:last-child > :first-child { border-bottom-left-radius: 1.6mm; }
tbody:last-child tr:last-child > :last-child { border-bottom-right-radius: 1.6mm; }
tbody.single:nth-of-type(even) tr, tr.sub:nth-child(odd) { background: #f5f8f6; }
tbody th { font-size: 9.6pt; font-weight: 480; }
tbody td { font-size: 9.2pt; color: #394e43; }
.bundle_head, .task_head { break-after: avoid; }
.bundle_head th { background: #f0f7f2; }
.timing_note { margin: .8mm 0 0; font-size: 8.5pt; text-align: right; color: #52645b; break-before: avoid; }
.checks p { margin: 0 0 .7mm; font-size: 8.5pt; color: #53615a; break-after: avoid; }
.checks ul { margin: 0; padding: 0; list-style: none; }
.checks li { padding: .65mm 1mm; border-bottom: .5pt solid #d5e0d9; font-size: 9.3pt; break-inside: avoid; }
.checks li::before { content: "· "; color: #8a5312; }
.checks small { color: #52645b; font-size: 8.7pt; }
/* 서류와 확인 업무를 함께 담는 묶음은 긴 서류명에 더 많은 폭을 배정한다. */
.page_frame:has([data-export-task]) .meta h1 { margin-block: 6.4mm 4.2mm; }
.page_frame:has([data-export-task]) .history { margin-bottom: 5.2mm; font-size: 12pt; }
.page_frame:has([data-export-task]) .facts :is(dt, dd) { padding-block: 2mm; }
.sheet:has([data-export-task]) { margin-inline: -3mm; line-height: 1.25; }
.sheet:has([data-export-task]) .upper .lines li { grid-template-columns: 2.22fr 1fr; padding-block: .45mm; }
.sheet:has([data-export-task]) .group_title { margin-block: 2.4mm 1mm; }
.sheet:has([data-export-task]) th, .sheet:has([data-export-task]) td { padding-block: .52mm; }

`;

// 저장 이력의 국가명으로 문서 제목을 만든다.
//   머리말과 PDF 기본 파일 이름은 같은 문서명(print_label)을 쓴다.
const print_country = (summary: Pick<ResultSummary, "country">, snapshot?: Pick<ReviewSnapshot, "country">) =>
  snapshot?.country?.name?.trim() || country_name(summary.country);
export const print_heading = (summary: Pick<ResultSummary, "country">, snapshot?: Pick<ReviewSnapshot, "country">) =>
  `${print_country(summary, snapshot)} ${print_label}`;

// 인쇄 문서(순수 함수, 시험 가능). font.css: 규제 탭의 Pretendard 글꼴 선언(@font-face), base_href: 글꼴 주소 기준(화면 페이지 주소).
export function history_print_html(summary: ResultSummary, snapshot: ReviewSnapshot, font: { css?: string; base_href?: string } = {}) {
  const list = export_list(snapshot);
  const candidates = snapshot.hs_notes?.length ? `<section class="hs_candidates" data-print-hs-candidates>
<h2>검토 중인 후보</h2>
<ul>${snapshot.hs_notes.map(({ code, name }) => `<li><strong>${esc(format_sg_code(code))}</strong>${name ? `<span>${esc(name)}</span>` : ""}</li>`).join("")}</ul>
</section>` : "";
  const { upper, table } = split_sections(snapshot.country.code, list.sections);
  const upper_html = upper.map((section) => `<section class="upper" data-export-upper>
<h2 class="group_title">${esc(section.title)}</h2>
${section.items.map((item) => list_item_html(item, snapshot.country.code.toLowerCase() === "sg")).join("\n")}
</section>`).join("\n");
  const body = table.map((section) => `<section class="table_section">
<h2 class="group_title">${esc(section.title)}</h2>
<table data-export-table>
<colgroup><col><col class="owner"><col class="timing"></colgroup>
<thead><tr><th scope="col">준비할 서류</th><th scope="col">담당자</th><th scope="col">준비 시점</th></tr></thead>
${section.items.map(item_html).join("\n")}
</table></section>`).join("\n");
  // 표의 ‘준비 시점’ 열에 ‘—’(저장된 값 없음)가 한 줄이라도 있으면 표 바로 아래에 뜻을 한 번만 적는다(문서 전체 1회).
  //   프랑스 위쪽 목록에는 준비 시점 열이 없으므로 세지 않는다.
  const missing_timing = table.some((section) => section.items.some((item) =>
    item.kind === "line" ? item.line.timing === none : [...item.docs, ...item.tasks].some((line) => line.timing === none)));
  const timing_note = missing_timing ? `<p class="timing_note" data-print-timing-note>${none} 개별 준비 시점 미기록</p>` : "";
  const checks = list.checks.length ? `<section class="checks" data-export-checks>
<h2 class="group_title">적용 여부 확인 필요</h2>
<p>아직 적용 여부가 정해지지 않아 위 목록에 넣지 않았습니다. 확인 결과에 따라 준비할 서류가 늘 수 있습니다.</p>
<ul>${list.checks.map((check) => `<li data-export-check="${esc(check.key)}">${esc(check.name)}${tag(check.official)} <small>· 확인 · ${esc(check.owner)}${check.why ? ` · ${esc(check.why)}` : ""}</small></li>`).join("")}</ul>
</section>` : "";
  return `<!DOCTYPE html>
<html lang="ko"><head><meta charset="utf-8">${font.base_href ? `<base href="${esc(font.base_href)}">` : ""}<title>${esc(print_file_base(summary))}</title>
${font.css ? `<style>${font.css.replace(/<\/style/gi, "<\\/style")}</style>` : ""}
<style>${print_css}</style></head>
<body data-print-kind="export_list">
<div class="page_frame" data-print-frame>
<header class="meta" data-print-meta>
  <div class="running">E:YUM / HYEYUM<span>식품 규제 · ${esc(print_country(summary, snapshot))}</span></div>
  <h1 data-print-title>${esc(print_heading(summary, snapshot))}</h1>
  ${brand_logo}
  <p class="history"><b data-print-product>${esc(summary.product_name)}</b> · <span data-print-history-title>${esc(title_of(summary))}</span></p>
  <dl class="facts">
    <div><dt>검토 제품</dt><dd>${esc(summary.product_name)}</dd></div>
    <div><dt>저장 일시</dt><dd data-print-date>${esc(saved_datetime(summary.saved_at))}</dd></div>
    <div><dt>규칙 확인일(저장 당시)</dt><dd data-print-rule-date>${esc(snapshot_rule_checked_on(snapshot))}</dd></div>
  </dl>
</header>
<div class="sheet" data-print-sheet>
<p class="note" data-print-official>${esc(list.official_note)}</p>
${candidates}
${upper_html}
${body}
${timing_note}
${checks}
</div>
</div>
</body></html>`;
}

// ‘PDF로 저장’의 기본 파일 이름(탭 제목). 파일 이름에 못 쓰는 글자는 공백으로 바꾼다.
export function print_file_base(summary: ResultSummary) {
  const title = title_of(summary);
  const stamp = saved_datetime(summary.saved_at).replace(/:/g, "");
  const parts = [print_label, stamp, title];
  if (summary.title && title !== title_of({ ...summary, title: null })) {
    parts.push(summary.product_name, country_name(summary.country));
  }
  const name = normalize_result_title(parts.join(" - ").replace(/[\\/:*?"<>|]+/g, " "));
  // 확장자를 포함해 255바이트 안에 들도록 하되 한글·이모지를 중간에서 자르지 않는다.
  const encoder = new TextEncoder();
  let bytes = 0;
  let base = "";
  for (const char of name) {
    bytes += encoder.encode(char).length;
    if (bytes > 251) break;
    base += char;
  }
  return base.replace(/[. ]+$/g, "");
}

// 규제 탭 글꼴: 페이지의 @font-face 선언(Pretendard 포함, 같은 출처 시트만 읽는다). 글꼴 이름은 인쇄 CSS에 고정.
function page_font(doc: Document) {
  const css = [...doc.styleSheets].flatMap((sheet) => {
    try { return [...sheet.cssRules].filter((rule) => rule.cssText.startsWith("@font-face")).map((rule) => rule.cssText); }
    catch { return []; }
  }).join("\n");
  return { css, base_href: doc.baseURI };
}

export const history_print_frame_id = "regulation_history_print_frame";

// 상세를 연 뒤 권한이 회수되거나 이력이 지워질 수 있다. 조회 실패 시 화면에 남은 내용으로 출력하지 않는다.
export async function get_history_print_source(store: Pick<ReviewStore, "get_result">, id: string) {
  const saved = await store.get_result(id);
  if (!saved) return null;
  const snapshot = parse_snapshot(saved.snapshot);
  if (saved.id !== id || !snapshot) throw new Error("invalid_print_source");
  return { summary: saved, snapshot };
}
// 인쇄 창 열기. host: 틀을 넣을 곳(모달 이력 창 밖은 비활성이라 창 안).
// 인쇄가 끝나거나 인쇄 창이 없는 환경이면 탭 제목을 되돌리고 틀을 지운다. 실패하면 틀을 지우고 오류를 다시 던진다. 저장 요청은 보내지 않는다.
export async function open_history_print(summary: ResultSummary, snapshot: ReviewSnapshot, host: HTMLElement | null = null, still_open = () => true) {
  document.getElementById(history_print_frame_id)?.remove();
  const frame = document.createElement("iframe");
  frame.id = history_print_frame_id;
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  // display:none이면 인쇄되지 않는 브라우저가 있어 크기 0으로 화면 밖에 둔다
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden;";
  frame.srcdoc = history_print_html(summary, snapshot, page_font(document));
  const old_title = document.title;
  try {
    await new Promise<void>((resolve, reject) => {
      frame.addEventListener("load", () => resolve(), { once: true });
      frame.addEventListener("error", () => reject(new Error("인쇄 문서 로드 실패")), { once: true });
      (host ?? document.body).appendChild(frame);
    });
    const view = frame.contentWindow;
    if (!view) throw new Error("인쇄 창을 열 수 없음");
    // Pretendard(본문·반굵게·굵게)를 불러온 뒤 인쇄(늦게 오면 대체 글꼴로 찍히는 것을 막는다). 글꼴을 못 불러와도 인쇄는 한다.
    await Promise.all([400, 500, 600, 700].map((weight) => view.document.fonts?.load(`${weight} 10pt Pretendard`, "가나다").catch(() => [])));
    await view.document.fonts?.ready;
    if (!still_open()) { frame.remove(); return; }
    document.title = print_file_base(summary);
    view.focus();
    view.print();
    window.setTimeout(() => frame.remove(), 1000);
  } catch (error) {
    frame.remove();
    throw error;
  } finally {
    document.title = old_title;
  }
}
