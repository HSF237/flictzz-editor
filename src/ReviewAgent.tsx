import { useState } from 'react'
export function ReviewAgent() {
  const [name, setName] = useState(window.studio.agent?.name ?? ''),
    [error, warn] = useState('')
  return (
    <div className="connect">
      <h3>Pair a local agent</h3>
      <p>
        Start the review bridge from Claude, Codex or Antigravity. Select the Review JSON file from your
        local .flictzz folder. Never paste its contents in chat.
      </p>
      <p>
        This shares timeline data, including names and titles, with your agent. It cannot read local
        folders or export your images.
      </p>
      <a
        className="sourceLink"
        href="https://github.com/HSF237/flictzz-editor/blob/main/CONNECT.md"
        target="_blank"
        rel="noreferrer"
      >
        Setup instructions ↗
      </a>
      {!name ? (
        <input
          type="file"
          accept=".json"
          aria-label="Pair agent"
          onChange={async (e) => {
            const file = e.target.files?.[0]
            if (!file) return
            try {
              if (file.size > 1000) throw Error()
              await window.studio.pair!(JSON.parse(await file.text()), (msg) => {
                warn(msg)
                setName('')
              })
              setName(window.studio.agent!.name)
              warn('')
            } catch {
              warn(
                'Start the local bridge, allow local network access and select its current Review file.',
              )
            }
          }}
        />
      ) : (
        <div className="toolrow">
          {name}
          <select
            aria-label="Review permission"
            defaultValue={window.studio.agent?.edit ? 'edit' : 'suggest'}
            onChange={(e) => {
              window.studio.agent!.edit = e.target.value === 'edit'
            }}
          >
            <option value="suggest">Suggest only</option>
            <option value="edit">Can edit</option>
          </select>
          <button
            onClick={() => {
              window.studio.agent?.stop()
              setName('')
            }}
          >
            Disconnect
          </button>
        </div>
      )}
      {error && <p>{error}</p>}
    </div>
  )
}
