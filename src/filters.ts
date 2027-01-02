import { isGraph, kinds, transitions, type Fx } from './look'
import { levelAt } from './react'
import { interpolate, local } from './motion'
import type { Clip } from './model'
export const blendCode = `
uniform sampler2D background;
uniform int blend;
float lum(vec3 c){return dot(c,vec3(.3,.59,.11));}
float sat(vec3 c){return max(max(c.r,c.g),c.b)-min(min(c.r,c.g),c.b);}
vec3 luma(vec3 c,float l){
 c+=l-lum(c);float n=min(min(c.x,c.y),c.z),x=max(max(c.x,c.y),c.z);
 if(n<0.)c=l+(c-l)*l/max(.0001,l-n);
 if(x>1.)c=l+(c-l)*(1.-l)/max(.0001,x-l);
 return c;
}
vec3 vivid(vec3 b,vec3 s){return mix(1.-(1.-b)/max(vec3(.001),2.*s),b/max(vec3(.001),2.-2.*s),step(.5,s));}
vec3 mode(vec3 b,vec3 s){
 switch(blend){
 case 1:return b*s;case 2:return b+s-b*s;case 3:return mix(2.*b*s,1.-2.*(1.-b)*(1.-s),step(.5,b));
 case 4:return min(b,s);case 5:return max(b,s);case 6:return b/max(vec3(.001),1.-s);case 7:return 1.-(1.-b)/max(vec3(.001),s);
 case 8:return mix(2.*b*s,1.-2.*(1.-b)*(1.-s),step(.5,s));
 case 9:return mix(b-(1.-2.*s)*b*(1.-b),b+(2.*s-1.)*(mix(((16.*b-12.)*b+4.)*b,sqrt(b),step(.25,b))-b),step(.5,s));
 case 10:return abs(s-b);case 11:return b+s-2.*b*s;case 12:return luma(s*sat(b)/max(.001,sat(s)),lum(b));
 case 13:return luma(b*sat(s)/max(.001,sat(b)),lum(b));case 14:return luma(s,lum(b));case 15:return luma(b,lum(s));
 case 16:return b+s;case 17:return b-s;case 18:return b/max(vec3(.001),s);case 19:return b+s-1.;case 20:return b+2.*s-1.;
 case 21:return vivid(b,s);case 22:return mix(min(b,s*2.),max(b,2.*s-1.),step(.5,s));case 23:return step(.5,vivid(b,s));
 case 24:return lum(s)<lum(b)?s:b;case 25:return lum(s)>lum(b)?s:b;default:return s;}
}`
const fs = `#version 300 es
precision highp float;
precision highp sampler3D;
uniform sampler2D src,trail,other,matte,manual;
uniform int mixMode,only;
uniform sampler3D cube;
uniform int op;
uniform vec3 tint;
uniform float a,t,angle;
in vec2 p;out vec4 col;
float hash(vec2 x){return fract(sin(dot(x,vec2(41.79,73.45)))*43758.54);}
vec4 at(vec2 x){return texture(src,clamp(x,0.,1.))*step(max(abs(x.x-.5),abs(x.y-.5)),.5);}
mat2 rot(float x){return mat2(cos(x),sin(x),-sin(x),cos(x));}
void main(){
 vec4 c=at(p);vec2 q=p-.5,d=vec2(cos(angle),sin(angle));float r=length(q),l=dot(c.rgb,vec3(.299,.587,.114)),noise=hash(floor(p*vec2(1050.,720.))+t);
 col=c;
 if(op==0||op==1||op==17||op==18){
 vec4 sum=vec4(0.);float m=0.;
 for(int i=0;i<16;i++){
 float u=float(i)*.3927;vec4 z=at(p+vec2(cos(u),sin(u))*(.003+.017*a)*(i%2==0?1.:.52)-(op==18?vec2(.018):vec2(0.)));
 sum+=z*vec4(z.aaa,1.);m=max(m,max(z.a-c.a,length(c.rgb-z.rgb)));}
 sum/=16.;
 if(op==17)col=mix(c,vec4(tint,1.),min(1.,m*2.*a));
 else if(op==18)col=vec4(mix(tint*.12,c.rgb,c.a),c.a+(1.-c.a)*sum.a*a);
 else col=vec4(c.rgb+a*(op==0?sum.rgb:max(vec3(0.),sum.rgb-.55)*2.),max(c.a,sum.a*a));
 }
 else if(op==2)col.rgb+=a*(noise-.5)*.5;
 else if(op==3||op==4){vec2 v=(op==3?q*dot(q,q):d)*a*.06;col.rb=vec2(at(p+v).r,at(p-v).b);}
 else if(op==5){vec2 x=p*mix(200.,40.,a);col.rgb=mix(c.rgb,vec3(smoothstep(.48*(1.-l),.48*(1.-l)+.06,length(fract(x)-.5))),a);}
 else if(op==6||op==7||op==13){
 float row=hash(vec2(floor(p.y*(op==13?18.:200.)),floor(t*.4)));
 vec2 x=op==7?.5+q*(1.+.36*a*r*r):p+vec2(a*(row-.5)*(op==6?.025:.3)*step(.75,row),0.);
 col=at(x);col.r=at(x+vec2(.006*a,0.)).r;
 if(op!=13)col.rgb*=1.-a*(.12+.13*sin(p.y*1600.)+.12*noise);
 }
 else if(op==8||op==9){vec2 v=q-vec2(.36*sin(t*.023),.19);float b=op==8?exp(-abs(v.x+.16*v.y)*6.):.022/(length(v)+.012)+.38*exp(-abs(v.y)*140.)+.4*exp(-abs(length(v)-.18)*150.);col.rgb+=tint*a*b;}
 else if(op>=10&&op<=12){col=vec4(0.);for(int i=0;i<12;i++){float u=(float(i)/11.-.5)*a;col+=at(op==10?.5+rot(.36*u)*q:op==11?p+q*u*.45:p+d*u*.14)/12.;}}
 else if(op==14){float n=1./(.001+.048*a);col=at((floor(p*n)+.5)/n);}
 else if(op==15)col=at(.5+rot(a*5.*exp(-r*5.))*q);
 else if(op==16)col=mix(c,at(vec2(.5-abs(q.x),p.y)),a);
 else if(op==19)col=mix(c,texture(trail,p),a*.8);
 else if(op==20||op==38){vec2 cell=floor((p+sin(p.yx*60.)*.012)*13.);float k=hash(cell);col=at(p-a*(q*(.4+k)+vec2(k-.5,a*k)));col.a*=1.-a*k;}
 else if(op==21){float u=6.283*(a-.5);vec3 axis=normalize(vec3(1.));col.rgb=c.rgb*cos(u)+cross(axis,c.rgb)*sin(u)+axis*dot(axis,c.rgb)*(1.-cos(u));}
 else if(op==22)col.rgb=mix(vec3(l),c.rgb,2.*a);
 else if(op==23)col.rgb=pow(c.rgb,vec3(exp2(2.-4.*a)));
 else if(op>=24&&op<=27)col.rgb+=a*(tint-.5)*(op==24?1.-l:op==25?4.*l*(1.-l):op==26?l:1.);
 else if(op==28)col.rgb*=exp2(6.*a-3.);
 else if(op==30)col=mix(c,vec4(1.),a);
 else if(op==31)col=at(fract(p+vec2(a*a,0.)));
 else if(op==32)col=at(.5+q*(1.-a*.96));
 else if(op==33)col=at(.5+rot(a*3.14)*q);
 else if(op==34)col=at(p+a*.12*vec2(sin(t*2.),cos(t*2.)));
 else if(op==35)col.rgb+=vec3(2.,1.,.4)*a*a*(2.+noise);
 else if(op==36||op==37){vec2 k=op==36?vec2(max(.001,1.-max(0.,a-.8)*5.),max(.002,1.-a*1.25)):vec2(max(.001,1.-a));col=at(.5+q/k);if(op==36)col+=vec4(1.)*smoothstep(.65,.85,a)*(1.-smoothstep(.86,1.,a))*exp(-abs(q.y)*200.);}
 else if(op==40){float n=float(textureSize(cube,0).x);col.rgb=texture(cube,(c.rgb*(n-1.)+.5)/n).rgb;}
 else if(op==41)col.rgb*=tint;
 else if(op==50){vec2 s=1./vec2(textureSize(src,0));vec3 near=vec3(0.),far=vec3(0.);for(int i=0;i<8;i++){float u=float(i)*.7854;vec2 o=vec2(cos(u),sin(u));near+=at(p+o*s*1.2).rgb;far+=at(p+o*s*6.).rgb;}vec3 d=(c.rgb-near/8.)*2.4+(c.rgb-far/8.)*.7;col.rgb=c.rgb+clamp(d,-.3,.3)*a;}
 else if(op==29){vec4 o=texture(other,p);vec3 b=mixMode==0?o.rgb:mixMode==1?c.rgb+o.rgb:mixMode==2?1.-(1.-c.rgb)*(1.-o.rgb):mixMode==3?c.rgb*o.rgb:max(c.rgb,o.rgb);col=mix(c,vec4(b,mixMode==0?o.a:max(c.a,o.a)),a);}
 if(only>0){float m=only==3?texture(manual,p).g:texture(matte,p).r;if(only==2)m=1.-m;col=mix(c,col,smoothstep(.3,.7,m));}
}`
export function filters(gl: WebGL2RenderingContext, shader: (t: number, s: string) => WebGLShader) {
  const program = gl.createProgram()!
  gl.attachShader(
    program,
    shader(
      gl.VERTEX_SHADER,
      `#version 300 es
 out vec2 p;void main(){p=vec2(gl_VertexID&1,(gl_VertexID>>1)&1);gl_Position=vec4(p*2.-1.,0.,1.);}`,
    ),
  )
  gl.attachShader(program, shader(gl.FRAGMENT_SHADER, fs))
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program)!)
  const uniform = (k: string) => gl.getUniformLocation(program, k)
  const fb = gl.createFramebuffer(),
    tmp = [gl.createTexture()!, gl.createTexture()!],
    cube = gl.createTexture()
  const dims = [0, 0]
  const pool: { tex: WebGLTexture; size: number }[] = []
  return (
    clip: Clip,
    f: number,
    w: number,
    h: number,
    tex: WebGLTexture,
    masks: { subject: boolean; shape: boolean } = { subject: false, shape: false },
  ) => {
    const list = clip.effects ?? [],
      tr = clip.transition
    if (!list.length && !tr && !clip.lut && !clip.balance) return
    gl.disable(gl.BLEND)
    gl.useProgram(program)
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb)
    gl.viewport(0, 0, w, h)
    gl.uniform1i(uniform('cube'), 2)
    gl.uniform1i(uniform('trail'), 3)
    gl.uniform1i(uniform('matte'), 4)
    gl.uniform1i(uniform('manual'), 5)
    gl.uniform1i(uniform('other'), 12)
    gl.uniform1i(uniform('only'), 0)
    gl.uniform1f(uniform('t'), f)
    let i = 0,
      prev = tex
    function run(op: number, a: number, tint: number[], angle = 0, node?: WebGLTexture) {
      const next = node ?? tmp[i]
      gl.bindTexture(gl.TEXTURE_2D, next)
      if (!node && dims[i] !== w * 100000 + h) {
        dims[i] = w * 100000 + h
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
      }
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, next, 0)
      gl.bindTexture(gl.TEXTURE_2D, prev)
      gl.uniform1i(uniform('op'), op)
      gl.uniform1f(uniform('a'), a)
      gl.uniform3fv(uniform('tint'), tint)
      gl.uniform1f(uniform('angle'), (angle * Math.PI) / 180)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
      prev = next
      if (!node) i = 1 - i
    }
    if (clip.lut) {
      const { size: n, data } = clip.lut
      gl.activeTexture(gl.TEXTURE2)
      gl.bindTexture(gl.TEXTURE_3D, cube)
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
      gl.texImage3D(
        gl.TEXTURE_3D,
        0,
        gl.RGB8,
        n,
        n,
        n,
        0,
        gl.RGB,
        gl.UNSIGNED_BYTE,
        Uint8Array.from(data, (x) => Math.round(x * 255)),
      )
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
      gl.activeTexture(gl.TEXTURE0)
      run(40, 1, [1, 1, 1])
    }
    if (clip.balance) run(41, 1, clip.balance)
    const time = local(clip, f)
    function effect(fx: Fx, node?: WebGLTexture) {
      const only =
        fx.mask === 'Subject' && masks.subject
          ? 1
          : fx.mask === 'Background' && masks.subject
            ? 2
            : fx.mask === 'Shape' && masks.shape
              ? 3
              : 0
      gl.uniform1i(uniform('only'), only)
      gl.uniform1i(
        uniform('mixMode'),
        ['Mix', 'Add', 'Screen', 'Multiply', 'Lighten'].indexOf(fx.mode ?? 'Mix'),
      )
      const drive = fx.react ? fx.react.amount * levelAt(fx.react.levels, time) : 0
      const kind = kinds.options.indexOf(fx.type)
      run(
        // 30–41 belong to transitions, LUT and colour matching.
        kind < 30 ? kind : kind + 20,
        Math.max(0, Math.min(1, interpolate(fx.keys, time, fx.amount) + drive)),
        [1, 3, 5].map((n) => parseInt((fx.colour ?? '#ff8742').slice(n, n + 2), 16) / 255),
        fx.angle,
        node,
      )
    }
    if (!isGraph(list)) for (const fx of list) effect(fx)
    else {
      // Keep every used node's image. Later nodes may read any of them.
      const root = prev,
        marked = list.findLastIndex((x) => x.out),
        last = marked < 0 ? list.length - 1 : marked,
        used = new Set<number>()
      const visit = (n: number) => {
        if (n < 0 || used.has(n)) return
        used.add(n)
        visit(list[n].in ?? n - 1)
        if (list[n].type === 'Merge') visit(list[n].with ?? -1)
      }
      visit(last)
      const images = new Map<number, WebGLTexture>([[-1, root]])
      let slot = 0
      for (const n of [...used].sort((a, b) => a - b)) {
        const item = (pool[slot] ??= { tex: gl.createTexture()!, size: 0 })
        slot++
        if (item.size !== w * 100000 + h) {
          item.size = w * 100000 + h
          gl.bindTexture(gl.TEXTURE_2D, item.tex)
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
        }
        if (list[n].type === 'Merge') {
          gl.activeTexture(gl.TEXTURE12)
          gl.bindTexture(gl.TEXTURE_2D, images.get(list[n].with ?? -1)!)
          gl.activeTexture(gl.TEXTURE0)
        }
        prev = images.get(list[n].in ?? n - 1)!
        effect(list[n], item.tex)
        images.set(n, item.tex)
      }
      gl.activeTexture(gl.TEXTURE12)
      gl.bindTexture(gl.TEXTURE_2D, null)
      gl.activeTexture(gl.TEXTURE0)
      prev = images.get(last)!
    }
    gl.uniform1i(uniform('only'), 0)
    if (tr) {
      const a = 1 - (tr.edge === 'In' ? f - clip.start : clip.start + clip.length - 1 - f) / tr.frames
      if (a > 0) run(30 + transitions.options.indexOf(tr.type), a, [1, 1, 1])
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.bindTexture(gl.TEXTURE_2D, prev)
    gl.enable(gl.BLEND)
  }
}
