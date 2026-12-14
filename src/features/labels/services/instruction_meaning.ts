// 조리·보관 원문에서 확인되는 지시만 대조한다. AI 응답, 직접 수정, 저장본이 같은 규칙을 사용한다.
const normalize = (s: string) => s.normalize('NFKC').toLowerCase().normalize('NFD')
  .replace(/\p{M}/gu, '').normalize('NFC').replace(/[’ʼ]/g, "'").replace(/[^\S\n]+/g, ' ');

// 항목 번호만 제거한다. 1.5분, 2~3분 또는 단위 없는 재료 개수는 보존한다.
function without_step_numbers(s: string) {
  return s.replace(/(^|[.!?。]\s+|\n\s*)(?:(?:step|étape)\s+\d{1,2}[:.)]|\d{1,2}[.)]|\(\d{1,2}\))\s+(?=\p{L})/giu, '$1');
}

const boiling = /끓(?:는|인(?:\s*뜨거운)?)\s*물|\b(?:boiling|freshly boiled|just[- ]boiled) water\b|\bwater (?:brought )?to (?:a |the )?boil\b|\bboil (?:the )?water\b|\beau (?:bouillante|portee a ebullition|fraichement bouillie)\b|\bbouillir (?:de )?l'eau\b/;
const cold = /찬\s*물|차가운\s*물|냉수|\b(?:cold|cool|chilled|iced?) water\b|\beau (?:froide|fraiche|glacee)\b/;
const hot = /뜨거운\s*물|온수|\bhot water\b|\beau chaude\b/;
const powder = /파우더|분말|가루\s*[스수]프|\b(?:powder(?:ed)?|seasoning|spice mix|poudre|assaisonnement|melange d'epices)\b/;
const mix = /섞|혼합|저어|젓(?:고|는다)|휘저|\b(?:stir|toss|blend|whisk|combine|melange[zr]|remue[zr]|brasse[zr]|incorpore[zr])\b|(?<!spice |dry |seasoning |soup |the )\bmix\b/;
const add = /넣|붓|부어|뿌리|뿌려|더해|첨가|\b(?:add|pour|put|sprinkle|empty|fold in|ajoute[zr]|verse[zr]|mettez|mettre|saupoudre[zr]|vide[zr])\b/;
const duration = /\d+(?:[.,]\d+)?\s*(?:초|분(?!말)|시간|(?:min(?:ute)?s?|sec(?:ond(?:e)?)?s?|s|h|hours?|heures?)\b)/;

// 뚜껑을 열고 닫는 순서와 횟수를 구분한다. 뚜껑과 관련 없는 봉지 제거는 세지 않는다.
const uncovered = /뚜껑(?:을|은)?\s*(?:열|벗|빼|제거|덮지|닫지)|뚜껑\s*없이|\b(?:uncover(?:ed)?|without (?:a |the )?(?:lid|cover)|(?:remove|open|take off|lift) (?:the )?(?:lid|cover)|(?:do not|don't) cover|(?:lid|cover) off|sans (?:le )?couvercle|(?:retire[zr]|enleve[zr]|ote[zr]|ouvrez|ouvrir) le couvercle|decouvrir|decouvrez|ne pas couvrir)\b/;
const covered = /뚜껑(?:을|은)?\s*(?:다시\s*)?(?:덮|닫|씌)|\b(?:cover(?:ed)?|(?:replace|close|put|place|fit) (?:the )?lid|(?:with )?(?:the )?lid on|(?:re)?couvr(?:ez|ir)|(?:re)?ferme[zr]|(?:place[zr]|pose[zr]|(?:re)?mett(?:ez|re)) le couvercle|avec (?:le )?couvercle)\b/;
const lid_action = new RegExp('(' + uncovered.source + ')|' + covered.source, 'g');
function lid_steps(s: string) {
  const steps: string[] = [];
  let last = 0;
  for (const match of s.matchAll(lid_action)) {
    const step = match[1] ? 'open' : 'close';
    // "Couvrez avec le couvercle"처럼 연속된 동일 지시는 하나로 센다.
    if (step !== steps.at(-1) || s.slice(last, match.index).trim()) steps.push(step);
    last = match.index + match[0].length;
  }
  return steps.join('/');
}

function cooking_problems(source: string, target: string) {
  const errors: string[] = [];
  if (boiling.test(source) && !boiling.test(target)) errors.push('끓는 물 사용 지시 누락 또는 변경');
  if (cold.test(source) && !cold.test(target)) errors.push('찬물 사용 지시 누락 또는 변경');
  if (hot.test(source) && !hot.test(target) && !boiling.test(target)) errors.push('뜨거운 물 사용 지시 누락 또는 변경');
  const lids = lid_steps(source);
  if (lids && lids !== lid_steps(target)) errors.push('뚜껑을 덮거나 여는 지시의 순서·횟수 변경');

  // 문장이나 목록을 합쳐도 시간 지시 사이에서 일어나는 분말 투입과 혼합은 유지되어야 한다.
  const from = source.split(duration), to = target.split(duration);
  const add_powder = (s: string) => powder.test(s) && (add.test(s) || mix.test(s));
  if (from.length === to.length) {
    for (const [i, step] of from.entries()) {
      const part = from.length > 1 ? (i === 0 ? '첫 시간 표시 전 ' : i + '번째 시간 표시 후 ') : '';
      if (add_powder(step) && !add_powder(to[i]))
        errors.push(part + '분말 투입 단계 누락 또는 순서 변경');
      if (mix.test(step) && !mix.test(to[i])) errors.push(part + '섞는 단계 누락 또는 순서 변경');
    }
  }
  return errors;
}

const cool = /서늘|시원한\s*곳|\bcool\b|\bfrais\b|\bfraiche\b/;
const warm_place = /\b(?:warm|hot|heated) (?:and dry )?(?:place|area|location|environment)|\b(?:endroit|lieu|local) (?:chaud|tiede)|\bau chaud\b/;
const sunlight = /직사\s*(?:광선|일광)|햇빛|\b(?:sun(?:shine|light)?|soleil|lumiere directe|rayons directs)\b/;
const shade = /피하|피해|피할|차단|노출되지|그늘|\b(?:away from|out of|shelter\w* from|protect\w* from|avoid|shield\w* from|do not expose|never expose|do not store in|a l'abri|a l'ecart|loin|protege\w*|evite[zr]|ne (?:pas exposer|l'exposez pas|pas conserver)|hors de)\b/;
const avoid_sun = (s: string) => s.split(/[.!?;\n]/).some(part => sunlight.test(part) && shade.test(part));
// 햇빛 회피를 "Avoid sunlight"나 "Éviter le soleil"로 옮겨도 다른 절의 금지 표현은 따로 대조한다.
const light_negation = /(?<!\p{L})(?:avoid|do not expose|never expose|do not store in|ne (?:pas exposer|l['’]exposez pas|pas conserver)|[ée]vite[zr])\b(?=[^.!?;\n]{0,60}\b(?:sun(?:shine|light)?|soleil|lumi[èe]re directe|rayons directs)\b)/giu;

export function review_directions(key: string, source: string, target: string) {
  const problems: string[] = [];
  if (key === 'instructions') {
    source = without_step_numbers(source);
    target = without_step_numbers(target);
    problems.push(...cooking_problems(normalize(source), normalize(target)));
  } else if (key === 'storage') {
    const from = normalize(source), to = normalize(target);
    if (cool.test(from) && (!cool.test(to) || warm_place.test(to))) problems.push('서늘한 곳 보관 조건 누락 또는 변경');
    if (avoid_sun(from)) {
      if (!avoid_sun(to)) problems.push('직사광선 회피 조건 누락 또는 변경');
      else {
        source = source.replace(light_negation, ' ');
        target = target.replace(light_negation, ' ');
      }
    }
  }
  return { source, target, problems };
}
