import { useCallback, useEffect, useState } from 'react'
import { admin, day, type CustomRequest } from '../api'
import { Button, Empty, Pill, cx } from '../ui'

export default function Requests() {
  const [list, setList] = useState<CustomRequest[] | null>(null)
  const [err, setErr] = useState('')
  const [showDone, setShowDone] = useState(false)
  const [busy, setBusy] = useState('')

  const load = useCallback(() => admin.requests().then((r) => { setList(r); setErr('') }).catch((e) => setErr(e.message)), [])
  useEffect(() => { load() }, [load])

  const toggle = async (r: CustomRequest) => {
    setBusy(r.id)
    try {
      await admin.markRequest(r.id, !r.handled)
      await load()
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy('')
    }
  }

  const shown = (list || []).filter((r) => showDone || !r.handled)
  const open = (list || []).filter((r) => !r.handled).length

  return (
    <>
      <div className="a-pagehead">
        <div><h1>Custom requests</h1><p className="a-sub">{list ? `${open} open · ${list.length} total` : 'Loading…'}</p></div>
        <div className="a-pagehead__actions"><label className="a-switch"><input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} /> Show handled</label></div>
      </div>
      {err && <p className="a-err">{err}</p>}

      {!list ? <p className="a-muted">Loading…</p> : shown.length === 0 ? <Empty>No open custom requests.</Empty> : (
        <ul className="a-reqs">
          {shown.map((r) => {
            const phone = (r.phone || '').replace(/\D/g, '')
            return (
              <li key={r.id} className={cx('a-card', r.handled && 'is-done')}>
                <div className="a-req__head">
                  <div><b>{r.name}</b> <span className="a-muted a-small">· {day(r.created_at)}{r.country ? ` · ${r.country}` : ''}</span></div>
                  {r.handled ? <Pill tone="ok">Handled</Pill> : <Pill tone="warn">Open</Pill>}
                </div>
                <dl className="a-kv a-kv--grid">
                  {r.technique && <div><dt>Technique</dt><dd>{r.technique}</dd></div>}
                  {r.shape && <div><dt>Shape</dt><dd>{r.shape}</dd></div>}
                  {(r.width || r.length) && <div><dt>Size</dt><dd>{r.width} × {r.length} {r.unit}</dd></div>}
                  {r.quantity && <div><dt>Quantity</dt><dd>{r.quantity}</dd></div>}
                  {r.material && <div><dt>Material</dt><dd>{r.material}</dd></div>}
                  {r.colours && <div><dt>Colours</dt><dd>{r.colours}</dd></div>}
                  {r.project && <div><dt>Project</dt><dd>{r.project}</dd></div>}
                </dl>
                {r.idea && <p className="a-req__idea">{r.idea}</p>}
                <div className="a-row">
                  <a className="a-btn a-btn--ghost a-btn--sm" href={`mailto:${r.email}?subject=${encodeURIComponent('Your custom rug request — Aruna Textile')}`}>Email {r.email}</a>
                  {phone && <a className="a-btn a-btn--ghost a-btn--sm" target="_blank" rel="noreferrer" href={`https://wa.me/${phone.length === 10 ? `91${phone}` : phone}`}>WhatsApp</a>}
                  <Button size="sm" variant={r.handled ? 'quiet' : 'primary'} busy={busy === r.id} onClick={() => toggle(r)}>{r.handled ? 'Reopen' : 'Mark handled'}</Button>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </>
  )
}
