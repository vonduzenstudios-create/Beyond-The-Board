// Isolated SFX audit fixture. Load after Sound Lab 01 in a browser. No session writes.
// Call only from a recipient-filtered presentation. One instance per listening session.
function createSfxAudit(output) {
 const seen=new Set(), channels=new Map(), lastTime=new Map()
 function stop(channel) {
   const active=channels.get(channel)
   if(active) { channels.delete(channel); active.stop() }
 }
 function accept(e) {
   if(!['throw','sheet'].includes(e.kind)||!e.id||!e.visible||!e.live||e.replayed)return false
   const key=e.kind+'/'+e.id
   if(seen.has(key))return false
   if(e.kind==='sheet' && !e.opened)return false
   if(e.kind==='throw' && (!e.virtual || !e.playback))return false
   seen.add(key)
   if(e.kind==='sheet' && e.ms-(lastTime.get('sheet')??-Infinity)<150)return false
   lastTime.set(e.kind,e.ms)
   stop(e.kind)
   const source=output(e)
   channels.set(e.kind,source)
   source.addEventListener('ended',()=>{if(channels.get(e.kind)===source)channels.delete(e.kind)})
   return true
 }
 return {accept,stop,stopAll(){stop('throw');stop('sheet')}}
}
