import "server-only";
import { lookup_fr_cn } from "./fr_cn_candidates";
import { lookup_sg_hs, lookup_sg_hs_database } from "./sg_hs_lookup";
import { get_regulation_reference, regulation_reference_configured } from "./reference_store";

// 호출자는 먼저 제품 열람 권한을 검사한다. 목록과 비교는 같은 판본과 조회 경로를 쓴다.
export function read_fr_candidates(hs6: string) {
  return lookup_fr_cn(hs6, async heading => {
    if (regulation_reference_configured()) return get_regulation_reference("fr", "cn_2026_en_" + heading);
    const { default: catalog } = await import("@/features/regulations/data/fr_cn_2026_en.json");
    return catalog[heading as keyof typeof catalog];
  });
}

export function read_sg_candidates(hs6: string) {
  return regulation_reference_configured()
    ? lookup_sg_hs_database(hs6, key => get_regulation_reference("sg", key))
    : lookup_sg_hs(hs6);
}
