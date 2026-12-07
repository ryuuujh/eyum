// ② 제품 특성 질문의 출처 표시 회귀 시험(2026-12-07).
//   1. 상단 ‘공식 출처’: 같은 주소의 서로 다른 절(SFA 분류 FAQ·분류표)이 각각 보이고 출처 ID로 고유하게 식별된다(React key 중복 없음).
//   2. 하단 상세 패널의 출처 구역: ‘일반 식품 분류’ 링크 하나 아래 FAQ·분류표 절이 각각 남고, 적용 대상 표시가 절마다 맞게 붙는다.
// 실제 규칙 데이터(sg_rules.ts)와 예시 제품 ‘테스트 떡볶이’(제품 관리 예시 데이터, DB 연결 없음)를 쓴다. 외부 호출 없음.
// node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_evidence_sources_test.mts
/* eslint-disable @typescript-eslint/no-explicit-any */
import assert from 'node:assert/strict';
import test from 'node:test';
import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// 예시 데이터로만 읽도록 DB 연결 값을 지운다(원본 환경 파일은 읽지 않는다).
for (const name of ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'PRODUCT_WRITE_SERVICE_KEY']) delete process.env[name];
const { get_shared_product } = await import('../src/features/products/share.ts');
const { read_product } = await import('../src/features/regulations/screening.ts');
const { review_questions } = await import('../src/features/regulations/sfa_meat_fat.ts');
const { sg_sources } = await import('../src/features/regulations/sg_rules.ts');
const { EvidencePanel, QuestionAside, question_finding, question_guide } = await import('../src/features/regulations/regulation_review.tsx');

const sg = { code: 'sg', name: '싱가포르' } as const;
const faq = sg_sources.sfa_classification_faq;
const table = sg_sources.sfa_classification_table;
const product = read_product((await get_shared_product('demo-tteokbokki', { for: '규제', external: true })) as any);

// 싱가포르 첫 동물성 원료 질문의 안내(답 없음 / 답한 뒤 재렌더링)
function guide_for(answer?: string) {
  const answers: Record<string, any> = {};
  const first = review_questions(product, 'sg', answers)[0];
  if (answer) answers[first.id] = answer;
  const question = review_questions(product, 'sg', answers).find((item) => item.id === first.id)!;
  return { question, guide: question_guide({ question, answer: answers[first.id], ...question_finding(sg, product, answers, {}) } as any) };
}

// React 요소 트리에서 className이 같은 목록의 자식 key를 모은다(CSS 모듈은 시험에서 클래스 이름을 그대로 돌려준다).
function list_keys(node: ReactNode, class_name: string): (string | null)[][] {
  const found: (string | null)[][] = [];
  const walk = (item: ReactNode) => {
    if (Array.isArray(item)) { item.forEach(walk); return; }
    if (!isValidElement(item)) return;
    const element = item as ReactElement<any>;
    if (element.props.className === class_name) {
      const children = ([] as ReactNode[]).concat(element.props.children).flat(Infinity as 1);
      found.push(children.filter(isValidElement).map((child) => (child as ReactElement).key));
    }
    walk(element.props.children);
  };
  walk(node);
  return found;
}

// 렌더링 중 React 경고(console.error)를 모은다.
function render_quiet(element: ReactElement) {
  const errors: string[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => { errors.push(args.map(String).join(' ')); };
  try { return { html: renderToStaticMarkup(element), errors }; } finally { console.error = original; }
}

test('전제: 실제 규칙 데이터에서 SFA 분류 FAQ와 가공란 분류표는 같은 주소의 서로 다른 절이다', () => {
  assert.equal(faq.url, table.url);
  assert.notEqual(faq.section, table.section);
  const { question } = guide_for();
  assert.match(question.id, /^animal_/);
});

test('1. 상단 공식 출처: FAQ와 분류표가 각각 보이고 출처 ID로 고유하게 식별된다(답 전·답 후 재렌더링)', () => {
  for (const answer of [undefined, 'no', 'yes']) {
    const { guide } = guide_for(answer);
    const aside = QuestionAside({ guide, open: false, toggle: () => {} });
    const [keys] = list_keys(aside, 'aside_sources');
    assert.deepEqual(keys, ['sfa_classification_faq', 'sfa_classification_table'], `답 ${answer ?? '없음'}: 목록 key`);
    assert.equal(new Set(keys).size, keys.length, '목록 key 중복 없음');
    const { html, errors } = render_quiet(aside);
    const links = [...html.matchAll(/<a href="([^"]+)"[^>]*data-aside-source="([^"]*)"[^>]*>([^<]+)<\/a>/g)];
    assert.deepEqual(links.map((link) => link[2]), ['sfa_classification_faq', 'sfa_classification_table'], '링크마다 출처 ID');
    assert.deepEqual(links.map((link) => link[1].replaceAll('&amp;', '&')), [faq.url, table.url], '같은 주소 링크 두 개 유지');
    assert.deepEqual(errors.filter((line) => /same key/.test(line)), []);
  }
});

// 하단 출처 구역에서 주소가 같은 묶음과 그 안의 절(출처 ID)별 줄을 읽는다.
function source_rows(html: string, url: string) {
  const escaped = url.replaceAll('&', '&amp;');
  const groups = html.split('<li ').filter((part) => part.includes(`data-source-url="${escaped}"`));
  const row = (id: string) => {
    const match = groups[0]?.match(new RegExp(`<p data-source-use="${id}">(.*?)</p>`));
    if (!match) return null;
    return {
      tags: [...match[1].matchAll(/<span data-source-tag="[^"]*">([^<]+)<\/span>/g)].map((tag) => tag[1]),
      text: match[1].replace(/<[^>]+>/g, ''), date: match[1].match(/<time dateTime="([^"]+)"/i)?.[1],
    };
  };
  return { groups, faq: row('sfa_classification_faq'), table: row('sfa_classification_table') };
}

test('2. 하단 출처 구역: 일반 식품 분류 링크 1개, FAQ·분류표 절과 확인일 각각, 분류표 줄에 가공란·질문 공통', () => {
  for (const answer of [undefined, 'no']) {
    const { guide } = guide_for(answer);
    const { html, errors } = render_quiet(EvidencePanel({ guide, open: true, close: () => {} }));
    assert.deepEqual(errors.filter((line) => /same key/.test(line)), []);
    const rows = source_rows(html, faq.url);
    // ① 같은 주소의 링크는 한 번만
    assert.equal(rows.groups.length, 1, '일반 식품 분류 묶음 1개');
    assert.equal(rows.groups[0].match(/data-why-source/g)?.length, 1, '링크 1개');
    assert.match(rows.groups[0], />일반 식품 분류 ↗</);
    // ② 절·확인일은 출처 ID마다
    assert.ok(rows.faq && rows.table, 'FAQ·분류표 줄 각각');
    assert.ok(rows.faq.text.includes(faq.section) && rows.table.text.includes(table.section), '각 절');
    assert.equal(rows.faq.date, faq.checked_on);
    assert.equal(rows.table.date, table.checked_on);
    // ③ FAQ: 육류·유지·질문 공통 유지, 가공란은 붙지 않음
    assert.ok(rows.faq.tags.includes('육류·유지') && rows.faq.tags.includes('질문 공통'), `FAQ 표시 ${rows.faq.tags}`);
    assert.ok(!rows.faq.tags.includes('가공란'), `FAQ에 가공란 없음 ${rows.faq.tags}`);
    // ④ 분류표 줄: 가공란과 질문 공통이 함께
    assert.ok(rows.table.tags.includes('가공란') && rows.table.tags.includes('질문 공통'), `분류표 표시 ${rows.table.tags}`);
  }
});
