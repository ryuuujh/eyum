// 2026-12-12(담당자 요청 "근거를 조금 더 연하게 하고 근거 클릭하면 바로 그 링크의 그 부분으로"): 확인 창 근거 조각 → 공식 원문(확인한 조항 위치) 링크.
// 위치(id)는 2026-12-12 공식 페이지를 브라우저로 열어 확인한 것만 쓴다(basis_links.ts 머리 주석).
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { basis_links } from '../services/basis_links.ts';
import { output_checks } from '../services/output_checks.ts';

const EU = 'https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:02011R1169-20250401';
const SSO = 'https://sso.agc.gov.sg/SL/SFA1973-RG1';
const href = (basis) => basis_links(basis).map(b => b.href);

test('EU 1169/2011: 조는 #art_N, 부속서는 #anx_N, 뒤 조각은 앞 법령을 이어받음', () => {
  assert.deepEqual(href('EU 1169/2011 제9조 제1항 (g) · 제25조'), [`${EU}#art_9`, `${EU}#art_25`]);
  assert.deepEqual(href('EU 1169/2011 제22조 · 부속서 VIII'), [`${EU}#art_22`, `${EU}#anx_VIII`]);
  assert.deepEqual(href('EU 1169/2011 제17조 제1·4항 · 부속서 VI Part A 1'), [`${EU}#art_17`, `${EU}#anx_VI`]);
  const fr = href('EU 1169/2011 제24조 제1항 · 부속서 X · 프랑스 소비법 R412-9');
  assert.equal(fr[0], `${EU}#art_24`); assert.equal(fr[1], `${EU}#anx_X`); assert.match(fr[2], /legifrance\.gouv\.fr\/codes\/section_lc\/LEGITEXT000006069565\//);
  assert.deepEqual(href('지침 89/108/EEC 제8조 · EU 1169/2011 부속서 VI Part A 1·2'), ['https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:31989L0108', `${EU}#anx_VI`]);
  assert.deepEqual(href('EU 1169/2011 부속서 III · 규칙 1333/2008 부속서 V'), [`${EU}#anx_III`, 'https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32008R1333#anx_V']);
});

test('싱가포르 식품규정: Part별 ProvIds + 규정 위치(SSO는 규정 단위로만 스크롤 — 세부 항도 규정 위치)', () => {
  assert.deepEqual(href('싱가포르 식품규정 5(4)(b)·(b)(iv) · SFA 개정 브리핑 자료 · SFA 라벨 가이드 (A)2(d)'), [
    `${SSO}?ProvIds=P1III-#pr5-`,
    'https://www.sfa.gov.sg/regulatory-standards-frameworks-guidelines/food-labelling-packaging-guidelines/labelling-amendments-to-the-food-regulations',
    'https://www.sfa.gov.sg/regulatory-standards-frameworks-guidelines/food-labelling-packaging-guidelines/labelling-requirements-for-food']);
  assert.equal(href('싱가포르 식품규정 5(4)(b)(v)')[0], `${SSO}?ProvIds=P1III-#pr5-`);
  assert.deepEqual(href('싱가포르 식품규정 5(4)(fa) · 10(3) · 10A(c)'), [`${SSO}?ProvIds=P1III-#pr5-`, `${SSO}?ProvIds=P1III-#pr10-`, `${SSO}?ProvIds=P1III-#pr10A-`]);
  const h = href('싱가포르 식품규정 8A · 79(2) · 184C · SFA 라벨 가이드 (C)5 · HPB 영양표시 가이드 3');
  assert.deepEqual(h.slice(0, 3), [`${SSO}?ProvIds=P1III-#pr8A-`, `${SSO}?ProvIds=P1IV-#pr79-`, `${SSO}?ProvIds=P1IV-#pr184C-`]);
  assert.match(h[4], /^https:\/\/www\.hpb\.gov\.sg\//);
  assert.equal(href('싱가포르 식품규정 5(4)(c)·(f) · 151A · SFA 라벨 가이드 (C)3·7')[1], `${SSO}?ProvIds=P1IV-#pr151A-`);
});

test('모든 출력 전 확인의 근거 조각에 링크가 붙고, 글자는 원래 근거 그대로', () => {
  for (const country of ['fr', 'sg']) for (const pack of ['unit', 'outer']) {
    const checks = output_checks(country, pack, { sg_nutrition_held: true, empty_conditional: ['cooking', 'storage'], frozen: true });
    assert.ok(checks.length > 3);
    for (const c of checks) {
      const parts = basis_links(c.basis);
      assert.equal(parts.map(p => p.text).join(' · '), c.basis, c.id);
      for (const p of parts) assert.ok(p.href && /^https:\/\//.test(p.href), `${country} ${pack} ${c.id}: ${p.text}`);
    }
  }
});

test('화면: 근거는 연한 글씨(check_basis)·새 탭 링크, 라벨 배경 흰색, 부착 면적 제목 줄 높이 맞춤', () => {
  const sheet = readFileSync(new URL('../components/label_sheet.tsx', import.meta.url), 'utf8');
  assert.ok(sheet.includes('function Basis(') && sheet.includes('target="_blank" rel="noopener noreferrer"') && !sheet.includes('근거: {c.basis}'));
  const css = readFileSync(new URL('../../../app/labels/labels.module.css', import.meta.url), 'utf8');
  assert.ok(/\.check_basis \{ color: #98a2b3;/.test(css));
  assert.ok(css.includes('border: 2px solid #222; border-radius: 4px; background: #fff;'));
  assert.ok(css.includes('.right .sheet_wrap > .sheet { margin-top: 0; }'),'미리보기 윗선 = 왼쪽 입력 카드 윗선(일직선)');
  assert.ok(!/cursor:\s*help/.test(css),'도움말 커서(?) 없음');
  assert.ok(css.includes('.area_title { display: flex; align-items: center; min-height: 1.5rem; }') && css.includes('.split_switch { display: flex; align-items: center; gap: .5rem; min-height: 1.5rem;'));
  const ws = readFileSync(new URL('../components/label_workspace.tsx', import.meta.url), 'utf8');
  assert.ok(ws.includes('<span className={styles.area_title}>라벨 부착 면적 (mm)</span>'));
});

// 2026-12-12(담당자 요청 "근거 … 그냥 주의사항 옆에 출처↗ 하고 그거 누르면 리스트 뜨게 하고 그거 누르면 이동하게 하면 안되나 지금 너무 긺")
test('근거는 처음부터 늘어놓지 않고 제목 옆 [출처↗] → 목록 → 공식 원문 새 탭', () => {
  const sheet = readFileSync(new URL('../components/label_sheet.tsx', import.meta.url), 'utf8');
  const basis = sheet.slice(sheet.indexOf('function Basis('), sheet.indexOf('function CheckPopup('));
  assert.ok(basis.includes('>출처↗</button>'), '출처 버튼');
  assert.ok(basis.includes('const [open, set_open] = useState(false)') && basis.includes('{open && <span className={styles.basis_menu}'), '누르기 전에는 목록 없음');
  assert.ok(basis.includes('event.preventDefault(); event.stopPropagation(); set_open(v => !v)'), '라벨 안 버튼이라 체크 상자가 바뀌지 않게');
  assert.ok(basis.includes('target="_blank" rel="noopener noreferrer"'), '새 탭');
  assert.ok(!basis.includes('근거: '), '"근거:" 줄 없음');
  assert.ok(sheet.includes('{!c.group && <span className={styles.check_popup_head}><strong>{c.title}</strong> <Basis text={c.basis} /></span>}'), '항목 제목 옆(한 칸으로 묶음)');
  assert.ok(sheet.includes('<span className={styles.check_popup_head}><strong>{c.title}</strong> <Basis text={c.basis} /></span></p>'), '묶음 제목 옆');
  const css = readFileSync(new URL('../../../app/labels/labels.module.css', import.meta.url), 'utf8');
  for (const k of ['.basis_btn {', '.basis_menu {', '.basis_menu > a:hover']) assert.ok(css.includes(k), k);
});

// 2026-12-12(담당자 요청 "기한 표시 대상 식품이 예시가 뭔지도 좀 알려줘"): SSO 식품규정 Second Schedule 원문 확인(19종)
test('SG 기한 표시 확인에 Second Schedule 대상 예시(note)와 부칙 링크', () => {
  const c = output_checks('sg', 'unit', { sg_nutrition_held: false }).find(x => x.id === 'sg_date_mark');
  for (const w of ['냉장 보관이 필요한 식품', '냉장 유통 떡·소스', '두부류', '요구르트', '밀가루', '식용유', '영유아 식품', '냉동식품·상온 떡 등)은 대상 아님']) assert.ok(c.note.includes(w), w);
  assert.deepEqual(href(c.basis), [`${SSO}?ProvIds=P1III-#pr10-`, `${SSO}?ProvIds=Sc2-`]);
});

// 2026-12-12(담당자 질문 "또떡GF가 글루텐 프리인데 주의사항으로 넣어야하는거 아니야?"): SSO 250B·EUR-Lex 828/2014 원문 확인
import { gluten_free_claim } from '../services/output_checks.ts';
test('제품명에 글루텐 프리 표시(gluten·글루텐·GF)가 있을 때만 글루텐 프리 표시 요건 확인(제품명 줄)', () => {
  assert.equal(gluten_free_claim(['TOTTEOK GF']), true);
  assert.equal(gluten_free_claim([null, '또떡 글루텐프리']), true);
  assert.equal(gluten_free_claim(['Tteokbokki sans gluten']), true);
  assert.equal(gluten_free_claim(['Test Tteokbokki', '떡볶이', undefined]), false);
  assert.equal(gluten_free_claim(['GFRESH rice cake']), false, '단어 일부 GF는 아님');
  const ctx = { sg_nutrition_held: false };
  for (const c of ['fr', 'sg']) assert.ok(!output_checks(c, 'unit', ctx).some(x => x.id === 'gluten_free_claim'), `${c} 표시 없으면 안 보임`);
  const sg = output_checks('sg', 'unit', { ...ctx, gluten_free_claim: true }).find(x => x.id === 'gluten_free_claim');
  const fr = output_checks('fr', 'outer', { ...ctx, gluten_free_claim: true }).find(x => x.id === 'gluten_free_claim');
  assert.ok(sg.required && fr.required);
  assert.match(sg.label, /20 mg\/kg 이하/); assert.match(sg.label, /원재료 줄에 해당 곡물 기재/); assert.match(sg.label, /"special dietary"/);
  assert.match(sg.note, /"GF" 등 약어/); assert.match(sg.note, /^글루텐 프리 정의: \(a\) 특정 곡물이 없고 글루텐 20 mg\/kg 이하 · \(b\) 특정 곡물이 있으나 가공으로 글루텐 20 mg\/kg 이하/); assert.match(sg.note, /"reduced gluten"/);
  assert.match(fr.label, /"sans gluten"\(약어 "GF"만으로 표시 불가\)/); assert.match(fr.label, /귀리/);
  assert.match(fr.note, /"très faible teneur en gluten"/);
  assert.deepEqual(href(sg.basis), [`${SSO}?ProvIds=P1IV-#pr250B-`, 'https://www.sfa.gov.sg/regulatory-standards-frameworks-guidelines/food-labelling-packaging-guidelines/labelling-requirements-for-food']);
  assert.deepEqual(href(fr.basis), ['https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32014R0828#anx_1']);
  const ws = readFileSync(new URL('../components/label_workspace.tsx', import.meta.url), 'utf8');
  assert.ok(ws.includes("gluten_free_claim:gluten_free_claim([selected?.product_name.en,selected?.product_name.ko,draft_rows?.find(r=>r.key==='product_name')?.text])"));
});

// 2026-12-12(SFA 라벨 가이드 체크리스트 대조): 고형물 중량(5(4)(d)(iv))·금지 표현(9) 추가, 원재료 줄 [확인] 순서
import { split_output_checks } from '../services/output_checks.ts';
test('SG 체크리스트 보충: 고형물 중량(내용량 줄)·금지 표현(제품명 줄) 필수 확인, 원재료 줄은 순서·이름이 맨 앞', () => {
  for (const pack of ['unit', 'outer']) {
    const sg = output_checks('sg', pack, { sg_nutrition_held: false });
    const dw = sg.find(x => x.id === 'sg_drained_weight'), pc = sg.find(x => x.id === 'sg_prohibited_claims');
    assert.ok(dw?.required && pc?.required, pack);
    assert.match(dw.label, /액체 포함 순중량과 고형물 중량\(Drained weight\) 모두 기재/); assert.match(dw.label, /얼음막/);
    assert.match(dw.note, /"Drained weight: 350 g"/); assert.match(dw.note, /떡볶이 소스처럼 함께 먹는 소스는 해당 없음/);
    assert.match(pc.label, /질병 예방·완화·치료/); assert.match(pc.label, /의학적 조언/); assert.match(pc.note, /"Boosts immunity"/);
    assert.deepEqual(href(dw.basis), [`${SSO}?ProvIds=P1III-#pr5-`]);
    assert.deepEqual(href(pc.basis), [`${SSO}?ProvIds=P1III-#pr9-`, `${SSO}?ProvIds=P1III-#pr9A-`, `${SSO}?ProvIds=P1III-#pr9B-`]);
    const { rows } = split_output_checks(sg, ['product_name', 'net_weight', 'ingredients', 'expiry_date', 'nutrition']);
    assert.ok(rows.net_weight.some(x => x.id === 'sg_drained_weight') && rows.product_name.some(x => x.id === 'sg_prohibited_claims'));
    assert.equal(rows.ingredients[0].id, 'sg_ingredient_names');
  }
  for (const pack of ['unit', 'outer']) assert.ok(!output_checks('fr', pack, { sg_nutrition_held: false }).some(x => ['sg_drained_weight', 'sg_prohibited_claims'].includes(x.id)));
  assert.equal(split_output_checks(output_checks('fr', 'unit', { sg_nutrition_held: false }), ['product_name', 'ingredients', 'expiry_date']).rows.ingredients[0].id, 'fr_ingredient_names');
});

// 2026-12-12(담당자 결정: 제조원 선택 전환·알레르기 별도 줄은 항상 유지·FR 금지 표현 넣기)
test('제조원은 FR·SG 모두 라벨에서 뺌(2026-12-12 담당자 결정), 알레르기 별도 줄 빼기 확인 없음, FR 금지 표현 확인', () => {
  const sg = (ctx) => output_checks('sg', 'unit', { sg_nutrition_held: false, ...ctx });
  for (const pack of ['unit', 'outer']) assert.ok(!output_checks('sg', pack, { sg_nutrition_held: false }).some(x => x.id === 'sg_allergen_line_omit'), '알레르기 줄 빼기 확인 없음');
  const fr = output_checks('fr', 'unit', { sg_nutrition_held: false }).find(x => x.id === 'fr_prohibited_claims');
  assert.ok(fr.required); assert.match(fr.label, /질병 예방·치료·완화 효과 표현 불가/); assert.match(fr.note, /1924\/2006/);
  const eu = 'https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=';
  assert.deepEqual(href(fr.basis), [`${eu}CELEX:02011R1169-20250401#art_7`, `${eu}CELEX:32006R1924`]);
  assert.ok(!sg({}).some(x => x.id === 'fr_prohibited_claims'));
  const out = readFileSync(new URL('../services/label_output.ts', import.meta.url), 'utf8');
  assert.ok(out.includes(" values.manufacturer='';") && !out.includes("put('manufacturer'"), '제조원 값·사유 없음');
  const ws = readFileSync(new URL('../components/label_workspace.tsx', import.meta.url), 'utf8');
  assert.ok(ws.includes("const hidden_rows=new Set<string>(['production_date','manufacturer',"), '제조원 줄 항상 숨김');
  assert.ok(readFileSync(new URL('../components/saved_retail_labels.tsx', import.meta.url), 'utf8').includes('row.key !== "manufacturer"'), '저장본 보기도 제외');
  assert.ok(!ws.includes('sg_allergen_line'), '알레르기 줄은 숨김 대상 아님');
});

// 2026-12-12(담당자 결정 "기한은 모든 제품에 표시 · 이거는 빼자"): 기한 줄은 항상 표시, 확인은 글자 높이 대상 여부만
test('SG 기한 확인은 글자 높이 3 mm 대상 여부만 묻는다(기한 줄을 빼는 확인이 아님)', () => {
  const c = output_checks('sg', 'unit', { sg_nutrition_held: false }).find(x => x.id === 'sg_date_mark');
  assert.equal(c.title, '기한 글자 높이 3 mm 대상 여부');
  assert.equal(c.label, 'Second Schedule 대상 식품이면 글자 높이 3 mm 이상');
  assert.ok(c.required); assert.doesNotMatch(c.label, /모든 제품|대상 아님/);
});

test('제품명 줄 [확인] 맨 위 포괄 조항 출처 링크: SG 식품규정 5, FR 1169/2011 제9조', () => {
  assert.deepEqual(href('싱가포르 식품규정 5'), [`${SSO}?ProvIds=P1III-#pr5-`]);
  assert.deepEqual(href('EU 1169/2011 제9조'), ['https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:02011R1169-20250401#art_9']);
});

// 2026-12-12(담당자 요청): "Allergens: Contains: soybean." → "Contains: soybean."
test('알레르기 줄은 Contains·May contain·Contient·Peut contenir로 시작하면 항목명 없이', () => {
  const s = readFileSync(new URL('../components/label_sheet.tsx', import.meta.url), 'utf8');
  assert.ok(s.includes("{self_titled(row) ? null : <>"), '항목명 생략 연결');
  const m = s.match(/export const self_titled = \(row: \{ key: string; text: string \}\): boolean => (.+);/);
  const self_titled = new Function('row', `return ${m[1]};`);
  for (const t of ['Contains: soybean.', 'May contain: wheat.', 'Contains: soybean.\nMay contain: wheat.', 'Peut contenir : blé.', 'Contient : soja.']) assert.equal(self_titled({ key: 'allergens', text: t }), true, t);
  for (const [k, t] of [['allergens', 'Fabriqué dans un atelier utilisant du blé.'], ['allergens', ''], ['ingredients', 'Contains: x']]) assert.equal(self_titled({ key: k, text: t }), false, t);
});

// 2026-12-12(담당자 요청 "Contains: 이거 다른 항목명이랑 똑같이 굵게 처리해야지" · "밑줄하고 링크 지워야지")
test('항목명을 뺀 알레르기 줄은 줄마다 머리말(Contains: 등)을 굵은 글자로만, 이름만 문구(밑줄·클릭)로', () => {
  const s = readFileSync(new URL('../components/label_sheet.tsx', import.meta.url), 'utf8');
  const body = s.match(/export function allergen_line_heads\(text: string\): \{ head: string \| null; rest: string \}\[\] \{\n([\s\S]*?)\n\}/)[1];
  const f = new Function('text', body);
  assert.deepEqual(f('Contains: soybean.\nMay contain: wheat.'), [{ head: 'Contains:', rest: 'soybean.' }, { head: 'May contain:', rest: 'wheat.' }]);
  assert.deepEqual(f('Peut contenir : blé.'), [{ head: 'Peut contenir :', rest: 'blé.' }]);
  assert.deepEqual(f('Soybean contains: x'), [{ head: null, rest: 'Soybean contains: x' }]);
  assert.ok(s.includes('{l.head && <><strong>{l.head}</strong> </>}<Term row={{ ...row, text: l.rest, emphasis: undefined }}'), '머리말은 Term(밑줄·클릭) 밖');
  assert.ok(s.includes('? self_titled(row) ? <AllergenLines'), '미리보기에 적용(PDF는 화면 복사)');
  const ws = readFileSync(new URL('../components/label_workspace.tsx', import.meta.url), 'utf8');
  assert.ok(!ws.includes("r.key==='manufacturer'||r.key==='origin'"), '제조원은 번역 확인 대상 아님');
});

// 2026-12-12(담당자 요청 "라벨 문구 (Allergens) 이 아니라 라벨 문구 (Contains) 겠지")
test('항목명을 뺀 알레르기 줄의 편집 창 제목은 머리말', () => {
  const s = readFileSync(new URL('../components/label_sheet.tsx', import.meta.url), 'utf8');
  const heads = s.match(/export function allergen_line_heads\(text: string\): \{ head: string \| null; rest: string \}\[\] \{\n([\s\S]*?)\n\}/)[1];
  const st = s.match(/export const self_titled = \(row: \{ key: string; text: string \}\): boolean => (.+);/)[1];
  const sh = s.match(/export const shown_title = \(row: \{ key: string; text: string; title: string \}\): string => (.+);/)[1].replace('(h): h is string =>', '(h) =>');   // 타입 표기 제거
  const f = new Function('row', 'const allergen_line_heads = text => { ' + heads + ' }; const self_titled = row => ' + st + '; return ' + sh + ';');
  assert.equal(f({ key: 'allergens', text: 'Contains: soybean.', title: 'Allergens' }), 'Contains');
  assert.equal(f({ key: 'allergens', text: 'Contains: soybean.\nMay contain: wheat.', title: 'Allergens' }), 'Contains / May contain');
  assert.equal(f({ key: 'allergens', text: 'Peut contenir : blé.', title: 'Allergènes' }), 'Peut contenir');
  assert.equal(f({ key: 'allergens', text: 'Made in a facility...', title: 'Allergens' }), 'Allergens');
  assert.equal(f({ key: 'storage', text: 'Keep frozen.', title: 'Storage' }), 'Storage');
});

// 2026-12-12(담당자 요청 "회색 추가 표시들 … + 기호 누르면 밑에 예시나 추가 설명 나오게 해봐 지금 너무 길어")
test('확인 창 예시·추가 설명은 접어 두고 설명 끝 [+]로 펼침(체크는 바뀌지 않음)', () => {
  const s = readFileSync(new URL('../components/label_sheet.tsx', import.meta.url), 'utf8');
  assert.ok(s.includes('const [open, set_open] = useState(false);') && s.includes("{note && open && <span className={styles.check_basis}>"), '기본 접힘');
  assert.ok(s.includes("{note && i === lines.length - 1 && <> <button type=\"button\" className={styles.note_toggle} aria-expanded={open}"), '마지막 설명 줄 끝에 버튼');
  assert.ok(s.includes("onClick={event => { event.preventDefault(); event.stopPropagation(); set_open(v => !v); }}>{open ? '−' : '+'}</button>"), '체크 상자 라벨 기본 동작 막음');
  assert.match(readFileSync(new URL('../../../app/labels/labels.module.css', import.meta.url), 'utf8'), /\.note_toggle \{/);
});

// 2026-12-12(담당자 요청 "제목과 구분되게 설명에는 • 이런 표시를 붙여줘")
test('확인 항목 설명 줄마다 글머리표(•), note에는 없음', () => {
  const css = readFileSync(new URL('../../../app/labels/labels.module.css', import.meta.url), 'utf8');
  assert.match(css, /\.check_popup_desc > \.check_line::before \{ content: '•';/);
  assert.match(css, /\.check_popup_desc > \.check_line \{ position: relative; padding-left: \.9em; \}/);
  assert.ok(!/\.check_basis[^{]*::before/.test(css), 'note(.check_basis)에는 글머리표 없음');
});

test('SG 영양정보 패널: 수치가 있어도 [확인]에서 빼기 가능(선택), 체크하면 라벨에서 패널 숨김 · 보류 조건 없음(2026-12-12)',()=>{
  const ws=readFileSync(new URL('../components/label_workspace.tsx',import.meta.url),'utf8');
  const line=ws.split('\n').find(l=>l.includes('const sg_nip_omitted='));
  assert.ok(line&&line.includes("sg_nip_not_required===true"),line);
  assert.ok(!line.includes('label_held_reasons'),'보류일 때만 빼던 조건 삭제');
  assert.match(ws,/\.\.\.\(sg_nip_omitted\?\['nutrition'\]:\[\]\)/);
});

test('SG 영양정보 패널: 표시 의무 묶음(필수 [확인]) + "의무 없음"일 때만 별도 빼기 체크 · 빼기는 선택 수에 안 셈(2026-12-12)',()=>{
  const get=(ctx)=>output_checks('sg','unit',{sg_nutrition_held:false,...ctx});
  const duty=get({}).filter(c=>c.group==='sg_nip_duty');
  assert.deepEqual(duty.map(c=>[c.id,c.required,c.title]),[['sg_nip_duty_none',true,'영양정보 패널 표시 의무'],['sg_nip_duty_yes',true,'영양정보 패널 표시 의무']]);
  assert.match(duty[0].label,/^표시 의무 없음: /); assert.match(duty[1].label,/^표시 의무 있음: .*뺄 수 없음/);
  assert.ok(!get({}).some(c=>c.id==='sg_nip_not_required'),'의무 여부를 고르기 전에는 빼기 없음');
  const off=get({sg_nip_duty_none:true}).find(c=>c.id==='sg_nip_not_required');
  assert.deepEqual([off.title,off.required,off.quiet],['영양정보 패널 빼기',false,true]);
  assert.match(off.label,/체크 시 라벨에서 영양정보 패널 제외 · 넣어 두려면 체크하지 않음/);
  const held=get({sg_nutrition_held:true,sg_nip_duty_none:true}).find(c=>c.id==='sg_nip_not_required');
  assert.deepEqual([held.required,held.quiet],[true,false]); assert.match(held.label,/^영양 수치 없음: /);
  assert.ok(!output_checks('fr','unit',{sg_nutrition_held:false,sg_nip_duty_none:true}).some(c=>c.id.startsWith('sg_nip')));
  const sheet=readFileSync(new URL('../components/label_sheet.tsx',import.meta.url),'utf8');
  assert.match(sheet,/!c\.required && !c\.quiet && state\?\.\[c\.id\] !== true/);
  const ws=readFileSync(new URL('../components/label_workspace.tsx',import.meta.url),'utf8');
  assert.match(ws,/sg_nip_duty_none:context\?\.output_checks\?\.sg_nip_duty_none===true/);
  assert.match(ws,/const sg_nip_omitted=country_code==='sg'&&context\?\.output_checks\?\.sg_nip_duty_none===true&&context\?\.output_checks\?\.sg_nip_not_required===true/);
});
