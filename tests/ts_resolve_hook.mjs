// 시험 전용: node --test에서 앱 코드의 확장자 없는 상대 import("./hs6")와 "@/..."를 .ts 파일로 찾는다.
// 사용: node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_screening_test.mts
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const src_root = new URL('../src/', import.meta.url);

registerHooks({
  resolve(specifier, context, next_resolve) {
    let target = null;
    if (specifier.startsWith('@/')) target = new URL(specifier.slice(2), src_root);
    else if ((specifier.startsWith('./') || specifier.startsWith('../')) && context.parentURL?.includes('/src/')) {
      target = new URL(specifier, context.parentURL);
    }
    if (target && !/\.[cm]?[jt]sx?$/.test(target.pathname)) {
      for (const extension of ['.ts', '.tsx']) {
        const path = fileURLToPath(target) + extension;
        if (existsSync(path)) return next_resolve(pathToFileURL(path).href, context);
      }
    }
    return next_resolve(specifier, context);
  },
});
