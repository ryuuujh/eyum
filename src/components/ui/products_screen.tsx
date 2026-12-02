// [공용] 제품 관리 탭 화면 틀 (Claude). 팀 틀(FeatureScreen: 사이드바 · 국가 선택 · 제목 카드) 안에
// 우리 탭 모양(ui.module.css의 scope)을 씌운다. 제품 · 부속물품 · HS 화면이 모두 이걸로 시작한다.
import type { ReactNode } from 'react';
import { FeatureScreen } from '@/components/feature_screen';
import type { CountryQuery } from '@/lib/workspace_navigation';
import { cx } from '@/components/ui';

export async function ProductsScreen({ searchParams, children }: { searchParams?: Promise<unknown>; children: ReactNode }) {
  return (
    <FeatureScreen slug="products" show_heading={false} searchParams={(searchParams ?? Promise.resolve({})) as Promise<CountryQuery>}>
      <div className={cx('scope')}>{children}</div>
    </FeatureScreen>
  );
}
