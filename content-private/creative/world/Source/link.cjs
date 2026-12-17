// Build from the original Hearth 10d and Glass 06 private studies.
const fs=require('node:fs'),path=require('node:path'),{migrate}=require('./meshes.cjs');
const read=f=>fs.readFileSync(path.join(__dirname,f),'utf8').trimEnd();
function transform(input,surface,glass){
 let s=input.replaceAll('\r\n','\n');
 function edit(key,rep){
  if(s.split(key).length!==2)throw Error('Unexpected source '+key.slice(0,65)+' x'+(s.split(key).length-1));
  s=s.replace(key,()=>rep);
 }
 function span(a,b,rep){
  const i=s.indexOf(a),j=s.indexOf(b,i+1);
  if(i<0||j<0)throw Error('Missing '+a+' / '+b);
  s=s.slice(0,i)+rep+s.slice(j);
 }
 span(' window.changeMap=function changeMap',' function chooseSeat(i)',[
  ' window.changeMap=function changeMap(crossing){',
  '  if(vr)return;',
  '  if(document.pointerLockElement)document.exitPointerLock();',
  '  keys.clear();drag=null;route=[];',
  surface?'  const camera=walking?null:{x:cx,z:cz,yaw,tilt,zoom};':
  '  const keepCamera=crossing===surfaceCamera?.crossing?surfaceCamera:null;',
  surface?"  host.visit('Inn',{seated,seatIndex,diceShown,withGM,seatRise,seatLift,walking,hide,crossing,camera:camera&&{...camera,crossing}});":
  "  host.visit('Village',{seated,seatIndex,diceShown,withGM,seatRise,seatLift,walking,hide,crossing,keepCamera});",
  ' };',
  surface?" $('visitHall').onclick=toInn;":" $('visitHall').onclick=()=>window.changeMap('inn');",
  ''].join('\n'));
 span("  if(data.throughDoor&&studyKind==='Inn'){","  size();place();cv.focus();",surface?"  returnToVillage(data);\n":"  arriveBelow(data);\n");
 if(glass)edit("else if(cmd==='map')$('visitHall').click();","else if(cmd==='map')$('visitHall').click();\n else if(cmd==='transfer')window.changeMap('travel');");
 if(surface){
  edit('title="Switch rehearsal maps">Go to inn','title="Jump to the common room or see the village">Go to inn');
  edit('<button data-go="8">West crossing<b>9</b></button>','<button data-go="8">West crossing<b>9</b></button><button data-go="9">Rear yard</button><button id="cellarTest">Cellar preview</button>');
  edit('Choose Explore inn inside to reach the Ratcatcher rooms.','Behind the bar, lift the hatch and use it again to descend. Climb the stairs to come back. The rear yard leads to the culvert.');
  edit(" $('done').onclick=()=>$('places').close();"," $('done').onclick=()=>$('places').close();\n $('cellarTest').onclick=()=>{$('places').close();window.changeMap('restart')};");
  edit("Glass:3,Fire:4","Hatch:2,Window0:3,Window1:3,Drain:10,DrainStone:10,Fire:4");
  edit(" ['West crossing',-31,13.65,-.024,-.112,.42]"," ['West crossing',-31,13.65,-.024,-.112,.42],\n ['Rear yard',-3.81,IZ-5.54,0,-.527,1.14]");
  edit('if(reset){walking=false;open=night=false;','if(reset){resetInn();moveInn(0);walking=false;open=night=false;');
  span('function localAction(){','function label(){',read('surface.js')+'\n');
  span(glass?'function useAction(){if(localAction())host.logUse':'function useAction(){\n if(localAction()===','function timeSwitch(){','');
  if(glass){
   edit(" if(!what)return;"," if(!what)return;\n host.logUse(localAction());");
   edit(" const outside=player.z>DZ;"," const actor=pieces.Scout09;\n if(actor?.visible&&ray.intersectObject(actor,false).length){keys.clear();drag=null;host.hot4('KeyC');return true}\n const outside=player.z>DZ;");
  }
  edit('const [y,w]=river(x);\n let where=',"const [y,w]=river(x);\n const roomButton=inside(player.x,player.z)?(!walking&&zoom<villageFloor*1.235?'Inn view':'Village view'):'Go to inn';\n if($('visitHall').textContent!==roomButton)$('visitHall').textContent=roomButton;\n let where=");
  edit(" (inside(x,z)||(Math.abs(x)<1.43"," (Math.abs(x+3.81)<3.15&&z-IZ< -4.7&&z-IZ> -8.9)?'Rear yard':\n (inside(x,z)||(Math.abs(x)<1.43");
  edit("function mechanical(dt){","function mechanical(dt){\n moveInn(dt);");
  edit(" if(Math.abs(x)<6.578&&Math.abs(z-IZ)<5.056){",[
  " const rel=z-IZ;",
  " if(hatch&&overHatch(x,rel))return false;",
  " if(slab>.01&&rel< -5.19&&rel> -7.18&&x< -4.10&&x> -5.03)return false;",
  " if(Math.abs(x)<6.578&&Math.abs(rel)<5.056){"].join('\n'));
  if(glass)edit('extra:{night,open,preview}',"extra:{night,open,preview,indoors:inside(player.x,player.z),viewButton:$('visitHall').textContent}");
 }else{
  edit('title="Switch rehearsal maps">Village','title="Jump to the common room">Go to inn');
  edit('function jump(target){',read('stairs.js')+'\nfunction jump(target){');
  span(" if(target==='reset'||target==='begin'){"," if(target==='cellar')",[
   " if(target==='begin'){storyStart();lower=false;arrive(0,1.31,0,1.09,false);return}",
   " if(target==='reset'){storyStart();window.changeMap('reset');return}",
   " if(target==='inn'||target==='yard'){window.changeMap(target);return}",''].join('\n'));
  span(" if(target==='inn'||target==='yard'){\n  upstairs=true;"," upstairs=false;cutaway=false;\n if(target==='gallery')",'');
  span('function siteAction(x,z){',' if(lower&&Math.abs(x)<1.081', 'function siteAction(x,z){\n');
  span(' if(upstairs){\n  if(action===','  const useOffice=x<WX-5,px=',[
   " if(action==='Climb stairs'){window.changeMap('stairs');return}",
   " if(action==='Return to yard'){window.changeMap('culvert');return}",' {',''].join('\n'));
  span(' frontAngle=rate(frontAngle',' quietTime+=dt;', '');
  span('function innFloor(x,z){','function northFloor(x,z){','');
  edit(' if(upstairs)return innFloor(x,z);\n','');
  span(' if(upstairs){\n  // Approach',' const objs=doors.map','');
  span('  if(upstairs&&qHatch(p.x,p.z-IZ)){','  if(Math.hypot(player.x-p.x,player.z-p.z)>.28)','');
  edit("['H book',WX+2.262,1.246,-VY+3.236],['K fire',-5.21,.94,IZ-.762],['K bar',3.121,1.4,IZ-.491],['K dining',-.357,1.16,IZ-1.298]","['H book',WX+2.262,1.246,-VY+3.236]");
 }
 return s;
}
function build(file,glass){
 const s=fs.readFileSync(file,'utf8'),a=s.indexOf('const docs=')+11,b=s.indexOf(';const panes=',a),d=JSON.parse(s.slice(a,b));
 migrate(d);
 for(const k of ['Village','Inn'])d[k]=transform(d[k],k==='Village',glass);
 let host=s.slice(0,a)+'@@ROOMS@@'+s.slice(b);
 host=host.replace(/(<title>[^<]*)10d/,'$111');
 if(glass){
  host=host.replace("['Inn','inn','The Copper Hen'],['Inn','yard','Rear yard']","['Village','4','The Copper Hen'],['Village','9','Rear yard']")
    .replace("if(here.kind!==k){active4().cmd('map')}","if(here.kind!==k){active4().cmd('transfer')}")
    .replace("const a=here.act,inn=here.kind=='Inn'","const a=here.act,inn=here.kind=='Inn',jumpText=inn?'Go to inn':here.extra.viewButton")
    .replace("btn(inn?'Village':'Go to inn',","btn(jumpText,")
    .replace("btn(inn?'Village':'Enter inn',","btn(jumpText,")
    .replace("if(prev?.kind!==s.kind)add('Story','Game Master',s.kind==='Village'?'The river winds past the watermill. Across the bridge, lanterns mark the Copper Hen.':'The Copper Hen smells of woodsmoke. Behind the bar, a hatch leads below the inn.')",[
     "if(!prev&&s.kind==='Village')add('Story','Game Master','The river winds past the watermill. Across the bridge, lanterns mark the Copper Hen.')",
     " if(s.kind==='Village'&&s.extra.indoors&&!prev?.extra?.indoors)add('Story','Game Master','The Copper Hen smells of woodsmoke. Behind the bar, a hatch leads below the inn.')",
     " if(s.kind==='Inn'&&prev?.kind!==s.kind)add('Story','Table','Beneath the Copper Hen · '+s.location)"].join('\n'));
 }
 const html=host.replace('@@ROOMS@@',()=>JSON.stringify(d).replace(/</g,'\\u003c'));
 const out=glass?'BTB-Glass-06-Hearth-11.html':'BTB-Hearth-11.html';
 fs.writeFileSync(out,html);console.log(out,Buffer.byteLength(html),html.match(/<title>[^<]+/)[0]);
}
process.argv.slice(2).forEach((p,i)=>build(p,!!i));
