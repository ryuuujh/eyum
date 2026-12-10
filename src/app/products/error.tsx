'use client';
// 제품 관리 화면 공통 오류 안내 (12/8). 제품 상세 · 수정 등에서 DB를 못 읽으면 빨간 오류 화면 대신 이 안내를 보여 준다.
import { cx, ui } from '@/components/ui';

export default function ProductsError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    // 12/8 채채: 화면 가운데에 작은 상자로
    <div style={{ minHeight: '60vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
      <div className={cx(ui.card)} style={{ maxWidth: 440, width: '100%', textAlign: 'center' }}>
        <h2 className={cx("text-base font-bold")}>제품 정보를 불러오지 못했습니다</h2>
        <p className={cx(ui.hint)} style={{ lineHeight: 1.6 }}>로그인했는지, 혜윰 팀원 권한이 있는 계정인지 확인해 주세요.<br />그래도 안 되면 DB 연결 · 서버 키 설정 문제일 수 있습니다.</p>
        <button type="button" className={cx(ui.btnSecondary)} style={{ marginTop: 16 }} onClick={() => reset()}>다시 시도</button>
      </div>
    </div>
  );
}
