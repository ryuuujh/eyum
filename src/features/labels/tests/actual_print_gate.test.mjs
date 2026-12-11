// 실제 부착용 PDF 출력 판정(actual_print_gate)과 인쇄 연결 순서. 12/10 박진혁 작성(law_monitor_print_gate.test.mjs)에서 옮김.
// 2026-12-10 최유진(4단계): 자동 법령 조회(law_monitor) 삭제에 따라 법령 상태는 담당자 공식 원문 확인 기록(law_confirm)으로 만든다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
// @ts-expect-error -- 확장자 명시
import { actual_print_gate, legal_font_check } from '../services/actual_print_gate.ts';
// @ts-expect-error -- 확장자 명시
import { is_actual_print } from '../services/label_exact_pdf.ts';
// @ts-expect-error -- 확장자 명시
import { law_confirm_status, new_law_confirm } from '../services/law_confirm.ts';

const T0 = new Date('2026-12-10T00:00:00Z');
const confirmed = (country) => law_confirm_status(new_law_confirm(country, '확인자', T0), country, T0);
const ready = (country, over = {}) => ({ country, signed_in: true, law: confirmed(country), content_blockers: [], dimensions_confirmed: true, fit_ok: true, min_x_height_mm: 1.3, largest_surface_cm2: null, part: 'all', split: null, reviewer: '확인자', legal_check_confirmed: true, ...over });

for (const country of ['fr', 'sg']) {
  test(`${country} 실제 부착용: 법령 확인 기록·모든 조건 충족 시에만 허용`, () => {
    const g = actual_print_gate(ready(country));
    assert.deepEqual([g.allowed, g.blockers], [true, []]);
    assert.equal(is_actual_print(g), true);
  });
  test(`${country} 실제 부착용: 조건 하나라도 빠지면 차단`, () => {
    const cases = {
      '로그인 안 함': { signed_in: false }, '법령 기록 없음': { law: null }, '번역·필수 정보 미완료': { content_blockers: ['미확인 표시 문구 존재'] }, '치수 미확인': { dimensions_confirmed: false },
      '실규격 측정 미통과': { fit_ok: false }, '실규격 측정 미실시': { fit_ok: null }, '담당자 없음': { reviewer: ' ' }, '법령 확인 미완료': { legal_check_confirmed: false },
      '법령 기록 30일 경과': { law: law_confirm_status(new_law_confirm(country, '확인자', T0), country, new Date(T0.getTime() + 31 * 864e5)) },
      '규칙 기준 변경': { law: law_confirm_status({ ...new_law_confirm(country, '확인자', T0), baseline: 'old' }, country, T0) },
    };
    for (const [name, over] of Object.entries(cases)) { const g = actual_print_gate(ready(country, over)); assert.equal(g.allowed, false, name); assert.equal(is_actual_print(g), false, name); }
  });
}

test('글자 크기: FR 일반 1.2 mm, 확인된 소형(<80 cm²)만 0.9 mm · SG는 법정 기준 없이 자체 목표만 구분', () => {
  assert.equal(legal_font_check('fr', 1.19, null).ok, false);
  assert.equal(legal_font_check('fr', 1.2, null).ok, true);
  assert.equal(legal_font_check('fr', 0.95, null).ok, false, '소형 면적 미확인이면 일반 기준');
  assert.equal(legal_font_check('fr', 0.95, 60).ok, true, '소형 확인 시 0.9 mm');
  assert.equal(legal_font_check('fr', 0.85, 60).ok, false);
  assert.equal(legal_font_check('fr', 1.0, 80).ok, false, '80 cm² 이상은 일반 기준');
  assert.equal(legal_font_check('fr', null, null).ok, false, '측정값 없으면 차단');
  const sg = legal_font_check('sg', 1.0, null);
  assert.deepEqual([sg.applies, sg.ok, sg.required_mm], [false, true, null]);
  assert.ok(sg.note.includes('법정 기준 아님'));
  const g = actual_print_gate(ready('sg', { min_x_height_mm: 1.0 }));
  assert.equal(g.allowed, true, 'SG 자체 목표 미달은 차단 사유 아님');
  assert.ok(g.notes.length === 1);
  assert.equal(actual_print_gate(ready('fr', { min_x_height_mm: 1.0 })).allowed, false);
});

test('분리 출력(A·B): 기존 포장 포함 전체 필수 표시사항 확인 없으면 차단, A+B 합본은 불필요', () => {
  for (const part of ['info', 'nutrition']) {
    assert.equal(actual_print_gate(ready('sg', { part })).allowed, false);
    assert.equal(actual_print_gate(ready('sg', { part, split: { same_pack: true, covers_all_mandatory: false, name_and_quantity_same_view: true } })).allowed, false);
    assert.equal(actual_print_gate(ready('sg', { part, split: { same_pack: true, covers_all_mandatory: true, name_and_quantity_same_view: false } })).allowed, true, 'SG는 동일 시야 요건 확인을 요구하지 않음');
    assert.equal(actual_print_gate(ready('fr', { part, split: { same_pack: true, covers_all_mandatory: true, name_and_quantity_same_view: false } })).allowed, false, 'FR은 식품명·내용량 동일 시야 확인 필요');
    assert.equal(actual_print_gate(ready('fr', { part, split: { same_pack: true, covers_all_mandatory: true, name_and_quantity_same_view: true } })).allowed, true);
  }
  assert.equal(actual_print_gate(ready('fr', { part: 'all' })).allowed, true);
});

test('기본 호출(gate 없음)·거짓 객체는 워터마크 유지, 화면의 기존 PDF 메뉴는 gate를 넘기지 않음', () => {
  assert.equal(is_actual_print(undefined), false);
  assert.equal(is_actual_print({ allowed: true, blockers: ['x'] }), false);
  assert.equal(is_actual_print({ allowed: false, blockers: [] }), false);
  const src = fs.readFileSync(new URL('../services/label_exact_pdf.ts', import.meta.url), 'utf8');
  assert.ok(src.includes("export const watermark_text = 'DRAFT - NOT FOR USE'") && src.includes('if (!actual) box.append(watermark)'));
  const caller = fs.readFileSync(new URL('../components/label_workspace.tsx', import.meta.url), 'utf8');
  assert.ok(!/print_label_exact\([^)]*gate/.test(caller));
  // 2026-12-10(3단계): 실제 부착용은 "실제 부착용 PDF" 메뉴 → 출력 확인 칸 → actual.request로만 넘긴다. 기존 PDF 메뉴는 actual 없이 부른다(항상 DRAFT).
  // 2026-12-11(담당자 결정): 정보용(DRAFT) PDF 메뉴를 뺐다 → 메뉴는 출력 확인 칸(actual)만 연다. 워터마크 경로(actual 없음)는 함수에 남아 있지만 메뉴에서 부르지 않는다.
  assert.ok(caller.includes('part,actual?.request,') && !caller.includes('on_pdf_exact=') && caller.includes('on_pdf_actual={part=>{if(!key)return;set_actual_open('));
});

test('실제 부착용 연결: 인쇄 호출 전에 같은 복사본 측정값으로 판정하고, 불허면 인쇄 창을 열지 않는다', () => {
  const src = fs.readFileSync(new URL('../services/label_exact_pdf.ts', import.meta.url), 'utf8');
  const fn = src.slice(src.indexOf('export async function print_label_exact'));
  assert.ok(fn.indexOf('actual_request.evaluate') > 0 && fn.indexOf('actual_request.evaluate') < fn.indexOf('window.print()'));
  assert.ok(fn.includes('if (!is_actual_print(gate)) return { ok: false, reason: `PDF 출력 차단'));
  assert.ok(fn.indexOf('check_exact_fit(') < fn.indexOf('actual_request.evaluate'), '측정 통과 후 판정');
  assert.ok(!fn.slice(0, fn.indexOf('actual_request.evaluate')).includes('window.print()'));
});

test('자동 법령 조회 코드는 삭제됨(4단계): 서비스·라우트 없음, 화면은 담당자 확인 기록만', () => {
  for (const p of ['../services/law_monitor.ts', '../services/law_view.ts', '../../../app/api/labels/law_check/route.ts']) assert.equal(fs.existsSync(new URL(p, import.meta.url)), false, p);
  const ui = fs.readFileSync(new URL('../components/review_result.tsx', import.meta.url), 'utf8');
  assert.ok(!ui.includes('law_check') && ui.includes('LawConfirmPanel'));
});
