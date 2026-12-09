// 저장한 검토 이력 → 공유용 ‘수출 준비 서류 목록’ PDF(2026-12-09 5차).
//   혜윰이 제조사·공급처·수입자에게 보내는 제품별 목록이다. 대시보드의 준비 상태 관리(체크·진행 수·증빙)는 화면에만 둔다.
//   - 데이터: 이력에 저장된 스냅샷만(다시 판정·조회하지 않는다). 화면 필터·행 펼침과 무관하게 같은 이력이면 같은 목록.
//   - 본문 ‘준비할 서류 | 담당자 | 준비 시점’: 저장 당시 ‘필수’ 항목을 준비 완료 여부와 관계없이 한 번씩.
//     SFA처럼 하위 자료가 있는 묶음은 묶음명을 소제목으로, 요청할 자료를 한 줄씩. 서류 제출과 성격이 다른 일은 묶음 안 ‘확인할 업무’로.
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

export const print_label = "수출 준비 서류 목록";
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
          items.push({
            kind: "bundle", row: row.id, name: row.name, official,
            docs: lines.filter(({ doc }) => !is_task(doc, row.id)).map(({ line }) => line),
            tasks: lines.filter(({ doc }) => is_task(doc, row.id)).map(({ line }) => line),
            // 하위 자료에 준비 시점이 따로 없으면(예: 프랑스 COMP) 묶음에 저장된 준비 시점을 소제목 아래 한 번 적는다.
            ...(row.documents.some((doc) => !doc.timing?.trim()) && row.timing?.trim() ? { timing_note: row.timing.trim() } : {}),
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

// 디자인(2026-12-09): ‘접힌카드 세로 A4 한장시안’(싱가포르·프랑스) 기준. Pretendard, 제목 14pt 굵게, 머리 아래 옅은 선,
// 둥근 외곽 카드 한 장 안에 안내·표·확인 목록, 회색 그룹 제목·열 제목, 옅은 행 구분선과 넉넉한 행 여백. 준비 상태·체크 칸은 넣지 않는다.
const print_font = `"Pretendard", "Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans KR", system-ui, sans-serif`;
const print_css = `
@page { size: A4 portrait; margin: 10mm; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0; color: #203541; font-family: ${print_font}; font-size: 9.5pt; line-height: 1.45; word-break: keep-all; overflow-wrap: anywhere; }
.meta { padding: 0 0 2.6mm; margin: 0 0 2.8mm; border-bottom: 1px solid #edf1f2; }
h1 { margin: 0 0 1.4mm; color: #203541; font-size: 14pt; line-height: 1.3; font-weight: 700; letter-spacing: -.01em; }
.facts { display: flex; flex-wrap: wrap; row-gap: .3mm; margin: 0; color: #526571; font-size: 9.5pt; }
.facts div { display: flex; gap: 1.4mm; align-items: baseline; }
.facts .fact_wide { flex: 0 0 100%; min-width: 0; }
.facts div:not(.fact_wide) + div:not(.fact_wide)::before { content: "·"; margin: 0 .4mm 0 1.8mm; color: #526571; }
.facts dt { flex-shrink: 0; color: #526571; }
.facts dd { min-width: 0; margin: 0; color: #526571; font-weight: 500; overflow-wrap: anywhere; }
.sheet { border: 1px solid #dce5e7; border-radius: 3mm; padding: 4mm 6mm 4.4mm; -webkit-box-decoration-break: clone; box-decoration-break: clone; }
.note { margin: 0 0 1.6mm; color: #526571; font-size: 9.5pt; }
.timing_note { margin: 1.6mm 0 0; color: #526571; font-size: 8.6pt; text-align: right; break-before: avoid; }
.official { display: inline-block; margin-left: 1.6mm; padding: .3mm 2.1mm; border-radius: 3mm; background: #e7f4ec; color: #22654e; font-size: 8.7pt; font-weight: 600; line-height: 1.35; white-space: nowrap; }
table { width: 100%; border-collapse: collapse; table-layout: fixed; }
col.owner { width: 27%; } col.timing { width: 19%; }
thead { display: table-header-group; }
thead th { padding: 2.4mm 1mm 1.2mm; text-align: left; color: #526571; border-bottom: 1px solid #dce5e7; font-size: 8.6pt; font-weight: 600; }
tr { break-inside: avoid; }
th, td { text-align: left; vertical-align: top; }
tbody th, tbody td { padding: 1.5mm 1mm; border-bottom: 1px solid #eef2f0; }
tbody th { color: #203541; font-size: 10.2pt; font-weight: 600; }
tbody td { color: #526571; font-size: 9.5pt; }
tbody.group_head th { padding: 2.5mm 0 1.1mm; border-bottom: 1px solid #dce5e7; color: #526571; font-size: 9.9pt; font-weight: 600; }
tbody.group_head tr, .bundle_head, .task_head { break-after: avoid; }
.bundle_head th { padding-bottom: 1mm; border-bottom: 0; }
.bundle_head b { font-weight: 600; }
.bundle_head small { display: block; margin-top: .5mm; color: #526571; font-size: 8.6pt; font-weight: 400; }
.task_head th { padding: 1.4mm 1mm .6mm 5mm; border-bottom: 0; color: #215f4c; font-size: 8.8pt; font-weight: 600; }
.task_head small { margin-left: 2mm; color: #526571; font-size: 8.6pt; font-weight: 400; }
tr.sub th, tr.sub td { padding-top: 1mm; padding-bottom: 1mm; }
tr.sub th { padding-left: 5mm; font-size: 9.8pt; font-weight: 500; }
tr.sub th::before { content: "· "; color: #526571; }
.checks { margin-top: 3mm; }
.checks h2 { margin: 0; padding: 0 0 1.2mm; border-bottom: 1px solid #dce5e7; color: #8a5312; font-size: 9.9pt; font-weight: 600; break-after: avoid; }
.checks p { margin: 1.2mm 0 .4mm; color: #526571; font-size: 8.6pt; break-after: avoid; }
.checks ul { margin: 0; padding: 0; list-style: none; }
.checks li { padding: 1.2mm 0 1.2mm 4mm; border-bottom: 1px solid #eef2f0; text-indent: -4mm; font-size: 9.8pt; break-inside: avoid; }
.checks li::before { content: "· "; color: #8a5312; }
.checks .official { text-indent: 0; }
.checks small { color: #526571; font-size: 8.8pt; }
`;

// 인쇄 문서(순수 함수, 시험 가능). font.css: 규제 탭의 Pretendard 글꼴 선언(@font-face), base_href: 글꼴 주소 기준(화면 페이지 주소).
export function history_print_html(summary: ResultSummary, snapshot: ReviewSnapshot, font: { css?: string; base_href?: string } = {}) {
  const list = export_list(snapshot);
  const body = list.sections.map((section) => `<tbody class="group_head"><tr><th colspan="3" scope="rowgroup">${esc(section.title)}</th></tr></tbody>
${section.items.map(item_html).join("\n")}`).join("\n");
  // ‘준비 시점’ 열에 ‘—’(저장된 값 없음)가 한 줄이라도 있으면 표 바로 아래에 뜻을 한 번만 적는다(문서 전체 1회).
  const missing_timing = list.sections.some((section) => section.items.some((item) =>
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
<header class="meta" data-print-meta>
  <h1 data-print-title>${esc(print_label)}</h1>
  <dl class="facts">
    <div class="fact_wide"><dt>이력 제목</dt><dd data-print-history-title>${esc(title_of(summary))}</dd></div>
    <div><dt>제품명</dt><dd data-print-product>${esc(summary.product_name)}</dd></div>
    <div><dt>수출국</dt><dd data-print-country>${esc(country_name(summary.country))}</dd></div>
    <div><dt>저장 일시</dt><dd data-print-date>${esc(saved_datetime(summary.saved_at))}</dd></div>
    <div class="fact_wide"><dt>규칙 확인일(저장 당시)</dt><dd data-print-rule-date>${esc(snapshot_rule_checked_on(snapshot))}</dd></div>
  </dl>
</header>
<div class="sheet" data-print-sheet>
<p class="note" data-print-official>${esc(list.official_note)}</p>
<table data-export-table>
<colgroup><col><col class="owner"><col class="timing"></colgroup>
<thead><tr><th scope="col">준비할 서류</th><th scope="col">담당자</th><th scope="col">준비 시점</th></tr></thead>
${body}
</table>
${timing_note}
${checks}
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
