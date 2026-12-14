import type { LabelCountry } from './label_generator';
import type { ProductionInput } from './label_output';

// 입력일은 한국 업무일이다. 기한 당일은 지나지 않은 것으로 본다.
const formatter = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit',
});
export const business_day = (now = new Date()) => formatter.format(now);
export type PrintedExpiry = { date: string; use_by: boolean };

export function printed_expiry(input: ProductionInput | null): PrintedExpiry | undefined {
  if (!input?.expiry_at.confirmed || !input.expiry_at.value.trim()) return undefined;
  return {
    date: input.expiry_at.value.trim(),
    use_by: input.date_type==='use_by' || (input.country==='fr' && input.output_checks?.fr_date_dlc===true),
  };
}

// 과거의 작업 열람·임시저장·검토용 PDF에는 적용하지 않는다.
// FR 품질유지기한은 별도로 안내한다. SG는 표시 기한 경과 시 실사용을 보류한다.
export function expiry_review(country: LabelCountry, expiry?: PrintedExpiry, today = business_day()) {
  const date = expiry?.date;
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date>=today) return null;
  const hold = country==='sg' || expiry.use_by;
  const name = expiry.use_by ? '소비기한' : '품질유지기한';
  const message = name+'('+date+')이 지났습니다. 한국 기준일 '+today+' · '+(hold
    ? '생산분과 표시 기한을 확인하세요. 최종 저장과 부착용 출력은 보류됩니다.'
    : '품질과 판매 가능 여부를 별도로 확인하세요.');
  return {hold, message};
}

const placeholder = /^(?:[-–—?._…*/\s]+|n[./\s-]*a\.?|t[.\s]*b[.\s]*[dac]\.?|nil|null|none|unknown|not (?:applicable|available|known|provided)|to be (?:confirmed|determined|announced)|pending|address|à confirmer|[àa] (?:renseigner|déterminer)|non renseigné[e]?|inconnu[e]?|미정|미입력|미확인|없음|해당\s*없음|확인\s*필요|추후\s*(?:입력|확인))$/iu;

export function valid_expiry_reason(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 240) return false;
  const text = value.normalize('NFKC').replace(/\p{Cf}/gu, '').trim();
  return /\p{L}/u.test(text) && !placeholder.test(text);
}

export function party_field_problem(key:'name'|'address', value:string, country?:LabelCountry): string | null {
  const raw = value.normalize('NFKC').replace(/[\u200b-\u200d\ufeff]/g,'').trim();
  const address = key==='address';
  const location = address ? raw.replace(/(?:^|[\s,;]+)(?:singapore|sg|france|fr)(?:\s+\d{5,6})?\.?$/i,'').trim() : raw;
  const field = address?'주소를':'사업자명을';
  if (!location || placeholder.test(location)) return '임시 문구 대신 실제 '+field+' 입력하세요.';
  if (/^(?:(?:https?:\/\/|www\.)\S+|(?:e-?mail\s*:\s*)?\S+@\S+|(?:(?:tel|fax|phone)\s*:?\s*)?\+?\d[\d ()-]{6,})$/i.test(location))
    return '이메일·웹 주소·전화번호만으로는 부족합니다. 실제 '+field+' 입력하세요.';
  if (address && (/^\d{5,6}$/.test(location) || (country==='sg' && /^(?:p\.?\s*o\.?|post\s+office)\s*box\s*#?\s*[\w-]+[ .]*$/i.test(location))))
    return '우편번호나 우편함만 있는 주소입니다. 실제 소재지 주소를 입력하세요.';
  return null;
}
