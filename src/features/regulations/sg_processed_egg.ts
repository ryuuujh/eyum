// 싱가포르 SFA 공식 규칙 2: 가공란(Processed Eggs)의 승인 출처·위생증명서(규칙 데이터 sg_rules.ts, ID sg_processed_egg 판본 2).
//   - 근거: SFA 품목별 수입 요건(Eggs & Egg Products: ‘Eggs & Egg Products’로 분류되는 수입 품목에 적용, 분류는 SFA 분류 도구로 확인.
//     가공란은 SFA 승인 출처에서만, SFA 수의 조건을 충족하는 제품은 선적마다 수출국 관할 당국 위생증명서, 요건 충족 뒤 수입허가, 공급처의 가공란 표시),
//     분류표(Processed Eggs = 염장·보존, 액상·분말, 삶은 달걀·오믈렛), 해외 시설 승인(승인 수출국·지역의 가공란 시설, 관할 당국이 신청),
//     승인 수출국 목록 PDF(생산국 행의 가공란·염장·보존 열).
//   - 확인할 사실: 구성품별 동물성 원료 → 달걀 원료 → 달걀 자체 형태 → 염장·보존, 그리고 완제품 기준 달걀 제품의 수입 단위(2026-12-05 보완).
//     고명에 달걀 형태가 남아 있다는 답 하나로 완제품의 분류나 서류를 정하지 않는다. 법적 분류를 사용자에게 묻지 않는다.
//   - 판정
//       · 달걀 자체 형태(염장·보존 아님) + 독립 품목으로 수입 → 필수: 제출 서류 위생증명서(선적별), 준비 업무 SFA 승인 시설 확인·가공란 표시 준수.
//       · 조리된 식사의 구성품 → 판정 대기(official): 이 규칙으로 서류를 정하지 않고 수입 품목의 분류를 현지 수입자/SFA로 확인한다.
//       · 수입 단위 ‘정하지 못함’(별도 포장 세트 등) → 판정 대기(official). 해당 없음으로 바꾸지 않는다.
//       · 독립 품목인 염장·보존 달걀 → 판정 대기(official).
//       · 달걀 없음, 또는 다른 원료에 섞여 형태가 남지 않음 → 해당 없음(섞인 경우 분류 확인 안내).
//       · 모름·미답 → 판정 대기(info).
//   - 생산국: 한국 승인표의 A1·o 안내는 완제품 제조국이 대한민국으로 확인된 경우에만 붙인다. 미확인·제3국이면 그 생산국 행을 대조하라고만 안내한다.
//     승인 수출국 목록의 열 정렬은 원본 PDF에서 사람이 대조해야 하므로 ‘읽힘 · 확인 필요’로만 표시한다.
//   - 서류명·준비 주체·시점·종류(제출/준비)·출처는 규칙 데이터에서 가져온다. 원문에 없는 함량 기준은 쓰지 않는다.
import { conflict_follow_up, conflict_note, type Answers, type Applicability, type FollowUp, type ReviewProduct } from "./screening";
import { build_fact_sheet, fact_value, product_target, target_of } from "./sg_rule_engine";
import { sg_rule, sg_reference_for, type RuleSource } from "./sg_rules";
import { ready_targets } from "./part_identity";
import type { SfaDocument } from "./sfa_meat_fat";

// 판정 대기의 종류: 제품 정보가 부족함(info) / 현지 수입자·SFA의 공식 확인이 필요함(official) / 수록한 규정 범위 밖이라 추가 조사(research)
// / 제품 관리 확인값끼리 충돌(conflict, PR #35 후속: 동물성 원료 없음 + 확인된 원재료의 알류)
export type WaitKind = "info" | "official" | "research" | "conflict";
export type SgEggFinding = {
  status: Applicability; wait_kind?: WaitKind; title: string; reason: string; follow_ups: FollowUp[];
  documents: SfaDocument[]; present: string[]; approval?: string;
};



// 완제품 제조국(제품 관리 ‘확인됨’ 값)으로 본 생산국. 한국 전용 안내는 korea일 때만 붙인다.
export type EggOrigin = { kind: "korea" | "other" | "unknown"; value?: string };
export function egg_origin(product: Pick<ReviewProduct, "made_in">): EggOrigin {
  const field = product.made_in;
  const value = field?.status === "confirmed" && field.usable && typeof field.value === "string" ? field.value.trim() : "";
  if (!value) return { kind: "unknown" };
  return /^(대한민국|한국|남한|korea|republic of korea|south korea|kr|kor)$/i.test(value) ? { kind: "korea", value } : { kind: "other", value };
}
function origin_note(origin: EggOrigin, column: "processed" | "salted", approved: RuleSource) {
  if (origin.kind === "korea") {
    return column === "processed"
      ? `SFA 승인 수출국 목록(${approved.page_updated_on} 갱신)에서 한국 가공란 열이 ‘A1’(최소 열처리 조건)로 읽힘 · 열 정렬은 원본 대조 전 · 현지 수입자/SFA 확인 필요`
      : `SFA 승인 수출국 목록(${approved.page_updated_on} 갱신)에서 한국 염장·보존 열이 ‘o’(미승인)로 읽힘 · 열 정렬은 원본 대조 전 · 현지 수입자/SFA 확인 필요`;
  }
  return origin.kind === "other"
    ? `생산국(${origin.value})의 행을 SFA 승인 수출국 목록에서 대조하세요 · 한국 행의 조건은 적용하지 않음`
    : "완제품 제조국이 확인되지 않아 SFA 승인 수출국 목록의 어느 행을 볼지 정하지 못했어요 · 생산국 확인 필요";
}

export function sg_processed_egg_finding(product: ReviewProduct, answers: Answers): SgEggFinding {
  const reference = sg_reference_for(product);
  const approved = reference.sources.sfa_approved_countries;
  if (!product.parts.length) {
    return { status: "판정 대기", wait_kind: "info", title: "구성품 정보 필요", documents: [], present: [],
      reason: "등록된 구성품이 없어 달걀 원료와 그 형태를 판단할 수 없습니다.",
      follow_ups: [{ owner: "제품 담당자", action: "제품 관리에 구성품과 원재료를 등록해 달걀 원료 여부를 확인할 수 있게 하세요." }] };
  }
  const sheet = build_fact_sheet(product, answers);
  const item_form: string[] = [], preserved: string[] = [], mixed: string[] = [];
  // 달걀 자체 형태 구성품(위생증명서·승인 시설 확인의 대상, ③ 준비 완료 체크의 범위. part_identity.ts ready_targets)
  const item_form_parts: ReviewProduct["parts"] = [];
  const conflict: ReviewProduct["parts"] = []; // 제품 관리 확인값 충돌: 이 구성품만으로는 가공란 적용 여부를 정하지 않는다
  const animal_unknown: string[] = [], egg_unknown: string[] = [], form_unknown: string[] = [], preserved_unknown: string[] = [];
  product.parts.forEach((part, index) => {
    const target = target_of(index);
    const value = (fact: string) => fact_value(sheet, fact, target);
    const name = part.display_name;
    if (part.animal_egg_conflict) { conflict.push(part); return; }
    const animal = value("animal_ingredient");
    if (animal === "no") return;
    if (animal !== "yes") { animal_unknown.push(name); return; }
    const egg = value("egg_ingredient");
    if (egg === "no") return;
    if (egg !== "yes") { egg_unknown.push(name); return; }
    const form = value("egg_item_form");
    if (form === "no") { mixed.push(name); return; }
    if (form !== "yes") { form_unknown.push(name); return; }
    const salted = value("egg_salted_preserved");
    if (salted === "no") { item_form.push(name); item_form_parts.push(part); }
    else if (salted === "yes") preserved.push(name);
    else preserved_unknown.push(name);
  });
  // 달걀 자체 형태가 하나라도 있으면 묻는 완제품 사실(수입 단위). 없으면 undefined.
  const unit = fact_value(sheet, "egg_import_unit", product_target);
  const origin = egg_origin(product);

  const reasons: string[] = conflict.map(conflict_note);
  const pending: FollowUp[] = conflict.length ? [conflict_follow_up(conflict)] : [];
  if (animal_unknown.length) {
    reasons.push(`${animal_unknown.join(", ")}은(는) 동물성 원료 유무가 확인되지 않았습니다.`);
    pending.push({ owner: "원료 공급처", action: `${animal_unknown.join(", ")}에 동물성 원료가 있다면 달걀이 들어가는지도 함께 확인하세요.` });
  }
  if (egg_unknown.length) {
    reasons.push(`${egg_unknown.join(", ")}은(는) 달걀 원료 여부가 확인되지 않았습니다.`);
    pending.push({ owner: "원료 공급처", action: `${egg_unknown.join(", ")}의 원재료 표시(알류)나 원료 명세서로 달걀 원료 여부를 확인하세요.` });
  }
  if (form_unknown.length) {
    reasons.push(`${form_unknown.join(", ")}은(는) 달걀이 자체 형태(삶은 달걀·지단·액상·분말)로 들어가는지 확인되지 않았습니다.`);
    pending.push({ owner: "제조사", action: `${form_unknown.join(", ")}의 제조 공정표로 달걀이 자체 형태인지, 다른 원료에 섞였는지 확인하세요.` });
  }
  if (preserved_unknown.length) {
    reasons.push(`${preserved_unknown.join(", ")}은(는) 염장·보존 달걀인지 확인되지 않았습니다.`);
    pending.push({ owner: "제조사", action: `${preserved_unknown.join(", ")}의 달걀이 염장·보존 달걀인지 제조 공정표로 확인하세요.` });
  }
  const egg_form = [...item_form, ...preserved, ...preserved_unknown];
  if (egg_form.length && unit === undefined) {
    reasons.push("달걀 제품을 독립 품목으로 수입하는지, 조리된 식사의 구성품인지 확인되지 않았습니다.");
    pending.push({ owner: "수출 담당자", action: "포장 단위와 상업송장 품명으로 달걀 제품이 독립 품목인지, 조리된 식사의 구성품인지 확인하세요." });
  }
  const mixed_note: FollowUp[] = mixed.length ? [{ owner: "현지 수입자", action: `${mixed.join(", ")}은(는) 달걀이 다른 원료에 섞여 있다고 답했어요. 이런 제품의 분류는 SFA 원문에 없어 가공식품(Processed Food)으로 수입할 수 있는지 확인하세요.` }] : [];
  const later = reasons.length ? ` ${reasons.join(" ")}` : "";
  const classify_task = (names: string): FollowUp => ({ owner: "현지 수입자",
    action: `${names}이(가) 든 이 완제품이 ‘Eggs & Egg Products’로 분류되는지 SFA 분류 도구(Food and Related Products Classification Tool)나 SFA 문의로 확인하세요. 가공식품 코드표에 조리된 달걀이 든 식사 코드(1224)가 따로 있다는 안내가 있으나 원본은 대조 전이에요.` });

  // 조리된 식사의 구성품 → 이 규칙으로 서류를 정하지 않는다
  if (egg_form.length && unit === "no") {
    const names = egg_form.join(", ");
    return {
      status: "판정 대기", wait_kind: "official", title: "조리된 식사의 구성품 · 품목 분류 현지 수입자/SFA 확인 필요", present: [], documents: [],
      reason: `${names}에 달걀이 자체 형태로 들어가지만, 달걀 제품을 독립 품목이 아니라 조리된 식사의 구성품으로 수입한다고 답했습니다. SFA의 가공란 수입 요건은 ‘Eggs & Egg Products’로 분류되는 수입 품목에 적용되고, 분류는 SFA 분류 도구로 확인하라고 안내합니다. 고명의 형태만으로 완제품의 분류를 정할 수 없어 이 규칙의 위생증명서·시설 승인 서류를 필수로 표시하지 않습니다. 완제품의 분류와 그에 따른 요건을 현지 수입자를 통해 SFA에 확인하세요.${later}`,
      follow_ups: [classify_task(names), ...pending, ...mixed_note],
    };
  }
  // 수입 단위를 정하지 못함(별도 포장 세트 등) → 불확실함을 그대로 남긴다
  if (egg_form.length && unit === "unknown") {
    const names = egg_form.join(", ");
    return {
      status: "판정 대기", wait_kind: "official", title: "달걀 제품의 수입 단위·분류 현지 수입자/SFA 확인 필요", present: [], documents: [],
      reason: `${names}에 달걀이 자체 형태로 들어가지만, 달걀 제품을 독립 품목으로 수입하는지 조리된 식사의 구성품인지 정하지 못했다고 답했습니다(별도 포장 세트 등). 가공란 수입 요건의 적용 여부는 수입 품목의 분류에 달려 있어, 현지 수입자를 통해 SFA에 수입 단위와 분류를 확인하기 전까지 판정을 보류합니다.${later}`,
      follow_ups: [{ owner: "현지 수입자", action: `${names}의 포장·거래 단위(별도 포장 세트 여부)를 SFA에 설명하고, 달걀 제품이 ‘Eggs & Egg Products’로 따로 분류되는지 확인하세요.` },
        classify_task(names), ...pending, ...mixed_note],
    };
  }

  // 여기부터 egg_form이 있으면 독립 품목(unit yes) 또는 아직 미답(unit undefined)이다.
  if (item_form.length && unit === "yes") {
    const names = item_form.join(", ");
    const official: FollowUp[] = preserved.length ? [{ owner: "현지 수입자", action: `${preserved.join(", ")}의 염장·보존 달걀은 승인 수출국 목록의 별도 열이에요. ${origin_note(origin, "salted", approved)}. 수입 가능 여부를 SFA에 먼저 확인하세요.` }] : [];
    const origin_task: FollowUp = origin.kind === "korea"
      ? { owner: "현지 수입자", action: `위생증명서 등 요건을 갖춘 뒤 선적별 수입허가(TradeNet)를 신청하세요. ${origin_note(origin, "processed", approved)}.` }
      : { owner: "수출 담당자·현지 수입자", action: `위생증명서 등 요건을 갖춘 뒤 선적별 수입허가(TradeNet)를 신청하세요. ${origin_note(origin, "processed", approved)}.` };
    return {
      status: "필수", title: "가공란 위생증명서 제출 · 승인 시설·표시 준비", present: item_form,
      documents: sg_rule("sg_processed_egg", reference)!.documents.map((doc) => ({ id: doc.id, kind: doc.kind ?? "submit", name: doc.name, owner: doc.owner, timing: doc.timing,
        reference: doc.id === "egg_accredited_source" ? origin_note(origin, "processed", approved) : undefined,
        // 위생증명서·승인 시설 확인은 달걀 자체 형태 구성품에 대한 서류다. 표시 요건 확인은 제품 단위로 둔다.
        ...(doc.id === "egg_health_certificate" || doc.id === "egg_accredited_source" ? { targets: ready_targets(product, item_form_parts) } : {}) })),
      approval: "SFA 승인 시설 등록·위생증명서 발급 · 아직 확인되지 않음 (수출국 관할 당국·SFA 확인 전)",
      reason: `${names}에 달걀이 자체 형태(삶은 달걀·지단·액상·분말 등)로 들어가고 염장·보존 달걀이 아니며, 달걀 제품을 독립 품목으로 수입한다고 확인했습니다. SFA 품목별 수입 요건(Eggs & Egg Products)은 가공란을 SFA 승인 출처에서만 수입하도록 하고, SFA 수의 조건을 충족하는 제품은 선적마다 수출국 관할 당국의 위생증명서를 동봉하게 합니다. 이 요건을 갖춘 뒤 선적별 수입허가를 신청합니다.${official.length ? ` ${preserved.join(", ")}은(는) 염장·보존 달걀이라 수입 가능 여부를 따로 확인해야 합니다.` : ""}${later ? `${later} 확인 결과에 따라 대상 구성품이 늘어날 수 있습니다.` : ""}`,
      follow_ups: [
        { owner: "제조사·수출국 관할 당국", action: `제출 서류: ${names}에 대해 선적마다 수출국 관할 당국의 위생증명서를 발급받으세요(SFA와 합의된 형식).` },
        { owner: "제조사·수출국 관할 당국", action: `준비 업무: ${names}을(를) 만든 시설이 SFA 승인 가공란 시설인지 Accreditation Database for Overseas Sources로 확인하세요(승인 신청은 관할 당국이 SFA에).` },
        { owner: "제조사", action: "준비 업무: 가공란 표시 요건을 지켰는지 확인하세요." },
        origin_task, ...official, ...pending, ...mixed_note,
      ],
    };
  }
  if (preserved.length && unit === "yes") {
    return {
      status: "판정 대기", wait_kind: "official", title: "염장·보존 달걀 · 수입 가능 여부 현지 수입자/SFA 확인 필요", present: preserved, documents: [],
      reason: `${preserved.join(", ")}에 염장·보존 달걀이 들어가고 독립 품목으로 수입한다고 확인했습니다. SFA 분류표는 염장·보존 달걀도 가공란으로 들지만, 승인 수출국 목록은 염장·보존 달걀을 별도 열로 나눕니다(${origin_note(origin, "salted", approved)}). 수입 가능 여부와 필요한 서류를 현지 수입자를 통해 SFA에 확인해야 합니다.${later}`,
      follow_ups: [{ owner: "현지 수입자", action: `${preserved.join(", ")}의 염장·보존 달걀 수입 가능 여부를 SFA에 먼저 확인하세요. ${origin_note(origin, "salted", approved)}.` }, ...pending, ...mixed_note],
    };
  }
  if (pending.length) {
    // 충돌한 구성품이 있으면 ‘제품 정보 불일치’로 판정 대기(해당 없음·필수로 확정하지 않는다). 다른 구성품의 미확인 항목도 함께 남긴다.
    return {
      status: "판정 대기", wait_kind: conflict.length ? "conflict" : "info",
      title: conflict.length ? "제품 정보 불일치 · 판정 대기" : "달걀 원료·형태·수입 단위 확인 필요", present: [], documents: [],
      reason: `${reasons.join(" ")} 확인되면 이 가공란 규칙의 적용 여부가 정해집니다.`,
      follow_ups: [...pending, ...mixed_note],
    };
  }
  if (mixed.length) {
    return {
      status: "해당 없음", title: "달걀이 다른 원료에 섞임 · 분류는 현지 수입자 확인", present: [], documents: [],
      reason: `${mixed.join(", ")}에 달걀이 들어가지만 다른 원료에 섞여 달걀 형태가 남지 않는다고 답했습니다. SFA 분류표의 가공란 사례(삶은 달걀·오믈렛, 액상·분말 달걀, 염장·보존 달걀)에 해당하지 않아 이 규칙의 서류는 적용하지 않습니다. 이런 제품의 분류는 원문에 없으므로 현지 수입자 확인을 남깁니다.`,
      follow_ups: mixed_note,
    };
  }
  return {
    status: "해당 없음", title: "달걀 원료 없음", present: [], documents: [], follow_ups: [],
    reason: "동물성 원료가 없거나 달걀이 들어가지 않는다고 확인해 이 가공란 규칙은 적용되지 않습니다. 다른 서류와 검사 요건은 각각의 기준으로 판단합니다.",
  };
}

// 수록 규칙 밖 동물성 원료: 동물성 원료가 ‘있음’인데 육류·유지도 아니고 달걀도 아닌 구성품(예: 수산물·유제품·꿀).
// 지금 수록한 두 규칙으로는 서류를 판단할 수 없어 ‘추가 조사 필요’로 표시한다(서류 없음으로 표시하지 않는다).
export function sg_uncovered_animal(product: ReviewProduct, answers: Answers): string[] {
  const sheet = build_fact_sheet(product, answers);
  return product.parts.flatMap((part, index) => {
    const target = target_of(index);
    return fact_value(sheet, "animal_ingredient", target) === "yes" && fact_value(sheet, "meat_or_animal_fat", target) === "no"
      && fact_value(sheet, "egg_ingredient", target) === "no" ? [part.display_name] : [];
  });
}
