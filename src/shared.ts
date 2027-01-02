import type { Clip, Media, Project, Rate, Command } from './model'
export type Asset = { info: Media; file: string; key: string; rate: Rate }
export type Snapshot = { p: Project; assets: Record<string, Asset> }
export type Plane = { w: number; h: number; data: Uint8Array }
export type Layer = {
  parent?: import('./rig').Parent
  previousParent?: import('./rig').Parent
  bitmap?: ImageBitmap
  mask?: Uint8Array
  echo?: Uint8Array
  /** Earlier source images, newest first. The browser sends them packed in one 3 × 2 atlas. */
  past?: Uint8Array[]
  atlas?: ImageBitmap
  /** Following source image for optical flow. `t` is the position between the two. */
  next?: { bitmap?: ImageBitmap; bytes?: Uint8Array; t: number }
  subject?: Plane
  depth?: Plane
  clip: Clip
  w: number
  h: number
  encoded: boolean
  bytes: Uint8Array
}
export type Picture = {
  comparison?: { bytes: Uint8Array; mode: import('./reference').Mode }
  frame?: number
  ratio: number
  width: number
  height: number
  layers: Layer[]
}
export type Job = {
  report?: import('./quality').Report
  scanError?: string
  id: string
  name: string
  progress: number
  status: 'queued' | 'running' | 'failed' | 'done' | 'canceled'
  error?: string
  eta?: number
}
export type Analysis = {
  kind: 'analysis'
  action: 'shots' | 'match' | 'transcribe' | 'flow' | 'matte' | 'track' | 'study' | 'camera' | 'search'
  candidates?: Asset[]
  stop?: number
  points?: import('./cutout').XY[]
  asset: Asset
  threshold?: number
  reference?: Asset
  frame?: number
  model?: string
  language?: string
}
export type Task =
  | Analysis
  | { kind: 'proxy'; asset: Asset }
  | { kind: 'export'; snap: Snapshot; dest: string; overwrite: boolean }
export type Caps = { cpu: string; ram: number; cuda: boolean; encoder: string }
export type State = {
  local?: import('./webProjects').LocalStatus
  reference?: import('./reference').Study
  p: Project
  revision: number
  sessionUndo: boolean
  undo: boolean
  redo: boolean
  history: { actor: string; label: string; revision: number }[]
  file: string
  dirty: boolean
  recovered: boolean
  missing: string[]
  jobs: Job[]
  ready: string[]
  audio: Record<string, import('./sound').Envelope>
  thumbs: Record<string, string>
  caps?: Caps
  versions: string[]
  ai?: {
    running: boolean
    folders: string[]
    codex: string
    cutModel: string
    model: string
    edit: { Claude: boolean; Codex: boolean; Antigravity: boolean }
    tested?: boolean
    connected: string[]
  }
}
export type Request =
  | { type: 'reference' | 'closeReference' }
  | { type: 'compare'; mode: import('./reference').Mode }
  | { type: 'measure'; kind: 'search' | 'camera'; frame: number }
  | { type: 'approve' | 'testAI' | 'model' | 'disconnect' }
  | { type: 'permit'; agent: 'Codex' | 'Claude' | 'Antigravity'; edit: boolean }
  | { type: 'revoke'; path: string }
  | { type: 'cutModel' }
  | { type: 'vision'; id: string; points?: import('./cutout').XY[] }
  | { type: 'attach'; id: string; job: string; revision: number }
  | { type: 'speech'; id: string }
  | { type: 'applyCaptions'; id: string; job: string; revision: number }
  | { type: 'match'; id: string; target: string; revision: number }
  | { type: 'flow'; id: string }
  | { type: 'edit'; commands: Command[]; revision: number }
  | { type: 'undo' | 'redo'; revision: number; session?: boolean }
  | { type: 'cancel' | 'retry' | 'relink' | 'restore'; id: string }
  | { type: 'import' | 'save' | 'new' | 'open' | 'export' | 'state' | 'saveAs' }
export interface Bridge {
  audioLab?: {
    read(revision: number, id: string): Promise<Float32Array>
    insert(revision: number, file: File, start: number, mute?: string, share?: boolean): Promise<string>
  }
  movie?: import('./moviePlan').MovieBridge
  /** Cutout and depth on this computer. Browser editor only. */
  ai?: {
    share(id: string): number
    prepare(
      revision: number,
      id: string,
      signal: AbortSignal,
      progress: (n: number) => void,
    ): Promise<void>
  }
  /** Project frames covered by one image of this video. */
  imageStep?: (media: string) => Promise<number>
  /** Transparent image that carries text layers when the project has no media yet. */
  blank?: () => Media
  projects?: import('./webProjects').Projects
  direct?: (
    rev: number,
    f: number,
    mode: 'half' | 'quarter' | 'full',
    canvas: HTMLCanvasElement,
    valid: () => boolean,
  ) => Promise<boolean>
  progress?: (fn: (done: number, total: number) => void) => void
  playback?: (playing: boolean, draft?: boolean) => void
  drop?: (files: File[]) => Promise<State>
  agent?: { name: string; edit: boolean; stop: () => void }
  pair?: (settings: unknown, failed: (s: string) => void) => Promise<void>
  call: (req: Request) => Promise<State>
  listen: (fn: (s: State) => void) => void
  view: (rev: number, f: number, mode: 'half' | 'quarter' | 'full') => Promise<Picture>
  mix: (rev: number, f: number, count: number) => Promise<Float32Array>
  render: (fn: (pic: Picture) => Promise<Uint8Array>) => void
}
declare global {
  interface Window {
    studio: Bridge
  }
}
