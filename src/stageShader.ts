import { local } from './motion'
import { pinAt } from './rig'
import { reactAt } from './react'
import type { Clip } from './model'
export const studioGL = `
uniform vec4 optical, lightFX, tone, eraseBox, matteSettings;
uniform vec3 glowTint, backColour;
uniform sampler2D depthMap;
uniform vec4 depthSettings;
uniform int backdrop;
uniform vec4 control[25];
uniform float falloff[25];
uniform int pinCount, particleKind, matteMode;
uniform float particleDensity;
float random2(vec2 p){return fract(sin(dot(p,vec2(41.79,63.15)))*43758.54);}
vec2 distort(vec2 p){
 for(int i=0;i<25;i++){
   if(i>=pinCount)break;
   vec4 point=control[i];
   float r=length(p-point.xy-point.zw);
   p-=point.zw*(1.-smoothstep(0.,falloff[i],r));
 }
 vec2 q=p-.5;float radius=dot(q,q);
 if(optical.x!=0.)p+=q*radius*optical.x;
 if(optical.y>0.)p+=optical.y*(.025*sin(31.*p.yx+optical.w*.16)+.011*sin(53.*p.xy-optical.w*.12));
 if(optical.z>0.){float dist=sqrt(radius)-fract(optical.w*.02)*.8;p+=q*exp(-dist*dist*800.)*optical.z*.28;}
 return p;
}
float near(vec2 q){return texture(depthMap,q).r;}
// Snap the small mask to colour edges in the full image. This recovers hair and cloth outlines.
float subjectAt(vec2 q){
 float m=texture(matte,q).r;
 vec2 size=1.5/vec2(textureSize(matte,0));
 float lo=m,hi=m;
 for(int i=0;i<4;i++){float v=texture(matte,q+size*(i<2?vec2(float(i)*2.-1.,0.):vec2(0.,float(i)*2.-5.))).r;lo=min(lo,v);hi=max(hi,v);}
 if(hi-lo>.04){
  vec3 c=texture(source,q).rgb;float sum=m*.5,w=.5;
  for(int i=0;i<20;i++){
   float a=float(i)*2.4;vec2 o=q+vec2(cos(a),sin(a))*sqrt(float(i)+1.)*.62*size;
   vec3 d=texture(source,o).rgb-c;float k=exp(-dot(d,d)*55.);
   sum+=texture(matte,o).r*k;w+=k;
  }
  m=sum/w;
 }
 float mid=.6-matteSettings.x*.44,soft=.06+.42*matteSettings.y;
 return smoothstep(mid-soft,mid+soft,m);
}
vec2 parallax(vec2 p){
 if(matteMode!=5)return p;
 vec2 dir=depthSettings.xy;float zoom=depthSettings.z;
 vec2 q=.5+(p-.5)*(1.-abs(dir.x)-abs(dir.y));
 vec2 o=q;
 for(int i=0;i<6;i++){float d=near(o)-matteSettings.w;o=q-d*(dir+(q-.5)*zoom);}
 return clamp(o,0.,1.);
}
// Apply subject separation and depth after colour effects.
vec4 separate(vec2 p,vec4 tex){
 if(matteMode==0)return tex;
 if(matteMode==3)return vec4(vec3(near(p)),tex.a);
 if(matteMode==4){
  float coc=smoothstep(.03,.5,abs(near(p)-matteSettings.w))*matteSettings.z;
  if(coc<.01)return tex;
  vec4 sum=tex;float w=1.;
  for(int i=0;i<40;i++){
   float a=float(i)*2.4,r=sqrt((float(i)+.5)/40.);
   vec2 o=p+vec2(cos(a),sin(a)*1.4)*r*coc*.045;
   float k=mix(.06,1.,smoothstep(.02,.35,abs(near(o)-matteSettings.w)));
   vec4 s=texture(source,o);k*=1.+2.*smoothstep(.75,1.,max(s.r,max(s.g,s.b)));
   sum+=s*k;w+=k;
  }
  return sum/w;
 }
 if(matteMode==5)return tex;
 float m=subjectAt(p);if(matteMode==2)m=1.-m;
 if(backdrop==0){tex.a*=m;return tex;}
 vec3 back=backColour;
 if(backdrop==3)back=vec3(dot(tex.rgb,vec3(.299,.587,.114)));
 if(backdrop==2){
  vec3 sum=vec3(0.);float w=.0001;
  for(int i=0;i<48;i++){
   float a=float(i)*2.4,r=sqrt((float(i)+.5)/48.);vec2 o=p+vec2(cos(a),sin(a)*1.4)*r*.055;
   float s=texture(matte,o).r;if(matteMode==2)s=1.-s;float k=1.-s*.97;
   sum+=texture(source,o).rgb*k;w+=k;
  }
  back=sum/w;
 }
 tex.rgb=mix(back,tex.rgb,m);
 return tex;
}
vec3 particles(vec2 p){
 vec3 sum=vec3(0.);
 float t=optical.w*.018;
 for(int j=0;j<3;j++){
   float s=float(j);
   vec2 speed=particleKind==1?vec2(.18,-.82):particleKind==4?vec2(-.15,1.5):particleKind==3?vec2(.08,.32):vec2(-.13,-.18);
   vec2 cell=(p-speed*t*(.5+s*.46))*(6.+s*6.);
   vec2 index=floor(cell);
   float a=random2(index+s),b=random2(index+3.15);
   vec2 pos=fract(cell)-vec2(.22+.56*a,.22+.56*b);
   if(a>particleDensity)continue;
   pos.x+=sin(t*4.+b*30.)*.075;
   float d=length(pos);
   if(particleKind==1||particleKind==4)d=length(vec2(pos.x+(particleKind==1?.21:.1)*pos.y,pos.y*.12));
   if(particleKind==6)d=max(abs(pos.x),abs(pos.y+pos.x*.34));
   float r=particleKind==5?.26:particleKind==6?.073:particleKind==3?.046:.023;
   float opacity=particleKind==5?.14:particleKind==4?.51:.83;
   sum+=(particleKind==1?vec3(1.,.49,.14):particleKind==2?vec3(1.,.79,.6):vec3(.79,.89,1.))*exp(-d*d/(r*r))*opacity*(.6+.4*sin(t*4.+a*11.));
 }
 return sum;
}
vec4 cleanup(vec2 p,vec4 tex){
 vec2 a=eraseBox.xy,b=eraseBox.zw;
 if(a.x>=0.&&all(greaterThanEqual(p,a))&&all(lessThanEqual(p,b))){
    vec2 x=(p-a)/max(b-a,vec2(.001));
    vec4 h=mix(texture(source,vec2(a.x-.006,p.y)),texture(source,vec2(b.x+.006,p.y)),x.x);
    vec4 v=mix(texture(source,vec2(p.x,a.y-.006)),texture(source,vec2(p.x,b.y+.006)),x.y);
    tex=mix(h,v,x.x*(1.-x.x)/(x.x*(1.-x.x)+x.y*(1.-x.y)+.0001));
 }
 if(lightFX.x>0.){
   vec3 bloom=vec3(0.);
   for(int i=0;i<18;i++){
    float a=float(i)*2.4;
    vec3 c=texture(source,p+vec2(cos(a),sin(a))*sqrt(float(i)+1.)*(.0004+.011*lightFX.z)).rgb;
    bloom+=c*smoothstep(lightFX.y-.07,lightFX.y+.07,max(c.r,max(c.g,c.b)));
   }
   tex.rgb+=glowTint*lightFX.x*bloom*.14;
 }
 if(particleKind>0)tex.rgb+=particles(p);
 return tex;
}`
const names = ['Off', 'Sparks', 'Dust', 'Snow', 'Rain', 'Smoke', 'Shards']
export function studioUniforms(
  gl: WebGL2RenderingContext,
  at: (s: string) => WebGLUniformLocation | null,
  c: Clip,
  f: number,
  warp: number,
  planes: { subject: boolean; depth: boolean },
) {
  const raw = c.rig ?? {},
    t = local(c, f)
  const lift = (k: 'glow' | 'lens' | 'turbulence' | 'shock', d = 0) =>
    Math.max(k === 'lens' ? -1.5 : 0, Math.min(2, (raw[k] ?? d) + reactAt(c, k, t)))
  const r = raw.react?.length
      ? {
          ...raw,
          glow: lift('glow'),
          lens: lift('lens'),
          turbulence: lift('turbulence'),
          shock: lift('shock'),
        }
      : raw,
    pins = r.pins ?? []
  gl.uniform4f(at('optical'), (r.lens ?? 0) + warp, r.turbulence ?? 0, r.shock ?? 0, t)
  gl.uniform4f(at('lightFX'), r.glow ?? 0, r.threshold ?? 0.65, r.radius ?? 0.4, 0)
  gl.uniform3fv(
    at('glowTint'),
    [1, 3, 5].map((i) => parseInt((r.colour ?? '#ffffff').slice(i, i + 2), 16) / 255),
  )
  gl.uniform4fv(at('eraseBox'), r.erase ?? [-1, -1, -1, -1])
  gl.uniform1i(at('particleKind'), names.indexOf(r.particles ?? 'Off'))
  gl.uniform1f(at('particleDensity'), r.density ?? 0.5)
  const ai = r.ai ?? 'Off',
    mode = { Off: 0, Subject: 1, Background: 2, Depth: 3, Focus: 4, Parallax: 5 }[ai]
  const ready = mode === 1 || mode === 2 ? planes.subject : planes.depth
  gl.uniform1i(at('matteMode'), ready ? mode : 0)
  gl.uniform4f(at('matteSettings'), r.edge ?? 0, r.feather ?? 0.1, r.depth ?? 0.6, r.focus ?? 0.8)
  gl.uniform1i(at('backdrop'), ['None', 'Colour', 'Blur', 'Grey'].indexOf(r.backdrop ?? 'None'))
  gl.uniform3fv(
    at('backColour'),
    [1, 3, 5].map((i) => parseInt((r.back ?? '#16181d').slice(i, i + 2), 16) / 255),
  )
  const k = c.length > 1 ? Math.max(0, Math.min(1, (f - c.start) / (c.length - 1))) : 0,
    a = (r.depth ?? 0.6) * 0.09,
    eased = k * k * (3 - 2 * k) * 2 - 1
  if (r.move === 'Slide') gl.uniform4f(at('depthSettings'), a * eased, 0, 0, 0)
  else if (r.move === 'Orbit')
    gl.uniform4f(at('depthSettings'), a * Math.cos(k * 6.283), a * 0.6 * Math.sin(k * 6.283), 0, 0)
  else gl.uniform4f(at('depthSettings'), 0, 0, (r.depth ?? 0.6) * 0.5 * (eased + 1) * -0.5, 0)
  gl.uniform1i(at('pinCount'), pins.length)
  if (pins.length) {
    gl.uniform4fv(
      at('control[0]'),
      pins.flatMap((p) => [p.x, p.y, ...pinAt(p, t)]),
    )
    gl.uniform1fv(
      at('falloff[0]'),
      pins.map((p) => p.r),
    )
  }
}
