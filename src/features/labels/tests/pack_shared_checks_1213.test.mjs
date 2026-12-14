// 2026-12-13 최유진(담당자 결정):
// 1) 화면 이름에서 A·B를 없앴다 — 내보내기 [전체 내보내기]·[제품 정보만]·[영양 정보만], 분리 출력 면적 칸 이름 "제품 정보"·"영양 정보", 파일 이름 접미사 _제품정보·_영양정보.
// 2) 같은 제품·수출국의 개별포장과 외박스는 입수·총중량만 빼고 내용이 같아, 한 포장에서 [확인]을 체크하면 다른 포장에도 같게 반영한다(포장별 확인 제외).
// 3) "다른 포장 입력값을 이어받았습니다" 안내를 뺐다(이어받기 동작은 그대로).
// 4) 현지 사업자 주소 칸 오른쪽 끝을 주의 문구 칸 오른쪽 선(32rem)에 맞췄다.
// 5) SG 로트 번호를 비웠을 때 입력 화면 체크박스 대신 라벨 LOT 줄을 남겨 두고 그 줄 [확인]에서 "포장에 LOT 식별 표시가 이미 인쇄되어 있음"을 체크한다(식품규정 5(4)(da)).
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { output_checks, output_check_problems, split_output_checks, pick_output_check, pack_specific_checks, shared_checks, check_row_keys } from '../services/output_checks.ts';
import { lot_omission_problem } from '../services/label_output.ts';
import { carry_production, snapshot_on_switch, ensure_ids, initial_production } from '../services/workspace_state.ts';
import { part_file_suffix } from '../services/label_export.ts';

const src = f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const product0 = { source: { item_id: 'fixture' }, date_type: '소비기한' };
const TODAY = '2026-12-13';

test('A·B 이름 없음: 메뉴 3종·분리 출력 면적 칸 이름·출력 확인 제목·파일 이름', () => {
  const head = src('components/label_header.tsx'), ws = src('components/label_workspace.tsx');
  for (const t of ['>전체 내보내기<', '>제품 정보만<', '>영양 정보만<']) assert.ok(head.includes(t), t);
  assert.ok(!/>PDF A|>PDF B/.test(head));
  assert.ok(ws.includes("const part_titles:Record<LabelPart,string>={all:'전체',info:'제품 정보',nutrition:'영양 정보'};"));
  assert.ok(ws.includes('tag=part_titles[part]') && !ws.includes("tag=part==='info'?'A':'B'"));
  assert.ok(ws.includes("{part==='info'?'영양 정보':'제품 정보'} 라벨과 같은 포장에 함께 부착") && !ws.includes("'B(영양정보)'"));
  assert.deepEqual(part_file_suffix, { all: '', info: '_제품정보', nutrition: '_영양정보' });
  assert.ok(src('services/label_export.ts').includes("'영양정보 줄이 없어 영양 정보 라벨을 만들 수 없어요.'"));
});

test('이어받기 안내 문구 없음(이어받기 동작은 그대로)', () => {
  const ws = src('components/label_workspace.tsx');
  assert.ok(!ws.includes('입력값을 이어받았습니다') && !ws.includes('set_inherited'));
  assert.ok(ws.includes('snapshot_on_switch(contexts,pinned,key,to_key,next)'));
});

test('현지 사업자 주소 칸·로트 번호 칸 오른쪽 끝 = 주의 문구 칸 오른쪽 끝(32rem)', () => {
  const css = readFileSync(new URL('../../../app/labels/labels.module.css', import.meta.url), 'utf8');
  assert.ok(css.includes('.precaution_field { margin-top: var(--space_3); max-width: 32rem; }'));
  assert.ok(css.includes('.party_box { max-width: 32rem; }') && css.includes('.party_box .local_row > .w_addr { max-width: none; }'));
  assert.ok(src('components/production_form.tsx').includes('className={`${styles.local_parties} ${styles.party_box}`}'));
  // 로트 번호 칸도 같은 끝선: 제조일·기한·로트 세 칸 + 간격 두 개 = 32rem, 부착 면적 묶음은 늘 다음 줄.
  assert.ok(css.includes('.checked_field { flex: 1 1 8rem; max-width: calc((32rem - 2 * var(--space_3)) / 3); align-content: start; }'));
  assert.ok(css.includes('.row_fields > .area_group { flex-basis: 100%; }'));
});

test('SG LOT: 로트를 비우면 LOT 줄 [확인]이 보이고(필수 확인 표시, 차단 사유는 lot_omission_problem 하나), 체크해야 생략된다', () => {
  for (const pack of ['unit', 'outer']) {
    const checks = output_checks('sg', pack, { sg_nutrition_held: false, sg_lot_empty: true });
    const lot = checks.find(c => c.id === 'sg_lot_printed');
    assert.ok(lot && lot.required === true && lot.label.startsWith('제품 포장에 LOT 식별 표시가 이미 인쇄되어 있음') && lot.basis === '싱가포르 식품규정 5(4)(da)');
    assert.ok(lot.note.includes('배치 번호, 생산 코드'));
    assert.equal(check_row_keys.sg_lot_printed, 'lot');
    assert.deepEqual(split_output_checks(checks, ['product_name', 'lot']).rows.lot.map(c => c.id), ['sg_lot_printed']);
    assert.ok(!output_check_problems(checks, {}).some(p => p.includes('LOT')), '차단 사유는 lot_omission_problem 하나');
    assert.ok(!output_checks('sg', pack, { sg_nutrition_held: false, sg_lot_empty: false }).some(c => c.id === 'sg_lot_printed'), '로트를 입력하면 확인 없음');
    assert.ok(!output_checks('fr', pack, { sg_nutrition_held: false, sg_lot_empty: true }).some(c => c.id === 'sg_lot_printed'), 'FR 해당 없음');
  }
  const sg = { ...initial_production(product0, 'sg', 'unit'), lot_enabled: false };
  assert.ok(lot_omission_problem(product0, 'sg', sg, TODAY));
  assert.equal(lot_omission_problem(product0, 'sg', { ...sg, output_checks: { sg_lot_printed: true } }, TODAY), null);
  assert.ok(lot_omission_problem(product0, 'sg', { ...sg, lot_alternative: true }, TODAY), '예전 저장본 lot_alternative는 읽지 않음(다시 확인)');
  const ws = src('components/label_workspace.tsx');
  assert.ok(ws.includes("context?.lot_enabled===false&&(country_code!=='sg'||!lot_problem)?['lot']:[]"), 'SG는 확인 전까지 빈 LOT 줄을 라벨에 남김');
});

test('포장 간 [확인] 공유: 공통 확인은 이어받고·체크하면 다른 포장에도 반영, 포장별 확인(보관 방법 해당 없음·LOT 인쇄)은 제외', () => {
  assert.deepEqual(pack_specific_checks, ['na_storage', 'sg_lot_printed', 'sg_date_mark', 'sg_date_standard']);
  assert.deepEqual(shared_checks({ fr_date_ddm: true, compound_ingredients: true, na_storage: true, sg_lot_printed: true }), { fr_date_ddm: true, compound_ingredients: true });
  const unit = { ...ensure_ids(initial_production(product0, 'fr', 'unit'), s => s + '-fixture'), output_checks: { compound_ingredients: true, fr_date_ddm: true, na_storage: true } };
  const outer = snapshot_on_switch({ unit }, {}, 'unit', 'outer', 'outer').outer;
  assert.deepEqual(outer.output_checks, { compound_ingredients: true, fr_date_ddm: true });
  assert.deepEqual(carry_production(unit, 'outer').output_checks, outer.output_checks);
  // 묶음(라디오) 선택도 다른 포장에서 같은 규칙으로 바뀐다(DDM → DLC).
  const checks = output_checks('fr', 'outer', { sg_nutrition_held: false });
  assert.deepEqual(pick_output_check(checks, outer.output_checks, 'fr_date_dlc', true), { compound_ingredients: true, fr_date_ddm: false, fr_date_dlc: true });
  const ws = src('components/label_workspace.tsx');
  assert.ok(ws.includes('if(other_key&&contexts[other_key]&&!pack_specific_checks.includes(id))'));
  assert.ok(ws.includes('const shared=pick_output_check(out_checks,other.output_checks,id,on)'));
  assert.ok(ws.includes('[other_key]:bind_check(other,shared,id,source,draft.rows)'));
});
