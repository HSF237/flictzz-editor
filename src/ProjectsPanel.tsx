import { useEffect, useState } from 'react'
import { Film, HardDrive, Trash2, Check, Copy } from 'lucide-react'
import type { ProjectRow } from './webProjects'
import type { State } from './shared'
export function ProjectsPanel({ s, opened }: { s: State; opened: () => void }) {
  const api = window.studio.projects!
  const [rows, setRows] = useState<ProjectRow[]>()
  const [query, setQuery] = useState('')
  const [name, setName] = useState(s.p.name + ' copy')
  const [remove, confirm] = useState('')
  const [busy, setBusy] = useState('')
  const [error, warn] = useState('')
  const [bytes, usage] = useState<number>()
  const update = () =>
    api
      .list()
      .then(setRows)
      .catch((e) => warn(String(e)))
  useEffect(() => {
    void update()
  }, [s.local?.phase])
  useEffect(() => {
    void navigator.storage
      ?.estimate()
      .then((v) => usage(v.usage))
      .catch(() => {})
  }, [rows])
  async function run(label: string, work: () => Promise<void>, exit = true) {
    setBusy(label)
    warn('')
    try {
      await work()
      if (exit) opened()
      else await update()
    } catch (e) {
      warn(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy('')
      confirm('')
    }
  }
  const filtered = rows?.filter((r) => r.name.toLowerCase().includes(query.toLowerCase()))
  return (
    <div className="shelf">
      <div className="shelfInfo">
        <HardDrive />
        <strong>On this device</strong>
        {bytes !== undefined && <span>{(bytes / 1048576).toFixed(1)} MB used</span>}
      </div>
      <p>
        Edits and imported media are saved in this browser. Clearing site data removes them. Keep your
        original files.
      </p>
      {s.local?.phase === 'error' && <p role="alert">{s.local.message}</p>}
      <form
        className="copyProject"
        onSubmit={(e) => {
          e.preventDefault()
          void run('Saving copy…', () => api.copy(name))
        }}
      >
        <input
          aria-label="Copy name"
          placeholder="Name your copy"
          maxLength={255}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <button disabled={!!busy || !name.trim()} className="outline">
          <Copy /> Save a copy
        </button>
      </form>
      <div className="shelfInfo">
        <strong>Projects</strong>
        <span>{rows?.length ?? '…'}</span>
      </div>
      {(rows?.length ?? 0) > 4 && (
        <input
          type="search"
          aria-label="Search projects"
          placeholder="Search projects"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      )}
      {busy && <p role="status">{busy}</p>}
      {error && <p role="alert">{error}</p>}
      {filtered?.length === 0 && (
        <p>{query ? 'No projects match.' : 'Your edits will appear here after the first change.'}</p>
      )}
      {filtered?.map((row) => {
        const current = s.local?.id === row.id
        return (
          <div className="projectEntry" key={row.id}>
            <button
              className="projectOpen"
              disabled={!!busy || current}
              onClick={() => run('Opening…', () => api.open(row.id))}
              aria-label={'Open ' + row.name}
            >
              {row.poster ? <img src={row.poster} alt="" /> : <Film />}
              <span>
                <strong>{row.name}</strong>
                <small>
                  {row.format} · {row.seconds.toFixed(1)} s ·{' '}
                  {new Date(row.updated).toLocaleString(undefined, {
                    month: 'short',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </small>
              </span>
            </button>
            {current ? (
              <span className="currentProject">
                <Check /> Open
              </span>
            ) : remove === row.id ? (
              <div className="askDelete">
                <span>Delete this local project?</span>
                <button onClick={() => confirm('')}>Cancel</button>
                <button disabled={!!busy} onClick={() => run('Removing…', () => api.remove(row), false)}>
                  Delete
                </button>
              </div>
            ) : (
              <button
                aria-label={'Delete ' + row.name}
                disabled={!!busy}
                onClick={() => confirm(row.id)}
              >
                <Trash2 />
              </button>
            )}
          </div>
        )
      })}
    </div>
  )
}
