// node tests/hs_switch_fixture.mts → 출력된 임시 경로에서 Supabase·서비스 키·OpenAI 환경변수가 없는 셸로
// node node_modules/next/dist/bin/next dev --webpack -H 127.0.0.1 -p 3987
// 별도 사본에 대시보드 셸과 규제 화면만 설치한다. 팀 DB·실제 로그인·AI 라우트·환경 파일은 포함하지 않는다.
import { cpSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const copy = mkdtempSync(path.join(tmpdir(), 'eyum_hs_switch_'));
for (const file of ['package.json', 'tsconfig.json', 'next.config.mjs', 'public/fonts', 'public/images/eyum_wordmark.png',
  'src/components', 'src/lib', 'src/features', 'src/app/layout.tsx', 'src/app/globals.css', 'src/app/home_fonts.css',
  'src/app/home.module.css', 'src/app/regulations/page.tsx']) {
  cpSync(path.join(root, file), path.join(copy, file), { recursive: true });
}
symlinkSync(path.join(root, 'node_modules'), path.join(copy, 'node_modules'), 'junction');
writeFileSync(path.join(copy, 'src/features/regulations/use_review_account.ts'), `
import { useState } from "react";
import { create_draft_saver } from "./draft_saver";
export const account_notice = {};
export function useReviewAccount() {
  return useState(() => ({
    mode: "ready", key: "test", user_id: "test", saver: create_draft_saver(),
    store: {
      load_drafts: async () => [], list_evidence: async () => [],
      save_draft: async () => ({ updated_at: new Date().toISOString() }),
    }
  }))[0];
}
`);
const api = path.join(copy, 'src/app/api/[...parts]');
mkdirSync(api, { recursive: true });
writeFileSync(path.join(api, 'route.ts'), `
const products = [
  { code: 'demo-tteokbokki', name_ko: '시험 떡볶이', hs6: '190190' },
  { code: 'hs-many', name_ko: '시험 조제품', hs6: '190191' },
];
export function GET(request: Request) {
  const { pathname, searchParams } = new URL(request.url);
  if (pathname === '/api/products') return Response.json(products);
  const product = products.find(p => pathname === '/api/products/' + p.code);
  if (product) return Response.json({
    ...product, components: [{ id: 'test', name: '조랭이떡', amount: 100, unit: 'g', quantity: 1 }],
    fields: [{ key: 'export.hs6', raw: product.hs6, value: product.hs6, status: 'confirmed', status_label: '확인됨', usable: true }]
  });
  const hs6 = searchParams.get('hs6');
  const fr = pathname.endsWith('/fr_cn_candidates');
  const rows = Array.from({ length: hs6 === '190191' ? 23 : fr ? 5 : 10 }, (_, i) => ({
    code: hs6 + String(i + 1).padStart(2, '0'), unit: 'KGM',
    description: 'Test food preparation No. ' + (i + 1),
    ko: '시험용 조제 식료품 ' + (i + 1), short_name: '시험 조제품 ' + String(i + 1).padStart(2, '0'),
    detail: 'Test preparation with an additional condition ' + (i + 1), detail_ko: '추가 조건 ' + (i + 1),
  }));
  if (fr) return Response.json(rows);
  if (pathname.endsWith('/sg_hs_candidates')) return Response.json({
    status: 'ok', hs6, candidates: rows, source_name: '싱가포르 8자리 후보 대조용 가상 품목표 · 포장 규격 및 기타 분류',
    source_url: 'https://example.invalid/', file_name: 'sg_candidate_list_for_screening.xlsx', checked_on: '2026-12-01'
  });
  return new Response(null, { status: 404 });
}
export function POST() { return Response.json({status: 'done'}); }
`);
console.log(copy);
