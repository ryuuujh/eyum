'use client';
// 제품 등록 · 수정 화면 자동 임시 저장 (Claude, 11/28 채채 요청)
// 이 브라우저(localStorage)에만 남는다. 서버 · 다른 사람 · AI로 가지 않는다.
// 12/9 팀 저장 기준: 임시 저장은 로그인한 본인만 이어서 작업 → 계정(user id)마다 따로 둔다. 같은 브라우저에서 다른 계정으로 들어가도 안 보임.
// 로그인 확인 중(owner null)에는 읽지도 쓰지도 않는다. 계정 구분 전의 옛 임시 저장본(앞에 계정 없는 것)은 누구 것인지 몰라 보여 주지 않는다.
// 입력이 멈추면 잠시 뒤, 그리고 화면을 나갈 때(다른 화면 이동 · 탭 닫기) 저장한다. 저장에 성공하면 지운다.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';

export type Draft<T> = { savedAt: string; form: T; sources: string[]; baseline?: T | null };

const PREFIX = 'heyum_product_draft:';
// 화면을 연 순간의 임시 저장본 (그 뒤에 이 화면이 쓴 것은 안내하지 않으려고 한 번만 읽어 둔다)
const opened = new Map<string, string | null>();

const read = (key: string): string | null => {
  try { return window.localStorage.getItem(PREFIX + key); } catch { return null; }
};
const write = (key: string, value: string) => {
  try { window.localStorage.setItem(PREFIX + key, value); } catch { /* 저장 공간이 막힌 브라우저: 임시 저장 없이 계속 */ }
};
const remove = (key: string) => {
  try { window.localStorage.removeItem(PREFIX + key); } catch { /* 무시 */ }
};
const noop_subscribe = () => () => {};

export function useFormDraft<T>(draft_key: string, owner: string | null, initial: T, form: T, sources: string[], baseline: T | null) {
  const key = owner ? `${owner}:${draft_key}` : null;
  const raw = useSyncExternalStore(
    noop_subscribe,
    () => { if (!key) return null; if (!opened.has(key)) opened.set(key, read(key)); return opened.get(key) ?? null; },
    () => null,
  );
  const [choice, setChoice] = useState<'restored' | 'discarded' | null>(null);
  const [initial_json] = useState(() => JSON.stringify(initial));

  let found: Draft<T> | null = null;
  if (raw) {
    try {
      const d = JSON.parse(raw) as Draft<T>;
      if (d && d.form && JSON.stringify(d.form) !== initial_json) found = d;
    } catch { found = null; }
  }
  // 안내에 답하기 전에는 덮어쓰지 않는다 (옛 임시 저장본을 지키려고)
  const active = !found || choice !== null;

  const latest = useRef({ form, sources, baseline, active, done: false });
  useEffect(() => { latest.current = { ...latest.current, form, sources, baseline, active }; });

  const flush = useCallback(() => {
    const { form: f, sources: s, baseline: b, active: on, done } = latest.current;
    if (!on || done || !key) return;
    if (JSON.stringify(f) === initial_json) { remove(key); return; }
    write(key, JSON.stringify({ savedAt: new Date().toISOString(), form: f, sources: s, baseline: b } satisfies Draft<T>));
  }, [key, initial_json]);

  // 입력이 멈추고 0.8초 뒤 저장
  useEffect(() => {
    if (!active) return;
    const t = window.setTimeout(flush, 800);
    return () => window.clearTimeout(t);
  }, [form, sources, baseline, active, flush]);

  // 화면을 나갈 때 저장 (탭 닫기 · 새로 고침 · 다른 화면으로 이동)
  useEffect(() => {
    window.addEventListener('pagehide', flush);
    return () => { window.removeEventListener('pagehide', flush); flush(); if (key) opened.delete(key); };
  }, [flush, key]);

  return {
    dirty: JSON.stringify(form) !== initial_json,
    draft: active ? null : found,
    restore: () => { setChoice('restored'); return found; },
    discard: () => { if (key) remove(key); setChoice('discarded'); },
    /** 저장에 성공했을 때: 임시 저장본을 지우고 나갈 때도 다시 쓰지 않는다 */
    clear: () => { latest.current.done = true; if (key) { remove(key); opened.delete(key); } },
  };
}
