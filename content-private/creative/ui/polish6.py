from pathlib import Path
p=Path('play6.js')
s=p.read_text().replace("'2.13'","'2.13.1'").replace("pin6('2.'+j)","pin6('2.'+j+'.1')").replace("let [i,j]=k.split","let [i,j,isSpell]=k.split").replace('i===2?spells[j]',"isSpell?spells[j]").replace("i===2?'Inspect'","isSpell?'Inspect'").replace("i===2?'spell6('","isSpell?'spell6('").replace('btn(\'Edit\',\"sheet(3,\'Skills\')\"',"btn('Edit','manage6()'")
s=s.replace("kind.onchange=()=>{b.hidden=!kind.selectedIndex}","""kind.onchange=()=>{b.hidden=!kind.selectedIndex;b.disabled=b.hidden}
 f.querySelector('details').ontoggle=e=>{a.disabled=!e.target.open;b.disabled=a.disabled||b.hidden}
 f.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.tagName==='INPUT'){e.preventDefault();f.requestSubmit(f.querySelector('[value=manual]'))}})""")
s=s.replace("if(!ids.includes(sel))","if(!ids.includes(sel))").replace("if(!fold[l]||query6)","if(!fold[l]||query6)")
s=s.replace("list+=btn((fold[l]&&!query6?", "list+=btn((fold[l]&&!query6?").replace("""'fold['+l+']=!fold['+l+'];query6="";render(true)'.replace('""','&quot;&quot;')""","""'fold6('+l+')'""")
s=s.replace("if(!ids.length)return", "if(!ids.length)return")
s=s.replace("if(!ids.includes(sel))sel=ids[0]??-1","if(!ids.includes(sel))sel=ids[0]??-1")
s=s.replace("if(!ids.length)return {pre,list:", "if(!ids.length)return {pre,list:")
s=s.replace("function undoBtn6(){return changes6.length?btn('↶ Undo last change','undo6()',false,'plain undo6'):''}","""function undoBtn6(){let x=changes6.at(-1);return x?'<div class="undoBlock">'+btn('↶ Undo last change','undo6()',false,'plain undo6')+'<small>'+x.n+' · '+x.s+'</small></div>':''}""")
s+="""
function fold6(l){
 if(query6){query6='';fold[l]=false;sel=[0,4,12,18][l];if(mode===0)sel=prepared6.find(j=>level6(j)===l);render();return}
 fold[l]=!fold[l];render(true)
}
function manage6(){
 panel4('Pinned actions','<p class="sm">Use the star on a skill, ability, save or spell to add it here.</p>'+pins6.map((k,n)=>{
 let [i,j,spell]=k.split('.').map(Number)
 return '<div class="row"><span class="fill">'+names[i]+' · '+(spell?spells[j]:spec6(i,j).name)+'</span>'+(n?btn('↑','move6('+n+',-1)'):'')+(n<pins6.length-1?btn('↓','move6('+n+',1)'):'')+btn('Remove','move6('+n+',0)')+'</div>'
 }).join('')+'<br>'+btn('Wren’s skills','drawer.close();sheet(3,&quot;Skills&quot;)')+btn('Alden’s spells','drawer.close();sheet(2,&quot;Spellbook&quot;)')+btn('Done','drawer.close()',false,'primary'))
 for(let e of drawer.querySelectorAll('.row button'))e.ariaLabel=({'↑':'Move up','↓':'Move down'}[e.textContent]||'Remove')+' '+e.parentNode.firstChild.textContent
}
"""
s=s.replace("for(let e of drawer.querySelectorAll('.row button'))","for(let e of drawer.querySelectorAll('.row button'))")
s+="""
function move6(n,d){let k=pins6.splice(n,1)[0];if(d)pins6.splice(n+d,0,k);p.fav6=pins6;save();sync6();manage6()}
"""
p.write_text(s)
p=Path('make6.py')
s=p.read_text().replace("if(keep&&$('list').querySelector('.on'))","if(keep&&$('list').querySelector('.on'))")
s=s.replace("sub('</style>',",'''sub("if(page=='Spellbook'&&!keep)$('list').querySelector('.on')?.scrollIntoView({block:'nearest'})","if(page=='Spellbook'&&!keep){let q=$('list').querySelector('.on');if(q&&q.getBoundingClientRect().bottom>$('list').getBoundingClientRect().bottom)q.scrollIntoView({block:'center'})}")
sub("if(live&&p.combat){let j=(turn+1)%names.length;$('cue').textContent+=' · '+(j===0?'R'+(round+1)+' · ':'')+'Next '+names[j]}","if(live&&p.combat){let j=(turn+1)%names.length;$('cue').innerHTML+='<small style=&quot;display:block&quot;>Next · '+names[j]+(j===0?' · Round '+(round+1):'')+'</small>'}".replace('style=&quot;display:block&quot;','class=soon6'))
sub('</style>', ''')
s=s.replace('.formula6{border-block:', '''#sheet[data-page=Spellbook] #list .sticky,#sheet[data-page=Spellbook] #list .sticky:hover{background:#19303a!important;border-color:#c4a57359;box-shadow:0 2px 6px #02141c80;z-index:2}
#sheet[data-page=Spellbook] .sticky b{color:var(--mint)}
#sheet .sticky span{font-size:.88rem}
#sheet .card h2{line-height:1.12}
.soon6{display:block;font: .81rem/1.45 Georgia;color:#f5da9d}
.undoBlock small{display:block;opacity:.8;font-size:.84rem;margin-bottom:.55rem}
#tracker #cue{font-size:.95rem}
#drawer4 .row{flex-wrap:wrap}
#sheet .life6:after{font-size:.85rem}
@media(max-height:780px){#sheet[data-page=Spellbook] .card .vista{height:4.4rem}#sheet[data-page=Spellbook] .card p{margin:.55rem 0}}
.formula6{border-block:''')
p.write_text(s)
