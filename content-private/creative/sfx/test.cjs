const fs=require('fs'),{chromium}=require('playwright')
;(async()=>{const browser=await chromium.launch({channel:'chrome',headless:true})
try{let p=await browser.newPage({viewport:{width:1300,height:950}});p.on('pageerror',e=>console.log('ERROR',e.message))
await p.goto(require('url').pathToFileURL(process.cwd()+'/BTB-Sound-Lab-01.html').href)
await p.click('#twenty');await p.waitForTimeout(1420);console.log(await p.textContent('#tip'))
await p.click('#ui');await p.click('#scene');await p.click('#bed');await p.click('#replay');await p.click('#stop')
await p.screenshot({path:'test.jpg'})
await p.setViewportSize({width:375,height:810});console.log(await p.evaluate(()=>document.body.scrollWidth))
let stats=[]
for(let i=0;i<28;i++){
let files=await p.evaluate(i=>Array.from({length:variants[i]},(_,j)=>{
let {pcm}=render(i,j+1);let peak=0,sum=0;for(let a of pcm){peak=Math.max(peak,Math.abs(a));sum+=a*a}
let s='',b=wav(pcm);for(let k=0;k<b.length;k+=8192)s+=String.fromCharCode(...b.subarray(k,k+8192))
return [names[i].replaceAll(' ','-')+'-0'+(j+1)+'.wav',btoa(s),peak,Math.sqrt(sum/pcm.length)]
}),i)
for(let [file,s,peak,rms] of files){let dir=i<13?'SFX-01':'SFX-02';fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(dir+'/'+file,Buffer.from(s,'base64'));stats.push([peak,rms])}}
console.log(stats.length,Math.min(...stats.map(x=>x[1])),Math.max(...stats.map(x=>x[0])))
}finally{await browser.close()}})()
