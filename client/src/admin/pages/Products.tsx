import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { admin, inr, type AdminProduct } from '../api'
import { Button, Empty, Field, Icon, I, Pill, Section, Toast, cx } from '../ui'

const TECHNIQUES = ['Handtufted', 'Pitloom', 'Braided', 'Broadloom', 'Jacquard']
const CATEGORIES = ['', 'Rugs', 'Carpets', 'Cushion Covers', 'Throws', 'Custom Designs']

type Draft = {
  isNew: boolean; slug: string; name: string; technique: string; category: string; price: string; comparePrice: string
  stock: string; image: string; gallery: string; blurb: string; description: string; featured: boolean; published: boolean
}
const blank: Draft = { isNew: true, slug: '', name: '', technique: 'Handtufted', category: '', price: '', comparePrice: '', stock: '1', image: '', gallery: '', blurb: '', description: '', featured: false, published: true }
const toDraft = (p: AdminProduct): Draft => ({
  isNew: false, slug: p.slug, name: p.name || '', technique: p.technique || 'Handtufted', category: p.category || '', price: String(p.price ?? ''),
  comparePrice: p.comparePrice ? String(p.comparePrice) : '', stock: String(p.stock ?? 0), image: p.image || '', gallery: (p.gallery || []).join('\n'),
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
  const [formErr, setFormErr] = useState('')
  const [toast, setToast] = useState('')

  const load = useCallback(() => admin.products().then((p) => { setList(p); setErr('') }).catch((e) => setErr(e.message)), [])
  useEffect(() => { load() }, [load])

  const shown = useMemo(() => {
    const n = q.trim().toLowerCase()
    return (list || [])
      .filter((p) => filter === 'all' || (filter === 'live' ? p.published : filter === 'draft' ? !p.published : p.stock <= 2))
      .filter((p) => !n || `${p.name} ${p.slug} ${p.technique}`.toLowerCase().includes(n))
  }, [list, q, filter])

  const save = async (e: FormEvent) => {
    e.preventDefault()
    if (!draft) return
    setFormErr('')
    setSaving(true)
    try {
      const r = await admin.saveProduct({
        isNew: draft.isNew, slug: draft.slug || slugify(draft.name), name: draft.name, technique: draft.technique as AdminProduct['technique'],
        category: (draft.category || undefined) as AdminProduct['category'], price: Number(draft.price), comparePrice: Number(draft.comparePrice) || undefined,
        stock: Number(draft.stock), image: draft.image.trim(), gallery: draft.gallery.split(/\s*\n\s*/).filter(Boolean),
        blurb: draft.blurb, description: draft.description, featured: draft.featured, published: draft.published,
      })
      setToast(r.message)
      setDraft(null)
      load()
    } catch (e) {
      setFormErr((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => (d ? { ...d, [k]: v } : d))

  return (
    <>
      <div className="a-pagehead">
        <div><h1>Products</h1><p className="a-sub">{list ? `${list.length} products · ${list.filter((p) => p.published).length} live` : 'Loading…'}</p></div>
        <div className="a-pagehead__actions"><Button size="sm" onClick={() => { setFormErr(''); setDraft({ ...blank }) }}><Icon d={I.plus} size={14} /> Add product</Button></div>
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
              <button className="a-pcard" onClick={() => { setFormErr(''); setDraft(toDraft(p)) }}>
                <span className="a-pcard__img">{p.image ? <img src={p.image} alt="" loading="lazy" /> : null}</span>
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
                  <Field label="Price (₹)"><input required type="number" min={1} value={draft.price} onChange={(e) => set('price', e.target.value)} /></Field>
                  <Field label="Compare-at (₹)" hint="optional"><input type="number" min={0} value={draft.comparePrice} onChange={(e) => set('comparePrice', e.target.value)} /></Field>
                  <Field label="Stock"><input required type="number" min={0} value={draft.stock} onChange={(e) => set('stock', e.target.value)} /></Field>
                </div>
              </Section>
              <Section title="Images" hint="Paste image URLs (Supabase storage or /images/… paths)">
                <div className="a-form2">
                  <Field label="Main image URL" full><input value={draft.image} onChange={(e) => set('image', e.target.value)} placeholder="https://…" /></Field>
                  {draft.image && <img src={draft.image} alt="" className="a-preview" />}
                  <Field label="Gallery" hint="one URL per line" full><textarea rows={3} value={draft.gallery} onChange={(e) => set('gallery', e.target.value)} /></Field>
                </div>
              </Section>
              <Section title="Visibility">
                <label className="a-switch"><input type="checkbox" checked={draft.published} onChange={(e) => set('published', e.target.checked)} /> Live on the shop</label>
                <label className="a-switch"><input type="checkbox" checked={draft.featured} onChange={(e) => set('featured', e.target.checked)} /> Featured</label>
              </Section>
            </div>
            <footer className="a-drawer__foot">
              {formErr && <p className="a-err" role="alert">{formErr}</p>}
              <Button variant="quiet" type="button" onClick={() => setDraft(null)}>Cancel</Button>
              <Button type="submit" busy={saving}>{draft.isNew ? 'Create product' : 'Save changes'}</Button>
            </footer>
          </form>
        </div>
      )}
      <Toast message={toast} onDone={() => setToast('')} />
    </>
  )
}
