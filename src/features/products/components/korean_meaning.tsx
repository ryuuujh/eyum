'use client';
// 영문 조리방법 · 주의 문구의 한국어 해석 (Claude). 여기 보이는 해석은 이 브라우저에만 기억한다. 저장할 때 서버가 한국어 값을 DB에 넣는다 (ko_text.ts, 12/13).
// KoreanMeaning: 등록 화면 입력 칸 아래 확인용 해석 / KoreanText: 제품 상세에서 한국어로 보여 주기 (12/11 채채: 상세는 한국어로)
import { useEffect, useEffectEvent, useState, useTransition } from 'react';
import { account_access_token } from '@/features/login_management/account_session';
import { translate_to_korean } from '@/features/products/translate';

const MEANING_CACHE = 'eyum_ko_meaning2:';   // 12/9: 이름표를 같이 보내게 바뀌어 예전에 기억한 해석(예: '토떡 분말')은 쓰지 않음
const meaning_memory = new Map<string, string>();
function cached_meaning(text: string): string | undefined {
  if (meaning_memory.has(text)) return meaning_memory.get(text);
  try { const v = window.localStorage.getItem(MEANING_CACHE + text); if (v) meaning_memory.set(text, v); return v ?? undefined; } catch { return undefined; }
}
function remember_meaning(text: string, ko: string) {
  meaning_memory.set(text, ko);
  try { window.localStorage.setItem(MEANING_CACHE + text, ko); } catch { /* 저장 못 해도 화면엔 보임 */ }
}
export function KoreanMeaning({ text, names }: { text: string; names: string[] }) {
  const [got, setGot] = useState<{ for: string; text?: string; error?: string } | null>(null);
  const [pending, start] = useTransition();
  const has_en = /[A-Za-z]/.test(text);
  const ask = (t: string) => start(async () => {
    const r = await translate_to_korean(t, await account_access_token().catch(() => undefined), names.filter(Boolean)).catch(() => ({ ok: false as const, error: '해석 실패. 다시 시도' }));
    if (r.ok) remember_meaning(t, r.text);
    setGot(r.ok ? { for: t, text: r.text } : { for: t, error: r.error });
  });
  // 같은 원문으로 다시 예약하지 않고, 타이머가 실행될 때의 최신 제품명을 사용한다.
  const ask_after_pause = useEffectEvent(ask);
  useEffect(() => {
    if (!has_en) return;
    const hit = cached_meaning(text);
    const timer = window.setTimeout(() => (hit ? setGot({ for: text, text: hit }) : ask_after_pause(text)), hit ? 0 : 1500);
    return () => window.clearTimeout(timer);
  }, [text, has_en]);
  if (!has_en) return null;
  const stale = got && got.for !== text;
  const link = { background: 'none', border: 0, padding: 0, color: '#185b48', fontSize: '0.75rem', fontWeight: 600, cursor: 'pointer' } as const;
  return (
    <div style={{ padding: '0.375rem 0.75rem 0.5rem', borderTop: '1px dashed #cfd8d3', background: '#f7faf8', borderRadius: '0 0 0.375rem 0.375rem', fontSize: '0.8125rem', lineHeight: 1.55, color: '#55615b' }}>
      {got?.text && <p style={{ margin: 0, whiteSpace: 'pre-wrap', opacity: stale ? 0.5 : 1 }}>{got.text}</p>}
      {got?.error && !stale && <p style={{ margin: 0, color: '#92520c', fontSize: '0.75rem' }}>{got.error}</p>}
      {!got && <p style={{ margin: 0, color: '#8a958f', fontSize: '0.75rem' }}>한국어 해석 준비 중…</p>}
      <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', marginTop: '0.25rem' }}>
        <span style={{ fontSize: '0.75rem', color: '#8a958f' }}>{pending ? '해석하는 중…' : stale ? '글이 바뀌어 곧 다시 해석' : '저장하면 한국어로 바뀜'}</span>
        {got?.error && !pending && <button type="button" style={link} onClick={() => ask(text)}>다시 해석</button>}
      </div>
    </div>
  );
}

/** 제품 상세용: 한국어로 보여 줌. ko(DB에 저장된 한국어 값, 12/11)가 있으면 그대로, 없고 영어 글이면 AI로 바꿔 보여 줌.
 *  12/11 채채: 원문 보기 · 'AI 해석' 표시는 뺌. 바꾸지 못하면 원문 그대로 */
export function KoreanText({ text, names = [], ko: saved = null }: { text: string; names?: string[]; ko?: string | null }) {
  const [ko, setKo] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const has_en = !saved && /[A-Za-z]/.test(text) && !/[가-힣]/.test(text);
  useEffect(() => {
    if (!has_en) return;
    let live = true;
    (async () => {
      const hit = cached_meaning(text);
      if (hit) { if (live) setKo(hit); return; }
      const r = await translate_to_korean(text, await account_access_token().catch(() => undefined), names.filter(Boolean)).catch(() => ({ ok: false as const, error: '' }));
      if (!live) return;
      if (r.ok) { remember_meaning(text, r.text); setKo(r.text); } else setFailed(true);
    })();
    return () => { live = false; };
  }, [text, has_en]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = saved ?? (!has_en ? text : ko ?? (failed ? text : '한국어로 바꾸는 중…'));
  return <span style={{ display: 'block', whiteSpace: 'pre-wrap' }}>{shown}</span>;
}
