// 12/7 박진혁(기업 요청 "현지 사업자를 DB에 넣어 다음에 쓸 수 있게"): 현지 사업자(수입자·책임사업자) 재사용 목록.
// 지금은 모의 저장소(브라우저 localStorage, label_storage.ts와 같은 방식)로 구현하고 저장·조회는 PartyRepository 인터페이스 뒤에 둔다.
// 공유 DB(Supabase) 연결은 실행하지 않은 SQL 초안(db_draft/label_local_parties.sql)과 연동 계획(기능 명세 28절)으로만 준비했다 —
// 공유 DB 테이블 생성·마이그레이션·데이터 저장은 팀 협의·권한 설계 후 DB 담당(유정현)이 적용한다.
// 원칙:
//  - 라벨에 입력한 사업자(생산분 입력)와 저장된 사업자(이 목록)는 별개다. 목록에서 불러와도 라벨 입력은 따로 수정할 수 있고, 수정해도 저장된 사업자는 바뀌지 않는다(바뀐 값은 새 사업자로 저장).
//  - 저장은 확인 담당자가 [저장]을 누른 라벨의 현지 사업자만(임시저장은 저장 안 함). 국가(수출국)별로 조회하고, 같은 사업자는 중복 저장하지 않고 마지막 사용 시각·횟수만 갱신한다.
//  - 사업자명·주소·소재국 코드(ISO 목록)·역할만 저장한다. AI로는 보내지 않는다(제품 원자료 요청·주의 문구 요청에 사업자가 없다).
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시 (pdf_review_document.ts와 같은 방식)
import { eligible_local_party, operator_roles } from './label_output.ts';
import type { LocalParty } from './label_output';
import type { LabelCountry } from './label_generator';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { store_notice, type StoreKind } from './store_readiness.ts';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { is_iso_country } from './country_codes.ts';

export const parties_key = 'eyum_labels_parties_v1';
// 저장 한도. 한도에 이르면 새 사업자는 저장하지 않고(건너뜀 + 안내) 기존 사업자는 자동으로 지우지 않는다(12/7).
// 한도를 넘는 기존 목록이 있어도(이전 버전 등) 어떤 사업자도 삭제하지 않는다.
export const parties_limit = 200;
export const party_name_max = 120, party_address_max = 300;
export type PartyBackend = { getItem(key: string): string | null; setItem(key: string, value: string): void };
export type SavedParty = { id: string; label_country: LabelCountry; role: string; name: string; address: string; country_code: string; created_at: string; updated_at: string; last_used_at: string; use_count: number };
export type SaveUsedResult = { ok: boolean; created: number; updated: number; skipped: { index: number; reason: string }[]; limit_reached: boolean; failed?: number;
  failure_kind?: StoreKind };   // 12/8(34): DB 저장 실패의 구분(준비 중·조직 소속 필요·권한·로그인·연결). 없으면 기존 일반 안내
// 화면·서비스가 쓰는 저장소 인터페이스(공유 DB 구현으로 바꿔도 같은 모양). 모의 저장소는 즉시 값을 돌려주는 Promise.
export type PartyRepository = {
  // mock = 이 브라우저 localStorage(개발용 모의 저장소), db = 기업 공용 DB(운영). 두 모드를 화면이 구분해 안내한다.
  mode?: 'mock' | 'db';
  list(label_country: LabelCountry): Promise<SavedParty[]>;
  // 12/8(34): 준비 상태 확인용 읽기 전용 조회(저장 함수 호출 없음). DB 저장소만 가진다. 조직 소속 승인은 읽기 조회로 알 수 없어(빈 목록으로 돌아옴) 처음 저장 때의 오류로 확인한다.
  probe?(): Promise<StoreKind>;
  save_used(label_country: LabelCountry, parties: LocalParty[], now?: Date): Promise<SaveUsedResult>;
  remove(id: string): Promise<boolean>;
};

const squash = (s: string) => s.normalize('NFKC').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
// 같은 사업자 판정 지문: 수출국·소재국 코드·사업자명·주소(대소문자·공백·쉼표·마침표·하이픈 차이는 무시). 역할은 같은 사업자가 상황에 따라 달라질 수 있어 지문에 넣지 않는다.
const loose = (s: string) => squash(s).toLowerCase().replace(/[\s,.\-·]+/g, ' ').trim();
export function party_fingerprint(label_country: string, p: { name: string; address: string; country_code: string }): string {
  return [label_country, p.country_code.trim().toUpperCase(), loose(p.name), loose(p.address)].join('|');
}
export const label_party_fingerprint = (label_country: string, p: LocalParty): string => party_fingerprint(label_country, { name: p.name.value, address: p.address.value, country_code: p.country });

function valid(x: unknown): x is SavedParty {
  if (!x || typeof x !== 'object') return false;
  const p = x as Partial<SavedParty>;
  return typeof p.id === 'string' && (p.label_country === 'fr' || p.label_country === 'sg') && typeof p.role === 'string' && typeof p.name === 'string' && typeof p.address === 'string'
    && is_iso_country(p.country_code) && typeof p.created_at === 'string' && typeof p.updated_at === 'string' && typeof p.last_used_at === 'string' && Number.isInteger(p.use_count);
}
const recent = (a: SavedParty, b: SavedParty) => b.last_used_at.localeCompare(a.last_used_at);

// 저장 가능 여부: 사업자명·주소 필수(길이 제한), 소재국은 ISO 목록 코드이고 그 수출국의 현지 사업자로 쓸 수 있어야 한다(프랑스=EU, 싱가포르=SG, 한국 주소 제외). AI가 코드를 만들지 않는다.
export function unsaveable_party(label_country: LabelCountry, p: LocalParty): string | null {
  const name = squash(p.name.value), address = squash(p.address.value);
  if (!name || !address) return '사업자명·주소가 비어 있음';
  if (name.length > party_name_max || address.length > party_address_max) return '사업자명 또는 주소가 너무 김';
  if (!is_iso_country(p.country)) return '소재국 코드가 목록에 없음';
  if (!eligible_local_party(label_country, { name: p.name, address: p.address, country: p.country })) return `${label_country === 'fr' ? '프랑스(EU 국가)' : '싱가포르(SG)'}의 현지 사업자로 쓸 수 없는 소재국·주소`;
  return null;
}

export function create_party_store(backend: PartyBackend | null, next_id: () => string = () => `party-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`) {
  function all(): SavedParty[] {
    if (!backend) return [];
    try { const raw: unknown = JSON.parse(backend.getItem(parties_key) ?? '[]'); return Array.isArray(raw) ? raw.filter(valid) : []; } catch { return []; }
  }
  function write(list: SavedParty[]): boolean {
    if (!backend) return false;
    try { backend.setItem(parties_key, JSON.stringify([...list].sort(recent))); return true; } catch { return false; }
  }
  const list = (label_country: LabelCountry): SavedParty[] => all().filter(p => p.label_country === label_country).sort(recent);
  function save_used(label_country: LabelCountry, parties: LocalParty[], now: Date = new Date()): SaveUsedResult {
    const stamp = now.toISOString(), stored = all();
    const result: SaveUsedResult = { ok: true, created: 0, updated: 0, skipped: [], limit_reached: false };
    parties.forEach((p, index) => {
      const why = unsaveable_party(label_country, p);
      if (why) { result.skipped.push({ index, reason: why }); return; }
      const fp = label_party_fingerprint(label_country, p);
      const hit = stored.find(s => s.label_country === label_country && party_fingerprint(s.label_country, { name: s.name, address: s.address, country_code: s.country_code }) === fp);
      const role = (operator_roles[label_country] as readonly string[]).includes(p.role) ? p.role : '';
      if (hit) {
        // 같은 사업자: 저장된 이름·주소는 바꾸지 않고(저장 정보 보호) 사용 기록만 갱신한다. 이번에 고른 역할이 있으면 기억한다.
        hit.last_used_at = stamp; hit.updated_at = stamp; hit.use_count += 1; if (role) hit.role = role;
        result.updated += 1;
      } else if (stored.length >= parties_limit) {
        result.skipped.push({ index, reason: `저장 한도(${parties_limit}명)에 도달해 새 사업자를 저장하지 않음` }); result.limit_reached = true;
      } else {
        stored.push({ id: next_id(), label_country, role, name: squash(p.name.value), address: squash(p.address.value), country_code: p.country, created_at: stamp, updated_at: stamp, last_used_at: stamp, use_count: 1 });
        result.created += 1;
      }
    });
    if (result.created || result.updated) result.ok = write(stored);
    // 저장에 실패했으면 성공한 것처럼 세지 않는다(화면 메시지가 실패로 안내).
    if (!result.ok) { result.created = 0; result.updated = 0; }
    return result;
  }
  return { list, save_used, remove(id: string) { return write(all().filter(p => p.id !== id)); } };
}
export function local_party_repository(store: ReturnType<typeof create_party_store>): PartyRepository {
  return { mode: 'mock', list: async c => store.list(c), save_used: async (c, parties, now) => store.save_used(c, parties, now), remove: async id => store.remove(id) };
}
// 사업자명 목록(datalist) 선택: 이름이 같은 사업자가 둘 이상이면 "이름 — 주소 (소재국)"으로 구분해 보여 준다. 이름이 하나뿐이면 이름만.
// 고른 값으로 저장된 사업자를 정확히 찾는다(주소·소재국이 다른 같은 이름을 서로 바꿔 채우지 않음). 같은 구분 값이 둘이면(완전 중복) 찾지 않는다.
const same_name = (list: SavedParty[], s: SavedParty) => list.filter(x => x.name.toLowerCase() === s.name.toLowerCase()).length > 1;
export const party_option_value = (list: SavedParty[], s: SavedParty): string => same_name(list, s) ? `${s.name} — ${s.address} (${s.country_code})` : s.name;
export function party_pick(list: SavedParty[], value: string): SavedParty | undefined {
  const hits = list.filter(s => party_option_value(list, s) === value);
  return hits.length === 1 ? hits[0] : undefined;
}
// 저장 결과를 사용자에게 알리는 문장(기존 상태 메시지에 붙인다). 실패·건너뜀·한도 도달을 성공으로 표시하지 않는다. 저장할 사업자가 없었으면 빈 글.
export function party_save_message(r: SaveUsedResult, mode: 'mock' | 'db' = 'mock'): string {
  const parts: string[] = [];
  const list_name = mode === 'db' ? '기업 공용 사업자 목록' : '재사용 목록';
  const kind_text = r.failure_kind ? store_notice.parties[r.failure_kind] : undefined;   // 12/8(34): 준비 중·조직 소속·권한·로그인·연결 실패를 구분한 안내(라벨 저장과 별개임을 함께 안내)
  if (r.failed && kind_text) parts.push(kind_text);
  else if (r.failed) parts.push(`${r.failed}명은 ${list_name}에 저장하지 못했어요(네트워크·서버 오류 또는 권한 문제) · 입력한 사업자는 이 라벨에 그대로 있어요`);
  else if (!r.ok) parts.push(`${list_name} 저장 실패(브라우저 저장 공간을 쓸 수 없어요) · 입력한 사업자는 이 라벨에 그대로 있어요`);
  if (r.ok || r.failed) {
    if (r.created || r.updated) parts.push(`현지 사업자 ${r.created + r.updated}명 ${list_name} 저장(${[r.created ? `새로 ${r.created}명` : '', r.updated ? `기존 ${r.updated}명 사용 기록 갱신` : ''].filter(Boolean).join(' · ')})`);
  }
  if (r.limit_reached) parts.push(`재사용 목록이 가득 찼어요(${parties_limit}명) · 새 사업자는 저장하지 않았고 기존 사업자는 지우지 않아요`);
  const others = r.skipped.filter(s => !s.reason.startsWith('저장 한도'));
  if (others.length) parts.push(`${others.length}명은 ${list_name}에 저장하지 않았어요(${[...new Set(others.map(s => s.reason))].join(' / ')})`);
  return parts.join(' · ');
}
// 저장된 사업자를 라벨 입력용 현지 사업자로 바꾼다. 불러온 값은 이 라벨에서 따로 수정할 수 있고(saved_fp와 비교해 "수정함" 표시), 저장된 사업자는 바뀌지 않는다.
export function party_from_saved(saved: SavedParty): LocalParty {
  return { name: { value: saved.name, confirmed: true }, address: { value: saved.address, confirmed: true }, country: saved.country_code, role: saved.role,
    saved_id: saved.id, saved_role: saved.role, saved_fp: party_fingerprint(saved.label_country, { name: saved.name, address: saved.address, country_code: saved.country_code }) };
}
// 라벨의 사업자가 저장 목록에서 불러온 것인지, 이름·주소·소재국을 고쳤는지(modified), 역할만 바꿨는지(role_changed).
// 역할만 바꾸면 같은 사업자(지문 같음)라 저장하면 저장된 역할만 새 역할로 기억한다(이름·주소는 그대로).
export function party_origin(label_country: string, p: LocalParty): 'none' | 'saved' | 'modified' | 'role_changed' {
  if (!p.saved_id) return 'none';
  if (p.saved_fp !== party_fingerprint(label_country, { name: p.name.value, address: p.address.value, country_code: p.country })) return 'modified';
  return p.saved_role !== undefined && p.role !== p.saved_role ? 'role_changed' : 'saved';
}
