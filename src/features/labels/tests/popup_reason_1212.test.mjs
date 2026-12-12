// 2026-12-12(담당자 요청): 라벨 문구 수정 팝업에서 AI 상투 사유 문구를 빼고, "AI 역번역 (법령 적합성 미확인)" 제목을 "AI 재번역 (검토용)"으로 바꾼다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { popup_reason } from '../services/popup_reason.ts';

test('AI 번역 줄의 상투 사유(번역 모델·역번역 확인·법령 적합성 미확인·검토 사항 참조)는 팝업에서 모두 빠진다', () => {
  assert.equal(popup_reason('AI 번역(gpt-4o-mini) · 한국어 역번역 확인 · 법령 적합성 미확인 · 원재료·첨가물 검토 사항 참조'), '');
  assert.equal(popup_reason('AI 번역(직접 입력한 주의 문구) · 한국어 역번역 확인 필요 · 법령 적합성 미확인'), '');
  assert.equal(popup_reason('제품 관리 등록값 · 알레르기는 국가 목록 잠정 분류(AI 번역 없음) · 법령 적합성 미확인'), '');
});

test('할 일이 담긴 사유 조각은 남긴다', () => {
  assert.equal(popup_reason('알레르기 확인 필요 · 원재료 미확인 · 법령 적합성 미확인'), '알레르기 확인 필요 · 원재료 미확인');
  assert.equal(popup_reason('법적 원산지 확인 필요 · 제품 관리 제조국 미확인'), '법적 원산지 확인 필요 · 제품 관리 제조국 미확인');
  assert.equal(popup_reason('보관 조건 또는 현지어 문구 확인 필요 · 영양정보 검토 사항 참조'), '보관 조건 또는 현지어 문구 확인 필요');
});

test('팝업은 걸러진 사유만 그리고, AI 재번역 칸은 번역문만 보고 직역한 독립 재번역(back)을 보여 줌', () => {
  const sheet = readFileSync(new URL('../components/label_sheet.tsx', import.meta.url), 'utf8');
  assert.ok(sheet.includes('{popup_reason(row.reason) && <p className={styles.muted}>{popup_reason(row.reason)}</p>}'));
  assert.ok(!sheet.includes('<p className={styles.muted}>{row.reason}</p>'));
  assert.ok(sheet.includes('>AI 재번역 (번역문만 보고 직역 · 검토용)</span>'));
  assert.ok(sheet.includes('{back_ok(row)'));
  assert.ok(!sheet.includes('{ai.back_ko ||'), '같은 호출의 back_ko는 보여 주지 않음');
  assert.ok(!sheet.includes('AI 역번역 ({ai.uncertain'));
});

// 2026-12-12(담당자 질문 — SFA 라벨 가이드 원재료 표시 단계별 안내)
import { output_checks } from '../services/output_checks.ts';
import { basis_links } from '../services/basis_links.ts';
test('SG 원재료 확인에 무게 순서·이름(첨가물 화학명/INS·First Schedule 일반 명칭) 확인이 있고 FR에는 없다', () => {
  const sg = output_checks('sg', 'unit', { sg_nutrition_held: false });
  const c = sg.find(x => x.id === 'sg_ingredient_names');
  assert.ok(c && c.required);
  assert.match(c.label, /무게가 많은 순서/);
  assert.match(c.label, /INS 번호/);
  assert.match(c.note, /First Schedule/);
  // 2026-12-12(SFA 체크리스트 Step 2 순서): 원재료 줄 [확인] 맨 앞 → 복합 원재료 → 넣은 물
  assert.ok(sg.findIndex(x => x.id === 'sg_ingredient_names') < sg.findIndex(x => x.id === 'compound_ingredients') && sg.findIndex(x => x.id === 'compound_ingredients') < sg.findIndex(x => x.id === 'sg_added_water'), '원재료 줄 맨 앞');
  assert.ok(!output_checks('fr', 'unit', { sg_nutrition_held: false }).some(x => x.id === 'sg_ingredient_names'));
  assert.deepEqual(basis_links(c.basis).map(b => b.href), [
    'https://sso.agc.gov.sg/SL/SFA1973-RG1?ProvIds=P1III-#pr5-',
    'https://sso.agc.gov.sg/SL/SFA1973-RG1',
    'https://www.sfa.gov.sg/regulatory-standards-frameworks-guidelines/food-labelling-packaging-guidelines/labelling-requirements-for-food',
  ]);
});

// 2026-12-12(담당자 결정)
import { generate_draft } from '../services/label_generator.ts';
test('FR 원재료 확인에도 무게 순서·첨가물 기능명+이름/E 번호 확인이 있다(SG와 같은 취지)', () => {
  const fr = output_checks('fr', 'unit', { sg_nutrition_held: false });
  const c = fr.find(x => x.id === 'fr_ingredient_names');
  assert.ok(c && c.required);
  assert.match(c.label, /무게가 많은 순서/);
  assert.match(c.label, /E 번호/);
  assert.match(c.label, /5% 이하/);   // 2026-12-13: 넣은 물 5% 이하 생략은 본문으로 옮겼다
  assert.ok(fr.findIndex(x => x.id === 'fr_ingredient_names') < fr.findIndex(x => x.id === 'compound_ingredients') && fr.findIndex(x => x.id === 'compound_ingredients') < fr.findIndex(x => x.id === 'fr_quid'), '원재료 줄 맨 앞');
  assert.ok(!output_checks('sg', 'unit', { sg_nutrition_held: false }).some(x => x.id === 'fr_ingredient_names'));
  const eu = 'https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:02011R1169-20250401';
  // 2026-12-12(FR 출처 정리 §101): DGCCRF 표시 안내가 붙는다. 2026-12-13(§118·§121): 원재료 확인에 남은 조건의 근거만 둔다(알레르기 제21조·부속서 II는 알레르기 줄 확인으로).
  assert.deepEqual(basis_links(c.basis).map(b => b.href), [`${eu}#art_18`, `${eu}#anx_VII`, 'https://www.economie.gouv.fr/dgccrf/les-fiches-pratiques/etiquetage-des-denrees-alimentaires-les-regles-connaitre']);
});

import { validate_product } from '../adapters/product_validator.ts';
import { map_product } from '../adapters/product_mapper.ts';
test('SG 내용량 줄 제목은 "Net weight"(액체 mL·L는 "Net volume"), FR은 "Quantité nette" 그대로', () => {
  const product = () => map_product(validate_product(JSON.parse(readFileSync(new URL('./demo_product_response.json', import.meta.url), 'utf8'))));
  const title = (p, c, k) => generate_draft(p, c, k).rows.find(r => r.key === 'net_weight').title;
  const solid = product();
  assert.equal(title(solid, 'sg', 'unit'), 'Net weight');
  assert.equal(title(solid, 'sg', 'outer'), 'Net weight');
  assert.equal(title(solid, 'fr', 'unit'), 'Quantité nette');
  const liquid = product();
  liquid.net_content = { ...liquid.net_content, confirmed: { value: 500, unit: 'mL' } };
  liquid.packs = { ...liquid.packs, unit: { ...liquid.packs.unit, net_content: 500, net_unit: 'mL' } };
  const row = generate_draft(liquid, 'sg', 'unit').rows.find(r => r.key === 'net_weight');
  assert.equal(row.text, '500 mL');
  assert.equal(row.title, 'Net volume');
  assert.equal(title(liquid, 'fr', 'unit'), 'Quantité nette');
});

// 2026-12-12(담당자 요청)
test('제품명 확인은 개조식(~기재)으로, 설명·note는 " · "마다 줄바꿈, 근거·LOT 안내에 시행일 문구 없음', () => {
  const by = (c) => output_checks(c, 'unit', { sg_nutrition_held: false }).find(x => x.id === 'food_name').label;
  assert.equal(by('sg'), '식품의 실체를 알 수 있는 일반 명칭·설명으로 기재(예: "Rice cake in spicy sauce") · 고유 이름·브랜드만 있으면 설명 추가 기재');
  assert.match(by('fr'), /^프랑스어로 기재 · 명칭은 법정 명칭/);
  for (const c of ['fr', 'sg']) for (const k of ['unit', 'outer']) for (const x of output_checks(c, k, { sg_nutrition_held: true, empty_conditional: ['instructions', 'storage'], frozen: true }))
    assert.ok(!/부터/.test(x.basis), `${x.id} 근거에 시행일 문구 없음`);
  const sheet = readFileSync(new URL('../components/label_sheet.tsx', import.meta.url), 'utf8');
  // 2026-12-12: 설명·note 줄바꿈은 CheckDesc가 맡는다(note는 [+]로 펼침).
  assert.ok(sheet.includes("const lines = label.split(' · ');") && sheet.includes('{lines.map((line, i) => <span key={i} className={styles.check_line}>{line}'));
  assert.ok(sheet.includes("note.split(' · ').map((line, i) => <span key={i} className={styles.check_line}>{line}</span>)"));
  assert.ok(sheet.includes('<CheckDesc label={c.label} note={c.note} />'));
  const css = readFileSync(new URL('../../../app/labels/labels.module.css', import.meta.url), 'utf8');
  assert.match(css, /\.check_line \{ display: block; \}/);
  const form = readFileSync(new URL('../components/production_form.tsx', import.meta.url), 'utf8');
  assert.ok(!form.includes('2026-01-30부터 의무'));
});

// 2026-12-12(담당자 요청): 모든 확인 설명·note에 서술형 어미("~임·~함·~음", "→", "—" 이음) 없음
test('모든 확인 설명·note는 개조식(서술형 어미·화살표 이음 없음)', () => {
  const all = [];
  for (const c of ['fr', 'sg']) for (const k of ['unit', 'outer']) all.push(...output_checks(c, k, { sg_nutrition_held: true, empty_conditional: ['instructions', 'storage'], frozen: true }));
  for (const x of all) for (const line of [...x.label.split(' · '), ...(x.note ? x.note.split(' · ') : [])]) {
    const ko = line.replace(/"[^"]*"/g, '');   // 따옴표 안 현지어 문구는 제외
    assert.ok(!/(임|됨|있음|적힘|나옴|뺌|넣음|야 함|수 있음)\)?$/.test(ko.trim()), `${x.id}: ${line}`);   // 명사형 종결(없음·아님·포함·기재·제외 등)은 허용
    assert.ok(!/→| — /.test(ko), `${x.id}: ${line}`);
  }
});
