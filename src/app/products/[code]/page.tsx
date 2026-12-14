// 제품 상세 (Claude, 11/28 개편): 남은 할 일 상자(있을 때만) → 제품 정보 구역들 (기존 라벨 문구는 표시 정보 안에 접어 둠 (식품 HS는 혜윰이 준 값을 수출 · 물류에 직접 넣음, HS 찾기는 부속물품용)
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ProductReadBlocked, get_product_detail, product_read_error_message } from '@/features/products/data';
import { RefreshOnAccountChange, RefreshOnLogin } from '@/features/products/components/refresh_on_login';
import { build_detail_view } from '@/features/products/view';
import { basis_mismatch, calc_nutrition } from '@/features/products/nutrition';
import { extra_nutrition_totals } from '@/features/products/extra_nutrition';
import { TodoBox } from './todo_box';
import { ProductInfo } from './product_info';
import { pallet_rows } from '@/features/products/pallet_rows';
import { cx, Table, ui } from '@/components/ui';
import { PageHead, kit_button_class } from '@/components/ui/kit';
import { ProductsScreen } from '@/components/ui/products_screen';
import { DownloadMenu } from './download_menu';
import { MobileMore } from '@/components/mobile_more';
import { OriginStatementLink } from '@/features/export_documents/components/origin_statement_link';
import { ExportToggle } from '../export_toggle';
import { LABEL_ITEMS, LABEL_PACK_LABEL } from '@/features/products/types';
import { SUMMARY_PARTS } from '@/features/products/excel';
import { list_history } from '@/features/products/history';

export const dynamic = 'force-dynamic';

const LANGUAGE_LABEL: Record<string, string> = { ko: '한국어', en: '영어', vi: '베트남어', fr: '프랑스어', zh: '중국어', ja: '일본어' };

export default async function ProductDetailPage({ params, searchParams }: { params: Promise<{ code: string }>; searchParams: Promise<unknown> }) {
  const { code } = await params;
  // 12/9 PR #46 리뷰: 로그아웃 · 계정 변경 뒤 새로고침되면 이전 내용 대신 안내만 (다시 로그인하면 자동으로 다시 불러옴)
  let d: Awaited<ReturnType<typeof get_product_detail>>;
  try { d = await get_product_detail(code); }
  catch (e) {
    if (!(e instanceof ProductReadBlocked)) throw e;
    return (
      <ProductsScreen searchParams={searchParams}>
        <RefreshOnAccountChange />
        <PageHead back={{ href: '/products', label: '제품 목록' }} title="제품 상세" />
        <p role="alert" className={cx(ui.note)}>{product_read_error_message(e)}{e.kind === 'login' && <RefreshOnLogin />}</p>
      </ProductsScreen>
    );
  }
  if (!d) notFound();
  const view = build_detail_view(d);
  const summary = calc_nutrition(d.components, d.product.servings_per_pack);
  const nutrition = { ...summary, extra: extra_nutrition_totals(d.components, d.product.servings_per_pack, summary.totalWeightG) };
  const p = d.product;

  return (
    <ProductsScreen searchParams={searchParams}>
      <RefreshOnAccountChange />
      <PageHead
        back={{ href: '/products', label: '제품 목록' }}
        title={p.name_ko}
        before={<ExportToggle code={p.code} selected={p.export_selected} big />}
        desc={[p.net_content_value && `${p.net_content_value}${p.net_content_unit ?? ''}`, p.serving_desc && `${p.serving_desc} × ${p.servings_per_pack ?? '?'}`,
          d.components.map((c) => c.component.name).join(' · ')].filter(Boolean).join('  |  ')}
        actions={<>
          {/* 12/9 채채: 수출 대상은 제품 이름 왼쪽 체크, 복사해서 새로 등록 단추는 뺌 */}
          {/* 12/11 화면 규격: 주 버튼은 맨 끝 */}
          {/* 12/14 반응형: 좁은 화면에서는 원산지 확인서·내려받기를 [⋯] 안으로 (넓은 화면은 그대로) */}
          <MobileMore>
            <OriginStatementLink code={p.code} className={kit_button_class('secondary')} />
            <DownloadMenu code={p.code} summaryParts={[...SUMMARY_PARTS]} />
          </MobileMore>
          <Link href={`/products/${p.code}/edit?upload=1`} className={kit_button_class('primary')}>자료 올리기</Link>
        </>}
      />
      {/* 12/13 채채: 체크한 제품의 안내 문구는 뺌. 체크 안 한 제품에만 방법을 알린다 */}
      {!p.export_selected && <p className={cx("mb-3 text-sm text-slate-700")}>라벨링과 CI/PL에 쓰려면 이름 왼쪽 체크</p>}
      <TodoBox code={code} view={view} />
      <ProductInfo code={code} view={view} nutrition={nutrition} components={d.components.map((c) => ({ name: c.component.name, amount: c.amount, unit: c.unit, quantity: c.quantity, extra_nutrition: c.component.extra_nutrition, no_nutrition: c.nutrition?.kcal == null || basis_mismatch(c) }))}
        exportExtra={pallet_rows(d.exportInfo)}
        labelExtra={d.labelTexts.length > 0 && (
          // 기존 라벨 문구(원문 그대로, 표시 정보)는 라벨 탭이 다시 쓰거나 비교하는 용도라 접어 둔다. 언어별로 묶음.
          <details className={cx("rounded-lg bg-white px-5 py-4 text-sm ring-1 ring-slate-200")}>
            <summary className={cx("font-semibold text-primary")}>기존 라벨 문구 {d.labelTexts.length}개 원문 보기</summary>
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
      <HistoryList code={code} productId={p.id} />
    </ProductsScreen>
  );
}

const kst = (at: string) => new Date(at).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });

/** 12/9 변경 기록: 저장할 때마다 바뀌기 전 값을 남긴 목록 (접어 둠) */
async function HistoryList({ code, productId }: { code: string; productId: string }) {
  const rows = await list_history(productId).catch(() => null);
  if (rows === null) return null;   // 12/9 채채: 읽을 수 없는 DB면 칸 자체를 숨김 (DB 업데이트 20261209000100 적용 전)
  return (
    <details className={cx("mt-6 rounded-lg bg-white px-5 py-4 text-sm ring-1 ring-slate-200")}>
      <summary className={cx("font-semibold text-primary")}>변경 기록 {rows.length}개</summary>
      {rows.length === 0 ? <p className={cx("mt-2 text-slate-500")}>아직 기록 없음. 다음 저장부터 바뀌기 전 값이 남음.</p> : (
        <div className={cx("mt-3")}>
          <Table head={['변경 일시', '변경한 사람', '보관된 값', '']}>
            {rows.map((h) => (
              <tr key={h.id} className={cx("border-t border-slate-100")}>
                <td className={cx("px-4 py-3 whitespace-nowrap")}>{kst(h.created_at)}</td>
                <td className={cx("px-4 py-3 text-slate-600")}>{h.changed_by ?? '—'}</td>
                <td className={cx("px-4 py-3 text-slate-600")}>{h.change_kind === 'restore' ? '되돌리기 전 값' : '저장 전 값'}</td>
                <td className={cx("px-4 py-3 text-right")}><Link href={`/products/${code}/history/${h.id}`} className={cx(ui.btnSmallSecondary)}>예전 값 보기</Link></td>
              </tr>
            ))}
          </Table>
        </div>
      )}
    </details>
  );
}
