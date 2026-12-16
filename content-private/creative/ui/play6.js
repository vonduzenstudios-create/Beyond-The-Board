const cap6={2:27,3:38},hp6={2:24,3:32},slots6=[0,3,1,2],max6=[0,4,3,2],ward6={2:15,3:15}
let query6='',draft6=3,changes6=[],mark6=-1,prepared6=prep.slice(),pins6=Array.isArray(p.fav6)?p.fav6:['3.16','3.11','2.13.1']
const desc6=['Balance on a narrow ledge or land on your feet.','Calm a startled animal or read its intentions.','Recall a magical tradition or recognize a rune.','Climb a wall or swim against a current.','Hide your intentions or maintain a disguise.','Recall an event, place or historical figure.','Read a person’s motives from their behavior.','Use a threat to influence someone.','Piece together clues and draw a conclusion.','Recognize an illness or examine an injury.','Recall facts about terrain, plants and animals.','Notice a sound, scent or movement.','Entertain an audience with a song or story.','Win cooperation through tact or reason.','Identify sacred symbols, rituals or traditions.','Conceal a small object or perform a trick.','Move quietly or slip past notice.','Follow tracks or navigate unfamiliar terrain.']
const scores6=i=>i===2?[8,14,14,18,12,10]:[8,16,14,14,12,10],mod6=(i,j)=>Math.floor(scores6(i)[j]/2)-5
function spec6(i,j){
 let a=j<18?ability[j]:(j-18)%6,b=mod6(i,a),r=j>=24?+(i===2?[3,4]:[1,3]).includes(a):j>=18?0:i===2?+[2,5,8,6].includes(j):j===16?2:+[0,4,8,11,15].includes(j)
 return {name:j<18?skills[j]:stats[a]+(j>=24?' save':' check'),bonus:b+3*r,why:stats[a]+' '+signed(b)+(r===2?' · Expertise +6':r?' · Proficiency +3':'')}
}
function pin6(k){return btn(pins6.includes(k)?'★ Pinned':'☆ Pin to Actions',"toggle6('"+k+"')",pins6.includes(k),'quiet6')}
function toggle6(k){
 pins6=pins6.includes(k)?pins6.filter(x=>x!==k):pins6.concat(k);p.fav6=pins6;save();render(true);sync6()
}
function quick6(){
 return '<div class="flex"><h3 class="fill">Pinned</h3>'+btn('Edit','manage6()',false,'plain')+'</div>'+(pins6.map(k=>{
 let [i,j,isSpell]=k.split('.').map(Number),z=spec6(i,j)
 return btn(art(i)+'<span class="fill">'+(isSpell?spells[j]:z.name)+'</span><small>'+(isSpell?'Inspect':signed(z.bonus))+'</small>',isSpell?'spell6('+j+')':'check6('+i+','+j+')',false,'row fav6')
 }).join('')||'<small>Pin a check or spell from a sheet.</small>')+'<div class="actionSet">'+btn('Skills',"sheet(3,'Skills')")+btn('Spellbook',"sheet(2,'Spellbook')")+btn('Equipment',"sheet(3,'Equipment')")+btn('Roll d20','rollMenu()')+'</div>'
}
function sync6(){
 let h=$('hero').querySelector('small');h.textContent=hp6[3]+' / 38';h.style.background='linear-gradient(90deg,#963f32 '+hp6[3]/38*100+'%,#421b19 0)'
 if(here&&(tab===1||tab===2)){let top=$('body').firstElementChild?.scrollTop;controls4();$('body').firstElementChild.scrollTop=top||0}
}
function check6(i,j){
 let z=j<0?{name:'Free roll',bonus:0,why:'No modifier'}:spec6(i,j)
 panel4((j<0?'':names[i]+' · ')+z.name,'<div class="formula6"><b>d20 '+(z.bonus?signed(z.bonus):'')+'</b><small>'+z.why+'</small></div><form id="dice6" class="stack"><label>How to roll<select class="wide" id="kind6"><option>Normal</option><option>Advantage</option><option>Disadvantage</option></select></label><button class="primary" type="submit">Roll d20</button><details><summary>Enter physical dice</summary><div class="flex"><input aria-label="First die" type="number" min="1" max="20" placeholder="1–20"><input hidden aria-label="Second die" type="number" min="1" max="20" placeholder="1–20"><button type="submit" value="manual">Record</button></div></details></form><p class="sm">Practice roll · Visible in your local Log.</p>')
 let f=$('dice6'),kind=$('kind6'),[a,b]=f.querySelectorAll('input')
 kind.onchange=()=>{b.hidden=!kind.selectedIndex;b.disabled=b.hidden}
 f.querySelector('details').ontoggle=e=>{a.disabled=!e.target.open;b.disabled=a.disabled||b.hidden}
 f.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.tagName==='INPUT'){e.preventDefault();f.requestSubmit(f.querySelector('[value=manual]'))}})
 f.onsubmit=e=>{
 e.preventDefault();let manual=e.submitter?.value==='manual'||(f.querySelector('details').open&&a.value!==''&&!e.submitter),k=kind.selectedIndex
 if(manual){for(let x of k?[a,b]:[a])if(!x.value){x.focus();return}}
 let v=manual?+a.value:d20(),w=k?(manual?+b.value:d20()):0,kept=k===1?Math.max(v,w):k===2?Math.min(v,w):v
 let result=(k?kind.value+' ('+v+', '+w+') → ':'')+kept+(z.bonus?' '+signed(z.bonus)+' = '+(kept+z.bonus):'')
 drawer.close();if(D.open)D.close()
 let label=(j<0?'d20':names[i]+' · '+z.name)+(manual?' · Manual':'')
 add('Rolls',label,result);clearTimeout(rollTimer);$('roll4').innerHTML='<div class="cap">'+label+'</div><strong>'+result+'</strong><small>Recorded in Log</small>';$('roll4').hidden=false;rollTimer=setTimeout(()=>$('roll4').hidden=true,4800)
 }
}
function health6(i){
 panel4(names[i]+' · Hit points','<div class="formula6"><b>'+hp6[i]+' / '+cap6[i]+'</b><small>Current / maximum</small></div><form id="hp6" class="stack"><label>Amount<input type="number" class="wide" required min="1" max="999" value="1"></label><div class="flex"><button class="fill" value="-1" '+(!hp6[i]?'disabled':'')+'>Damage</button><button class="fill" value="1" '+(hp6[i]===cap6[i]?'disabled':'')+'>Heal</button></div></form><p class="sm">Local tracker only. No automatic conditions or recovery.</p>')
 let f=$('hp6');f.querySelector('input').select()
 f.onsubmit=e=>{e.preventDefault();if(!e.submitter)return;let n=Math.min(cap6[i],Math.max(0,hp6[i]+Number(e.submitter.value)*Number(f.elements[0].value)))
 drawer.close();change6(names[i],signed(n-hp6[i])+' HP · '+n+' / '+cap6[i],()=>hp6[i]=n)}
}
function change6(n,s,fn){
 changes6.push({n,s,h:{...hp6},slots:slots6.slice(),mark:mark6});fn();add('Combat',n,s);after6()
}
function undo6(){let x=changes6.pop();if(!x)return;Object.assign(hp6,x.h);Object.assign(slots6,x.slots);mark6=x.mark;add('Combat',x.n,'Undid '+x.s);after6()}
function after6(){sync6();if(D.open)render(true);if(!tab&&!p.hide)feed()}
function undoBtn6(){let x=changes6.at(-1);return x?'<div class="undoBlock">'+btn('↶ Undo last change','undo6()',false,'plain undo6')+'<small>'+x.n+' · '+x.s+'</small></div>':''}
function vital6(i){return '<div class="flex">'+btn('HP　'+hp6[i]+' / '+cap6[i],'health6('+i+')',false,'fill')+'</div>'}
function spell6(j){sheet(2,'Spellbook');mode=1;sel=j;fold[level6(j)]=false;render()}
function level6(j){return j<4?0:j<12?1:j<18?2:3}
function timing6(j){return j===13?'Bonus action':[6,11,21].includes(j)?'Reaction':[8,9,10].includes(j)?'Extended':'Action'}
function focus6(j){return [4,12,15,16,19,20].includes(j)}
function search6(q){query6=q;render();let f=$('search6');f.focus();f.setSelectionRange(q.length,q.length)}
function slotsView6(){
 return '<div class="meters6">'+[1,2,3].map(l=>'<div><small>Level '+l+'</small><b>'+slots6[l]+' / '+max6[l]+'</b><span>'+Array.from({length:max6[l]},(_,k)=>'<i class="'+(k<slots6[l]?'lit6':'')+'"></i>').join('')+'</span></div>').join('')+'</div>'
}
function spellView6(){
 let ids=spells.map((_,i)=>i).filter(i=>(mode===1||(!mode?prepared6.includes(i):i<4))&&[spells[i],timing6(i),focus6(i)?'concentration':'',effects[i]].join(' ').toLowerCase().includes(query6.trim().toLowerCase()))
 if(!ids.includes(sel))sel=ids[0]??-1
 let pre='<div class="flex find6"><input id="search6" type="search" class="fill" placeholder="Find a spell, reaction or effect" aria-label="Search spells" oninput="search6(this.value)"><small>'+prepared6.length+' / 9 prepared</small></div><nav>'+['Prepared','All spells','Cantrips'].map((n,i)=>btn(n,'mode='+i+';query6=\'\';render()',mode===i)).join('')+'</nav>'
 let list='',detail='',foot=slotsView6()+'<div class="row">Save DC <b>15</b> Attack <b>+7</b></div>'+(mark6>=0?btn('End focus · '+spells[mark6],'end6()',true,'wide'):'')+undoBtn6()
 for(let l=0;l<4;l++){let group=ids.filter(i=>level6(i)===l);if(!group.length)continue
 list+=btn((fold[l]&&!query6?'▸ ':'▾ ')+(l?'Level '+l:'Cantrips')+'<span>'+(l?slots6[l]+' / '+max6[l]+' slots':'At will')+'</span>','fold6('+l+')',false,'row sticky')
 if(!fold[l]||query6)list+=group.map(i=>btn('<span>'+(prepared6.includes(i)?'<b aria-label="Prepared">◆</b> ':'')+spells[i]+'</span><small>'+timing6(i)+'</small>','choose('+i+')',sel===i,'row')).join('')}
 if(!ids.length)return {pre,list:'<p>No matches in this view.</p>'+btn('Show all spells','mode=1;search6(&quot;&quot;)'),detail:'',foot}
 let j=sel,l=level6(j),ready=prepared6.includes(j),has=!l||ready
 detail='<div class="vista"></div><div class="cap">'+(l?'Level '+l+' · '+(ready?'Prepared':'In book'):'Cantrip')+' · '+timing6(j)+'</div><h2>'+spells[j]+'</h2><p>'+effects[j]+'</p>'+(focus6(j)?'<p class="aqua">Concentration'+(mark6===j?' · Active':'')+'</p>':'')+'<div class="stack">'+(has?btn('Draft action','draftSpell6('+j+')',false,'primary'):'')+(l?(ready?(slots6[l]?btn('Record cast · 1 slot','cast6('+j+')'):'<small>No level '+l+' slots remaining</small>'):'')+(ready||prepared6.length<9?btn(ready?'Unprepare':'Prepare','prepare6('+j+')',false,'quiet6'):'<small>Unprepare a spell to make room.</small>'):btn('Record cantrip','cast6('+j+')'))+pin6('2.'+j+'.1')+'</div>'
 return {pre,list,detail,foot}
}
function prepare6(j){if(prepared6.includes(j))prepared6=prepared6.filter(k=>k!==j);else if(prepared6.length<9)prepared6.push(j);render(true)}
function cast6(j){
 let l=level6(j);if(l&&(!prepared6.includes(j)||!slots6[l]))return
 panel4(spells[j],'<p>'+effects[j]+'</p>'+(l?'<div class="formula6"><b>'+slots6[l]+' → '+(slots6[l]-1)+'</b>Level '+l+' slots</div>':'<p>At will · No slot cost</p>')+(focus6(j)?'<p>'+(mark6>=0?'Replaces concentration on '+spells[mark6]:'Begins concentration')+'</p>':'')+'<p class="sm">Practice only. Records the cast locally without resolving effects.</p>'+mainBtn('Confirm cast','commit6('+j+')')+btn('Cancel','drawer.close()'))
}
function commit6(j){let l=level6(j);drawer.close();if(l&&!slots6[l])return;change6('Alden',spells[j]+(l?' · Level '+l+' · '+(slots6[l]-1)+' / '+max6[l]+' slots':' · Cantrip')+(focus6(j)?' · Concentrating':''),()=>{if(l)slots6[l]--;if(focus6(j))mark6=j})}
function end6(){if(mark6>=0)change6('Alden','Ended concentration on '+spells[mark6],()=>mark6=-1)}
function draftSpell6(j){D.close();draft6=2;$('say').value='I cast '+spells[j]+' ';speaker6();$('say').focus()}
function speaker6(){if(!$('say').value)draft6=3;$('say').form.querySelector('button').textContent=draft6===2?'Alden ↵':'Send ↵'}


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

function move6(n,d){let k=pins6.splice(n,1)[0];if(d)pins6.splice(n+d,0,k);p.fav6=pins6;save();sync6();manage6()}
