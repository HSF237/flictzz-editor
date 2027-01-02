import { grey, opticalFlow } from './opticalFlow'
import type { Clip } from './model'
import type { Layer } from './shared'
import { reactAt } from './react'
import { local } from './motion'
export const historyCount = 5
const patterns = ['Rows', 'Columns', 'Radial', 'Bright']
const fs = `#version 300 es
precision highp float;
uniform sampler2D now, following, history, motion;
uniform float between, flowBlur, echo, displace;
uniform int trail, pattern;
uniform bool hasNext, hasPast, tween;
in vec2 p; out vec4 col;
vec4 old(int i, vec2 q){
  // Five tiles in a 3 by 2 atlas. Stay half a texel inside each tile.
  vec2 half_ = vec2(1.5,1.)/vec2(textureSize(history,0));
  q = clamp(q, half_, 1.-half_);
  return texture(history, (vec2(float(i%3), float(i/3)) + q) / vec2(3.,2.));
}
vec4 current(vec2 q){
  if(!tween) return texture(now,q);
  vec2 f = texture(motion,q).rg;
  f = texture(motion, q-f*between).rg;
  vec4 a = texture(now, q-f*between), b = texture(following, q+f*(1.-between));
  float wrong = smoothstep(.16,.42,length(a.rgb-b.rgb));
  // Uncovered areas exist in one of the two images only, so use the closer one.
  return mix(mix(a,b,between), between<.5?a:b, wrong);
}
void main(){
  vec4 c = current(p);
  if(hasNext && flowBlur>0.){
    vec2 f = texture(motion,p).rg;
    if(length(f)>.0004){
      vec4 sum = vec4(0.);
      for(int i=0;i<14;i++) sum += current(clamp(p + f*(float(i)/13.-.5)*flowBlur*2.2, 0., 1.));
      c = sum/14.;
    }
  }
  if(hasPast && displace>0.){
    float m = pattern==0 ? p.y : pattern==1 ? p.x : pattern==2 ? min(1.,length(p-.5)*1.5) : dot(c.rgb,vec3(.299,.587,.114));
    float k = m*displace*5.;
    int i = int(floor(k));
    vec4 a = i==0 ? c : old(i-1,p), b = i>=5 ? old(4,p) : old(i,p);
    c = mix(a,b,fract(k));
  }
  if(hasPast && echo>0.){
    if(trail==0){ for(int i=0;i<5;i++){ vec4 o=old(i,p); float w=pow(echo,float(i)*.7+.45); c=vec4(max(c.rgb,o.rgb*w),max(c.a,o.a*w)); } }
    else { float w=1.; vec4 sum=c; for(int i=0;i<5;i++){ float a=pow(echo,float(i)+1.); sum+=old(i,p)*a; w+=a; } c=sum/w; }
  }
  col=c;
}`
async function image(src: { bitmap?: ImageBitmap; bytes?: Uint8Array }) {
  return src.bitmap ?? createImageBitmap(new Blob([src.bytes as Uint8Array<ArrayBuffer>]))
}
export function timePass(gl: WebGL2RenderingContext, shader: (t: number, s: string) => WebGLShader) {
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
  const at = (s: string) => gl.getUniformLocation(program, s),
    fb = gl.createFramebuffer()
  const make = (unit: number) => {
    gl.activeTexture(gl.TEXTURE0 + unit)
    const t = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, t)
    for (const [k, v] of [
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
      [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    ])
      gl.texParameteri(gl.TEXTURE_2D, k, v)
    return t
  }
  const following = make(8),
    history = make(9),
    motion = make(10),
    target = make(0)
  const small = new OffscreenCanvas(2, 2),
    atlas = new OffscreenCanvas(2, 2)
  const pixels = (img: CanvasImageSource, w: number, h: number) => {
    if (small.width !== w) small.width = w
    if (small.height !== h) small.height = h
    const g = small.getContext('2d', { willReadFrequently: true })!
    g.drawImage(img, 0, 0, w, h)
    return grey(g.getImageData(0, 0, w, h).data, w, h)
  }
  let size = 0
  /** Returns the texture holding the processed image, or undefined when nothing applies. */
  return async (layer: Layer, c: Clip, f: number, source: WebGLTexture, now?: CanvasImageSource) => {
    const r = c.rig,
      { next, past } = layer
    const echo = Math.min(0.97, Math.max(0, (r?.echo ?? 0) + reactAt(c, 'echo', local(c, f)))),
      useNext = !!next && !!now
    const hasPast = !!(layer.atlas || past?.length) && (echo > 0 || (r?.time ?? 0) > 0)
    if (!useNext && !hasPast) return
    const { w, h } = layer
    if (useNext) {
      const img = await image(next)
      const scale = Math.min(1, 144 / Math.max(w, h)),
        fw = Math.max(8, Math.round(w * scale)),
        fh = Math.max(8, Math.round(h * scale))
      const field = opticalFlow(pixels(now!, fw, fh), pixels(img, fw, fh))
      for (let i = 0; i < field.length; i += 2) {
        field[i] /= fw
        field[i + 1] /= fh
      }
      gl.activeTexture(gl.TEXTURE8)
      gl.bindTexture(gl.TEXTURE_2D, following)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img)
      gl.activeTexture(gl.TEXTURE10)
      gl.bindTexture(gl.TEXTURE_2D, motion)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG16F, fw, fh, 0, gl.RG, gl.FLOAT, field)
      if (!next.bitmap) img.close()
    }
    if (hasPast) {
      gl.activeTexture(gl.TEXTURE9)
      gl.bindTexture(gl.TEXTURE_2D, history)
      if (layer.atlas) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, layer.atlas)
      else {
        const g = atlas.getContext('2d')!
        for (let i = 0; i < historyCount; i++) {
          const img = await image({ bytes: past![Math.min(i, past!.length - 1)] })
          if (!i) {
            atlas.width = img.width * 3
            atlas.height = img.height * 2
          }
          g.drawImage(
            img,
            ((i % 3) * atlas.width) / 3,
            (Math.floor(i / 3) * atlas.height) / 2,
            atlas.width / 3,
            atlas.height / 2,
          )
          img.close()
        }
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas)
      }
    }
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, target)
    if (size !== w * 100000 + h) {
      size = w * 100000 + h
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
    }
    gl.disable(gl.BLEND)
    gl.useProgram(program)
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target, 0)
    gl.viewport(0, 0, w, h)
    gl.bindTexture(gl.TEXTURE_2D, source)
    gl.uniform1i(at('now'), 0)
    gl.uniform1i(at('following'), 8)
    gl.uniform1i(at('history'), 9)
    gl.uniform1i(at('motion'), 10)
    gl.uniform1i(at('hasNext'), useNext ? 1 : 0)
    gl.uniform1i(at('hasPast'), hasPast ? 1 : 0)
    gl.uniform1i(at('tween'), useNext && c.smooth && next.t > 0.001 ? 1 : 0)
    gl.uniform1f(at('between'), next?.t ?? 0)
    gl.uniform1f(at('flowBlur'), r?.flow ?? 0)
    gl.uniform1f(at('echo'), echo)
    gl.uniform1f(at('displace'), r?.time ?? 0)
    gl.uniform1i(at('trail'), r?.trail === 'Ghost' ? 1 : 0)
    gl.uniform1i(at('pattern'), patterns.indexOf(r?.pattern ?? 'Rows'))
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.enable(gl.BLEND)
    return target
  }
}
