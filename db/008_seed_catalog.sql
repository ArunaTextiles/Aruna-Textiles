-- ============================================================
-- Aruna Textile — seed the storefront catalogue into Supabase (008)
--
-- The storefront shows products from client/src/data/seed.ts. When the API is
-- reachable, checkout prices the bag from the DATABASE, so those exact rows
-- must exist here or every order fails with "item no longer available".
--
-- These are the 8 products from seed.ts (the slugs the shop actually lists).
-- Idempotent: upserts by id, safe to re-run. Run in the Supabase SQL Editor
-- AFTER schema.sql. Images must already be in the `aruna-images` bucket.
-- ============================================================

with vars(prefix) as (
  values ('https://bdkvobfwmcdfngwzsjqm.supabase.co/storage/v1/object/public/aruna-images/images/hq/')
)
insert into public.products (id, slug, status, data)
select * from (
  select 'p1','handcrafted-abstract-rug','published',
    jsonb_build_object(
      'name','Handcrafted Abstract Rug','technique','Handtufted','category','Rugs',
      'price',4999,'image',prefix||'charcoal-weave-1000.webp',
      'gallery',to_jsonb(array[ prefix||'coral-fold-1000.webp', prefix||'leaf-olive-1000.webp' ]),
      'sizes',to_jsonb(array[
        '{"label":"2 × 3 ft"}','{"label":"3 × 5 ft","price":4999}','{"label":"5 × 7 ft","price":7499}','{"label":"6 × 9 ft","price":11499}'::jsonb
      ]),
      'colours',to_jsonb(array['{"name":"Beige","hex":"#D9C7A7"}','{"name":"Rust","hex":"#B4562F"}','{"name":"Charcoal","hex":"#3A342D"}'::jsonb]),
      'collection','Signature Collection','stock',30,'featured',true,'rating',4.8,'reviewCount',36,
      'tags',to_jsonb(array['New Arrival']),
      'blurb','Contemporary abstract design that brings warmth to your space.',
      'description','A contemporary abstract hand-tufted rug with organic textured patterns, bringing warmth, depth and character to your space. Each rug is created with skill, patience and attention to detail.',
      'published',true
    )::jsonb
  from vars

  union all
  select 'p2','abstract-textured-rug','published',
    jsonb_build_object(
      'name','Abstract Textured Rug','technique','Handtufted','category','Rugs',
      'price',4999,'image',prefix||'leaf-olive-1000.webp',
      'gallery',to_jsonb(array[ prefix||'charcoal-weave-2000.webp' ]),
      'sizes',to_jsonb(array['{"label":"2 × 3 ft"}','{"label":"3 × 5 ft"}','{"label":"5 × 7 ft"}','{"label":"6 × 9 ft"}'::jsonb]),
      'colours',to_jsonb(array['{"name":"Beige","hex":"#D9C7A7"}','{"name":"Ivory","hex":"#F1EAD9"}'::jsonb]),
      'collection','Signature Collection','stock',22,'featured',true,'rating',4.6,'reviewCount',21,
      'tags',to_jsonb(array['New Arrival']),
      'blurb','Soft, layered pile with a modern abstract motif.',
      'description','A contemporary abstract hand-tufted rug with organic textured patterns, bringing warmth, depth and character to your space.',
      'published',true
    )::jsonb
  from vars

  union all
  select 'p3','heritage-weave-carpet','published',
    jsonb_build_object(
      'name','Heritage Weave Carpet','technique','Pitloom','category','Carpets',
      'price',12999,'image',prefix||'flatweave-rust-1000.webp',
      'gallery',to_jsonb(array[ prefix||'flatweave-rust-2000.webp' ]),
      'sizes',to_jsonb(array['{"label":"2 × 3 ft"}','{"label":"3 × 5 ft"}','{"label":"5 × 7 ft"}','{"label":"6 × 9 ft"}'::jsonb]),
      'colours',to_jsonb(array['{"name":"Rust","hex":"#B4562F"}','{"name":"Charcoal","hex":"#3A342D"}','{"name":"Olive","hex":"#6B6B3B"}'::jsonb]),
      'collection','Classic Collection','stock',9,'rating',4.9,'reviewCount',44,
      'tags',to_jsonb(array['Best Seller']),
      'blurb','Classic collection — rich heritage patterns, hand-woven.',
      'description','A classic heritage pitloom carpet with traditional motifs, hand-woven for depth and character.',
      'published',true
    )::jsonb
  from vars

  union all
  select 'p4','rust-woven-cushion','published',
    jsonb_build_object(
      'name','Rust Woven Cushion','technique','Handtufted','category','Cushion Covers',
      'price',1499,'image',prefix||'braided-1000.webp',
      'gallery',to_jsonb(array[ prefix||'braided-cord-1000.webp' ]),
      'sizes',to_jsonb(array['{"label":"Standard"}']),
      'colours',to_jsonb(array['{"name":"Rust","hex":"#B4562F"}','{"name":"Taupe","hex":"#9C8B76"}'::jsonb]),
      'collection','Home Essentials','stock',40,'rating',4.7,'reviewCount',58,
      'tags',to_jsonb(array['Best Seller']),
      'blurb','Home essentials — cosy rust cushion, woven by hand.',
      'description','A cosy hand-tufted cushion in warm rust, an easy way to add texture and depth to any room.',
      'published',true
    )::jsonb
  from vars

  union all
  select 'p5','charcoal-broadloom','published',
    jsonb_build_object(
      'name','Charcoal Broadloom','technique','Broadloom','category','Rugs',
      'price',13500,'image',prefix||'charcoal-weave-1000.webp',
      'gallery',to_jsonb(array[ prefix||'charcoal-weave-2000.webp' ]),
      'sizes',to_jsonb(array['{"label":"2 × 3 ft"}','{"label":"3 × 5 ft"}','{"label":"5 × 7 ft"}','{"label":"6 × 9 ft"}'::jsonb]),
      'colours',to_jsonb(array['{"name":"Charcoal","hex":"#3A342D"}','{"name":"Ivory","hex":"#F1EAD9"}'::jsonb]),
      'collection','Signature Collection','stock',20,'rating',4.5,'reviewCount',17,
      'blurb','Striated charcoal weave, low profile.',
      'description','A low-profile charcoal broadloom with striated weave, ideal for modern, minimalist interiors.',
      'published',true
    )::jsonb
  from vars

  union all
  select 'p6','leaf-olive','published',
    jsonb_build_object(
      'name','Leaf Olive Throw','technique','Handtufted','category','Throws',
      'price',2100,'image',prefix||'leaf-olive-1000.webp',
      'gallery',to_jsonb(array[ prefix||'leaf-olive-2000.webp' ]),
      'sizes',to_jsonb(array['{"label":"One size"}']),
      'colours',to_jsonb(array['{"name":"Olive","hex":"#6B6B3B"}','{"name":"Beige","hex":"#D9C7A7"}'::jsonb]),
      'collection','Signature Collection','stock',34,'rating',4.6,'reviewCount',12,
      'blurb','Olive leaf motif on a warm field, hand-tufted throw.',
      'description','A warm hand-tufted throw with an olive leaf motif — a cosy accent for sofas and beds.',
      'published',true
    )::jsonb
  from vars

  union all
  select 'p7','braided-jute','published',
    jsonb_build_object(
      'name','Braided Jute Runner','technique','Braided','category','Rugs',
      'price',11900,'image',prefix||'jute-braid-1000.webp',
      'gallery',to_jsonb(array[ prefix||'jute-weave-1000.webp' ]),
      'sizes',to_jsonb(array['{"label":"2 × 6 ft"}','{"label":"2 × 8 ft"}'::jsonb]),
      'colours',to_jsonb(array['{"name":"Ivory","hex":"#F1EAD9"}','{"name":"Taupe","hex":"#9C8B76"}'::jsonb]),
      'collection','Home Essentials','stock',25,'rating',4.4,'reviewCount',9,
      'blurb','Ropey jute braid, coastal calm.',
      'description','A hand-braided jute runner with a ropey texture — coastal calm for hallways and entryways.',
      'published',true
    )::jsonb
  from vars

  union all
  select 'p8','flatweave-rust','published',
    jsonb_build_object(
      'name','Rust Flatweave','technique','Pitloom','category','Carpets',
      'price',14200,'image',prefix||'flatweave-rust-1000.webp',
      'gallery',to_jsonb(array[ prefix||'flatweave-rust-2000.webp' ]),
      'sizes',to_jsonb(array['{"label":"2 × 3 ft"}','{"label":"3 × 5 ft"}','{"label":"5 × 7 ft"}','{"label":"6 × 9 ft"}'::jsonb]),
      'colours',to_jsonb(array['{"name":"Rust","hex":"#B4562F"}','{"name":"Olive","hex":"#6B6B3B"}'::jsonb]),
      'collection','Classic Collection','stock',14,'rating',4.5,'reviewCount',15,
      'blurb','Earthy rust pitloom, hand-knotted ends.',
      'description','An earthy rust pitloom carpet with hand-knotted ends — rich colour and character.',
      'published',true
    )::jsonb
  from vars
) s
on conflict (slug) do update set
  id      = excluded.id,
  status  = excluded.status,
  data    = excluded.data,
  updated_at = now();
