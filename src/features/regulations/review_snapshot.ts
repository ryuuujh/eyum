// ③ 체크리스트를 화면에 그릴 값(스냅샷)으로 만든다. 지금 화면(ChecklistResult)과 저장한 검토 결과(내 검토 이력)가 같은 값을 그린다.
//   - 저장 결과는 이 값을 그대로 DB에 남긴다(regulation_review_results.snapshot). 나중에 제품명·원료·규칙·답이 바뀌어도 저장한 값은 바뀌지 않는다.
//   - 규제 검토에 필요한 값만 담는다: 제품명·코드, 수출국, HS 상태, 검토에 쓴 제품 관리 확인값과 답·입력, 체크리스트 행(판정·사유·담당자·
//     남은 확인 사항·공식/시연 표시·출처와 확인일). 제품 API 응답 전체(영양·라벨·제조사 등)나 기업 원본 자료는 넣지 않는다.
//   - 필터와 무관하게 모든 행을 담는다(필터는 보는 방법일 뿐).
//   - ‘준비 완료’(2026-12-07, 선택 필드): 체크할 수 있는 항목(ready_checks.ts ready_items)에 그 순간의 체크 여부를 true/false로 남긴다.
//     행 단위 항목은 row.ready, 서류 단위 항목은 documents[].ready. 이 필드가 없는 예전 이력은 ‘기록 없음’이다(미체크로 보이지 않는다).
//   - 증빙(2026-12-07, 선택 필드): 그 순간 그 항목에 연결된 증빙 파일(evidence.ts EvidenceRef: 파일 ID·파일명)을 row.evidence·documents[].evidence에
//     남긴다. 파일 내용·저장 경로는 넣지 않는다. 이력은 이 ID로 당시 파일을 연다(파일은 바뀌지 않는다). 첨부가 없으면 필드도 없다.
import type { Country } from "@/lib/workspace_navigation";
import type { SharedField } from "@/features/products/share";
import { build_checklist, classification_source, row_matches, row_waiting_questions, type ChecklistRow, type Source } from "./checklist";
import { hs6_state_label } from "./hs6";
import { draft_hs_candidates, read_hs_notes, type HsReviewNote } from "./hs_review_notes";
import {
  animal_finding, classification, input_value_label, field_note, hs_stage, steam_answer, steam_label, steam_question_id, steam_question_needed,
  type Answers, type FollowUp, type HsStage, type Question, type ReviewProduct, type Texts,
} from "./screening";
import { meat_fat_question_id, review_questions, sfa_meat_fat_finding, small_amount_question_id } from "./sfa_meat_fat";
import { fr_comp_finding } from "./eu_composite";
import { sg_processed_egg_finding } from "./sg_processed_egg";
import { fact_question_id, target_of } from "./sg_rule_engine";
import { sg_reference_for, sg_heating_purpose } from "./sg_rules";
import { ready_items, ready_key, type ReadyKeys } from "./ready_checks";
import type { SfaDocument } from "./sfa_meat_fat";
import type { EvidenceRef } from "./evidence";

export const snapshot_version = 1;
export type SnapshotNeed = { label: string; text: string; target: string };
export type SnapshotDocument = SfaDocument & { ready?: boolean; evidence?: EvidenceRef };
export type SnapshotRow = Omit<ChecklistRow, "needs" | "documents"> & { waiting?: SnapshotNeed[]; documents?: SnapshotDocument[]; ready?: boolean; evidence?: EvidenceRef };
export type SnapshotFact = { label: string; value: string };
export type SnapshotWording = "ai" | "base" | "unrecorded";
export type ReviewSnapshot = {
  v: 1;
  product: { code: string; name: string };
  country: { code: Country["code"]; name: string };
  hs: { stage: HsStage; text: string };
  hs_notes?: HsReviewNote[];
  // 검토에 사용한 정보(현지 품목코드·동물성 원료·SFA·COMP 요약)와 판단 근거
  basis: SnapshotFact[];
  reasons: string[];
  classification_source: Source;
  // 남은 확인 사항(담당자·조치)
  tasks: FollowUp[];
  // 제품 관리에서 가져온 확인값(검토에 쓴 칸만)과 이번 검토의 답·입력
  facts: SnapshotFact[];
  parts: { name: string; amount: string; lines: string[] }[];
  // question: 답할 때 화면에 보인 질문 문구(2026-12-05 보완). wording: 그 문구의 출처(ai·base), unrecorded = 답한 시점 문구 기록이 없는 답(예전 초안)이라
  // 지금 기본 제목을 적었다는 뜻. 예전 저장 이력에는 wording이 없다(그대로 연다).
  // part·topic(2026-12-06): 구성품 질문이면 결과를 저장한 시점의 구성품 표시(번호 붙은 이름)와 질문 분류. label = part + topic.
  //   이력 화면은 ‘결과 저장 시점 구성품 · {part}’로 보인다(답변 당시 질문 원문 question과 번호가 다를 수 있음). 완제품 질문·예전 이력에는 없다(label 그대로).
  answers: { label: string; part?: string; topic?: string; question: string; answer: string; inputs: SnapshotFact[]; wording?: SnapshotWording }[];
  unanswered: { label: string; question: string }[];
  groups: { title: string; rows: SnapshotRow[] }[];
  official_label: string | null;
  pending_count: number;
};

const answer_labels: Record<string, string> = { no: "없음 확인", yes: "포함 확인", unknown: "공급처에 확인할 예정" };
const steam_reply_labels: Record<string, string> = { yes: "증숙했어요", no: "증숙하지 않았어요", unknown: "제조사에 확인할 예정" };
const meat_fat_labels: Record<string, string> = { no: "육류·동물성 유지 없음 확인", yes: "육류·동물성 유지 포함 확인", unknown: "공급처에 확인할 예정" };

function recorded(field?: SharedField) {
  return [field?.value, field_note(field)].filter(Boolean).join(" · ");
}

export function hs_text(product: ReviewProduct) {
  return product.hs6 ?? (product.hs.kind === "registered" ? `${product.hs.value} · ${hs6_state_label(product.hs)}` : hs6_state_label(product.hs));
}

// 같은 이름 구성품의 번호 붙은 이름(제품 화면 순서). 이름이 하나뿐이면 이름 그대로. 사용자 이름의 괄호는 그대로 둔다(screening.ts display_name).
export const numbered_name = (part: ReviewProduct["parts"][number]) => part.display_name;

// 저장·표시할 체크리스트 값. title_of: 질문 제목(싱가포르 SFA 질문은 AI 문구일 수 있다. 화면에 보인 제목을 그대로 남긴다).
// wording_of: 답한 질문의 문구 출처(화면이 input.shown으로 정한다). 없으면 기록하지 않는다(시험·예전 호출).
// ready: 이 국가 검토에서 ‘준비 완료’로 체크한 키(화면 상태 그대로). 없으면 준비 상태를 기록하지 않는다(시험·예전 호출).
export function build_snapshot(country: Country, product: ReviewProduct, answers: Answers, texts: Texts,
  title_of: (question: Question) => string = (question) => question.title,
  wording_of?: (question: Question) => SnapshotWording, ready?: ReadyKeys, evidence?: ReadonlyMap<string, EvidenceRef>, hs_notes?: HsReviewNote[]): ReviewSnapshot {
  const sg_facts = sg_reference_for(product).facts;
  const groups = build_checklist(country, product, answers, texts);
  const rows = groups.flatMap((group) => group.rows);
  const code = classification(product, steam_answer(product, answers), country.code);
  const animal = animal_finding(product, answers, country.code === "sg");
  const tasks = rows.flatMap((row) => row.follow_ups ?? []);
  if (code.follow_up) tasks.unshift(code.follow_up);
  const sfa = country.code === "sg" ? sfa_meat_fat_finding(product, answers) : null;
  const egg = country.code === "sg" ? sg_processed_egg_finding(product, answers) : null;
  const heating = rows.find((row) => row.id === "sg_rte_heating");
  const comp = country.code === "fr" ? fr_comp_finding(product, answers, texts) : null;
  const official_row = rows.find((row) => row.official);
  const questions = review_questions(product, country.code, answers);
  const waiting = questions.filter((question) => !answers[question.id]);

  const basis: SnapshotFact[] = [
    { label: "검토 제품", value: product.name },
    { label: "HS 6자리", value: hs_text(product) },
    { label: "현지 품목코드", value: code.title },
    { label: "동물성 원료 관련 서류", value: animal.status },
  ];
  if (sfa) basis.push({ label: "SFA 육류·동물성 유지 평가", value: `${sfa.status} · ${sfa.title}` });
  if (egg) basis.push({ label: "SFA 가공란", value: `${egg.status} · ${egg.title}` });
  if (heating) {
    const fact = sg_facts[sg_heating_purpose];
    const option = fact.options.find((item) => item.value === answers[sg_heating_purpose]);
    basis.push({ label: fact.label, value: option?.label ?? "미답" });
  }
  if (comp) basis.push({ label: "EU 복합식품 COMP", value: `${comp.status} · ${comp.title}` });

  const parts = product.parts.map((part) => {
    const reply = answers[part.question_id];
    const meat_fat = country.code === "sg" ? answers[meat_fat_question_id(part)] : undefined;
    const lines = [`원재료 · ${recorded(part.ingredients) || "미확인"}`, `동물성 원료 · ${recorded(part.animal_field) || "미확인"}`];
    // 증숙: 대상 떡마다 그 떡의 질문 ID(대상 1개 steam · 여러 개 구성품별, #23)의 답을 적는다.
    const steam_reply = answers[steam_question_id(product, part)];
    if (part.steamed.kind !== "absent" || product.steam_parts.includes(part)) lines.push(`공장 증숙 여부 · ${steam_label(part.steamed)}`);
    if (steam_question_needed(product, part) && steam_reply) lines.push(`이번 검토 답변(증숙) · ${steam_reply_labels[steam_reply]}`);
    if (reply) lines.push(`이번 검토 답변 · ${answer_labels[reply]}`);
    if (meat_fat && (part.animal ?? reply) === "yes") lines.push(`이번 검토 답변(SFA) · ${meat_fat_labels[meat_fat]}`);
    if (part.egg === "yes") lines.push("달걀 원료 · 원재료 알류 표시(확인됨)");
    if (country.code === "sg") {
      // 가공란 규칙 답(지금 질문 목록에 있는 답만): 사실 이름 · 선택지 문구
      const index = product.parts.indexOf(part);
      for (const fact_id of ["egg_ingredient", "egg_item_form", "egg_salted_preserved"]) {
        const id = fact_question_id(product, fact_id, target_of(index));
        const value = id ? answers[id] : undefined;
        if (value && questions.some((question) => question.id === id)) {
          lines.push(`이번 검토 답변(SFA 가공란) · ${sg_facts[fact_id].label} · ${sg_facts[fact_id].options.find((option) => option.value === value)?.label ?? value}`);
        }
      }
    }
    // 같은 이름 구성품은 제품 화면 순서의 번호를 붙인 이름(label, #23)으로 남겨 이력에서도 구별한다.
    return { name: numbered_name(part), amount: `${part.amount} ${part.unit} × ${part.quantity}`, lines };
  });

  const answered = questions.filter((question) => answers[question.id]).map((question) => {
    const value = answers[question.id]!;
    const inputs = (question.inputs ?? [])
      .filter((item) => (!item.when || item.when.includes(value)) && (texts[item.id] ?? "").trim())
      .map((item) => ({ label: item.label, value: input_value_label(item, texts[item.id]!.trim()) }));
    const wording = wording_of?.(question);
    return { label: question.label, ...(question.part && question.topic ? { part: question.part, topic: question.topic } : {}), question: title_of(question), answer: question.options.find((option) => option.value === value)?.label ?? value, inputs,
      ...(wording ? { wording } : {}) };
  });

  // 체크할 수 있는 항목에 그 순간의 체크 여부를 붙인다(행 단위 → row.ready, 서류 단위 → documents[].ready).
  //   대상 범위가 있는 서류는 범위까지 같은 기록만 체크로 본다(ready_checks.ts). 서류의 targets(구성품 질문 ID)는 화면이 체크 기록을 만들 때 쓴다.
  //   증빙은 같은 항목의 기록(entry)으로 찾는다(evidence: 기록 → 파일). 체크 기록이 없어도(ready 없음) 증빙은 붙인다.
  const checked = ready ? new Set(ready) : null;
  const with_ready = (row: SnapshotRow): SnapshotRow => {
    const items = checked || evidence?.size ? ready_items(row) : [];
    if (!items.length) return row;
    const entry = new Map(items.map((item) => [item.key, item.entry]));
    const marks = (key: string) => {
      const value = entry.get(key);
      if (value === undefined) return {};
      const file = evidence?.get(value);
      return { ...(checked ? { ready: checked.has(value) } : {}), ...(file ? { evidence: { id: file.id, name: file.name } } : {}) };
    };
    if (row.documents?.length) return { ...row, documents: row.documents.map((doc) => (doc.id ? { ...doc, ...marks(ready_key(row.id, doc.id)) } : doc)) };
    return { ...row, ...marks(row.id) };
  };
  const snapshot_rows = (list: ChecklistRow[]): SnapshotRow[] => list.map(({ needs, ...row }) => {
    const need = row_waiting_questions({ id: row.id, needs }, waiting, questions);
    return with_ready(need.length
      ? { ...row, waiting: need.map(({ question, input, target }) => ({ label: question.label, text: input ? `${input.label} 입력` : title_of(question), target })) }
      : row);
  });

  return {
    v: 1,
    product: { code: product.code, name: product.name },
    country: { code: country.code, name: country.name },
    hs: { stage: hs_stage(product), text: hs_text(product) },
    ...(hs_notes?.length ? { hs_notes: draft_hs_candidates(hs_notes, product.hs6 ?? null) } : {}),
    basis,
    reasons: [code.reason, animal.reason, ...(sfa ? [sfa.reason] : []), ...(egg ? [egg.reason] : []), ...(heating ? [heating.reason] : []), ...(comp ? [comp.reason] : [])],
    classification_source: classification_source(country, product),
    tasks,
    facts: [
      { label: "HS 6자리", value: product.hs.kind === "registered" ? `${product.hs.value} · ${product.hs.status_label}` : hs6_state_label(product.hs) },
      { label: "보관 조건", value: recorded(product.storage) || "미확인" },
      { label: "완제품 제조국", value: recorded(product.made_in) || "미확인" },
      ...(country.code === "sg" && answers[small_amount_question_id]
        ? [{ label: "완제품 답변(SFA)", value: questions.find((item) => item.id === small_amount_question_id)?.options.find((option) => option.value === answers[small_amount_question_id])?.label ?? "" }]
        : []),
      ...(country.code === "sg" && answers[sg_facts.egg_import_unit.question_kind] && questions.some((item) => item.id === sg_facts.egg_import_unit.question_kind)
        ? [{ label: "완제품 답변(SFA 가공란 · 수입 단위)", value: sg_facts.egg_import_unit.options.find((option) => option.value === answers[sg_facts.egg_import_unit.question_kind])?.label ?? "" }]
        : []),
    ],
    parts,
    answers: answered,
    unanswered: waiting.map((question) => ({ label: question.label, question: title_of(question) })),
    groups: groups.map((group) => ({ title: group.title, rows: snapshot_rows(group.rows) })),
    official_label: official_row ? official_row.official_label ?? "SFA 공식 규칙" : null,
    pending_count: rows.filter((row) => row_matches(row, "판정 대기")).length,
  };
}

// DB에서 읽은 스냅샷 확인. 화면이 그릴 수 있는 형식이 아니면 null.
export function parse_snapshot(value: unknown): ReviewSnapshot | null {
  const item = value as ReviewSnapshot;
  if (!item || typeof item !== "object" || item.v !== 1 || !item.product || !item.country || !Array.isArray(item.groups)) return null;
  if (!item.groups.every((group) => group && typeof group.title === "string" && Array.isArray(group.rows))) return null;
  return item.hs_notes === undefined ? item : { ...item, hs_notes: read_hs_notes(item.hs_notes) };
}
