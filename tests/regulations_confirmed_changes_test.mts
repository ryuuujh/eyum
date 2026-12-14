import assert from 'node:assert/strict';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { GET } from '../src/app/api/regulations/notices/route.ts';
import { RegulationChangeDetail } from '../src/features/regulations/regulation_change_detail.tsx';
import { bundled_sg_reference } from '../src/features/regulations/sg_rules.ts';
import { countries } from '../src/lib/workspace_navigation.ts';

test('실제 알림 GET에서 두 국가의 확인된 변경만 보내며 상세는 같은 국가·ID의 자료를 표시한다', async t => {
  for (const [name, value] of Object.entries({ NEXT_PUBLIC_SUPABASE_URL: 'https://test.invalid', PRODUCT_WRITE_SERVICE_KEY: 'test' })) {
    const previous = process.env[name];
    process.env[name] = value;
    t.after(() => { if (previous === undefined) delete process.env[name]; else process.env[name] = previous; });
  }
  t.mock.timers.enable({apis: ['Date'], now: new Date('2026-12-11T00:00:00Z')});
  const base = {id:'example_revision', status:'confirmed', topic:'required_document', title:'가상 서류 변경',
    before:'이전 서류', after:'새 서류', effective_on:'2027-01-01', confirmed_on:'2026-12-10', source_name:'시험용 기관 공지',
    source_url:'https://www.sfa.gov.sg/test'};
  const fr = {...base, topic:'import_requirement', after:'프랑스 새 요건', source_url:'https://eur-lex.europa.eu/test'};
  const reference = structuredClone(bundled_sg_reference);
  for (const source of Object.values(reference.sources)) source.checked_on = '2020-01-01';
  let fr_error = false;
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    assert.equal(url.hostname, 'test.invalid');
    if (url.searchParams.get('reference_key') === 'eq.rules') return Response.json([{payload:reference}]);
    assert.equal(url.searchParams.get('reference_key'), 'eq.confirmed_changes');
    if (url.searchParams.get('country_code') === 'eq.fr') {
      if (fr_error) return Response.json({message:'test failure'}, {status:403});
      return Response.json([{payload:[fr]}]);
    }
    const invalid = [
      {status:'draft'}, {confirmed_on:'2027-01-01'}, {effective_on:'2026-02-30'}, {before:base.after},
      {after:' '}, {source_url:'https://sfa.gov.sg.example.com/test'}, {source_url:'https://example.org@www.sfa.gov.sg/test'},
    ].map((overrides,i) => ({...base,id:'invalid_'+i,...overrides}));
    return Response.json([{payload:[base,...invalid]}]);
  });
  const body = await (await GET()).json();
  assert.equal(body.available, true);
  assert.equal(body.unresolved, 3);
  assert.equal(body.notices.filter((n: {kind:string}) => n.kind === 'sfa_source_recheck').length, 1);
  for (const country of countries) {
    const id = 'regulation_change:' + country.code + ':' + base.id;
    const notice = body.notices.find((n: {id:string}) => n.id === id);
    assert.match(notice.category, new RegExp(country.name+' 규정 변경'));
    assert.equal(notice.kind, 'regulation_change');
    assert.equal(notice.detected_at,'2026-12-09T15:00:00.000Z');
    const url = new URL(notice.link, 'http://localhost');
    assert.equal(url.pathname,'/regulations');
    assert.equal(url.searchParams.get('country'),country.code);
    const page = renderToStaticMarkup(await RegulationChangeDetail({country, id:url.searchParams.get('change')!}));
    for (const text of ['변경 전',base.before,'변경 후',country.code === 'fr' ? fr.after : base.after,
      base.effective_on,base.confirmed_on,country.code === 'fr' ? fr.source_url : base.source_url]) assert.ok(page.includes(text));
    const missing = renderToStaticMarkup(await RegulationChangeDetail({country, id:'invalid_0'}));
    assert.match(missing,/찾을 수 없어요/);
  }
  t.mock.timers.setTime(new Date('2026-12-12T00:00:00Z').getTime());
  assert.deepEqual(await (await GET()).json(), body);
  fr_error = true;
  const partial = await (await GET()).json();
  assert.equal(partial.partial,true);
  assert.equal(partial.unresolved,2);
  assert.match(renderToStaticMarkup(await RegulationChangeDetail({country:countries[1],id:base.id})), /다시 불러오기/);
});
