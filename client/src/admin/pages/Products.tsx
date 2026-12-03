import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { admin, inr, type AdminProduct } from '../api'
import { Button, Confirm, Empty, Field, Icon, I, Pill, Section, Toast, cx } from '../ui'

const TECHNIQUES = ['Handtufted', 'Pitloom', 'Braided', 'Broadloom', 'Jacquard']
const CATEGORIES = ['', 'Rugs', 'Carpets', 'Cushion Covers', 'Throws', 'Custom Designs']

type Draft = {
  isNew: boolean; slug: string; name: string; technique: string; category: string; price: string; comparePrice: string
  stock: string; images: string[]; removed: string[]; blurb: string; description: string; featured: boolean; published: boolean
}
const blank: Draft = { isNew: true, slug: '', name: '', technique: 'Handtufted', category: '', price: '', comparePrice: '', stock: '1', images: [], removed: [], blurb: '', description: '', featured: false, published: true }
const toDraft = (p: AdminProduct): Draft => ({
  isNew: false, slug: p.slug, name: p.name || '', technique: p.technique || 'Handtufted', category: p.category || '', price: String(p.price ?? ''),
  comparePrice: p.comparePrice ? String(p.comparePrice) : '', stock: String(p.stock ?? 0),
  images: [p.image, ...(p.gallery || [])].filter((u, i, a): u is string => !!u && a.indexOf(u) === i), removed: [],
  blurb: p.blurb || '', description: p.description || '', featured: !!p.featured, published: p.published !== false,
})
const slugify = (s: string) => s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')

export default function Products() {
  const [list, setList] = useState<AdminProduct[] | null>(null)
  const [err, setErr] = useState('')
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState<'all' | 'live' | 'draft' | 'low'>('all')
  const [draft, setDraft] = useState<Draft | null>(null)
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(0)
  const [formErr, setFormErr] = useState('')
  const [toast, setToast] = useState<{ msg: string; err?: boolean }>({ msg: '' })
  const [askDelete, setAskDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [pasteUrl, setPasteUrl] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)

  const load = useCallback(() => admin.products().then((p) => { setList(p); setErr('') }).catch((e) => setErr(e.message)), [])
  useEffect(() => { load() }, [load])

  const shown = useMemo(() => {
    const n = q.trim().toLowerCase()
    return (list || [])
      .filter((p) => filter === 'all' || (filter === 'live' ? p.published : filter === 'draft' ? !p.published : p.stock <= 2))
      .filter((p) => !n || `${p.name} ${p.slug} ${p.technique}`.toLowerCase().includes(n))
  }, [list, q, filter])

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => (d ? { ...d, [k]: v } : d))
  const open = (d: Draft) => { setFormErr(''); setPasteUrl(''); setDraft(d) }

  // ── photos ──
  const addFiles = async (files: FileList | null) => {
    if (!files?.length || !draft) return
    const slug = draft.slug || slugify(draft.name)
    if (!slug) return setFormErr('Type the product name first — photos are filed under it.')
    setFormErr('')
    const picked = [...files]
    setUploading((n) => n + picked.length)
    for (const f of picked) {
      try {
        const url = await admin.uploadImage(slug, f)
        setDraft((d) => (d ? { ...d, images: [...d.images, url] } : d))
      } catch (e) {
        setFormErr((e as Error).message)
      } finally {
        setUploading((n) => n - 1)
      }
    }
    if (fileRef.current) fileRef.current.value = ''
  }
  const move = (i: number, dir: -1 | 1) => setDraft((d) => {
    if (!d) return d
    const a = [...d.images]
    const j = i + dir
    if (j < 0 || j >= a.length) return d
    ;[a[i], a[j]] = [a[j], a[i]]
    return { ...d, images: a }
  })
  const makeMain = (i: number) => setDraft((d) => (d ? { ...d, images: [d.images[i], ...d.images.filter((_, k) => k !== i)] } : d))
  const removeImg = (i: number) => setDraft((d) => (d ? { ...d, images: d.images.filter((_, k) => k !== i), removed: [...d.removed, d.images[i]] } : d))
  const addPasted = () => {
    const u = pasteUrl.trim()
    if (!/^(https:\/\/|\/)/.test(u)) return setFormErr('Paste a full https:// image link or a /images/… path.')
    setDraft((d) => (d && !d.images.includes(u) ? { ...d, images: [...d.images, u] } : d))
    setPasteUrl('')
  }

  const save = async (e: FormEvent) => {
    e.preventDefault()
    if (!draft) return
    if (uploading) return setFormErr('Wait for the photos to finish uploading.')
    if (!draft.images.length) return setFormErr('Add at least one photo.')
    setFormErr('')
    setSaving(true)
    try {
      const r = await admin.saveProduct({
        isNew: draft.isNew, slug: draft.slug || slugify(draft.name), name: draft.name, technique: draft.technique as AdminProduct['technique'],
        category: (draft.category || undefined) as AdminProduct['category'], price: Number(draft.price), comparePrice: Number(draft.comparePrice) || undefined,
        stock: Number(draft.stock), image: draft.images[0], gallery: draft.images.slice(1), removedImages: draft.removed,
        blurb: draft.blurb, description: draft.description, featured: draft.featured, published: draft.published,
      })
      setToast({ msg: r.message })
      setDraft(null)
      load()
    } catch (e) {
      setFormErr((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const doDelete = async () => {
    if (!draft) return
    setDeleting(true)
    try {
      const r = await admin.deleteProduct(draft.slug)
      setToast({ msg: r.message })
      setAskDelete(false)
      setDraft(null)
      load()
    } catch (e) {
      setToast({ msg: (e as Error).message, err: true })
    } finally {
      setDeleting(false)
    }
  }

  return (
    <>
      <div className="a-pagehead">
        <div><h1>Products</h1><p className="a-sub">{list ? `${list.length} products · ${list.filter((p) => p.published).length} live` : 'Loading…'}</p></div>
        <div className="a-pagehead__actions"><Button size="sm" onClick={() => open({ ...blank })}><Icon d={I.plus} size={14} /> Add product</Button></div>
      </div>
      {err && <p className="a-err">{err}</p>}

      <div className="a-tabs">
        {([['all', 'All'], ['live', 'Live'], ['draft', 'Drafts'], ['low', 'Low stock']] as const).map(([id, label]) => (
          <button key={id} className={cx('a-tab', filter === id && 'is-on')} onClick={() => setFilter(id)}>{label}</button>
        ))}
      </div>
      <div className="a-search"><Icon d={I.search} size={16} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search products" aria-label="Search products" /></div>

      {!list ? <p className="a-muted">Loading products…</p> : shown.length === 0 ? <Empty>No products match.</Empty> : (
        <ul className="a-pgrid">
          {shown.map((p) => (
            <li key={p.slug}>
              <button className="a-pcard" onClick={() => open(toDraft(p))}>
                <span className="a-pcard__img">{p.image ? <img src={p.image} alt="" loading="lazy" /> : null}<span className="a-pcard__count">{1 + (p.gallery?.length || 0)} photo{(p.gallery?.length || 0) ? 's' : ''}</span></span>
                <span className="a-pcard__body">
                  <b>{p.name}</b>
                  <span className="a-muted a-small">{p.technique}{p.category ? ` · ${p.category}` : ''}</span>
                  <span className="a-pcard__row">
                    <span className="num a-strong">{inr(p.price)}</span>
                    <span className={cx('a-small', p.stock <= 2 && 'a-danger-text')}>{p.stock} in stock</span>
                  </span>
                  <span className="a-row">{p.published ? <Pill tone="ok">Live</Pill> : <Pill>Draft</Pill>}{p.featured && <Pill tone="gold">Featured</Pill>}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {draft && (
        <div className="a-drawer" role="dialog" aria-modal="true" aria-label={draft.isNew ? 'New product' : 'Edit product'} onMouseDown={(e) => e.target === e.currentTarget && setDraft(null)}>
          <form className="a-drawer__panel" onSubmit={save}>
            <header className="a-drawer__head">
              <h2>{draft.isNew ? 'New product' : draft.name}</h2>
              <button type="button" className="a-link" onClick={() => setDraft(null)}>Close</button>
            </header>
            <div className="a-drawer__body">
              <Section title="Photos" hint="The ★ main photo shows first on the shop. Use ‹ › to reorder. Photos are resized automatically.">
                {draft.images.length === 0 && !uploading ? (
                  <button type="button" className="a-drop" onClick={() => fileRef.current?.click()}>
                    <Icon d={I.plus} size={20} />
                    <b>Add photos</b>
                    <span>JPG, PNG or WebP · several at once</span>
                  </button>
                ) : (
                  <ul className="a-imgs">
                    {draft.images.map((u, i) => (
                      <li key={u} className={cx(i === 0 && 'is-main')}>
                        <img src={u} alt="" />
                        {i === 0
                          ? <span className="a-imgs__main">★ Main</span>
                          : <button type="button" className="a-imgs__star" title="Make this the main photo" aria-label="Make this the main photo" onClick={() => makeMain(i)}>★</button>}
                        <div className="a-imgs__bar">
                          <span>
                            <button type="button" aria-label="Move earlier" disabled={i === 0} onClick={() => move(i, -1)}>‹</button>
                            <button type="button" aria-label="Move later" disabled={i === draft.images.length - 1} onClick={() => move(i, 1)}>›</button>
                          </span>
                          <button type="button" className="a-imgs__del" aria-label="Remove photo" onClick={() => removeImg(i)}>✕</button>
                        </div>
                      </li>
                    ))}
                    {Array.from({ length: uploading }).map((_, i) => <li key={`up${i}`} className="is-uploading"><span className="a-spin" /> Uploading…</li>)}
                    <li className="a-imgs__add"><button type="button" onClick={() => fileRef.current?.click()}><Icon d={I.plus} size={18} /> Add</button></li>
                  </ul>
                )}
                <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,image/avif" multiple hidden onChange={(e) => addFiles(e.target.files)} />
                <div className="a-row" style={{ marginTop: 12 }}>
                  <input className="a-select" style={{ flex: '1 1 200px' }} value={pasteUrl} onChange={(e) => setPasteUrl(e.target.value)} placeholder="…or paste an image link" aria-label="Image link" />
                  <Button type="button" variant="ghost" size="sm" disabled={!pasteUrl.trim()} onClick={addPasted}>Add link</Button>
                </div>
                {draft.removed.length > 0 && <p className="a-hint">{draft.removed.length} photo{draft.removed.length === 1 ? '' : 's'} will be deleted when you save.</p>}
              </Section>
              <Section title="Basics">
                <div className="a-form2">
                  <Field label="Name" full><input required value={draft.name} onChange={(e) => { set('name', e.target.value); if (draft.isNew) set('slug', slugify(e.target.value)) }} /></Field>
                  <Field label="URL slug" hint={draft.isNew ? '/shop/…' : 'fixed'}><input required value={draft.slug} disabled={!draft.isNew} onChange={(e) => set('slug', slugify(e.target.value))} /></Field>
                  <Field label="Technique"><select value={draft.technique} onChange={(e) => set('technique', e.target.value)}>{TECHNIQUES.map((t) => <option key={t}>{t}</option>)}</select></Field>
                  <Field label="Category"><select value={draft.category} onChange={(e) => set('category', e.target.value)}>{CATEGORIES.map((c) => <option key={c} value={c}>{c || '—'}</option>)}</select></Field>
                  <Field label="Short line" hint="shown on cards" full><input value={draft.blurb} maxLength={140} onChange={(e) => set('blurb', e.target.value)} /></Field>
                  <Field label="Description" full><textarea rows={5} value={draft.description} onChange={(e) => set('description', e.target.value)} /></Field>
                </div>
              </Section>
              <Section title="Price & stock">
                <div className="a-form3">
                  <Field label="Price (₹)"><input required type="number" min={1} inputMode="numeric" value={draft.price} onChange={(e) => set('price', e.target.value)} /></Field>
                  <Field label="Compare-at (₹)" hint="optional"><input type="number" min={0} inputMode="numeric" value={draft.comparePrice} onChange={(e) => set('comparePrice', e.target.value)} /></Field>
                  <Field label="Stock"><input required type="number" min={0} inputMode="numeric" value={draft.stock} onChange={(e) => set('stock', e.target.value)} /></Field>
                </div>
              </Section>
              <Section title="Visibility">
                <label className="a-switch"><input type="checkbox" checked={draft.published} onChange={(e) => set('published', e.target.checked)} /> Live on the shop</label>
                <label className="a-switch"><input type="checkbox" checked={draft.featured} onChange={(e) => set('featured', e.target.checked)} /> Featured</label>
              </Section>
              {!draft.isNew && (
                <Section title="Delete product" className="a-card--danger">
                  <p className="a-hint" style={{ marginTop: 0 }}>Removes it from the shop and deletes its uploaded photos. Past orders keep their own copy of the name, price and photo. To hide it for now, untick “Live on the shop” instead.</p>
                  <Button type="button" variant="danger" size="sm" style={{ marginTop: 12 }} onClick={() => setAskDelete(true)}>Delete this product</Button>
                </Section>
              )}
            </div>
            <footer className="a-drawer__foot">
              {formErr && <p className="a-err" role="alert">{formErr}</p>}
              <Button variant="quiet" type="button" onClick={() => setDraft(null)}>Cancel</Button>
              <Button type="submit" busy={saving} disabled={uploading > 0}>{uploading ? 'Uploading photos…' : draft.isNew ? 'Create product' : 'Save changes'}</Button>
            </footer>
          </form>
        </div>
      )}

      <Confirm
        open={askDelete && !!draft}
        danger
        busy={deleting}
        title={`Delete “${draft?.name}”?`}
        confirmLabel="Delete permanently"
        body={<p>The product and its uploaded photos are deleted for good. This can’t be undone.</p>}
        onConfirm={doDelete}
        onClose={() => setAskDelete(false)}
      />
      <Toast message={toast.msg} error={toast.err} onDone={() => setToast({ msg: '' })} />
    </>
  )
}
