// REG_BROWSER_URL은 가상 계정과 테스트 떡볶이가 있는 격리 서버 전용이다.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { chrome_path, launch_browser } from './browser_cdp.mts';

const base = process.env.REG_BROWSER_URL;
const out = process.env.REG_CHECKLIST_OUT;
const skip = !base ? 'REG_BROWSER_URL 없음' : !chrome_path ? 'Chrome 없음' : false;
const rows = "[...document.querySelectorAll('#review_result details[data-row]')]";
const ci = "document.querySelector('[data-row=ci]')";
const jump = "document.querySelector('[data-checklist=partial] [data-target]')";
const all = "document.querySelector('[data-toggle-rows]')";
const check = "document.querySelector('[data-ready-cell=ci] input')";
const info = "document.querySelector('[data-review-overview]')";

for (const country of ['sg', 'fr']) {
  for (const width of [1280, 390]) {
    test(`③ ${country} ${width}px 접기·필터·준비 체크·질문 이동`, { skip, timeout: 120000 }, async () => {
      const b = await launch_browser(9870 + (country === 'fr' ? 2 : 0) + (width === 390 ? 1 : 0));
      const result = async () => {
        await b.until("document.querySelector('#step_tab_result:enabled')", 60000);
        await b.evaluate("document.getElementById('step_tab_result').click(); return true;");
        await b.until(`${ci} && document.querySelector('[data-row-evidence=ci] input[type=file]')`);
      };
      const toggle = async () => {
        await b.evaluate(`${all}.focus(); return true;`);
        await b.press('Enter');
      };
      const filter = async (name: string) => {
        const button = `[...document.querySelectorAll('[aria-label="적용 상태 필터"] button')].find(el => el.textContent.startsWith('${name} '))`;
        await b.evaluate(`${button}.click(); return true;`);
        await b.until(`${button}.getAttribute('aria-pressed') === 'true'`);
      };
      try {
        await b.viewport(width, 900);
        await b.open(`${base}/regulations?country=${country}&demo_user=a`);
        await result();
        if (out) {
          mkdirSync(out, { recursive: true });
          const height = await b.evaluate("await document.fonts.ready; return document.querySelector('#review_result').offsetHeight;");
          console.log(country, width, '③ 높이(px)', height);
          writeFileSync(path.join(out, `checklist_${country}_${width}.png`), await b.screenshot());
        }
        assert.equal(await b.evaluate(`return ${rows}.every(d => !d.open);`), true);
        assert.equal(await b.evaluate(`return !${info}.open && document.querySelector('[data-save-result]').getClientRects().length > 0;`), true);
        await b.evaluate(`${info}.querySelector('summary').focus(); return true;`);
        await b.press('Enter');
        await b.until(`${info}.open && ${info}.querySelector('ol li')?.getClientRects().length && ${info}.querySelector('aside dl')?.getClientRects().length`);
        await b.press('Enter');
        await b.until(`!${info}.open`);
        assert.equal(await b.evaluate(`return document.querySelectorAll('[data-checklist=partial] [data-target]').length;`), country === 'sg' ? 1 : 2);
        const target = await b.evaluate<string>(`return ${jump}.dataset.target;`);
        assert.match(target, /^q_animal_/);
        assert.equal(await b.evaluate(`return ${check}.getClientRects().length > 0 && document.querySelector('[data-row-evidence=ci] label').getClientRects().length > 0;`), true);
        await b.evaluate(`${check}.click(); return true;`);
        await b.until(`${check}.checked && !${ci}.open`);
        await filter('해당 없음');
        assert.equal(await b.evaluate(`return !${all} && !${rows}.length && ${jump}.dataset.target;`), target);
        await filter('전체');
        assert.equal(await b.evaluate(`return ${check}.checked && !${ci}.open;`), true);
        await toggle();
        await b.until(`${rows}.every(d => d.open) && ${all}.innerText.includes('접기')`);
        assert.equal(await b.evaluate('return document.documentElement.scrollWidth <= innerWidth;'), true);
        const link = "document.querySelector('[data-row=animal] [data-row-target]')";
        assert.equal(await b.evaluate(`return ${link}.dataset.rowTarget;`), target);
        assert.equal(await b.evaluate(`return document.querySelectorAll('[data-row-target="${target}"]').length;`), country === 'sg' ? 3 : 2);
        await filter('필수');
        assert.equal(await b.evaluate(`return !!${ci} && ${ci}.open && ${jump}.dataset.target;`), target);
        await toggle();
        await b.until(`${rows}.every(d => !d.open)`);
        await filter('전체');
        assert.equal(await b.evaluate(`return document.querySelector('[data-row=animal]').open && !${ci}.open && ${check}.checked;`), true);
        await b.evaluate(`${ci}.querySelector('summary').click(); return true;`);
        await b.until(`${ci}.open`);
        await b.evaluate(`${check}.click(); return true;`);
        await b.until(`!${check}.checked && ${ci}.open`);
        await b.evaluate(`${link}.click(); return true;`);
        const focus = `'q_' + document.querySelector('#review_question')?.dataset.question === '${target}' && document.activeElement.matches('input[type=radio]')`;
        await b.until(focus);
        await result();
        await b.evaluate(`${jump}.click(); return true;`);
        await b.until(focus);
        await b.evaluate("document.querySelector('#review_question input[value=no]').click(); return true;");
        await b.until("document.querySelector('#review_question input[value=no]:checked')");
        await result();
        assert.equal(await b.evaluate(`return document.querySelectorAll('[data-target="${target}"],[data-row-target="${target}"]').length;`), 0);
        assert.equal(await b.evaluate(`return ${rows}.every(d => !d.open) && document.documentElement.scrollWidth <= innerWidth;`), true);
      } finally { b.close(); }
    });
  }
}
