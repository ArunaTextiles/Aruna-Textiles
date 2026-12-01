// One-time: seed the storefront catalogue into Supabase so the server can price
// and create orders for the products the shop actually lists (client/src/data/seed.ts).
// Idempotent upserts by id. Usage: node scripts/seed-catalog.mjs   (from server/, reads .env)
import 'dotenv/config'

const url = (process.env.SUPABASE_URL || '').replace(/\/+$/, '')
const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY
if (!url || !key) {
  console.error('SUPABASE_URL / SUPABASE_SECRET_KEY are not set in server/.env')
  process.exit(1)
}

const HQ = 'https://bdkvobfwmcdfngwzsjqm.supabase.co/storage/v1/object/public/aruna-images/images/hq/'
const img = (n) => `${HQ}${n}`
const SIZES = ['2 × 3 ft', '3 × 5 ft', '5 × 7 ft', '6 × 9 ft']

const products = [
  {
    id: 'p1', slug: 'handcrafted-abstract-rug', status: 'published',
    data: {
      name: 'Handcrafted Abstract Rug', technique: 'Handtufted', category: 'Rugs', price: 4999,
      image: img('charcoal-weave-1000.webp'), gallery: [img('coral-fold-1000.webp'), img('leaf-olive-1000.webp')],
      sizes: [{ label: '2 × 3 ft' }, { label: '3 × 5 ft', price: 4999 }, { label: '5 × 7 ft', price: 7499 }, { label: '6 × 9 ft', price: 11499 }],
      colours: [{ name: 'Beige', hex: '#D9C7A7' }, { name: 'Rust', hex: '#B4562F' }, { name: 'Charcoal', hex: '#3A342D' }],
      collection: 'Signature Collection', stock: 30, featured: true, rating: 4.8, reviewCount: 36, tags: ['New Arrival'],
      blurb: 'Contemporary abstract design that brings warmth to your space.',
      description: 'A contemporary abstract hand-tufted rug with organic textured patterns, bringing warmth, depth and character to your space. Each rug is created with skill, patience and attention to detail.',
      published: true,
    },
  },
  {
    id: 'p2', slug: 'abstract-textured-rug', status: 'published',
    data: {
      name: 'Abstract Textured Rug', technique: 'Handtufted', category: 'Rugs', price: 4999,
      image: img('leaf-olive-1000.webp'), gallery: [img('charcoal-weave-2000.webp')],
      sizes: SIZES.map((label) => ({ label })),
      colours: [{ name: 'Beige', hex: '#D9C7A7' }, { name: 'Ivory', hex: '#F1EAD9' }],
      collection: 'Signature Collection', stock: 22, featured: true, rating: 4.6, reviewCount: 21, tags: ['New Arrival'],
      blurb: 'Soft, layered pile with a modern abstract motif.',
      description: 'A contemporary abstract hand-tufted rug with organic textured patterns, bringing warmth, depth and character to your space.',
      published: true,
    },
  },
  {
    id: 'p3', slug: 'heritage-weave-carpet', status: 'published',
    data: {
      name: 'Heritage Weave Carpet', technique: 'Pitloom', category: 'Carpets', price: 12999,
      image: img('flatweave-rust-1000.webp'), gallery: [img('flatweave-rust-2000.webp')],
      sizes: SIZES.map((label) => ({ label })),
      colours: [{ name: 'Rust', hex: '#B4562F' }, { name: 'Charcoal', hex: '#3A342D' }, { name: 'Olive', hex: '#6B6B3B' }],
      collection: 'Classic Collection', stock: 9, rating: 4.9, reviewCount: 44, tags: ['Best Seller'],
      blurb: 'Classic collection — rich heritage patterns, hand-woven.',
      description: 'A classic heritage pitloom carpet with traditional motifs, hand-woven for depth and character.',
      published: true,
    },
  },
  {
    id: 'p4', slug: 'rust-woven-cushion', status: 'published',
    data: {
      name: 'Rust Woven Cushion', technique: 'Handtufted', category: 'Cushion Covers', price: 1499,
      image: img('braided-1000.webp'), gallery: [img('braided-cord-1000.webp')],
      sizes: [{ label: 'Standard' }],
      colours: [{ name: 'Rust', hex: '#B4562F' }, { name: 'Taupe', hex: '#9C8B76' }],
      collection: 'Home Essentials', stock: 40, rating: 4.7, reviewCount: 58, tags: ['Best Seller'],
      blurb: 'Home essentials — cosy rust cushion, woven by hand.',
      description: 'A cosy hand-tufted cushion in warm rust, an easy way to add texture and depth to any room.',
      published: true,
    },
  },
  {
    id: 'p5', slug: 'charcoal-broadloom', status: 'published',
    data: {
      name: 'Charcoal Broadloom', technique: 'Broadloom', category: 'Rugs', price: 13500,
      image: img('charcoal-weave-1000.webp'), gallery: [img('charcoal-weave-2000.webp')],
      sizes: SIZES.map((label) => ({ label })),
      colours: [{ name: 'Charcoal', hex: '#3A342D' }, { name: 'Ivory', hex: '#F1EAD9' }],
      collection: 'Signature Collection', stock: 20, rating: 4.5, reviewCount: 17,
      blurb: 'Striated charcoal weave, low profile.',
      description: 'A low-profile charcoal broadloom with striated weave, ideal for modern, minimalist interiors.',
      published: true,
    },
  },
  {
    id: 'p6', slug: 'leaf-olive', status: 'published',
    data: {
      name: 'Leaf Olive Throw', technique: 'Handtufted', category: 'Throws', price: 2100,
      image: img('leaf-olive-1000.webp'), gallery: [img('leaf-olive-2000.webp')],
      sizes: [{ label: 'One size' }],
      colours: [{ name: 'Olive', hex: '#6B6B3B' }, { name: 'Beige', hex: '#D9C7A7' }],
      collection: 'Signature Collection', stock: 34, rating: 4.6, reviewCount: 12,
      blurb: 'Olive leaf motif on a warm field, hand-tufted throw.',
      description: 'A warm hand-tufted throw with an olive leaf motif — a cosy accent for sofas and beds.',
      published: true,
    },
  },
  {
    id: 'p7', slug: 'braided-jute', status: 'published',
    data: {
      name: 'Braided Jute Runner', technique: 'Braided', category: 'Rugs', price: 11900,
      image: img('jute-braid-1000.webp'), gallery: [img('jute-weave-1000.webp')],
      sizes: [{ label: '2 × 6 ft' }, { label: '2 × 8 ft' }],
      colours: [{ name: 'Ivory', hex: '#F1EAD9' }, { name: 'Taupe', hex: '#9C8B76' }],
      collection: 'Home Essentials', stock: 25, rating: 4.4, reviewCount: 9,
      blurb: 'Ropey jute braid, coastal calm.',
      description: 'A hand-braided jute runner with a ropey texture — coastal calm for hallways and entryways.',
      published: true,
    },
  },
  {
    id: 'p8', slug: 'flatweave-rust', status: 'published',
    data: {
      name: 'Rust Flatweave', technique: 'Pitloom', category: 'Carpets', price: 14200,
      image: img('flatweave-rust-1000.webp'), gallery: [img('flatweave-rust-2000.webp')],
      sizes: SIZES.map((label) => ({ label })),
      colours: [{ name: 'Rust', hex: '#B4562F' }, { name: 'Olive', hex: '#6B6B3B' }],
      collection: 'Classic Collection', stock: 14, rating: 4.5, reviewCount: 15,
      blurb: 'Earthy rust pitloom, hand-knotted ends.',
      description: 'An earthy rust pitloom carpet with hand-knotted ends — rich colour and character.',
      published: true,
    },
  },
]

const base = `${url}/rest/v1`
const headers = {
  apikey: key,
  Authorization: `Bearer ${key}`,
  'Content-Type': 'application/json',
}

// Query-then-write: fully idempotent, no upsert-semantics surprises.
// If a row with this slug already exists (any id) → PATCH it; otherwise INSERT.
let ok = 0
for (const p of products) {
  const find = await fetch(`${base}/products?slug=eq.${encodeURIComponent(p.slug)}&select=id`, { headers })
  const found = find.ok ? await find.json() : []
  if (found.length) {
    const res = await fetch(`${base}/products?id=eq.${found[0].id}`, {
      method: 'PATCH',
      headers: { ...headers, Prefer: 'return=representation' },
      body: JSON.stringify({ status: p.status, data: p.data, updated_at: new Date().toISOString() }),
    })
    if (!res.ok) {
      console.error(`FAILED patch ${p.slug}: ${res.status} ${await res.text()}`)
      process.exit(1)
    }
    console.log(`updated ${p.slug} (id ${found[0].id})`)
  } else {
    const res = await fetch(`${base}/products`, {
      method: 'POST',
      headers: { ...headers, Prefer: 'return=representation' },
      body: JSON.stringify(p),
    })
    if (!res.ok) {
      console.error(`FAILED insert ${p.slug}: ${res.status} ${await res.text()}`)
      process.exit(1)
    }
    console.log(`inserted ${p.slug}`)
  }
  ok++
}
console.log(`\n${ok}/${products.length} products upserted. Checkout can now price and sell these items.`)
