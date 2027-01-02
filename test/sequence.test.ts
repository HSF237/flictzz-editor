import { test } from 'node:test'
import assert from 'node:assert/strict'
import { layers, place, validate, fresh, fps, type Media } from '../src/model'
import { visible, upcomingVideo } from '../src/sequence'
test('indexed layers and lookahead agree with unsorted timeline, gaps, muted tracks and cuts', () => {
  const draft = fresh()
  draft.tracks[1].muted = true
  const m: Media = {
    id: 'video',
    path: 'a.mp4',
    kind: 'video',
    frames: 100,
    width: 192,
    height: 108,
    audio: true,
    name: 'a',
  }
  draft.media = [m, { ...m, kind: 'audio', id: 'song' }, { ...m, kind: 'image', id: 'photo' }]
  for (const track of draft.tracks) {
    for (let i = 0; i < 100; i++) {
      const c = place(draft.media[i % 7 === 0 ? 1 : i % 5 === 0 ? 2 : 0], track.id, i * 5, 4 + (i % 2))
      draft.clips.unshift(c)
    }
  }
  const p = validate(draft)
  for (let f = 0; f < 505; f++) {
    assert.deepEqual(
      visible(p, f),
      layers(p, f).filter((c) => c.media !== 'song'),
    )
    assert.deepEqual(
      upcomingVideo(p, f),
      p.clips
        .filter(
          (c) =>
            c.track !== 't1' && c.media === 'video' && c.start > f && c.start - f <= fps(p.rate) * 0.55,
        )
        .sort((a, b) => a.start - b.start)
        .slice(0, 3),
    )
  }
  const next = validate({ ...p, tracks: p.tracks.map((t) => ({ ...t, muted: true })) })
  assert.deepEqual(visible(next, 6), [])
  assert.deepEqual(upcomingVideo(next, 6), [])
})
