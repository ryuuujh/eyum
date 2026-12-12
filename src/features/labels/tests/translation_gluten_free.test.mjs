// 2026-12-11 최유진: 담당자 "이렇게 할거면 그냥 번역 자체를 제대로 해" — 실제 화면 사유
//  "제품명 (원문에 없는 부정 의미 추가 · AI 후보(미적용): TOTTEOK GF (Sans Gluten))", "원재료 (주정: AI가 불확실로 응답)",
//  "주의 문구 (절별 부정 의미가 원문과 다름 · 비함유 표현과 함유·혼입 가능 표현이 서로 바뀜(글루텐 함유 곡류(밀 등)))" + 같은 사유의 내부 키 줄 중복.
// 원인: ① 검사 사전이 "글루텐 프리"의 "프리"를 '없음'으로 몰라 정상 번역 "Sans gluten"을 막음 ② 번역 지시에 약어 유지·용어 번역어가 없음 ③ 사유 중복 표시.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {meaning_problems,allergen_ko} from '../services/ai_translation.ts';
import {has_source_negation,claim_problems,precaution_problems,negation_clause_problems} from '../services/ai_checks.ts';

const src=p=>readFileSync(new URL(`../${p}`,import.meta.url),'utf8');
const label=g=>allergen_ko[g]??g;
const negation_issues=p=>p.filter(x=>/부정|비함유/.test(x));

test('"글루텐 프리"는 원문의 없음 표현: Sans gluten·gluten-free 번역을 막지 않음', ()=>{
  for(const s of ['글루텐 프리','글루텐프리','또떡 GF (글루텐프리)','무글루텐','gluten free'])assert.ok(has_source_negation(s),s);
  assert.deepEqual(negation_issues(meaning_problems('또떡 GF (글루텐프리)','TOTTEOK GF (Sans gluten)','fr')),[]);
  assert.deepEqual(negation_issues(meaning_problems('글루텐 프리','Gluten-free','en')),[]);
  assert.deepEqual(negation_issues(meaning_problems('글루텐 프리','Gluten free','en')),[],'붙임표 없는 gluten free도 없음 표현');
  assert.deepEqual(claim_problems('글루텐 프리 제품입니다.','Produit sans gluten.',label),[],'비함유 ↔ 비함유');
});

test('여전히 막는 것: 원문에 없는 "글루텐 없음"을 덧붙이거나, 글루텐 프리를 함유로 뒤집은 번역', ()=>{
  assert.ok(meaning_problems('또떡 GF','TOTTEOK GF (Sans Gluten)','fr').includes('원문에 없는 부정 의미 추가'),'GF를 Sans Gluten으로 풀면 계속 확인 필요');
  assert.ok(meaning_problems('글루텐 프리','Contient du gluten','fr').includes('부정 의미 누락'));
  assert.ok(claim_problems('글루텐 프리 제품입니다.','Contient du gluten.',label).some(x=>x.includes('비함유')));
});

test('프리미엄·프리믹스·아프리카는 없음 표현이 아님', ()=>{
  for(const s of ['프리미엄 떡볶이','떡 프리믹스','남아프리카공화국산'])assert.equal(has_source_negation(s),false,s);
  for(const s of ['탈산소제는 먹지 마시고','먹지 말고 빼세요','열지 마라'])assert.ok(has_source_negation(s),`연결형 금지: ${s}`);
});

test('실제 주의 문구 형태: 글루텐 프리 첫 문장 + 금지·주의 문장들이 정상 번역이면 통과', ()=>{
  const ko='글루텐 프리. 개봉 후 바로 드세요. 떡과 함께 들어 있는 탈산소제는 먹지 마시고 조리 전에 빼 주세요. 전자레인지 조리 후 용기가 뜨거울 수 있으니 주의하세요.';
  const fr="Sans gluten. Consommer immédiatement après ouverture. Ne pas manger l'absorbeur d'oxygène emballé avec les gâteaux de riz ; retirez-le avant la cuisson. Faites attention car le récipient peut devenir chaud après le passage au micro-ondes.";
  assert.deepEqual(negation_clause_problems(ko,fr),[]);
  assert.deepEqual(negation_issues(precaution_problems(ko,fr,label,'fr')),[]);
});

test('번역 지시: 제품명 약어·브랜드 유지(GF를 풀지 않음), 글루텐 프리·주정·탈산소제 번역어, 지시 버전 v4(예전 캐시 미사용)', ()=>{
  const server=src('server/ai_translate_server.ts');
  assert.ok(server.includes('never turn "GF" into "Sans Gluten"'));
  assert.ok(server.includes('"sans gluten" (French)')&&server.includes('"alcool éthylique" (French)')&&server.includes('"absorbeur d\'oxygène" (French)'));
  assert.ok(src('services/ai_translation.ts').includes("export const ai_prompt_version = 'labels-ai-prompt-v8';"));
});

test('AI 번역 확인 필요: 줄 단위 안내에 이미 있는 사유는 내부 키 줄로 다시 보이지 않고, 남는 줄은 한국어 이름', async ()=>{
  const {label_review_result}=await import('../services/review_display.ts');
  const row=(key,label_ko,note,extra={})=>({key,label_ko,title:key,text:'',status:'pending',reason:'',ai:{source_text:'',source_lang:'ko',back_ko:'',model:'m',uncertain:true,note},...extra});
  const rows=[row('product_name','제품명','원문에 없는 부정 의미 추가 · AI 후보(미적용): X'),row('storage','보관 방법','',{ai:undefined})];
  const r=label_review_result({evidence:null,review:null,missing_inputs:[],missing_fields:[],rows:[],held_reasons:[],all_rows:rows,ai_issues:['product_name: 원문에 없는 부정 의미 추가','storage: 숫자 변경']});
  const item=r.action.find(a=>a.id==='ai_check');
  assert.deepEqual(item.lines,['제품명 (원문에 없는 부정 의미 추가 · AI 후보(미적용): X)','보관 방법: 숫자 변경']);
});
