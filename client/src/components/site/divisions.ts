/**
 * Static presentation metadata for the six seeded divisions (spec codes, marketing lines).
 * Names/taglines from the API win when available; this is the offline fallback and the
 * source of the technical "spec label" codes used across the public site.
 */
export interface DivisionMeta {
  slug: string;
  name: string;
  code: string;
  tagline: string;
  spec: string;
}

export const DIVISIONS: DivisionMeta[] = [
  { slug: 'labels-stickers', name: 'Labels & Stickers', code: 'DIV-01', tagline: 'Die-cut vinyl, kiss-cut sheets and roll labels for products that ship.', spec: 'Vinyl · BOPP · Paper' },
  { slug: 'race-numbers', name: 'Race & Event Numbers', code: 'DIV-02', tagline: 'Tear-proof bibs and lanyard passes, every one personalised from your entry list.', spec: 'Tyvek · PVC · CSV merge' },
  { slug: 'mtb-boards', name: 'MTB Boards', code: 'DIV-03', tagline: 'Handlebar and pit boards that shrug off mud, rain and the third crash of the day.', spec: 'Correx · PP · Cable-tie slots' },
  { slug: 'stamps', name: 'Stamps', code: 'DIV-04', tagline: 'Self-inking and hand-finished wooden stamps with crisp laser-cut rubber.', spec: 'Laser rubber · Beech · 5 inks' },
  { slug: 'trophies', name: 'Trophies', code: 'DIV-05', tagline: 'Cast-acrylic trophies and engraved plaques worth putting on a shelf.', spec: 'Cast acrylic · Brass · Walnut' },
  { slug: 'laser-cut', name: 'Laser-Cut Work', code: 'DIV-06', tagline: 'Signs, shapes and display pieces cut and engraved to a tenth of a millimetre.', spec: 'Acrylic · Birch ply · MDF' },
];

export const divisionMeta = (slug?: string) => DIVISIONS.find((d) => d.slug === slug);
