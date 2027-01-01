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
  uniform vec2 viewport, size, offset;
  uniform float angle;
  uniform vec3 perspective;
  uniform vec2 tilt;
  out vec2 delta;
  uniform vec4 movement;
  out vec2 uv;
  void main(){
    uv=vec2(gl_VertexID & 1, (gl_VertexID >> 1) & 1);
    vec2 pt=(uv-.5)*size;
    float c=cos(angle), s=sin(angle);
    float z=pt.y*sin(tilt.x);pt.y*=cos(tilt.x);
    float z2=z*cos(tilt.y)-pt.x*sin(tilt.y);pt.x=pt.x*cos(tilt.y)+z*sin(tilt.y);
    float depth=max(.06,1.+(z2+perspective.x-perspective.y)/perspective.z);
    delta=(mat2(c,-s,s,c)*movement.xy+movement.z*pt+movement.w*vec2(-pt.y,pt.x))/max(size,vec2(1.));
    pt=mat2(c,s,-s,c)*pt+offset;
    gl_Position=vec4(pt*vec2(2.,-2.)/viewport,0.,depth);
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
  uniform float opacity;
  in vec2 uv;
  in vec2 delta;
  out vec4 color;
  void main(){
    vec4 tex=texture(source,uv);
    if(length(delta)>.00001){
      for(int i=1;i<8;i++)tex+=texture(source,uv+delta*float(i)/7.);
      tex*=.125;
    }
    color=vec4(tex.rgb,tex.a*opacity);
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
  return { gl, u: uniforms }
}
let ctx: ReturnType<typeof setup>
async function draw({ width, height, layers, ratio, frame = 0 }: Picture, read: boolean) {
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
  for (const { clip: raw, w, h, bytes, encoded } of layers) {
    const clip = sampleClip(raw, frame),
      prev = sampleClip(raw, Math.max(raw.start, frame - 1)),
      b = value(raw, 'blur', frame)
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
    if (encoded) {
      const bmp = await createImageBitmap(
        new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'image/png' }),
        { premultiplyAlpha: 'none', colorSpaceConversion: 'none' },
      )
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bmp)
      bmp.close()
    } else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, bytes)
    const fit = Math.min(width / w, height / h) * clip.scale
    gl.uniform2f(u.size, w * fit, h * fit)
    gl.uniform2f(u.offset, (clip.x - get('cameraX')) / ratio, (clip.y - get('cameraY')) / ratio)
    gl.uniform1f(u.angle, (clip.rotation * Math.PI) / 180)
    gl.uniform1f(u.opacity, clip.opacity)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  }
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
    }
  })
}
