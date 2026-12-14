// 시험 전용: node --test에서 앱 코드의 확장자 없는 상대 import("./hs6")와 "@/..."를 .ts 파일로 찾는다.
// 사용: node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_screening_test.mts
// server-only는 빈 모듈로 대신한다(2026-12-06, 제품 목록 시험).
// 화면 컴포넌트 렌더링 시험(2026-12-06): .tsx는 설치된 TypeScript로 JSX만 바꿔 읽고(타입 검사 없음), CSS 모듈은 클래스 이름을 키 그대로 돌려주는 빈 모듈로 대신한다.
import { existsSync, readFileSync } from 'node:fs';
import { createRequire, registerHooks } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const src_root = new URL('../src/', import.meta.url);

registerHooks({
  resolve(specifier, context, next_resolve) {
    // 서버 전용 표시(server-only)는 시험에서 빈 모듈로 대신한다(제품 목록 함수 등 서버 코드를 그대로 불러 시험한다).
    if (specifier === 'server-only') return { url: 'data:text/javascript,export {};', shortCircuit: true };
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
    // 앱 코드가 확장자 없이 import하는 패키지 하위 경로(next/link 등, CommonJS 파일). 패키지 내부 require에는 쓰지 않는다.
    if (/^next\/[\w/-]+$/.test(specifier) && context.parentURL?.includes('/src/')) return next_resolve(`${specifier}.js`, context);
    return next_resolve(specifier, context);
  },
  load(url, context, next_load) {
    if (url.startsWith('file:') && url.endsWith('.css')) {
      return { format: 'module', shortCircuit: true, source: 'export default new Proxy({}, { get: (_, key) => String(key) });' };
    }
    if (url.startsWith('file:') && url.endsWith('.tsx')) {
      const ts = createRequire(import.meta.url)('typescript');
      const { outputText } = ts.transpileModule(readFileSync(fileURLToPath(url), 'utf8'), {
        fileName: fileURLToPath(url), compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
      });
      return { format: 'module', shortCircuit: true, source: outputText };
    }
    return next_load(url, context);
  },
});
