import assert from 'node:assert/strict';
import test from 'node:test';
import { build_document_option, type DocumentOption, type StatusRow } from '@/features/accessories/document_fields';

const option: DocumentOption = {
  accessory_id: 'item', option_id: 'option', export_selected: true,
  item_name: '볼펜', item_name_en: null, option_name: '기본', management_code: null,
  hs6: '960810', hsk10: '9608100000', material: null, origin: null,
  unit_weight_g: null, units_per_ctn: null, ctn_net_kg: null, ctn_gross_kg: null,
  ctn_l_cm: null, ctn_w_cm: null, ctn_h_cm: null, unit_price: null, currency: null,
};
const status = (field_key: string, value: StatusRow['status']): StatusRow => ({
  entity_type: 'accessory_option', entity_id: option.option_id,
  field_key, status: value, note: null, wait_reason: null,
});

test('HS6 보류 시 이전에 확인된 HSK10도 서류에서 사용하지 않는다', () => {
  for (const external of [false, true]) {
    const { fields } = build_document_option(option, [status('hs6', 'on_hold'), status('hsk10', 'confirmed')], external);
    assert.deepEqual(fields.filter(({ field }) => ['hs6', 'hsk10'].includes(field)).map(({ status, usable, raw }) =>
      [status, usable, raw]), [['on_hold', false, null], ['on_hold', false, null]]);
  }
});

test('HS6만 확정하거나 두 코드를 다시 확정한 경우 서류에서 해당 코드를 사용할 수 있다', () => {
  for (const hsk10 of ['missing', 'confirmed'] as const) {
    const { fields } = build_document_option(option, [status('hs6', 'confirmed'), status('hsk10', hsk10)], true);
    assert.equal(fields.find(({ field }) => field === 'hs6')?.usable, true);
    assert.equal(fields.find(({ field }) => field === 'hsk10')?.usable, hsk10 === 'confirmed');
  }
});
