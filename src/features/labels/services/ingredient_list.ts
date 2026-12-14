// 원재료 줄을 생성하는 build_ingredients / english_ingredient_candidate의 표기 역순.
// 구성품: 이름 (알레르기) (원산지) [하위 원료, 하위 원료] / 구성품: ...
// 괄호 안의 쉼표와 소수점 쉼표는 구분자가 아니다. 경로는 원재료 요청의 1부터 시작하는 순번이다.
type Section = { title:string; items:Map<string,string> };
export function ingredient_sections(raw:string): Section[] | null {
  const text=raw.normalize('NFKC').trim().replace(/^ingr[eé]dients?\s*:\s*/iu,'')
    // 'sans sucre, lait'의 첫 구절은 당류 강조다. 강조 검사는 줄 원문 그대로 수행한다.
    .replace(/^(?:sans sucres?|no sugars?|sugar[- ]free)\s*,\s*/i,'').replace(/\.$/,'');
  const sections:Section[]=[];
  let cursor=0;
  const peek=()=>text[cursor]??'';
  const space=()=>{while(/\s/.test(peek())) cursor++;};
  function list(section:Section,parent:string,depth:number):boolean {
    if(depth>64)return false;
    for(let n=1; ;n++){
      const path=parent?parent+'.'+n:String(n);
      let start=cursor, parens=0;
      for(;cursor<text.length;cursor++){
        const token=peek();
        if(token==='(')parens++;
        if(token===')' && --parens<0)return false;
        if(parens)continue;
        if(token===':' && !parent && n===1 && !section.title){
          section.title=text.slice(start,cursor).trim();
          start=cursor+1;
        }
        if(token===',' && /\d/.test(text[cursor-1]) && /\d/.test(text[cursor+1]))continue;
        if(/[,;[\]/]/.test(token))break;
      }
      const name=text.slice(start,cursor).trim();
      if(!name || parens)return false;
      section.items.set(path,name);
      if(peek()==='['){
        cursor++;
        if(!list(section,path,depth+1) || peek()!==']')return false;
        cursor++;
        space();
      }
      if(peek()!==',' && peek()!==';')return true;
      cursor++;
    }
  }
  do {
    const section:Section={title:'',items:new Map()};
    if(!list(section,'',0))return null;
    sections.push(section);
    if(!peek())return sections;
    if(peek()!=='/')return null;
    cursor++;
  }while(cursor<text.length);
  return null;
}
