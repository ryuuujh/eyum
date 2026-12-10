// 12/10 법령 상태 화면 문구(순수 함수). 해시값 대신 확인일·버전·변경 여부를 보여 주고, 조회 실패와 "변경 없음"을 구분한다.
// 조회 성공·변경 없음은 법령 적합성·최신성 승인이 아니다(승인은 담당자 기록 + 생성 규칙 버전 일치가 있어야 함).
export type LawSourceRow = {
  id: string; label: string; url: string; kind: string; version_key: string | null; item_count: number; checked_at: string | null; approved: boolean; error: string | null;
  state: 'first_seen' | 'unchanged' | 'changed' | 'failed' | 'not_checked';
};
export function version_text(row: Pick<LawSourceRow, 'kind' | 'version_key' | 'item_count'>): string | null {
  const k = row.version_key; if (!k) return null;
  if (row.kind === 'eu_celex') return k === 'base' ? '통합본 없음(공포 원문 기준)' : `최신 통합본 ${k}`;
  if (row.kind === 'sso_asat') return `기준일 ${k}`;
  if (row.kind === 'sfa_rss') return `표시 관련 공지 ${row.item_count}건`;
  if (row.kind === 'fr_search') return `표시 관련 항목 ${row.item_count}건`;
  return k;
}
const day = (iso: string | null) => iso ? iso.slice(0, 10) : null;
export function source_line(row: LawSourceRow): { text: string; level: 'ok' | 'warn' | 'info' } {
  if (row.state === 'failed' || (row.state === 'not_checked' && row.error)) return { text: `조회 실패 · ${row.error ?? '원인 미상'} · 변경 여부 알 수 없음`, level: 'warn' };
  if (row.state === 'not_checked') return { text: '조회 기록 없음', level: 'info' };
  const v = version_text(row), d = day(row.checked_at);
  const change = row.state === 'changed' ? '변경 후보 있음' : row.state === 'unchanged' ? '변경 없음' : '최초 확인(비교 이력 없음)';
  return { text: `${[v, d ? `${d} 확인` : null, change].filter(Boolean).join(' · ')}${row.approved ? '' : ' · 미승인'}`, level: row.state === 'changed' ? 'warn' : 'info' };
}
export function summary_text(data: { sources: LawSourceRow[]; candidates: unknown[] } | null, loading: boolean, problem: string | null): string {
  if (loading) return '조회 중';
  if (problem) return problem;
  if (!data) return '조회 불가';
  const failed = data.sources.filter(s => s.state === 'failed' || (s.state === 'not_checked' && s.error)).length;
  const parts = ['미승인', data.candidates.length ? `변경 후보 ${data.candidates.length}건` : failed ? null : '변경 후보 없음'];
  if (failed) parts.push(`조회 실패 ${failed}건`);
  return parts.filter(Boolean).join(' · ');
}

// 12/10(팀 협의 전 보류): 법령 조회 화면 연결은 기본 꺼짐. NEXT_PUBLIC_LABELS_LAW_CHECK=true 로만 켜진다(서버 라우트는 LABELS_LAW_CHECK_ENABLED=true 도 필요).
// 꺼진 상태에서는 화면이 외부·내부 조회를 전혀 하지 않고 공식 원문 링크만 보여 준다. 구현 코드(law_monitor·라우트)는 보존한다.
export const law_check_enabled = (env: Record<string, string | undefined> = { NEXT_PUBLIC_LABELS_LAW_CHECK: process.env.NEXT_PUBLIC_LABELS_LAW_CHECK }): boolean => env.NEXT_PUBLIC_LABELS_LAW_CHECK === 'true';
