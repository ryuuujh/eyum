// ③ 체크리스트의 ‘준비 완료’(2026-12-07). 사용자가 서류별로 직접 기록하는 업무 상태이고, 규제 판정(필수·판정 대기·해당 없음)과 따로 둔다.
//   - 체크할 수 있는 항목: 판정이 ‘필수’인 행. 행에 준비 서류 목록(documents)이 있으면 서류마다, 없으면 행 하나(CI·PL·운송서류·국가별 절차).
//     판정 대기·해당 없음 행에는 체크 칸이 없다. 증빙 첨부는 선행 조건이 아니다(첨부·PDF 출력은 후속 범위).
//   - 식별자(키): 행 ID(ci, pl, transport …) 또는 ‘행 ID:서류 ID’(sfa_meat_fat:meat_fat_flow_chart, eu_comp:comp_certificate …).
//     표시 이름·배열 순서를 쓰지 않는다. 같은 CI라도 제품(검토 화면이 제품마다 따로)·국가(국가별 초안)가 다르면 다른 기록이다.
//   - 대상 범위(2026-12-07 보완): 대상 구성품이 정해지는 서류(SFA 원료 원산지, 가공란 위생증명서·승인 시설 확인, COMP 증명서·원료 자료)는
//     서류의 targets(part_identity.ts ready_targets: 판정 단위 구분 + 구성품 참조 + 검토 근거)를 정렬해 해시한 범위를 키 뒤에 붙여 기록한다(‘키@범위’).
//     체크는 그 대상 묶음에 대한 기록이다. 구성품 참조는 ID, ID가 없으면 제품 안에서 하나뿐인 이름이다(배열 순번은 쓰지 않는다).
//     구별할 수 없는 구성품(ID 없는 동명 구성품)이 대상에 있으면 그 서류에는 체크 칸을 두지 않고, 그 서류의 예전 기록도 지운다
//     (구별할 수 있게 돌아와도 사용자가 체크하지 않은 완료가 되살아나지 않게). 서류 자체가 안 보이는 경우와 구별한다(ready_slots).
//     대상이 바뀌면(예: 소스 A → 소스 A·B) 같은 서류라도 체크로 보지 않고, prune_ready가 그 기록을 지워 대상이 되돌아와도 되살아나지 않는다.
//     같은 구성품들의 순서·화면 번호만 바뀌면 범위가 같아 그대로다. 서류명 문자열은 비교하지 않는다.
//   - 기록은 체크한 항목 목록(정렬·중복 없음)이다. 없으면 미체크다. 판정이 바뀌어 지금 보이지 않는 항목은 지우지 않고 남긴다(다시 ‘필수’가 되면 범위가 같을 때만 보인다).
import { build_checklist, type ChecklistRow } from "./checklist";
import type { Answers, ReviewProduct, Texts } from "./screening";
import { countries, type Country } from "@/lib/workspace_navigation";
import { unknown_target } from "./part_identity";

export type ReadyKeys = readonly string[];
export const no_ready: ReadyKeys = Object.freeze([]) as ReadyKeys;
// key: 행·서류 식별자, entry: 저장하는 기록(대상 범위가 있으면 ‘key@범위’), name: 화면 읽기용 이름
export type ReadyItem = { key: string; entry: string; name: string };

const entry_pattern = /^[a-z0-9_]{1,40}(:[a-z0-9_]{1,40})?(@[a-z0-9]{1,16})?$/;
const max_keys = 100;

export const ready_key = (row_id: string, doc_id?: string) => (doc_id ? `${row_id}:${doc_id}` : row_id);
const base_of = (entry: string) => entry.split("@")[0];

// 대상 범위 해시(53비트 cyrb53 계열). 같은 대상 묶음이면 같은 값, 구성품 ID는 기록에 남기지 않는다.
function scope_of(targets: readonly string[]) {
  const text = [...new Set(targets)].sort().join("\n");
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

// 행에 지금 보이는 체크 대상 자리(판정 ‘필수’ 행의 서류 또는 행 하나). entry가 null이면 서류는 보이지만 대상 구성품을 구별할 수 없는 자리다
// (ID 없는 동명 구성품이 대상에 있음). 서류 ID가 없는 서류는 키를 만들 수 없어 자리에도 넣지 않는다.
type ReadyRow = Pick<ChecklistRow, "id" | "name" | "status"> & { documents?: { id?: string; name: string; targets?: string[] }[] };
type ReadySlot = { key: string; entry: string | null; name: string };
function ready_slots(row: ReadyRow): ReadySlot[] {
  if (row.status !== "필수") return [];
  if (row.documents?.length) return row.documents.flatMap((doc): ReadySlot[] => {
    if (!doc.id) return [];
    const key = ready_key(row.id, doc.id);
    if (doc.targets?.includes(unknown_target)) return [{ key, entry: null, name: doc.name }];
    return [{ key, entry: doc.targets ? `${key}@${scope_of(doc.targets)}` : key, name: doc.name }];
  });
  return [{ key: row.id, entry: row.id, name: row.name }];
}

// 행의 체크할 수 있는 항목(화면 체크 칸·저장 스냅샷이 같은 함수를 쓴다). 대상을 구별할 수 없는 서류는 체크 칸을 두지 않는다.
export function ready_items(row: ReadyRow): ReadyItem[] {
  return ready_slots(row).filter((slot): slot is ReadyItem => slot.entry !== null);
}

// 체크·해제. entry는 지금 화면 항목의 기록(ready_items의 entry). 같은 서류의 예전 범위 기록은 함께 지운다. 바뀌지 않으면 같은 배열.
export function toggle_ready(keys: ReadyKeys, entry: string, value: boolean): ReadyKeys {
  if (!entry_pattern.test(entry)) return keys;
  const base = base_of(entry);
  const others = keys.filter((item) => base_of(item) !== base);
  const next = value ? [...others, entry].sort() : others;
  return next.length === keys.length && next.every((item, index) => item === keys[index]) ? keys : next;
}

// 지금 보이는 자리와 키는 같지만 범위가 다른 기록(대상이 바뀐 서류)과, 서류는 보이지만 대상을 구별할 수 없는 자리(entry null)의 기록을 지운다.
// 지금 보이지 않는 서류(판정 대기·해당 없음 등)의 기록은 남긴다. 바뀌지 않으면 같은 배열.
export function prune_ready(keys: ReadyKeys, items: readonly { key: string; entry: string | null }[]): ReadyKeys {
  if (!keys.length) return keys;
  const current = new Map(items.map((item) => [item.key, item.entry]));
  const next = keys.filter((entry) => { const now = current.get(base_of(entry)); return now === undefined || now === entry; });
  return next.length === keys.length ? keys : next;
}

// 한 국가 검토의 지금 체크리스트로 정리한다(화면 렌더·초안 복원이 같은 함수를 쓴다).
export function prune_for(country: Country["code"], product: ReviewProduct, answers: Answers, texts: Texts, keys: ReadyKeys): ReadyKeys {
  if (!keys.length) return keys;
  const target = countries.find((item) => item.code === country);
  if (!target) return keys;
  const rows = build_checklist(target, product, answers, texts).flatMap((group) => group.rows);
  return prune_ready(keys, rows.flatMap(ready_slots));
}

// 국가별 체크를 모두 지금 답으로 정리한다(화면 렌더). 바뀐 국가가 없으면 같은 객체.
export function prune_countries<T extends Partial<Record<Country["code"], ReadyKeys>>>(product: ReviewProduct, answers: Answers, texts: Texts, ready: T): T {
  let next = ready;
  for (const code of Object.keys(ready) as Country["code"][]) {
    const keys = ready[code];
    if (!keys) continue;
    const kept = prune_for(code, product, answers, texts, keys);
    if (kept !== keys) next = { ...next, [code]: kept };
  }
  return next;
}

// 저장 값 검사(초안). 형식이 맞는 기록만, 정렬·중복 제거. 배열이 아니면 undefined(예전 초안 = 미체크).
export function parse_ready(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return [...new Set(value.filter((item): item is string => typeof item === "string" && entry_pattern.test(item)))].sort().slice(0, max_keys);
}
