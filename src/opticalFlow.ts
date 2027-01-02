// Dense pyramidal Lucas–Kanade flow on a small greyscale copy of two frames.
// Runs inside the paint worker, without a model or a native library.
type Plane = { w: number; h: number; v: Float32Array }
export function grey(data: Uint8ClampedArray | Uint8Array, w: number, h: number): Plane {
  const v = new Float32Array(w * h)
  for (let i = 0; i < v.length; i++)
    v[i] = (data[4 * i] * 0.299 + data[4 * i + 1] * 0.587 + data[4 * i + 2] * 0.114) / 255
  return { w, h, v }
}
function half({ w, h, v }: Plane): Plane {
  const W = Math.max(1, w >> 1),
    H = Math.max(1, h >> 1),
    out = new Float32Array(W * H)
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const a = 2 * x + 2 * y * w
      const right = 2 * x + 1 < w ? 1 : 0,
        down = 2 * y + 1 < h ? w : 0
      out[x + y * W] = (v[a] + v[a + right] + v[a + down] + v[a + right + down]) / 4
    }
  return { w: W, h: H, v: out }
}
function sample({ w, h, v }: Plane, x: number, y: number) {
  x = x < 0 ? 0 : x > w - 1 ? w - 1 : x
  y = y < 0 ? 0 : y > h - 1 ? h - 1 : y
  const i = x | 0,
    j = y | 0,
    a = x - i,
    b = y - j,
    r = i < w - 1 ? 1 : 0,
    d = j < h - 1 ? w : 0,
    o = i + j * w
  return (v[o] * (1 - a) + v[o + r] * a) * (1 - b) + (v[o + d] * (1 - a) + v[o + d + r] * a) * b
}
function box(src: Float32Array, w: number, h: number, r: number) {
  const tmp = new Float32Array(src.length),
    out = new Float32Array(src.length)
  for (let y = 0; y < h; y++) {
    let s = 0
    for (let x = -r; x < w; x++) {
      if (x + r < w) s += src[x + r + y * w]
      if (x - r - 1 >= 0) s -= src[x - r - 1 + y * w]
      if (x >= 0) tmp[x + y * w] = s
    }
  }
  for (let x = 0; x < w; x++) {
    let s = 0
    for (let y = -r; y < h; y++) {
      if (y + r < h) s += tmp[x + (y + r) * w]
      if (y - r - 1 >= 0) s -= tmp[x + (y - r - 1) * w]
      if (y >= 0) out[x + y * w] = s
    }
  }
  return out
}
/** Motion from a to b in pixels of the input planes, interleaved x and y. */
export function opticalFlow(a: Plane, b: Plane) {
  const A = [a],
    B = [b]
  while (Math.min(A.at(-1)!.w, A.at(-1)!.h) > 14) {
    A.push(half(A.at(-1)!))
    B.push(half(B.at(-1)!))
  }
  let u = new Float32Array(0),
    v = u,
    pw = 0,
    ph = 0
  for (let level = A.length - 1; level >= 0; level--) {
    const p = A[level],
      q = B[level],
      { w, h } = p,
      n = w * h
    const U = new Float32Array(n),
      V = new Float32Array(n)
    if (pw) {
      const P = { w: pw, h: ph, v: u },
        Q = { w: pw, h: ph, v }
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const sx = (x - 0.5) / 2,
            sy = (y - 0.5) / 2
          U[x + y * w] = 2 * sample(P, sx, sy)
          V[x + y * w] = 2 * sample(Q, sx, sy)
        }
    }
    const gx = new Float32Array(n),
      gy = new Float32Array(n)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const o = x + y * w
        gx[o] = (p.v[o + (x < w - 1 ? 1 : 0)] - p.v[o - (x ? 1 : 0)]) / 2
        gy[o] = (p.v[o + (y < h - 1 ? w : 0)] - p.v[o - (y ? w : 0)]) / 2
      }
    const r = 3
    const xx = box(
        gx.map((g) => g * g),
        w,
        h,
        r,
      ),
      yy = box(
        gy.map((g) => g * g),
        w,
        h,
        r,
      ),
      xy = box(
        gx.map((g, i) => g * gy[i]),
        w,
        h,
        r,
      )
    for (let pass = 0; pass < 4; pass++) {
      const bx = new Float32Array(n),
        by = new Float32Array(n)
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const o = x + y * w,
            d = p.v[o] - sample(q, x + U[o], y + V[o])
          bx[o] = gx[o] * d
          by[o] = gy[o] * d
        }
      const sx = box(bx, w, h, r),
        sy = box(by, w, h, r)
      for (let i = 0; i < n; i++) {
        // Regularized solve. Flat areas keep the motion found at the coarser level.
        const a1 = xx[i] + 0.0012,
          c1 = yy[i] + 0.0012,
          det = a1 * c1 - xy[i] * xy[i]
        const du = (c1 * sx[i] - xy[i] * sy[i]) / det,
          dv = (a1 * sy[i] - xy[i] * sx[i]) / det
        U[i] += du > 2 ? 2 : du < -2 ? -2 : du
        V[i] += dv > 2 ? 2 : dv < -2 ? -2 : dv
      }
    }
    // Small average removes isolated wrong matches before the next level.
    const area = box(new Float32Array(n).fill(1), w, h, 1)
    u = box(U, w, h, 1).map((x, i) => x / area[i])
    v = box(V, w, h, 1).map((x, i) => x / area[i])
    pw = w
    ph = h
  }
  const out = new Float32Array(2 * u.length)
  for (let i = 0; i < u.length; i++) {
    out[2 * i] = u[i]
    out[2 * i + 1] = v[i]
  }
  return out
}
