// 부속물품 HS 규칙 엔진(scripts/hs_engine/hs_engine_cli.py)을 부르는 곳 (Claude, 12/1)
// 물품 이름 · 재질 · 용도로 "종류 × 재질 → 호 → 10자리"를 골라 3위까지 돌려준다. 유료 AI는 부르지 않는다.
// 코드표는 로컬 DB의 지금 쓰는 판에서 읽으므로 HS_REFRESH_DATABASE_URL이 있을 때만 켜진다.
// 엔진이 꺼져 있거나 실패하면 null → 화면은 기존 코드표 검색 결과만 보여 준다.
import 'server-only';
import { execFile } from 'node:child_process';
import path from 'node:path';

export type ClipCase = { rrdc: string; name: string; hsk10: string; date: string };
export type ItemCases = { hsk10: string; count: number; examples: ClipCase[]; label: string; active?: boolean };
export type EngineHit = { hsk10: string; hs6: string; rank: number; label: string; note?: string | null; cases?: ClipCase[] };
/** 품목마다 묻는 결정 질문 (버튼 options, free면 직접 입력도 받음, required면 답해야 1위가 정해짐) */
export type EngineAsk = { text: string; options: string[]; free: boolean; required: boolean;
  /** 직원이 이 질문에 '모르겠음'으로 답함 → 확정을 막고 보류 · 관세사 확인을 안내 */
  unknown?: boolean };
export type EngineResult = { candidates: EngineHit[]; primary: string | null; held: boolean; question: string | null; version_id?: string; material_choices?: string[] | null;
  /** 엔진 판단 순서(후보 공통), 같은 물품의 관세청 결정 사례(코드별 건수) */
  why?: string[]; item_cases?: ItemCases[]; item_word?: string | null; ask?: EngineAsk | null; answers?: string[];
  /** 자료가 갈리거나 관세청 사례가 없는 품목: 확정 전에 관세사 확인을 권함 (확정을 막지는 않음) */
  broker?: { reason: string } | null;
  /** 이름 · 재질이 가장 닮은 관세청 사례의 코드 (엔진 후보에 없을 때만 하나) */
  similar_case?: { hsk10: string; label: string; examples: ClipCase[]; score: number } | null;
  /** 적은 재질과 다른 재질의 류 · 호 앞자리 (AI 의견이 이쪽 코드를 고르면 표시하지 않음) */
  other_material_prefixes?: string[];
  /** 결정 질문 답까지 반영한 재질 */
  material_used?: string | null;
  /** 결정 질문 답까지 반영한 용도 */
  use_used?: string | null };

export const hs_engine_enabled = () => Boolean(process.env.HS_REFRESH_DATABASE_URL);

// 엔진에는 실행에 필요한 환경 변수만 넘긴다 (AI 키 등은 넘기지 않음)
const PASS_ENV = ['PATH', 'Path', 'SystemRoot', 'TEMP', 'TMP', 'TMPDIR', 'HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'PYTHONPATH', 'VIRTUAL_ENV'];
const pick_env = () => Object.fromEntries(PASS_ENV.filter((k) => process.env[k]).map((k) => [k, process.env[k] as string]));
const python = () => process.env.HS_REFRESH_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');

export function run_hs_engine(q: { name: string; material?: string; use?: string; numbers?: string; answers?: string[] }): Promise<EngineResult | null> {
  if (!hs_engine_enabled() || !q.name.trim()) return Promise.resolve(null);
  const script = path.join(process.cwd(), 'scripts', 'hs_engine', 'hs_engine_cli.py');
  return new Promise((resolve) => {
    const child = execFile(/*turbopackIgnore: true*/ python(), [script], {
      timeout: 30_000, maxBuffer: 5 * 1024 * 1024,
      env: { ...pick_env(), HS_REFRESH_DATABASE_URL: process.env.HS_REFRESH_DATABASE_URL, PYTHONIOENCODING: 'utf-8', PYTHONDONTWRITEBYTECODE: '1' } as unknown as NodeJS.ProcessEnv,
    }, (_error: Error | null, stdout: string) => {
      try {
        const out = JSON.parse(stdout.trim().split('\n').pop() ?? '') as { ok: boolean; result?: EngineResult; error?: string };
        if (!out.ok) console.warn('[hs_engine]', out.error);
        resolve(out.ok ? out.result ?? null : null);
      } catch {
        resolve(null);
      }
    });
    child.stdin?.end(JSON.stringify(q));
  });
}
