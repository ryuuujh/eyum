'use client';
// 12/11 채채: 이미 등록된 제품도 조리방법 · 주의 문구 한국어 값을 DB에 채움 (라벨 탭용). 목록을 열 때 이 브라우저에서 한 번만, 화면에는 아무것도 안 보임
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { account_access_token } from '@/features/login_management/account_session';
import { fill_missing_ko_texts } from '@/features/products/save';

const ONCE = 'eyum_ko_fill_1211';

export function KoTextFill({ enabled }: { enabled: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (!enabled) return;
    try { if (sessionStorage.getItem(ONCE)) return; sessionStorage.setItem(ONCE, '1'); } catch { /* 저장소를 못 쓰면 그냥 진행 */ }
    (async () => {
      const n = await fill_missing_ko_texts(await account_access_token().catch(() => undefined)).catch(() => 0);
      if (n) router.refresh();
    })();
  }, [enabled, router]);
  return null;
}
