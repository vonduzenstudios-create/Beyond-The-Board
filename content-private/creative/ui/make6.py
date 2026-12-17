from pathlib import Path
import re
p=Path('sample10d.html')
if not p.exists():p.write_bytes(next(Path('C:/workspace').glob('BTB-Hearth-10d*/BTB-Glass*html')).read_bytes())
s=p.read_text()
def sub(a,b):
 global s
 assert a in s,a
 s=s.replace(a,b,1)
s=s.replace('Glass 05b','Glass 06').replace('Glass 05','Glass 06').replace('btbGlass05','btbGlass06').replace('Desktop study 04','Desktop study 06')
sub('function init4(){',Path('play6.js').read_text()+"""\nfunction init4(){
 $('say').oninput=speaker6
 $('hero').title='Character sheet (C) · Hit points on Overview'
 $('hero').setAttribute('aria-label','Wren character sheet')
 $('flip').ariaLabel='Rotate initiative';$('order').ariaLabel='Turn order'
""")
sub("function send(e){","function send(e){if(live){e.preventDefault();let v=$('say').value.trim();if(v)add('Dialogue',names[draft6],v);$('say').value='';speaker6();return}")
sub("function draft(n){","function draft(n){if(live){draft6=who;speaker6After()}".replace("speaker6After()","$('say').value='I use '+n+' ';speaker6();$('say').focus();return"))
sub("function rollMenu(){","function rollMenu(){if(live)return check6(3,-1);")
sub("function sheet(id=3,n='Overview'){if(live)unhook();","function sheet(id=3,n='Overview'){if(live){query6='';unhook();cloak=ward6[id]}")
sub('cloak=sel;if(g)persist()', 'cloak=sel;if(live)ward6[who]=cloak;if(g)persist()')
sub("if(page=='Overview'){pre=", "if(page=='Overview'){pre=")
sub("map((n,i)=>'<div class=\"stat\">'+n+", """map((n,i)=>live&&i===0?btn(n+'<b>'+hp6[who]+' / '+cap6[who]+'</b>','health6(who)',false,'stat life6'):'<div class="stat">'+n+""")
sub("}else if(page=='Features'){","""if(live){
 let z=spec6(who,sel)
 detail=header(z.name+' '+signed(z.bonus),sel<18?desc6[sel]:sel>=24?'Resist an effect with a saving throw.':'Ability score '+scores[(sel-18)%6])+sub('Modifier',signed(mods[sel<18?ability[sel]:(sel-18)%6]))+sub(z.why.includes('Expertise')?'Expertise':'Proficiency',signed(z.bonus-mods[sel<18?ability[sel]:(sel-18)%6]))+'<div class="stack">'+btn('Roll d20 '+signed(z.bonus),'check6(who,sel)',false,'primary')+pin6(who+'.'+sel)+'</div>'
 if(page==='Overview')foot+=undoBtn6()
}
}else if(page=='Features'){""")
sub("}else if(page=='Spellbook'){","""}else if(live&&page==='Spellbook'){
 let v=spellView6();pre=v.pre;list=v.list;detail=v.detail;foot=v.foot
}else if(page=='Spellbook'){""")
sub("$('list').scrollTop=y||0;", """$('list').scrollTop=y||0;if(live){
 D.querySelector('nav button:last-child').ariaLabel='Close character sheet'
 if($('search6'))$('search6').value=query6
 if(keep&&$('list').querySelector('.on'))$('list').querySelector('.on').focus({preventScroll:true})
}""")
sub("+'<h3>Explore</h3>", "+quick6()+'<h3>Explore</h3>")
i=s.index('</div><h3>Wren Ashford</h3>',s.index('function controls4'))
s=s[:i]+chr(39)+s[s.index("+btn(here.dice?",i):]
sub("+'<h3>At the table</h3>'", "+vital6(2)+slotsView6()+(mark6>=0?btn('Concentrating · '+spells[mark6],'spell6(mark6)',true,'wide'):'')+undoBtn6()+'<h3>At the table</h3>'")
sub("+' Wren Ashford <small>Scout · Active</small>','sheet()',false,'row')+btn", "+' Wren Ashford <small>Scout · Active</small>','sheet()',false,'row')+vital6(3)+'<br>'+btn")
sub("function controls4(){","""function controls4(){
 const oldTop=tab===1||tab===2?$('body').firstElementChild?.scrollTop:0
""")
sub("function refresh4(force=false){","function refresh4(force=false){")
sub("\n}\nfunction refresh4(force=false)", "\n if(oldTop&&$('body').firstElementChild)$('body').firstElementChild.scrollTop=oldTop\n}\nfunction refresh4(force=false)")
sub("if(tab===2)$('body')","if(tab===2)$('body')")
sub("tracker();openTab(tab)}\nfunction act", "tracker();if(live){foot4();if(tab===1)controls4()}else openTab(tab)}\nfunction act")
sub("place();follow();save()}","""if(live&&p.combat){let j=(turn+1)%names.length;$('cue').textContent+=' · '+(j===0?'R'+(round+1)+' · ':'')+'Next '+names[j]}
place();follow();save()}""")
sub("p={...defaults,frost:82,","p={...defaults,fav6:p.fav6,frost:82,")
sub("Click Wren’s figure","Pin checks and spells to Actions. Click HP on Overview to adjust it. Sample resources reset on reload. Click Wren’s figure")
sub("if(page=='Spellbook'&&!keep)$('list').querySelector('.on')?.scrollIntoView({block:'nearest'})","if(page=='Spellbook'&&!keep){let q=$('list').querySelector('.on');if(q&&q.getBoundingClientRect().bottom>$('list').getBoundingClientRect().bottom)q.scrollIntoView({block:'center'})}")
sub("if(live&&p.combat){let j=(turn+1)%names.length;$('cue').textContent+=' · '+(j===0?'R'+(round+1)+' · ':'')+'Next '+names[j]}","if(live&&p.combat){let j=(turn+1)%names.length;$('cue').innerHTML+='<small style=&quot;display:block&quot;>Next · '+names[j]+(j===0?' · Round '+(round+1):'')+'</small>'}".replace('style=&quot;display:block&quot;','class=soon6'))
sub('</style>', """ 
#sheet[data-page=Spellbook] #list .sticky,#sheet[data-page=Spellbook] #list .sticky:hover{background:#19303a!important;border-color:#c4a57359;box-shadow:0 2px 6px #02141c80;z-index:2}
#sheet[data-page=Spellbook] .sticky b{color:var(--mint)}
#sheet .sticky span{font-size:.88rem}
#sheet .card h2{line-height:1.12}
.soon6{display:block;font: .81rem/1.45 Georgia;color:#f5da9d}
.undoBlock small{display:block;opacity:.8;font-size:.84rem;margin-bottom:.55rem}
#tracker #cue{font-size:.95rem}
#drawer4 .row{flex-wrap:wrap}
#sheet .life6:after{font-size:.85rem}
@media(max-height:780px){#sheet[data-page=Spellbook] .card .vista{height:4.4rem}#sheet[data-page=Spellbook] .card p{margin:.55rem 0}}
.formula6{border-block:1px solid var(--line);padding:.8rem;margin:.7rem 0;text-align:center}
.formula6 b{display:block;font-size:1.7rem;color:var(--gold)}
#dice6 summary{cursor:pointer;color:var(--mint);padding:.65rem 0}
#dice6 input{flex:1;width:5rem;border:1px solid var(--line)}
#drawer4 input,#drawer4 select{border:1px solid #e9d7a765;display:block;margin-top:.32rem}
#drawer4 [hidden]{display:none!important}
#hp6 .flex{margin-top:.6rem}
#sheet .life6{border-color:#c48d6488;position:relative}
.life6:after{content:'±';position:absolute;top:.22rem;right:.4rem;color:var(--gold)}
#sheet .card .stack{margin-top:1rem}
#sheet .card .cap{margin-top:.7rem}
#sheet .card .vista{height:clamp(4rem,14vh,9rem)}
#sheet .card .stack button{padding:.48rem}
.quiet6,.undo6{font-size:.93em;color:var(--gold)}
.meters6{display:flex;gap:.4rem;justify-content:space-between;text-align:center;margin:.7rem 0}
.meters6>div{flex:1;padding:.5rem 0;border-block:1px solid var(--line)}
.meters6 b,.meters6 span{display:block}
.meters6 i{display:inline-block;background:#0004;box-shadow:inset 0 0 0 1px #9bdacf60;transform:rotate(45deg);width:.43rem;height:.43rem;margin:.2rem .13rem}
.meters6 i.lit6{background:#a1eadd;box-shadow:0 0 .5rem #70d9e990}
.find6 input{background:#00132250}
#sheet .find6{padding-bottom:.25rem}
#sheet[data-page=Spellbook] #list{scrollbar-gutter:stable}
.fav6 .art{width:1.8rem}
.fav6{margin:.18rem 0}
#roll4{max-width:min(90%,29rem);overflow-wrap:anywhere}
#roll4 strong{font-size:1.3rem}
#panel .fav6 small{color:var(--mint)}
#drawer4 form{margin:0}
#sheet .card,#sheet #bio,#panel #body>.scroll{overscroll-behavior:contain}
#sheet button:focus-visible,#drawer4 button:focus-visible{outline:2px solid var(--gold);outline-offset:-3px}
</style>""")
Path('BTB-Glass-06.html').write_bytes(s.encode())
Path('check6.cjs').write_text(Path('check5.cjs').read_text().replace('05.html','06.html').replace('g5','g6'))

