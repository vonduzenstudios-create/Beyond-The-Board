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
await key('4');await key('f');await wait(430);
await probe('spawn',-8.1,IZ-9.27,2.05,-.19);await shot('back');
await probe('spawn',-7.03,IZ-5.78,1.25,-.11);await shot('side');
for(const side of [-1,1]){
 await probe('spawn',side*3.635,IZ+3.62,Math.PI,-.097);await expect('Open window');
 await key('e');await wait(1600);await expect('Climb through window');await shot('window'+side);
 await key('e');await wait(240);assert.equal((await state()).indoors,false);await expect('Climb through window');
 const outside=await state();assert.ok(await probe('legal',outside.x,outside.z));
 await key('e');await wait(220);assert.equal((await state()).indoors,true);
}
await key('f');await key(glass?'v':'t');await probe('stop',3);await wait(410);
await key('Space');await wait(1650);await probe('plan',0,IZ+3.47);await probe('skip');await wait(250);
assert.equal((await state()).indoors,true);
assert.equal((await state()).roof,false);assert.equal(await p.locator('iframe').count(),1);
await click(5.28,.13,IZ-3.64);await probe('skip');await wait(240);await expect('Open hatch');
await click(5.28,.13,IZ-3.64);await wait(1710);await expect('Descend');
assert.equal(await probe('legal',5.27,IZ-3.67),false);
await click(5.28,0,IZ-3.64);await ready('Inn');await expect('Climb stairs');
assert.equal((await state()).walking,false);assert.equal((await state()).seated,false);
await key('Space');await ready('Village');await expect('Descend');
assert.ok((await state()).open);await probe('plan',0,IZ+6.03);await probe('skip');assert.equal((await state()).indoors,false);
await probe('plan',-3.81,IZ-5.54);await probe('skip');await wait(300);await expect('Move slab');
console.log('PASS',name,'both windows, door, hatch, cellar round trip and access to rear yard');
assert.deepEqual(errors,[]);

}finally{await b.close()}
})().catch(e=>{console.log(e.message.slice(0,420),e.stack.slice(0,250));process.exitCode=1})
