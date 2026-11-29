import { Link } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import { ArrowRight, Factory, FileCheck2, PenTool, SlidersHorizontal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/card';
import { useGallery } from '@/hooks/useCatalog';
import { DivisionTile } from '@/components/product/DivisionTile';
import { ProductImage } from '@/components/product/ProductCard';
import { CropFrame, RegistrationMark, Reveal, Ruler, SectionHeading, SpecLabel } from '@/components/site/Decor';
import { HeroPriceDemo } from '@/components/site/HeroPriceDemo';
import { ProofShowcase } from '@/components/site/ProofShowcase';
import { useNavDivisions } from '@/components/site/useNavDivisions';
import { useDocumentTitle } from '@/components/site/useDocumentTitle';

const STEPS = [
  { icon: SlidersHorizontal, code: '01', title: 'Configure', body: 'Set size, stock, finish, options and quantity. The price recalculates on our server with every change - volume tiers included.' },
  { icon: PenTool, code: '02', title: 'Design', body: 'Start from a template in the online designer with live bleed and safe-area guides, merge a CSV for names and numbers, or upload print-ready files.' },
  { icon: FileCheck2, code: '03', title: 'Proof', body: 'We issue a watermarked proof. Request changes or approve it - your approval is recorded against the exact file checksum.' },
  { icon: Factory, code: '04', title: 'Produce', body: 'Only approved artwork becomes press-ready PDFs with bleed. We print, cut, engrave and dispatch, and you track every stage.' },
];

const CREDIBILITY = [
  { k: '300 dpi', v: 'minimum resolution checked on every raster upload' },
  { k: '2 mm', v: 'bleed generated on production files, crop marks included' },
  { k: '1 proof', v: 'per change, versioned - nothing prints from an unapproved file' },
  { k: '6 stages', v: 'Quote → Order → Artwork → Proof → Production → Completed' },
];

export default function HomePage() {
  useDocumentTitle('Web-to-print studio');
  const reduce = useReducedMotion();
  const divisions = useNavDivisions();
  const gallery = useGallery();

  return (
    <div>
      {/* HERO */}
      <section className="grid-paper relative overflow-hidden border-b border-ink/10">
        <RegistrationMark className="absolute left-4 top-6 hidden text-ink/20 md:block" size={22} />
        <RegistrationMark className="absolute bottom-10 right-6 hidden text-ink/20 md:block" size={22} />
        <div className="container grid items-center gap-12 py-12 sm:py-16 lg:grid-cols-[1.15fr_1fr] lg:py-24">
          <div className="min-w-0">
            <motion.div initial={reduce ? false : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }}>
              <SpecLabel k="Digital Heroes" v="Print studio · Est. for makers, clubs & events" />
            </motion.div>
            <motion.h1
              initial={reduce ? false : { opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, delay: 0.05, ease: [0.22, 1, 0.36, 1] }}
              className="mt-5 font-display text-[2.6rem] font-bold leading-[0.98] tracking-tight text-ink sm:text-6xl lg:text-[4.4rem]"
            >
              Print that’s
              <br />
              <span className="relative inline-block">
                proofed
                <svg className="absolute -bottom-2 left-0 h-3 w-full text-copper" viewBox="0 0 200 12" preserveAspectRatio="none" aria-hidden>
                  <path d="M2 8 C 50 2, 120 2, 198 7" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
                </svg>
              </span>{' '}
              before
              <br />
              it’s produced.
            </motion.h1>
            <motion.p initial={reduce ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.2, duration: 0.6 }} className="mt-7 max-w-xl text-lg leading-relaxed text-ink-600">
              Stickers, race bibs, MTB boards, stamps, trophies and laser-cut work - configured to the millimetre, priced live, designed online and approved by you before a single sheet runs.
            </motion.p>
            <motion.div initial={reduce ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3 }} className="mt-8 flex flex-wrap gap-3">
              <Button asChild size="lg">
                <Link to="/products">
                  Start a job <ArrowRight />
                </Link>
              </Button>
              <Button asChild size="lg" variant="outline">
                <Link to="/gallery">See our work</Link>
              </Button>
            </motion.div>
            <dl className="mt-10 grid max-w-lg grid-cols-3 gap-4 border-t border-ink/10 pt-6">
              {[
                ['6', 'divisions'],
                ['12', 'configurable products'],
                ['0', 'jobs printed unapproved'],
              ].map(([n, l]) => (
                <div key={l}>
                  <dt className="sr-only">{l}</dt>
                  <dd className="font-display text-3xl font-bold text-ink">{n}</dd>
                  <dd className="font-mono text-[10px] uppercase leading-tight tracking-[0.12em] text-ink-400">{l}</dd>
                </div>
              ))}
            </dl>
          </div>
          <motion.div initial={reduce ? false : { opacity: 0, y: 24, rotate: 1.5 }} animate={{ opacity: 1, y: 0, rotate: 0 }} transition={{ duration: 0.7, delay: 0.15, ease: [0.22, 1, 0.36, 1] }} className="min-w-0">
            <CropFrame className="mx-auto max-w-md p-1">
              <HeroPriceDemo />
            </CropFrame>
          </motion.div>
        </div>
        <Ruler />
      </section>

      {/* PRODUCT HUB */}
      <section className="container py-16 sm:py-24" aria-labelledby="hub-title">
        <div className="mb-10 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <SectionHeading eyebrow="Product hub · six divisions" title={<span id="hub-title">One studio. Six workshops.</span>} description="Every division runs its own presses, cutters and engravers - and shares one pipeline for pricing, proofing and production." />
          <Link to="/products" className="flex shrink-0 items-center gap-1 text-sm font-semibold text-copper-700 hover:underline">
            Full catalogue <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
        <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {divisions.map((d, i) => (
            <DivisionTile key={d.slug} slug={d.slug} name={d.name} code={d.code} tagline={d.tagline} image={d.image} spec={d.spec} productCount={d.productCount} index={i} />
          ))}
        </ul>
      </section>

      {/* HOW IT WORKS */}
      <section id="how-it-works" className="scroll-mt-16 border-y border-ink/10 bg-paper-50">
        <div className="container py-16 sm:py-24">
          <SectionHeading eyebrow="How it works" title="Configure → design → proof → produce" description="The same four steps for a sheet of stickers or 2,000 personalised race bibs." />
          <div className="relative mt-12">
          <div className="absolute left-0 right-0 top-6 hidden border-t border-dashed border-ink/20 lg:block" aria-hidden />
          <ol className="relative grid gap-6 md:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((s, i) => (
              <Reveal as="li" key={s.code} delay={i * 0.08} className="relative">
                <div className="relative flex h-12 w-12 items-center justify-center rounded-xl bg-ink text-paper shadow-card">
                  <s.icon className="h-5 w-5" />
                  <span className="absolute -right-2 -top-2 rounded bg-copper px-1 font-mono text-[10px] font-semibold text-paper">{s.code}</span>
                </div>
                <h3 className="mt-5 font-display text-xl font-bold text-ink">{s.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-ink-600">{s.body}</p>
              </Reveal>
            ))}
          </ol>
          </div>
        </div>
      </section>

      {/* PROOF & PRODUCTION CREDIBILITY */}
      <section className="grid-paper-dark bg-ink text-paper">
        <div className="container grid items-center gap-14 py-16 sm:py-24 lg:grid-cols-2">
          <div>
            <SectionHeading dark eyebrow="Proof approval & production" title="Your approval is the only thing that starts the press." description="Every line item gets a versioned, watermarked proof. Approving locks the artwork checksum; any later change creates a new version. Production PDFs are generated from approved artwork only - with bleed, crop marks and a job ticket." />
            <dl className="mt-10 grid gap-x-8 gap-y-6 sm:grid-cols-2">
              {CREDIBILITY.map((c, i) => (
                <Reveal key={c.k} delay={i * 0.06} className="border-l-2 border-copper pl-4">
                  <dt className="font-display text-2xl font-bold text-paper">{c.k}</dt>
                  <dd className="mt-1 text-sm leading-relaxed text-paper/65">{c.v}</dd>
                </Reveal>
              ))}
            </dl>
          </div>
          <Reveal>
            <ProofShowcase />
          </Reveal>
        </div>
      </section>

      {/* GALLERY TEASER */}
      <section className="container py-16 sm:py-24">
        <div className="mb-10 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <SectionHeading eyebrow="Recent work" title="Off the press this season" />
          <Link to="/gallery" className="flex shrink-0 items-center gap-1 text-sm font-semibold text-copper-700 hover:underline">
            Open the gallery <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-4">
          {gallery.isLoading
            ? Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="aspect-square rounded-xl" />)
            : (gallery.data ?? []).slice(0, 4).map((g, i) => (
                <Reveal key={g.id} delay={i * 0.06} className={i === 0 ? 'col-span-2 row-span-2' : ''}>
                  <Link to="/gallery" className="group relative block h-full overflow-hidden rounded-xl border border-ink/10 shadow-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <ProductImage src={g.image} alt={g.title} className={i === 0 ? 'aspect-square h-full' : 'aspect-square'} imgClassName="transition-transform duration-700 group-hover:scale-105" />
                    <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-ink/85 to-transparent p-3 pt-10 text-paper">
                      <span className="block font-mono text-[9.5px] uppercase tracking-[0.16em] text-paper/60">{g.client ?? g.categorySlug}</span>
                      <span className="block text-sm font-semibold leading-tight">{g.title}</span>
                    </span>
                  </Link>
                </Reveal>
              ))}
        </div>
        {gallery.isError && <p className="mt-4 text-sm text-muted-foreground">The gallery is unavailable right now.</p>}
      </section>

      {/* CTA */}
      <section className="container">
        <CropFrame className="m-2">
          <div className="relative overflow-hidden rounded-2xl bg-copper px-6 py-12 text-paper sm:px-12 sm:py-16">
            <div className="grid-paper-dark absolute inset-0 opacity-60" aria-hidden />
            <div className="relative flex flex-col gap-8 md:flex-row md:items-center md:justify-between">
              <div className="max-w-xl">
                <div className="font-mono text-[11px] uppercase tracking-[0.18em] text-paper/70">Ready when you are</div>
                <h2 className="mt-3 font-display text-3xl font-bold leading-tight sm:text-4xl">Price your job in under a minute.</h2>
                <p className="mt-3 text-paper/80">No account needed to configure and price. Sign in when you’re ready to design, upload or check out.</p>
              </div>
              <div className="flex flex-wrap gap-3">
                <Button asChild size="lg" variant="dark">
                  <Link to="/products">
                    Browse products <ArrowRight />
                  </Link>
                </Button>
                <Button asChild size="lg" variant="outline" className="border-paper/40 bg-transparent text-paper hover:bg-paper/10 hover:border-paper">
                  <Link to="/register">Create an account</Link>
                </Button>
              </div>
            </div>
          </div>
        </CropFrame>
      </section>
    </div>
  );
}
