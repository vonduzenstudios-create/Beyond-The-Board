const fs=require('node:fs'),{stripTypeScriptTypes}=require('node:module');
const audio=stripTypeScriptTypes(fs.readFileSync('apps/client/src/audio/music.ts','utf8')).replaceAll('export ','');
const tracks=Object.fromEntries(['town','inn','basement','combat','hope'].map(k=>[k,'data:audio/mpeg;base64,'+fs.readFileSync(k==='hope'?__dirname+'/hope.mp3':'apps/client/public/music/'+k+'.mp3').toString('base64')]));
let s=fs.readFileSync(process.argv[2] || 'C:/workspace/BTB-Hearth-11-d145c/BTB-Glass-06-Hearth-11.html','utf8');
const panel=fs.readFileSync(__dirname+'/panel.js','utf8');
s=s.replace('if(live)init4();else',()=>audio+'\nconst scores='+JSON.stringify(tracks)+";\nconst score=installMusic(document.body,k=>scores[k==='combat'?btbMusicPick.value:k]);\n"+panel+'\nif(live)init4();else')
.replace('here=s\n let stamp', "here=s;score.setArea(s.kind==='Inn'?'basement':s.extra.indoors?'inn':'town')\n let stamp")
.replace('function tracker(){','function tracker(){score.setCombat(p.combat);')
.replace('function add(t,n,s){', "function add(t,n,s){if(s && (n==='Game Master'||t==='Dialogue') && document.getElementById('readGM')?.checked && navigator.userActivation.hasBeenActive)readMusicLine(s);")
.replace('function arrived(w){','function arrived(w){w.addEventListener("pointerdown",score.unlock,true);w.addEventListener("keydown",score.unlock,true);');
fs.writeFileSync(__dirname+'/BTB-Music-02.html',s);

