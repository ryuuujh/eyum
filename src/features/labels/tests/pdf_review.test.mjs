import test from 'node:test';
import {review_document_html,review_print_css} from '../services/pdf_review_document.ts';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validate_product} from '../adapters/product_validator.ts';
import {map_product} from '../adapters/product_mapper.ts';
import {generate_draft} from '../services/label_generator.ts';
import {plan_pdf,review_text,proof_text,print_blockers} from '../services/pdf_review.ts';
import {build_output} from '../services/label_output.ts';
import {review_ingredients} from '../services/ingredient_review.ts';
import {review_allergens} from '../services/allergen_review.ts';
import {review_nutrition} from '../services/nutrition_review.ts';
import {review_nutrition_label} from '../services/nutrition_label.ts';
import {review_regulations} from '../services/regulatory_review.ts';
import {summarize_review} from '../services/draft_review.ts';
import {regulatory_evidence} from '../services/regulatory_evidence.ts';
const raw=()=>JSON.parse(readFileSync(new URL('./demo_product_response.json',import.meta.url),'utf8'));
function setup(country='fr',pack='unit',size=null){
 const r=raw();if(size){const f=r.fields.find(x=>x.key===`product.${pack==='unit'?'label_size':'outer_label_size'}`);Object.assign(f,{raw:{...size,unit:'mm'},value:'가상 확인 치수',status:'confirmed',status_label:'확인됨',usable:true});r.summary.usable++;r.summary.missing--;r.packs[pack].label_area_mm=size;}
 const product=map_product(validate_product(r)),draft=generate_draft(product,country,pack),regulations=review_regulations(product,country,pack),nutrition=review_nutrition_label(review_nutrition(product),country,pack),review=summarize_review(product,country,pack,{ingredients:review_ingredients(product),allergens:review_allergens(product,country),nutrition,regulations});
 return {product,output:build_output(product,draft,review,nutrition,regulatory_evidence(country,regulations))};
}
const width=(s,pt)=>[...s].length*pt/10;
for(const c of ['fr','sg'])for(const k of ['unit','outer'])test(`${c} ${k} A4 검토본 및 실규격 검토본 분리`,()=>{const {output}=setup(c,k,{w:160,h:360});const a=plan_pdf(output,'review',width);assert.equal(a.width,210);assert.equal(a.height,297);assert.ok(a.pages.length>1);assert.ok(a.pages.every(p=>p[0].text.includes('실제 부착 금지')));const b=plan_pdf(output,'proof',width);assert.equal(b.width,160);assert.equal(b.height,360);assert.equal(b.pages.length,1);assert.match(b.pages[0][0].text,/DRAFT|BROUILLON/);assert.ok(print_blockers(output).length);});
test('부착 치수 미확인 시 실규격 검토본 차단',()=>{const {output}=setup();assert.throws(()=>plan_pdf(output,'proof',width));assert.ok(plan_pdf(output,'review',width).pages.length);});
test('작은 규격에서 자동 축소 및 추가 페이지 금지',()=>{const {output}=setup('fr','unit',{w:45,h:20});assert.throws(()=>plan_pdf(output,'proof',width),/공간 부족/);});
test('검토용 한국어·원문·법령 근거와 실제 문구 분리',()=>{const {output}=setup();assert.match(review_text(output).join(' '),/한국어 뜻/);assert.match(review_text(output).join(' '),/https:/);assert.doesNotMatch(proof_text(output).join(' '),/한국어 뜻|https:/);});
test('글꼴 측정 실패와 비정상 크기 차단',()=>{const {output}=setup();assert.throws(()=>plan_pdf(output,'review',()=>NaN));assert.throws(()=>plan_pdf(output,'review',width,0));});
test('A4 페이지 경계 및 원자료 불변',()=>{const {output}=setup();const before=JSON.stringify(output);const a=plan_pdf(output,'review',width);for(const p of a.pages)for(const l of p){assert.ok(l.x+width(l.text,a.pt)<=a.width-12+1e-8);assert.ok(l.y<=a.height-12);}assert.equal(JSON.stringify(output),before);});

for(const c of ['fr','sg'])for(const k of ['unit','outer'])test(`${c} ${k} 구조화 A4 검토본`,()=>{const {output}=setup(c,k);const before=JSON.stringify(output);const html=review_document_html(output);assert.match(html,/<table>/);assert.equal((html.match(/<tbody><tr>|<\/tr><tr>/g)||[]).length,output.nutrition.rows.length);assert.match(html,/실제 부착 금지/);assert.match(html,/부착 치수: 미확인/);assert.equal((html.match(/class="source"/g)||[]).length,new Set(output.evidence.checks.flatMap(c=>c.sources.map(s=>JSON.stringify(s)))).size);assert.equal(JSON.stringify(output),before);});
test('검토 항목과 영양표 페이지 분할 보호 및 반복 경고',()=>{assert.match(review_print_css,/break-inside:avoid/);assert.match(review_print_css,/@top-center/);assert.match(review_print_css,/counter\(page\)/);});
test('문구 및 법령 링크 HTML 삽입 차단',()=>{const {output}=setup();output.draft.rows[0].text='<img src=x onerror=alert(1)>';output.evidence.checks[0].sources[0].url='javascript:alert(1)';const html=review_document_html(output);assert.doesNotMatch(html,/<img|href="javascript:/);assert.match(html,/&lt;img/);});
test('법령 근거 연결 및 미확보 조건 보존',()=>{const {output}=setup();const html=review_document_html(output);assert.match(html,/보존 근거: \[1\]/);assert.match(html,/해당 조항 보존 근거 미확보/);assert.match(html,/href="https:/);assert.match(html,/최신성 미확정/);});
