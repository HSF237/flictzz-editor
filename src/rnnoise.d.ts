declare module '@jitsi/rnnoise-wasm/dist/rnnoise.js' {
  export default function create(options: { wasmBinary: ArrayBuffer }): Promise<{
    _malloc(n: number): number
    _free(p: number): void
    _rnnoise_create(p: number): number
    _rnnoise_destroy(p: number): void
    _rnnoise_process_frame(s: number, output: number, input: number): number
    HEAPF32: Float32Array
  }>
}
