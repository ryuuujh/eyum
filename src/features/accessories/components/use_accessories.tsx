'use client';
// 부속물품을 로그인 토큰으로 읽는다 (12/8 PR #42 리뷰). stamp는 서버가 화면을 다시 그릴 때마다 바뀌어(저장 · 삭제 뒤) 다시 읽게 한다.
import { useEffect, useState, type ReactNode } from 'react';
import { cx, ui } from '@/components/ui';
import { account_access_token, useAccount } from '@/features/login_management/account_session';
import { read_accessories, type AccessoryRead } from '../read_actions';

export function useAccessories(stamp: string) {
  const account = useAccount();
  const [read, setRead] = useState<{ key: string; value: AccessoryRead } | null>(null);
  const key = `${stamp}|${account.user_id ?? ''}|${account.status}`;
  useEffect(() => {
    if (account.status === 'loading') return;
    let live = true;
    (async () => {
      const token = await account_access_token().catch(() => undefined);
      const value = await read_accessories(token).catch((e: unknown) => ({ ok: false as const, reason: 'failed' as const, message: String(e).slice(0, 120) }));
      if (live) setRead({ key, value });
    })();
    return () => { live = false; };
  }, [key, account.status]);
  // 로그인 상태가 바뀌는 중에는 이전 결과를 보여 주지 않는다
  return read && read.key === key ? read.value : null;
}

/** 읽지 못했을 때 안내 (목록 · 상세 · HS 찾기 공통) */
export function AccessoryReadNote({ read }: { read: Exclude<AccessoryRead, { ok: true }> | null }): ReactNode {
  return <p className={cx(ui.note)}>{!read ? '부속물품을 불러오는 중입니다.'
    : read.reason === 'login' ? '부속물품은 로그인한 팀원만 볼 수 있습니다. 왼쪽 아래에서 로그인해 주세요.'
    : read.reason === 'member' ? '이 계정은 혜윰 팀원으로 지정되지 않아 부속물품을 볼 수 없습니다. 관리자에게 팀원 지정을 요청해 주세요.'
    : read.reason === 'unavailable' ? '로그인 확인 서버에 잠시 연결되지 않습니다. 잠시 뒤 새로고침해 주세요.'
    : read.reason === 'failed' ? `부속물품을 읽지 못했습니다. Supabase가 켜져 있는지, 최신 마이그레이션이 적용됐는지 확인해 주세요. (오류: ${read.message ?? ''})`
    : '부속물품을 읽을 DB 연결이 없습니다. Supabase 주소와 서버 키(PRODUCT_WRITE_SERVICE_KEY) 설정을 확인해 주세요.'}</p>;
}
