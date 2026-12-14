import test from 'node:test';
import assert from 'node:assert/strict';
import { clause_catalog, regulatory_evidence, evidence_revision } from '../services/regulatory_evidence.ts';
import { review_regulations } from '../services/regulatory_review.ts';
import { clauses_for_row } from '../services/label_clauses.ts';
import { law_confirm_status, rules_baseline } from '../services/law_confirm.ts';
import { basis_links } from '../services/basis_links.ts';

const product={source:{},fields:[],components:[],net_content:{confirmed:null}};
const checks = (country, pack='unit') => regulatory_evidence(country,review_regulations(product,country,pack)).checks;
for(const country of ['sg','fr'])test(country+'의 검토 항목마다 직접 근거와 원문 대조 기록을 남기며 승인으로 취급하지 않는다',()=>{
  for(const pack of ['unit','outer']){
    const rows=checks(country,pack);
    assert.equal(rows.length,14);
    for(const row of rows) {
      assert.equal(row.coverage,'partial',row.id);
      for (const s of row.sources) {
        assert.equal(s.compared_at,'2026-12-14');
        assert.equal(s.checked_at,null);
        assert.equal(s.latest_verified,false);
        assert.ok(s.version&&!s.version.includes('현행본'));
      }
    }
    assert.deepEqual(new Set(rows.flatMap(r=>r.sources.map(s=>s.ref))),new Set(clause_catalog[country].map(s=>s.ref)));
  }
});
test('프랑스 소비법 원문과 EU 로트 지침을 따로 연결하며 예외·법정 명칭·사용법을 구분한다',()=>{
  const refs=id=>checks('fr').find(c=>c.id===id).sources.map(s=>s.ref);
  assert.ok(refs('A01').includes('Article 17')&&refs('A01').includes('R412-7'));
  assert.ok(refs('A09').includes('R412-3~6'));
  assert.match(clauses_for_row('fr','lot')[0].summary,/일.*월/);
  assert.ok(clauses_for_row('fr','instructions').some(c=>c.ref==='Article 27'));
  assert.ok(refs('E01').includes('Article 16'));
  assert.ok(refs('H01').includes('Article 7'));
});
test('SG 영양·포장·기한·표시의 근거와 예외를 구분한다',()=>{
  const refs=id=>checks('sg').find(c=>c.id===id).sources;
  assert.ok(refs('H01').some(c=>c.ref==='Regulation 9B'&&c.summary_ko.includes('유기농')));
  assert.ok(refs('E01').some(c=>c.ref==='Regulation 79'));
  assert.ok(refs('E01').some(c=>c.ref==='Regulation 184C'));
  assert.ok(refs('E01').some(c=>c.summary_ko.includes('전체 표면적 100 cm² 미만')));
  assert.ok(refs('G02').some(c=>c.summary_ko.includes('최대 면 10 cm² 미만')));
  assert.ok(refs('A10').some(c=>c.summary_ko.includes('4자리')));
  assert.match(basis_links('싱가포르 식품규정 9B(5)')[0].href,/#pr9B-/);
});
test('옛 기준의 담당자 기록과 저장본은 새 대조로 갱신되지 않는다',()=>{
  assert.notEqual(evidence_revision,'legacy-v3f2-20261210-r2');
  assert.notEqual(rules_baseline.id,'labels-rules-20261210');
  const now=new Date('2026-12-14T00:00:00Z');
  const old={at:now.toISOString(),baseline:'labels-rules-20261210',country:'sg',by:'demo'};
  assert.equal(law_confirm_status(old,'sg',now).fresh,false);
});
