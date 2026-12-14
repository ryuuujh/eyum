// @ts-expect-error -- Node 직접 실행용 확장자
import { is_unknown_value } from './ai_checks.ts';

// 포장 판본과 근거란에는 미결 상태만 적어 두고 확인을 마칠 수 없다.
export function missing_reference(text:string) {
  const value=text.normalize('NFKC').replace(/[\u00ad\u200b\ufeff]/g,'').trim();
  return !/[\p{L}\d]/u.test(value)||is_unknown_value(value)||
    /^(?:없음|해당\s*없음|미상|미제출|미입력|미보유|확인\s*필요|none|null|na|pending|tbc)\.?$/i.test(value);
}
