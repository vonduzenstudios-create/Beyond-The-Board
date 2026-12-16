// Keep the basement alive while the party visits the surface. Only deliberate
// test shortcuts request a fresh start. The entry used determines the landing.
let surfaceCamera=null;
function arriveBelow(data){
 const via=data.crossing;
 surfaceCamera=data.camera||null;
 if(via==='travel')return;
 if(via==='restart'){reset();return}
 const drainEntry=via==='culvert';
 if(drainEntry)gallery=true;else lower=true;
 arrive(drainEntry?-1.035:0,drainEntry?BY:1.31,drainEntry?PI/2:0,1.09,!!data.walking);
 notify(drainEntry?'Through the culvert':'Cask Cellar');
}
