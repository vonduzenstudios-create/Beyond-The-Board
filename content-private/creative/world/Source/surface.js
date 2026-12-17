// Above ground, the inn, yard, square and river all use the same map coordinates.
let hatch=false,lid=0,drain=false,slab=0,shutters=[false,false],win=[0,0];
const overHatch=(x,q)=>x>4.418&&q< -2.839&&x<6.23&&q> -4.58;
function resetInn(){
 hatch=drain=false;lid=slab=0;shutters.fill(false);win.fill(0);
}
function moveInn(dt){
 const eased=t=>t*t*(3-2*t);
 lid=clamp(lid+dt*(hatch?1.651:-1.651),0,1);
 slab=clamp(slab+dt*(drain?1.119:-1.119),0,1);
 spin(pieces.Hatch,5.273,IZ-4.408,.045,'x',-1.517*eased(lid));
 // The stone cover opens on the left, leaving the center line clear.
 spin(pieces.Drain,-4.563,IZ-7.133,0,'y',-eased(slab)*1.55);
 for(let i=0;i<2;i++){
  win[i]=clamp(win[i]+dt*(shutters[i]?1.65:-1.65),0,1);
  const sign=i*2-1;
  spin(pieces['Window'+i],sign*4.443,IZ+4.535,0,'y',sign*eased(win[i])*1.562);
 }
}
function surfaceTarget(x,z){
 const q=z-IZ;
 if(x>4.025&&q< -1.98&&q> -4.22&&Math.hypot(x-5.273,q+3.703)<1.79)return 'hatch';
 if(Math.abs(x+3.81)<1.23&&q< -5.04&&q> -6.71)return 'drain';
 if(Math.abs(x)<1.43&&Math.abs(z-DZ)<2.144)return 'street';
 if(Math.abs(Math.abs(x)-3.81)<1.19&&q>3.01&&q<6.8)return x<0?'west':'east';
 return '';
}
function localAction(){
 switch(surfaceTarget(player.x,player.z)){
 case 'hatch':return hatch?'Descend':'Open hatch';
 case 'drain':return drain?'Enter drain':'Move slab';
 case 'street':return open?'Close door':'Open door';
 case 'west':case 'east':return shutters[+(player.x>0)]?'Climb through window':'Open window';
 default:return '';
 }
}
function toInn(){
 if(inside(player.x,player.z)){
  if(!walking&&zoom<villageFloor*1.235){cx=0;cz=IZ+.65;yaw=0;zoom=.831;place();label()}else overview();
 }else go(4);
}
function returnToVillage(data){
 const via=data.crossing;
 if(via==='reset'){resetInn();open=night=false;gate=lit.eve.value=0}
 walking=!!data.walking;
 if(via==='travel'){clearMove();sync();return}
 if(via==='inn'||via==='reset'){go(4);return}
 if(via==='yard'){go(9);return}
 clearMove();preview=false;
 const yard=via==='culvert';
 if(yard){drain=true;slab=1}else{hatch=true;lid=1}
 player.set(yard?-3.81:5.161,0,IZ+(yard?-5.54:-2.567));
 look=Math.PI;pitch=-.18;
 if(!data.keepCamera){
  cx=yard?-3.81:0;cz=IZ+(yard?-5.44:0);zoom=yard?1.14:.86;yaw=0
 }else{cx=data.keepCamera.x;cz=data.keepCamera.z;zoom=data.keepCamera.zoom;yaw=data.keepCamera.yaw;tilt=data.keepCamera.tilt}
 moveInn(0);sync();place();
 notify(yard?'Behind the Copper Hen':'Behind the bar');
}
function useAction(){
 const what=surfaceTarget(player.x,player.z);
 if(!what)return;
 route=[];
 if(what==='hatch'){
  if(overHatch(player.x,player.z-IZ)){notify('Step off the hatch to lift it');return}
  if(!hatch){hatch=true;label();return}
  if(lid>=.97)window.changeMap('stairs');
  return;
 }
 if(what==='drain'){
  if(!drain){
   if(player.x< -4.08&&player.z-IZ< -5.12){notify('Stand in front of the arch to move the slab');return}
   drain=true;label();return
  }
  if(slab>=.97)window.changeMap('culvert');
  return;
 }
 if(what==='west'||what==='east'){
  const i=+(what==='east');
  if(!shutters[i]){shutters[i]=true;label();return}
  if(win[i]<.97)return;
  const out=inside(player.x,player.z),x=(i?1:-1)*3.635,z=IZ+(out?6.10:3.62);
  if(!valid(x,z)){notify('The landing is blocked');return}
  player.set(x,0,z);look=out?PI:0;pitch=-.17;preview=false;sync();place();return;
 }
 const d=(DZ-player.z)*side;
 if(open&&Math.abs(player.x)<1.023&&d>-.519&&d<1.841){notify('Step clear to close the door');return}
 if(!open&&!gate)side=player.z>=DZ?1:-1;
 open=!open;label()
}
function tablePick(x,y){
 mouse.set(x/innerWidth*2-1,1-y/innerHeight*2);ray.setFromCamera(mouse,camera);
 const outside=player.z>DZ;
 const targets={Door:['street',.11,outside?5.96:3.3],
  Window0:['west',-3.635,outside?6.10:3.62],Window1:['east',3.635,outside?6.10:3.62],
  Drain:['drain',-3.81,-5.54],DrainStone:['drain',-3.81,-5.54]};
 if(!pieces.Roof.visible)targets.Hatch=['hatch',5.134,-2.534];
 let hit=ray.intersectObjects(Object.keys(targets).map(k=>pieces[k]),false)[0];
 let target=hit&&targets[hit.object.name];
 if(!pieces.Roof.visible&&!target){
  const p=map.worldToLocal(xy(x,y));
  if(overHatch(p.x,p.z-IZ))target=targets.Hatch;
 }
 if(!target)return false;
 const [what,px,q]=target;
 if(what===surfaceTarget(player.x,player.z)&&!(what==='hatch'&&overHatch(player.x,player.z-IZ)))useAction();
 else plan(px,IZ+q);
 return true
}
