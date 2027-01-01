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
  out vec2 uv;
  void main(){
    uv=vec2(gl_VertexID & 1, (gl_VertexID >> 1) & 1);
    vec2 pt=(uv-.5)*size;
    float c=cos(angle), s=sin(angle);
    pt=mat2(c,s,-s,c)*pt+offset;
    gl_Position=vec4(pt*vec2(2.,-2.)/viewport,0.,1.);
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
  out vec4 color;
  void main(){
    vec4 tex=texture(source,uv);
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
async function draw({ width, height, layers, ratio }: Picture, read: boolean) {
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
  for (const { clip, w, h, bytes, encoded } of layers) {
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
    gl.uniform2f(u.offset, clip.x / ratio, clip.y / ratio)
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
