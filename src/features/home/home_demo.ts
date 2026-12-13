// HOME 시연용 예시 데이터 (2026-12-05 담당자 요청: 기업 담당자에게 HOME을 보여 줄 때 '확인할 알림'이 비어 있지 않게,
// 팀원 누구의 컴퓨터에서 열어도 보이게). '이어서 할 작업' 예시는 2026-12-10 담당자 요청으로 없앰.
// 실제 데이터가 아직 없을 때만 쓴다: 알림 주소가 모두 '연결 전'일 때.
// 탭이 실제 작업·알림을 내보내기 시작하면 그 카드는 자동으로 실제 데이터만 보인다. 저장소·다른 탭에는 영향이 없다.
// 모든 제품·문서 이름은 가상이다. 시각은 '지금'에서 거꾸로 세어 늘 최근으로 보이게 한다.
// 모든 탭이 연결되면 이 파일과 쓰는 곳을 지운다.
export type DemoNotice = { tab: string; label: string; id: string; category: string; title: string; message: string; hours_ago: number; state: "unread" | "read"; link: string };

const ago = (hours: number) => new Date(Date.now() - hours * 60 * 60 * 1000).toISOString();

export function demo_notices(): (DemoNotice & { detected_at: string })[] {
  const list: DemoNotice[] = [
    { tab: "regulations", label: "식품 규제", id: "sfa_additive", category: "규제 변경", title: "싱가포르 SFA 식품첨가물 허용 기준 개정", message: "소르빈산 허용 기준 변경. 해당 제품(컵또떡·또떡EZ)의 원료 배합 확인 필요", hours_ago: 1, state: "unread", link: "/regulations?country=sg" },
    { tab: "products", label: "제품 관리", id: "hs_ez", category: "HS코드 변경", title: "또떡EZ HS코드 표준품명 변경", message: "관세청 표준품명 데이터 변경. 제품의 HS코드 설명 재확인 필요", hours_ago: 4, state: "unread", link: "/products?country=fr" },
    { tab: "labels", label: "라벨링", id: "allergen_fr", category: "라벨 확인 필요", title: "냉또비 프랑스 라벨 알레르기 표시 누락 의심", message: "원재료의 밀(Blé) 표시에 굵은 글씨 강조 누락", hours_ago: 20, state: "unread", link: "/labels?country=fr" },
    { tab: "regulations", label: "식품 규제", id: "eu_mrl", category: "규제 변경", title: "EU 잔류농약 기준(MRL) 개정 예고", message: "냉또비 원료(고춧가루) 관련 기준, 내년 3월부터 변경", hours_ago: 48, state: "read", link: "/regulations?country=fr" },
  ];
  return list.map((notice) => ({ ...notice, detected_at: ago(notice.hours_ago) }));
}

// 메모 예시 (2026-12-14 채채 요청: 시연 때 메모 카드가 비어 보이지 않게). 등록된 메모가 하나도 없을 때만 보이고,
// 메모를 하나라도 쓰면 사라진다. 저장소에 넣지 않으며 체크·수정·삭제는 막혀 있다. 이름은 모두 가상이다.
export type DemoNote = {
  id: string; content: string; country_code: string | null; work_category: "buyer_request" | "issue" | "logistics" | "regulation" | "payment" | "other";
  source_tab: string | null; source_country: string | null; status: "open"; resolved_by: null; resolved_at: null;
  created_by: string; created_at: string; updated_at: string;
};

export function demo_notes(): DemoNote[] {
  const list: { id: string; content: string; country_code: string | null; work_category: DemoNote["work_category"]; source_tab: string | null; hours_ago: number }[] = [
    { id: "buyer_label", content: "바이어 요청: 테스트 떡볶이 개별포장 라벨에 조리 그림 추가 가능한지 다음 주 화요일까지 회신", country_code: "FR", work_category: "buyer_request", source_tab: null, hours_ago: 3 },
    { id: "ship_date", content: "1월 2주 선적분 포워더 견적 2곳 비교 후 확정. 팔레트 28상자 기준", country_code: "SG", work_category: "logistics", source_tab: null, hours_ago: 20 },
    { id: "reg_check", content: "싱가포르 수입자 등록 번호 사본 받아서 체크리스트 증빙에 첨부", country_code: "SG", work_category: "regulation", source_tab: "regulations", hours_ago: 28 },
    { id: "coa_expire", content: "시연용 토마토 떡볶이 시험성적서 유효기간 확인 후 번역본 다시 요청", country_code: null, work_category: "other", source_tab: "certificates", hours_ago: 50 },
  ];
  return list.map(({ hours_ago, id, ...note }) => ({
    ...note, id: `demo:${id}`, source_country: note.country_code ? note.country_code.toLowerCase() : null,
    status: "open", resolved_by: null, resolved_at: null, created_by: "예시", created_at: ago(hours_ago), updated_at: ago(hours_ago),
  }));
}
