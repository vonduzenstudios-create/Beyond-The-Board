const fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const tracks='gm rules art ui dice adventure coordinator'.split(' '),agents=['codex','claude'],states='Working Reviewing Waiting Blocked Idle Monitoring Decision Directed Accepted Sent Dependency'.split(' ');
const dir=path.join(__dirname,'reports');
const [action,track,agent,state,...rest]=process.argv.slice(2);
if(action==='report'){
 const note=rest.join(' ').trim();
 if(!tracks.includes(track)||!agents.includes(agent)||!states.includes(state)||!note||note.length>120)throw Error('report <'+tracks.join('|')+'> codex|claude <'+states.join('|')+'> "short note, max 120"');
 fs.mkdirSync(dir,{recursive:true});
 const target=path.join(dir,track+'-'+agent+'.json'),tmp=target+'.'+process.pid;
 fs.writeFileSync(tmp,JSON.stringify({track,agent,state,note,at:Date.now()}));fs.renameSync(tmp,target);
}else if(action==='serve'||action==='desktop'){
 const desktop=action==='desktop',test=desktop&&process.argv[3]==='test';
 const ports=desktop?(test?[0]:[17463,17464,0]):[Number(process.argv[3]||17463)];
 let port=ports.shift();
 if(![0,17463,17464].includes(port))throw Error('Invalid board port');
 const pagePath=path.join(__dirname,'BTB-Coordinator.html');
 const boardId='btb-local-board-v1';
 let watch="Off",seen=0;
 const server=http.createServer((req,res)=>{
 res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('X-Frame-Options','DENY');
 if(req.headers.host!=='127.0.0.1:'+port||req.method!=='GET'){res.writeHead(403).end();return}
 if(req.url==='/'){fs.readFile(pagePath,(err,page)=>{
  if(err){res.writeHead(503).end('Board page unavailable');return}
  res.setHeader('Content-Type','text/html; charset=utf-8');res.end(page)
 });return}
 if(req.url==='/health'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify({id:boardId,mode:action}));return}
 if(req.url==='/watch'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify({watch:Date.now()-seen<10000?watch:'Off'}));return}
 if(req.url!=='/reports'){res.writeHead(404).end();return}
 const out={};
 for(const t of tracks)for(const a of agents){
 const key=t+'-'+a;
 try{const r=JSON.parse(fs.readFileSync(path.join(dir,key+'.json'),'utf8'));
 if(r.track===t&&r.agent===a&&states.includes(r.state)&&Number.isFinite(r.at)&&r.at<=Date.now()&&typeof r.note==='string')out[key]={state:r.state,note:r.note.slice(0,120),at:r.at}
 }catch{}
 }
 res.setHeader('Content-Type','application/json');res.end(JSON.stringify(out))
 });
 const {spawn}=require('node:child_process');
 const address=()=> 'http://127.0.0.1:'+port+'/';
 async function verify(url){
  const signal=AbortSignal.timeout(2000);
  async function request(route){
   const response=await fetch(url+route,{signal,redirect:'error'});
   if(!response.ok)throw Error('Board request failed '+response.status);
   return response;
  }
  const health=await (await request('health')).json();
  if(health.id!==boardId||health.mode!=='desktop')throw Error('Not the desktop board');
  const page=fs.readFileSync(pagePath,'utf8').replace(/^\uFEFF/,'');
  if(!page.includes('<title>Beyond the Board')||!page.includes('Thread status')||
     await (await request('')).text()!==page)throw Error('Board page mismatch');
  new Function(page.split('<script>')[1].split('</script>')[0]);
  const reports=await (await request('reports')).json();
  if(!reports||Array.isArray(reports)||typeof reports!=='object')throw Error('Invalid reports');
  return Object.keys(reports);
 }
 function openBoard(url){
  if(process.argv[3]!=='open')return;
  // Only the numeric loopback URL from address() is passed to Windows.
  const browser=spawn(process.env.ComSpec||'cmd.exe',['/d','/c','start',url],{windowsHide:true,stdio:'ignore'});
  const manual=()=>console.warn('Open the board in your browser at',url);
  browser.on('error',manual);
  browser.on('exit',code=>{if(code)manual()});
 }
 async function start(){
  for(;;){
   try{
    server.listen(port,'127.0.0.1');
    await require('node:events').once(server,'listening');
    break;
   }
   catch(error){
    if(!ports.length||!['EADDRINUSE','EACCES'].includes(error.code))throw error;
    const existing=address();
    try{
     await verify(existing);
     console.log('Board already running',existing);
     openBoard(existing);
     return;
    }catch{
     console.warn('Port',port,'unavailable. Trying another local port.');
     port=ports.shift();
    }
   }
  }
  port=server.address().port;
  const url=address();
  if(!desktop){console.log('Board ready',url);return}
  const reports=await verify(url);
  console.log('Board ready',url);
  console.log('Verified reports:',reports);
  openBoard(url);
 const watcher=spawn(path.join(__dirname,'BoardAlerts.exe'),[String(process.pid)],{windowsHide:true,stdio:['ignore','pipe','inherit']});
 require('node:readline').createInterface({input:watcher.stdout}).on('line',line=>{
 if(watch!==line)console.log('Approval alerts:',line);
 watch=line;seen=Date.now()
 });
 watcher.on('error',console.error);
 process.on('exit',()=>watcher.kill());
 if(!test){
 let notice='',lastDecision='';
 const draw=async()=>{
  try{
   const reports=await (await fetch(url+'reports')).json();
   const alerts=await (await fetch(url+'watch')).json();
   console.clear();
   console.log('BEYOND THE BOARD     '+new Date().toLocaleTimeString()+'     '+url);
   console.log('Approval alerts: '+alerts.watch+'   [T] Test Windows sound   [Q] Quit');
   console.log('Local reports only. Times indicate last report.\n');
   const pending=Object.keys(reports).sort().filter(k=>reports[k].state==='Decision');
   const signature=JSON.stringify(pending.map(k=>[k,reports[k].note]));
   if(pending.length){
    console.log('NEEDS YOU   '+pending.length);
    for(const k of pending)console.log('  '+k+'  '+reports[k].note.replace(/[\x00-\x1f\x7f-\x9f]/g,' '));
    if(signature!==lastDecision)spawn(path.join(__dirname,'BoardAlerts.exe'),['sound'],{windowsHide:true,stdio:'ignore'}).on('error',console.error);
   }
   lastDecision=signature;
   for(const key of Object.keys(reports).sort()){
    const r=reports[key];
    console.log(key.padEnd(22)+r.state.padEnd(13)+new Date(r.at).toLocaleString());
    console.log('  '+r.note.replace(/[\x00-\x1f\x7f-\x9f]/g,' ')+'\n');
   }
   console.log(notice)
  }catch{console.log('Reports disconnected')}
 };
 if(process.stdin.isTTY){
  process.stdin.setRawMode(true);
  process.stdin.on('data',key=>{
   const k=key.toString().toLowerCase();
   if(k==='q'||k==='\u0003')process.exit();
   if(k==='t'){notice='Windows sound test requested';spawn(path.join(__dirname,'BoardAlerts.exe'),['sound'],{windowsHide:true}).on('error',console.error)}
  })
 }
 draw();setInterval(draw,3000)
}
 else setTimeout(()=>process.exit(0),4000)
 }
 start().catch(error=>{
  console.error('Could not start the local board.',error.message);
  if(server.listening)server.close();
  process.exitCode=1;
 });
}else throw Error('Use serve or report')


