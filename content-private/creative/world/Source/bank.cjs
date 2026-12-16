// The old drain backed into an inaccessible bank. Its rear now faces a village
// footpath. Give the masonry a finished back, a recessed mortar core and footings.
module.exports=function backOfArch(){
 const triangles=[];
 function face(vertices,color,occlusion=202){
  const [p,q,r]=vertices,u=q.map((v,i)=>v-p[i]),v=r.map((a,i)=>a-p[i]);
  let n=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];
  const len=Math.hypot(...n);if(!len)return;
  for(let i=1;i+1<vertices.length;i++)for(const [x,y,z] of [p,vertices[i],vertices[i+1]]){
   const b=Buffer.alloc(14);
   b.writeInt16LE(Math.round((x-3.81)*250),0);b.writeInt16LE(Math.round(y*400),2);b.writeInt16LE(Math.round((z-10.68)*250),4);
   for(let k=0;k<3;k++){b.writeInt8(Math.round(n[k]*127/len),k+6);b[k+10]=color[k]}
   b[9]=occlusion;b[13]=185;triangles.push(b)
  }
 }
 function course(x,z,width,depth,bottom,top,c,cut=.019){
  const a=width*.5,d=depth*.5,h=cut;
  const row=(y,k)=>[[-a+h,-d+k],[a-h,-d+k],[a-k,-d+h],[a-k,d-h],[a-h,d-k],[-a+h,d-k],[-a+k,d-h],[-a+k,-d+h]].map(([u,v])=>[x+u,y,z+v]);
  const layers=[row(bottom,h*.8),row(bottom+h,0),row(top-h,0),row(top,h*.8)];
  for(let j=0;j<3;j++)for(let i=0;i<8;i++){
   const p=layers[j],q=layers[j+1],k=(i+1)%8;
   face([p[i],q[i],q[k],p[k]],c,j===0?137:207);
  }
  face(layers[0],c,118);face(layers[3].slice().reverse(),c,219)
 }
 course(0,-7.665,4.49,.32,-.17,2.035,[58,51,48]);
 for(const sign of [-1,1]){
  course(sign*1.562,-7.40,1.574,.805,-.22,.09,[93,86,83]);
  course(sign*1.514,-7.36,1.417,.642,-.12,2.02,[67,63,68]);
 }
 const colors=[[113,107,104],[126,116,106],[105,105,112],[136,125,114],[119,112,111]];
 for(let i=0;i<4;i++){
  const joints=i%2?[-2.263,-1.57,-.07,1.43,2.263]:[-2.263,-.755,.755,2.263];
  for(let j=1;j<joints.length;j++)course((joints[j]+joints[j-1])/2,-7.862,joints[j]-joints[j-1]-.012,.19,i?i*.51:-.19,(i+1)*.51-.012,colors[(i*2+j*3)%5]);
 }
 return Buffer.concat(triangles)
};
