const zlib=require('node:zlib');
function meshFile(s,street){
 const data=s.match(/const bytes=Uint8Array\.from\(atob\('([^']+)'/)[1],raw=zlib.gunzipSync(Buffer.from(data,'base64'));
 let i=4+raw.readUInt32LE(0);
 const meta=JSON.parse(raw.subarray(4,i)),meshes=new Map();
 for(const [name,n] of (street?meta.parts:meta)){meshes.set(name,raw.subarray(i,i+n*14));i+=n*14}
 if(i!==raw.length)throw Error('Unexpected mesh format');return {meshes,meta,data}
}
function xyz(buf,i=0,isStreet=true){
 return [buf.readInt16LE(i)/(isStreet?250:1500),buf.readInt16LE(i+2)/(isStreet?400:1500),buf.readInt16LE(i+4)/(isStreet?250:1500)+(isStreet?10.68:0)]
}
module.exports={meshFile,xyz};


// Cut away the village floorboards and earth that once sealed the stair opening.
// Work in the original packed vertex format. Interpolate normal, color and AO.
const triangle=42,verts=[0,14,28],IZ=-10.68;
function cutOpening(buffer,start=0){
 const parts=[buffer.subarray(0,start)],rect=[[0,4.648,1],[0,5.896,-1],[2,-4.348,1],[2,-3.052,-1]];
 const point=(i)=>[...xyz(buffer,i),...buffer.subarray(i+6,i+14)];
 const pack=v=>{
  const b=Buffer.alloc(14);
  b.writeInt16LE(Math.round(v[0]*250),0);b.writeInt16LE(Math.round(v[1]*400),2);b.writeInt16LE(Math.round((v[2]+IZ)*250),4);
  for(let j=3;j<v.length;j++)b[j+3]=Math.round(v[j]);return b;
 };
 let count=0;
 for(let i=start;i<buffer.length;i+=triangle){
  let hull=verts.map(j=>point(i+j));
  if(hull.some(p=>p[1]>.013)||rect.some(([a,q,d])=>hull.every(v=>(v[a]-q)*d<=0))){parts.push(buffer.subarray(i,i+triangle));continue}
  count++;
  for(const [axis,limit,dir] of rect){
   let inn=[],out=[];
   for(let j=0;j<hull.length;j++){
    const p=hull[j],q=hull[(j+1)%hull.length],l=dir*(p[axis]-limit),r=dir*(q[axis]-limit);
    (l>=0?inn:out).push(p);
    if((l<0)!==(r<0)){
     const v=p.map((x,k)=>x+(q[k]-x)*l/(l-r));inn.push(v);out.push(v);
    }
   }
   for(let k=2;k<out.length;k++)parts.push(pack(out[0]),pack(out[k-1]),pack(out[k]));
   hull=inn;if(!hull.length)break;
  }
 }
 if(!count)throw Error('No floor at the hatch');
 return Buffer.concat(parts);
}
function repack(m,desc){
 const head=Buffer.from(JSON.stringify(desc)),len=Buffer.alloc(4);len.writeUInt32LE(head.length);
 return zlib.gzipSync(Buffer.concat([len,head,...m.values()]),{level:5}).toString('base64')
}
function migrate(d){
 const v=meshFile(d.Village,true),b=meshFile(d.Inn,false),m=v.meshes,inn=m.get('Inn');
 // The original bake placed the actors first, followed by the complete lid.
 const start=b.meshes.get('K actors').length,end=start+b.meshes.get('K hatch').length;
 const lid=inn.subarray(start,end);
 for(let i=0;i<lid.length;i+=14){
  const [x,y,q]=xyz(lid,i);
  if(!(x>4.56&&x<5.97&&q< -2.98&&q> -4.43&&y>.009&&y<.292))throw Error('Unexpected hatch layout')
 }
 m.set('Hatch',lid);
 // The original staircase ends before the newer floor planks.
 const boards=inn.length-8028*triangle;
 if(boards!==51396*triangle)throw Error('Unexpected plank offset');
 const cut=cutOpening(inn,boards);
 m.set('Inn',Buffer.concat([cut.subarray(0,start),cut.subarray(end)]));
 m.set('Ground',cutOpening(m.get('Ground')));
 const glass=m.get('Glass'),win=[[],[]];
 for(let i=0;i<glass.length;i+=triangle)win[+(glass.readInt16LE(i)>0)].push(glass.subarray(i,i+triangle));
 m.delete('Glass');
 for(const [i,w] of win.entries()){
  if(w.length!==660)throw Error('Unexpected casement count');
  m.set('Window'+i,Buffer.concat(w));
 }
 // Retain only the masonry surrounding the culvert, with its original arched
 // opening, ground marks, leaves, recess, stone door and relief. No yard fence.
 function transfer(buf,slab){
  const parts=[];
  for(let i=0;i<buf.length;i+=triangle){
   const pts=verts.map(j=>xyz(buf,i+j,false));
   if(!slab&&!pts.every(([x,y,z])=>x> -6.15&&x< -1.47&&z< -5.04))continue;
   const piece=Buffer.from(buf.subarray(i,i+triangle));
   for(const [j,o] of verts.entries()){
    const [x,y,z]=pts[j];
    piece.writeInt16LE(Math.round(x*250),o);
    piece.writeInt16LE(Math.round((y+(y<.002&&!slab&&pts.every(v=>v[1]<.02)?-.011:0))*400),o+2);
    piece.writeInt16LE(Math.round((IZ+z)*250),o+4);
    piece[o+9]=Math.min(255,piece[o+9]*2);piece[o+13]=slab?104:186;
   }
   parts.push(piece)
  }
  return Buffer.concat(parts)
 }
 m.set('Drain',transfer(b.meshes.get('K drain'),true));
 m.set('DrainStone',Buffer.concat([transfer(b.meshes.get('K shell'),false),require('./bank.cjs')()]));
 v.meta.walls.push([-3.81,IZ-7.38,2.31,.63,.335,0]);
 v.meta.parts=Array.from(m,([k,buf])=>[k,buf.length/14]);
 d.Village=d.Village.replace(v.data,()=>repack(m,v.meta));
 for(const k of b.meshes.keys())if(k.startsWith('K '))b.meshes.delete(k);
 d.Inn=d.Inn.replace(b.data,()=>repack(b.meshes,Array.from(b.meshes,([k,buf])=>[k,buf.length/14])));
}
module.exports.migrate=migrate;

