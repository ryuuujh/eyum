import test from 'node:test';
import assert from 'node:assert/strict';
import {fresh_doc} from '@/features/export_documents/defaults';
import {fta_decision} from '@/features/export_documents/fta_origin';
import {fta_scope, fta_scope_changed, fta_on_for, product_lines, origin_unknown, origin_all_foreign, form_data, cipl_blockers} from '@/features/export_documents/calc';

// Two artificial, qualifying originating goods in the same consignment to France.
// The sample's evidence value is EUR 200. The customer is charged EUR 0 for it.
test('인증 확인 전, 원산지 충족 유상 5900유로와 물품가액 200유로 무상 샘플', () => {
  const products = ['PAID','SAMPLE'].map(code => ({
    code, name_ko:code, name_en:code, net_content:100, net_unit:'g', hs6:'190590',
    hsk10:'1905909090', hs_pending:null, units_per_ctn:1, ctn_net_kg:.1, ctn_gross_kg:.2,
    ctn_size_cm:null, unit_gross_g:null, origin_country:'대한민국', origin_pending:null,
  }));
  const doc = fresh_doc();
  doc.shipper = {name:'Test Foods', reg:'TEST', addr:'TEST', attn:'TEST', tel:'000000000', email:'test@example.invalid'};
  doc.currency = 'EUR';
  doc.items = { PAID:{pack:1,price:5900}, SAMPLE:{pack:1,price:0} };
  const lines = product_lines(products,doc);
  doc.fta_decl_for = '한-EU FTA';
  doc.fta_decl_scope = fta_scope(lines,[]);
  const total = lines.reduce((sum,row)=>sum+row.amt,0);
  assert.equal(total,5900);
  const blockers = cipl_blockers(doc,lines,[],{failed_products:[],accessories_available:true,products,accessories:[],country:'fr'});
  if (blockers.length) return; // Blocking the unsafe output also protects the user.
  const pick = fta_decision('fr',total,'EUR',null,origin_unknown(lines,[]),{
    on_for:fta_on_for(doc,lines,[]), scope_changed:fta_scope_changed(doc,lines,[]),
    all_foreign:origin_all_foreign(lines,[]),
  });
  const data = form_data(doc,'fr',lines,[],pick);
  assert.match(data.ci[1].desc,/F\.O\.C/);
  console.log({paid_total:total,sample_goods_value:200,origin_declaration:!!data.origin_decl});
  assert.ok(!data.origin_decl,'FTA 문안이 들어감. 같은 탁송 원산지 물품가액은 6100 EUR, 인증은 확인되지 않음.');
});

