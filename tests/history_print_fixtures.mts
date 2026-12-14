// 이력 PDF 출력 보완(2026-12-09 2차) 시험용 저장 스냅샷. 가상 제품만 쓰고 실제 팀 DB·기업 원본은 쓰지 않는다.
//   - 프랑스 COMP 두 봉지: 냉장 크림 소스 봉지 ‘필수’ + 상온 치즈 분말 봉지 ‘판정 대기’(겹침) / 두 봉지 모두 ‘필수’(겹침 없음).
//   - 싱가포르 가공란 행의 ‘SFA 승인 수출국 목록’ 출처에 저장 당시 근거 위치·주의사항을 둔 A·B, 두 필드가 없는 예전 이력.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { apply_choice, apply_text, empty_input, type ReviewInput } from '../src/features/regulations/review_input.ts';
import { read_product } from '../src/features/regulations/screening.ts';
import { build_snapshot, type ReviewSnapshot } from '../src/features/regulations/review_snapshot.ts';
import { ready_items } from '../src/features/regulations/ready_checks.ts';
import { countries } from '../src/lib/workspace_navigation.ts';
import { virtual_product } from './screen_sim_helpers.mts';

const fr = countries.find((item) => item.code === 'fr')!;
const sg = countries.find((item) => item.code === 'sg')!;

// regulations_eu_composite_test.mts의 two_pouch와 같은 가상 세트(구성품 순서로 봉지 번호 _1·_2)
export function two_pouch_product() {
  const parts = [['떡', '없음'], ['냉장 크림 소스', '있음'], ['상온 치즈 분말', '있음']] as const;
  const fields: any[] = parts.map(([name, animal]) => ({ key: `component.${name}.animal_ingredient`, scope: 'component', component: name,
    field: 'animal_ingredient', value: animal, status: 'confirmed', status_label: 'confirmed', usable: true, wait_label: null }));
  const field = (key: string, value: string) => ({ key: `product.${key}`, scope: 'product', component: null, field: key, value,
    status: 'confirmed', status_label: '확인됨', usable: true, wait_label: null });
  fields.push(field('storage_condition', '냉동'), field('finished_country', '태국'),
    { key: 'export.hs6', value: null, raw: null, status: 'missing', status_label: '미확인', usable: false, wait_label: null });
  return read_product({ code: 'test-print-pouch', name_ko: '시험 떡볶이 세트', components: parts.map(([name]) => ({ name, amount: 1, unit: 'g', quantity: 1 })), fields } as any);
}
const BASIS = '위임규정 (EU) 2022/2292 제20조 CN 목록 대조 · 통관 대리인 확인 메일(가상)';
type Step = [string, string] | [string, string, 'text'];
const run = (steps: Step[], start: ReviewInput = empty_input) =>
  steps.reduce((input, step) => step[2] === 'text' ? apply_text(input, step[0], step[1]) : apply_choice(input, step[0], step[1] as any), start);
const cn = (suffix: string, code: string): Step[] => [[`fr_cn${suffix}`, 'yes'], [`fr_cn_code${suffix}`, code, 'text'], [`fr_cn_basis${suffix}`, BASIS, 'text'], [`fr_cn_exists${suffix}`, 'yes']];
const base: Step[] = [
  ['fr_processed_1', 'yes'], ['fr_processed_2', 'yes'], ['fr_packaging', 'no'],
  ['fr_plant_1', 'yes'], ['fr_character_1', 'yes'], ['fr_temp_1', 'yes'],
  ['fr_plant_2', 'yes'], ['fr_character_2', 'yes'], ['fr_temp_2', 'no'], ['fr_eu_purpose', 'yes'], ['fr_first_entry', 'yes'], ['fr_clearance', 'yes'],
];
// 냉장 소스 봉지만 CN 확인 → 그 봉지 ‘필수’, 상온 분말 봉지 ‘판정 대기’(CN 확인 먼저)
export function fr_mixed_snapshot(): ReviewSnapshot {
  const input = run([...base, ...cn('_1', '19012000')]);
  return build_snapshot(fr, two_pouch_product(), input.answers, input.texts);
}
// 두 봉지 모두 CN 확인·육제품 없음 → 두 봉지 ‘필수’(겹침 없음)
export function fr_both_snapshot(): ReviewSnapshot {
  const input = run([...base, ...cn('_1', '19012000'), ...cn('_2', '19019099'), ['fr_meat_2', 'no'], ['fr_minor_2', 'no']]);
  return build_snapshot(fr, two_pouch_product(), input.answers, input.texts);
}

export const egg_row_id = 'sfa_processed_egg';
export const approved_title = 'SFA 승인 수출국 목록(PDF) · 육류·달걀·달걀 제품';
export const sg_egg_product = () => virtual_product('test-print-egg', '시험 달걀 컵떡', [{ name: '쌀떡', animal: '없음', id: 'c1' }, { name: '시험 소스', animal: '있음', id: 'c2' }]);
// 저장 당시 출처 문구를 바꾼 싱가포르 이력(같은 출처라도 이력마다 저장된 문구가 다를 수 있다 — 규칙 데이터 갱신 전후 저장).
export function sg_source_snapshot(texts: { section?: string | null; note?: string | null; main_section?: string | null; main_note?: string | null }): ReviewSnapshot {
  const snapshot = structuredClone(build_snapshot(sg, sg_egg_product(), { animal_c2: 'yes' } as any, {}));
  const row: any = snapshot.groups.flatMap((group) => group.rows).find((item) => item.id === egg_row_id);
  if (!row) throw new Error('가공란 행 없음');
  const approved = row.more_sources.find((item: any) => item.name === approved_title);
  if (!approved) throw new Error('승인 수출국 출처 없음');
  const set = (target: any, key: 'section' | 'note', value: string | null | undefined) => {
    if (value === null) delete target[key]; else if (value !== undefined) target[key] = value;
  };
  set(approved, 'section', texts.section); set(approved, 'note', texts.note);
  set(row.source, 'section', texts.main_section); set(row.source, 'note', texts.main_note);
  return snapshot;
}
// 예전 이력: 출처에 근거 위치·주의사항 필드가 없던 때의 형태(모든 출처에서 두 필드 제거)
export function strip_source_details<T>(value: T): T {
  const copy: any = structuredClone(value);
  const walk = (item: any) => {
    if (!item || typeof item !== 'object') return;
    if (typeof item.name === 'string' && typeof item.url === 'string') { delete item.section; delete item.note; }
    for (const child of Object.values(item)) walk(child);
  };
  walk(copy);
  return copy;
}

// 싱가포르 준비 상태가 있는 저장 이력(2026-12-09 4차, 화면 그대로 인쇄 시험). 같은 가상 제품·국가.
//   A: 동물성 원료·육류 지방·소량 함유 답 → SFA 평가 자료 묶음 ‘필수’. CI 완료·PL 미완료, SFA 하위 5개 중 공정도·최종 원산지 완료(2/5), 증빙 파일명 2개.
//   B: 같은 답, CI 미완료·PL 완료, SFA 하위 완료 0개(0/5), CI 증빙 교체 파일명.
export const sg_ready_product = () => virtual_product('test-print-cup', '시험 컵떡', [{ name: '쌀떡', animal: '없음', id: 'c1' }, { name: '시험 소스', animal: null, id: 'c2' }]);
const sg_ready_answers: Record<string, any> = { animal_c2: 'yes', sg_meat_fat_c2: 'yes', sg_small_amount: 'yes' };
function ready_entry(snapshot: ReviewSnapshot, key: string) {
  const item = snapshot.groups.flatMap((group) => group.rows).flatMap((row) => ready_items(row)).find((entry) => entry.key === key);
  if (!item) throw new Error(`준비 체크 대상 없음: ${key}`);
  return item.entry;
}
export function sg_ready_snapshot(which: 'A' | 'B'): ReviewSnapshot {
  const probe = build_snapshot(sg, sg_ready_product(), sg_ready_answers, {});
  const flow = ready_entry(probe, 'sfa_meat_fat:meat_fat_flow_chart');
  const origin = ready_entry(probe, 'sfa_meat_fat:meat_fat_origin_final');
  return which === 'A'
    ? build_snapshot(sg, sg_ready_product(), sg_ready_answers, {}, undefined, undefined, ['ci', flow, origin],
      new Map([['ci', { id: 'file-a-ci', name: 'A_상업송장_v1.pdf' }], [flow, { id: 'file-a-flow', name: 'A_공정도_초판.pdf' }]]))
    : build_snapshot(sg, sg_ready_product(), sg_ready_answers, {}, undefined, undefined, ['pl'],
      new Map([['ci', { id: 'file-b-ci', name: 'B_상업송장_교체본.pdf' }]]));
}
