const {chromium}=require('playwright')
const {pathToFileURL}=require('node:url')
;(async()=>{
const b=await chromium.launch({channel:'chrome',headless:true})
try{
const page=await b.newPage()
await page.goto(pathToFileURL(process.cwd()+'/BTB-Sound-Lab-01.html').href)
await page.addScriptTag({path:'SFX-audit.js'})
await page.click('#roll')
console.log(await page.evaluate(async()=>{
const wait=ms=>new Promise(r=>setTimeout(r,ms)),check=(v,m)=>{if(!v)throw Error(m)}
let starts=0,stops=0
const orig=send
send=(...a)=>{starts++;let s=orig(...a),stop=s.stop.bind(s);s.stop=()=>{stops++;stop()};return s}
speech=true;mix();await wait(300)
const gain=fx.gain.value
check(Math.abs(gain-.72)<.003,'duck')
audition(29,7);const same=last
$('replay').click()
check(last===same&&playing.size===1&&starts===2,'intentional replay')
const s=stops;audition(17)
check(stops===s+1,'baseline UI interrupts throw')
halt();starts=stops=0
const gate=createSfxAudit(e=>send(render(e.kind==='throw'?29:17).pcm))
const d={id:'r1',kind:'throw',live:true,visible:true,virtual:true,playback:true,ms:0}
const ui={id:'u1',kind:'sheet',live:true,visible:true,opened:true,ms:300}
check(!gate.accept({...d,playback:false})&&gate.accept(d)&&!gate.accept(d),'duplicate')
await wait(320)
check(gate.accept(ui)&&!gate.accept(ui)&&!gate.accept({...ui,id:'u2',ms:390}),'open')
check(!gate.accept({...d,id:'r2',replayed:true})&&!gate.accept({...d,id:'r3',visible:false})&&!gate.accept({...d,id:'r4',virtual:false})&&!gate.accept({...d,id:'r5',playback:false}),'excluded')
check(starts===2&&stops===0&&playing.size===2,'overlap')
gate.stopAll();await wait(100)
check(!playing.size&&stops===2&&!gate.accept(d)&&!gate.accept({...ui,id:'u2',ms:800}),'stop')
speech=false;mix();await wait(850);check(fx.gain.value>.998,'restore')
const peak=a=>a.reduce((p,x)=>Math.max(p,Math.abs(x)),0)
const db=x=>(20*Math.log10(x)).toFixed(2)
let roll=render(30),pair=render(29),sheet=render(17),mx=0
for(let i=0;i<sheet.pcm.length;i++)mx=Math.max(mx,Math.abs(sheet.pcm[i]+(pair.pcm[i+14400]||0)))
return {starts,stops,gain,restore:fx.gain.value,times:roll.hits.map(t=>Math.round(t*1000)),roll:db(peak(roll.pcm)),sheet:db(peak(sheet.pcm)),pair:db(peak(pair.pcm)),pairUnderSpeechAt65:db(peak(pair.pcm)*gain*.65),pairPlusSheetUnderSpeechAt65:db(mx*gain*.65)}
}))
}finally{await b.close()}
})()
