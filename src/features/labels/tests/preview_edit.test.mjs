// 12/3 박진혁: 라벨 미리보기 직접 수정 — 적용(edit_draft)과 자동 생성 문구 복원(restore_row).
// 화면 팝업 동작은 브라우저에서 확인하고, 여기서는 초안 값 처리와 저장 짝 검사를 확인한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validate_product} from '../adapters/product_validator.ts';
import {map_product} from '../adapters/product_mapper.ts';
import {generate_draft,edit_draft,restore_row} from '../services/label_generator.ts';
import {fill_from_product} from '../services/source_fill.ts';
import {review_ingredients} from '../services/ingredient_review.ts';
import {review_allergens} from '../services/allergen_review.ts';
import {review_nutrition} from '../services/nutrition_review.ts';
import {review_nutrition_label} from '../services/nutrition_label.ts';
import {review_regulations} from '../services/regulatory_review.ts';
import {summarize_review,attach_review} from '../services/draft_review.ts';
import {regulatory_evidence} from '../services/regulatory_evidence.ts';
import {build_output} from '../services/label_output.ts';
import {make_saved_draft} from '../services/draft_storage.ts';
const p=()=>map_product(validate_product(JSON.parse(readFileSync(new URL('./demo_product_response.json',import.meta.url),'utf8'))));
const row=(d,k)=>d.rows.find(r=>r.key===k);
const base=(product,c='sg',k='unit')=>{const regulations=review_regulations(product,c,k),nutrition=review_nutrition_label(review_nutrition(product),c,k),evidence=regulatory_evidence(c,regulations),review=summarize_review(product,c,k,{ingredients:review_ingredients(product),allergens:review_allergens(product,c),nutrition,regulations});return {draft:attach_review(fill_from_product(product,generate_draft(product,c,k)),review),review,nutrition,evidence};};

test('적용: 직접 수정 상태가 되고 한국어 뜻은 지워져 수정 문구의 번역처럼 보이지 않음',()=>{
 const product=p(),{draft}=base(product),before=row(draft,'storage');
 assert.ok(before.meaning,'수정 전에는 한국어 원문(뜻)이 있음');
 const edited=edit_draft(draft,'storage','Store in a cool, dry place.');
 assert.equal(row(edited,'storage').status,'edited');assert.equal(row(edited,'storage').meaning,null);assert.equal(row(edited,'storage').source_fill,undefined);
 assert.equal(edited.edited,true);assert.equal(row(draft,'storage').text,before.text,'원본 초안 불변');
});
test('복원: 자동 생성 원본 줄 그대로(문구·뜻·상태·사유), 고친 줄이 없으면 edited=false',()=>{
 const product=p(),{draft}=base(product);
 const edited=edit_draft(edit_draft(draft,'storage','X'),'precaution','Keep away');
 const one=restore_row(edited,draft,'storage');
 assert.deepEqual(row(one,'storage'),row(draft,'storage'));assert.equal(one.edited,true,'다른 줄 수정은 남음');
 const none=restore_row(one,draft,'precaution');
 assert.deepEqual(none.rows,draft.rows);assert.equal(none.edited,false);
});
test('복원: 다른 제품·포장 원본이나 없는 줄이면 바꾸지 않음',()=>{
 const product=p(),{draft}=base(product),edited=edit_draft(draft,'storage','X');
 assert.equal(restore_row(edited,generate_draft(product,'sg','outer'),'storage'),edited);
 assert.equal(restore_row(edited,draft,'no_such_row'),edited);
});
test('수정·복원 뒤에도 임시저장 원본·수정본 짝 검사를 통과(우회 없음)',()=>{
 const product=p(),{draft,review,nutrition,evidence}=base(product);
 const restored=restore_row(edit_draft(draft,'storage','X'),draft,'storage');
 assert.doesNotThrow(()=>make_saved_draft(draft,build_output(product,restored,review,nutrition,evidence),new Date()));
 const edited=edit_draft(draft,'precaution','Keep away');
 const saved=make_saved_draft(draft,build_output(product,edited,review,nutrition,evidence),new Date());
 assert.equal(row(saved.current.draft,'precaution').status,'edited');
 // 원본 문구와 다른데 수정 표시가 없는 위조는 여전히 거부
 const forged=structuredClone(draft);forged.rows.find(r=>r.key==='precaution').text='몰래 수정';
 assert.throws(()=>make_saved_draft(draft,build_output(product,forged,review,nutrition,evidence),new Date()));
});
