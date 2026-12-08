'use client';
// 제품 관리 화면 공통 오류 안내 (12/8). 제품 상세 · 수정 등에서 DB를 못 읽으면 빨간 오류 화면 대신 이 안내를 보여 준다.
import { cx, ui } from '@/components/ui';

export default function ProductsError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className={cx(ui.card)} style={{ margin: 24 }}>
      <h2 className={cx("text-base font-bold")}>제품 정보를 불러오지 못했습니다</h2>
      <p className={cx(ui.hint)}>DB 연결이나 읽기 권한 문제일 수 있습니다. 팀 DB를 쓰면 서버 키(PRODUCT_WRITE_SERVICE_KEY) 설정을 확인해 주세요.</p>
      <button type="button" className={cx(ui.btnSecondary)} style={{ marginTop: 12 }} onClick={() => reset()}>다시 시도</button>
    </div>
  );
}
