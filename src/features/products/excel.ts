// 엑셀 내려받기 2종 (Claude)
// ① 제품 정보 정리본: 값만 (상태 · 근거 · 칸 ID 없음). 기업 보관 · 외부 공유용
// ② 기업 요청 목록: 비어 있거나 확인이 필요한 칸만. 답변 선택 + 기입란, 숨긴 칸 ID로 다시 올리기
// external = 외부 공유용: 단가 · 라벨에 안 나오는 위탁 제조사를 뺀다 (주소는 제품 칸에 저장하지 않음)
import 'server-only';
import ExcelJS from 'exceljs';
import type { Nutrition } from '@/features/products/types';
import type { ProductDetail } from './data';
import { basis_mismatch, calc_nutrition, usable_nutrient } from './nutrition';
import { format_hs_code } from './hs_format';
import { is_rice_cake } from './fields';
import { ko_shown } from './ko_text';

const FONT = '맑은 고딕';
const NAVY = 'FF1D2B4F', GREY = 'FF5D6574', LINE = 'FFE1E5ED';
const DASH = '—';

type Formula = { formula: string; result: number | string };
type Cell = string | number | Formula | null | undefined;
const is_formula = (x: unknown): x is Formula => typeof x === 'object' && x !== null && 'formula' in x;
const is_num = (x: unknown) => typeof x === 'number' || is_formula(x);
const v = (x: Cell) => (is_formula(x) ? x : x == null || x === '' || x === '미확인' ? DASH : x);
const today = () => new Date().toISOString().slice(0, 10);
const r2 = (x: number | null | undefined) => (x == null ? null : Math.round(x * 100) / 100);

// 11/29 채채: 엑셀 표처럼(색 채운 머리줄) 말고 문서처럼 — 머리줄은 굵은 글자 + 아래 진한 선만, 줄은 옅은 선
function head_cell(c: ExcelJS.Cell) {
  c.font = { name: FONT, size: 10, bold: true, color: { argb: NAVY } };
  c.border = { bottom: { style: 'medium', color: { argb: NAVY } } };
  c.alignment = { vertical: 'bottom', wrapText: true };
}

function title(ws: ExcelJS.Worksheet, text: string, sub?: string) {
  ws.addRow([text]).font = { name: FONT, size: 14, bold: true };
  if (sub) ws.addRow([sub]).font = { name: FONT, size: 9, color: { argb: GREY } };
  ws.addRow([]);
}

function table(ws: ExcelJS.Worksheet, headers: string[], rows: Cell[][], widths: number[], opt: { group?: number; num?: number[] } = {}) {
  const h = ws.addRow(headers);
  h.eachCell(head_cell);
  h.height = 20;
  const header_row = h.number;
  let prev: Cell = undefined;
  for (const r of rows) {
    const vals = r.map((x, i) => (opt.num?.includes(i) && (typeof x === 'number' || is_formula(x)) ? x : v(x)));
    if (opt.group != null) { const g = vals[opt.group]; if (g === prev) vals[opt.group] = ''; else prev = g; }
    const row = ws.addRow(vals);
    row.eachCell({ includeEmpty: true }, (c, i) => {
      c.font = { name: FONT, size: 10, bold: opt.group === i - 1 && c.value !== '' };
      c.alignment = { vertical: 'top', wrapText: true, horizontal: opt.num?.includes(i - 1) && is_num(c.value) ? 'right' : undefined };
      c.border = { bottom: { style: 'thin', color: { argb: LINE } } };
      if (opt.num?.includes(i - 1) && is_num(c.value)) c.numFmt = '#,##0.00';
    });
  }
  widths.forEach((w, i) => (ws.getColumn(i + 1).width = w));
  ws.views = [{ state: 'frozen', ySplit: header_row, showGridLines: false }];
  ws.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 };
}

const file_name = (d: ProductDetail, kind: string) => `${d.product.name_ko}_${kind}_${today().replace(/-/g, '')}.xlsx`;

// ---------- ① 정리본 ----------
export const SUMMARY_PARTS = [
  { key: 'basic', label: '기본 정보' }, { key: 'comps', label: '구성품' }, { key: 'ingredients', label: '원재료' },
  { key: 'nutrition', label: '영양성분' }, { key: 'label', label: '표시 정보' }, { key: 'export', label: '수출 · 물류' },
] as const;

/** parts: 넣을 시트 key 목록 (없으면 전부) */
export async function summary_workbook(d: ProductDetail, external: boolean, parts?: string[]) {
  const want = (k: string) => !parts?.length || parts.includes(k);
  const p = d.product;
  const e = d.exportInfo;
  const wb = new ExcelJS.Workbook();
  // 엑셀이 열 때 수식을 다시 계산한다 (미리 넣은 결과 0이 빈칸으로 저장되는 경우가 있어서)
  wb.calcProperties.fullCalcOnLoad = true;
  const sub = `${today()} 기준${external ? ' · 외부 공유용' : ''}`;
  const comps = d.components;
  // 외부 공유용은 공개하지 않는 값의 줄을 아예 넣지 않는다 ("뺐습니다" 같은 문구도 남기지 않음)
  const mfr_rows = (c: (typeof comps)[number]['component']): Cell[][] => (external && c.manufacturer_public !== true ? [] : [[c.name, '제조원', c.manufacturer_name]]);
  const amt = (pc: (typeof comps)[number]) => `${pc.amount} ${pc.unit} × ${pc.quantity}`;

  let ws: ExcelJS.Worksheet;
  if (want('basic')) {
  ws = wb.addWorksheet('기본 정보');
  title(ws, `${p.name_ko} 기본 정보`, sub);
  table(ws, ['항목', '내용'], [
    ['제품명 (국문)', p.name_ko], ['제품명 (영문)', p.name_en],
    ['구성', comps.map((c) => `${c.component.name} ${amt(c)}`).join(' · ')],
    ['총 내용량', p.net_content_value != null ? `${p.net_content_value} ${p.net_content_unit ?? ''}${p.net_content_note ? ` (${p.net_content_note})` : ''}` : null],
    ['1회 제공량', p.serving_desc ? `${p.serving_desc}${p.servings_per_pack ? ` (총 ${p.servings_per_pack}회)` : ''}` : null],
    ['보관 조건', p.storage_condition], ['기한', p.date_period ? `${p.date_type ?? ''} ${p.date_period}`.trim() : null],
    ['완제품 제조원', p.manufacturer_name], ['완제품 제조국', p.finished_country], ['바코드 (GTIN)', p.gtin], ['할랄 인증', p.halal],
  ], [22, 64]);

  }
  if (want('comps')) {
  ws = wb.addWorksheet('구성품');
  title(ws, '구성품 정보', sub);
  table(ws, ['구성품', '항목', '내용'], comps.flatMap(({ component: c, ...pc }) => [
    [c.name, '중량 · 수량', amt({ component: c, ...pc })], ...mfr_rows(c), [c.name, '품목보고번호', c.report_no],
    [c.name, '식품유형', c.food_type_kr], [c.name, '동물성 가공원료', c.animal_ingredient === '있음' ? `있음 (${c.animal_ingredient_detail ?? ''})` : c.animal_ingredient],
    // 증숙 여부: 떡이면 값, 식품유형이 확인됨이고 떡이 아니면 '해당 없음'(확인 전이면 '식품유형 확인 후 판단'), 식품유형이 비면 줄을 넣지 않음 (화면 · 통로와 같은 기준)
    ...(c.food_type_kr?.trim() ? [[c.name, '공장 증숙 여부', is_rice_cake(c.food_type_kr) ? c.steamed : d.statuses.find((x) => x.entity_type === 'component' && x.entity_id === c.id && x.field_key === 'food_type_kr')?.status === 'confirmed' ? '해당 없음' : '식품유형 확인 후 판단']] : []),
    [c.name, '교차접촉 알레르기', c.cross_contact],
    ...(pc.unit === 'mL' ? [[c.name, '한 포 실중량', c.unit_weight_g != null ? `${c.unit_weight_g} g` : null]] : []),
    [c.name, '영양성분 자료', c.nutrition_source],
  ]), [18, 22, 48], { group: 0 });

  }
  if (want('ingredients')) {
  ws = wb.addWorksheet('원재료');
  title(ws, '원재료 (구성품별, 많이 든 순)', sub);
  table(ws, ['구성품', '순서', '원재료', '원산지', '첨가물 용도 · INS', '알레르기'], comps.flatMap(({ component: c }) => {
    const list = d.ingredients.filter((i) => i.component_id === c.id && !i.parent_id).sort((a, b) => a.seq - b.seq);
    if (!list.length) return [[c.name, null, null, null, null, null]];
    const all = d.ingredients.filter((i) => i.component_id === c.id);
    const line = (i: (typeof all)[number], no: string, name: string) => [c.name, no, name, i.origin, [i.additive_function, i.ins_no && `INS ${i.ins_no}`].filter(Boolean).join(' · '), i.allergens.join(', ')];
    return list.flatMap((i) => [line(i, String(i.seq), i.name),
      ...all.filter((k) => k.parent_id === i.id).sort((a, b) => a.seq - b.seq).map((k) => line(k, `${i.seq}-${k.seq}`, `  └ ${k.name}`))]);
  }), [18, 8, 20, 14, 24, 16], { group: 0 });

  }
  if (want('nutrition')) {
  ws = wb.addWorksheet('영양성분');
  title(ws, '영양성분', sub);
  const n = calc_nutrition(comps, p.servings_per_pack);
  const keys: (keyof Nutrition)[] = ['kcal', 'sodium_mg', 'carb_g', 'sugar_g', 'fat_g', 'sat_fat_g', 'trans_fat_g', 'cholesterol_mg', 'protein_g'];
  const num = [...keys.map((_, i) => i + 2), 11, 12];
  // 12/7 채채: 합산·나눗셈을 숫자 대신 수식으로 (구성품 줄 값을 고치면 아래 합계가 따라 바뀜)
  const first = 5, last = 4 + comps.length;
  const total_row = last + 1;
  const col = (i: number) => String.fromCharCode(67 + i); // C..K
  const amount = (pc: (typeof comps)[number]) => pc.amount * pc.quantity;
  const weight = (pc: (typeof comps)[number]) => (pc.unit === 'g' ? amount(pc) : pc.component.unit_weight_g != null ? pc.component.unit_weight_g * pc.quantity : null);
  const weights = comps.map(weight);
  const total_weight = weights.every((w) => w != null) ? (weights as number[]).reduce((a, b) => a + b, 0) : null;
  const wt = `$M$${total_row}`;
  const f = (formula: string, result: number | null | undefined): Formula => ({ formula, result: result ?? DASH });
  const rng = (c: string) => `${c}${first}:${c}${last}`;
  const rows: Cell[][] = [
    ...comps.map((pc) => [
      pc.component.name, pc.unit === 'mL' ? '100mL당' : '100g당',
      // 12/8 PR #42 리뷰: 구성품 값을 반올림해 넣으면 엑셀이 다시 계산한 합계가 화면 합계와 달라진다 → 원래 값 그대로 (표시는 소수 둘째 자리)
      // 12/8 통합 검토 5번: 음수로 저장된 옛 값은 화면 합계와 같은 기준으로 뺀다 (빈 칸 → 아래 합계 수식도 '—')
      ...keys.map((k) => usable_nutrient(pc, k)),
      amount(pc), weight(pc),
    ]),
    ['제품 전체', '합산 (투입량 ÷ 100 × 값)',
      ...keys.map((k, i) => comps.length
        ? f(`IF(COUNT(${rng(col(i))})<ROWS(${rng(col(i))}),"${DASH}",ROUND(SUMPRODUCT(${rng(col(i))},$L$${first}:$L$${last})/100,2))`, r2(n.total[k]))
        : null),
      null,
      comps.length ? f(`IF(COUNT(${rng('M')})<ROWS(${rng('M')}),"${DASH}",SUM(${rng('M')}))`, total_weight) : null,
    ],
    ...(p.servings_per_pack ? [[p.serving_desc ?? '1회 제공량', `합산 ÷ ${p.servings_per_pack}`,
      ...keys.map((k, i) => f(`IF(ISNUMBER(${col(i)}${total_row}),ROUND(${col(i)}${total_row}/${p.servings_per_pack},2),"${DASH}")`, r2(n.perServing[k])))]] : []),
    ...(n.per100g ? [['100g당', '합산 ÷ 총중량 × 100',
      ...keys.map((k, i) => f(`IF(AND(ISNUMBER(${col(i)}${total_row}),ISNUMBER(${wt}),${wt}>0),ROUND(${col(i)}${total_row}/${wt}*100,2),"${DASH}")`, r2(n.per100g![k])))]] : []),
  ];
  table(ws, ['구분', '기준', '열량 kcal', '나트륨 mg', '탄수화물 g', '당류 g', '지방 g', '포화지방 g', '트랜스지방 g', '콜레스테롤 mg', '단백질 g', '투입량 g·mL', '실중량 g'], rows, [14, 20, 10, 10, 11, 9, 9, 10, 11, 12, 10, 11, 10], { num });
  ws.eachRow((row, i) => { if (i > 4 + comps.length) row.eachCell((c) => { c.font = { name: FONT, size: 10, bold: true }; if (i === 5 + comps.length) c.border = { top: { style: 'thin', color: { argb: NAVY } }, bottom: { style: 'thin', color: { argb: LINE } } }; }); });
  ws.addRow([]);
  ws.addRow([`참고: 구성품 시험성적서 값을 수식으로 합산한 값(구성품 줄의 값·투입량·실중량을 고치면 아래 줄이 따라 바뀜). 법정 표시용 확정값 아님.${n.heldReasons.length ? ` 100g당 보류: ${n.heldReasons.join(' / ')}` : ''}`]).font = { name: FONT, size: 9, color: { argb: GREY } };


  }
  const join = (xs: Cell[], sep: string, unit = '') => (xs.every((x) => x == null) ? null : xs.map((x) => x ?? '?').join(sep) + unit);
  if (want('label')) {
    ws = wb.addWorksheet('표시 정보');
    title(ws, '표시 정보', sub);
    table(ws, ['항목', '내용'], [
      ['보관 방법', p.storage_text], ['조리방법', ko_shown(p, 'cooking')], ['주의 문구', ko_shown(p, 'caution')],
      ['강조 표시 · 인증 마크', p.claims],
      ['포장 부위 · 재질 · 개봉 시 분리', d.packaging.map((x) => [x.part, x.material, x.separable].filter(Boolean).join(' ')).join(' / ') || null],
      ['포장 크기 (mm)', join([p.pack_w_mm, p.pack_d_mm, p.pack_h_mm], ' × ')],
      ['라벨 부착 면적 (mm)', join([p.label_w_mm, p.label_h_mm], ' × ')],
    ], [34, 56]);
  }
  if (want('export')) {
    ws = wb.addWorksheet('수출 · 물류');
    title(ws, '수출 · 물류', sub);
    table(ws, ['항목', '내용'], [
      ['HS 6자리 / HSK 10자리', join([format_hs_code(e?.hs6), format_hs_code(e?.hsk10)], ' / ')],
      ['입수 (개/CTN)', e?.units_per_ctn],
      ['CTN 순중량 / 총중량 (kg)', join([e?.ctn_net_kg, e?.ctn_gross_kg], ' / ')],
      ['CTN 규격 (cm)', join([e?.ctn_l_cm, e?.ctn_w_cm, e?.ctn_h_cm], ' × ')],
      ['1개당 포장 포함 중량 (g)', e?.unit_gross_g],
      ['팔레트 적재', [
        join([e?.pallet_l_cm, e?.pallet_w_cm, e?.pallet_h_cm], ' × ', 'cm'),
        e?.pallet_layers != null ? `${e.pallet_layers}단` : null,
        e?.pallet_ctn_count != null ? `${e.pallet_ctn_count}상자` : null,
        e?.pallet_kg != null ? `(팔레트 ${e.pallet_kg}kg)` : null,
      ].filter(Boolean).join(' ') || null],
    ], [34, 56]);
  }

  return { buffer: await wb.xlsx.writeBuffer(), name: file_name(d, external ? '제품정보_외부공유용' : '제품정보_정리본') };
}
