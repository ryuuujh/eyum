// node --conditions=react-server --import ./tests/ts_resolve_hook.mjs --test tests/pr50_selfaudit_1210_test.mts
// 12/10 PR #50 3차 뒤 스스로 점검 (채채: "정현님이 찾은 것 같은 오류들이 다시 발생되지 않는지 다시 확인") — 네 곳에 입력을 넓혀 넣어 찾은 것. 가상 값만
import assert from 'node:assert/strict';
import test from 'node:test';

const { suggest_allergens } = await import('@/features/products/allergen_suggest');
const CM = await import('@/features/products/component_match');
const { variant_title, blank_heavy_pieces } = await import('@/features/products/read_compare');
const { hold_unsupported_numbers: H } = await import('@/features/products/source_numbers');

test("① 원료가 정해지지 않는 이름 · 여러 원료를 한 줄에 적은 이름 · 가공식품 이름은 '없음 일괄' 대상이 아니다", () => {
  for (const n of ['설탕, 분말', '정제수/분말', '쌀 추출 Oil', '생물', '파 기름', '쌀 Protein', 'Rice Protein', 'Hydrolyzed Corn Protein', '옥수수 단백', '쌀단백', '감자 Starch Blend', 'Sugar Substitute', 'Salt Substitute', 'Onion Flavour', '양파향', '마늘맛 분말', '배 농축 베이스', '사과 퓨레 (첨가물 포함)', '쌀 외', '쌀 등 3종', 'Water (Aqua), etc.', '기타', '-', '없음', '?', 'N/A', '상동', '위와 같음', '첨가물', '원료', 'Ingredient', 'Natural', '천연', '국내산 분말', '수입산', '건조 야채', '혼합 야채 분말', '파우더', 'Pepper Sauce', '김 자반', '김부각', '무말랭이 무침', '배 술', '감 식초', '차 추출물', 'Tea', '물엿 대체당', '쌀 발효액', '효모 발효 밀', '감자 수제비', '쌀 튀밥 (대두유)', '고추 기름', '파 기름', '마늘 버터', 'Rice Milk', '쌀 요거트', 'Corn Dog', '옥수수 칩', 'Potato Chips', '김 스낵', '사과 파이', 'Apple Pie', '바나나 우유', 'Banana Bread', 'Honey Butter', '허니 머스타드', '레몬 케이크', '생강 쿠키', 'Ginger Ale', '양파 링', 'Onion Rings', '마늘 바게트', 'Garlic Bread', '고추 참치', '무 생채 젓', '시금치 프리타타', '호박 죽', '팥 빙수', '팥 앙금', '녹두 전', '녹두 묵', '감자 탕', '콘 시럽 고형분', 'Corn Syrup Solids', '파프리카 올레오레진', '강황 추출 색소', '코코넛 가루 (아황산)', '건포도', '건조 살구', 'Dried Apricot', '와인 식초', '발사믹 식초', 'Wine', '맛술', '미림', '청주', '소주', '맥주', 'Beer', 'Whisky']) assert.notDeepEqual(suggest_allergens(n), [], n);
  for (const n of ['정제수', '설탕', '정제소금', '쌀', '쌀(국산)', '쌀가루', '마늘', '양파분말', '고춧가루(중국산)', '건조파', '물엿', '올리고당', '구연산', 'L-글루탐산나트륨', '효모추출물', '사과농축액', '팜유', '옥수수전분', 'Sugar', 'Salt', 'Water', 'Rice', 'Corn Starch', 'Garlic Powder', 'Onion Powder', 'Red Pepper Powder', 'Citric Acid', 'Palm Oil', 'Yeast Extract', 'Apple Juice Concentrate', 'Cane Sugar', 'Rice Flour']) assert.deepEqual(suggest_allergens(n), [], n);
});

test('② 한국어 이름에만 있는 말(맛 · 원료 · 크기 · 단계)이 있으면 자동으로 합치지 않는다', () => {
  for (const [en, ko] of [['Apple Sauce', '사과 소스 (매운맛)'], ['Apple Sauce', '사과 소스 순한맛'], ['Chili Sauce', '고추 소스 2단계'], ['Rice Cakes', '떡 (치즈)'], ['Rice Cakes', '현미떡'], ['Rice Cakes', '흑미 떡'], ['Rice Cakes', '떡볶이떡 누들'], ['Seasoning Powder', '시즈닝 분말 (새우)'], ['Soy Sauce', '간장 소스 (저염)'], ['Sauce', '특제 소스'], ['Sauce', '소스 (대)'], ['Powder', '스프 분말'], ['Apple Chili Sauce', '사과 청양고추 소스'], ['Apple Chili Sauce', '애플 칠리 마요 소스'], ['Cheese Sauce', '치즈 소스 플러스'], ['Garlic Oil', '마늘 기름 (들기름)'], ['Noodle', '당면'], ['Noodle', '우동면'], ['Topping', '김 토핑'], ['Topping', '어묵 토핑'], ['Honey Sauce', '꿀 소스 (땅콩)']]) assert.ok(!(CM.name_match_score(en, ko) >= 2), `${en} ⇄ ${ko}`);
});

test('③ 사진: 제목 줄 모양이 달라도(표 칸 · 이름표 · 떨어진 줄 · 꾸밈 글자) 등록된 묶음 수와 다른 표기만 보이면 다른 규격 자료다', () => {
  const R = '단백질바 100g 2팩';
  const flow = (lines: string[]) => variant_title(blank_heavy_pieces(['[조각 1]', ...lines, '조리 설명: [판독 불가]', '포장 재질: [판독 불가]', '기타 표시: [판독 불가]', '', '[조각 2]', '구성품: 가상떡', '소비기한: 6개월'].join('\n')), [R], { photo: true });
  for (const lines of [['단백질바 | 100g 3팩'],['제품명 | 단백질바 100g 3팩'],['제품명 | 단백질바 100g','3팩'],['단백질바 100g','(3팩)'],['단백질바 100g','3팩 묶음'],['단백질바 100g','x 3'],['단백질바 100g','× 3'],['단백질바 100g','3개입'],['단백질바 100g','총 3팩'],['단백질바 100g','수량: 3팩'],['단백질바 100g','3 PACK'],['단백질바 100g','3팩 세트'],['단백질바 100g.','3팩'],['[단백질바 100g]','3팩'],['단백질바 100g *3팩'],['단백질바(100g×3)'],['단백질바 100g','내용량: 300g (100g × 3팩)'],['단백질바 50g','2팩'],['단백질바','50g','2팩'],['단백질바 100g','- 3팩 -'],['단백질바 100g','3팩입'],['단백질바 100g','3봉'],['단백질바 100g','[3팩]'],['단백질바 100g','3팩 (300g)'],['단백질바 100g','3팩 / 300g'],['단백질바 100g','NEW','3팩'],['단백질바 100g','3팩!'],['단백질바','100g*3'],['단백질 바 100g','3팩'],['단백질바 100g 3팩 기획'],['품명 단백질바 100g','3팩'],['제 품 명 : 단백질바 100g','3팩'],['단백질바 100 g','3 팩'],['단백질바 100g','세 팩'],['단백질바 100g','3 Packs'],['단백질바 100g','Pack of 3']]) assert.ok(flow(lines), lines.join(' / '));
  for (const lines of [['단백질바 100g','2팩'],['단백질바 100g 2팩'],['단백질바','100g x 2'],['단백질바 100g 2팩','1팩 100g'],['단백질바 100g 2팩','총 내용량 200g'],['단백질바 100g','2팩','1회 제공량 50g'],['단백질바 100g','(2팩)'],['단백질바 100g','2팩 묶음'],['단백질바 100g 2팩','3번 접어 보관'],['단백질바 100g 2팩','개봉 후 3일 이내 섭취'],['단백질바 100g 2팩','단백질 3 g'],['단백질바 100g 2팩','하루 3개 이하 섭취']]) assert.equal(flow(lines), null, lines.join(' / '));
  // 상자 · 팔레트에 담는 수는 제품 규격이 아니다. 글 자료(사진 아님)는 제목 줄만 본다
  assert.equal(flow(['단백질바 100g 2팩', '입수: 16개', '16팩/CTN']), null);
  assert.equal(variant_title('단백질바 100g\n수량: 3팩', [R]), null);
  // 맛
  assert.ok(variant_title('가상 떡볶이 100g\n맛: 순한맛', ['가상 떡볶이 매운맛 100g'], { photo: true }));
  assert.equal(variant_title('가상 떡볶이 100g\n맛: 매운맛', ['가상 떡볶이 매운맛 100g'], { photo: true }), null);
});

const comp = (scope: string, key: string, label: string, value: string) => ({ key: `component:c1:nutrition.${key}`, scope, label, value, evidence: '', current: null });
const lab = (value: string) => ({ key: 'product:p:label_nutrition', scope: '', label: '영양정보', value, evidence: '', current: null });
const run = (want: 'hold' | 'ok', name: string, c: unknown, src: string, photo = false) => {
  const h = (H([c] as never, src, { photo }) as { hold?: string }[])[0].hold;
  assert.equal(!!h, want === 'hold', `${name} | ${JSON.stringify(src)} → ${h ?? '미리 선택'}`);
};

test('④ 다른 이름 · 다른 구역 · 읽을 수 없는 기준 · 정확하지 않은 표기의 숫자는 근거가 아니다', () => {
  const fat3 = comp('조랭이떡', 'fat_g', '지방', '3 g');
for (const photo of [false, true]) {
  // 다른 영양소 · 다른 이름의 줄
  run('hold', '지방산', fat3, '100g당\n지방산 3 g', photo);
  run('hold', '불포화지방산', fat3, '100g당\n불포화지방산 3 g', photo);
  run('hold', '오메가3 지방산', fat3, '100g당\n오메가3 지방산 3 g', photo);
  run('hold', '무지방', fat3, '100g당\n무지방 고형분 3 g', photo);
  run('hold', '지방 괄호 다른 이름표', fat3, '100g당\n지방 (소스 중량 3 g)', photo);
  run('hold', '지방 뒤 다른 낱말', fat3, '100g당\n지방 제외 중량 3 g', photo);
  run('hold', '단백질 줄의 지방 낱말', fat3, '100g당\n단백질(지방 제외) 3 g', photo);
  run('hold', '지방 0.5 뒤 다른 값', fat3, '100g당\n지방 0.5 g 소스 중량 3 g', photo);
  run('hold', '당류 vs 당알코올', comp('조랭이떡', 'sugar_g', '당류', '3 g'), '100g당\n당알코올 3 g', photo);
  run('hold', '나트륨 vs 식염', comp('조랭이떡', 'sodium_mg', '나트륨', '500 mg'), '100g당\n식염상당량 500 mg', photo);
  run('hold', '탄수화물 vs 순탄수', comp('조랭이떡', 'carb_g', '탄수화물', '3 g'), '100g당\n탄수화물 중 당류 3 g', photo);
  run('hold', '열량 지방유래', comp('조랭이떡', 'kcal', '열량', '27 kcal'), '100g당\n열량 268 kcal\n지방 유래 열량 27 kcal', photo);
  // 구성품 구역이 위아래로 나뉜 자료
  const stacked = '100g당\n조랭이떡\n지방 | 0.5 g\n대파 참깨 고명\n지방 | 3 g';
  run('hold', '아래 구역 값', fat3, stacked, photo);
  run('ok', '내 구역 값', comp('조랭이떡', 'fat_g', '지방', '0.5 g'), stacked, photo);
  run('ok', '아래 구역이 내 것', comp('대파 참깨 고명', 'fat_g', '지방', '3 g'), stacked, photo);
  run('hold', '이름표 구역', fat3, '100g당\n구성품: 조랭이떡\n지방 0.5 g\n구성품: 소스\n지방 3 g', photo);
  run('hold', '머리 없는 두 줄', fat3, '100g당\n지방 0.5 g\n지방 3 g', photo);
  run('ok', '같은 값 두 줄', fat3, '100g당\n지방 3 g\n지방 3 g', photo);
  // 기준이 다른 두 표
  const two = '100g당\n지방 4 g\n1회 제공량(25g)당\n지방 1 g';
  run('ok', '두 표 100g', comp('조랭이떡', 'fat_g', '지방', '4 g'), two, photo);
  run('hold', '두 표 1회', comp('조랭이떡', 'fat_g', '지방', '1 g'), two, photo);
  run('ok', '표시 두 표 ok', lab('100g당 지방 4 g'), two, photo);
  run('hold', '표시 두 표 bad', lab('100g당 지방 1 g'), two, photo);
  run('hold', '표시 기준 없는 두 줄', lab('100g당 지방 3 g'), '영양정보\n지방 0.5 g\n지방 3 g\n내용량 100g', photo);
  // 기준 표기
  run('hold', 'cc', lab('100g당 나트륨 500 mg'), '100cc당\n나트륨 500 mg', photo);
  run('hold', '㎖', lab('100g당 나트륨 500 mg'), '100㎖당\n나트륨 500 mg', photo);
  run('hold', '밀리리터', lab('100g당 나트륨 500 mg'), '100 밀리리터당\n나트륨 500 mg', photo);
  run('hold', 'L', lab('100g당 나트륨 500 mg'), '1L당\n나트륨 500 mg', photo);
  run('hold', 'comp cc', comp('소스', 'sodium_mg', '나트륨', '500 mg'), '100cc당\n나트륨 500 mg', photo);
  run('hold', 'comp 밀리리터', comp('소스', 'sodium_mg', '나트륨', '500 mg'), '100 밀리리터당\n나트륨 500 mg', photo);
  run('hold', 'comp 1kg', comp('소스', 'sodium_mg', '나트륨', '500 mg'), '1kg당\n나트륨 500 mg', photo);
  run('hold', 'comp 1회', comp('소스', 'sodium_mg', '나트륨', '500 mg'), '1회 제공량당\n나트륨 500 mg', photo);
  run('hold', 'comp 건조 기준', comp('소스', 'sodium_mg', '나트륨', '500 mg'), '100g당 (건조 기준)\n나트륨 500 mg', photo);
  run('hold', 'comp 조리 후', comp('소스', 'sodium_mg', '나트륨', '500 mg'), '조리 후 100g당\n나트륨 500 mg', photo);
  run('ok', 'comp 기준 없음', comp('소스', 'sodium_mg', '나트륨', '500 mg'), '시험성적서\n나트륨 500 mg', photo);
  run('ok', 'comp 100g', comp('소스', 'sodium_mg', '나트륨', '500 mg'), '100 g 당\n나트륨: 500 mg', photo);
  // 단위
  run('hold', 'mg↔g', comp('소스', 'fat_g', '지방', '3 g'), '100g당\n지방 3 mg', photo);
  run('ok', 'mg=g 환산', comp('소스', 'fat_g', '지방', '0.003 g'), '100g당\n지방 3 mg', photo);
  run('hold', '% 숫자', comp('소스', 'fat_g', '지방', '5 g'), '100g당\n지방 3 g 5%', photo);
  run('hold', '미만', comp('소스', 'fat_g', '지방', '0.5 g'), '100g당\n지방 0.5 g 미만', photo);
  run('hold', '불검출 기준', comp('소스', 'fat_g', '지방', '5 g'), '100g당\n지방 | 5 g 이하 | 불검출', photo);
  run('hold', '검출한계', comp('소스', 'sodium_mg', '나트륨', '5 mg'), '100g당\n나트륨 | 불검출 (검출한계 5 mg)', photo);
  run('hold', '범위', comp('소스', 'fat_g', '지방', '3 g'), '100g당\n지방 3 ~ 5 g', photo);
  run('hold', '±', comp('소스', 'fat_g', '지방', '3 g'), '100g당\n지방 3 g ± 1 g', photo);
}
});

test('④ 흔한 모양의 정상 자료는 막지 않는다', () => {
  const ok = (name: string, c: unknown, src: string, photo = false) => run('ok', name, c, src, photo);
const L = (v: string) => lab(v);
const real = '영양정보\n총 내용량 110g\n268kcal\n1일 영양성분 기준치에 대한 비율\n나트륨 480mg 24%\n탄수화물 58g 18%\n당류 6g 6%\n지방 0.85g 2%\n트랜스지방 0g\n포화지방 0g 0%\n콜레스테롤 0mg 0%\n단백질 6g 11%\n1일 영양성분 기준치에 대한 비율(%)은 2,000kcal 기준이므로 개인의 필요 열량에 따라 다를 수 있습니다.';
for (const photo of [true, false]) {
  ok('실제 모양 표시', L('총 내용량 110g당 열량 268kcal, 나트륨 480mg, 탄수화물 58g, 당류 6g, 지방 0.85g, 트랜스지방 0g, 포화지방 0g, 콜레스테롤 0mg, 단백질 6g'), real, photo);
  ok('표 모양 표시', L('100g당 열량 244kcal, 나트륨 436mg, 탄수화물 53g, 단백질 5g'), '영양정보 | 100g당 | 1일 영양성분 기준치\n열량 | 244kcal |\n나트륨 | 436mg | 22%\n탄수화물 | 53g | 16%\n단백질 | 5g | 9%', photo);
  ok('inline 표시', L('1팩(110g)당 열량 268kcal, 나트륨 480mg, 지방 0.85g'), '영양정보 1팩(110g)당 268kcal\n나트륨 480mg(24%), 탄수화물 58g(18%), 당류 6g, 지방 0.85g(2%), 단백질 6g(11%)', photo);
  ok('영문 표시', L('Per 100 g Energy 244 kcal, Total Fat 0.8 g, Sodium 436 mg, Protein 5 g'), 'Nutrition Facts\nPer 100 g\nEnergy 1021 kJ / 244 kcal\nTotal Fat 0.8 g\n- Saturated Fat 0 g\nSodium 436 mg\nProtein 5 g', photo);
  ok('트랜스 미만 그대로', L('100g당 트랜스지방 0.5g 미만, 지방 3g'), '100g당\n지방 3g\n트랜스지방 0.5g 미만', photo);
  ok('성적서', comp('가상떡', 'sodium_mg', '나트륨', '173.21 mg'), '시험·검사 성적서\n시료명: 가상떡\n시험항목 | 결과 | 단위\n수분 | 45.2 | g/100g\n조지방 | 0.5 | g/100g\n나트륨 | 173.21 | mg/100g', photo);
  ok('성적서 지방', comp('가상떡', 'fat_g', '지방', '0.5 g'), '시험·검사 성적서\n시료명: 가상떡\n시험항목 | 결과 | 단위\n수분 | 45.2 | g/100g\n조지방 | 0.5 | g/100g\n나트륨 | 173.21 | mg/100g', photo);
  ok('엑셀 열 제목', comp('가상떡', 'fat_g', '지방', '0.5 g'), '100g당\n항목: 지방 | 결과: 0.5 | 단위: g', photo);
  ok('엑셀 열 제목2', comp('가상떡', 'fat_g', '지방', '0.5 g'), '항목: 지방 | 함량(g/100g): 0.5', photo);
  ok('번호', comp('가상떡', 'fat_g', '지방', '0.5 g'), '100g당\n1. 열량 244 kcal\n2. 지방 0.5 g', photo);
  ok('이름(단위)', comp('가상떡', 'fat_g', '지방', '0.5 g'), '지방(g/100g) : 0.5', photo);
  ok('구성품 두 파일분', comp('가상떡', 'fat_g', '지방', '0.5 g'), '가상떡 시험성적서\n지방 0.5 g/100g\n\n가상소스 시험성적서\n지방 3 g/100g', photo);
  ok('한영 병기', L('100g당 지방 3g'), '100g당\n지방 Fat 3g', photo);
  ok('한영 병기2', L('100g당 지방 3g'), '100g당\n지방 / Total Fat | 3g', photo);
  ok('포화지방산', comp('가상떡', 'sat_fat_g', '포화지방', '1 g'), '100g당\n포화지방산 1 g', photo);
}
});
