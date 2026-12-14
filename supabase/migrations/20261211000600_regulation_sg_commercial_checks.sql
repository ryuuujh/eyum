-- Add the reviewed sources and two commercial checks together. Preserve all other team data.
do $migration$
declare
  current_payload jsonb;
  revision jsonb := $sg_changes${
  "version": "2026-12-11.1",
  "sources": {
    "sfa_prepacked_labelling": {
      "id": "sfa_prepacked_labelling",
      "title": "싱가포르 식품청(SFA) · 사전포장 식품의 영문 필수 표시",
      "url": "https://ask.gov.sg/sfa/questions/cmvhqfpqc01dj2w01vrhm0yrr",
      "section": "Prepacked food: mandatory label information (a)–(g)",
      "quote": [
        "The following mandatory information must be provided in English on the label of a prepacked food:"
      ],
      "checked_on": "2026-12-11"
    },
    "sfa_permit_codes": {
      "id": "sfa_permit_codes",
      "title": "싱가포르 식품청(SFA) · 수입허가의 HS 코드와 SFA 제품코드",
      "url": "https://ask.gov.sg/sfa/questions/cmh4kri1e00dq13ynx750yi7g",
      "section": "Food classification and HS / Competent Authority product codes for import permits",
      "quote": [
        "the Competent Authority product code assigned by SFA for controlled goods.",
        "Singapore adopts the 8-digit level HS Codes"
      ],
      "checked_on": "2026-12-11"
    }
  },
  "commercial_checks": {
    "prepacked_label": {
      "title": "싱가포르 판매용 영문 라벨 확인 (사전포장 판매 시)",
      "owner": "수출자·현지 수입자",
      "timing": "현지 판매 전",
      "instruction": "소비자에게 사전포장 상태로 판매하는지 먼저 확인하세요. 해당하면 최종 영문 라벨의 식품명, 중량순 원재료명, 내용량, 싱가포르 수입자·유통사·대리인 중 해당 업체의 이름과 주소, 원산지, 로트 식별번호를 대조하세요. 잘못 사용하면 안전성이나 섭취 적합성에 영향을 주는 경우에는 사용·취급 방법도 확인하세요.",
      "source_id": "sfa_prepacked_labelling"
    },
    "permit_codes": {
      "title": "수입허가 (CCP) · 신고 전 HS 8자리·SFA 제품코드 확인",
      "owner": "현지 수입자·신고대리인",
      "timing": "선적별",
      "instruction": "싱가포르로 상업용 식품을 반입하기 전에 현지 수입자·신고대리인이 신고용 싱가포르 HS 8자리와 규제품목에 해당하는 SFA 제품코드를 확인한 뒤 TradeNet에서 해당 화물의 수입허가를 신청합니다. ①의 HS 6자리와 8자리 후보만으로 신고코드가 확정되지는 않습니다.",
      "source_id": "sfa_permit_codes"
    }
  }
}$sg_changes$::jsonb;
begin
  select payload into strict current_payload from public.regulation_reference_data
    where country_code = 'sg' and reference_key = 'rules' for update;

  if current_payload->>'version' = revision->>'version' then
    return;
  end if;
  if (current_payload->>'version') is distinct from '2026-12-08.1'
     or jsonb_typeof(current_payload->'sources') is distinct from 'object' then
    raise exception 'Unexpected Singapore rules edition. Review the active payload before applying this update.';
  end if;

  update public.regulation_reference_data
     set payload = current_payload || revision ||
       jsonb_build_object('sources', (current_payload->'sources') || (revision->'sources'))
   where country_code = 'sg' and reference_key = 'rules';
end
$migration$;
