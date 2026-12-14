// 12/7 채주현 피드백 6번: 주의 문구(선택) 입력 안내를 한국어 예시로. 안내는 placeholder일 뿐 라벨 내용에 자동 입력하지 않는다(프랑스·싱가포르 동일).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validate_product} from '../adapters/product_validator.ts';
import {map_product} from '../adapters/product_mapper.ts';
import {generate_draft} from '../services/label_generator.ts';
import {fill_from_product} from '../services/source_fill.ts';
import {optional_row_keys} from '../services/review_display.ts';
const product=()=>map_product(validate_product(JSON.parse(readFileSync(new URL('./demo_product_response.json',import.meta.url),'utf8'))));
const ws=readFileSync(new URL('../components/label_workspace.tsx',import.meta.url),'utf8');
test('주의 문구 입력 안내는 국가와 무관하게 같은 한국어 예시 placeholder, 값(value)은 초안 문구 그대로',()=>{
 assert.ok(ws.includes('placeholder="예: 개봉 후 즉시 섭취, 가열 시 화상 주의 등"'));
 assert.ok(!ws.includes("Précautions (facultatif)")&&!ws.includes("Precautions (optional)"),'국가별 분기 placeholder 제거');
 // 12/7: 입력창에는 사용자가 쓴 원문(번역이 붙어 있으면 그 원문)을 보이고, 입력·저장 경로(apply_preview_edit)는 그대로다.
 assert.ok(ws.includes("value={note_text}")&&ws.includes("apply_preview_edit('precaution',e.target.value)"),'입력·저장 경로 그대로');
});
test('예시는 라벨 내용이 아니다: 두 나라·두 포장 모두 주의 문구 줄은 비어 있고 선택 항목(빨간 칸 아님)으로 남는다',()=>{
 const p=product();
 for(const c of ['fr','sg'])for(const pack of ['unit','outer']){
  const row=fill_from_product(p,generate_draft(p,c,pack)).rows.find(r=>r.key==='precaution');
  assert.equal(row.text,'',`${c} ${pack}`);
  assert.ok(!/개봉|화상/.test(row.text));
 }
 assert.ok(optional_row_keys.includes('precaution'));
});
