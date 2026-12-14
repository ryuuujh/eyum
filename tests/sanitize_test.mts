// 시험 파일: 결과 객체를 간단히 읽으려고 any를 쓴다.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { prepare_for_ai, assert_safe_for_ai, find_leftovers, sanitize, mask_for_ai, restore_masks } from '../src/lib/sanitize.ts';
const ok = (c: boolean, m: string) => { console.log(c ? 'PASS' : 'FAIL', m); if (!c) process.exitCode = 1; };
// 1 허용 칸 구분
let r = prepare_for_ai({ item_type: 'accessory', fields: { item_name: '에코백', material: '면 100%', unit_price: '1500', supplier: '(주)굿즈' } });
ok(r.ok && (r as any).fields.material === "면 100%", "부속물품: 재질 % (면 100%)는 통과");
r = prepare_for_ai({ item_type: 'accessory', fields: { item_name: '에코백', material: '면', purpose: '판촉용 사은품', unit_price: '1500', supplier: '(주)굿즈' } });
ok(r.ok && !('unit_price' in (r as any).fields) && r.droppedFields.includes('supplier'), '부속물품: 단가·공급처 칸은 빠짐');
r = prepare_for_ai({ item_type: 'food', fields: { item_name: '떡볶이 밀키트', material: '면', main_ingredients: ['쌀떡', '고추장 소스'] } });
ok(r.ok && r.droppedFields.includes('material') && (r as any).fields.main_ingredients === '쌀떡, 고추장 소스', '식품: 부속물품 칸(material)은 빠지고 배열은 글로');
// 2 허용 칸 안 문장 속 민감정보
r = prepare_for_ai({ item_type: 'food', fields: { item_name: '떡볶이', description: '문의 02-1234-5678, kim@ex.com, 서울 강남구 테헤란로 12 3층, 단가 USD 2.5' } });
ok(r.ok && !/1234|kim@|테헤란|2\.5/.test(JSON.stringify((r as any).fields)), '문장 속 전화·이메일·주소·금액 지움: ' + JSON.stringify((r as any).fields));
// 3 못 지운 흔적 → 차단
r = prepare_for_ai({ item_type: 'food', fields: { item_name: '떡볶이', description: '해외 사무소 12 Orchard Rd, Singapore 238801' } });
ok(r.ok && !/Orchard|238801/.test(JSON.stringify((r as any).fields)), '싱가포르 주소는 이제 지우고 통과(12/1): ' + JSON.stringify((r as any).fields));
r = prepare_for_ai({ item_type: 'food', fields: { description: '공급가 1,800 / 설탕 12.5%, 고춧가루 3%' } });
ok(!r.ok && r.leftovers.length >= 2, '통화 표시 없는 단가 · 배합 % 차단');
r = prepare_for_ai({ item_type: 'food', fields: { description: '담당: 홍길동' } });
ok(!r.ok, '담당자 이름 차단');
try { assert_safe_for_ai('제조원 주소 테헤란로 12'); ok(false, 'assert'); } catch (e) { ok(true, 'assert_safe_for_ai 차단: ' + (e as Error).message); }
ok(assert_safe_for_ai('원재료: 쌀, 소금, 주정').includes('쌀'), '정상 글은 통과');
// 오탐 확인: HS 코드, 내용량
ok(find_leftovers('HS 1902.30, 내용량 110g, 1904.90-0000').length === 0, 'HS 코드·내용량은 오탐 없음: ' + JSON.stringify(find_leftovers('HS 1902.30, 내용량 110g, 1904.90-0000')));
ok(find_leftovers(sanitize('HSK 1902309000, 세번 1902.30-9000').text).length === 0, 'HSK 10자리 숫자 오탐 없음: ' + JSON.stringify(find_leftovers('HSK 1902309000')));
ok(find_leftovers('계좌 110-123-456789').length > 0 && find_leftovers('연락 01012345678').length > 0, '계좌 · 하이픈 없는 휴대전화 차단');
r = prepare_for_ai({ item_type: 'food', fields: { item_name: '떡볶이', existing_classification: '1902309000' } });
ok(r.ok, '기존 HSK(existing_classification)는 통과');
r = prepare_for_ai({ item_type: 'food', fields: { description: '고춧가루 3%' } });
ok(!r.ok, '식품 HS 입력의 % 는 차단');
ok(find_leftovers('고춧가루(중국산) 3%', { allowPercent: true }).length === 0, '제품 자료 읽기: 라벨 표기 함량 % 는 허용');
ok(find_leftovers('품목보고번호: 00000000000123, 바코드 8801234567890').length === 0, '품목보고번호 · 바코드는 통과');
// --- 11/26 보완 ---
r = prepare_for_ai({ item_type: 'accessory', fields: { item_name: '스티커', shape: '원형 · 지름 50mm' } });
ok(r.ok && (r as any).fields.shape === '원형 · 지름 50mm', '부속물품 shape 칸 허용');
r = prepare_for_ai({ item_type: 'food', fields: { item_name: '떡', shape: '원통형' } });
ok(r.ok && r.droppedFields.includes('shape'), '식품은 shape 칸 빠짐');
// existing_classification
for (const [v, want] of [['190230', true], ['1902.30', true], ['1902.30-9000', true], [{ hs6: '190230', hsk10: '1902309000' }, true], [['190230', '1902309000'], true],
  ['19023', false], ['190230 (떡볶이용, 단가 1500)', false], ['HS 190230', false], [{ hs6: '190230', note: '김대리 확인' }, false], [{ hs6: '190230', hsk10: '1904909000' }, false], [{ hs6: 190230 }, true]] as [unknown, boolean][]) {
  const x = prepare_for_ai({ item_type: 'food', fields: { item_name: '떡', existing_classification: v } });
  ok(x.ok === want, `기존 코드 ${JSON.stringify(v)} → ${want ? '통과' : '차단'}${x.ok ? ' ' + (x as any).fields.existing_classification : ' · ' + (x as any).reason}`);
}
r = prepare_for_ai({ item_type: 'food', fields: { existing_classification: '1902309000' } }, { isKnownCode: (c) => c === '1902301000' });
ok(!r.ok, '코드표(isKnownCode)에 없는 코드는 차단');
// 객체 · 배열 안 민감정보
r = prepare_for_ai({ item_type: 'accessory', fields: { components: [{ name: '끈', material: '면' }, { name: '본체', material: '캔버스', price: 1200 }] } });
ok(!r.ok && r.leftovers.some((l) => l.sample.includes('price')), '배열 속 객체의 price 하위 칸 차단: ' + (r.ok ? '' : r.leftovers.map((l) => l.sample).join(',')));
r = prepare_for_ai({ item_type: 'accessory', fields: { description: { 용도: '판촉', 공급처: '(주)굿즈' } } });
ok(!r.ok, '객체 속 공급처 하위 칸 차단');
r = prepare_for_ai({ item_type: 'food', fields: { main_ingredients: ['쌀', '고추장', '담당: 홍길동'] } });
ok(!r.ok, '배열 값 속 담당자 이름 차단');
r = prepare_for_ai({ item_type: 'accessory', fields: { components: [{ name: '라벨', note: '12 Orchard Rd, Singapore' }] } });
ok(r.ok && !/Orchard/.test(JSON.stringify((r as any).fields)), '객체 값 속 싱가포르 주소는 지우고 통과(12/1)');
r = prepare_for_ai({ item_type: 'accessory', fields: { components: [{ name: '끈', note: '문의 02-1234-5678' }] } });
ok(r.ok && /\[전화\]/.test((r as any).fields.components) && !/1234/.test((r as any).fields.components), '객체 값 속 전화는 지우고 통과: ' + (r as any).fields?.components);
r = prepare_for_ai({ item_type: 'accessory', fields: { components: [{ name: '끈', material: '면' }, { name: '본체', material: '캔버스', price: '' }] } });
ok(r.ok && (r as any).fields.components === 'name: 끈; material: 면; name: 본체; material: 캔버스', '빈 값 하위 칸은 무시 · 평탄화: ' + (r as any).fields?.components);
r = prepare_for_ai({ item_type: 'accessory', fields: { components: { a: { b: { c: { d: { e: '깊음' } } } } } } });
ok(!r.ok, '너무 깊은 객체 차단');

// 영문 주소 (11/27 추가): 라벨 자료에 영어로 적힌 한국 · 베트남 주소
{
  const kr = sanitize('Manufactured by DEMO FOODS, 123, Samsung-ro, Yeongtong-gu, Suwon-si, Gyeonggi-do, Republic of Korea\nKeep refrigerated after opening');
  ok(!/Samsung|Yeongtong|Suwon|Gyeonggi/.test(kr.text) && /Keep refrigerated after opening/.test(kr.text) && /DEMO FOODS/.test(kr.text), '영문 한국 주소 지움, 다른 문장은 그대로: ' + kr.text.replace(/\n/g, ' / '));
  const vn = sanitize('Importer: DEMO IMPORTS, 12 Nguyen Van Linh, Ward 5, District 7, Ho Chi Minh City, Vietnam');
  ok(!/Nguyen|Ward 5|District 7|Ho Chi Minh/.test(vn.text), '베트남 주소 지움: ' + vn.text);
  ok(find_leftovers('공장: Bundang-gu 어딘가').length > 0, '지우고 남은 영문 주소 낱말은 차단');
  ok(find_leftovers('Ingredients: Rice flour, millet flour, roasted sesame seeds. Keep frozen until ready to cook. Made in Thailand.').length === 0, '영문 원재료 · 보관 문구 · 원산지는 차단하지 않음');
}
// 가린 뒤 복원 (11/27)
{
  const { mask_for_ai, restore_masks, check_masks } = await import('../src/lib/sanitize.ts');
  const src = '제조원 주소: 경기 화성시 동탄대로 12 3층\n문의 kim@ex.com / 031-123-4567\n단가 USD 2.50, 반품 시 같은 주소 경기 화성시 동탄대로 12 3층\n배합비율\n쌀 80%\n\n원재료: 쌀, 소금';
  const m = mask_for_ai(src);
  ok(!/동탄대로|kim@|4567|2\.50|80%/.test(m.text), '가린 글에 원래 값 없음: ' + JSON.stringify(m.text));
  ok(m.text.includes('[주소1]') && m.text.includes('[금액1]') && m.text.includes('[이메일1]') && m.text.includes('[전화1]'), '번호 붙은 표시로 가림');
  ok((m.text.match(/\[주소1\]/g) ?? []).length === 2 && !m.text.includes('[주소2]'), '같은 주소는 같은 표시');
  ok(m.text.includes('[배합비 제거됨]') && !Object.values(m.masks).some((v) => v.includes('80')), '배합비는 되돌리지 않고 지움');
  ok(find_leftovers(m.text, { allowPercent: true }).length === 0, '가린 글은 남은 흔적 검사 통과');
  const back = restore_masks('[금액1] / [주소1] / [주소9]', m.masks);
  ok(back.text.startsWith('USD 2.50 / 경기 화성시') && back.text.endsWith('[주소9]') && back.restored.length === 2, '되돌리기: 아는 표시만 되돌림: ' + back.text);
  const cm = check_masks({ '[주소1]': 'a', '주소1': 'b', '[배합비1]': 'c', '[금액2]': 3, '[전화1]': 'x'.repeat(400) });
  ok(Object.keys(cm).join() === '[주소1]', '화면에서 돌아온 masks 모양 검사: ' + JSON.stringify(cm));
}
// 담당자가 직접 가린 글 (11/28)
{
  const { restore_masks, check_masks } = await import('../src/lib/sanitize.ts');
  const cm = check_masks({ '[직접 가림1]': '가상상사', '[직접가림2]': 'x' });
  ok(Object.keys(cm).join() === '[직접 가림1]', '직접 가린 표시 받음: ' + JSON.stringify(cm));
  ok(restore_masks('원료 공급: [직접 가림1]', cm).text === '원료 공급: 가상상사', '직접 가린 표시 되돌림');
}

// --- 12/1 나라별 주소 규칙 (SG · FR 보완) ---
const gone = (t: string, ...words: string[]) => { const m = mask_for_ai(t).text; return words.every((w) => !m.includes(w)) && /\[주소\d+\]/.test(m); };
ok(gone('Importer: ABC Pte Ltd, Blk 123 Ang Mo Kio Ave 3 #05-67 Singapore 560123', 'Ang Mo Kio', '560123', '#05-67'), 'SG: Blk 번지 + 길 + 호수 + 우편번호 가림');
ok(gone('Address: 1 Raffles Place #12-34, Singapore 048616', 'Raffles', '048616'), 'SG: Place + 호수 + 우편번호 가림');
ok(gone('Office 80 Robinson Road, Singapore 068898', 'Robinson', '068898'), 'SG: 번지 + 길 + Singapore 우편번호 가림');
ok(gone('Tel +65 6123 4567 / Singapore 238801', '238801'), 'SG: 우편번호만 남은 줄도 가림');
ok(gone('Importé par : SARL Gourmet, 12 rue de Rivoli, 75001 Paris', 'Rivoli', '75001'), 'FR: 번지 + rue + 우편번호 도시 가림');
ok(gone('Distribué par 3 bis avenue Foch 69006 Lyon Cedex 06', 'Foch', '69006'), 'FR: bis + avenue + Cedex 가림');
ok(gone('45 boulevard Haussmann\n75009 Paris', 'Haussmann', '75009'), 'FR: boulevard 두 줄 주소 가림');
ok(gone('Hà Nội: Ward 5, District 3, Ho Chi Minh City', 'Ward 5'), 'VN: 기존 규칙 그대로 가림');
ok(gone('경기도 화성시 동탄대로 12 3층', '동탄대로'), 'KR: 기존 규칙 그대로 가림');
// 지우면 안 되는 글
for (const t of ['원재료: 쌀, 소금, 5 Spice Powder, Sweet Chili Sauce', 'Soupe Rue Verte 330 ml, riz 100 g, lot 20241 conforme', 'Rice noodle 500 g, Best before 12/2027, Block of ice 2 kg', 'Pâtes aux 3 fromages (Edam, Gouda, Brie)']) {
  ok(mask_for_ai(t).text === t && find_leftovers(t).length === 0, '지우지 않음: ' + t);
}
// 가린 주소는 AI 답에서 되돌아옴
const m = mask_for_ai('Importer 12 Orchard Road #12-34 Singapore 238801');
ok(restore_masks(m.text, m.masks).text.includes('Orchard Road'), '싱가포르 주소 되돌리기');
// 해외 전화번호 (리뷰 지적: 일부가 그대로 남음)
for (const [t, n] of [['Tel: +84 24 3123 4567', '3123'], ['Phone +65 6123 4567', '6123'], ['Tél (+33) 1 23 45 67 89', '23 45'], ['Fax 0084-24-3123-4567', '3123'], ['Call +1 (415) 555-2671', '555']] as const) {
  { const m = mask_for_ai(t).text; ok(!m.includes(n) && /\[전화\d+\]/.test(m), '해외 전화 가림: ' + t); }
}
for (const t of ['HS 1902.30 100g 2026', '함량 12.5% 18개월', 'CTN 45x30x30cm 16개']) ok(mask_for_ai(t).text === t, '전화로 오인하지 않음: ' + t);
// 단가라는 말 뒤의 숫자 (통화 표시 없이 적은 경우)
for (const [t, n] of [['단가 3.5', '3.5'], ['단가는 1,200 입니다', '1,200'], ['단가: 2.1 달러', '2.1'], ['Unit price: 4.8 USD', '4.8'], ['공급가격은 12000원', '12000'], ['가격 = 0.95', '0.95']] as const) {
  const m = mask_for_ai(t); ok(!m.text.includes(n) && /\[금액\d+\]/.test(m.text) && restore_masks(m.text, m.masks).text.includes(n), '단가 숫자 가림 · 복원: ' + t);
}
for (const t of ['원가표는 올리지 마세요', '가격 정책 안내 2026', '쌀가루 30%, 단가 안내 별도']) ok(!/\[금액/.test(mask_for_ai(t).text), '금액으로 오인하지 않음: ' + t);
// 원료 공급처 (받지 않는 정보): 이름표가 붙은 값은 되돌리지 않고 지운다
{
  const t = '원료명: 설탕 | 원산지: 국산 | 공급처: 가상설탕상사\n원료명: 고춧가루 | 공급업체: 테스트농산, 비고: 없음\nSupplier: Sample Foods Co.';
  const m = mask_for_ai(t);
  ok(!/가상설탕상사|테스트농산|Sample Foods/.test(m.text) && m.text.includes('원산지: 국산') && m.text.includes('비고: 없음'), '공급처 값은 지우고 다른 칸은 남김');
  ok(!Object.values(m.masks).some((v) => /상사|농산|Sample/.test(v)), '공급처는 되돌릴 값으로도 저장하지 않음');
}
ok(mask_for_ai('공급처가 어디인지 알려 주세요').text === '공급처가 어디인지 알려 주세요', '공급처라는 말만 있으면 그대로');
// 12/9 채채: 주소 뒤 건물 · 층 · 호 · 괄호와 '○○로33길28'까지 가리기 (가상 주소), 인증서 번호는 공개 번호
{
  const a = mask_for_ai('소재지 경기도 수원시 영통구 가상로 12 , 가상팩토리월드 지하1층 SB03-1,SB04호 (가상동)\n유형 복합조미식품');
  ok(a.text === '소재지 [주소1]\n유형 복합조미식품', '주소 뒤 건물 이름 · 지하1층 · SB03-1,SB04호 · (가상동)까지 가림');
  const b = mask_for_ai('(주)가상푸드 서울시 구로구 가상로33길28, 1410호~1414호(가상동, 가상타워) TEL : 02-123-4567');
  ok(b.text === '(주)가상푸드 [주소1] TEL : [전화1]', '○○로33길28 · 1410호~1414호(가상동, 가상타워)까지 가림');
  ok(mask_for_ai('포장 크기 가로 180 × 세로 250 mm, 30개입').text === '포장 크기 가로 180 × 세로 250 mm, 30개입', '포장 크기는 주소 아님');
  ok(find_leftovers('할랄 인증서(인증번호 ID00410003010710423, 발급일 2023.05.11)').length === 0, '인증번호 ID 긴 숫자는 공개 번호');
  ok(find_leftovers('계좌 00410003010710423').length === 1, '인증번호가 아닌 긴 숫자는 계속 막음');
}
