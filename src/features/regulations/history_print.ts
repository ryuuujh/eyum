// 내 검토 이력 상세의 ‘PDF 출력’(2026-12-09). 저장한 이력 한 건의 체크리스트를 A4 세로 인쇄용 문서로 만들고 브라우저 인쇄 창을 연다.
//   - 데이터: 상세 조회를 마친 이력의 요약(제목·제품명·수출국·저장 일시·판정 대기 수)과 저장 스냅샷(review_snapshot.ts)만 쓴다.
//     지금 제품 정보·질문·규칙으로 다시 판정하거나 HS 후보를 다시 조회하지 않는다. 저장되지 않은 값은 채우지 않는다(‘기록 없음’).
//   - 상단에 이력 정보와 서류별 요약표를 두고, 확인 업무·근거·상세 자료를 뒤에 싣는다. 이력 화면의 필터·접힘과 무관하게 저장된 전체 행을 담는다.
//   - 증빙은 그 이력에 기록된 파일명만 적는다(파일 ID·열기 주소·파일 내용은 넣지 않는다).
//   - 인쇄: 화면 안의 보이지 않는 틀(iframe)에 이 문서를 넣고 그 틀만 인쇄한다(인증서 탭 coa_export.ts와 같은 방식).
//     사용자는 인쇄 창에서 ‘PDF로 저장’을 고른다. 저장·취소 어느 쪽이든 이력 창은 그대로이고, 저장 요청을 보내지 않는다.
import { ready_items } from "./ready_checks";
import { checklist_split, row_matches } from "./checklist";
import { certificate_type_note } from "./eu_composite";
import { filter_overlaps, overlap_name, ready_unrecorded_snapshot, ready_word, saved_doc_ready, saved_ready_cell } from "./checklist_result";
import { local_date, title_of } from "./result_title";
import type { ReviewSnapshot, SnapshotRow } from "./review_snapshot";
import type { ResultSummary } from "./storage";
import { countries } from "@/lib/workspace_navigation";

// 문서 종류 이름(머리말·끝 줄·기본 파일 이름)
export const print_label = "체크리스트";

const esc = (value: unknown) => String(value ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);
const pad = (value: number) => String(value).padStart(2, "0");
// 저장 일시(기기 현지 시각, 연도 포함). 형식이 아니면 받은 값 그대로.
export function print_time(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : `${local_date(date)} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
const country_name = (code: string) => countries.find((item) => item.code === code)?.name ?? code;

function section(no: number, title: string, detail: string, body: string) {
  return `<section class="step" data-print-section="${no}">
  <div class="step_head"><b aria-hidden="true">${no}</b><h2>${esc(title)}</h2><p>${esc(detail)}</p></div>
  ${body}
</section>`;
}
const facts = (items: { label: string; value: string }[]) => `<table class="facts"><tbody>${items.map((item) =>
  `<tr><th scope="row">${esc(item.label)}</th><td>${esc(item.value)}</td></tr>`).join("")}</tbody></table>`;
const status = (value: string) => `<span class="status" data-status="${esc(value)}">${esc(value)}</span>`;
// 출처 한 건: 출처명·확인일·주소, 저장 당시 스냅샷에 있던 근거 위치(section)·확인 시 주의사항(note). 없는 항목은 줄을 만들지 않는다.
// 지금 규칙 데이터(sg_rules.ts)를 다시 읽지 않고 이력에 저장된 문구만 쓴다.
const source_line = (source: { name: string; url: string; checked_on?: string; section?: string; note?: string }, label = "자료 확인일") => {
  const line = `<p class="source">${esc(source.name)}${source.checked_on ? ` · ${label} ${esc(source.checked_on)}` : ""}<br><span class="url">${esc(source.url)}</span></p>`;
  const extra = ([["근거 위치", source.section, "section"], ["확인 시 주의사항", source.note, "note"]] as const)
    .filter(([, value]) => typeof value === "string" && value.trim())
    .map(([name, value, key]) => `<p class="source_extra" data-print-source-${key}><b>${name}</b> ${esc(value!.trim())}</p>`);
  return extra.length ? `<div class="source_block" data-print-source>${line}${extra.join("")}</div>` : line;
};
// 받침 유무로 고르는 조사(은/는, 과/와). 한글로 끝나지 않으면 괄호로 둘 다 적는다.
function josa(word: string, pair: [string, string]) {
  const code = word.trim().charCodeAt(word.trim().length - 1) - 0xac00;
  if (code < 0 || code > 11171) return `${pair[0]}(${pair[1]})`;
  return code % 28 ? pair[0] : pair[1];
}
// ③ 건수 요약 바로 아래: 판정 단위별 상태가 달라 두 판정에 함께 센 행이 있을 때만 이유를 적는다(이력 화면 필터 겹침과 같은 기준).
export function overlap_notes(rows: SnapshotRow[]) {
  return filter_overlaps(rows).map(({ row, filters }) => {
    const name = overlap_name(row);
    const unit = row.units?.length && row.units.every((item) => /봉지$/.test(item.name)) ? "봉지별" : "판정 단위별";
    const quoted = filters.map((item) => `‘${item}’`);
    const list = quoted.slice(0, -1).map((item, index) => `${item}${josa(filters[index], ["과", "와"])}`).concat(quoted.slice(-1)).join(" ");
    return `${name}${josa(name, ["은", "는"])} ${unit} 판정이 달라 ${list}에 모두 포함됩니다. 전체 건수에서는 한 건으로 셉니다.`;
  });
}

// 서류 하나의 준비 상태 글자. 체크 대상이 아니면 빈 칸, 기록 없음은 ‘기록 없음’(미완료로 채우지 않는다).
function doc_ready_text(value: boolean | undefined | null) {
  if (value === null) return "";
  return value === undefined ? `<span class="ready" data-ready="unrecorded">기록 없음</span>` : `<span class="ready" data-ready="${value ? "done" : "open"}">${value ? "✓ " : ""}${ready_word(value)}</span>`;
}
function row_ready_text(row: SnapshotRow) {
  const cell = saved_ready_cell(row);
  if (cell.kind === "none") return `<span class="ready" data-ready="none">—</span>`;
  if (cell.kind === "unrecorded") return `<span class="ready" data-ready="unrecorded">기록 없음</span>`;
  if (cell.kind === "row") return doc_ready_text(cell.value);
  return `<span class="ready" data-ready="${cell.done === cell.total ? "done" : "open"}">${cell.done}/${cell.total} 완료</span>`;
}

function row_detail(row: SnapshotRow) {
  const items = ready_items(row);
  const by_doc = items.length > 0 && !!row.documents?.length;
  const parts: string[] = [];
  if (row.conflicts?.length) parts.push(`<div class="box"><h4>판정 대기 · 제품 정보 불일치</h4><ul>${row.conflicts.map((text) => `<li>${esc(text)}</li>`).join("")}</ul></div>`);
  if (row.waiting?.length) parts.push(`<div class="box"><h4>답이 필요한 질문 · 답하면 이 항목이 갱신돼요</h4><ul>${row.waiting.map((need) =>
    `<li><small>${esc(need.label)}</small> ${esc(need.text)}</li>`).join("")}</ul></div>`);
  parts.push(`<p><b>준비 시점</b> ${esc(row.timing)}</p>`);
  parts.push(`<p><b>판단 근거</b> ${esc(row.reason)}</p>`);
  if (row.units?.length) parts.push(`<div class="box"><h4>판정 단위별 결과</h4><ul>${row.units.map((unit) =>
    `<li><strong>${esc(unit.name)} · ${status(unit.status)}</strong><small>${esc(unit.note)}${unit.check === "certificate_type" ? ` · ${esc(certificate_type_note)}` : ""}</small>${unit.cn ? `<small>${esc(unit.cn)}</small>` : ""}</li>`).join("")}</ul>
    ${row.scope_basis ? `<p class="note">적용 품목 범위 근거 · ${esc(row.scope_basis)}</p>` : ""}</div>`);
  if (row.documents?.length) {
    const kinds = row.documents.some((doc) => doc.kind)
      ? (["submit", "prep"] as const).map((kind) => ({ title: kind === "submit" ? "제출 서류 · 선적마다 동봉" : "준비 업무 · 수출 전에 확인(제출 서류 아님)",
        docs: row.documents!.filter((doc) => (doc.kind ?? "submit") === kind) })).filter((part) => part.docs.length)
      : [{ title: "준비할 자료 · 앱에서 준비 상태만 안내", docs: row.documents }];
    for (const part of kinds) {
      parts.push(`<div class="box docs"><h4>${esc(part.title)}</h4><table class="grid sub" data-print-docs="${esc(row.id)}">
        <thead><tr><th>서류·자료</th><th>담당자 · 준비 시점 · 참고</th><th class="w_ready">준비 상태</th><th class="w_file">증빙 파일</th></tr></thead>
        <tbody>${part.docs.map((doc) => {
          const ready = by_doc ? saved_doc_ready(row, doc) : null;
          // 화면과 같다: 준비 상태 기록이 있는 서류는 고정 문구 ‘준비 필요’를 빼고, 기록 없는 예전 이력·체크할 수 없는 서류는 ‘준비 필요’를 보인다.
          const marked = ready !== null && ready !== undefined;
          return `<tr data-print-doc="${esc(doc.id ?? doc.name)}"><td><strong>${esc(doc.name)}</strong></td>
            <td><small>${esc([doc.owner, doc.timing, marked ? null : "준비 필요", doc.reference].filter(Boolean).join(" · "))}</small></td>
            <td>${doc_ready_text(ready)}</td><td>${doc.evidence ? `<span class="file" data-print-file>${esc(doc.evidence.name)}</span>` : ""}</td></tr>`;
        }).join("")}</tbody></table></div>`);
    }
    if (row.approval) parts.push(`<p class="approval"><b>${esc(row.approval_label ?? "실제 승인 여부")}</b> ${esc(row.approval)}</p>`);
    if (row.submit) parts.push(`<p class="source">${esc(row.submit.name)}<br><span class="url">${esc(row.submit.url)}</span></p>`);
  }
  if (!by_doc && row.evidence) parts.push(`<p><b>증빙 파일</b> <span class="file" data-print-file>${esc(row.evidence.name)}</span></p>`);
  parts.push(source_line(row.source));
  for (const more of row.more_sources ?? []) parts.push(source_line(more, "확인일"));
  return parts.join("\n");
}

// 요약표와 상세표는 같은 스냅샷 행과 준비 상태 표시 함수를 사용한다.
export function checklist_section(snapshot: ReviewSnapshot) {
  const rows = snapshot.groups.flatMap((group) => group.rows);
  const official_labels = new Set(snapshot.official_label ? [snapshot.official_label] : []);
  for (const row of rows) if (row.official && row.official_label) official_labels.add(row.official_label);
  const split = checklist_split(rows as Parameters<typeof checklist_split>[0]);
  const tasks = snapshot.tasks.length ? `<table class="grid tasks" data-print-tasks><tbody>${snapshot.tasks.map((task) =>
    `<tr><th class="owner" scope="row">${esc(task.owner)}</th><td>${esc(task.action)}</td></tr>`).join("")}</tbody></table>`
    : `<p class="note">현재 입력을 기준으로 추가로 확인할 사항이 없어요.</p>`;
  const remaining = `<section class="followup" data-print-remaining>
      <h3 class="big">남은 확인 사항 <span class="count">${snapshot.tasks.length}건</span></h3>
      ${snapshot.unanswered.length ? `<p class="note">아직 답하지 않은 제품 질문이 ${snapshot.unanswered.length}개 있어요.</p>` : ""}
      ${tasks}
    </section>`;
  const basis = `<section class="basis" data-print-basis>
      <h3>검토에 사용한 정보</h3>
      ${facts(snapshot.basis)}
      <h4>판단 근거</h4>
      ${snapshot.reasons.map((reason) => `<p>${esc(reason)}</p>`).join("")}
      ${snapshot.classification_source ? source_line(snapshot.classification_source, "확인일") : ""}
    </section>`;
  const scope_note = snapshot.official_label
      ? `‘${[...official_labels].join("’, ‘")}’ 표시가 있는 항목만 공식 자료로 판정했습니다. 나머지 서류 목록과 적용 상태는 시연 예시입니다.`
      : "서류 목록과 적용 상태는 시연 예시입니다.";
  const unrecorded = ready_unrecorded_snapshot(rows)
    ? `<p class="note" data-print-ready-unrecorded>이 결과는 서류별 준비 상태 기록 기능이 생기기 전에 저장돼 준비 상태 기록이 없어요(‘기록 없음’).</p>` : "";
  const split_html = split ? `<div class="box split" data-print-split>${([
    ["현재 준비할 서류·확인 업무", split.ready], ["제품 정보가 부족해 판정 대기", split.waiting], ["현재 수록한 규정 범위 밖이라 추가 조사 필요", split.research],
  ] as const).filter(([, list], index) => list.length || index < 2).map(([title, list]) => `<h4>${esc(title)} <span class="count">${list.length}</span></h4>${list.length
    ? `<ul>${list.map((row) => `<li>${esc(row.name)}${row.wait_kind === "official" ? " · 현지 수입자/SFA 확인 필요" : row.wait_kind === "conflict" ? " · 제품 정보 불일치" : ""}</li>`).join("")}</ul>`
    : `<p class="note">해당 항목이 없어요.</p>`}`).join("")}</div>` : "";
  const verdicts = ["필수", "판정 대기", "해당 없음"] as const;
  const counts = verdicts.map((item) => `${item} ${rows.filter((row) => row_matches(row, item)).length}`).join(" · ");
  const table = `<table class="grid summary" aria-label="서류별 준비 현황" data-print-summary>
    <thead><tr><th scope="col">서류명</th><th scope="col" class="w_status">규제 판정</th><th scope="col" class="w_ready">준비 상태</th><th scope="col" class="summary_owner">담당자</th></tr></thead>
    <tbody>${rows.map((row) => `<tr data-print-summary-row="${esc(row.id)}">
      <th scope="row">${esc(row.name)}${row.official ? ` <span class="official">${esc(row.official_label ?? "SFA 공식 규칙")}</span>` : ""}</th>
      <td>${verdicts.filter((item) => row_matches(row, item)).map(status).join(" ")}</td>
      <td>${row_ready_text(row)}</td><td>${esc(row.owner)}</td>
    </tr>`).join("")}</tbody>
  </table>`;
  const groups = snapshot.groups.filter((group) => group.rows.length).map((group) => `<div class="group" data-print-group>
    <h3>${esc(group.title)} <span class="count">${group.rows.length}</span></h3>
    <table class="grid rows">
      <thead><tr><th>서류·항목</th><th class="w_status">규제 판정</th><th class="w_owner">담당자</th><th class="w_ready">준비 상태</th></tr></thead>
      ${group.rows.map((row) => `<tbody class="row" data-print-row="${esc(row.id)}">
        <tr class="row_head"><td><strong>${esc(row.name)}</strong>${row.official ? ` <span class="official">${esc(row.official_label ?? "SFA 공식 규칙")}</span>` : ""}</td>
          <td>${status(row.status)}</td><td>${esc(row.owner)}</td><td>${row_ready_text(row)}</td></tr>
        <tr class="row_body"><td colspan="4">${row_detail(row)}</td></tr>
      </tbody>`).join("")}
    </table>
  </div>`).join("");
  return section(3, "체크리스트", "서류별 준비 현황", `<div class="overview">
    <p class="totals">전체 ${rows.length}건 · ${esc(counts)}</p>
    ${overlap_notes(rows).map((note) => `<p class="note overlap" data-print-overlap>${esc(note)}</p>`).join("")}
    ${table}
    ${unrecorded}
    <p class="note">${esc(scope_note)}</p>
  </div>
  ${remaining}
  ${basis}
  <div class="list">
    <h3 class="big">서류·절차 체크리스트 <span class="demo">시연 예시</span></h3>
    <p class="note">준비 상태는 이력을 저장할 때 담당자가 기록한 값입니다.</p>
    ${split_html}
    ${groups}
  </div>`);
}

const css = `
@page { size: A4 portrait; margin: 13mm 12mm 14mm; }
* { box-sizing: border-box; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0; color: #203541; font: 9.4pt/1.5 "Pretendard", "Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans KR", system-ui, sans-serif;
  word-break: keep-all; overflow-wrap: anywhere; }
@media screen { body { max-width: 186mm; margin: 10mm auto; } }
h1 { margin: 0 0 2.5mm; font-size: 15pt; line-height: 1.35; font-weight: 720; letter-spacing: -.02em; }
h2 { margin: 0; font-size: 12pt; line-height: 1.35; font-weight: 720; letter-spacing: -.02em; }
h3 { margin: 0 0 1.6mm; font-size: 10pt; font-weight: 680; break-after: avoid; }
h3.big { font-size: 11pt; }
h4 { margin: 0 0 1.2mm; font-size: 9pt; font-weight: 670; color: #34505a; break-after: avoid; }
p { margin: 0 0 1.6mm; }
small { display: block; color: #526571; font-size: 8.2pt; }
.kicker { margin: 0 0 1mm; color: #215f4c; font-size: 8.4pt; font-weight: 650; }
.note { color: #526571; font-size: 8.6pt; }
.count { margin-left: 1mm; color: #215f4c; font-size: 8.6pt; font-weight: 650; }
.meta { padding: 0 0 3.2mm; margin: 0 0 4mm; border-bottom: 1.5pt solid #215f4c; }
.meta_facts { margin: 1mm 0 0; display: flex; flex-wrap: wrap; gap: 1mm 5mm; }
.meta_facts div { display: flex; gap: 1.5mm; align-items: baseline; max-width: 100%; }
.meta_facts dt { flex: none; color: #526571; font-size: 8.6pt; }
.meta_facts dd { margin: 0; font-weight: 600; }
.step { margin: 0 0 5mm; }
.step_head { display: flex; align-items: center; flex-wrap: wrap; gap: 1mm 2.6mm; margin: 0 0 2.4mm; break-after: avoid; }
.step_head b { display: inline-grid; place-items: center; width: 6.2mm; height: 6.2mm; border-radius: 50%; background: #215f4c; color: #fff; font-size: 8.6pt; font-weight: 700; }
.step_head p { margin: 0; color: #526571; font-size: 8.4pt; }
.list > h3 { padding-bottom: 1.4mm; border-bottom: 1px solid #9bb7aa; }
.totals { margin: 0 0 2mm; font-weight: 650; color: #284f44; break-after: avoid; }
.followup, .basis { margin: 5mm 0; }
.followup > h3, .basis > h3 { border-bottom: 1px solid #9bb7aa; padding-bottom: 1.4mm; font-size: 11pt; }
.basis h4 { margin-top: 2.4mm; }
table { width: 100%; border-collapse: collapse; }
thead { display: table-header-group; }
th { text-align: left; font-weight: 650; }
.facts th, .facts td { padding: 1.3mm 0; border-top: 1px solid #dce4e5; vertical-align: baseline; font-size: 8.8pt; }
.facts th { width: 38%; padding-right: 2.5mm; color: #526571; font-weight: 500; }
.facts td { font-weight: 600; }
.grid th, .grid td { padding: 1.6mm 1.8mm; border-top: 1px solid #dce4e5; vertical-align: top; }
.grid thead th { padding-top: 1mm; padding-bottom: 1mm; border-top: 0; border-bottom: 1px solid #c4d2d4; color: #526571; font-size: 8pt; }
.grid tr { break-inside: avoid; }
.grid strong { font-weight: 650; }
.summary { table-layout: fixed; margin: 0 0 2mm; border-bottom: 1px solid #adc1ba; }
.summary thead th { padding: 1.9mm 2.2mm; font-size: 9pt; color: #234f42; background: #eaf2ee; border-bottom: 1px solid #adc1ba; }
.summary tbody th, .summary td { padding: 1.9mm 2.2mm; font-size: 9.5pt; }
.summary .summary_owner { width: 26%; }
.summary .w_status { width: 24mm; }
.summary .w_ready { width: 23mm; }
.summary td:last-child { color: #425964; }
.summary .ready, .summary .status { font-size: 9pt; }
.w_status { width: 19mm; }
.w_owner { width: 30mm; }
.w_ready { width: 21mm; }
.w_file { width: 34mm; }
.tasks .owner { width: 25%; color: #3e5661; font-size: 9pt; font-weight: 600; }
.status { display: inline-block; padding: .2mm 2mm; border-radius: 9mm; background: #f0f3f7; color: #526278; font-size: 8pt; font-weight: 650; white-space: nowrap; }
.status[data-status="필수"] { background: #e7f4ec; color: #22654e; }
.status[data-status="판정 대기"] { background: #fff1d7; color: #8a5312; }
.official, .demo { display: inline-block; padding: 0 1.6mm; border-radius: 9mm; font-size: 7.6pt; font-weight: 650; }
.official { background: #e7f4ec; color: #22654e; }
.demo { background: #eef1f5; color: #526278; }
.ready { font-size: 8.4pt; font-weight: 620; color: #526571; white-space: nowrap; }
.ready[data-ready="done"] { color: #215f4c; }
.file { font-size: 8.2pt; overflow-wrap: anywhere; }
.group { margin-top: 3.5mm; }
.group > h3 { color: #526571; font-size: 9pt; }
.rows { border-bottom: 1px solid #c4d2d4; }
.rows tbody.row .row_head td { border-top: 1px solid #b9c9cb; padding-top: 2mm; break-after: avoid; }
.rows tbody.row .row_head { break-inside: avoid; break-after: avoid; }
.rows tbody.row .row_body > td { border-top: 0; padding: .4mm 1.8mm 2.6mm 4mm; color: #2c4450; font-size: 8.8pt; }
.rows tr.row_body { break-inside: auto; }
.rows .row_body > td > p, .rows .row_body .box > h4 { break-inside: avoid; orphans: 3; widows: 3; }
.box { margin: 1.4mm 0 2mm; padding: 2.2mm 2.6mm; border: 1px solid #dce4e5; border-radius: 1.8mm; background: #fbfcfc; }
.box ul { margin: 0; padding-left: 4.5mm; }
.box li { margin: 0 0 .8mm; break-inside: avoid; }
.box.docs { padding: 2mm 2.2mm 1mm; }
.sub th, .sub td { padding: 1.2mm 1.4mm; font-size: 8.4pt; }
.approval { padding: 1.6mm 2.4mm; border-radius: 1.6mm; background: #fff4d6; color: #6a4b00; break-inside: avoid; }
.source { color: #526571; font-size: 8.2pt; break-inside: avoid; }
.source_block { margin: 1.2mm 0; }
.source_block > .source { margin-bottom: 0.6mm; break-after: avoid; }
.source_extra { color: #526571; font-size: 8pt; margin: 0.4mm 0 0 3mm; orphans: 2; widows: 2; }
.source_extra b { color: #33464f; font-weight: 600; margin-right: 1mm; }
.overlap { color: #8a5a12; }
.url { font-size: 7.6pt; color: #6a7c86; overflow-wrap: anywhere; word-break: break-all; }
.split ul { list-style: none; padding: 0; margin-bottom: 1.4mm; }
.split li { display: inline; }
.split li + li::before { content: " · "; color: #526571; }
.end { margin-top: 4mm; padding-top: 2mm; border-top: 1px solid #dce4e5; color: #526571; font-size: 8pt; }
`;

// 인쇄용 문서 전체. summary·snapshot은 상세 조회를 마친 같은 이력의 값이다.
export function history_print_html(summary: ResultSummary, snapshot: ReviewSnapshot, printed_at = new Date()) {
  const title = title_of(summary);
  const meta = `<header class="meta" data-print-meta>
    <p class="kicker">E:YUM 식품 규제 검토 · ${esc(print_label)}</p>
    <h1 data-print-title>${esc(title)}</h1>
    <dl class="meta_facts">
      <div><dt>제품명</dt><dd>${esc(summary.product_name)}</dd></div>
      <div><dt>수출국</dt><dd>${esc(country_name(summary.country))}</dd></div>
      <div><dt>저장 일시</dt><dd>${esc(print_time(summary.saved_at))}</dd></div>
    </dl>
  </header>`;
  return `<!DOCTYPE html>
<html lang="ko"><head><meta charset="utf-8"><title>${esc(print_file_base(summary))}</title><style>${css}</style></head>
<body data-print-kind="checklist">
${meta}
${checklist_section(snapshot)}
<footer class="end" data-print-end>출력 ${esc(print_time(printed_at.toISOString()))} · ${esc(title)} · ${esc(print_label)} 끝</footer>
</body></html>`;
}

// ‘PDF로 저장’의 기본 파일 이름(탭 제목). 파일 이름에 못 쓰는 글자는 공백으로 바꾼다.
export function print_file_base(summary: ResultSummary) {
  return `${title_of(summary)} - ${print_label}`.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim();
}

export const history_print_frame_id = "regulation_history_print_frame";
// 인쇄 창 열기. 인쇄가 끝나거나(저장·취소) 인쇄 창이 없는 환경이면 탭 제목을 되돌리고 틀을 지운다. 저장 요청은 보내지 않는다.
// host: 틀을 넣을 곳. 이력 창(모달 dialog)이 열려 있으면 그 밖의 요소는 비활성(inert)이라 창 안에 넣는다.
export async function open_history_print(summary: ResultSummary, snapshot: ReviewSnapshot, host: HTMLElement | null = null) {
  document.getElementById(history_print_frame_id)?.remove();
  const frame = document.createElement("iframe");
  frame.id = history_print_frame_id;
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  // display:none이면 인쇄되지 않는 브라우저가 있어 크기 0으로 화면 밖에 둔다
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden;";
  frame.srcdoc = history_print_html(summary, snapshot);
  const old_title = document.title;
  try {
    await new Promise<void>((resolve, reject) => {
      frame.addEventListener("load", () => resolve(), { once: true });
      frame.addEventListener("error", () => reject(new Error("인쇄 문서 로드 실패")), { once: true });
      (host ?? document.body).appendChild(frame);
    });
    const view = frame.contentWindow;
    if (!view) throw new Error("인쇄 창을 열 수 없음");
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
