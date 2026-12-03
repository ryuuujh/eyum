// 제품 상세 (Claude, 11/28 개편): 남은 할 일 상자(있을 때만) → 제품 정보 구역들 (기존 라벨 문구는 표시 정보 안에 접어 둠 (식품 HS는 혜윰이 준 값을 수출 · 물류에 직접 넣음, HS 찾기는 부속물품용)
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { get_product_detail } from '@/features/products/data';
import { build_detail_view } from '@/features/products/view';
import { basis_mismatch, calc_nutrition } from '@/features/products/nutrition';
import { TodoBox } from './todo_box';
import { ProductInfo } from './product_info';
import { cx, PageHeader, Table, ui } from '@/components/ui';
import { ProductsScreen } from '@/components/ui/products_screen';
import { DownloadMenu } from './download_menu';
import { ExportToggle } from '../export_toggle';
import { LABEL_ITEMS, LABEL_PACK_LABEL } from '@/features/products/types';
import { SUMMARY_PARTS } from '@/features/products/excel';

export const dynamic = 'force-dynamic';

const LANGUAGE_LABEL: Record<string, string> = { ko: '한국어', en: '영어', vi: '베트남어', fr: '프랑스어', zh: '중국어', ja: '일본어' };

export default async function ProductDetailPage({ params, searchParams }: { params: Promise<{ code: string }>; searchParams: Promise<unknown> }) {
  const { code } = await params;
  const d = await get_product_detail(code);
  if (!d) notFound();
  const view = build_detail_view(d);
  const nutrition = calc_nutrition(d.components, d.product.servings_per_pack);
  const p = d.product;

  return (
    <ProductsScreen searchParams={searchParams}>
      <PageHeader
        back={{ href: '/products', label: '제품 목록' }}
        title={p.name_ko}
        sub={[p.net_content_value && `${p.net_content_value}${p.net_content_unit ?? ''}`, p.serving_desc && `${p.serving_desc} × ${p.servings_per_pack ?? '?'}`,
          d.components.map((c) => c.component.name).join(' · ')].filter(Boolean).join('  |  ')}
        actions={<>
          <ExportToggle code={p.code} selected={p.export_selected} label />
          <Link href={`/products/${p.code}/edit?upload=1`} className={cx(ui.btnPrimary)}>자료 올리기</Link>
          <DownloadMenu code={p.code} summaryParts={[...SUMMARY_PARTS]} />
        </>}
      />
      <p className={cx("mb-3 text-sm text-slate-700")}>{p.export_selected ? '라벨링·CI/PL에서 이 제품을 선택할 수 있어요.' : '식품 규제에서 조회할 수 있어요. 라벨링·CI/PL을 쓰려면 수출 대상으로 선택해 주세요.'} 수출신고서는 같은 국가의 CI/PL과 확정된 HSK 10자리가 필요해요.</p>
      <TodoBox code={code} view={view} />
      <ProductInfo code={code} view={view} nutrition={nutrition} components={d.components.map((c) => ({ name: c.component.name, amount: c.amount, unit: c.unit, quantity: c.quantity, no_nutrition: c.nutrition?.kcal == null || basis_mismatch(c) }))}
        labelExtra={d.labelTexts.length > 0 && (
          // 기존 라벨 문구(원문 그대로, 표시 정보)는 라벨 탭이 다시 쓰거나 비교하는 용도라 접어 둔다. 언어별로 묶음.
          <details className={cx("rounded-lg bg-white px-5 py-4 text-sm ring-1 ring-slate-200")}>
            <summary className={cx("font-semibold text-primary")}>기존 라벨 문구 {d.labelTexts.length}개 · 원문 보기</summary>
            {[...new Set(d.labelTexts.map((x) => x.language))].map((lang) => (
              <div key={lang} className={cx("mt-3")}>
                <h3 className={cx("mb-1 text-sm font-semibold text-slate-700")}>{LANGUAGE_LABEL[lang.toLowerCase()] ?? lang}</h3>
                <Table head={['포장', '항목', '원문', '출처']}>
                  {d.labelTexts.filter((x) => x.language === lang).map((x) => (
                    <tr key={x.id} className={cx("border-t border-slate-100 align-top")}>
                      <td className={cx("px-4 py-3 w-24 whitespace-nowrap")}>{LABEL_PACK_LABEL[x.pack_level]}</td>
                      <td className={cx("px-4 py-3 w-32 whitespace-nowrap")}>{LABEL_ITEMS[x.item_key]}</td>
                      <td className={cx("px-4 py-3")}>{x.text}</td>
                      <td className={cx("px-4 py-3 w-40 whitespace-nowrap text-slate-500")}>{x.source ?? '—'}</td>
                    </tr>
                  ))}
                </Table>
              </div>
            ))}
          </details>
        )} />
    </ProductsScreen>
  );
}
