const fs=require('fs'),{chromium}=require('playwright'),{pathToFileURL}=require('url'),assert=require('assert/strict');
(async()=>{
const b=await chromium.launch({channel:'chrome',headless:true,args:['--enable-unsafe-swiftshader']});
try{
const glass=!!process.argv.includes('glass'),name=glass?'BTB-Glass-06-Hearth-11':'BTB-Hearth-11',src=fs.readFileSync(name+'.html','utf8'),i=src.indexOf('const docs=')+11,j=src.indexOf(';const panes=',i),pages=JSON.parse(src.slice(i,j));
for(const k of ['Village','Inn']){
 pages[k]=pages[k].replace('function grabLandmark(x,y){',[
 'window.probe={state:()=>({x:player.x,z:player.z,act:localAction(),walking,seated,loc:$("room").textContent,route:route.length,zoom,tilt,'+(k==='Village'?'open,gate,hatch,lid,slab,drain,win,night,roof:pieces.Roof.visible,indoors:inside(player.x,player.z)':'gallery,lower,workshop')+'}),',
 'look:(a,p)=>{look=a;pitch=p;place()},',
 'spawn:(x,z,a,p)=>{route=[];player.set(x,0,z);look=a;pitch=p;cx=x;cz=z;sync();place()},',
 'legal:(x,z)=>valid(x,z),plan:(x,z)=>plan(x,z),',
 'step:(x,z)=>advance(x,z),act:()=>useAction(),',
 'project:(x,y,z)=>{const p=map.localToWorld(new T.Vector3(x,y,z)).project(camera);return [innerWidth*(1+p.x)*.5,innerHeight*(1-p.y)*.5]},',
 'skip:()=>{for(let i=0;i<550&&route.length;i++)tick(.04)},',
 k==='Village'?'stop:n=>go(n),at:(x,q)=>{cx=x;cz=IZ+q;place()},':'jump:s=>jump(s),',
 '};function grabLandmark(x,y){'].join('\n'));
}
const file=process.cwd()+'/probe-'+(glass?'ui':'art')+'.html';
fs.writeFileSync(file,src.slice(0,i)+JSON.stringify(pages).replace(/</g,'\\u003c')+src.slice(j));
const p=await b.newPage({viewport:{width:glass?1620:1380,height:854}}),errors=[];
p.on('pageerror',e=>{errors.push(e.message);console.log(e.stack?.slice(0,350))});
p.on('console',m=>{if(m.type()==='error')console.log(m.text().slice(0,310))});
p.setDefaultTimeout(14000);
await p.context().setOffline(true);await p.goto(pathToFileURL(file).href);
const frame=()=>p.frameLocator('iframe:visible'),cv=()=>frame().locator('#world'),probe=(n,...args)=>cv().evaluate((_,[n,args])=>window.probe[n](...args),[n,args]),state=()=>probe('state'),ui=s=>cv().evaluate((_,cmd)=>window.glass.cmd(cmd),s),key=async s=>{await cv().focus();await p.keyboard.press(s)};
const wait=ms=>p.waitForTimeout(ms);
const ready=async k=>{await p.waitForSelector('iframe[title='+k+']:visible');await frame().locator('#load').waitFor({state:'hidden'});await cv().focus();await wait(300)};
async function shot(n){await wait(420);console.log(n,JSON.stringify(await state()));await p.screenshot({path:(glass?'g-':'')+n+'.png'})}
const expect=async a=>assert.equal((await state()).act,a);
const click=async(x,y,z)=>{const r=await cv().boundingBox(),[px,py]=await probe('project',x,y,z);await p.mouse.click(r.x+px,r.y+py);await wait(220)};
const IZ=-10.68;
await ready('Village');
if(glass)await ui('map');else await frame().locator('#visitHall').click();
await shot('common');assert.ok((await state()).indoors);assert.equal(await p.locator('iframe').count(),1);
await key('f');await probe('spawn',0,IZ+2.88,Math.PI,-.088);await expect('Open door');
await key('e');await wait(1000);await shot('street');
await probe('spawn',5.14,IZ-2.51,0,-.893);await expect('Open hatch');await shot('trap');
await key('e');await wait(1010);await shot('steps');await expect('Descend');await key('e');
await ready('Inn');await shot('cellar');await expect('Climb stairs');assert.ok((await state()).walking);
await key('e');await ready('Village');await shot('behind');assert.ok((await state()).hatch&&(await state()).open);
await probe('stop',9);await shot('culvert');await expect('Move slab');await key('e');await wait(1220);await shot('slab');await expect('Enter drain');await key('e');
await ready('Inn');await shot('underground');await expect('Return to yard');await key('e');await ready('Village');await shot('yard');await expect('Enter drain');
await key('f');await key(glass?'v':'t');await probe('stop',4);await shot('over');
await click(5.23,.05,IZ-3.68);console.log('click stair',await state());await probe('skip');await wait(220);console.log('route end',await state());
assert.deepEqual(errors,[]);console.log('PASS',name);
}finally{await b.close()}
})().catch(e=>{console.log(e.message.slice(0,420),e.stack.slice(0,250));process.exitCode=1})
