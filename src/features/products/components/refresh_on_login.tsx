'use client';
// 12/8: "로그인한 뒤 볼 수 있습니다" 안내가 뜬 화면에서 로그인하면 서버 화면을 다시 불러온다 (로그인 쿠키가 생긴 뒤)
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAccount } from '@/features/login_management/account_session';

export function RefreshOnLogin() {
  const router = useRouter();
  const { user_id, status } = useAccount();
  useEffect(() => { if (status === 'ready' && user_id) router.refresh(); }, [status, user_id, router]);
  return null;
}
