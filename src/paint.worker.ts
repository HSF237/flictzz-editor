import { studioGL, studioUniforms } from './stageShader'
import { pose, pinAt, zoomAt } from './rig'
import { maskBitmap, warp } from './cutout'
import { local } from './motion'
import { filters, blendCode } from './filters'
import { blends } from './look'
import { glyphs } from './glyphs'
import { sampleClip, value } from './motion'
import type { Picture } from './shared'
const surface = new OffscreenCanvas(2, 2)
function setup() {
  const gl = surface.getContext('webgl2', {
    alpha: false,
    antialias: false,
    preserveDrawingBuffer: true,
  })
  if (!gl) throw Error('WebGL2 unavailable. Check the graphics driver and restart.')
  function shader(type: number, source: string) {
    const s = gl!.createShader(type)!
    gl!.shaderSource(s, source)
    gl!.compileShader(s)
    if (!gl!.getShaderParameter(s, gl!.COMPILE_STATUS)) throw Error(gl!.getShaderInfoLog(s)!)
    return s
  }
  const program = gl.createProgram()!
  gl.attachShader(
    program,
    shader(
      gl.VERTEX_SHADER,
      `#version 300 es
  uniform vec2 viewport, size, offset, pivot;uniform bool pinned;uniform mat3 corners;
  uniform float angle;
  uniform vec3 perspective;
  uniform vec2 tilt;
  out vec2 delta;
  uniform vec4 movement;
  out vec2 uv;
  void main(){
    uv=vec2(gl_VertexID & 1, (gl_VertexID >> 1) & 1);
    vec2 pt=(uv-.5-pivot)*size;
    float c=cos(angle), s=sin(angle);
    float z=pt.y*sin(tilt.x);pt.y*=cos(tilt.x);
    float z2=z*cos(tilt.y)-pt.x*sin(tilt.y);pt.x=pt.x*cos(tilt.y)+z*sin(tilt.y);
    float depth=max(.06,1.+(z2+perspective.x-perspective.y)/perspective.z);
    delta=(mat2(c,-s,s,c)*movement.xy+movement.z*pt+movement.w*vec2(-pt.y,pt.x))/max(size,vec2(1.));
    pt=mat2(c,s,-s,c)*pt+offset+pivot*size;
    gl_Position=vec4(pt*vec2(2.,-2.)/viewport,0.,depth);
    if(pinned){vec3 h=corners*vec3(uv,1.);gl_Position=vec4((2.*h.xy-h.zz)*vec2(1.,-1.),0.,h.z);}
  }`,
    ),
  )
  gl.attachShader(
    program,
    shader(
      gl.FRAGMENT_SHADER,
      `#version 300 es
  precision highp float;
  uniform sampler2D source;
  ${blendCode}
  uniform float opacity, relight;uniform vec3 green;uniform sampler2D matte,manual;uniform bool cut,pen;
  ${studioGL}
  in vec2 uv;
  in vec2 delta;
  out vec4 color;
  void main(){
    vec2 pt=distort(uv);
    vec4 tex=texture(source,pt);
    if(length(delta)>.00001){
      for(int i=1;i<8;i++)tex+=texture(source,pt+delta*float(i)/7.);
      tex*=.125;
    }
    tex=cleanup(pt,tex);
    if(green.x>=0.){float diff=tex.g-max(tex.r,tex.b);tex.a*=1.-smoothstep(green.x,green.x+max(.001,green.y),diff);tex.g-=max(0.,diff)*green.z;}
    if(cut)tex.a*=texture(matte,uv).r;
    if(pen){vec4 m=texture(manual,uv);tex.a=mix(tex.a*m.g*m.a,1.,m.r-m.g);}
    tex.rgb*=relight;
    if(blend>0)tex.rgb=mode(texelFetch(background,ivec2(gl_FragCoord.xy),0).rgb,tex.rgb);color=vec4(tex.rgb,tex.a*opacity);
  }`,
    ),
  )
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program)!)
  gl.useProgram(program)
  const at = (s: string) => gl.getUniformLocation(program, s)
  const uniforms = {
    viewport: at('viewport'),
    size: at('size'),
    offset: at('offset'),
    angle: at('angle'),
    perspective: at('perspective'),
    tilt: at('tilt'),
    movement: at('movement'),
    opacity: at('opacity'),
  }
  const tex = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, tex)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  gl.enable(gl.BLEND)
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)
  gl.uniform1i(at('background'), 1)
  const extra = (unit: number) => {
    gl.activeTexture(unit)
    const t = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, t)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
    return t
  }
  const background = extra(gl.TEXTURE1),
    trail = extra(gl.TEXTURE3),
    matte = extra(gl.TEXTURE4),
    manual = extra(gl.TEXTURE5)
  gl.uniform1i(at('matte'), 4)
  gl.uniform1i(at('manual'), 5)
  gl.activeTexture(gl.TEXTURE0)
  return {
    gl,
    u: uniforms,
    tex: tex!,
    at,
    matte,
    manual,
    background,
    trail,
    program,
    blend: at('blend'),
    compare: comparison(gl, shader),
    process: filters(gl, shader),
  }
}
let ctx: ReturnType<typeof setup>
async function draw({ width, height, layers, ratio, frame = 0, comparison }: Picture, read: boolean) {
  if (!ctx) ctx = setup()
  const { gl, u } = ctx
  if (surface.width !== width || surface.height !== height) {
    surface.width = width
    surface.height = height
  }
  if (gl.isContextLost()) throw Error('Graphics context lost. Restart to resume the job.')
  gl.viewport(0, 0, width, height)
  gl.clearColor(0, 0, 0, 1)
  gl.clear(gl.COLOR_BUFFER_BIT)
  gl.uniform2f(u.viewport, width, height)
  for (const { clip: raw, w, h, bytes, bitmap, encoded, echo, mask, parent, previousParent } of layers) {
    if (raw.rig?.controller) continue
    const clip = pose(raw, frame, width * ratio, height * ratio, parent),
      prev = pose(raw, Math.max(raw.start, frame - 1), width * ratio, height * ratio, previousParent),
      zoom = zoomAt(raw, frame, width * ratio, height * ratio),
      b = Math.max(zoom.blur, value(raw, 'blur', frame))
    const { at } = ctx
    studioUniforms(gl, at, raw, frame, zoom.warp)
    const idx = Math.min(clip.pin?.length ?? 0, Math.max(1, local(raw, frame) + 1)) - 1
    const pin = clip.pin?.[idx],
      prevPin = clip.pin?.[Math.max(0, idx - 1)]
    gl.uniform1i(at('pinned'), pin?.points.length === 4 ? 1 : 0)
    gl.uniform1f(
      at('relight'),
      pin ? Math.max(0.5, Math.min(1.5, (pin.light + 40) / (clip.pin![0].light + 40))) : 1,
    )
    if (pin?.points.length === 4) gl.uniformMatrix3fv(at('corners'), false, warp(pin.points))
    if (pin?.points.length === 1) {
      clip.x += (pin.points[0][0] - 0.5) * width * ratio
      clip.y += (pin.points[0][1] - 0.5) * height * ratio
    }
    const gr = clip.green
    gl.uniform3f(at('green'), gr?.threshold ?? -1, gr?.softness ?? 0, gr?.spill ?? 0)
    gl.uniform1i(at('cut'), mask ? 1 : 0)
    gl.uniform1i(at('pen'), clip.masks?.length ? 1 : 0)
    if (mask) {
      const bmp = await createImageBitmap(new Blob([mask as Uint8Array<ArrayBuffer>]))
      gl.activeTexture(gl.TEXTURE4)
      gl.bindTexture(gl.TEXTURE_2D, ctx.matte)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bmp)
      bmp.close()
    }
    if (clip.masks?.length) {
      const canvas = maskBitmap(clip, local(clip, frame), Math.min(1920, w), Math.min(1920, h))
      gl.activeTexture(gl.TEXTURE5)
      gl.bindTexture(gl.TEXTURE_2D, ctx.manual)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas)
    }
    const get = (k: import('./motion').Channel) => value(raw, k, frame)
    gl.uniform3f(u.perspective, get('z') / ratio, get('cameraZ') / ratio, Math.max(width, height))
    gl.uniform2f(u.tilt, (get('tilt') * Math.PI) / 180, (get('yaw') * Math.PI) / 180)
    gl.uniform4f(
      u.movement,
      ((clip.x - prev.x) * b) / ratio,
      ((clip.y - prev.y) * b) / ratio,
      (b * (clip.scale - prev.scale)) / clip.scale,
      (b * (clip.rotation - prev.rotation) * Math.PI) / 180,
    )
    if (pin && prevPin) {
      const dx = prevPin.points[0][0] - pin.points[0][0],
        dy = prevPin.points[0][1] - pin.points[0][1]
      gl.uniform4f(u.movement, dx * width * 0.5, dy * height * 0.5, 0, 0)
    }
    const blend = blends.options.indexOf(clip.blend ?? 'Normal')
    gl.uniform1i(ctx.blend, blend)
    if (blend) {
      gl.activeTexture(gl.TEXTURE1)
      gl.bindTexture(gl.TEXTURE_2D, ctx.background)
      gl.copyTexImage2D(gl.TEXTURE_2D, 0, gl.RGB, 0, 0, width, height, 0)
    }
    if (echo) {
      gl.activeTexture(gl.TEXTURE3)
      gl.bindTexture(gl.TEXTURE_2D, ctx.trail)
      const prev = await createImageBitmap(new Blob([echo as Uint8Array<ArrayBuffer>]))
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, prev)
      prev.close()
    }
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, ctx.tex)
    let tw = w,
      th = h
    if (clip.title) {
      const glyph = await glyphs(clip.title, w, h, frame - clip.start + (clip.base ?? 0))
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, glyph)
    } else if (bitmap) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bitmap)
    } else if (encoded) {
      const bmp = await createImageBitmap(
        new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'image/png' }),
        { premultiplyAlpha: 'none', colorSpaceConversion: 'none' },
      )
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bmp)
      tw = bmp.width
      th = bmp.height
      bmp.close()
    } else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, bytes)
    ctx.process(clip, frame, tw, th, ctx.tex)
    gl.useProgram(ctx.program)
    gl.viewport(0, 0, width, height)
    const fit = Math.min(width / w, height / h) * clip.scale
    gl.uniform2f(u.size, w * fit * (clip.rig?.stretchX ?? 1), h * fit * (clip.rig?.stretchY ?? 1))
    gl.uniform2f(at('pivot'), clip.rig?.anchorX ?? 0, clip.rig?.anchorY ?? 0)
    gl.uniform2f(u.offset, clip.x / ratio, clip.y / ratio)
    gl.uniform1f(u.angle, (clip.rotation * Math.PI) / 180)
    gl.uniform1f(u.opacity, clip.opacity)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  }
  if (comparison) await ctx.compare(comparison)
  if (gl.getError() !== gl.NO_ERROR) throw Error('WebGL failed. Reduce the project or media dimensions.')
  if (!read) return surface.transferToImageBitmap()
  const data = new Uint8Array(width * height * 4)
  gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, data)
  return data
}
let queue = Promise.resolve()
self.onmessage = ({ data: { id, pic, read } }) => {
  queue = queue.then(async () => {
    try {
      const result = await draw(pic, read)
      self.postMessage(
        { id, result },
        { transfer: [result instanceof Uint8Array ? result.buffer : result] },
      )
    } catch (e) {
      self.postMessage({ id, error: String(e) })
    } finally {
      for (const layer of pic.layers) layer.bitmap?.close()
    }
  })
}
function comparison(gl: WebGL2RenderingContext, shader: (t: number, s: string) => WebGLShader) {
  const prog = gl.createProgram()!
  gl.attachShader(
    prog,
    shader(
      gl.VERTEX_SHADER,
      `#version 300 es
 out vec2 uv;void main(){uv=vec2(gl_VertexID&1,(gl_VertexID>>1)&1);gl_Position=vec4(uv*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);}`,
    ),
  )
  gl.attachShader(
    prog,
    shader(
      gl.FRAGMENT_SHADER,
      `#version 300 es
 precision highp float;uniform int style;uniform sampler2D editFrame,studyFrame;in vec2 uv;out vec4 color;
 void main(){
 vec2 q=uv;if(style==1){q=vec2(fract(uv.x*2.),(uv.y-.5)*2.+.5);if(q.y<0.||q.y>1.){color=vec4(0.,0.,0.,1.);return;}}
 vec4 a=texture(editFrame,vec2(q.x,1.-q.y)),b=texture(studyFrame,q);
 color=style==3?vec4(abs(a.rgb-b.rgb),1.):uv.x<.5?a:b;
 }`,
    ),
  )
  gl.linkProgram(prog)
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(prog)!)
  const textures = [gl.createTexture(), gl.createTexture()]
  return async (pic: NonNullable<Picture['comparison']>) => {
    const bmp = await createImageBitmap(new Blob([pic.bytes as Uint8Array<ArrayBuffer>]))
    const old = gl.getParameter(gl.CURRENT_PROGRAM)
    gl.useProgram(prog)
    for (let j = 0; j < 2; j++) {
      gl.activeTexture(gl.TEXTURE6 + j)
      gl.bindTexture(gl.TEXTURE_2D, textures[j])
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
      if (j) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bmp)
      else
        gl.copyTexImage2D(
          gl.TEXTURE_2D,
          0,
          gl.RGB,
          0,
          0,
          gl.drawingBufferWidth,
          gl.drawingBufferHeight,
          0,
        )
      gl.uniform1i(gl.getUniformLocation(prog, j ? 'studyFrame' : 'editFrame'), 6 + j)
    }
    bmp.close()
    gl.uniform1i(
      gl.getUniformLocation(prog, 'style'),
      pic.mode === 'Side by side' ? 1 : pic.mode === 'Split' ? 2 : 3,
    )
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    gl.activeTexture(gl.TEXTURE0)
    gl.useProgram(old)
  }
}
