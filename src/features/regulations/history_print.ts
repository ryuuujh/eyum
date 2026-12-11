// 저장한 검토 이력 → 공유용 ‘수출 준비 서류 목록’ PDF(2026-12-09 5차).
//   혜윰이 제조사·공급처·수입자에게 보내는 제품별 목록이다. 대시보드의 준비 상태 관리(체크·진행 수·증빙)는 화면에만 둔다.
//   - 데이터: 이력에 저장된 스냅샷만(다시 판정·조회하지 않는다). 화면 필터·행 펼침과 무관하게 같은 이력이면 같은 목록.
//   - 본문 ‘준비할 서류 | 담당자 | 준비 시점’: 저장 당시 ‘필수’ 항목을 준비 완료 여부와 관계없이 한 번씩.
//     SFA처럼 하위 자료가 있는 묶음은 묶음명을 소제목으로, 요청할 자료를 한 줄씩. 서류 제출과 성격이 다른 일은 묶음 안 ‘확인할 업무’로.
//     싱가포르·프랑스(2026-12-10) ‘기본 선적서류’ 앞 그룹은 전체 너비 목록(서류명 + 아래 ‘담당자: …’, 하위 자료 준비 시점은 list_timing), 표와 열 제목은 ‘기본 선적서류’부터.
//   - ‘적용 여부 확인 필요’: 판정 대기·추가 조사 항목과, 봉지별 판정이 다른 행의 아직 확인할 대상(확정된 대상의 서류는 본문). 해당 없음은 싣지 않는다.
//   - 공식 규칙 표시와 ‘시연 예시’ 안내는 체크리스트 화면과 같은 기준(official_note).
//   - 빼는 것: 완료·미완료, 체크 칸, 진행 수(2/5), 증빙 파일명, 판단 근거·출처·질문. 담당자·준비 시점은 저장된 값만, 없으면 ‘—’.
//   - 종이: A4 세로. 규제 탭 글꼴·색·구분선. 넘치면 글씨를 줄이지 않고 다음 쪽에서 열 제목을 반복한다.
//   - 인쇄는 이력 창(dialog) 안의 보이지 않는 틀(iframe)에 문서를 넣고 그 틀만 인쇄한다. 저장 요청은 보내지 않는다.
import { local_date, normalize_result_title, title_of } from "./result_title";
import { snapshot_rule_checked_on } from "./snapshot_rule_dates";
import { official_labels, official_note, type ChecklistRow } from "./checklist";
import { comp_owner_list } from "./eu_composite";
import type { ReviewSnapshot, SnapshotDocument, SnapshotRow } from "./review_snapshot";
import type { ResultSummary } from "./storage";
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

// 위쪽 구역(프랑스 2026-12-10, 싱가포르 2026-12-10 보완): ‘기본 선적서류’ 앞 그룹(품목별 준비 사항)은 카드 전체 너비 목록.
//   서류명(굵게, 공식 배지)을 첫 줄에, 바로 아래 ‘담당자: …’를 작게 표시한다.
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
  `<li ${attr}="${esc(line.key)}"><span class="name">${esc(line.name)}${tag(official)}</span><span class="owner">담당자: ${esc(line.owner)}</span>${timing ? `<span class="timing" data-export-timing>준비 시점: ${esc(timing)}</span>` : ""}</li>`;
function list_item_html(item: ExportItem, show_doc_timing: boolean) {
  if (item.kind === "line") return `<ul class="lines single">${list_line(item.line, "data-export-row", item.official, show_doc_timing ? recorded(item.line.timing) : "")}</ul>`;
  const { shared, each } = show_doc_timing
    ? list_timing([...item.docs, ...item.tasks])
    : { shared: item.row === "eu_comp" ? item.timing_note : undefined, each: [] };
  const docs = item.docs.map((line, index) => list_line(line, "data-export-doc", undefined, each[index]));
  const tasks = item.tasks.map((line, index) => list_line(line, "data-export-task", undefined, each[item.docs.length + index]));
  return `<div class="bundle" data-export-bundle="${esc(item.row)}">
<p class="bundle_head"><b>${esc(item.name)}</b>${tag(item.official)}${item.split_note ? `<small>${esc(item.split_note)}</small>` : ""}</p>
${shared ? `<p class="bundle_timing" data-export-bundle-timing>준비 시점: ${esc(shared)}</p>\n` : ""}${docs.length ? `<ul class="lines">${docs.join("\n")}</ul>` : ""}
${tasks.length ? `<p class="task_head">확인할 업무<small>서류 제출이 아니라 사실·등록·검사 준비를 확인하는 일</small></p>
<ul class="lines">${tasks.join("\n")}</ul>` : ""}
</div>`;
}
// ‘기본 선적서류’를 기준으로 나눈다(위 = 목록, 아래 = 3열 표). 싱가포르·프랑스 모두, 그 그룹이 없는 이력은 모두 표.
export const table_start_title = "기본 선적서류";
const list_countries = new Set(["fr", "sg"]);
export function split_sections(country: string, sections: ExportList["sections"]) {
  const at = list_countries.has(country.toLowerCase()) ? sections.findIndex((section) => section.title === table_start_title) : -1;
  return at > 0 ? { upper: sections.slice(0, at), table: sections.slice(at) } : { upper: [], table: sections };
}

// 로고(2026-12-10 꼬리말): 대시보드 왼쪽 위 ‘E:YUM by Hyeyum’(dashboard_frame.tsx의 brand_mark SVG + 워드마크, globals.css의
//   .wordmark·.brand_mark·.wordmark_byline 크기·색·자간)를 같은 비율로 줄인 크기(두 줄로 놓으면 폭 18mm가 되는 기준 8.79pt)로
//   ‘마크 + E:YUM by Hyeyum’ 한 줄. E:YUM 진녹색 굵게, by Hyeyum 회색 보통, 같은 기준선.
//   모든 쪽 오른쪽 아래 고정 꼬리말: @page 아래 여백 13mm, 로고는 position: fixed; bottom: 0으로 쪽마다 같은 자리
//   (오른쪽 끝 = 본문 카드 오른쪽 끝, 상자 아래 끝 = 종이 아래에서 13mm)에 한 번 찍힌다(Chrome 인쇄는 fixed를 쪽마다 반복).
//   꼬리말 자리(로고 높이 + 4.5mm)는 머리말·카드를 감싼 .page_frame의 아래 안쪽 여백으로 두고 box-decoration-break: clone으로 쪽마다
//   되풀이해 먼저 비워 두므로, 서류 목록이 그 자리에 닿으면 다음 쪽으로 이어진다(표 열 제목은 thead로 반복).
//   (로고를 종이 여백 안으로 내리면 bottom 음수든 transform이든 Chrome이 넘친 로고를 다음 쪽에 찍어 로고만 있는 쪽이 생긴다.)
//   스크립트·외부 요청 없음.
export const brand_logo_name = "E:YUM";
export const brand_logo_byline = "by Hyeyum";
const logo_base_pt = 8.79;
const logo_height_mm = 1.875 * logo_base_pt * 25.4 / 72;
const footer_gap_mm = 4.5;
export const footer_mm = { bottom_from_paper: 13, gap: footer_gap_mm, logo_height: Number(logo_height_mm.toFixed(2)), space: Number((logo_height_mm + footer_gap_mm).toFixed(2)) };
const brand_logo = `<div class="brand_logo" data-print-logo role="img" aria-label="${brand_logo_name} ${brand_logo_byline}">`
  + `<svg class="brand_mark" viewBox="0 0 32 32" aria-hidden="true">`
  + `<rect width="32" height="32" rx="10" fill="#185b48" />`
  + `<path d="M8 9h4v6h8v4h-8v5H8z M20 16h4v8h-4z" fill="white" />`
  + `<path d="M16 13c0-5 3.4-7 8.5-7-.5 4.7-3.3 7.5-8.5 7Z" fill="#b9efd7" />`
  + `</svg><span class="wordmark_text" aria-hidden="true">${brand_logo_name}<span class="wordmark_byline">${brand_logo_byline}</span></span></div>`;
const logo_css = `.page_frame { padding-bottom: ${footer_mm.space}mm; -webkit-box-decoration-break: clone; box-decoration-break: clone; }
.brand_logo { position: fixed; right: 0; bottom: 0; display: flex; width: max-content; align-items: center; gap: .5em; font-size: ${logo_base_pt}pt; color: #185b48; }
.brand_logo .brand_mark { display: block; flex: none; width: 1.875em; height: 1.875em; }
.brand_logo .wordmark_text { font-size: 1.0625em; font-weight: 750; line-height: 1.15; letter-spacing: -.03em; white-space: nowrap; }
.brand_logo .wordmark_byline { display: inline; margin-left: .35em; color: #53647a; font-size: ${(0.75 / 1.0625).toFixed(4)}em; font-weight: 500; letter-spacing: normal; }`;

// 디자인(2026-12-09): ‘접힌카드 세로 A4 한장시안’(싱가포르·프랑스) 기준. Pretendard, 제목 14pt 굵게, 머리 아래 옅은 선,
// 둥근 외곽 카드 한 장 안에 안내·표·확인 목록, 회색 그룹 제목·열 제목, 옅은 행 구분선과 넉넉한 행 여백. 준비 상태·체크 칸은 넣지 않는다.
const print_font = `"Pretendard", "Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans KR", system-ui, sans-serif`;
const print_css = `
@page { size: A4 portrait; margin: 10mm 10mm ${footer_mm.bottom_from_paper}mm; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0; color: #203541; font-family: ${print_font}; font-size: 9.5pt; line-height: 1.45; word-break: keep-all; overflow-wrap: anywhere; }
.meta { padding: 0 0 1.6mm; margin: 0 0 1.8mm; border-bottom: 1px solid #edf1f2; }
.kicker { display: flex; align-items: center; gap: 4pt; margin: 0 0 .4mm; color: #526571; font-size: 9pt; line-height: 1.35; font-weight: 500; }
.kicker .flag { display: block; flex: 0 0 auto; width: 14pt; height: auto; }
.kicker .country { font-weight: 600; }
h1 { margin: 0 0 1.2mm; color: #203541; font-size: 15pt; line-height: 1.3; font-weight: 700; letter-spacing: -.01em; overflow-wrap: anywhere; }
${logo_css}
.facts { display: flex; flex-wrap: wrap; row-gap: .3mm; margin: 0; color: #526571; }
.facts div { display: flex; gap: 2.4mm; align-items: baseline; min-width: 0; }
.facts dt { flex-shrink: 0; color: #526571; }
.facts dd { min-width: 0; margin: 0; overflow-wrap: anywhere; }
.history { font-size: 9.5pt; }
.history dd { color: #203541; font-weight: 400; }
.dates { margin-top: .4mm; font-size: 8.6pt; }
.dates dd { color: #526571; font-weight: 500; }
.dates div + div::before { content: "·"; margin: 0 .6mm 0 2.4mm; color: #526571; }
.sheet { border: 1px solid #dce5e7; border-radius: 3mm; padding: 3mm 6mm; -webkit-box-decoration-break: clone; box-decoration-break: clone; }
.note { margin: 0 0 1.6mm; color: #526571; font-size: 9.5pt; }
.timing_note { margin: 1.6mm 0 0; color: #526571; font-size: 8.6pt; text-align: right; break-before: avoid; }
.official { display: inline-block; margin-left: 1.6mm; padding: .3mm 2.1mm; border-radius: 3mm; background: #e7f4ec; color: #22654e; font-size: 8.7pt; font-weight: 600; line-height: 1.35; white-space: nowrap; }
table { width: 100%; border-collapse: collapse; table-layout: fixed; }
col.owner { width: 27%; } col.timing { width: 19%; }
thead { display: table-header-group; }
thead th { padding: 2.4mm 1mm 1.2mm; text-align: left; color: #526571; border-bottom: 1px solid #dce5e7; font-size: 8.6pt; font-weight: 600; }
tr { break-inside: avoid; }
th, td { text-align: left; vertical-align: top; }
tbody th, tbody td { padding: 1.1mm 1mm; border-bottom: 1px solid #eef2f0; }
tbody th { color: #203541; font-size: 10.2pt; font-weight: 600; }
tbody td { color: #526571; font-size: 9.5pt; }
tbody.group_head th { padding: 2mm 0 .9mm; border-bottom: 1px solid #dce5e7; color: #526571; font-size: 9.9pt; font-weight: 600; }
tbody.group_head tr, .bundle_head, .task_head { break-after: avoid; }
.bundle_head th { padding-bottom: 1mm; border-bottom: 0; }
.bundle_head b { font-weight: 600; }
.bundle_head small { display: block; margin-top: .5mm; color: #526571; font-size: 8.6pt; font-weight: 400; }
.task_head th { padding: 1.4mm 1mm .6mm 5mm; border-bottom: 0; color: #215f4c; font-size: 8.8pt; font-weight: 600; }
.task_head small { margin-left: 2mm; color: #526571; font-size: 8.6pt; font-weight: 400; }
tr.sub th, tr.sub td { padding-top: .75mm; padding-bottom: .75mm; }
tr.sub th { padding-left: 5mm; font-size: 9.8pt; font-weight: 500; }
tr.sub th::before { content: "· "; color: #526571; }
.upper .group_title { margin: 0; padding: 2mm 0 .9mm; border-bottom: 1px solid #dce5e7; color: #526571; font-size: 9.9pt; font-weight: 600; break-after: avoid; }
.upper .bundle_head { margin: 0; padding: 1.1mm 1mm 1mm; color: #203541; font-size: 10.2pt; break-after: avoid; }
.upper .task_head { margin: 0; padding: 1.4mm 1mm .6mm 5mm; color: #215f4c; font-size: 8.8pt; font-weight: 600; }
.upper .lines { margin: 0; padding: 0; list-style: none; }
.upper .lines li { padding: .75mm 1mm .75mm 5mm; border-bottom: 1px solid #eef2f0; break-inside: avoid; }
.upper .lines.single li { padding: 1.1mm 1mm; }
.upper .name { display: block; color: #203541; font-size: 9.8pt; font-weight: 600; }
.upper .lines:not(.single) .name::before { content: "· "; color: #526571; font-weight: 400; }
.upper .lines.single .name { font-size: 10.2pt; }
.upper .owner { display: block; margin-top: .2mm; color: #526571; font-size: 8.8pt; }
.upper .lines:not(.single) .owner { padding-left: 2.3mm; }
.upper .timing { display: block; color: #526571; font-size: 8.8pt; }
.upper .lines:not(.single) .timing { padding-left: 2.3mm; }
.upper .bundle_timing { margin: -.6mm 0 0; padding: 0 1mm .6mm; color: #526571; font-size: 8.8pt; break-after: avoid; }
.upper + table thead th { padding-top: 3mm; }
.checks { margin-top: 2mm; }
.checks h2 { margin: 0; padding: 0 0 1.2mm; border-bottom: 1px solid #dce5e7; color: #8a5312; font-size: 9.9pt; font-weight: 600; break-after: avoid; }
.checks p { margin: 1.2mm 0 .4mm; color: #526571; font-size: 8.6pt; break-after: avoid; }
.checks ul { margin: 0; padding: 0; list-style: none; }
.checks li { padding: 1.2mm 0 1.2mm 4mm; border-bottom: 1px solid #eef2f0; text-indent: -4mm; font-size: 9.8pt; break-inside: avoid; }
.checks li::before { content: "· "; color: #8a5312; }
.checks .official { text-indent: 0; }
.checks small { color: #526571; font-size: 8.8pt; }
`;

// 머리말 첫 줄(2026-12-10): 저장 이력의 국가명 + ‘수출 준비 체크리스트’. 둘째 줄은 제품명(라벨 없이 가장 크게).
//   머리말과 PDF 기본 파일 이름은 같은 문서명(print_label)을 쓴다.
const print_country = (summary: Pick<ResultSummary, "country">, snapshot?: Pick<ReviewSnapshot, "country">) =>
  snapshot?.country?.name?.trim() || country_name(summary.country);
export const print_heading = (summary: Pick<ResultSummary, "country">, snapshot?: Pick<ReviewSnapshot, "country">) =>
  `${print_country(summary, snapshot)} ${print_label}`;

// 머리말 첫 줄 국기(2026-12-10): 외부 요청 없는 인라인 SVG(3:2, 너비 14pt), 장식이라 읽기·검색 대상에서 뺀다(aria-hidden, 글자 없음).
//   흰 부분이 종이와 구분되도록 옅은 테두리. 모르는 국가는 국기 없이 국가명만.
const star = (cx: number, cy: number, r: number, turn = 0) => Array.from({ length: 10 }, (_, i) => {
  const angle = turn - Math.PI / 2 + (i * Math.PI) / 5;
  const radius = i % 2 ? r * 0.382 : r;
  return `${(cx + radius * Math.cos(angle)).toFixed(2)},${(cy + radius * Math.sin(angle)).toFixed(2)}`;
}).join(" ");
const sg_stars = Array.from({ length: 5 }, (_, i) => {
  const angle = -Math.PI / 2 + (i * 2 * Math.PI) / 5;
  return `<polygon fill="#fff" points="${star(10.6 + 1.85 * Math.cos(angle), 5 + 1.85 * Math.sin(angle), 0.78)}"/>`;
}).join("");
const flag_body: Record<string, string> = {
  sg: `<rect width="30" height="10" fill="#ef3340"/><rect y="10" width="30" height="10" fill="#fff"/><circle cx="7.4" cy="5" r="3.9" fill="#fff"/><circle cx="8.9" cy="5" r="3.6" fill="#ef3340"/>${sg_stars}`,
  fr: `<rect width="10" height="20" fill="#000091"/><rect x="10" width="10" height="20" fill="#fff"/><rect x="20" width="10" height="20" fill="#e1000f"/>`,
};
export function print_flag(code: string) {
  const body = flag_body[code.toLowerCase()];
  return body ? `<svg class="flag" data-print-flag="${esc(code.toLowerCase())}" viewBox="0 0 30 20" width="14pt" height="9.33pt" aria-hidden="true" focusable="false">${body}<rect x=".25" y=".25" width="29.5" height="19.5" fill="none" stroke="#c9d3d6" stroke-width=".5"/></svg>` : "";
}

// 인쇄 문서(순수 함수, 시험 가능). font.css: 규제 탭의 Pretendard 글꼴 선언(@font-face), base_href: 글꼴 주소 기준(화면 페이지 주소).
export function history_print_html(summary: ResultSummary, snapshot: ReviewSnapshot, font: { css?: string; base_href?: string } = {}) {
  const list = export_list(snapshot);
  const { upper, table } = split_sections(snapshot.country.code, list.sections);
  const upper_html = upper.map((section) => `<section class="upper" data-export-upper>
<h2 class="group_title">${esc(section.title)}</h2>
${section.items.map((item) => list_item_html(item, snapshot.country.code.toLowerCase() === "sg")).join("\n")}
</section>`).join("\n");
  const body = table.map((section) => `<tbody class="group_head"><tr><th colspan="3" scope="rowgroup">${esc(section.title)}</th></tr></tbody>
${section.items.map(item_html).join("\n")}`).join("\n");
  // 표의 ‘준비 시점’ 열에 ‘—’(저장된 값 없음)가 한 줄이라도 있으면 표 바로 아래에 뜻을 한 번만 적는다(문서 전체 1회).
  //   프랑스 위쪽 목록에는 준비 시점 열이 없으므로 세지 않는다.
  const missing_timing = table.some((section) => section.items.some((item) =>
    item.kind === "line" ? item.line.timing === none : [...item.docs, ...item.tasks].some((line) => line.timing === none)));
  const timing_note = missing_timing ? `<p class="timing_note" data-print-timing-note>${none} 개별 준비 시점 미기록</p>` : "";
  const checks = list.checks.length ? `<section class="checks" data-export-checks>
<h2>적용 여부 확인 필요</h2>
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
  <p class="kicker" data-print-title>${print_flag(snapshot.country?.code || summary.country)}<span><b class="country">${esc(print_country(summary, snapshot))}</b> ${print_label}</span></p>
  <h1 data-print-product>${esc(summary.product_name)}</h1>
  <dl class="facts history"><div><dt>이력 제목</dt><dd data-print-history-title>${esc(title_of(summary))}</dd></div></dl>
  <dl class="facts dates">
    <div><dt>저장 일시</dt><dd data-print-date>${esc(saved_datetime(summary.saved_at))}</dd></div>
    <div><dt>규칙 확인일(저장 당시)</dt><dd data-print-rule-date>${esc(snapshot_rule_checked_on(snapshot))}</dd></div>
  </dl>
</header>
<div class="sheet" data-print-sheet>
<p class="note" data-print-official>${esc(list.official_note)}</p>
${upper_html ? `${upper_html}\n` : ""}<table data-export-table>
<colgroup><col><col class="owner"><col class="timing"></colgroup>
<thead><tr><th scope="col">준비할 서류</th><th scope="col">담당자</th><th scope="col">준비 시점</th></tr></thead>
${body}
</table>
${timing_note}
${checks}
</div>
</div>
${brand_logo}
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
// 인쇄 창 열기. host: 틀을 넣을 곳(모달 이력 창 밖은 비활성이라 창 안).
// 인쇄가 끝나거나 인쇄 창이 없는 환경이면 탭 제목을 되돌리고 틀을 지운다. 실패하면 틀을 지우고 오류를 다시 던진다. 저장 요청은 보내지 않는다.
export async function open_history_print(summary: ResultSummary, snapshot: ReviewSnapshot, host: HTMLElement | null = null) {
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
