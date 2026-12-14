// Run from a PR #48 checkout with dependencies installed:
// node --no-warnings --import ./tests/ts_resolve_hook.mjs --test path/to/qa48_origin.mts
import test from 'node:test';
import assert from 'node:assert/strict';
import {fresh_doc} from '@/features/export_documents/defaults';
import {fta_decision} from '@/features/export_documents/fta_origin';
import {product_lines, origin_kind, origin_unknown, origin_all_foreign, fta_scope, fta_on_for, form_data} from '@/features/export_documents/calc';
import {build_lanes, lane_origin} from '@/features/export_declaration/rules';

function check(origin: string) {
 const product = (code: string, hs: string, raw: string) => ({code, name_ko:code, name_en:code, net_content:100, net_unit:'g', hs6:hs.slice(0,6), hsk10:hs, hs_pending:null,units_per_ctn:10,ctn_net_kg:1,ctn_gross_kg:2,ctn_size_cm:null,unit_gross_g:null,origin_country:raw,origin_pending:null});
 const products=[product('Sample A','1905909090','대한민국'), product('Sample B','2103909090',origin)];
 const d=fresh_doc(); d.dest_country='fr';d.items=Object.fromEntries(products.map(p=>[p.code,{ctn:1,price:8}]));
 const lines=product_lines(products,d); d.fta_decl_for='한-EU FTA'; d.fta_decl_scope=fta_scope(lines,[]);
 const dec=fta_decision('fr',16,'EUR',null,origin_unknown(lines,[]),{on_for:fta_on_for(d,lines,[]),all_foreign:origin_all_foreign(lines,[])});
 const data=form_data(d,'fr',lines,[],dec);
 const lane=lane_origin(build_lanes(lines,[])[1],d);
 return {kind:origin_kind(origin), ci:data.origin, issued:!!data.origin_decl, lane:lane.code||lane.kind};
}
for(const [raw,code] of [['Vietnam (VN)','VN'],['Korea (KR)','KR']])test('정상 대조 '+raw,()=>{const out=check(raw); console.log(raw,out);assert.equal(out.lane,code);assert.equal(out.issued,true)});
for(const raw of ['Vietnam (CN)','Vietnam (KR)','/','-'])test('원산지 확인 필요 '+raw,()=>{const out=check(raw);console.log(raw,out);assert.equal(out.issued,false);assert.equal(out.lane,'fix')});

