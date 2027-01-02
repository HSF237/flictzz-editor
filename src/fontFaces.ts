import { collection } from './collection'
let registered = false
export function registerFonts() {
  if (registered) return
  registered = true
  for (const [font, data] of Object.entries(collection)) {
    const face = new FontFace(
      font,
      Uint8Array.from(atob(data.split(',')[1]), (c) => c.charCodeAt(0)),
    )
    document.fonts.add(face)
    void face.load()
  }
}
