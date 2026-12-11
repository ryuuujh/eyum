'use server';
// 부속물품 목록 · 상세 · HS 찾기 화면이 읽을 때 (12/8 PR #42 리뷰: 서류 통로처럼 로그인한 팀원만).
// 로그인 세션은 브라우저에만 있으므로 화면이 토큰을 넘겨 읽는다. 로컬 DB에서는 로그인 없이 읽힌다(accessory_reader_ok).
import { accessory_db, accessory_reader_check, list_accessories, type Accessory } from './data';

export type AccessoryRead =
  | { ok: true; list: Accessory[] }
  | { ok: false; reason: 'login' | 'member' | 'unavailable' | 'no_db' | 'failed'; message?: string };

export async function read_accessories(token?: string): Promise<AccessoryRead> {
  if (!accessory_db()) return { ok: false, reason: 'no_db' };
  const reader = await accessory_reader_check(token);
  if (reader !== 'ok') return { ok: false, reason: reader };
  try {
    const list = await list_accessories();
    if (!list) return { ok: false, reason: 'no_db' };
    // 화면에서 쓰지 않는 내부 값(가액 · 통화)은 브라우저로 보내지 않는다
    return { ok: true, list: list.map((a) => ({ ...a, options: a.options.map((o) => ({ ...o, unitPrice: null, currency: null })) })) };
  } catch (e) {
    return { ok: false, reason: 'failed', message: (e instanceof Error ? e.message : String(e)).slice(0, 120) };
  }
}
