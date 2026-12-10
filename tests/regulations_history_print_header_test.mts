// 수출 준비 서류 목록 PDF 머리말(2026-12-10): ‘{국가명} 수출 준비 체크리스트’ → 제품명(라벨 없이 가장 크게) → 이력 제목 → 저장 일시 · 규칙 확인일.
// 싱가포르·프랑스 저장 이력 각각에 맞는 국가·제품·이력 제목, 다른 이력 값이 섞이지 않음, 파일 이름·구분선·안내·본문 유지.
// node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_history_print_header_test.mts
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { brand_logo_byline, brand_logo_name, history_print_html, print_file_base, print_flag, print_heading } from '../src/features/regulations/history_print.ts';
import { fr_both_snapshot, sg_ready_snapshot } from './history_print_fixtures.mts';
import { saved, text_of } from './history_print_helpers.mts';

const fr_title = '프랑스 복합식품 검토 · 냉장 크림 소스와 상온 치즈 분말 봉지의 공식 증명서와 사적증명서, 사전통지와 국경검사 서류를 함께 확인한 기록 · 현지 수입자 및 통관 대리인 협의 반영, 포장 단위별 수입 요건 최종 검토';
const header_of = (html: string) => html.slice(html.indexOf('<header class="meta" data-print-meta>'), html.indexOf('</header>') + 9);
const css_of = (html: string) => /<style>([^]*?)<\/style><\/head>/.exec(html)![1];
const font_pt = (css: string, selector: string) => Number(new RegExp(`(?:^|\\n)${selector.replace(/[.]/g, '\\.')} \\{[^}]*font-size: ([\\d.]+)pt`).exec(css)?.[1]);

test('싱가포르·프랑스 머리말: 각 이력의 국가 체크리스트·제품명·이력 제목·저장 당시 날짜, 순서와 크기', async () => {
  const [sg, fr] = await saved([{ snapshot: sg_ready_snapshot('A'), title: '싱가포르 · 선적 전 서류 검토' }, { snapshot: fr_both_snapshot(), title: fr_title }]);
  assert.equal([...fr_title].length, 120);
  const cases = [
    { record: sg, code: 'sg', country: '싱가포르', other: '프랑스', title: '싱가포르 · 선적 전 서류 검토' },
    { record: fr, code: 'fr', country: '프랑스', other: '싱가포르', title: fr_title },
  ];
  for (const { record, code, country, other, title } of cases) {
    const html = history_print_html(record.summary, record.snapshot);
    const header = header_of(html);
    const expected = [`${country} 수출 준비 체크리스트`, record.summary.product_name, '이력 제목', title, '저장 일시', '규칙 확인일(저장 당시)'];
    const text = text_of(header);
    let at = -1;
    for (const part of expected) { const next = text.indexOf(part, at + 1); assert.ok(next > at, `${country}: 머리말 순서 ${part}`); at = next; }
    assert.equal(print_heading(record.summary, record.snapshot), `${country} 수출 준비 체크리스트`);
    // 첫 줄(2026-12-10 보완): 국가명 바로 앞 장식 국기(인라인 SVG, 외부 요청 없음) + 굵은 국가명 텍스트 + 기존 굵기의 ‘수출 준비 체크리스트’
    const kicker = /<p class="kicker" data-print-title>([^]*?)<\/p>/.exec(header)![1];
    assert.ok(kicker.startsWith(`<svg class="flag" data-print-flag="${code}"`), `${country}: 국기가 국가명 바로 앞`);
    assert.ok(kicker.endsWith(`</svg><span><b class="country">${country}</b> 수출 준비 체크리스트</span>`), kicker);
    const svg = kicker.slice(0, kicker.indexOf('</svg>') + 6);
    assert.ok(svg.includes('aria-hidden="true"') && svg.includes('width="14pt"') && svg.includes('viewBox="0 0 30 20"'), `${country}: 장식·14pt·3:2`);
    assert.ok(!/(href|url\(|https?:|<text|<image)/.test(svg), `${country}: 외부 요청·글자 없음`);
    assert.equal(svg.split('<svg').length - 1, 1);
    assert.match(header, new RegExp(`</p>\\n  <h1 data-print-product>${record.summary.product_name}</h1>\\n  <dl class="facts history">`));
    // 로고(2026-12-10 보완): 머리말에는 없고 문서 끝(카드 뒤)에 한 번, 마지막 쪽 배치 스크립트와 함께
    assert.ok(!header.includes('brand_logo') && !header.includes('E:YUM'), `${country}: 머리말에 로고 없음`);
    assert.equal((html.match(/<div class="brand_logo" data-print-logo /g) ?? []).length, 1, `${country}: 로고 한 번`);
    // 고정 꼬리말: 머리말·카드를 감싼 page_frame 뒤, 문서 끝에 한 번(스크립트 없음)
    assert.match(html, /<body data-print-kind="export_list">\n<div class="page_frame" data-print-frame>\n<header class="meta"/);
    assert.match(html, /<\/div>\n<\/div>\n<div class="brand_logo" data-print-logo[^]*?<\/span><\/span><\/div>\n<\/body><\/html>$/);
    assert.ok(!html.includes('<script'), `${country}: 인쇄 문서에 스크립트 없음`);
    assert.ok(header.includes(`<dd data-print-history-title>${title}</dd>`), `${country}: 이력 제목 전문`);
    assert.ok(!header.includes(other) && !header.includes('수출국') && !header.includes('<dt>제품명</dt>'), `${country}: 다른 나라·수출국·제품명 라벨 없음`);
    assert.ok(!header.includes('수출 준비 서류 목록'), '머리말에 옛 제목 없음');
    // 저장 당시 값: 저장 일시와 스냅샷 규칙 확인일이 같은 줄(dates) 안에
    const dates = header.slice(header.indexOf('<dl class="facts dates">'));
    assert.match(dates, /<dd data-print-date>\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}<\/dd>/);
    assert.ok(dates.includes('data-print-rule-date'));
    // 파일 이름은 그대로 ‘수출 준비 서류 목록 - …’, 구분선·공식 안내·본문 유지
    assert.ok(print_file_base(record.summary).startsWith('수출 준비 서류 목록 - '));
    assert.ok(html.includes(`<title>${print_file_base(record.summary)}</title>`));
    assert.ok(html.indexOf('</header>\n<div class="sheet" data-print-sheet>\n<p class="note" data-print-official>') > 0);
    assert.ok(html.includes('<table data-export-table>'));
  }
  // 크기: 제품명이 가장 크고 굵게, 첫 줄은 작게, 이력 제목은 보통 굵기, 날짜 줄은 한 단계 작게, 머리말 아래 얇은 선
  const css = css_of(history_print_html(sg.summary, sg.snapshot));
  const sizes = { kicker: font_pt(css, '.kicker'), product: font_pt(css, 'h1'), history: font_pt(css, '.history'), dates: font_pt(css, '.dates'), body: 9.5 };
  assert.ok(sizes.product > Math.max(sizes.kicker, sizes.history, sizes.dates, 10.2), JSON.stringify(sizes));
  assert.ok(sizes.kicker < sizes.product && sizes.dates < sizes.history, JSON.stringify(sizes));
  assert.match(css, /\nh1 \{[^}]*font-weight: 700;/);
  assert.match(css, /\n\.history dd \{[^}]*font-weight: 400;/);
  assert.match(css, /\n\.meta \{[^}]*border-bottom: 1px solid #edf1f2;/);
  assert.match(css, /\n\.dates \{[^}]*\}/);
  assert.match(css, /\n\.facts \{ display: flex; flex-wrap: wrap;/, '날짜 줄은 길면 줄바꿈');
  // 국기: 세로 중앙 맞춤·간격 4pt·너비 14pt, 국가명만 굵게(600), 나머지는 첫 줄 굵기(500) 그대로
  assert.match(css, /\n\.kicker \{ display: flex; align-items: center; gap: 4pt;[^}]*font-weight: 500; \}/);
  assert.match(css, /\n\.kicker \.flag \{[^}]*width: 14pt;/);
  assert.match(css, /\n\.kicker \.country \{ font-weight: 600; \}/);
});

test('로고: 대시보드 왼쪽 위 ‘E:YUM by Hyeum’과 같은 마크(SVG 경로·색)·글자·크기 비율, 외부 요청 없음', () => {
  const frame = readFileSync(new URL('../src/components/dashboard_frame.tsx', import.meta.url), 'utf8');
  const globals = readFileSync(new URL('../src/app/globals.css', import.meta.url), 'utf8');
  const html = history_print_html({ id: 'r', request_id: 'r', product_code: 'p', product_name: '시험', country: 'sg', pending_count: 0, saved_at: '2026-12-09T00:00:00Z', title: 't' } as never, sg_ready_snapshot('A'));
  const logo = /<div class="brand_logo"[^]*?<\/span><\/span><\/div>/.exec(html)![0];
  // 대시보드 소스의 문구·SVG 경로·민트색과 같다
  assert.ok(frame.includes(`const brand_name = "${brand_logo_name}";`) && frame.includes(`const brand_byline = "${brand_logo_byline}";`));
  for (const path of [...frame.matchAll(/<path d="([^"]+)" fill="([^"]+)" \/>/g)]) assert.ok(logo.includes(`<path d="${path[1]}" fill="${path[2]}" />`), path[1]);
  assert.ok(frame.includes('<rect width="32" height="32" rx="10" fill="currentColor" />') && logo.includes('<rect width="32" height="32" rx="10" fill="#185b48" />'));
  // currentColor = --color_primary, 아래 줄 = --color_muted
  assert.ok(globals.includes('--color_primary: #185b48;') && globals.includes('--color_muted: #53647a;'));
  assert.ok(logo.includes('aria-label="E:YUM by Hyeum"') && logo.includes('E:YUM<span class="wordmark_byline">by Hyeum</span>'));
  assert.ok(!/(href|url\(|https?:|<image)/.test(logo), '외부 요청 없음');
  // 크기 비율: 대시보드 rem 값(마크 1.875, 간격 .5, 글자 1.0625, 아래 줄 .75)과 굵기 750·500, 자간 -.03em
  const css = css_of(html);
  assert.match(css, /\.brand_logo \{ position: fixed; right: 0; bottom: 0; display: flex;[^}]*gap: \.5em; font-size: 8\.79pt; color: #185b48; \}/);
  // 쪽마다 꼬리말 자리: @page 아래 여백 13mm + page_frame 아래 안쪽 여백(로고 높이 5.81mm + 4.5mm)을 쪽마다 되풀이
  assert.match(css, /@page \{ size: A4 portrait; margin: 10mm 10mm 13mm; \}/);
  assert.match(css, /\.page_frame \{ padding-bottom: 10\.31mm; -webkit-box-decoration-break: clone; box-decoration-break: clone; \}/);
  // PDF 하단 로고는 한 줄: by Hyeum이 E:YUM 뒤에 같은 줄로(inline)
  assert.match(css, /\.brand_logo \.wordmark_byline \{ display: inline; margin-left: \.35em;/);
  assert.match(css, /\.brand_logo \.brand_mark \{[^}]*width: 1\.875em; height: 1\.875em; \}/);
  assert.match(css, /\.brand_logo \.wordmark_text \{ font-size: 1\.0625em; font-weight: 750; line-height: 1\.15; letter-spacing: -\.03em;/);
  assert.match(css, /\.brand_logo \.wordmark_byline \{[^}]*color: #53647a; font-size: 0\.7059em; font-weight: 500; letter-spacing: normal; \}/);
  for (const rule of ['gap: var(--space_2);', 'font-weight: 750;', 'font-size: 1.0625rem;', 'letter-spacing: -.03em;', 'color: var(--color_primary);', 'width: 1.875rem;', 'font-size: .75rem;', 'line-height: 1.15;']) assert.ok(globals.includes(rule), rule);
});

test('국기: 싱가포르(빨강 위·흰 아래·초승달·별 5개)·프랑스(파랑·흰·빨강 세로 3색), 모르는 국가는 국기 없이 국가명만', () => {
  const sg = print_flag('sg');
  assert.ok(sg.includes('fill="#ef3340"') && sg.split('<polygon').length - 1 === 5 && sg.split('<circle').length - 1 === 2);
  const fr = print_flag('FR');
  assert.deepEqual([...fr.matchAll(/<rect[^>]*fill="(#[0-9a-f]+)"/g)].map((m) => m[1]), ['#000091', '#fff', '#e1000f']);
  assert.equal(print_flag('xx'), '');
  const snapshot = sg_ready_snapshot('A');
  const html = history_print_html({ id: 'r', request_id: 'r', product_code: 'p', product_name: '시험', country: 'xx', pending_count: 0, saved_at: '2026-12-09T00:00:00Z', title: 't' } as never,
    { ...snapshot, country: { ...snapshot.country, code: 'xx' as never, name: '가상국' } });
  assert.match(html, /<p class="kicker" data-print-title><span><b class="country">가상국<\/b> 수출 준비 체크리스트<\/span><\/p>/);
});
