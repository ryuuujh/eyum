// 자료 올리기 팝업 탭 범위 (Claude, 12/6): 탭 안에서 올린 자료는 그 탭 칸만 채운다.
import { EXPORT_FIELDS, PRODUCT_FIELDS, form_tab_of, FORM_TAB_LABEL, type FormTab } from './fields';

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

/** scope가 있으면 그 탭 칸의 값만 남긴다 (없으면 그대로) */
export function scope_changes<T extends { key: string }>(changes: T[], scope?: FormTab): T[] {
  return scope ? changes.filter((c) => change_tab(c.key) === scope) : changes;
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
