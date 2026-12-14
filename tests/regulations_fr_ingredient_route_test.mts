// 프랑스 탭 2차 보완 회귀 시험(2026-12-07): 원료 답 정리·CN 유효성·젤라틴/캡슐/비타민 D3·경로 전환 체크·질문 순서와 육상 경유.
//   1 구성 변경·상위 답 변경 시 육제품·뼈 유래·첨가물·캡슐 답과 문구를 비운다(다른 봉지·CI 체크·저장 이력은 그대로)
//   2 CN: 숫자 8자리 형식 · 수입 연도 EU CN 존재 · 제20조 목록 해당을 따로 본다(정상 목록 안·밖 코드와 없는 코드 짝)
//   3 반추동물 뼈 젤라틴 → COMP + TSE 확인 따로 · 비반추 젤라틴 캡슐만 → 사적증명서 면제 · 일반 젤라틴 원료 → 사적증명서 · 비타민 D3만 → 답 경로와 관계없이 같은 결과
//   4 EU 판매 → 경유 전환, 프랑스 → 네덜란드 입국 변경 시 경로에 종속된 체크·첨부는 따라가지 않고 공통 COMP·CI·저장 이력은 유지
//   5 빈 검토에서 ‘다음’으로 진행: 경로 질문이 먼저, 경유면 CN 질문 0회 · 한국·빈 값은 입국지 미확정 · ENS 원칙/면제 · 육상 경유와 환적 구분
// 모든 제품·코드는 가상 시험 입력이다(실제 기업 제품 정보·혜윰 회신 값을 쓰지 않는다).
// node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_fr_ingredient_route_test.mts
/* eslint-disable @typescript-eslint/no-explicit-any */
import assert from 'node:assert/strict';
import test from 'node:test';
import { build_checklist } from '../src/features/regulations/checklist.ts';
import { fr_why } from '../src/features/regulations/eu_composite.ts';
import { apply_choice, apply_text, empty_input, type ReviewInput } from '../src/features/regulations/review_input.ts';
import { encode_draft, restore_drafts } from '../src/features/regulations/review_draft.ts';
import { prune_for, ready_items } from '../src/features/regulations/ready_checks.ts';
import { build_snapshot, parse_snapshot } from '../src/features/regulations/review_snapshot.ts';
import { read_product } from '../src/features/regulations/screening.ts';
import { review_questions } from '../src/features/regulations/sfa_meat_fat.ts';
import { current_index, next_question, start_flow, type ReviewFlow } from '../src/features/regulations/review_flow.ts';

const fr = { code: 'fr', name: '프랑스' } as const;
type Part = { name: string; id: string; animal: '있음' | '없음' };
function fixture(parts: Part[], name = '시험 상온 떡', code = 'test-fr-ingredient') {
  const components = parts.map(({ id, name: part }) => ({ id, name: part, amount: 1, unit: 'g', quantity: 1 }));
  const fields: any[] = parts.map(({ id, name: part, animal }) => ({
    key: `component.${id}.animal_ingredient`, scope: 'component', component_id: id, component: part,
    field: 'animal_ingredient', value: animal, status: 'confirmed', status_label: '확인됨', usable: true, wait_label: null,
  }));
  const product_field = (field: string, value: string) => ({ key: `product.${field}`, scope: 'product', component: null, field,
    value, status: 'confirmed', status_label: '확인됨', usable: true, wait_label: null });
  fields.push(product_field('storage_condition', '상온'), product_field('finished_country', '대한민국'));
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
const BASIS = '위임규정 (EU) 2022/2292 제20조 CN 목록 대조 · TARIC 조회(가상, 2026-12-07)';
const cn = (suffix: string, code: string, scope: A, exists: A = 'yes'): Step[] =>
  [[`fr_cn${suffix}`, scope], [`fr_cn_code${suffix}`, code, 'text'], [`fr_cn_basis${suffix}`, BASIS, 'text'], [`fr_cn_exists${suffix}`, exists]];
const sale_fr: Step[] = [['fr_eu_purpose', 'yes'], ['fr_first_entry', 'yes'], ['fr_clearance', 'yes']];

// 상온 완제품(떡 + 소스, 한 제품으로 섞임)
const with_sauce = (sauce: Part) => fixture([{ name: '떡', id: 'rice', animal: '없음' }, sauce]);
const cheese_sauce: Part = { name: '치즈 소스', id: 'cheese', animal: '있음' };
const meat_sauce: Part = { name: '육가공 소스', id: 'meat-new', animal: '있음' };
const shelf_whole = (part: string): Step[] => [...sale_fr, [`fr_processed_${part}`, 'yes'], ['fr_packaging', 'yes'], ['fr_plant', 'yes'], ['fr_character', 'yes'], ['fr_temp', 'no'], ...cn('', '1901 90 99', 'yes')];

test('1-가. 상온 완제품의 치즈 소스를 새 ID 육가공 소스로 교체 후 초안 복원: ‘육제품 없음’·첨가물 답과 문구를 비우고 판정 대기 → 육제품 확인 후 COMP 필수', () => {
  const before = with_sauce(cheese_sauce);
  const input = run([...shelf_whole('cheese'), ['fr_meat', 'no'], ['fr_minor', 'no']]);
  const shown = { ...input, shown: { fr_meat: { text: '완제품의 가공 동물성 원료에 육제품이나 초유 제품이 있나요?', by: 'base' }, fr_minor: { text: '첨가물·비타민 D3뿐인가요?', by: 'base' } } } as any;
  const saved_rows = rows(before, input);
  assert.deepEqual([saved_rows.eu_comp.status, saved_rows.eu_comp.units![0].certificate], ['필수', '사적증명서']);
  const attest = ready_items(saved_rows.eu_comp as any).find((i) => i.key === 'eu_comp:private_attestation')!.entry;
  const draft = encode_draft(before, 'fr', shown, { reached: 'result', view: 'result', current: 'fr_minor', index: 0 } as any, ['ci', attest].sort());
  assert.ok(draft.answers.some((a) => a.q === 'fr_meat'), '저장한 초안에는 육제품 답이 있다');
  // 저장한 결과 이력(사적증명서 필수)은 복원과 무관하게 그대로
  const history = parse_snapshot(JSON.parse(JSON.stringify(build_snapshot(fr, before, input.answers, input.texts))))!;

  const after = with_sauce(meat_sauce);
  const restored = restore_drafts(after, [{ country: 'fr', draft, updated_at: '2026-12-07T00:00:00Z' }]);
  for (const id of ['fr_meat', 'fr_minor', 'fr_bone', 'fr_capsule']) {
    assert.equal(restored.input.answers[id], undefined, `${id} 비움`);
    assert.equal(restored.input.shown?.[id], undefined, `${id} 문구 비움`);
  }
  assert.ok(restored.ready.fr!.includes('ci'), 'CI 체크 유지');
  assert.equal(restored.input.texts.fr_cn_code, '1901 90 99', '제품 전체 사실(CN 입력)은 유지');
  // 새 구성품 질문에 답하고(가공 동물성 원료·식물성·특성) 육제품 질문 전: 판정 대기
  const reanswered = run([['fr_processed_meat-new', 'yes'], ['fr_plant', 'yes'], ['fr_character', 'yes']], restored.input);
  assert.ok(ids(after, reanswered).includes('fr_meat'));
  const waiting = rows(after, reanswered);
  assert.equal(waiting.eu_comp.status, '판정 대기');
  assert.deepEqual(waiting.eu_comp.needs, ['fr_meat']);
  // 육제품 확인 → COMP 필수(사적증명서 아님)
  const meat = rows(after, run([['fr_meat', 'yes']], reanswered));
  assert.deepEqual([meat.eu_comp.status, meat.eu_comp.units![0].certificate], ['필수', 'COMP']);
  assert.ok(!meat.eu_comp.documents!.some((d) => d.id === 'private_attestation'));
  // 예전 사적증명서 체크는 지금 보이지 않는 서류의 기록이라 COMP 체크로 옮겨 가지 않는다
  const comp_entry = ready_items(meat.eu_comp as any).find((i) => i.key === 'eu_comp:comp_certificate')!.entry;
  assert.ok(!restored.ready.fr!.includes(comp_entry));
  // 저장 이력은 저장 당시 그대로
  const comp_saved = history.groups.flatMap((g) => g.rows).find((r) => r.id === 'eu_comp')!;
  assert.equal(comp_saved.status, '필수');
  assert.match(JSON.stringify(comp_saved), /사적증명서/);
});

test('1-나. 같은 화면에서 상위 답을 바꾸면 그 단위의 원료 종류 답을 비운다 · 다른 봉지의 답과 CI 체크는 그대로', () => {
  const set = fixture([{ name: '떡', id: 'rice', animal: '없음' }, { name: '크림 소스', id: 'cream', animal: '있음' }, { name: '젤리', id: 'jelly', animal: '있음' }], '시험 세트');
  const bag = (part: string, code: string): Step[] => [[`fr_processed_${part}`, 'yes'], [`fr_plant_${part}`, 'yes'], [`fr_character_${part}`, 'yes'], [`fr_temp_${part}`, 'no'], ...cn(`_${part}`, code, 'yes')];
  let input = run([...sale_fr, ['fr_packaging', 'no'], ...bag('cream', '19019099'), ...bag('jelly', '19012000'),
    ['fr_meat_cream', 'no'], ['fr_minor_cream', 'no'], ['fr_meat_jelly', 'managed'], ['fr_minor_jelly', 'no'], ['fr_bone_jelly', 'no'], ['fr_capsule_jelly', 'no']]);
  input = { ...input, shown: { fr_meat_jelly: { text: '젤리 봉지의 육제품?', by: 'base' }, fr_meat_cream: { text: '크림 봉지의 육제품?', by: 'base' } } } as any;
  assert.deepEqual(rows(set, input).eu_comp.units!.map((u) => u.certificate), ['사적증명서', '사적증명서']);
  // 젤리 봉지의 가공 동물성 원료 답을 바꿨다가 되돌림 → 젤리 봉지의 육제품·첨가물·뼈·캡슐 답과 문구만 비워진다
  const changed = run([['fr_processed_jelly', 'no'], ['fr_processed_jelly', 'yes']], input);
  for (const id of ['fr_meat_jelly', 'fr_minor_jelly', 'fr_bone_jelly', 'fr_capsule_jelly']) assert.equal(changed.answers[id], undefined, id);
  assert.equal(changed.shown?.fr_meat_jelly, undefined);
  assert.deepEqual([changed.answers.fr_meat_cream, changed.answers.fr_minor_cream, changed.shown?.fr_meat_cream?.text], ['no', 'no', '크림 봉지의 육제품?'], '다른 봉지는 그대로');
  // 육제품 답을 바꾸면 그 단위의 첨가물·뼈·캡슐 답, 첨가물 답을 바꾸면 뼈·캡슐 답, 뼈 답을 바꾸면 캡슐 답을 비운다
  const meat_changed = run([['fr_meat_jelly', 'yes']], input);
  assert.deepEqual(['fr_minor_jelly', 'fr_bone_jelly', 'fr_capsule_jelly'].map((id) => meat_changed.answers[id]), [undefined, undefined, undefined]);
  assert.equal(meat_changed.answers.fr_minor_cream, 'no');
  const bone_changed = run([['fr_bone_jelly', 'yes']], input);
  assert.deepEqual([bone_changed.answers.fr_minor_jelly, bone_changed.answers.fr_capsule_jelly], ['no', undefined]);
  // 포장 형태를 바꾸면 모든 단위의 원료 종류 답을 비운다(판정 단위가 바뀐다)
  const repacked = run([['fr_packaging', 'yes']], input);
  assert.ok(!Object.keys(repacked.answers).some((id) => /^fr_(meat|minor|bone|capsule)/.test(id)));
  // CI 체크: 판정이 바뀌어도 CI 기록은 그대로(체크 정리 함수가 지우지 않는다)
  const keys = prune_for('fr', set, changed.answers, changed.texts, ['ci']);
  assert.deepEqual([...keys], ['ci']);
});

test('2. CN: 형식·EU CN 존재·제20조 목록을 따로 본다 — 00000000 + 목록 밖 + 근거만으로 해당 없음이 되지 않는다', () => {
  const product = with_sauce(cheese_sauce);
  const non_shelf = (code: string, scope: A, exists: A = 'yes'): Step[] => [...sale_fr, ['fr_processed_cheese', 'yes'], ['fr_packaging', 'yes'], ['fr_plant', 'yes'], ['fr_character', 'yes'], ['fr_temp', 'yes'],
    ...cn('', code, scope, exists)];
  // 수정 전 재현: 00000000(숫자 8자리 형식은 맞음) + ‘목록 밖’ + 근거 문구
  const zero = rows(product, run(non_shelf('00000000', 'no', 'yes')));
  assert.equal(zero.eu_comp.status, '판정 대기', '없는 코드는 조회했다고 답해도 확정하지 않는다');
  // 2026-12-07 3차: 류 규칙 대신 2026년 EU CN 8자리 전체 목록(eu_cn_2026.ts)과 대조한다.
  assert.match(zero.eu_comp.units![0].cn!, /EU CN 유효성 확인 안 됨\(2026년 EU CN 목록\(이행규정 \(EU\) 2025\/1926 부속서 I/);
  assert.equal(zero.eu_ppao, undefined);
  assert.ok(zero.eu_comp.follow_ups!.some((t) => /TARIC·RITA에서 수입 예정 연도의 EU CN 8자리를 다시 조회/.test(t.action)));
  // 짝: 정상 목록 안 코드(19019099) / 같은 4단위 안의 없는 코드(19019098, 앱 대조표에 없음)
  assert.equal(rows(product, run(non_shelf('1901 90 99', 'yes'))).eu_comp.status, '필수');
  const fake_in = rows(product, run(non_shelf('1901 90 98', 'yes')));
  assert.equal(fake_in.eu_comp.status, '판정 대기');
  assert.match(fake_in.eu_comp.units![0].cn!, /2026년 EU CN 목록\(이행규정 \(EU\) 2025\/1926.*에 없는 코드/);
  // 짝: 정상 목록 밖 코드(0406 10 30, 치즈) / 없는 류의 코드(9999 99 99)
  const out = rows(product, run(non_shelf('0406 10 30', 'no')));
  assert.deepEqual([out.eu_comp.status, out.eu_ppao.status], ['해당 없음', '필수']);
  const fake_out = rows(product, run(non_shelf('9999 99 99', 'no')));
  assert.deepEqual([fake_out.eu_comp.status, fake_out.eu_ppao], ['판정 대기', undefined]);
  // 조회하지 않음 · 조회 안 됨 · 미답: 판정 대기(미답만 그 질문으로 이동)
  assert.equal(rows(product, run(non_shelf('0406 10 30', 'no', 'unknown'))).eu_comp.status, '판정 대기');
  assert.equal(rows(product, run(non_shelf('0406 10 30', 'no', 'no'))).eu_comp.status, '판정 대기');
  const unanswered = rows(product, run(non_shelf('0406 10 30', 'no').filter((s) => s[0] !== 'fr_cn_exists')));
  assert.equal(unanswered.eu_comp.status, '판정 대기');
  assert.deepEqual(unanswered.eu_comp.needs, ['fr_cn_exists']);
  // 코드를 바꾸면 범위 답과 조회 답을 함께 비운다(다른 코드의 조회 결과를 쓰지 않는다)
  const recoded = run([['fr_cn_code', '19012000', 'text']], run(non_shelf('1901 90 99', 'yes')));
  assert.deepEqual([recoded.answers.fr_cn, recoded.answers.fr_cn_exists], [undefined, undefined]);
  // 화면 도움말의 한국 HSK 예시는 가상 값
  assert.match(fr_why.cn, /가상 값 1234\.56-7890/);
  for (const q of review_questions(product, 'fr', run(non_shelf('1901 90 99', 'yes')).answers)) {
    assert.doesNotMatch(`${q.help ?? ''}${JSON.stringify(q.inputs ?? [])}`, /HSK[^.]*\d{4}\.\d{2}-\d{4}(?<!1234\.56-7890)/, q.id);
  }
});

test('3. 상온 젤라틴·콜라겐·비타민 D3: 반추동물 뼈 → COMP + TSE 따로 · 비반추 젤라틴 캡슐만 → 사적증명서 면제 · 일반 젤라틴 원료 → 사적증명서 · D3만 → 같은 결과', () => {
  const product = with_sauce({ name: '젤리 소스', id: 'gel', animal: '있음' });
  const base = shelf_whole('gel');
  const gel = (extra: Step[]) => rows(product, run([...base, ['fr_meat', 'managed'], ['fr_minor', 'no'], ...extra]));
  // 반추동물 뼈 유래 확인 → COMP 필수, TSE 확인은 별도 서류(COMP와 다른 담당)
  const ruminant = gel([['fr_bone', 'yes']]);
  assert.deepEqual([ruminant.eu_comp.status, ruminant.eu_comp.units![0].certificate], ['필수', 'COMP']);
  const docs = ruminant.eu_comp.documents!.map((d) => d.id);
  assert.ok(docs.includes('comp_certificate') && docs.includes('comp_tse'));
  const tse = ruminant.eu_comp.documents!.find((d) => d.id === 'comp_tse')!;
  assert.match(tse.name, /TSE 요건\(규정 \(EC\) 999\/2001\).*COMP와 별도/);
  assert.equal(tse.owner, '원료 공급처·생산국 관할 당국');
  assert.ok(!docs.includes('comp_residue'), '젤라틴·콜라겐은 잔류물질 등재 요건 없음(제20조(3))');
  assert.ok(ruminant.eu_comp.follow_ups!.some((t) => /TSE 요건.*COMP와 별도로 확인/.test(t.action)));
  // 비반추 젤라틴 캡슐이 유일한 가공 동물성 원료 → 사적증명서 면제(2026-12-07 3차: 2022/2292 제22조 제2항 (b), 2025/637 제1조(5)). 원료 요건 행은 남는다
  const capsule = gel([['fr_bone', 'no'], ['fr_capsule', 'yes']]);
  assert.equal(capsule.eu_comp.status, '해당 없음');
  assert.match(capsule.eu_comp.units![0].note, /젤라틴 캡슐뿐\(2022\/2292 제22조 제2항 \(b\)\) · 사적증명서 면제\(2022\/2292 제22조 제2항 \(b\)\)/);
  assert.equal(capsule.eu_ppao.status, '필수');
  // 일반 젤라틴 원료(캡슐 아님, 비반추) → 사적증명서 필수(잔류물질 서류 없음)
  const ingredient = gel([['fr_bone', 'no'], ['fr_capsule', 'no']]);
  assert.deepEqual([ingredient.eu_comp.status, ingredient.eu_comp.units![0].certificate], ['필수', '사적증명서']);
  assert.ok(!ingredient.eu_comp.documents!.some((d) => d.id === 'comp_residue'));
  // 캡슐 여부 미답 → 판정 대기, 그 질문으로 이동
  assert.deepEqual(gel([['fr_bone', 'no']]).eu_comp.needs, ['fr_capsule']);
  // 비타민 D3만: 도움말대로 ‘젤라틴·콜라겐·고도정제품뿐’ 또는 ‘없음’ 어느 쪽으로 답해도 다음 질문이 같고 결과가 같다
  const d3 = (meat: A) => run([...base, ['fr_meat', meat], ['fr_minor', 'yes']]);
  const [a, b] = [rows(product, d3('managed')), rows(product, d3('no'))];
  assert.deepEqual([a.eu_comp.status, a.eu_comp.title, a.eu_ppao.status], [b.eu_comp.status, b.eu_comp.title, b.eu_ppao.status]);
  assert.deepEqual([a.eu_comp.status, a.eu_comp.units![0].note], ['해당 없음', b.eu_comp.units![0].note]);
  assert.ok(!ids(product, d3('managed')).includes('fr_bone'), 'D3만이면 뼈 유래를 묻지 않는다');
  assert.ok(ids(product, run([...base, ['fr_meat', 'managed']])).includes('fr_minor'));
});

test('4. 경로 전환: 판매 → 경유면 수입신고인 EORI 체크·첨부가 경유 신고인에게 가지 않고, 프랑스 → 네덜란드 입국이면 국경검사 체크가 따로 · COMP·CI·이력 유지', () => {
  const product = with_sauce(cheese_sauce);
  const common: Step[] = [['fr_processed_cheese', 'yes'], ['fr_packaging', 'yes'], ['fr_plant', 'yes'], ['fr_character', 'yes'], ['fr_temp', 'yes'], ...cn('', '1901 90 99', 'yes')];
  const sale = run([...sale_fr, ...common]);
  const items = (input: ReviewInput) => build_checklist(fr, product, input.answers, input.texts).flatMap((g) => g.rows).flatMap((row) => ready_items(row as any));
  const sale_items = items(sale);
  const eori = sale_items.find((i) => i.key === 'eori')!;
  const comp = sale_items.find((i) => i.key === 'eu_comp:comp_certificate')!;
  const bcp_fr = sale_items.find((i) => i.key === 'eu_comp:comp_bcp_fr')!;
  const keys = ['ci', eori.entry, comp.entry, bcp_fr.entry].sort();
  // 증빙 첨부는 체크와 같은 기록(entry)에 붙는다: 경유 신고인 EORI 자리는 다른 기록이다
  const transit = run([['fr_eu_purpose', 'no'], ['fr_first_entry', 'yes'], ['fr_transit_mode', 'yes']], sale);
  const transit_items = items(transit);
  const transit_eori = transit_items.find((i) => i.key === 'eori_transit')!;
  assert.ok(transit_eori, '경유 신고인 EORI 자리');
  assert.ok(!transit_items.some((i) => i.key === 'eori'));
  assert.notEqual(transit_eori.entry, eori.entry);
  assert.ok(!keys.includes(transit_eori.entry), '경유 신고인 EORI는 미체크·미첨부로 시작');
  const pruned = prune_for('fr', product, transit.answers, transit.texts, keys);
  assert.ok(pruned.includes('ci') && pruned.includes(eori.entry), 'CI와 수입신고인 EORI 기록은 지우지 않고 남겨 판매로 돌아오면 그대로');
  // 판매로 돌아오면 수입신고인 EORI·COMP 체크가 그대로 보인다
  const back = run([['fr_eu_purpose', 'yes'], ['fr_first_entry', 'yes'], ['fr_clearance', 'yes']], transit);
  assert.deepEqual(items(back).filter((i) => keys.includes(i.entry)).map((i) => i.key).sort(), ['ci', 'eori', 'eu_comp:comp_bcp_fr', 'eu_comp:comp_certificate']);
  // 프랑스 → 네덜란드 입국: COMP 체크는 같은 기록, 국경검사 대비는 네덜란드 BCP 기록(미체크)
  const nl = run([['fr_first_entry', 'no'], ['fr_first_entry_state', '네덜란드', 'text']], sale);
  const nl_items = items(nl);
  assert.equal(nl_items.find((i) => i.key === 'eu_comp:comp_certificate')!.entry, comp.entry);
  const bcp_nl = nl_items.find((i) => i.key === 'eu_comp:comp_bcp_nl')!;
  assert.ok(bcp_nl && !keys.includes(bcp_nl.entry));
  assert.ok(!nl_items.some((i) => i.key === 'eu_comp:comp_bcp_fr'));
  assert.deepEqual([...prune_for('fr', product, nl.answers, nl.texts, keys)], keys, '보이지 않게 된 프랑스 BCP 기록도 지우지 않는다');
  // 저장한 이력(판매·프랑스 입국, 체크 상태 포함)은 경로를 바꿔도 저장 당시 그대로
  const saved = parse_snapshot(JSON.parse(JSON.stringify(build_snapshot(fr, product, sale.answers, sale.texts, undefined, undefined, keys))))!;
  const saved_eori = saved.groups.flatMap((g) => g.rows).find((r) => r.id === 'eori')!;
  assert.equal(saved_eori.name, '수입신고인 EORI');
  assert.match(JSON.stringify(saved), /comp_bcp_fr/);
});

test('5-가. 빈 검토에서 ‘다음’으로 진행: EU 판매·경유 질문이 경로 의존 질문보다 먼저 · 제3국 경유 사례에서 CN 질문 노출 0회', () => {
  const product = with_sauce(cheese_sauce);
  const choose: Record<string, A> = { fr_eu_purpose: 'no', fr_first_entry: 'no', fr_transit_mode: 'yes', fr_temp: 'yes' };
  let input: ReviewInput = empty_input;
  let flow: ReviewFlow = { ...start_flow, reached: 'traits', view: 'traits' } as any;
  const seen: string[] = [];
  for (let step = 0; step < 30; step++) {
    const list = review_questions(product, 'fr', input.answers);
    const at = current_index(flow, list);
    if (at < 0) break;
    const id = list[at].id;
    seen.push(id);
    input = apply_choice(input, id, choose[id] ?? 'yes');
    if (id === 'fr_first_entry') input = apply_text(input, 'fr_first_entry_state', '네덜란드');
    const move = next_question(flow, review_questions(product, 'fr', input.answers), input.answers);
    if (!move || move.to === 'result') break;
    flow = move.flow;
  }
  assert.ok(seen.includes('fr_eu_purpose'));
  assert.equal(seen.filter((id) => id.startsWith('fr_cn')).length, 0, 'CN 질문 노출 0회');
  const purpose = seen.indexOf('fr_eu_purpose');
  for (const id of ['fr_first_entry', 'fr_transit_mode', 'fr_plant', 'fr_temp']) assert.ok(seen.indexOf(id) > purpose, id);
  const r = rows(product, input);
  assert.deepEqual([r.eu_comp.status, r.eu_comp.units![0].certificate], ['필수', 'TRANSIT-COMP']);
});

test('5-나. ‘다른 회원국’에 한국·빈 값 → 입국 장소 미확정 · ENS 원칙과 면제 구분 · 육상 경유는 국경검사·CHED-P, 단순 환적은 따로', () => {
  const product = with_sauce(cheese_sauce);
  const common: Step[] = [['fr_processed_cheese', 'yes'], ['fr_packaging', 'yes'], ['fr_plant', 'yes'], ['fr_character', 'yes'], ['fr_temp', 'yes']];
  for (const state of ['', '한국', 'Korea']) {
    const steps: Step[] = [...common, ['fr_eu_purpose', 'no'], ['fr_first_entry', 'no'], ['fr_transit_mode', 'yes'], ...(state ? [['fr_first_entry_state', state, 'text'] as Step] : [])];
    const r = rows(product, run(steps));
    assert.match(r.eu_comp.documents!.find((d) => d.id.startsWith('transit_bcp'))!.name, /최초 입국 BCP\(미정\)/, state);
    assert.equal(r.eu_comp.documents!.find((d) => d.id.startsWith('transit_bcp'))!.id, 'transit_bcp_open');
    assert.deepEqual(r.ens.needs, ['fr_first_entry_state'], state);
  }
  // 네덜란드(목록 선택값 nl, 예전 초안의 영문·한국어 이름 글자도 정확히 같으면 인식). 2026-12-07 3차: ‘네덜란드(로테르담)’처럼 다른 글자가 붙은
  // 예전 입력은 부분 일치로 인정하지 않는다(‘북아일랜드’ ⊃ ‘아일랜드’ 문제) → 3차 시험 4에서 미정으로 확인한다.
  for (const state of ['nl', 'Netherlands', 'NL', '네덜란드']) {
    const r = rows(product, run([...common, ['fr_eu_purpose', 'no'], ['fr_first_entry', 'no'], ['fr_first_entry_state', state, 'text'], ['fr_transit_mode', 'yes']]));
    assert.match(r.ens.reason, /기준: 네덜란드/, state);
    assert.equal(r.ens.needs, undefined);
  }
  // ENS: 일반 원칙과 면제를 나눠 적고, 상업 식품 화물은 면제로 판정하지 않는다(늘 필수)
  const sale = rows(product, run([...common, ...cn('', '1901 90 99', 'yes'), ...sale_fr]));
  assert.equal(sale.ens.status, '필수');
  assert.match(sale.ens.reason, /^일반 원칙: EU로 들어오거나 EU를 경유하는 화물은/);
  assert.match(sale.ens.reason, /면제: 법령에 열거된 일부 화물\(위임규정 \(EU\) 2015\/2446 제104조, 원문 미대조\).*면제로 판정하지 않습니다/);
  // 육상 경유: TRANSIT-COMP + 입국 BCP 경유 검사·CHED-P(화물 책임 사업자). 단순 환적: 판정 대기, 국경검사·CHED-P 서류를 확정하지 않음
  const land = rows(product, run([...common, ['fr_eu_purpose', 'no'], ['fr_first_entry', 'yes'], ['fr_transit_mode', 'yes']]));
  assert.deepEqual(land.eu_comp.documents!.map((d) => d.id), ['transit_comp', 'transit_bcp_fr']);
  assert.ok(land.eu_comp.follow_ups!.some((t) => t.owner === '화물 책임 사업자(포워더·운송인)' && /CHED-P를 도착 전에 제출/.test(t.action)));
  const tranship = rows(product, run([...common, ['fr_eu_purpose', 'no'], ['fr_first_entry', 'yes'], ['fr_transit_mode', 'no']]));
  assert.equal(tranship.eu_comp.status, '판정 대기');
  assert.equal(tranship.eu_comp.documents, undefined);
  assert.ok(!tranship.eu_comp.follow_ups!.some((t) => /CHED-P를 도착 전에 제출/.test(t.action)));
  assert.deepEqual([tranship.ens.status, tranship.delta.status], ['필수', '해당 없음']);
  // 상온·육제품 없음 경유는 경유 방식과 관계없이 증명 없음(국경검사 서류도 없음)
  const shelf = rows(product, run([...common.filter(([id]) => id !== 'fr_temp'), ['fr_temp', 'no'], ['fr_meat', 'no'], ['fr_eu_purpose', 'no'], ['fr_first_entry', 'yes'], ['fr_transit_mode', 'yes']]));
  assert.deepEqual([shelf.eu_comp.status, shelf.eu_comp.documents], ['해당 없음', undefined]);
});
