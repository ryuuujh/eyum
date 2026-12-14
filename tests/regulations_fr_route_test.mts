// 프랑스 탭 운송 경로·CN·상온 복합식품 판정 회귀 시험(2026-12-07).
//   ① 프랑스 직접 판매 ② 네덜란드 최초 입국 + 프랑스 판매(네덜란드 통관 / 프랑스 통관) ③ EU 경유 제3국행 ④ 경로 미정
//   ⑤ CN 코드와 사용자 답 충돌 ⑥ 상온 육류 / 상온 유제품 / 예외 원료 미확인 ⑦ 교차오염 문구만 있는 제품 ⑧ 예전 초안 복원·기존 이력 열기
// 사례마다 질문, 체크리스트 판정, 서류명, 담당자, 사유를 본다. 모든 제품은 가상 시험 입력이다(실제 기업 제품 정보를 쓰지 않는다).
// node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_fr_route_test.mts
/* eslint-disable @typescript-eslint/no-explicit-any */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { build_checklist } from '../src/features/regulations/checklist.ts';
import { fr_comp_finding } from '../src/features/regulations/eu_composite.ts';
import { apply_choice, apply_text, empty_input, type ReviewInput } from '../src/features/regulations/review_input.ts';
import { encode_draft, restore_drafts } from '../src/features/regulations/review_draft.ts';
import { ready_items } from '../src/features/regulations/ready_checks.ts';
import { build_snapshot, parse_snapshot } from '../src/features/regulations/review_snapshot.ts';
import { SavedResult } from '../src/features/regulations/review_history.tsx';
import { read_product } from '../src/features/regulations/screening.ts';
import { review_questions } from '../src/features/regulations/sfa_meat_fat.ts';

const fr = { code: 'fr', name: '프랑스' } as const;
const sg = { code: 'sg', name: '싱가포르' } as const;
type Part = { name: string; id: string; animal: '있음' | '없음' };
function fixture(parts: Part[], name = '시험 치즈 떡', code = 'test-fr-route') {
  const components = parts.map(({ id, name: part }) => ({ id, name: part, amount: 1, unit: 'g', quantity: 1 }));
  const fields: any[] = parts.map(({ id, name: part, animal }) => ({
    key: `component.${id}.animal_ingredient`, scope: 'component', component_id: id, component: part,
    field: 'animal_ingredient', value: animal, status: 'confirmed', status_label: '확인됨', usable: true, wait_label: null,
  }));
  const product_field = (field: string, value: string) => ({ key: `product.${field}`, scope: 'product', component: null, field,
    value, status: 'confirmed', status_label: '확인됨', usable: true, wait_label: null });
  fields.push(product_field('storage_condition', '냉장'), product_field('finished_country', '대한민국'));
  fields.push({ key: 'export.hs6', value: null, raw: null, status: 'missing', status_label: '미확인', usable: false, wait_label: null });
  return read_product({ code, name_ko: name, components, fields });
}
type A = 'yes' | 'no' | 'unknown' | 'managed';
type Step = [string, A] | [string, string, 'text'];
const run = (list: Step[], start: ReviewInput = empty_input) =>
  list.reduce((input, step) => step[2] === 'text' ? apply_text(input, step[0], step[1]) : apply_choice(input, step[0], step[1] as A), start);
type P = ReturnType<typeof fixture>;
const rows = (product: P, input: ReviewInput) => Object.fromEntries(build_checklist(fr, product, input.answers, input.texts).flatMap((g) => g.rows).map((row) => [row.id, row]));
const ids = (product: P, input: ReviewInput) => review_questions(product, 'fr', input.answers).map((q) => q.id);
const BASIS = '위임규정 (EU) 2022/2292 제20조 CN 목록 대조 · 통관 대리인 확인 메일(가상, 2026-12-07)';
// 2026-12-07 2차: 수입 연도 EU CN 조회 답(fr_cn_exists)을 함께 답한다(형식·유효성·제20조 목록을 따로 본다).
const cn = (code: string, scope: A, basis = BASIS, exists: A = 'yes'): Step[] => [['fr_cn', scope], ['fr_cn_code', code, 'text'], ['fr_cn_basis', basis, 'text'], ['fr_cn_exists', exists]];

// 비상온 치즈 복합식품(떡 + 치즈 소스, 한 제품으로 섞임). 다른 조건은 모두 같고 경로만 바꾼다.
const cheese = () => fixture([{ name: '떡', id: 'rice', animal: '없음' }, { name: '치즈 소스', id: 'cheese', animal: '있음' }]);
const composite: Step[] = [['fr_processed_cheese', 'yes'], ['fr_packaging', 'yes'], ['fr_plant', 'yes'], ['fr_character', 'yes'], ['fr_temp', 'yes'], ...cn('1901 90 99', 'yes')];
const sale = (first: A, clearance: A, state?: string): Step[] => [['fr_eu_purpose', 'yes'], ['fr_first_entry', first],
  ...(state ? [['fr_first_entry_state', state, 'text'] as Step] : []), ['fr_clearance', clearance]];

test('① 프랑스 직접 판매: 경로 질문 3개, COMP 필수 · 프랑스 BCP · DELTA IE·ENS·EORI 필수와 담당자', () => {
  const product = cheese();
  const input = run([...composite, ...sale('yes', 'yes')]);
  // 2026-12-07 2차: 경로 질문은 경로에 따라 달라지는 단위 질문(CN 등)보다 먼저 묻는다(예전 기대값: 마지막 3개).
  const q = ids(product, input);
  assert.deepEqual(q.filter((id) => ['fr_eu_purpose', 'fr_first_entry', 'fr_clearance'].includes(id)), ['fr_eu_purpose', 'fr_first_entry', 'fr_clearance']);
  assert.ok(q.indexOf('fr_clearance') < q.indexOf('fr_plant') && q.indexOf('fr_eu_purpose') < q.indexOf('fr_cn'));
  const r = rows(product, input);
  assert.equal(r.eu_comp.status, '필수');
  assert.equal(r.eu_comp.name, 'EU 복합식품 반입 증명 (COMP·사적증명서·TRANSIT-COMP)');
  // 국경검사 서류 ID는 입국 회원국마다 다르다(comp_bcp_fr). 예전 기대값 comp_bcp는 입국지를 바꿔도 체크·첨부가 따라갔다.
// 2026-12-07 3차: 국경검사 필수(COMP) 단위가 있는 EU 판매는 화물 책임 사업자의 TRACES 사전통지·CHED-P 서류(comp_chedp_<입국지>)가 붙는다.
  assert.deepEqual(r.eu_comp.documents!.map((d) => d.id), ['comp_certificate', 'comp_origin', 'comp_residue', 'comp_bcp_fr', 'comp_chedp_fr']);
  assert.match(r.eu_comp.documents![0].name, /^EU 공식 증명서 COMP \(이행규정 \(EU\) 2020\/2235 부속서 III 제50장\) · 완제품\(시험 치즈 떡\)$/);
  assert.equal(r.eu_comp.documents![0].owner, '생산국 관할 당국 서명 · 수출자 신청');
  assert.match(r.eu_comp.documents![3].name, /프랑스 입국 BCP 검사 필요\(면제 없음\)/);
  assert.equal(r.eu_comp.owner, '수출자·생산국 관할 당국·화물 책임 사업자(현지 수입자·통관 대리인)');
  assert.match(r.eu_comp.reason, /경로: EU 판매 · 최초 입국 프랑스 · 수입통관 프랑스/);
  assert.deepEqual([r.delta.status, r.delta.owner], ['필수', '현지 수입자·신고대리인']);
  assert.match(r.delta.reason, /프랑스에서 수입통관/);
  assert.deepEqual([r.ens.status, r.ens.owner], ['필수', '운송인(계약에 따라 포워더 등)']);
  assert.match(r.ens.reason, /기준: 프랑스/);
  assert.deepEqual([r.eori.status, r.eori.name, r.eori.owner], ['필수', '수입신고인 EORI', '현지 수입자(수입신고인)·신고대리인']);
});

test('② 네덜란드 최초 입국 + 프랑스 판매: 프랑스 직접 판매와 같은 COMP 규칙, BCP는 네덜란드 · 통관지에 따라 DELTA IE만 달라진다', () => {
  const product = cheese();
  const direct = rows(product, run([...composite, ...sale('yes', 'yes')]));
  for (const clearance of ['no', 'yes'] as const) {
    const input = run([...composite, ...sale('no', clearance, '네덜란드')]);
    const r = rows(product, input);
    assert.equal(r.eu_comp.status, '필수', clearance);
    // COMP·원료·잔류물질 서류는 같은 ID, 국경검사 서류만 입국 회원국별 ID(2026-12-07 2차, 예전 기대값: 모든 ID 동일)
    assert.deepEqual(r.eu_comp.documents!.map((d) => d.id), ['comp_certificate', 'comp_origin', 'comp_residue', 'comp_bcp_nl', 'comp_chedp_nl'], clearance);
    assert.equal(r.eu_comp.documents![0].name, direct.eu_comp.documents![0].name, '같은 증명서');
    assert.match(r.eu_comp.documents!.find((d) => d.id === 'comp_bcp_nl')!.name, /네덜란드 입국 BCP 검사 필요/, clearance);
    assert.match(r.eu_comp.units![0].note, /COMP · 네덜란드 입국 BCP/);
    assert.match(r.ens.reason, /기준: 네덜란드/);
    assert.equal(r.eori.status, '필수');
    if (clearance === 'no') {
      assert.equal(r.delta.status, '해당 없음');
      assert.match(r.delta.reason, /다른 EU 회원국에서 수입통관.*DELTA IE 수입신고는 쓰지 않습니다/);
      assert.equal(r.delta.follow_ups![0].owner, '현지 수입자·신고대리인');
    } else {
      assert.equal(r.delta.status, '필수');
    }
    // 준비 완료 체크 키: 경로만 다르고 대상이 같으면 같은 증명서 기록이다. 국경검사 대비만 입국지별 기록
    const entries = ready_items(r.eu_comp as any).map((i) => i.entry);
    const direct_entries = ready_items(direct.eu_comp as any).map((i) => i.entry);
    assert.deepEqual(entries.slice(0, 3), direct_entries.slice(0, 3));
    assert.deepEqual([entries[3], direct_entries[3]], ['eu_comp:comp_bcp_nl', 'eu_comp:comp_bcp_fr']);
  }
  // 2026-12-07 2차: 최초 입국 회원국 이름을 비우거나 EU 밖 국가(한국)를 적으면 입국 장소를 확정하지 않는다(예전 기대값: ‘다른 EU 회원국 입국 BCP’로 확정).
  for (const state of [undefined, '한국', '대한민국(부산)']) {
    const input = run([...composite, ...sale('no', 'no', state)]);
    const r = rows(product, input);
    assert.equal(r.eu_comp.status, '필수', '증명서 요건은 입국지와 무관');
    // 2026-12-07 3차: CHED-P 서류(comp_chedp_open)가 뒤에 붙어 마지막 서류 대신 ID로 찾고, 안내 문구는 미정 이유(unnamed_reason)를 쓴다.
    const open_bcp = r.eu_comp.documents!.find((d) => d.id === 'comp_bcp_open')!;
    assert.match(open_bcp.name, /최초 입국 회원국 BCP\(입국지 미정 · 포워더 확인\)/, String(state));
    assert.ok(r.eu_comp.follow_ups!.some((t) => /입국 회원국이 정해지지 않았습니다\((미정 · 회원국 미선택|미정 · ‘.+’은\(는\) 목록의 EU 회원국과 일치하지 않음)/.test(t.action)), String(state));
    assert.deepEqual(r.ens.needs, ['fr_first_entry_state'], String(state));
    assert.doesNotMatch(r.ens.reason, /기준: 한국/);
  }
});

test('③ EU 경유 제3국행: CN·통관지는 묻지 않고 TRANSIT-COMP 필수, DELTA IE 해당 없음, ENS·EORI는 경유 기준', () => {
  const product = cheese();
  // 2026-12-07 2차: 경유 방식(육상 경유·환적)을 묻는다. 육상 경유만 TRANSIT-COMP·입국 BCP 검사·CHED-P로 확정한다.
  const input = run([...composite, ['fr_eu_purpose', 'no'], ['fr_first_entry', 'no'], ['fr_first_entry_state', '네덜란드', 'text'], ['fr_transit_mode', 'yes']]);
  const q = ids(product, input);
  assert.ok(!q.includes('fr_cn') && !q.includes('fr_cn_exists') && !q.includes('fr_clearance'), 'CN·통관 회원국 질문 없음');
  assert.ok(q.includes('fr_first_entry') && q.includes('fr_transit_mode'));
  const f = fr_comp_finding(product, input.answers, input.texts);
  const r = rows(product, input);
  assert.equal(r.eu_comp.status, '필수');
  assert.equal(f.title, 'TRANSIT-COMP 준비');
  assert.deepEqual(r.eu_comp.documents!.map((d) => d.id), ['transit_comp', 'transit_bcp_nl']);
  assert.match(r.eu_comp.documents![1].name, /경유 화물 국경검사·CHED-P 사전 제출 · 네덜란드 입국 BCP/);
  assert.equal(r.eu_comp.documents![1].owner, '화물 책임 사업자(포워더·운송인)');
  assert.match(r.eu_comp.documents![0].name, /TRANSIT-COMP \(이행규정 \(EU\) 2020\/2235 부속서 III 제52장\)/);
  assert.match(r.eu_comp.reason, /Q&A 1\.22·4\.22/);
  assert.equal(r.delta.status, '해당 없음');
  assert.equal(r.delta.follow_ups![0].owner, '운송인·포워더');
  assert.equal(r.ens.status, '필수');
  assert.match(r.ens.reason, /경유 화물도 대상/);
  // 경유 신고인 EORI는 수입신고인 EORI(eori)와 다른 행 ID(eori_transit)
  assert.equal(r.eori, undefined);
  assert.deepEqual([r.eori_transit.status, r.eori_transit.owner], ['필수', '운송인·포워더(경유 신고인)']);
  // 환적·경유 방식 미정: 판정 대기(환적 요건은 앱이 정하지 않음), 단순 환적은 육상 경유와 다른 업무
  const tranship = rows(product, run([['fr_transit_mode', 'no']], input));
  assert.equal(tranship.eu_comp.status, '판정 대기');
  assert.match(tranship.eu_comp.units![0].note, /같은 항구·공항 환적/);
  assert.ok(tranship.eu_comp.follow_ups!.some((t) => t.owner === '포워더·운송인' && /환적 BCP 관할기관/.test(t.action)));
  assert.equal(tranship.eu_comp.documents, undefined, '환적은 CHED-P·국경검사 서류를 육상 경유처럼 확정하지 않는다');
  assert.match(tranship.ens.reason, /환적 화물도/);
  const mode_open = rows(product, run([...composite, ['fr_eu_purpose', 'no'], ['fr_first_entry', 'yes']]));
  assert.deepEqual([mode_open.eu_comp.status, mode_open.eu_comp.needs], ['판정 대기', ['fr_transit_mode']]);
  // 상온 유제품(육제품 없음) 경유: 반입 증명·TRANSIT-COMP 모두 요구 없음
  const shelf = run([['fr_temp', 'no'], ['fr_meat', 'no']], input);
  assert.ok(!ids(product, shelf).includes('fr_minor'), '경유면 첨가물만 질문 없음');
  const s = fr_comp_finding(product, shelf.answers, shelf.texts);
  assert.equal(s.status, '해당 없음');
  assert.equal(s.title, 'EU 경유 제3국행 · 이 화물에 필요한 복합식품 증명 없음');
  // 상온 육제품 포함 경유: TRANSIT-COMP
  assert.equal(fr_comp_finding(product, run([['fr_meat', 'yes']], shelf).answers, shelf.texts).units[0].certificate, 'TRANSIT-COMP');
});

test('④ 경로 미정: 판매·경유 결과를 함께 보여 주고 누가 무엇을 확인할지 남긴다', () => {
  const product = cheese();
  const open = run(composite);
  assert.ok(ids(product, open).includes('fr_eu_purpose') && !ids(product, open).includes('fr_first_entry'), '최초 입국·통관은 아직 묻지 않음');
  const r = rows(product, open);
  assert.equal(r.eu_comp.status, '판정 대기');
  assert.deepEqual(r.eu_comp.needs, ['fr_eu_purpose']);
  assert.match(r.eu_comp.reason, /EU 판매면 COMP, 경유면 TRANSIT-COMP/);
  assert.ok(r.eu_comp.follow_ups!.some((t) => t.owner === '현지 수입자·수출 담당자' && /EU에서 판매하는지.*경유/.test(t.action)));
  assert.equal(r.eu_comp.timing, '선적 전 운송 경로 확인');
  assert.deepEqual([r.delta.status, r.delta.needs], ['판정 대기', ['fr_eu_purpose']]);
  assert.deepEqual([r.eori.status, r.eori.owner], ['판정 대기', '현지 수입자·포워더']);
  assert.equal(r.ens.status, '필수');
  assert.equal(r.ens.follow_ups![0].owner, '포워더·운송인');
  // ‘모름’으로 답해도 같은 판정 대기(빈 답이 아니므로 이동할 질문은 없다), 최초 입국·통관은 묻지 않는다
  const unknown = run([['fr_eu_purpose', 'unknown']], open);
  assert.ok(!ids(product, unknown).includes('fr_first_entry'));
  assert.equal(rows(product, unknown).eu_comp.status, '판정 대기');
  assert.deepEqual(rows(product, unknown).eu_comp.needs, []);
  // 판매는 확정, 최초 입국·통관 미정: COMP는 필수(입국지와 무관), BCP는 입국지 미정으로 표시하고 포워더 확인을 남긴다
  const sale_only = run([['fr_eu_purpose', 'yes']], open);
  const s = rows(product, sale_only);
  assert.equal(s.eu_comp.status, '필수');
  const open_bcp = s.eu_comp.documents!.find((d) => d.id === 'comp_bcp_open')!;
  assert.match(open_bcp.name, /최초 입국 회원국 BCP\(입국지 미정 · 포워더 확인\)/);
  assert.equal(open_bcp.owner, '현지 수입자·포워더');
  // 2026-12-07 3차: 국경검사 필수(COMP)라 CHED-P 사전통지 서류도 입국지 미정 자리(comp_chedp_open)로 붙는다.
  assert.match(s.eu_comp.documents!.find((d) => d.id === 'comp_chedp_open')!.name, /최초 입국 BCP\(미정\)/);
  assert.ok(s.eu_comp.follow_ups!.some((t) => t.owner === '포워더·현지 수입자'));
  assert.deepEqual([s.delta.status, s.delta.needs], ['판정 대기', ['fr_clearance']]);
  assert.deepEqual(s.ens.needs, ['fr_first_entry']);
});

test('⑤ CN 코드와 답 충돌: CN 1901 90 99 + 같은 근거 + ‘목록 밖’은 해당 없음이 아니라 판정 대기 · HSK 10자리는 EU CN으로 채우지 않는다', () => {
  const product = cheese();
  const route = sale('yes', 'yes');
  const listed = rows(product, run([...composite, ...route]));
  assert.equal(listed.eu_comp.status, '필수');
  const conflict_input = run([['fr_cn', 'no']], run([...composite, ...route]));
  assert.equal(conflict_input.texts.fr_cn_code, '1901 90 99', '범위를 바꿔도 코드·근거는 그대로');
  const c = rows(product, conflict_input);
  assert.equal(c.eu_comp.status, '판정 대기');
  assert.match(c.eu_comp.units![0].note, /CN 1901 90 99는 앱의 제20조 목록 대조에서 목록 해당인데 ‘목록 밖’으로 답해 서로 어긋남/);
  assert.match(c.eu_comp.units![0].cn!, /앱 대조: 제20조 목록 해당\(1901\)/);
  assert.deepEqual(c.eu_comp.needs, ['fr_cn']);
  assert.ok(c.eu_comp.follow_ups!.some((t) => t.owner === '현지 수입자·통관 대리인' && /RTC\/BTI/.test(t.action) && /어느 한쪽을 따르지 않습니다/.test(t.action)));
  assert.equal(c.eu_comp.documents, undefined);
  assert.equal(c.eu_ppao, undefined, '충돌이면 목록 밖 원료 요건으로도 확정하지 않는다');
  // 반대 방향: 목록 밖 코드(0406 10 30)를 ‘해당’으로 답함
  const reverse = rows(product, run([...composite.filter(([id]) => !id.startsWith('fr_cn')), ...cn('0406 10 30', 'yes'), ...route]));
  assert.equal(reverse.eu_comp.status, '판정 대기');
  assert.match(reverse.eu_comp.units![0].note, /목록 밖인데 ‘목록 해당’으로 답해/);
  // 한국 HSK 10자리(가상 값 1234.56-7890): 형식 오류로 두고 앞 8자리를 EU CN으로 쓰지 않는다. 입력값은 그대로 보존
  const hsk = run([...composite.filter(([id]) => !id.startsWith('fr_cn')), ...cn('1234.56-7890', 'yes'), ...route]);
  assert.equal(hsk.texts.fr_cn_code, '1234.56-7890');
  const h = rows(product, hsk);
  assert.equal(h.eu_comp.status, '판정 대기');
  assert.match(h.eu_comp.units![0].cn!, /^EU CN 아님\(한국 HSK 10자리로 보임: 1234\.56-7890\)/);
  assert.match(h.eu_comp.units![0].note, /EU CN 8자리\(한국 HSK 10자리 대신\)/);
  assert.deepEqual(h.eu_comp.needs, ['fr_cn_code']);
  assert.doesNotMatch(JSON.stringify(h), /1234 56 78|12345678/);
  // 근거와 함께 목록 밖으로 확인(코드·답 일치): 복합식품 증명은 해당 없음, 동물성 원료 요건(853/2004 제6조(4))은 별도 필수 행으로 남는다
  const out = rows(product, run([...composite.filter(([id]) => !id.startsWith('fr_cn')), ...cn('0406 10 30', 'no'), ...route]));
  assert.equal(out.eu_comp.status, '해당 없음');
  assert.deepEqual([out.eu_ppao.status, out.eu_ppao.owner], ['필수', '현지 수입자(EU 수입 식품사업자)']);
  assert.match(out.eu_ppao.reason, /853\/2004 제6조\(4\)/);
});

test('⑥ 상온 복합식품: 육류 → COMP, 유제품 → 사적증명서, 예외 원료(젤라틴) 미확인 → 판정 대기 · BCP 면제와 증명서 면제는 따로', () => {
  const product = cheese();
  const shelf = (extra: Step[], code = '1901 90 99') => run([...composite.filter(([id]) => id !== 'fr_temp' && !id.startsWith('fr_cn')), ['fr_temp', 'no'],
    ...cn(code, 'yes'), ...sale('yes', 'yes'), ...extra]);
  // 상온 육제품
  const meat = rows(product, shelf([['fr_meat', 'yes']]));
  assert.ok(!ids(product, shelf([['fr_meat', 'yes']])).some((id) => ['fr_minor', 'fr_bone', 'fr_capsule'].includes(id)));
  assert.deepEqual([meat.eu_comp.status, meat.eu_comp.units![0].certificate], ['필수', 'COMP']);
  assert.match(meat.eu_comp.units![0].note, /육제품·초유 제품 포함/);
  // 상온 유제품(육제품 없음, 첨가물만 아님) → 사적증명서 + 잔류물질 + BCP(면제는 앱이 정하지 않음)
  const dairy = rows(product, shelf([['fr_meat', 'no'], ['fr_minor', 'no']]));
  assert.deepEqual([dairy.eu_comp.status, dairy.eu_comp.units![0].certificate], ['필수', '사적증명서']);
  assert.deepEqual(dairy.eu_comp.documents!.map((d) => d.id), ['private_attestation', 'comp_origin', 'comp_residue', 'comp_bcp_fr']);
  assert.match(dairy.eu_comp.documents![0].name, /^사적증명서 \(이행규정 \(EU\) 2020\/2235 부속서 V, 배치마다\)/);
  assert.match(dairy.eu_comp.owner, /^현지 수입자·수출자/);
  assert.equal(dairy.eu_comp.timing, '선적 전 작성(배치마다)');
  // 2021/630 면제 후보 품목군(CN 1905 90 80, 2026-12-07 3차: 예전 1905 90 90은 2026년 EU CN 목록에 없어 바꿈): 국경검사 표시만 바뀌고 사적증명서는 그대로 필수(증명서 면제 아님)
  const biscuit = rows(product, shelf([['fr_meat', 'no'], ['fr_minor', 'no']], '1905 90 80'));
  assert.equal(biscuit.eu_comp.status, '필수');
  assert.ok(biscuit.eu_comp.documents!.some((d) => d.id === 'private_attestation'));
  assert.match(biscuit.eu_comp.units![0].bcp!, /2021\/630 면제 후보 품목군.*면제는 앱이 정하지 않음/);
  // 첨가물·비타민 D3만 → 제20조(4): 사적증명서 없음, 원료 요건 행은 남김
  const minor = rows(product, shelf([['fr_meat', 'no'], ['fr_minor', 'yes']]));
  assert.equal(minor.eu_comp.status, '해당 없음');
  assert.equal(minor.eu_ppao.status, '필수');
  // 예외 원료(2026-12-07 2차 순서): 젤라틴·콜라겐·고도정제품만 → 첨가물·비타민 D3만인지 → 반추동물 뼈 유래 → 젤라틴 캡슐만인지
  const gel = shelf([['fr_meat', 'managed']]);
  assert.ok(ids(product, gel).includes('fr_minor') && !ids(product, gel).includes('fr_bone'));
  const g0 = rows(product, gel);
  assert.deepEqual([g0.eu_comp.status, g0.eu_comp.needs], ['판정 대기', ['fr_minor']]);
  const gel_ing = run([['fr_minor', 'no']], gel);
  assert.ok(ids(product, gel_ing).includes('fr_bone'));
  const g = rows(product, gel_ing);
  assert.deepEqual([g.eu_comp.status, g.eu_comp.needs], ['판정 대기', ['fr_bone']]);
  assert.equal(g.eu_comp.units![0].check, 'certificate_type');
  assert.equal(g.eu_comp.owner, '원료 공급처');
  const bone_unknown = rows(product, run([['fr_bone', 'unknown']], gel_ing));
  assert.deepEqual([bone_unknown.eu_comp.status, bone_unknown.eu_comp.needs], ['판정 대기', []]);
  // 육제품 여부 ‘모름’: 판정 대기, 원료 공급처가 확인
  const unknown = rows(product, shelf([['fr_meat', 'unknown']]));
  assert.equal(unknown.eu_comp.status, '판정 대기');
  assert.ok(unknown.eu_comp.follow_ups!.some((t) => t.owner === '원료 공급처·제조사'));
  // 식품 안전상 냉장(상온 불가)과 품질 목적 냉장(최저 4°C, 상온 가능)은 다른 경로
  const quality = rows(product, run([['fr_temp', 'managed'], ['fr_min_temp', '4', 'text'], ['fr_meat', 'no'], ['fr_minor', 'no']], shelf([])));
  assert.equal(quality.eu_comp.units![0].certificate, '사적증명서');
  const safety = rows(product, run([['fr_temp', 'yes']], shelf([['fr_meat', 'no'], ['fr_minor', 'no']])));
  assert.equal(safety.eu_comp.units![0].certificate, 'COMP');
  // 구성품별 포장(봉지 단위): 각 봉지가 자기 증명서를 받는다
  const set = fixture([{ name: '떡', id: 'rice', animal: '없음' }, { name: '크림 소스', id: 'cream', animal: '있음' }, { name: '치즈 분말', id: 'powder', animal: '있음' }], '시험 세트');
  const bags = run([['fr_processed_cream', 'yes'], ['fr_processed_powder', 'yes'], ['fr_packaging', 'no'],
    ['fr_plant_cream', 'yes'], ['fr_character_cream', 'yes'], ['fr_temp_cream', 'yes'], ['fr_cn_cream', 'yes'], ['fr_cn_code_cream', '19012000', 'text'], ['fr_cn_basis_cream', BASIS, 'text'], ['fr_cn_exists_cream', 'yes'],
    ['fr_plant_powder', 'yes'], ['fr_character_powder', 'yes'], ['fr_temp_powder', 'no'], ['fr_cn_powder', 'yes'], ['fr_cn_code_powder', '19019099', 'text'], ['fr_cn_basis_powder', BASIS, 'text'], ['fr_cn_exists_powder', 'yes'],
    ['fr_meat_powder', 'no'], ['fr_minor_powder', 'no'], ...sale('yes', 'yes')]);
  const b = rows(set, bags);
  assert.deepEqual(b.eu_comp.units!.map((u) => [u.name, u.certificate]), [['크림 소스 봉지', 'COMP'], ['치즈 분말 봉지', '사적증명서']]);
  assert.match(b.eu_comp.documents![0].name, /· 크림 소스 봉지$/);
  assert.match(b.eu_comp.documents![1].name, /· 치즈 분말 봉지$/);
});

test('⑦ 직접 동물성 원료 없이 교차오염 주의 문구만 있는 제품: COMP 질문 0개, 해당 없음, 비동물성 지정 품목 요건은 별도 판정 대기', () => {
  // 가상 제품: 쌀 과자(우유·계란 ‘같은 제조시설’ 표시만, 원재료에 동물성 원료 없음)
  const snack = fixture([{ name: '쌀 과자', id: 'snack', animal: '없음' }], '시험 쌀 과자', 'test-cross-contact');
  const q = ids(snack, empty_input);
  assert.deepEqual(q, ['fr_eu_purpose'], 'COMP 질문 없음 · 운송 경로만');
  const r = rows(snack, run(sale('yes', 'yes')));
  assert.equal(r.eu_comp.status, '해당 없음');
  assert.match(r.eu_comp.reason, /교차오염.*Q&A 1\.21/);
  assert.equal(r.eu_ppao, undefined);
  assert.equal(r.inspection.status, '판정 대기');
  assert.match(r.inspection.name, /2019\/1793/);
  assert.match(r.inspection.reason, /품목\(CN\), 원산지, 수입 예정일/);
  assert.equal(r.delta.status, '필수');
});

test('⑧ 예전 초안(fr_eu_entry) 복원: 필요한 경로만 다시 묻고 다른 답·체크는 유지 · 기존 저장 이력은 저장 당시 문구로 열린다', () => {
  const product = cheese();
  const fr_flow = (current: string) => ({ reached: 'result' as const, view: 'result' as const, current, index: 0 });
  const legacy = (value: A) => {
    // 지금 코드로 초안을 만들고 경로 답 3개를 예전 합친 질문 하나로 바꾼다(2026-12-07 이전 초안 형태)
    const input = run([...composite, ...sale('yes', 'yes')]);
    const comp_entry = ready_items(rows(product, input).eu_comp as any).find((i) => i.key === 'eu_comp:comp_certificate')!.entry;
    const draft = encode_draft(product, 'fr', input, fr_flow('fr_cn') as any, ['ci', comp_entry].sort());
    draft.answers = [...draft.answers.filter((a) => !['fr_eu_purpose', 'fr_first_entry', 'fr_clearance'].includes(a.q)), { q: 'fr_eu_entry', value }];
    draft.shown = [...(draft.shown ?? []), { q: 'fr_eu_entry', text: '이 화물은 프랑스로 EU에 처음 들어와 EU 시장에서 판매하나요?', by: 'base' } as any];
    return { draft, comp_entry };
  };
  // ‘예’: EU 판매 + 프랑스 최초 입국으로 옮기고 통관 회원국만 다시 묻는다. COMP 체크·CI 체크 유지
  const yes = legacy('yes');
  const restored = restore_drafts(product, [{ country: 'fr', draft: yes.draft, updated_at: '2026-12-06T00:00:00Z' }]);
  assert.deepEqual([restored.input.answers.fr_eu_purpose, restored.input.answers.fr_first_entry, restored.input.answers.fr_clearance], ['yes', 'yes', undefined]);
  assert.equal(restored.input.answers.fr_eu_entry, undefined);
  for (const id of ['fr_processed_cheese', 'fr_packaging', 'fr_plant', 'fr_character', 'fr_temp', 'fr_cn']) assert.ok(restored.input.answers[id], id);
  assert.equal(restored.input.texts.fr_cn_code, '1901 90 99');
  assert.deepEqual(restored.ready.fr, ['ci', yes.comp_entry].sort(), '준비 완료 체크 유지');
  assert.equal(restored.flows.fr!.current, 'fr_clearance');
  assert.equal(restored.flows.fr!.view, 'traits');
  assert.deepEqual(restored.recheck.fr, { changed: 1, unmatched: 0 });
  assert.equal(restored.input.shown?.fr_eu_entry, undefined, '예전 문구를 새 질문에 붙이지 않는다');
  assert.equal(rows(product, restored.input).eu_comp.status, '필수', '통관지 답 전에도 COMP는 필수(입국지·통관지 무관)');
  // ‘아니에요’: 판매/경유를 구별할 수 없어 EU 판매·경유부터 다시 묻는다. 다른 답·체크는 그대로
  const no = restore_drafts(product, [{ country: 'fr', draft: legacy('no').draft, updated_at: '2026-12-06T00:00:00Z' }]);
  assert.equal(no.input.answers.fr_eu_purpose, undefined);
  assert.equal(no.input.answers.fr_temp, 'yes');
  assert.equal(no.flows.fr!.current, 'fr_eu_purpose');
  assert.deepEqual(no.recheck.fr, { changed: 1, unmatched: 0 });
  assert.ok(no.ready.fr!.includes('ci'));
  assert.equal(rows(product, no.input).eu_comp.status, '판정 대기');
  // 싱가포르 초안은 영향 없음
  const sg_draft = encode_draft(product, 'sg', run([['sg_meat_fat_cheese', 'no']]));
  const both = restore_drafts(product, [{ country: 'sg', draft: sg_draft, updated_at: '2026-12-06T00:00:00Z' }, { country: 'fr', draft: legacy('no').draft, updated_at: '2026-12-06T00:00:01Z' }]);
  assert.equal(both.recheck.sg, undefined);
  // 기존 저장 이력: 저장 당시 스냅샷(예전 행 이름·질문 문구·서류)을 그대로 그린다. 지금 판정으로 다시 계산하지 않는다
  const now = build_snapshot(fr, product, run([...composite, ...sale('yes', 'yes')]).answers, run([...composite, ...sale('yes', 'yes')]).texts);
  const old = JSON.parse(JSON.stringify(now));
  for (const group of old.groups) for (const row of group.rows) if (row.id === 'eu_comp') row.name = 'EU 공식 증명서(COMP) 준비 (상온 보관 불가 복합식품)';
  old.answers = old.answers.filter((a: any) => !/EU 판매·경유|최초 입국|수입통관/.test(a.label));
  old.answers.push({ label: 'EU 최초 입국지·판매 목적 · 프랑스(EU)', question: '이 화물은 프랑스로 EU에 처음 들어와 EU 시장에서 판매하나요?', answer: '프랑스로 처음 들어와 EU에서 판매해요', inputs: [] });
  const parsed = parse_snapshot(old)!;
  const html = renderToStaticMarkup(createElement(SavedResult, { snapshot: parsed, filter: '전체', set_filter: () => {} }));
  assert.match(html, /EU 공식 증명서\(COMP\) 준비 \(상온 보관 불가 복합식품\)/);
  assert.match(html, /이 화물은 프랑스로 EU에 처음 들어와 EU 시장에서 판매하나요\?/);
  assert.doesNotMatch(html, /EU 복합식품 반입 증명 \(COMP·사적증명서·TRANSIT-COMP\)/);
});

test('국가·제품 전환: 프랑스 경로 답은 싱가포르 체크리스트에 영향이 없고, 다른 제품에 경로 답을 옮기지 않는다', () => {
  const product = cheese();
  const input = run([...composite, ...sale('no', 'no', '네덜란드')]);
  const sg_rows = build_checklist(sg, product, input.answers, input.texts).flatMap((g) => g.rows);
  assert.ok(!sg_rows.some((row) => ['eu_comp', 'delta', 'ens', 'eori', 'eu_ppao'].includes(row.id)));
  assert.deepEqual(sg_rows.filter((row) => ['ccp', 'uen', 'sfa'].includes(row.id)).map((row) => row.status), ['필수', '필수', '필수']);
  assert.ok(!review_questions(product, 'sg', input.answers).some((q) => q.id.startsWith('fr_')));
  // 다른 가상 제품의 초안(제품 코드가 다름)을 이 제품에 복원하지 않는 것은 저장 단위(제품 코드별)가 보장한다. 여기서는 빈 입력이면 경로 답이 없음을 본다.
  const other = fixture([{ name: '쌀 과자', id: 'snack', animal: '없음' }], '시험 쌀 과자', 'test-other');
  assert.equal(rows(other, empty_input).delta.status, '판정 대기');
});
