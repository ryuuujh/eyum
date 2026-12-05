// HOME 시연용 예시 데이터 (2026-12-05 담당자 요청: 기업 담당자에게 HOME을 보여 줄 때 '이어서 할 작업'·'확인할 알림'이 비어 있지 않게,
// 팀원 누구의 컴퓨터에서 열어도 보이게).
// 실제 데이터가 아직 없을 때만 쓴다: 작업을 저장하는 탭(공급자)이 하나도 없을 때, 알림 주소가 모두 '연결 전'일 때.
// 탭이 실제 작업·알림을 내보내기 시작하면 그 카드는 자동으로 실제 데이터만 보인다. 저장소·다른 탭에는 영향이 없다.
// 모든 제품·문서 이름은 가상이다. 시각은 '지금'에서 거꾸로 세어 늘 최근으로 보이게 한다.
// 모든 탭이 연결되면 이 파일과 쓰는 곳을 지운다.
import type { WorkItem } from "./work_items_card";

export type DemoNotice = { tab: string; label: string; id: string; category: string; title: string; message: string; hours_ago: number; state: "unread" | "read"; link: string };

const ago = (hours: number) => new Date(Date.now() - hours * 60 * 60 * 1000).toISOString();

export function demo_work_items(): WorkItem[] {
  const item = (work_id: string, work_type: WorkItem["work_type"], product_name: string, country_code: string, hours: number, resume_url: string): WorkItem => ({
    work_id: `demo_${work_id}`,
    work_type,
    title: null,
    product_name,
    country_code,
    status: "in_progress",
    last_action: null,
    last_saved_at: ago(hours),
    resume_url,
  });
  return [
    item("coa_cup", "coa", "컵또떡", "SG", 0.4, "/certificates?country=sg"),
    item("label_cold", "labeling", "냉또비", "SG", 2.5, "/labels?country=sg"),
    item("cipl_ez", "ci_pl", "또떡EZ", "FR", 5, "/export_documents?country=fr"),
    item("decl_cup", "export_declaration", "컵또떡", "SG", 26, "/export_declaration?country=sg"),
    item("coa_cold", "coa", "냉또비", "FR", 50, "/certificates?country=fr"),
  ];
}

export function demo_notices(): (DemoNotice & { detected_at: string })[] {
  const list: DemoNotice[] = [
    { tab: "regulations", label: "식품 규제", id: "sfa_additive", category: "규제 변경", title: "싱가포르 SFA 식품첨가물 허용 기준 개정", message: "소르빈산 허용 기준이 바뀌었습니다. 해당 제품(컵또떡·또떡EZ)의 원료 배합을 확인하세요.", hours_ago: 1, state: "unread", link: "/regulations?country=sg" },
    { tab: "products", label: "제품 관리", id: "hs_ez", category: "HS코드 변경", title: "또떡EZ HS코드 표준품명 변경", message: "관세청 표준품명 데이터가 바뀌어 제품의 HS코드 설명을 다시 확인해야 합니다.", hours_ago: 4, state: "unread", link: "/products?country=fr" },
    { tab: "labels", label: "라벨링", id: "allergen_fr", category: "라벨 확인 필요", title: "냉또비 프랑스 라벨 알레르기 표시 누락 의심", message: "원재료의 밀(Blé) 표시가 굵게 강조되지 않았습니다.", hours_ago: 20, state: "unread", link: "/labels?country=fr" },
    { tab: "regulations", label: "식품 규제", id: "eu_mrl", category: "규제 변경", title: "EU 잔류농약 기준(MRL) 개정 예고", message: "냉또비 원료(고춧가루) 관련 기준이 내년 3월부터 바뀝니다.", hours_ago: 48, state: "read", link: "/regulations?country=fr" },
  ];
  return list.map((notice) => ({ ...notice, detected_at: ago(notice.hours_ago) }));
}
