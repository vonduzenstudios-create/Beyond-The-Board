// Exercise the actual pages via their public controls, without instrumenting the scene.
const {chromium}=require('playwright'),{pathToFileURL}=require('url'),assert=require('assert/strict');
(async()=>{
const b=await chromium.launch({channel:'chrome',headless:true,args:['--enable-unsafe-swiftshader']});
try{
for(const glass of [false,true]){
 const name=glass?'BTB-Glass-06-Hearth-11':'BTB-Hearth-11';
 const p=await b.newPage({viewport:{width:1550,height:935}});
 const errors=[],requests=[];
 p.on('pageerror',e=>{errors.push(e.message);console.log(e.stack.slice(0,320))});
 p.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,310))});
 p.on('request',req=>{if(/^https?:/.test(req.url()))requests.push(req.url())});
 await p.context().setOffline(true);p.setDefaultTimeout(13000);
 await p.goto(pathToFileURL(process.cwd()+'/'+name+'.html').href);
 const f=()=>p.frameLocator('iframe:visible'),cv=()=>f().locator('#world'),key=async k=>{await cv().focus();await p.keyboard.press(k)},wait=ms=>p.waitForTimeout(ms);
 const ready=async name=>{await p.waitForSelector('iframe[title='+name+']:visible');await f().locator('#load').waitFor({state:'hidden'});await cv().focus();await wait(380)};
 const title=()=>f().locator('#room').textContent(),act=()=>f().locator('#actlabel').textContent();
 const walkAcross=async (k,inside)=>{
  await cv().focus();await p.keyboard.down(k);
  const start=Date.now();
  try{while((await f().locator('#roof').isDisabled())!==inside){
   if(Date.now()-start>8200)throw Error('Door crossing timed out');
   await wait(110)
  }}finally{await p.keyboard.up(k)}
  await wait(220)
 };
 const travel=async (n,loc)=>{await key('m');await p.locator('#drawer4 .routes').getByRole('button',{name:n,exact:true}).click();await ready(loc)};
 await ready('Village');const original=p.frames().find(f=>f.parentFrame());
 await key('4');await wait(310);await key('f');await wait(340);
 assert.equal(await act(),'Open door');await key('e');await wait(1600);
 await walkAcross('w',true);
 console.log(name,'across door',await title(),await act());
 assert.equal(await title(),'The Copper Hen');assert.equal(await p.locator('iframe').count(),1);
 await key('f');await wait(290);
 assert.equal(await f().locator('#roof').isDisabled(),true,'must be inside');
 await key('f');await walkAcross('s',false);await key('f');await wait(300);
 assert.equal(await f().locator('#roof').isDisabled(),false,'must be back outside');
 assert.ok(!original.isDetached());assert.equal(await p.locator('iframe').count(),1);
 console.log(name,'PASS same map in and out via walking controls, automatic roof');
 if(glass){
  for(const [n,map] of [['The Copper Hen','Village'],['Rear yard','Village'],['Cask Cellar','Inn'],['Workshop','Inn'],['Village square','Village'],['The Copper Hen','Village']]){
   await travel(n,map);const result=await title();console.log('Travel',n,result);assert.equal(result,n);
   if(n==='Rear yard')assert.equal(await p.locator('iframe').count(),1);
  }
  await key('c');await p.locator('#sheet').waitFor({state:'visible'});await p.keyboard.press('Escape');
 }else{
  await key('5');await wait(250);assert.equal(await title(),'The Copper Hen');
  await key('m');await f().locator('#cellarTest').click();await ready('Inn');assert.equal(await title(),'Cask Cellar');
  await key('5');await wait(380);assert.equal(await title(),'Workshop');
  await key('9');await ready('Village');assert.equal(await title(),'The Copper Hen');
 }
 assert.ok(!original.isDetached());assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);
 console.log('PASS',name,'offline controls, travel and return to original village');
 await p.close();
}
}finally{await b.close()}
})().catch(e=>{console.log(e.message.slice(0,500),e.stack.slice(0,340));process.exitCode=1})
