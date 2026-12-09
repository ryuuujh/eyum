'use client';
// 12/8: "로그인한 뒤 볼 수 있습니다" 안내가 뜬 화면에서 로그인하면 서버 화면을 다시 불러온다 (로그인 쿠키가 생긴 뒤)
import { useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useAccount } from '@/features/login_management/account_session';

export function RefreshOnLogin() {
  const router = useRouter();
  const { user_id, status } = useAccount();
  useEffect(() => { if (status === 'ready' && user_id) router.refresh(); }, [status, user_id, router]);
  return null;
}

/** 12/9 PR #46 리뷰: 이미 열린 제품 목록 · 상세에서 로그아웃하거나 다른 계정으로 바꾸면 바로 서버 화면을 다시 불러온다.
 *  처음 확인된 계정을 기준으로 삼고, 그 뒤 계정이 바뀔 때만 새로고침 (쿠키는 계정 상태보다 먼저 바뀜, account_session.tsx) */
export function RefreshOnAccountChange() {
  const router = useRouter();
  const { user_id, status } = useAccount();
  const seen = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (status !== 'ready') return;
    const now = user_id ?? null;
    if (seen.current === undefined) { seen.current = now; return; }
    if (seen.current !== now) { seen.current = now; router.refresh(); }
  }, [status, user_id, router]);
  return null;
}
