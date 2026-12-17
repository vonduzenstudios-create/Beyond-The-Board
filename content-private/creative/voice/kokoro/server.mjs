import {execFile} from 'node:child_process';
import {pathToFileURL} from 'node:url';
let progress='Waiting for Load Kokoro';
let engine;
async function load(){
 progress='Loading the local Kokoro package';
 const {KokoroTTS}=await import('kokoro-js');
 progress='Loading model from disk or huggingface.co';
 return KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX',{
  dtype:'q8',device:'cpu',progress_callback(p){
   if(p.status==='progress'&&p.file?.endsWith('.onnx'))
    progress='Loading '+p.file+' — '+(p.loaded/1048576).toFixed(1)+' MB';
   if(p.status==='done'&&p.file?.endsWith('.onnx'))progress='Initializing CPU inference';
  }
 });
}
export async function localVoice(voice,text){
 engine??=load().catch(e=>{engine=null;throw e});
 const tts=await engine;
 progress='Kokoro ready';
 if(!text)return;
 const raw=await tts.generate(text,{voice});
 return Buffer.from(await raw.toBlob().arrayBuffer());
}
import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {createInterface} from 'node:readline';

const host = '127.0.0.1:4883';
export async function* decode(input) {
  for await (const line of createInterface({input})) {
    if (!line.trim()) continue;
    const chunk = JSON.parse(line);
    if (chunk.error) throw Error('Stream failed');
    if (chunk.result?.audioContent) yield Buffer.from(chunk.result.audioContent,'base64');
  }
}

export function lab(env=process.env, request=fetch,synthesize=localVoice) {
  const keys = {inworld:env.INWORLD_API_KEY, eleven:env.ELEVENLABS_API_KEY};
  return http.createServer(async (req,res)=>{
    const fail = code => {res.writeHead(code);res.end()};
    if(req.headers.host!==host) return fail(403);
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Cross-Origin-Resource-Policy','same-origin');
    res.setHeader('X-Frame-Options','DENY');
    try {
      if(req.method==='GET' && req.url==='/'){
        res.setHeader('Content-Type','text/html; charset=utf-8');
        return res.end(await readFile(new URL('index.html',import.meta.url)));
      }
      if(req.method==='GET' && req.url==='/status')
        return res.end(JSON.stringify({inworld:!!keys.inworld,eleven:!!keys.eleven}));
      if(req.method==='GET'&&req.url==='/progress')return res.end(progress);
      if(req.method!=='POST'||req.url!=='/speech') return fail(404);
      if(req.headers.origin!=='http://'+host || req.headers['content-type']!=='application/json') return fail(403);
      let body='';
      req.setEncoding('utf8');
      for await(const part of req){body+=part;if(body.length>4096)return fail(413)}
      const {provider,voice,text}=JSON.parse(body);
      if(provider==='kokoro'){
        if(typeof text!=='string'||text.length>500||!['af_heart','af_bella','af_nicole','am_fenrir','am_michael','bf_emma','bf_isabella','bm_george','bm_lewis'].includes(voice))return fail(400);
        try {
          const wav=await synthesize(voice,text);
          res.setHeader('Content-Type',text?'audio/wav':'text/plain');
          return res.end(wav||'Ready');
        } catch(e) {
          const detail=[e.message,e.cause?.code,e.cause?.hostname].filter(Boolean).join(' ');
          console.error('Local synthesis',detail);
          res.writeHead(502,{'Content-Type':'text/plain; charset=utf-8'});
          return res.end((engine?'Voice generation':'Package or model loading')+' failed — '+detail.slice(0,300));
        }
      }
      if(!['inworld','eleven'].includes(provider)||typeof text!=='string'||!text.trim()||text.length>500||
        typeof voice!=='string'||!/^[-a-zA-Z0-9_ ]{1,100}$/.test(voice)) return fail(400);
      if(!keys[provider])return fail(503);
      const iw=provider==='inworld';
      const controller=new AbortController();
      res.on('close',()=>controller.abort());
      const upstream=await request(iw?'https://api.inworld.ai/tts/v1/voice:stream':
        'https://api.elevenlabs.io/v1/text-to-speech/'+encodeURIComponent(voice)+'/stream',{
        method:'POST',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(45000)]),
        headers:{'Content-Type':'application/json',...(iw?{Authorization:'Basic '+keys.inworld}:{'xi-api-key':keys.eleven})},
        body:JSON.stringify(iw?{voiceId:voice,text,modelId:'inworld-tts-2',audioConfig:{audioEncoding:'MP3'}}:
          {text,model_id:'eleven_v4_turbo'})
      });
      if(!upstream.ok)return fail(upstream.status);
      const source=Readable.fromWeb(upstream.body);
      res.setHeader('Content-Type','audio/mpeg');
      await pipeline(iw?decode(source):source,res);
    } catch(error){if(res.headersSent)res.destroy();else if(!res.destroyed)fail(error instanceof SyntaxError?400:502)}
  });
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 lab().listen(4883,'127.0.0.1',()=>{
  console.log('Keep this window open. Voice Lab at http://'+host);
  if(process.argv.includes('--open')&&process.platform==='win32')
   execFile('rundll32.exe',['url.dll,FileProtocolHandler','http://'+host+'/'],{windowsHide:true});
 });
}
