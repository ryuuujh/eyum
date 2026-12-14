import type { MappedProduct } from '../adapters/product_api';
import type { LabelCountry, LabelPack } from './label_generator';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { country_code_exact, is_unknown_value } from './ai_checks.ts';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { eu_doc, eurlex_html, source_urls } from './source_urls.ts';

type Row = { key: string; text: string; title?: string };
type Check = { id: string; title: string; label: string; basis: string; url: string; row: string };
const eu_url = eurlex_html(eu_doc.eu_1169_consolidated);
const sg_url = source_urls.sg_food_regulations + '?ProvIds=pr5-';
const eu = new Set('AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE'.split(' '));

// 원산지 제목은 LabelSheet가 출력한다. FR 원산지 다음에 적은 주원료 원산지는 완제품 원산지로 읽지 않는다.
const statement = /^(?:country of origin|product of|made in|produced in|manufactured in|pays d['’]origine|origine|fabriqué en|produit en)(?:\s*[:：]\s*|\s+|$)/i;
function country_part(text:string): string {
  const parts = text.split(/[;\n,]|\.(?=\s|$)/).map(s=>s.trim());
  const first = /^(?:re)?packed in\b/i.test(parts[0]) ? parts.find(s=>statement.test(s)) ?? parts[0] : parts[0];
  return first.replace(statement,'').trim();
}
const missing = (s:string) => !s || is_unknown_value(s) || /^(?:[-?.… ]+|unknown|inconnu[e]?|à confirmer|non renseigné[e]?|not available|n\.?a\.?|\[confirmation required\])$/i.test(s);

// 이름 첫 줄, 주소 다음 줄 형식이다. 제조원 주소와 현지 책임사업자 주소는 구분한다.
function address_error(country: LabelCountry, text: string): string | null {
  const address = text.includes('\n') ? text.split(/\r?\n/).slice(1).join('\n').trim() : text;
  if (!address) return null; // 양식의 필수 입력 검사에서 별도 처리
  const last = address.split(/[\n,;]/).at(-1)?.trim().replace(/(?:\s+\d{4,6})?\.?$/,'') ?? '';
  const code = country_code_exact(last);
  if (country === 'sg') {
    const location = address.replace(/(?:,|\s)*(?:singapore|sg)(?:\s*\d{6})?\.?$/i,'').trim();
    if (/^(?:(?:https?:\/\/|www\.)\S+|\S+@\S+\.\S+|(?:(?:tel|fax|phone)\s*:?\s*)?\+?\d[\d ()-]{6,})$/i.test(location)) {
      return '싱가포르 현지 사업자의 이메일·웹 주소·전화번호만으로는 부족합니다. 실제 소재지 주소를 입력하세요. (식품규정 5(4)(e))';
    }
    if (!location || /^(?:\d{6}|(?:p\.?\s*o\.?|post\s+office)\s*box\s*#?\s*[\w-]+)[ .]*$/i.test(location)) {
      return '싱가포르 현지 사업자 주소에 우편함이나 우편번호만 사용할 수 없습니다. 실제 소재지 주소를 입력하세요. (식품규정 5(4)(e)(i))';
    }
    if (code && code !== 'SG' && code !== 'IMPORT') return '싱가포르 현지 사업자 주소 끝의 국가가 싱가포르와 다릅니다. 수입자·유통업자·대리인의 소재지를 대조하세요. (식품규정 5(4)(e))';
  } else if (code && code !== 'IMPORT' && !eu.has(code)) {
    return 'EU 책임사업자 주소 끝의 국가가 EU 밖입니다. 판매 명의자 또는 EU 수입자의 주소를 확인하세요. (EU 1169/2011 제8·9조)';
  }
  return null;
}

// 문구 단서만으로 함량 표시 의무나 면제를 확정하지 않는다. 식품명과 원재료 양쪽에서 연결된 수치를 확인한다.
function named_without_quantity(name:string, ingredients:string): string[] {
  const names = name.match(/(?<!\p{L})(?:riz|blé|maïs|soja|fromages?|tomates?|crevettes?|poulet|porc|b(?:œ|oe)uf|piments?|sésame|lait|amandes?|cacahuètes?)(?!\p{L})/giu) ?? [];
  const out = new Set<string>();
  for (const word of names) {
    const term = word.toLowerCase().replace(/(?<!ï)s$/,'');
    const token = '(?<!\\p{L})' + term + 's?(?!\\p{L})';
    const percent = '\\d+(?:[.,]\\d+)?\\s*%';
    const adjacent = new RegExp(token + '\\s*[:(]?\\s*' + percent + '|' + percent + "\\s*(?:de |d['’])?" + token, 'iu');
    if (!adjacent.test(name) && !adjacent.test(ingredients)) out.add(term);
  }
  return [...out];
}

export function food_law(country: LabelCountry, product: MappedProduct, rows: readonly Row[], pack: LabelPack): { errors: string[]; checks: Check[] } {
  const errors: string[] = [], checks: Check[] = [];
  const row = (key:string) => rows.find(r => r.key === key);
  const value = (key:string) => row(key)?.text.trim().normalize('NFC') ?? '';
  const sg = country === 'sg', name = value('product_name'), origin = value('origin');
  if (row('product_name') && (missing(name) || !/\p{L}/u.test(name) || /^(?:product name|nom du produit|food name)$/i.test(name))) {
    errors.push('식품명에 임시 문구나 숫자만 표시할 수 없습니다. 실제 식품의 명칭을 입력하세요. ' + (sg ? '(식품규정 5(4)(a))' : '(EU 1169/2011 제17조)'));
  } else if (/^(?:tteok[\s-]?bokki|topokki|rabokki|[\p{L}\d-]+[®™])(?:[®™])?$/iu.test(name)) {
    checks.push({ id:country+'_name_description', row:'product_name', title:'고유명만 표시된 식품명',
      label:'이 이름이 판매국에서 통용되는 식품 명칭인지 확인하세요. 상표나 고유명만으로 식품을 구분할 수 없으면 현지어 설명을 덧붙이세요.',
      basis:sg?'싱가포르 식품규정 5(4)(a)':'EU 1169/2011 제17조', url:sg?sg_url:eu_url+'#art_17' });
  }
  for (const text of new Set([value('importer'),value('operator')])) {
    const error = address_error(country,text);
    if (error && !errors.includes(error)) errors.push(error);
  }

  const made_in = typeof product.manufacturing_country === 'string' ? country_code_exact(product.manufacturing_country) : null;
  const place = country_part(origin);
  const declared = country_code_exact(place);
  const conflict = made_in && declared && made_in !== declared;
  // 기존 양식은 제목과 값을 따로 저장한다. 과거 저장본 제목이 다르면 문구 자체의 원산지 표현도 살핀다.
  if (row('origin') && (sg || origin) && (missing(place) || (sg && /^(?:imported|domestic|local|EU|European Union|Asia|Europe|packed in\b.*|repacked in\b.*)$/i.test(place)))) {
    errors.push('원산지 표시에서 국가명을 확인할 수 없습니다. 포장 장소·권역·미확인 표시를 확인하세요. ' + (sg?'(식품규정 5(4)(e))':'(EU 1169/2011 제7·26조)'));
  } else if (sg && origin) {
    const heading = row('origin')?.title ?? 'Country of origin';
    if (!/^(?:country of origin|origin|product of|made in|produced in|manufactured in)\s*:?$/i.test(heading.trim()) && !statement.test(origin)) {
      errors.push('국가명과 함께 원산지임을 알리는 문구가 필요합니다. Product of Korea 등의 형식으로 표시하세요. (식품규정 5(4)(e)(iii))');
    } else {
      checks.push({ id:'sg_origin_evidence', row:'origin', title:'싱가포르 원산지 증빙 대조',
        label:(conflict?'표시 국가가 등록 제조국과 다릅니다. ':'')+'최종 취급 기록(1차 포장 등)과 원산지 국가명을 대조하세요. 단순 재포장이라면 원산지와 포장 장소를 구분하세요.',
        basis:'싱가포르 식품규정 5(4)(e) · SFA 라벨 가이드 (A)5', url:sg_url });
    }
  } else if (!sg && origin && (conflict || !declared || !made_in)) {
    checks.push({ id:'fr_origin_evidence', row:'origin', title:'완제품 원산지 근거 확인',
      label:(conflict?'표시 국가가 등록 제조국과 다릅니다. ':'제조국과 표시 원산지의 일치를 자동 확인할 수 없습니다. ')+'완제품의 법적 원산지 근거와 소비자를 오인시킬 표시가 없는지 확인하세요.',
      basis:'EU 1169/2011 제7·26조', url:eu_url+'#art_26' });
  }

  if (!sg && pack === 'unit') {
    const terms = named_without_quantity(name,value('ingredients'));
    if (terms.length) checks.push({id:'fr_named_ingredient_quantity', row:'ingredients', title:'식품명에 나온 원료의 함량 확인',
      label:terms.join(' · ')+' 옆에서 함량을 찾지 못했습니다. 식품명 안이나 바로 옆 또는 원재료 목록에서 해당 수치를 대조하세요. 생략했다면 부속서 VIII의 예외 근거를 확인하세요.',
      basis:'EU 1169/2011 제22조 · 부속서 VIII', url:eu_url+'#anx_VIII'});
    if (/\b(?:au sirop|en saumure|au vinaigre)\b/i.test(name) &&
        !rows.some(r=>/égoutté/iu.test(r.text) && /\d\s*(?:kg|g)\b/i.test(r.text))) {
      checks.push({id:'fr_drained_weight',row:'net_weight',title:'액체에 담긴 고형 식품',
        label:'시럽·소금물·식초가 부수적인 액체인지 확인하세요. 해당하면 순내용량과 별도로 액체를 뺀 고형물 순중량을 표시하세요.',
        basis:'EU 1169/2011 제23조 · 부속서 IX 5항',url:eu_url+'#anx_IX'});
    }
  }
  return {errors,checks};
}
