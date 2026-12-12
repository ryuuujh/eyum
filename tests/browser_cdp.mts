// 시험 전용: 헤드리스 Chrome을 DevTools 프로토콜(CDP)로 조작하는 최소 도우미(추가 패키지 없음, Node 내장 WebSocket).
// 실제 키 입력(Input.dispatchKeyEvent)으로 Enter·Tab을 누르고, 페이지 안에서 식을 실행해 결과를 읽는다.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

export const chrome_path = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find((item) => item && existsSync(item)) ?? null;

export const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

type Message = { id?: number; method?: string; result?: any; error?: unknown }; // eslint-disable-line @typescript-eslint/no-explicit-any
const keys = { Enter: { code: 'Enter', key_code: 13, text: '\r' }, Tab: { code: 'Tab', key_code: 9, text: '' }, Escape: { code: 'Escape', key_code: 27, text: '' }, ' ': { code: 'Space', key_code: 32, text: ' ' } } as const;

export async function launch_browser(port: number) {
  if (!chrome_path) throw new Error('Chrome 없음');
  const dir = mkdtempSync(path.join(tmpdir(), 'eyum_chrome_'));
  const proc = spawn(chrome_path, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${dir}`, '--no-first-run', '--disable-gpu', 'about:blank'], { stdio: 'ignore' });
  let target: { type: string; webSocketDebuggerUrl: string } | undefined;
  for (let i = 0; i < 75 && !target; i++) {
    try { target = ((await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()) as typeof target[]).find((item) => item?.type === 'page'); } catch { /* 아직 시작 전 */ }
    if (!target) await sleep(200);
  }
  if (!target) { proc.kill(); throw new Error('Chrome 연결 실패'); }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((done) => ws.addEventListener('open', done, { once: true }));
  let next_id = 0;
  const waits = new Map<number, { ok: (value: any) => void; bad: (error: Error) => void }>(); // eslint-disable-line @typescript-eslint/no-explicit-any
  const listeners: ((message: Message) => void)[] = [];
  ws.addEventListener('message', (event) => {
    const message = JSON.parse(String(event.data)) as Message;
    const wait = message.id ? waits.get(message.id) : undefined;
    if (wait) { waits.delete(message.id!); if (message.error) wait.bad(new Error(JSON.stringify(message.error))); else wait.ok(message.result); }
    else listeners.forEach((listener) => listener(message));
  });
  const send = (method: string, params: object = {}) => new Promise<any>((ok, bad) => { // eslint-disable-line @typescript-eslint/no-explicit-any
    const id = ++next_id; waits.set(id, { ok, bad }); ws.send(JSON.stringify({ id, method, params }));
  });
  async function evaluate<T>(body: string): Promise<T> {
    const reply = await send('Runtime.evaluate', { expression: `(async () => { ${body} })()`, awaitPromise: true, returnByValue: true });
    if (reply.exceptionDetails) throw new Error(reply.exceptionDetails.exception?.description ?? JSON.stringify(reply.exceptionDetails));
    return reply.result.value as T;
  }
  return {
    evaluate,
    viewport: (width: number, height: number) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }),
    async open(url: string) {
      await send('Page.enable');
      const loaded = new Promise<void>((done) => {
        const listener = (message: Message) => { if (message.method === 'Page.loadEventFired') { listeners.splice(listeners.indexOf(listener), 1); done(); } };
        listeners.push(listener);
      });
      await send('Page.navigate', { url });
      await loaded;
    },
    // 실제 키 입력. 초점이 있는 요소에 브라우저 기본 동작(버튼 누름·초점 이동)이 일어난다.
    async press(name: keyof typeof keys) {
      const { code, key_code, text } = keys[name];
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: name, code, windowsVirtualKeyCode: key_code, ...(text ? { text } : {}) });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: name, code, windowsVirtualKeyCode: key_code });
    },
    // 실제 붙여넣기: 시스템 클립보드에 글자를 넣고 Ctrl+V(브라우저 ‘paste’ 명령)를 보낸다. 초점이 있는 입력칸에
    // 브라우저 기본 붙여넣기(선택 영역 바꾸기·maxLength 적용·input 이벤트)가 일어난다.
    async paste(text: string) {
      await send('Browser.grantPermissions', { permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'] }).catch(() => {});
      await send('Emulation.setFocusEmulationEnabled', { enabled: true }); // 헤드리스 창도 초점이 있는 문서로 둔다(클립보드 쓰기 조건)
      await evaluate(`await navigator.clipboard.writeText(${JSON.stringify(text)}); return 1;`);
      await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'v', code: 'KeyV', windowsVirtualKeyCode: 86, modifiers: 2, commands: ['paste'] });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'v', code: 'KeyV', windowsVirtualKeyCode: 86, modifiers: 2 });
    },
    // 파일 선택 칸에 실제 파일을 고른다(사용자가 파일 창에서 고른 것과 같은 change 이벤트).
    async set_files(selector: string, files: string[]) {
      const { root } = await send('DOM.getDocument', { depth: -1, pierce: true });
      const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector });
      if (!nodeId) throw new Error(`파일 칸 없음: ${selector}`);
      await send('DOM.setFileInputFiles', { nodeId, files });
    },
    // 실제로 글자를 그린 글꼴: 선택자에 맞는 요소마다 Chrome이 고른 시스템·웹 글꼴 이름과 글자 수(CSS.getPlatformFontsForNode).
    // 가변 글꼴은 PDF 안에서 이름 없는 Type3로 들어가므로, 어떤 글꼴로 찍혔는지는 이것으로 확인한다.
    async platform_fonts(selector: string): Promise<Record<string, number>> {
      await send('DOM.enable'); await send('CSS.enable');
      const { root } = await send('DOM.getDocument', { depth: -1 });
      const { nodeIds } = await send('DOM.querySelectorAll', { nodeId: root.nodeId, selector });
      const used: Record<string, number> = {};
      for (const nodeId of nodeIds as number[]) {
        const { fonts } = await send('CSS.getPlatformFontsForNode', { nodeId });
        for (const font of fonts as { familyName: string; glyphCount: number }[]) used[font.familyName] = (used[font.familyName] ?? 0) + font.glyphCount;
      }
      return used;
    },
    // 지금 페이지를 Chrome 인쇄 엔진으로 PDF로 만든다(인쇄 창의 ‘PDF로 저장’과 같은 엔진, 문서의 @page 크기·여백 사용).
    async print_pdf(): Promise<Buffer> {
      const { data } = await send('Page.printToPDF', { preferCSSPageSize: true, printBackground: true });
      return Buffer.from(data, 'base64');
    },
    // 화면 읽기 프로그램이 읽는 이름·역할(Chrome 접근성 트리). selector는 문서에서 하나를 가리켜야 한다.
    async ax(selector: string): Promise<{ name: string; role: string }> {
      const { root } = await send('DOM.getDocument', { depth: 0 });
      const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector });
      if (!nodeId) throw new Error(`없음: ${selector}`);
      const { nodes } = await send('Accessibility.getPartialAXTree', { nodeId, fetchRelatives: false });
      const node = nodes[0];
      return { name: node?.name?.value ?? '', role: node?.role?.value ?? '' };
    },
    // 실제 마우스 왼쪽 클릭(CSS px, 화면 좌표). 그 자리에 실제로 보이는 요소가 눌린다.
    async mouse_click(x: number, y: number) {
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
    },
    // beyond=false: 지금 화면(뷰포트)만 그대로 찍는다(전체 페이지 캡처가 좁은 화면에서 레이아웃을 바꿔 찍히는 일을 피함)
    async screenshot(beyond = true): Promise<Buffer> {
      const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: beyond });
      return Buffer.from(data, 'base64');
    },
    // 화면의 한 영역(CSS px, 페이지 기준 좌표)만 찍는다. 스크롤 상자 안 요소는 창을 충분히 키워 다 보이게 한 뒤 찍는다.
    async shot_area(area: { x: number; y: number; width: number; height: number }, scale = 2): Promise<Buffer> {
      const { data } = await send('Page.captureScreenshot', { format: 'png', clip: { ...area, scale } });
      return Buffer.from(data, 'base64');
    },
    // 키보드·입력기로 글자를 넣는 경로(Input.insertText). 초점이 있는 입력칸의 선택 영역에 넣는다.
    insert_text: (text: string) => send('Input.insertText', { text }),
    async until(condition: string, ms = 20000) {
      const end = Date.now() + ms;
      while (Date.now() < end) { if (await evaluate<boolean>(`return !!(${condition});`)) return; await sleep(150); }
      throw new Error(`기다리던 상태가 오지 않음: ${condition}`);
    },
    close() { try { ws.close(); } catch { /* 이미 닫힘 */ } proc.kill(); setTimeout(() => { try { rmSync(dir, { recursive: true, force: true }); } catch { /* 사용 중 */ } }, 500); },
  };
}
