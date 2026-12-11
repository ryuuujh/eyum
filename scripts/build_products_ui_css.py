# 제품 관리 탭 화면 모양 만들기 (Claude, 11/28)
# 팀 저장소엔 Tailwind가 없어서, 제품 관리 탭 화면 코드에 쓴 클래스 이름('text-sm', 'bg-primary' 등)을 모아
# src/components/ui/ui.module.css를 다시 만든다. 색은 팀 CSS 변수(globals.css)를 쓴다.
# 화면에 새 클래스 이름을 쓰면 저장소 폴더에서: python scripts/build_products_ui_css.py
import re,sys,glob,os
root=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
files=[f for d in ['src/app/products','src/features/products','src/features/accessories','src/components/ui','src/components/hs'] for f in glob.glob(f'{root}/{d}/**/*.tsx',recursive=True)+glob.glob(f'{root}/{d}/**/*.ts',recursive=True)]
pat=re.compile(r"^(?:(?:sm|lg|hover|focus|disabled):)*-?(?:m[trblxy]?|p[trblxy]?|gap(?:-[xy])?|space-[xy]|grid(?:-cols)?|col-span|flex|text|font|bg|border(?:-[trblxy])?|rounded(?:-[a-z]+)?|ring(?:-[a-z0-9]+)?|w|h|max-w|items|justify|overflow(?:-[xy])?|whitespace|inline(?:-flex|-block)?|block|hidden|leading|align|list|underline|absolute|relative|z|right|left|top|bottom|pointer-events|shadow|opacity|cursor|outline|tabular-nums|truncate|sr-only|fixed|inset|max-h|min-w)(?:-.*)?$")
toks=set()
for f in files:
    s=open(f).read()
    for m in re.finditer(r"'([^'\n]*)'|\"([^\"\n]*)\"|`([^`]*)`",s):
        lit=next(g for g in m.groups() if g is not None)
        lit=re.sub(r"\$\{[^}]*\}"," ",lit)
        for t in lit.split():
            if pat.match(t) and not t.startswith(('text/','@')) and t not in('p','text','origin'): toks.add(t)
    for m in re.finditer(r"'([^'\n]*)'|\"([^\"\n]*)\"",s):
        lit=next(g for g in m.groups() if g is not None)
        for t in lit.split():
            if pat.match(t) and not t.startswith(('text/','@')) and t not in('p','text','origin'): toks.add(t)
TOKENS=sorted(toks)

toks=TOKENS
def key(t):
    return t.replace(':','__').replace('[','_').replace(']','').replace('#','').replace('(','').replace(')','').replace('.','_d').replace('/','_s').replace(',','_c')
C={'transparent':'transparent','primary':'var(--color_primary)','primary_dark':'#12463a','primary_tint':'var(--color_primary_tint)','#2f5bd3':'var(--color_primary)','#2849ad':'#12463a','#eef2fc':'var(--color_primary_tint)','white':'#fff',
'slate-50':'#f6f8fb','slate-100':'#edf1f6','slate-200':'var(--color_border)','slate-300':'#c3cedc','slate-400':'#8593a6','slate-500':'var(--color_muted)','slate-600':'#3f4f66','slate-700':'#2a3a52',
'amber-50':'#fff8e8','amber-200':'#f6dd9c','amber-300':'#efc96a','amber-700':'#9a5a06','amber-800':'#7d4708','amber-900':'#653a0a',
'rose-50':'#fff1f2','rose-600':'#d0284f','rose-700':'#b4233f','emerald-50':'#e6f4ed','emerald-200':'#c6e3d5','emerald-700':'#17704f','sky-700':'var(--color_info)',
# 11/28: 자료에서 읽은 값(파란 칸) · 삭제(빨강) · 팝업 뒤 어둡게
'sky-50':'#eef3fc','sky-200':'#c9d7f2','sky-900':'#2f4f8f','rose-200':'#f6c9d2','rose-300':'#ef9fb0','overlay':'rgb(15 23 42 / 45%)','orange-100':'#fde9d6','orange-800':'#9a4a0a'}
def col(v):
    if v.startswith('[') and v.endswith(']'): v=v[1:-1]
    return C.get(v)
def sp(v):
    if v=='px': return '1px'
    if v=='auto': return 'auto'
    try: n=float(v)
    except: return None
    return '0' if n==0 else f'{round(n/4*SCALE,4):g}rem'   # 11/28: 한 화면에 더 들어오게 간격을 85%로
SCALE=0.85
TS={'xs':('.72rem','1.05rem'),'sm':('.8125rem','1.25rem'),'base':('.9375rem','1.4rem'),'xl':('1.125rem','1.6rem'),'2xl':('1.375rem','1.85rem'),'[10px]':('10px','1rem')}
W={'full':'100%','xs':'20rem','5xl':'64rem'}
def decl(t):
    neg=t.startswith('-'); b=t[1:] if neg else t
    simple={'flex':'display:flex','grid':'display:grid','block':'display:block','hidden':'display:none','inline':'display:inline','inline-block':'display:inline-block','inline-flex':'display:inline-flex',
    'flex-col':'flex-direction:column','flex-wrap':'flex-wrap:wrap','flex-none':'flex:none','flex-1':'flex:1 1 0%','items-center':'align-items:center','items-start':'align-items:flex-start','items-end':'align-items:flex-end','items-baseline':'align-items:baseline','items-stretch':'align-items:stretch',
    'justify-between':'justify-content:space-between','justify-center':'justify-content:center','justify-end':'justify-content:flex-end',
    'absolute':'position:absolute','relative':'position:relative','z-10':'z-index:10','overflow-x-auto':'overflow-x:auto','overflow-hidden':'overflow:hidden','text-right':'text-align:right','w-max':'width:max-content',
    'whitespace-nowrap':'white-space:nowrap','whitespace-pre-line':'white-space:pre-line','align-top':'vertical-align:top','text-left':'text-align:left','text-center':'text-align:center',
    'font-bold':'font-weight:700','font-semibold':'font-weight:600','font-medium':'font-weight:500','font-normal':'font-weight:400','font-mono':'font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace',
    'leading-none':'line-height:1','leading-relaxed':'line-height:1.65','list-disc':'list-style:disc','cursor-pointer':'cursor:pointer','outline-none':'outline:none',
    'underline':'text-decoration:underline','rounded':'border-radius:.25rem','rounded-md':'border-radius:var(--radius_control)','rounded-lg':'border-radius:.75rem','rounded-full':'border-radius:9999px',
    'shadow-lg':'box-shadow:0 10px 30px rgb(24 42 69 / 12%),0 2px 6px rgb(24 42 69 / 6%)','border':'border-width:1px','border-2':'border-width:2px','border-t':'border-top-width:1px','border-b':'border-bottom-width:1px','border-b-2':'border-bottom-width:2px','border-dashed':'border-style:dashed',
    'ring-1':'box-shadow:0 0 0 1px var(--ring_color,var(--color_border))','opacity-50':'opacity:.5','opacity-60':'opacity:.6','mx-auto':'margin-left:auto;margin-right:auto',
    'fixed':'position:fixed','inset-0':'inset:0','z-50':'z-index:50','overflow-y-auto':'overflow-y:auto','max-h-[85vh]':'max-height:85vh','shadow-xl':'box-shadow:0 20px 50px rgb(15 23 42 / 25%)','w-[110px]':'width:110px','min-w-0':'min-width:0','min-w-[560px]':'min-width:560px','min-w-[640px]':'min-width:640px','truncate':'overflow:hidden;text-overflow:ellipsis;white-space:nowrap','opacity-70':'opacity:.7'}
    if b in simple: return simple[b]
    m=re.fullmatch(r'(m|mt|mb|ml|mr|mx|my|p|pt|pb|pl|pr|px|py)-(.+)',b)
    if m and sp(m[2]):
        v=('-' if neg else '')+sp(m[2]); prop={'m':'margin','p':'padding'}[m[1][0]]; d=m[1][1:]
        sides={'':[''],'t':['-top'],'b':['-bottom'],'l':['-left'],'r':['-right'],'x':['-left','-right'],'y':['-top','-bottom']}[d]
        return ';'.join(f'{prop}{s}:{v}' for s in sides)
    if b=='pointer-events-none': return 'pointer-events:none'
    m=re.fullmatch(r'(top|right|bottom|left)-(.+)',b)
    if m and sp(m[2]): return f'{m[1]}:'+('-' if neg else '')+sp(m[2])
    m=re.fullmatch(r'gap(-[xy])?-(.+)',b)
    if m and sp(m[2]): return {None:'gap','-x':'column-gap','-y':'row-gap'}[m[1]]+':'+sp(m[2])
    m=re.fullmatch(r'(w|h)-(.+)',b)
    if m:
        v=W.get(m[2]) or sp(m[2]) or (m[2][1:-1].replace('_',' ') if m[2].startswith('[') else None)
        if v: return ('width' if m[1]=='w' else 'height')+':'+v
    m=re.fullmatch(r'max-w-(.+)',b)
    if m:
        v=W.get(m[1]) or (m[1][1:-1].replace('_',' ') if m[1].startswith('[') else None)
        if v: return 'max-width:'+v
    m=re.fullmatch(r'grid-cols-(.+)',b)
    if m:
        v=f'repeat({m[1]},minmax(0,1fr))' if m[1].isdigit() else m[1][1:-1].replace('_',' ')
        return 'grid-template-columns:'+v
    m=re.fullmatch(r'col-span-(\d+)',b)
    if m: return f'grid-column:span {m[1]} / span {m[1]}'
    m=re.fullmatch(r'text-(.+)',b)
    if m:
        if m[1] in TS: return f'font-size:{TS[m[1]][0]};line-height:{TS[m[1]][1]}'
        if col(m[1]): return 'color:'+col(m[1])
    m=re.fullmatch(r'bg-(.+)',b)
    if m and col(m[1]): return 'background-color:'+col(m[1])
    m=re.fullmatch(r'border-(.+)',b)
    if m and col(m[1]): return 'border-color:'+col(m[1])
    m=re.fullmatch(r'ring-(.+)',b)
    if m and col(m[1]): return '--ring_color:'+col(m[1])
    return None
ORDER=lambda d:(2 if d.startswith('border-color') or d.startswith('color') or d.startswith('background') or d.startswith('--ring') else 1)
out=['/* 제품 관리 탭 화면 모양 (Claude). gen_css.py로 만든 파일 — 클래스 이름은 화면 코드의 이름 그대로, 색은 팀 CSS 변수. */',
'.scope{color:var(--color_text);font-size:.875rem}',
':where(.scope) *,:where(.scope) ::before,:where(.scope) ::after{border:0 solid var(--color_border)}',
':where(.scope) :is(h1,h2,h3,h4,p,ul,ol,dl,dd,figure){margin:0}',':where(.scope) :is(ul,ol){padding:0;list-style:none}',
':where(.scope) table{border-collapse:collapse}',':where(.scope) a{color:inherit;text-decoration:inherit}',
':where(.scope) :is(button,input,select,textarea){color:inherit;background-color:transparent;padding:0;margin:0}',
':where(.scope) button{cursor:pointer}',':where(.scope) :is(button,input,select,textarea):disabled{cursor:default}',
':where(.scope) summary{cursor:pointer}',
# 11/28 채채: 숫자 칸의 위아래 화살표는 쓰지 않아 숨김
':where(.scope) input[type=number]{-moz-appearance:textfield;appearance:textfield}',':where(.scope) input[type=number]::-webkit-inner-spin-button,:where(.scope) input[type=number]::-webkit-outer-spin-button{-webkit-appearance:none;margin:0}',':where(.scope) img{display:block;max-width:100%}']
base=[];later=[];states=[];media=[];media_lg=[];miss=[]
for t in toks:
    parts=t.split(':'); u=parts[-1]; vs=parts[:-1]
    d=decl(u)
    if d is None: miss.append(t); continue
    sel='.'+key(t)
    if u.startswith('space-y-'): pass
    pseudo=''.join({'hover':':hover','focus':':focus','disabled':':disabled'}.get(v,'') for v in vs)
    rule=f'{sel}{pseudo}{{{d}}}'
    if 'lg' in vs: media_lg.append(rule)
    elif 'sm' in vs: media.append(rule)
    elif pseudo: states.append(rule)
    elif ORDER(d)==2: later.append(rule)
    else: base.append(rule)
for t in toks:
    m=re.fullmatch(r'space-y-(.+)',t)
    if m and sp(m[1]): base.append(f'.{key(t)}>:not([hidden])~:not([hidden]){{margin-top:{sp(m[1])}}}'); miss.remove(t)
out+=base+later+states+['@media (min-width:640px){']+['  '+r for r in media]+['}']+['@media (min-width:1024px){']+['  '+r for r in media_lg]+['}']
# 12/10: 손으로 쓴 8번 화면 규칙(.scope 안에서만)을 뒤에 붙인다
out.append(open(os.path.join(root,'scripts/products_ui_skin.css')).read().rstrip('\n'))
open(os.path.join(root,'src/components/ui/ui.module.css'),'w').write('\n'.join(out)+'\n')
print('miss:',miss)
