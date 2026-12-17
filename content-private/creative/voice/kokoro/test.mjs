import {test} from 'node:test';
import assert from 'node:assert/strict';
import {lab,decode} from './server.mjs';
import {Readable} from 'node:stream';
test('reject a late provider error',async()=>{
 await assert.rejects(async()=>{for await(const chunk of decode(Readable.from(['{"error":{}}'])))assert.fail(chunk)});
});
test('same origin, size, credentials, both stream formats',async t=>{
 const calls=[];
 const app=lab({INWORLD_API_KEY:'secret',ELEVENLABS_API_KEY:'test'},async(url,opts)=>{
  calls.push([url,opts]);
  return new Response(url.includes('inworld')?'{"result":{"audioContent":"YQ=="}}\n{"result":{"audioContent":"Yg=="}}':'ab');
 },async (voice,text)=>text?Buffer.from("mock wav"):undefined);
 await new Promise(r=>app.listen(0,'127.0.0.1',r));t.after(()=>app.close());
 const http=await import('node:http');
 function post(provider,origin='http://127.0.0.1:4883',text='Hi'){
  return new Promise((resolve,reject)=>{
   const req=http.request({hostname:'127.0.0.1',port:app.address().port,path:'/speech',method:'POST',
    headers:{host:'127.0.0.1:4883',origin,'content-type':'application/json'}},async r=>{
     let body='';for await(const part of r)body+=part;resolve([r.statusCode,body]);
    });req.on('error',reject);req.end(JSON.stringify({provider,voice:provider==='kokoro'?'bm_george':'Ashley',text}));
  });
 }
 assert.deepEqual(await post('inworld','https://example.com'),[403,'']);
 assert.deepEqual(await post('inworld',undefined,'x'.repeat(501)),[400,'']);
 assert.deepEqual(await post('kokoro',undefined,''),[200,'Ready']);
 assert.deepEqual(await post('kokoro'),[200,'mock wav']);
 assert.equal(calls.length,0);
 for(const p of ['inworld','eleven'])assert.deepEqual(await post(p),[200,'ab']);
 assert.equal(calls[0][1].headers.Authorization,'Basic secret');
 assert.equal(calls[1][1].headers['xi-api-key'],'test');
});
