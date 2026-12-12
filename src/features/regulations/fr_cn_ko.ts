import { createHash } from "node:crypto";
import type { FrCnRow } from "./fr_cn_candidates";

// 같은 'Other'도 세부 설명이 다르므로 코드·공식 품명·세부 설명을 함께 대조한다.
const reviewed: Record<string, { digest: string; ko: string; detail_ko: string; check: string; prepared_reason?: string; short_name?: string }> = {
  "19019011": {
    digest: "6b51afcbfbc5c999c2c59d07c95387fb92bd8ca1e360195a24f370f56a307ea7",
    ko: "건조 추출물 함량이 중량 기준 90% 이상인 것",
    check: "완제품이 맥아 추출물인지 먼저 확인하세요. 해당하면 건조 추출물 함량이 중량 기준 90% 이상인지 대조하세요.",
    detail_ko: "맥아 추출물 중 건조 추출물 함량이 90% 이상인 제품입니다.",
  },
  "19019019": {
    digest: "f459cc04a0465b2d7767c21f24d7c2bd75c2d9e3cbbda8c520548019544e9e16",
    ko: "기타 맥아 추출물",
    check: "완제품이 맥아 추출물인지 먼저 확인하세요. 해당하면 건조 추출물 함량이 중량 기준 90% 미만인지 대조하세요.",
    detail_ko: "맥아 추출물 중 건조 추출물 함량이 90% 미만인 제품입니다.",
  },
  "19019091": {
    digest: "662087a0fb65327c65de8d6a715c693cecae1abe88bedadd06cbde7ee01b0eca",
    short_name: "유지방·당류·전분 조건이 있는 조제 식료품",
    prepared_reason: "같은 HS 6자리 안에서 곡분·전분 등을 바탕으로 한 조제 식료품의 성분 조건부터 대조할 수 있어요.",
    check: "완제품의 원료 기반과 유지방·자당(전화당 포함)·이소글루코스·포도당·전분의 함유 여부\n유지방 1.5% 미만, 당류·전분 관련 5% 미만 조건 충족 여부\n코코아 무함유 또는 완전 탈지 기준 40% 미만 여부",
    ko: "유지방·자당·이소글루코스·포도당·전분을 함유하지 않거나, 유지방이 1.5% 미만이고 자당(전화당 포함) 또는 이소글루코스, 포도당, 전분이 각각 5% 미만인 조제 식료품. 제0401호부터 제0404호까지의 물품으로 만든 분말형 조제 식료품은 제외합니다.",
    detail_ko: "가루·부순 곡물·거친 가루·전분·맥아 추출물로 만든 조제 식료품입니다. 유지방·자당·이소글루코스·포도당·전분이 없거나, 유지방이 1.5% 미만이고 자당 또는 이소글루코스, 포도당, 전분이 각각 5% 미만이어야 합니다. 코코아는 없거나 완전 탈지 기준 중량의 40% 미만이어야 합니다. 맥아 추출물 자체, 소매용으로 포장한 영유아용 조제품, 제빵용 혼합물·반죽, 제0401호부터 제0404호까지의 밀크·크림·버터밀크·신 우유·사워크림·요구르트·케피르 등으로 만든 분말형 조제품은 제외합니다.",
  },
  "19019095": {
    digest: "3d11046b234846a65dc1d61ee87672123ae59922e7ce1bb346159cdbbe8ad450",
    check: "완제품 자체가 탈지유·유청과 식물성 유지의 분말 혼합물인지, 지방·기름 함량이 중량 기준 30% 이하인지 확인하세요.",
    ko: "탈지유나 유청 또는 이 둘을 식물성 유지와 혼합한 분말형 조제 식료품으로, 유지 함량이 중량 기준 30% 이하인 것",
    detail_ko: "탈지유, 유청 또는 둘 다를 식물성 유지와 섞어 만든 분말형 조제 식료품입니다. 지방과 기름의 함량은 전체 중량의 30% 이하여야 합니다.",
  },
  "19019099": {
    digest: "c662db3316febeeb58f7b1e38d9d1ccf2b9b0818ad22c5101c603d1f73aa9d37",
    ko: "기타 조제 식료품",
    short_name: "기타 조제 식료품",
    prepared_reason: "같은 HS 6자리의 기타 조제 식료품 후보예요. 1901.90.91과 1901.90.95의 적용 여부를 확인한 뒤 대조하세요.",
    check: "코코아가 없거나 완전 탈지 기준으로 곡분·전분 등 기반이면 40% 미만, 제0401~0404호 유제품 기반이면 5% 미만인지\n1901.90.91·95를 포함한 원문의 제외 대상에 해당하는지",
    detail_ko: "다른 항목에 따로 분류되지 않은 조제 식료품입니다. 가루·부순 곡물·거친 가루·전분·맥아 추출물로 만든 조제품은 코코아가 없거나 완전 탈지 기준 중량의 40% 미만이어야 합니다. 제0401호부터 제0404호까지의 밀크·크림·버터밀크·신 우유·사워크림·요구르트·케피르 등으로 만든 조제품은 코코아가 없거나 같은 기준으로 5% 미만이어야 합니다. 맥아 추출물 자체, 소매용으로 포장한 영유아용 조제품, 제빵용 혼합물·반죽, 1901.90.91과 1901.90.95의 물품은 제외합니다.",
  },
};

export function reviewed_fr_cn({ code, description, detail }: Pick<FrCnRow, "code" | "description" | "detail">) {
  const entry = reviewed[code];
  if (!entry) return undefined;
  const digest = createHash("sha256").update(JSON.stringify([description, detail])).digest("hex");
  return digest === entry.digest ? entry : undefined;
}

export function with_fr_cn_translation({ code, description, detail }: FrCnRow): FrCnRow {
  const row = { code, description, detail };
  const entry = reviewed_fr_cn(row);
  return entry ? { ...row, ko: entry.ko, detail_ko: entry.detail_ko, ...(entry.short_name && { short_name: entry.short_name }) } : row;
}
