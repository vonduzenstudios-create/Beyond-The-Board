// Recovered from the Hearth desktop opening. Coordinates are in the original study units.
export const vertexShader = `varying vec2 pane;void main(){pane=position.xz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;
export const sealShader = `
uniform float opening;
uniform float current;
uniform sampler2D brook;
varying vec2 pane;
float cloud(vec2 p){return texture2D(brook,fract(p)*(255./256.)+.5/256.).r;}
void main(){
 vec2 uv=pane/8.777, a=abs(uv);
 float t=current, u=opening;
 float d=max(max(a.x,a.y),.707106781*(a.x+a.y));
 // Two curling layers move at different depths under the glass. The
 // large eddies bend the fine strands without rotating the octagonal rim.
 float r=length(uv);
 float curl=1.44*(1.-r)+.067*t+.18*sin(t*.29+4.*r);
 float s=sin(curl), c=cos(curl);
 vec2 q=mat2(c,-s,s,c)*uv;
 vec2 wind=vec2(.019,-.013)*t;
 float f=cloud(q*.42+wind);
 float g=cloud(q.yx*.57-vec2(.32,.63)-wind*.78);
 vec2 drift=vec2(f,g)-.5;
 vec2 billow=q*.68+.28*drift+wind*.47;
 float h=cloud(billow);
 float w=cloud(billow.yx*1.62+.17*vec2(h,f)-wind*1.5);
 float detail=cloud(q*2.46+.23*vec2(w,g)+wind*1.28);
 float mist=.29*f+.22*g+.32*h+.17*w;
 float plume=smoothstep(.24,.79,mist);
 float fold=abs(.62*h+.27*w+.11*detail-.529);
 float wisp=exp(-fold*13.)*(.29+.71*w);
 float thread=exp(-fold*54.)*detail;
 float bank=exp(-max(0.,1.-d)*6.5);
 float breath=.5+.5*sin(t*1.09+f*4.2-r*3.);
 float spark=smoothstep(.78,.99,detail)*smoothstep(.6,.94,w);
 vec3 glass=mix(vec3(.009,.022,.061),vec3(.064,.22,.298),plume);
 glass+=vec3(.132,.288,.34)*wisp*(.48+plume);
 glass+=vec3(.19,.315,.32)*thread+vec3(.35,.84,.89)*spark;
 glass+=vec3(.025,.29,.32)*bank*(.37+plume+.42*breath);
 glass+=vec3(.015,.099,.106)*plume*breath;
 // A pulse gathers in the centre before the smoke recedes to the rim.
 float pulse=smoothstep(0.,.145,u);
 float p=clamp((u-.035)/.965,0.,1.);
 float wave=mix(-.13,1.26,mix(p,p*p*(3.-2.*p),.42));
 float gap=mix(r,d,smoothstep(.32,.99,d))+(mist-.5)*.23+.033*wisp-wave;
 float cover=smoothstep(-.123,.099,gap);
 float crest=exp(-abs(gap)*20.)*pulse;
 float glow=exp(-abs(gap)*5.2)*pulse;
 vec3 light=vec3(.025,.324,.37)*glow+vec3(.35,.88,.85)*crest*(.36+.76*wisp);
 float alpha=clamp(cover+crest*.8+glow*.27,0.,1.);
 alpha*=1.-smoothstep(.91,1.,u);
 gl_FragColor=vec4(glass+light,mix(1.,alpha,pulse));
}`;
export const rimShader = `
uniform vec3 paneEye;
uniform float opening;
#define cameraPosition paneEye
#define main hearthCurrent
// Woven light. Use tabletop coordinates so the land can pass underneath.
uniform float current;
uniform sampler2D brook;
varying vec2 pane;
const float tau=6.28318530718;
float cloudAt(vec2 uv){
 return texture2D(brook,fract(uv)*(255./256.)+(.5/256.)).r;
}
float section(vec2 p){
 vec2 q=abs(p);
 return 8.777-max(max(q.x,q.y),.707106781*(q.x+q.y));
}
float filament(float distanceToCenter, float w, float px){
 float q=distanceToCenter/(w+.43*px);
 return exp(-q*q)*min(1.,2.55*w/px);
}
float glints(vec2 coord, float seconds, float px){
 // Each repeat carries one pinprick that lifts, drifts and goes out.
 vec2 seed=floor(coord);
 float id=fract(dot(seed,vec2(.6180339,.3753))*.931+dot(seed,seed)*.00263);
 float phase=fract(id*12.51+seconds*(.115+.103*id));
 vec2 c=fract(coord)-vec2(.24+phase*.50,.22+phase*.53);
 float life=sin(3.14159265*phase);
 c.x*=1.82;
 float radius=.026+.037*id;
 float dist=length(c);
 return life*life*(.83*filament(dist,radius,px)+.24*exp(-dist*9.));
}
void main(){
 float t=current;
 float d=max(0.,section(pane));
 float px=clamp(fwidth(d),.014,.135);
 float u=atan(pane.y,pane.x)/tau;
 // Two strata inside the glass. A ray through the upper surface is bent toward
 // the normal and meets a recessed band. Its near edge passes behind the lip.
 vec3 eye=normalize(cameraPosition-vec3(pane.x,0.,pane.y));
 vec3 bent=refract(-eye,vec3(0.,1.,0.),1./1.49);
 vec2 slope=bent.xz/max(.5,-bent.y);
 vec2 under=pane+.326*slope;
 vec2 deepPoint=pane+.638*slope;
 float underD=section(under);
 float deep=section(deepPoint);
 float back=atan(deepPoint.y,deepPoint.x)/tau;
 float along=atan(under.y,under.x)/tau;
 float run=along-.013*t;
 float pulse=.5+.5*cos(tau*(3.*run+.065*sin(tau*8.*along+.33*t)));
 float tide=.5+.5*sin(tau*(5.*run-.024*t)+.63*cos(tau*3.*along+.33*t));
 float base=cloudAt(vec2(5.*run+.026*t,underD*.22-.043*t));
 float wake=cloudAt(vec2(10.*back-.096*t+base*.26,deep*.4+.28*base-.078*t));
 float billow=cloudAt(vec2(15.*run+.23*wake+.073*underD,underD*.485+.17*base-.119*t));
 float eddy=cloudAt(vec2(23.*run+.184*billow-.16*deep,deep*.786+.28*wake-.073*t));
 float curve=.079*sin(tau*7.*run+5.4*base)+.126*(wake-.5)+.07*(billow-.5);
 float drift=.36*base+.26*wake+.23*pulse+.15*eddy;
 float strand=1.-smoothstep(.025,.396,abs(1.21*billow+.61*wake+.26*eddy-1.08));
 float reach=1.-smoothstep(.66,1.20,d);
 float smoke=(.31+.40*eddy+.5*strand)*exp(-abs(deep-.13)/(.225+.197*pulse));
 // Flow breaks into curling strands, with a quieter interval between crests.
 float wave=.167+.15*tide+.125*(base-.52)+curve;
 float hot=filament(underD-wave*.76,.044+.044*drift,px);
 float fold=filament(underD-(wave+.124*billow+.044),.018+.029*wake,px);
 float trail=filament(deep-(.14+.255*wake+.286*(billow-.5)+curve),.018+.028*drift,px);
 float lace=filament(1.06*eddy+.48*billow-.775,.091,px*.59);
 float surge=(.29+.61*pulse)*(.49*hot+.396*fold)+.22*trail+.33*lace*exp(-abs(underD)*2.7);
 float fireflies=glints(vec2((along+.5)*48.-t*.37,underD*1.88+.08),t,px*1.48)*smoothstep(.102,.29,underD)*exp(-d*.87);
 float shade=1.-smoothstep(.055,.33+.29*drift,d);
 float inner=exp(-abs(underD-.10)/.31);
 float knot=pow(max(0.,.5+.5*cos(tau*(8.*along+.5))),13.)*exp(-abs(underD-.14)*3.6);
 vec3 hue=mix(vec3(.128,.343,.855),vec3(.044,.976,.774),clamp(.152+.49*pulse+.31*base,0.,1.));
 vec3 light=vec3(.017,.042,.102)+vec3(.062,.079,.214)*wake+hue*(.12*inner+.53*smoke);
 light+=hue*(.811*surge+.18*knot)+vec3(.81,1.,.981)*(.64*surge*surge+.59*fireflies);
 float alpha=clamp(.70*shade+.27*inner+.47*smoke+.61*surge+fireflies+.18*knot,0.,.967)*reach;
 // Keep the subsurface flow behind a narrow dark cut and a crisp polished facet.
 // The old village fog now lives in the glass. Sample along the refracted
 // ray in fixed tabletop space so the drift continues as the player pans.
 vec2 f=under*.129;
 vec2 wr=vec2(cloudAt(f+.063+vec2(t*.005,-t*.0017)),cloudAt(f.yx*.92+vec2(.67,.57+t*.0041)))-.5;
 float coarse=cloudAt(f*.63+wr*.116-vec2(t*.0037,t*.0018));
 float wisp=cloudAt(mat2(.86,-.5,.50,.86)*f*1.32+wr*.25-vec2(.017,.009)*t);
 float detail=cloudAt(f*3.25+wr*.46+vec2(.0046,-.0073)*t);
 float filigree=1.-smoothstep(.015,.30,abs(wisp+.23*detail-.58));
 float cloudMass=.47*coarse+.38*wisp+.15*detail;
 float edgeD=max(.0,d*.64+underD*.36);
 float eddies=clamp(.86*cloudMass+.34*filigree-.12+.12*strand,.0,1.);
 float bank=1.-smoothstep(.13+.28*eddies,.91+1.11*eddies,edgeD);
 float veil=clamp(bank*(.67+.31*eddies)+.23*filigree*eddies*(1.-smoothstep(.47,2.08,d)),0.,.965);
 vec3 fogTint=mix(vec3(.042,.067,.102),vec3(.212,.313,.389),.29*coarse+.38*wisp+.24*filigree+.09*detail);
 fogTint*=.69+.41*detail+.184*filigree;
 fogTint+=vec3(.033,.059,.083)*filigree*(.45+detail);
 fogTint+=.074*hue*(.37+eddy)*bank;
 // Composite denser gray-blue curls behind the fine turquoise current.
 float both=alpha+(1.-alpha)*veil;
 light=(light*alpha+fogTint*veil*(1.-alpha))/max(both,.0001);
 alpha=both;
 vec2 r=abs(pane);
 float side=max(r.x,r.y)-.70710678*(r.x+r.y);
 vec2 facet=sign(pane)*mix(vec2(.70710678),step(r.yx,r.xy),step(0.,side));
 float faces=dot(facet,eye.xz);
 float gleam=.22+.68*pow(max(0.,.5+.5*sin(tau*3.*u+.8+1.61*faces)),4.);
 float grazing=pow(1.-clamp(eye.y,0.,1.),3.);
 float glassCut=1.-smoothstep(.126-.32*px,.133+.34*px,d);
 float rim=filament(d-.023,.013,px);
 float edge=filament(d-.131,.010,px);
 float seam=filament(d-.057,.012,px);
 float facetGlow=(.5+.5*faces)*(.51+.49*sin(9.*u+1.1));
 vec3 shine=mix(vec3(.07,.22,.278),vec3(.37,.62,.689),facetGlow);
 shine+=vec3(.039,.072,.10)*grazing;
 shine*=1.-.45*seam;
 vec3 skin=mix(light,shine,.824*glassCut);
 skin+=vec3(.92,.989,1.)*(edge*(.36+.67*gleam)+rim*(.40+.36*gleam));
 alpha=max(alpha,.952*glassCut+.042*edge);
 gl_FragColor=vec4(min(vec3(1.),skin),min(1.,alpha));
}
#undef main
#undef cameraPosition
void main(){
 hearthCurrent();
 float charge=1.-smoothstep(.22,.84,opening);
 float shimmer=.5+.5*sin(4.*atan(pane.y,pane.x)-current*1.23);
 float surge=smoothstep(0.,.11,opening)*(1.-smoothstep(.12,.43,opening));
 gl_FragColor.rgb+=vec3(.045,.24,.25)*(charge*(.37+.63*shimmer)+surge);
}`;
