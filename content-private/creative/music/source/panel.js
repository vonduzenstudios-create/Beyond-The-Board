const musicPanel=document.body.lastElementChild;
Object.assign(musicPanel.style,{zIndex:1000,left:"16px",top:"74px",bottom:"auto",transform:"none"});
musicPanel.insertAdjacentHTML("beforeend",'<div style="display:grid;gap:7px;margin:8px 0"><label>Combat score <select id="battlePick" style="background:#1b231e;color:wheat;padding:5px"><option value="combat">Battle Theme</option><option value="hope">Hope (original)</option></select></label><button id="trial">Toggle combat</button><button id="voiceDemo">Hear GM</button><label><input type="checkbox" id="readGM" checked> Read GM and NPC lines</label><small id="voiceStatus">Speech ducking · −10 dB</small></div>');
const btbMusicPick=document.getElementById('battlePick');

btbMusicPick.onchange=()=>{if(p.combat)score.reloadCombat();else combat()};
document.getElementById('trial').onclick=()=>combat();
const voiceDemo=document.getElementById('voiceDemo'),voiceStatus=document.getElementById('voiceStatus');
let line=null;
function stopVoice(){
 if(!line)return;
 line=null; speechSynthesis.cancel();score.setSpeaking(false,'preview');
 voiceDemo.textContent='Hear GM';voiceStatus.textContent='Speech ducking · −10 dB';
}
function readMusicLine(text){
 if(!window.speechSynthesis){voiceStatus.textContent='No browser voice available';return}
 stopVoice();
 const u=line=new SpeechSynthesisUtterance(text);
 u.lang='en-US';u.rate=.96;u.pitch=.91;
 u.voice=speechSynthesis.getVoices().find(v=>v.localService && v.lang==='en-US')||null;
 voiceDemo.textContent='Stop voice';
 u.onstart=()=>{if(line===u){score.setSpeaking(true,'preview');voiceStatus.textContent='GM / NPC speaking'}};
 u.onend=u.onerror=e=>{if(line!==u)return;line=null;score.setSpeaking(false,'preview');voiceDemo.textContent='Hear GM';voiceStatus.textContent=e.error?'Voice unavailable · try again':'Speech ducking · −10 dB'};
 speechSynthesis.speak(u);
}
voiceDemo.onclick=()=>line?stopVoice():readMusicLine(p.combat?'Claws scrape across the flagstones. A second pair of eyes gleams beneath the stairs. Roll for initiative.':here?.kind==='Inn'?'The last step creaks. Behind the barrels, something is dragging a chain across the cellar floor.':here?.extra?.indoors?'Mabel lowers her voice. He went down the hatch two nights ago. His supper is still on the table.':'Beyond the bridge, warm light spills from the windows of the Copper Hen. The waterwheel turns slowly in the rain.');
document.getElementById('readGM').onchange=e=>{if(!e.target.checked)stopVoice()};

musicPanel.insertAdjacentHTML("beforeend",'<div style="border-top:1px solid #977848;padding:9px 0 4px"><button type="button" id="loadTake">Open voice clip</button><input hidden type="file" accept="audio/*" id="takeFile"><audio id="voiceTake" style="display:none;margin-top:8px;width:245px;height:34px" controls></audio></div>');
const musicTake=document.getElementById('voiceTake'),musicFile=document.getElementById('takeFile');
document.getElementById('loadTake').onclick=()=>musicFile.click();
score.followVoice(musicTake);
musicFile.onchange=()=>{
 const file=musicFile.files[0];if(!file)return;
 stopVoice();musicTake.pause();
 if(musicTake.src)URL.revokeObjectURL(musicTake.src);
 musicTake.src=URL.createObjectURL(file);
 musicTake.style.display='block';
 musicTake.play().catch(()=>{voiceStatus.textContent='Choose a playable audio clip.'});
};
