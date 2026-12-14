// 2026-12-12 담당자 지적 → FR 출처를 핵심 묶음(법령 · 집행위 해설 · DGCCRF 요약)과 조건부로 정리(§101).
import test from 'node:test';
import assert from 'node:assert/strict';
import {law_confirm_sources} from '../services/law_confirm.ts';
import {basis_links} from '../services/basis_links.ts';
import {output_checks} from '../services/output_checks.ts';
import {sheet_clause_basis} from '../services/label_clauses.ts';

const fr=law_confirm_sources.fr;
const core=fr.filter(s=>s.tier==='core'), cond=fr.filter(s=>s.tier==='conditional');

test('FR 출처: 모든 항목이 핵심 또는 조건부 · 핵심 9 = 법령 3(1169 · 소비법 제2절 · R412-18) + 해설 5(집행위 고시 4 · 영양 허용오차 지침) + DGCCRF 1',()=>{
 assert.equal(core.length+cond.length,fr.length);
 const urls=core.map(s=>s.url).join('\n');
 for(const k of ['CELEX:32011R1169','LEGISCTA000032807816','LEGIARTI000042662555','OJ:C:2018:196','52017XC1213(01)','52017XC1121(01)','52020XC0131(01)','guidance_tolerances','dgccrf/les-fiches-pratiques/etiquetage-des-denrees-alimentaires-les-regles-connaitre'])assert.ok(urls.includes(k),k);
 assert.equal(core.length,9);
 // 2026-12-12: 장 전체(…810) 대신 표시 조항 제2절(…816)
 assert.ok(!fr.some(s=>s.url.includes('LEGISCTA000032807810')));
});

test('FR 조건부 7: 언제 보는지(when) 필수 · 냉동·색소·강조·글루텐·주원료 원산지·로트·유기농',()=>{
 for(const s of cond)assert.ok(s.when&&s.when.trim(),s.label);
 const urls=cond.map(s=>s.url).join('\n');
 for(const k of ['31989L0108','32008R1333','32006R1924','32014R0828','32018R0775','32011L0091','32018R0848'])assert.ok(urls.includes(k),k);
 assert.equal(cond.length,7);
 assert.match(cond.find(s=>s.url.includes('32018R0775')).baseline,/^통합본 2019-06-09/);
 assert.match(cond.find(s=>s.url.includes('32018R0848')).baseline,/^통합본 2025-03-25/);
});

test('뺀 것: Triman(환경법)·GMO(1829/2003·1830/2003, 혜윰 해당 없음)',()=>{
 const all=fr.map(s=>s.label+' '+s.url).join('\n');
 assert.ok(!all.includes('L541-9-3')); assert.ok(!/1829\/2003|1830\/2003|32003R1829|32003R1830/.test(all));
});

test('출처 링크: 집행위 고시·2018/775·DGCCRF 조각이 각 원문으로 이어짐',()=>{
 const h=basis_links('EU 1169/2011 제9조 · 집행위 Q&A 고시 · DGCCRF 표시 안내').map(b=>b.href);
 assert.ok(h[0].endsWith('#art_9'));
 assert.equal(h[1],'https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=OJ:C:2018:196:FULL');
 assert.equal(h[2],'https://www.economie.gouv.fr/dgccrf/les-fiches-pratiques/etiquetage-des-denrees-alimentaires-les-regles-connaitre');
 assert.match(basis_links('집행위 QUID 고시')[0].href,/52017XC1121\(01\)$/);
 assert.match(basis_links('집행위 알레르기 고시')[0].href,/52017XC1213\(01\)$/);
 assert.match(basis_links('집행위 주원료 원산지 고시')[0].href,/52020XC0131\(01\)$/);
 assert.match(basis_links('규칙 2018/775 제2조')[0].href,/32018R0775$/);
 assert.match(basis_links('EU 2018/848 제30조 제2항·제5항')[0].href,/02018R0848-20250325$/);
 assert.match(basis_links('프랑스 소비법 R412-9')[0].href,/LEGISCTA000032807816\/$/);
 assert.match(basis_links('프랑스 소비법 R412-18')[0].href,/LEGIARTI000042662555$/);
});

test('FR 확인 근거: 제품명 맨 위 핵심 묶음 · QUID에 집행위 고시 · 기한·원재료에 DGCCRF · 모든 FR 근거 조각에 링크',()=>{
 assert.equal(sheet_clause_basis.fr,'EU 1169/2011 제9조 · 집행위 Q&A 고시 · DGCCRF 표시 안내');
 const cs=output_checks('fr','unit',{frozen:true,gluten_free_claim:true,organic:true,empty_conditional:['instructions']});
 assert.match(cs.find(c=>c.id==='fr_quid').basis,/집행위 QUID 고시$/);
 assert.match(cs.find(c=>c.id==='fr_date_ddm').basis,/DGCCRF 표시 안내$/);
 assert.match(cs.find(c=>c.id==='fr_ingredient_names').basis,/DGCCRF 표시 안내$/);
 for(const c of cs)for(const b of basis_links(c.basis))assert.ok(b.href,`${c.id}: ${b.text}`);
});
