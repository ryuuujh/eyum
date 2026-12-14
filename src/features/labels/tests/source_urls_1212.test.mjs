// 2026-12-12 최유진(담당자 질문): 공식 자료 주소는 services/source_urls.ts 한 곳에만 둔다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { eurlex_html, eurlex_txt, eurlex_all, eu_doc, source_urls, piste, eu_sparql_url, eu_cellar_celex_url } from '../services/source_urls.ts';
import { law_confirm_sources } from '../services/law_confirm.ts';
import { basis_links } from '../services/basis_links.ts';
import { regulation_sources } from '../services/regulatory_review.ts';
import { clause_catalog } from '../services/regulatory_evidence.ts';
import { law_watch_sources } from '../services/law_watch.ts';
import { fr_watch_sources, fr_watch_sparql_url, fr_watch_cellar_url } from '../services/law_watch_fr.ts';

const root = new URL('../', import.meta.url);
const code_files = dir => readdirSync(new URL(dir, root), { withFileTypes: true }).flatMap(d =>
  d.isDirectory() ? (d.name === 'tests' ? [] : code_files(`${dir}${d.name}/`)) : /\.tsx?$/.test(d.name) ? [`${dir}${d.name}`] : []);

test('라벨 코드에서 https 주소는 source_urls.ts에만 있다(SPARQL 쿼리의 이름표 IRI는 링크가 아니라 제외)', () => {
  const files = code_files('');
  assert.ok(files.includes('services/basis_links.ts') && files.includes('server/law_watch_server.ts'), '폴더 전체를 훑음');
  const stray = files.filter(f => f !== 'services/source_urls.ts').flatMap(f =>
    readFileSync(new URL(f, root), 'utf8').split('\n').map((l, i) => ({ f, i: i + 1, l }))
      .filter(({ l }) => /https?:\/\//.test(l) && !/PREFIX \w+: <http/.test(l)));
  assert.deepEqual(stray.map(s => `${s.f}:${s.i}`), []);
});

test('source_urls.ts 안에서도 같은 주소를 두 번 적지 않는다', () => {
  const src = readFileSync(new URL('services/source_urls.ts', root), 'utf8');
  const urls = [...src.matchAll(/'(https:\/\/[^']+)'/g)].map(m => m[1]);
  assert.ok(urls.length >= 15);
  assert.deepEqual(urls.filter((u, i) => urls.indexOf(u) !== i), []);
});

test('EUR-Lex 주소 세 모양과 문서 번호', () => {
  assert.equal(eurlex_html(eu_doc.eu_1169_consolidated), 'https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:02011R1169-20250401');
  assert.equal(eurlex_txt(eu_doc.ec_qa), 'https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=OJ:C:2018:196:FULL');
  assert.equal(eurlex_all(eu_doc.eu_2011_91), 'https://eur-lex.europa.eu/legal-content/EN/ALL/?uri=CELEX:32011L0091');
});

test('쓰는 곳이 모두 같은 주소를 가리킨다(출처 목록·화면 근거·자동 확인)', () => {
  const fr = law_confirm_sources.fr.map(s => s.url), sg = law_confirm_sources.sg.map(s => s.url);
  const href = t => basis_links(t)[0].href;
  // 프랑스 소비법·DGCCRF·SG 자료: 출처 목록과 화면 근거 링크가 같은 주소
  assert.ok(fr.includes(source_urls.fr_consumer_code_label_section) && href('소비법 R412-7') === source_urls.fr_consumer_code_label_section);
  assert.ok(fr.includes(source_urls.fr_r412_18) && href('소비법 R412-18') === source_urls.fr_r412_18);
  assert.ok(fr.includes(source_urls.dgccrf_labelling) && href('DGCCRF 표시 안내') === source_urls.dgccrf_labelling);
  assert.ok(sg.includes(source_urls.hpb_nutrition_labelling) && href('HPB 영양표시 가이드') === source_urls.hpb_nutrition_labelling);
  assert.ok(sg.includes(source_urls.sfa_amendment_briefing) && href('SFA 개정 브리핑') === source_urls.sfa_amendment_briefing);
  assert.equal(regulation_sources.sg, source_urls.sfa_labelling_page);
  assert.ok(clause_catalog.sg.every(c => c.url === source_urls.sg_food_regulations));
  assert.ok(clause_catalog.fr.every(c => c.law==='Code de la consommation' ? c.url===source_urls.fr_consumer_code_label_section : c.law==='Directive 2011/91/EU' ? c.url===eurlex_txt(eu_doc.eu_2011_91) : c.url.startsWith(`${eurlex_txt(eu_doc.eu_1169_consolidated)}#art_`)));
  assert.deepEqual([...new Set(law_watch_sources.map(s => s.page_url))].sort(), [source_urls.sfa_consultation_page, source_urls.sfa_labelling_page].sort());
  assert.equal(fr_watch_sources.find(s => s.id === 'fr_consumer_code').url, source_urls.fr_consumer_code_label_section);
  assert.equal(fr_watch_sparql_url, eu_sparql_url); assert.equal(fr_watch_cellar_url, eu_cellar_celex_url);
  assert.ok(piste.sandbox.oauth.startsWith('https://sandbox-oauth.piste.gouv.fr/') && piste.production.api.startsWith('https://api.piste.gouv.fr/'));
});

test('HPB 주소는 정식 주소(food-and-beverage) 하나로', () => {
  assert.equal(source_urls.hpb_nutrition_labelling, 'https://www.hpb.gov.sg/healthy-living/food-and-beverage/nutrition-labelling-and-claims/');
  assert.ok(!law_confirm_sources.sg.some(s => s.url.includes('/food-beverage/')));
});
