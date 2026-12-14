// 자료 올리기 팝업 탭 범위 (Claude, 12/6): 탭 안에서 올린 자료는 그 탭 칸만 채운다.
import { EXPORT_FIELDS, PRODUCT_FIELDS, form_tab_of, FORM_TAB_LABEL, type FormTab } from './fields';
import { status_key, tracked_fields, type ProductForm } from './form';
import { NUTRIENT_KEYS } from './types';

export const FORM_TABS: FormTab[] = ['basic', 'comps', 'nutrition', 'label', 'export'];
export const TAB_NAME = FORM_TAB_LABEL;

/** 팝업 탭 아래 "찾는 칸" 한 줄 */
export const TAB_LOOKS_FOR: Record<FormTab, string> = {
  basic: '제품명 · 완제품 식품유형 · 제조원 · 보관 조건',
  comps: '구성품 · 양 · 원재료 · 알레르기',
  nutrition: '구성품별 영양성분 · 영양표 출처 · 완제품 표시 영양정보',
  label: '포장재질 · 바코드 · 라벨 문구 · 소비기한',
  export: '입수 · CTN 중량 · 크기 · 팔레트 · HS',
};

/** 읽은 값 key(entity:id:field)가 속한 등록 화면 탭. 구성품의 영양값은 영양성분 탭 */
export function change_tab(key: string): FormTab {
  const [entity = '', , ...rest] = key.split(':');
  const field = rest.join(':');
  if (entity === 'component' && field.startsWith('nutrition')) return 'nutrition';
  return form_tab_of(entity, field);
}

/** scope(탭 목록)가 있으면 그 탭들의 칸 값만 남긴다 (없거나 비어 있으면 그대로) */
export function scope_changes<T extends { key: string }>(changes: T[], scope?: FormTab[]): T[] {
  return scope?.length ? changes.filter((c) => scope.includes(change_tab(c.key))) : changes;
}

// 12/7 채채 결정: 팝업은 탭 대신 "자료 종류"로 나눈다 (혜윰이 실제로 주는 자료 기준).
// 종류마다 읽을 칸 범위(등록 화면 탭 목록)를 정해 두고, 범위가 없는 종류는 전체 칸에서 찾는다.
export type UploadKind = 'design' | 'coa' | 'mail' | 'pack' | 'etc';
export const UPLOAD_KINDS: UploadKind[] = ['design', 'coa', 'mail', 'pack', 'etc'];
export const KIND_NAME: Record<UploadKind, string> = { design: '전개도 · 라벨', coa: '시험성적서', mail: '회신 메일 · 메모', pack: '포장 사양', etc: '기타' };
/** 종류별로 읽는 등록 화면 탭 (없으면 전체). 전개도에는 옛 영양값이 있어 영양성분 · 수출 탭은 뺀다 */
export const KIND_TABS: Record<UploadKind, FormTab[] | undefined> = {
  design: ['basic', 'comps', 'label'], coa: ['nutrition'], mail: undefined, pack: ['export', 'label'], etc: undefined,
};
export const KIND_LOOKS_FOR: Record<UploadKind, string> = {
  design: '제품명 · 내용량 · 식품유형 · 원재료 · 알레르기 · 바코드 · 포장재질 · 보관 방법 (영양성분은 읽지 않음)',
  coa: '구성품별 100g당 영양성분 · 영양표 출처 (성적서에 다른 제품이 섞여 있으면 해당 쪽만 올리기)',
  mail: '영양 표시값 · 보관 · 소비기한 · 구성품 식품유형 · 알레르기 · 제조원 · 포장재질 · 할랄 · HS',
  pack: '입수 · CTN 크기 · CTN 중량 · 1개당 중량 · 팔레트',
  etc: '위에 맞지 않는 자료 · 모든 칸에서 찾음',
};

/** 종류 범위의 채움 현황: 범위 탭들의 현황을 합친다 (구성품 · 영양성분 탭만 있으면 null) */
export function kind_fill_status(form: { p: Record<string, string>; exp: Record<string, string> }, kind: UploadKind) {
  const tabs = KIND_TABS[kind] ?? FORM_TABS;
  const parts = tabs.map((t) => tab_fill_status(form, t)).filter((x): x is { filled: string[]; empty: string[] } => x != null);
  if (!parts.length) return null;
  return { filled: parts.flatMap((x) => x.filled), empty: parts.flatMap((x) => x.empty) };
}

/** 탭 화면의 칸 채움 현황(제품 · 수출 칸만): 채운 칸 / 비어 있는 칸. 구성품 · 영양성분 탭은 칸이 구성품마다 달라 null */
export function tab_fill_status(form: { p: Record<string, string>; exp: Record<string, string> }, tab: FormTab): { filled: string[]; empty: string[] } | null {
  if (tab === 'comps' || tab === 'nutrition') return null;
  const filled: string[] = []; const empty: string[] = [];
  for (const d of [...PRODUCT_FIELDS, ...EXPORT_FIELDS]) {
    if (d.optional || form_tab_of('product', d.key) !== tab) continue;
    const v = form.p[d.key] ?? form.exp[d.key];
    if (v === undefined) continue;   // 화면에서 여러 칸으로 나뉜 칸 등은 세지 않는다
    (String(v).trim() ? filled : empty).push(d.label);
  }
  return { filled, empty };
}

/** 파일 이름으로 자료 종류를 짐작한다 (참고 표시용: 읽는 칸 범위에는 쓰지 않음). 모르면 null */
export function guess_kind(name: string): UploadKind | null {
  const n = name.toLowerCase();
  if (/\.(eml|msg)$|메일|회신|메모|mail|reply/.test(n)) return 'mail';
  if (/성적서|시험|coa|test.?report/.test(n)) return 'coa';
  if (/전개도|라벨|label|dieline|슬리브/.test(n)) return 'design';
  if (/영양|분석|nutrition/.test(n)) return 'coa';
  if (/포장|사양|입수|팔레트|pallet|packing|spec/.test(n)) return 'pack';
  return null;
}

/** 받아 적은 글에서 "확인할 낱말" 표시에 쓰는 등록된 이름들: 제품명 · 영문명 · 구성품 이름 · 제조원 */
/** 판매원(혜윰) 이름은 고정값이라 폼에 없다. 사진에서 '혜움' 등으로 잘못 읽은 것을 잡도록 대조 이름에 넣는다 (12/8) */
const SELLER_NAMES = ['혜윰', 'HYEYUM'];

// 12/9 OCR 연동: 품목보고번호 · 바코드도 넘겨 받아 적은 긴 숫자와 1~3자리 차이를 띄운다 (word_check)
export function known_names_of(form: { p: { name_ko: string; name_en?: string; manufacturer_name?: string; report_no?: string; gtin?: string }; comps: { name: string; report_no?: string }[] }): string[] {
  return [...new Set([form.p.name_ko, form.p.name_en, ...form.comps.map((c) => c.name), form.p.manufacturer_name, form.p.report_no, form.p.gtin,
    ...form.comps.map((c) => c.report_no), ...SELLER_NAMES].map((x) => (x ?? '').trim()).filter((x) => x.length >= 2))];
}

/** 아직 비어 있는 필수 칸 (등록 화면 탭 옆 '빈 칸 N'과 같은 기준). 자료 올리기 창에서 무엇이 남았는지 보여 줄 때 쓴다 (12/8) */
export function empty_fields(f: ProductForm): { tab: FormTab; label: string; group?: string }[] {
  const out: { tab: FormTab; label: string; group?: string }[] = [];
  for (const t of tracked_fields(f)) {
    if (t.value !== '' || t.def.optional || f.answers[status_key(t.entity, t.id, t.def.key)] === 'not_applicable') continue;
    // 구성품 칸은 구성품 이름(group)으로 묶어 보여 준다 (12/8 채채)
    out.push(t.entity === 'component' ? { tab: form_tab_of(t.entity, t.def.key), group: t.scope.trim() || '구성품', label: t.def.label } : { tab: form_tab_of(t.entity, t.def.key), label: t.def.label });
  }
  for (const c of f.comps) {
    if (NUTRIENT_KEYS.slice(0, 6).concat('protein_g').some((k) => c.nutrition[k] === '')) out.push({ tab: 'nutrition', group: c.name.trim() || '구성품', label: '영양성분' });
  }
  return out;
}
