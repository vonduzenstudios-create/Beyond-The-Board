const {chromium}=require('playwright'),assert=require('node:assert/strict');
(async()=>{
const b=await chromium.launch({channel:'chrome',headless:true,args:['--enable-unsafe-swiftshader','--autoplay-policy=user-gesture-required']});
try{
const page=await b.newPage({viewport:{width:1500,height:900}});
await page.context().setOffline(true);
page.on('pageerror',e=>console.log(e.message));page.on('console',m=>{if(m.text().includes('[music]'))console.log(m.text())});
await page.addInitScript(()=>{
window.notes=[];const connect=AudioNode.prototype.connect;AudioNode.prototype.connect=function(...args){if(args[0] instanceof AudioDestinationNode)window.duckGain=this.gain;return connect.apply(this,args)};
const start=AudioBufferSourceNode.prototype.start;
AudioBufferSourceNode.prototype.start=function(...args){window.notes.push([this.buffer.duration,this.loop,args[1],this.context.state]);return start.apply(this,args)}
});
await page.goto(require('url').pathToFileURL(__dirname+'/BTB-Music-02.html').href);
await page.waitForFunction(()=>typeof here!=='undefined'&&here);
await page.locator('body > details summary').click();
async function check(n,d){
await page.waitForFunction(n=>notes.length>=n,n,{timeout:11000});
let result=await page.evaluate(()=>[notes.at(-1),document.querySelector('body > details summary').textContent,here.location]);
console.log(result);assert(Math.abs(result[0][0]-d)<.2 && result[0][1]);
}
await check(1,57.73);await page.locator('#readGM').uncheck();
await page.evaluate(()=>visit4(8));await check(2,49.95);
await page.evaluate(()=>visit4(10));await check(3,132.75);
await page.locator('#trial').click();await check(4,113.94);
await page.waitForTimeout(800);await page.locator('#trial').click();await check(5,132.75);
await page.locator('body > details button').first().click();assert.equal(await page.evaluate(()=>localStorage.getItem('btb.music.v1')),'35/off');
await page.locator('body > details button').first().click();
await page.evaluate(()=>{for(let i=0;i<6;i++){score.setCombat(true);score.setCombat(false)}});
await page.waitForTimeout(1100);
assert.equal(await page.evaluate(()=>notes.length),5);
assert(await page.evaluate(()=>notes[4][2]>0));
await page.evaluate(()=>{combat();visit4(2)});
await check(6,113.94);
await page.waitForFunction(()=>here.kind==='Village' && !here.extra.indoors && stageReady);await page.evaluate(()=>combat());await check(7,57.73);
await page.locator('#battlePick').selectOption('hope');await check(8,69.82);
await page.locator('#battlePick').selectOption('combat');await check(9,113.94);
await page.evaluate(()=>{score.setSpeaking(true,'npc');score.setSpeaking(true,'gm');score.setSpeaking(false,'npc')});
await page.waitForTimeout(450);
const gain=()=>page.evaluate(()=>window.duckGain.value);
assert(Math.abs(await gain()-.316)<.01);
await page.evaluate(()=>score.setSpeaking(false,'gm'));
await page.waitForTimeout(130);assert(await gain()<.33);
await page.evaluate(()=>score.setSpeaking(true,'gm'));
await page.waitForTimeout(350);assert(await gain()<.33);
await page.evaluate(()=>score.setSpeaking(false,'gm'));
await page.waitForTimeout(1400);assert(await gain()>.98);
await page.locator('#voiceDemo').click();
await page.waitForTimeout(500);
console.log('voice',await page.locator('#voiceStatus').textContent(),await gain());
await page.evaluate(()=>stopVoice());
await page.waitForTimeout(1500);
await page.locator('#takeFile').setInputFiles(__dirname+'/hope.mp3');
await page.waitForFunction(()=>document.getElementById('voiceTake').currentTime>.3);
assert(await gain()<.33);
await page.evaluate(()=>musicTake.pause());
await page.waitForTimeout(1500);assert(await gain()>.98);
await page.evaluate(()=>musicTake.play());
await page.waitForTimeout(350);assert(await gain()<.33);
await page.evaluate(()=>musicTake.currentTime=musicTake.duration-.25);
await page.waitForFunction(()=>musicTake.ended);
await page.waitForTimeout(1600);assert(await gain()>.98);
console.log('media playback duck, pause, resume and end passed');
}finally{await b.close()}
})();




