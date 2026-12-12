// 2026-12-12(담당자 요청 "AI 번역(gpt-4o-mini) · 한국어 역번역 확인 · 법령 적합성 미확인 · 원재료·첨가물 검토 사항 참조 < 이딴것도 넣지마"):
// 라벨 문구 수정 팝업에는 사유(row.reason) 중 할 일이 담긴 조각만 보여 준다.
// 모든 AI 줄에 똑같이 붙는 상투 조각(번역 모델·역번역 확인·법령 적합성 미확인·검토 사항 참조 등)은 화면에서만 뺀다.
// row.reason 값 자체는 그대로 둔다(검토 목록·저장본·시험이 이 값을 쓴다).
const boilerplate: RegExp[] = [
  /^AI 번역\(.*\)$/,
  /^한국어 역번역 확인( 필요)?$/,
  /^법령 적합성 미확인$/,
  /검토 사항 참조$/,
  /^제품 관리 등록값$/,
  /^알레르기는 국가 목록 잠정 분류\(AI 번역 없음\)$/,
];

export function popup_reason(reason: string): string {
  return reason.split(' · ').map(s => s.trim()).filter(s => s && !boilerplate.some(r => r.test(s))).join(' · ');
}
