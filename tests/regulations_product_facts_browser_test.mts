// REG_BROWSER_URL은 가상 계정과 '테스트 떡볶이'를 사용하는 격리 서버 전용이다.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { chrome_path, launch_browser } from './browser_cdp.mts';

const base = process.env.REG_BROWSER_URL;
const out = process.env.REG_FACTS_OUT;
const skip = !base ? 'REG_BROWSER_URL 없음' : !chrome_path ? 'Chrome 없음' : false;
const card = "document.querySelector('#review_question[data-question]')";
const facts = `${card}?.querySelector(':scope > details[data-product-facts]')`;
const row = `${facts}?.querySelector('li[aria-current=true]')`;
const summary = `${facts}?.querySelector('summary')`;

for (const country of ['sg', 'fr']) {
  for (const width of [1280, 390]) {
    test(`② ${country} ${width}px 제품 정보 펼침·강조, 답변 유지 및 질문 전환 시 접힘`, { skip, timeout: 120000 }, async () => {
      const b = await launch_browser(9832 + (country === 'fr' ? 2 : 0) + (width === 390 ? 1 : 0));
      try {
        await b.viewport(width, 900);
        await b.open(`${base}/regulations?country=${country}&demo_user=a`);
        await b.until(`document.querySelector('#review_hs [data-product-facts]') && document.querySelector('#step_tab_traits:enabled')`, 60000);
        await b.evaluate("document.getElementById('step_tab_traits').click(); return 1;");
        await b.until(facts);
        const first = await b.evaluate<string>(`return ${card}.dataset.question;`);
        assert.match(first, /^animal_/);
        assert.equal(await b.evaluate(`return ${card}.lastElementChild === ${facts} && !${facts}.open;`), true);
        assert.equal(await b.evaluate(`return ${summary}.innerText.trim();`), '제품 관리에서 가져온 정보');
        await b.evaluate(`${summary}.focus(); return 1;`);
        await b.press('Enter');
        await b.until(`${facts}?.open && ${row}?.getBoundingClientRect().bottom <= innerHeight - 60`);
        assert.equal(await b.evaluate(`return document.activeElement === ${summary};`), true);
        assert.equal(await b.evaluate(`return ${facts}.querySelectorAll('li[aria-current=true]').length;`), 1);
        assert.equal(await b.evaluate(`return ${row}.querySelector('strong').innerText;`), '대파 참깨 고명');
        assert.equal(await b.evaluate(`return ${row}.innerText.includes('현재 질문') && !${card}.querySelector('input:checked');`), true);
        assert.equal(await b.evaluate(`return document.documentElement.scrollWidth > innerWidth || ${facts}.scrollWidth > ${facts}.clientWidth;`), false);
        if (out) {
          mkdirSync(out, { recursive: true });
          await b.evaluate(`await new Promise(r => setTimeout(r, 400)); return 1;`);
          writeFileSync(path.join(out, `facts_${country}_${width}.png`), await b.screenshot(false));
        }
        await b.evaluate(`${card}.querySelector('input[value=yes]').click(); return 1;`);
        await b.until(`${row}?.innerText.includes('이번 검토 답변') && ${card}.querySelector('[data-flow=next]:enabled')`);
        assert.equal(await b.evaluate(`return ${facts}.open;`), true);
        await b.evaluate(`${card}.querySelector('[data-flow=next]').click(); return 1;`);
        await b.until(`${facts} && ${card}.dataset.question !== ${JSON.stringify(first)}`);
        assert.equal(await b.evaluate(`return ${facts}.open;`), false);
        await b.evaluate(`${card}.querySelector('[data-flow=previous]').click(); return 1;`);
        await b.until(`${card}?.dataset.question === ${JSON.stringify(first)}`);
        assert.equal(await b.evaluate(`return !${facts}.open && ${card}.querySelector('input:checked')?.value === 'yes';`), true);
        await b.evaluate("document.getElementById('step_tab_result').click(); return 1;");
        await b.until("document.querySelector('#review_result [data-product-facts]')");
        assert.equal(await b.evaluate("return document.querySelectorAll('[data-product-facts] [aria-current=true]').length;"), 0);
      } finally { b.close(); }
    });
  }
}
