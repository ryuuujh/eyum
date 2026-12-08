'use client';
// 이미 있는 부속물품 · 옵션의 HS 찾기 화면 내용 (Claude, 11/28). 12/8 PR #42 리뷰: 로그인한 팀원만 읽는다(useAccessories)
import { cx, PageHeader, ui } from '@/components/ui';
import { HsFinder } from './hs_finder';
import { AccessoryReadNote, useAccessories } from './use_accessories';

export function AccessoryHsPage({ id, option, stamp }: { id: string; option?: string; stamp: string }) {
  const read = useAccessories(stamp);
  if (!read?.ok) return <div className={cx("mt-6")}><AccessoryReadNote read={read} /></div>;
  const a = read.list.find((x) => x.id === id);
  const o = a?.options.find((x) => x.optionId === option) ?? a?.options.find((x) => x.isDefault);
  if (!a || !o) return <p className={cx(`mt-6 ${ui.note}`)}>부속물품 옵션을 찾을 수 없습니다. 이미 지워졌을 수 있습니다.</p>;
  return (
    <>
      <PageHeader back={{ href: '/products#accessories', label: '제품 목록' }} title={`HS 찾기 · ${a.name}${o.optionName ? ` (${o.optionName})` : ''}`}
        sub={o.hs6 ? '지금 확정한 HS가 있습니다. 새로 고르면 이전 기록은 남고 새 코드로 바뀝니다.' : undefined} />
      <HsFinder key={o.optionId} target={{ id: a.id, optionId: o.optionId, name: a.name, material: o.material, purpose: o.purpose, hs6: o.hs6, hsk10: o.hsk10, state: o.state }} />
    </>
  );
}
