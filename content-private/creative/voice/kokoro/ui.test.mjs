import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {test} from 'node:test';
const code=readFileSync(new URL('index.html',import.meta.url),'utf8').split('<script type="module">')[1].split('</script>')[0];
test('scene sequence, provider switch and stop',async()=>{
 const elements={}, takes=[],settings=new Map();
 class Element { pause(){}
  replaceChildren(...kids){this.children=kids;this.value=kids[0]?.value}
  append(...items){(this.children??=[]).push(...items)} setAttribute(){} prepend(item){takes.push(item)}
 }
 const document={getElementById:id=>elements[id]??=new Element(),createElement:()=>new Element()};
 const ctx=vm.createContext({document,window:{},localStorage:{getItem:k=>settings.get(k),setItem:(k,v)=>settings.set(k,v)},
 Option:class{constructor(t,v){this.value=v}},location:{hostname:''},AbortController,performance,URL,setTimeout,clearTimeout,
 SpeechSynthesisUtterance:class{},speechSynthesis:{getVoices:()=>[],addEventListener(){},speak(u){u.onstart();u.onend()},cancel(){}}});
 ctx.window=ctx;
 vm.runInContext(code,ctx);
 const {tabs,all,stop,gm,line,script,play}=elements;
 assert.equal(gm.children.length,5);
 tabs.children[2].onclick();assert.equal(play.disabled,true);
 tabs.children[1].onclick();await all.onclick();assert.equal(takes.length,4);
 line.value=2;line.onchange();assert.match(script.value,/ghost/);
  tabs.children[0].onclick();
 vm.runInContext("model=Promise.resolve({generate:async()=>({audio:new Float32Array(24000),toBlob:()=>demo})})",ctx);
 ctx.demo=new Blob(['demo']);
 elements.replay.play=async()=>{throw Error('autoplay blocked')};
 await play.onclick();assert.equal(elements.replay.hidden,false);assert.match(elements.state.textContent,/autoplay blocked/);
 elements.replay.play=async()=>{elements.replay.onplaying();elements.replay.onended()};
 await play.onclick();assert.equal(takes.length,5);
 tabs.children[1].onclick();
 ctx.speechSynthesis.speak=()=>{};
 const task=all.onclick();stop.onclick();await task;assert.equal(elements.state.textContent,'Stopped');
});



