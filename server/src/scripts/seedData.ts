/**
 * Catalogue seed: 6 divisions, 12 parameter-driven products, substrates/finishes, product options,
 * pricing rules, starter templates, store settings, gallery and the two demo accounts.
 *
 * Idempotent: every record is upserted by a natural key (slug / name / email), settings are only
 * inserted when missing (admin edits are never overwritten). With `onlyIfEmpty` the whole seed is
 * skipped when a catalogue already exists. Money is in paise (INR minor units); sizes in mm.
 */
import type { Types } from 'mongoose';
import {
  Material,
  PricingRule,
  Product,
  ProductAttribute,
  ProductCategory,
  ProductTemplate,
  Setting,
  User,
  DEFAULT_SETTINGS,
} from '../models';
import { hashPassword } from '../services/auth.service';
import { extractPlaceholders, validateTemplateLayout } from '../services/catalog.service';
import { logger } from '../utils/logger';

/* ================================================================ divisions */

export const CATEGORIES = [
  {
    slug: 'labels-stickers',
    name: 'Labels & Stickers',
    tagline: 'Die-cut vinyl and roll labels that survive kitchens, fridges and courier vans.',
    description:
      'Weatherproof vinyl stickers, kiss-cut sheets and roll-fed product labels printed at 1200 dpi on calibrated presses, then contour-cut to the exact path of your artwork.',
    accent: '#C8642D',
    sortOrder: 1,
    printDefaults: { bleedMm: 2, safeMm: 3, dpi: 300 },
  },
  {
    slug: 'race-numbers',
    name: 'Race & Event Numbers',
    tagline: 'Tear-proof bibs and event passes, numbered and personalised from your entry list.',
    description:
      'Tyvek and synthetic-paper race bibs, lanyard passes and accreditation, variable-data printed from a CSV so every participant gets their own number and name.',
    accent: '#2F5D50',
    sortOrder: 2,
    printDefaults: { bleedMm: 3, safeMm: 5, dpi: 300 },
  },
  {
    slug: 'mtb-boards',
    name: 'MTB Boards',
    tagline: 'Handlebar plates and pit boards built for mud, rain and rock gardens.',
    description:
      'Rigid Foamex, ACM and flexible polypropylene number boards with anti-scuff laminate, pre-drilled for cable ties and numbered for the whole start list.',
    accent: '#1F2A44',
    sortOrder: 3,
    printDefaults: { bleedMm: 3, safeMm: 6, dpi: 300 },
  },
  {
    slug: 'stamps',
    name: 'Stamps',
    tagline: 'Self-inking and hand-mounted rubber stamps with crisp, laser-engraved dies.',
    description:
      'Office self-inkers in standard mechanism sizes and hand-finished wooden stamps for makers, each die laser-engraved from your artwork at 600 dpi.',
    accent: '#7A3E9D',
    sortOrder: 4,
    printDefaults: { bleedMm: 0, safeMm: 1, dpi: 600 },
  },
  {
    slug: 'trophies',
    name: 'Trophies',
    tagline: 'Cast-acrylic awards and engraved plaques that look heavier than they cost.',
    description:
      'Laser-cut acrylic trophies with UV colour print and engraving, plus timber and aluminium plaques personalised for every recipient.',
    accent: '#B08D2E',
    sortOrder: 5,
    printDefaults: { bleedMm: 0, safeMm: 5, dpi: 600 },
  },
  {
    slug: 'laser-cut',
    name: 'Laser-Cut Work',
    tagline: 'Signage, lettering and acrylic shapes cut to a tenth of a millimetre.',
    description:
      'CO2 laser-cut plywood, MDF and cast acrylic for shopfront signage, wayfinding, keyrings and display pieces, with lacquer, paint or UV print finishing.',
    accent: '#8C4A2F',
    sortOrder: 6,
    printDefaults: { bleedMm: 0, safeMm: 6, dpi: 300 },
  },
] as const;

/* ================================================================ materials */

type MaterialSeed = {
  slug: string;
  name: string;
  kind: 'substrate' | 'finish';
  description: string;
  swatch: string;
  thicknessMm?: number;
  priceMultiplier?: number;
  pricePerSqCm?: number;
  pricePerUnit?: number;
};

const S = (slug: string, name: string, description: string, swatch: string, priceMultiplier = 1, pricePerSqCm = 0, pricePerUnit = 0, thicknessMm?: number): MaterialSeed => ({
  slug, name, kind: 'substrate', description, swatch, priceMultiplier, pricePerSqCm, pricePerUnit, thicknessMm,
});
const F = (slug: string, name: string, description: string, swatch: string, priceMultiplier = 1, pricePerSqCm = 0, pricePerUnit = 0): MaterialSeed => ({
  slug, name, kind: 'finish', description, swatch, priceMultiplier, pricePerSqCm, pricePerUnit,
});

export const MATERIALS: MaterialSeed[] = [
  // stickers
  S('vinyl-white-gloss', 'White gloss vinyl', 'Polymeric 80 micron vinyl with permanent adhesive; outdoor rated for 3 years.', '#FFFFFF', 1, 0, 0, 0.08),
  S('vinyl-white-matte', 'White matte vinyl', 'Glare-free matte face, ideal for packaging and laptops.', '#F4F1EA', 1, 0.5, 0, 0.08),
  S('vinyl-clear', 'Clear vinyl', 'Optically clear film for window and glass applications; white underprint included.', '#E8F1F5', 1.15, 0, 0, 0.08),
  S('vinyl-holographic', 'Holographic vinyl', 'Rainbow-shift holographic film for limited editions and merch drops.', '#C9C4E8', 1.6, 4, 0, 0.09),
  // roll labels
  S('label-paper-semigloss', 'Semi-gloss paper', 'Coated label paper for dry goods, candles and gift packaging.', '#FBFAF6', 1),
  S('label-bopp-white', 'White BOPP film', 'Water- and oil-resistant film for sauces, cosmetics and chilled products.', '#FFFFFF', 1.25),
  S('label-bopp-clear', 'Clear BOPP film', 'No-label look on glass and PET bottles.', '#EAF2F4', 1.35),
  S('label-kraft', 'Kraft paper', 'Natural brown uncoated stock for artisan and eco brands.', '#C8A27A', 1.1),
  S('label-metallic-silver', 'Metallised silver film', 'Brushed-silver film for premium spirits and beauty.', '#C0C4C8', 1.6),
  // race numbers
  S('tyvek-1056d', 'Tyvek 1056D', 'Tear-proof, water-resistant spunbond sheet; the standard for marathon bibs.', '#FAFAF7', 1, 0, 0, 0.15),
  S('synthetic-paper-200', 'Synthetic paper 200 micron', 'Smooth waterproof polypropylene paper; a cost-effective alternative to Tyvek.', '#FFFFFF', 0.85, 0, 0, 0.2),
  S('card-silk-350', '350gsm silk card', 'Heavyweight silk card for single-day event passes.', '#FBF8F2', 1, 0, 0, 0.4),
  S('synthetic-paper-300', 'Synthetic paper 300 micron', 'Rigid, waterproof, tear-proof pass stock for multi-day events.', '#FFFFFF', 1.35, 0, 0, 0.3),
  S('pvc-white-076', '0.76 mm white PVC', 'Credit-card weight PVC for reusable crew and VIP passes.', '#FFFFFF', 2.2, 0, 300, 0.76),
  // MTB
  S('foamex-3mm', '3 mm Foamex PVC', 'Lightweight closed-cell PVC board; the race-day standard.', '#FFFFFF', 1, 0, 0, 3),
  S('foamex-5mm', '5 mm Foamex PVC', 'Stiffer board that will not flutter at speed.', '#FFFFFF', 1.35, 0, 0, 5),
  S('acm-3mm', '3 mm aluminium composite (ACM)', 'Aluminium skins on a PE core; rigid, dent-resistant, multi-season.', '#E6E8EA', 2.1, 0, 0, 3),
  S('polypropylene-08', '0.8 mm flexible polypropylene', 'Bendable plate that survives crashes without snapping.', '#F7F7F7', 0.85, 0, 0, 0.8),
  S('correx-4mm', '4 mm Correx fluted board', 'Fluted polypropylene board for budget pit and paddock signage.', '#F2F2F2', 0.7, 0, 0, 4),
  // stamps
  S('stamp-body-classic', 'Classic self-inker', 'Durable plastic self-inking body with replaceable pad; 10,000+ impressions.', '#2B2B2B', 1),
  S('stamp-body-metal', 'Professional metal self-inker', 'Steel-frame mechanism for high-volume desks; 50,000+ impressions.', '#8D939A', 1.7),
  S('stamp-body-eco', 'Eco self-inker (recycled)', 'Body moulded from 70% recycled plastic.', '#4F6B4A', 1.05),
  S('mount-beech', 'Beech wood mount', 'Kiln-dried beech, sanded and oiled, with a printed index label.', '#D9B98C', 1),
  S('mount-sheesham', 'Sheesham wood mount', 'Hand-finished Indian rosewood with a rich, dark grain.', '#7B4B2A', 1.35),
  S('mount-acrylic-block', 'Clear acrylic block', 'Polished acrylic block so you can see exactly where you stamp.', '#E3EEF2', 1.2),
  // trophies
  S('acrylic-clear-5', '5 mm clear cast acrylic', 'Flame-polished edges, crystal clarity.', '#E6F2F5', 1, 0, 0, 5),
  S('acrylic-clear-10', '10 mm clear cast acrylic', 'Heavy, glass-like presence with polished edges.', '#DDEDF1', 1.7, 0, 0, 10),
  S('acrylic-frosted-10', '10 mm frosted acrylic', 'Satin-frosted body that makes engraving glow.', '#EEF1F2', 1.85, 0, 0, 10),
  S('acrylic-mirror-gold-5', '5 mm gold mirror acrylic', 'Mirror gold face for winners and podium awards.', '#D4AF37', 1.5, 0, 0, 5),
  S('plaque-walnut-mdf', 'Walnut-veneer MDF', 'Walnut veneer on 18 mm MDF with bevelled edges.', '#6B4A33', 1, 0, 0, 18),
  S('plaque-sheesham', 'Solid sheesham', 'Solid Indian rosewood, hand-oiled.', '#6E3F22', 1.6, 0, 0, 20),
  S('plaque-black-acrylic', 'Black acrylic on wood', 'Gloss black acrylic plate on a timber back board.', '#111111', 1.25),
  S('plaque-brushed-alu', 'Brushed aluminium on wood', 'Anodised brushed aluminium plate on a walnut back board.', '#B9BEC4', 1.4),
  // laser-cut signs
  S('ply-birch-3', '3 mm birch plywood', 'BB-grade birch ply for indoor signage and lettering.', '#E3C99A', 1, 0, 0, 3),
  S('ply-birch-6', '6 mm birch plywood', 'Thicker ply for freestanding and wall-mounted signs.', '#DDBF8C', 1.4, 0, 0, 6),
  S('mdf-6', '6 mm MDF', 'Smooth MDF, the best base for painted signage.', '#B08A64', 0.9, 0, 0, 6),
  S('sign-acrylic-colour-3', '3 mm coloured acrylic', 'Opaque cast acrylic in 20 stock colours.', '#C8642D', 1.6, 0, 0, 3),
  S('sign-acrylic-clear-5', '5 mm clear cast acrylic', 'Premium clear acrylic sign panel with polished edges.', '#E6F2F5', 2, 0, 0, 5),
  // acrylic shapes
  S('shape-acrylic-clear-3', '3 mm clear acrylic', 'Crystal-clear cast acrylic.', '#E6F2F5', 1, 0, 0, 3),
  S('shape-acrylic-frosted-3', '3 mm frosted acrylic', 'Satin finish both sides.', '#EEF1F2', 1.1, 0, 0, 3),
  S('shape-acrylic-glitter-3', '3 mm glitter acrylic', 'Fine-glitter acrylic for party and gift pieces.', '#D8C3E8', 1.4, 0, 0, 3),
  S('shape-acrylic-mirror-gold-3', '3 mm gold mirror acrylic', 'Mirror gold for wedding and luxury pieces.', '#D4AF37', 1.5, 0, 0, 3),
  S('shape-acrylic-clear-5', '5 mm clear acrylic', 'Chunky clear acrylic with real heft.', '#DDEDF1', 1.45, 0, 0, 5),

  // finishes
  F('finish-none', 'No finish', 'Printed surface left as-is.', '#FFFFFF'),
  F('laminate-gloss', 'Gloss laminate', 'UV-stable gloss over-laminate; boosts colour and scratch resistance.', '#F7FBFF', 1, 6),
  F('laminate-matte', 'Matte laminate', 'Soft matte over-laminate; no glare under event lighting.', '#F0EFEA', 1, 6),
  F('laminate-antiscuff', 'Anti-scuff matte laminate', 'Heavy-duty textured laminate that shrugs off mud and pressure washers.', '#E9E8E2', 1, 8),
  F('varnish-gloss-uv', 'Gloss UV varnish', 'Inline gloss varnish for roll labels.', '#F7FBFF', 1, 1),
  F('laminate-matte-roll', 'Matte roll laminate', 'Matte film laminate applied inline on roll labels.', '#F0EFEA', 1, 2),
  F('trophy-uv-print', 'Full-colour UV print', 'CMYK + white UV print direct to acrylic.', '#FFFFFF'),
  F('trophy-engrave', 'Laser engraving only', 'Frosted laser engraving, no ink.', '#EEF1F2', 0.9),
  F('trophy-uv-engrave', 'UV print + engraving', 'Colour logo print with engraved recipient details.', '#F2F2F2', 1, 6),
  F('plaque-gold-fill', 'Gold-fill engraving', 'Engraved lettering hand-filled with gold paint.', '#D4AF37', 1, 0, 15000),
  F('plaque-satin-lacquer', 'Satin lacquer', 'Protective satin lacquer over the whole face.', '#F1E9DC', 1, 5),
  F('wood-raw', 'Raw (sanded)', 'Sanded and dust-free, ready to paint or display.', '#E3C99A'),
  F('wood-clear-lacquer', 'Clear matte lacquer', 'Moisture-resistant matte lacquer.', '#EADBC0', 1, 2),
  F('wood-painted-face', 'Painted face colour', 'Face sprayed in a colour of your choice before cutting.', '#1F2A44', 1, 4),
  F('acrylic-uv-print', 'UV print (one side)', 'Full-colour UV print on one face.', '#FFFFFF', 1, 8),
  F('acrylic-engraved', 'Engraved detail', 'Laser-engraved detail on the reverse face.', '#EEF1F2', 1, 3),
];

/* ================================================================ templates helpers */

type El = Record<string, unknown>;
let elCounter = 0;
function txt(text: string, x: number, y: number, width: number, height: number, fontFamily: string, fontSize: number, o: El = {}): El {
  elCounter++;
  return {
    id: `t${elCounter}`,
    type: 'text',
    name: (o.name as string) ?? text.replace(/[{}]/g, '').slice(0, 40),
    x, y, width, height,
    text,
    fontFamily,
    fontWeight: 400,
    fontSize,
    fill: '#1F2A44',
    align: 'center',
    verticalAlign: 'middle',
    fit: 'shrink',
    minFontSize: Math.max(5, Math.round(fontSize * 0.45)),
    maxFontSize: Math.round(fontSize * 1.15),
    lineHeight: 1.15,
    zIndex: 10 + elCounter,
    ...o,
  };
}
function shp(name: string, x: number, y: number, width: number, height: number, fill: string, o: El = {}): El {
  elCounter++;
  return { id: `s${elCounter}`, type: 'shape', name, x, y, width, height, fill, shape: 'rect', zIndex: elCounter, ...o };
}

type TemplateSeed = { name: string; description: string; widthMm: number; heightMm: number; background: string; tags: string[]; elements: El[] };

/* ================================================================ products */

type AttrSeed = {
  key: string;
  label: string;
  type: 'select' | 'boolean' | 'number' | 'text';
  helpText?: string;
  required?: boolean;
  defaultValue?: string | number | boolean;
  options?: { value: string; label: string; pricePerUnit?: number; pricePerOrder?: number; priceMultiplier?: number }[];
  booleanPrice?: { pricePerUnit?: number; pricePerOrder?: number };
  numberConfig?: { min?: number; max?: number; pricePerUnitPerStep?: number };
  textConfig?: { maxLength: number };
};

type ProductSeed = {
  slug: string;
  category: (typeof CATEGORIES)[number]['slug'];
  name: string;
  summary: string;
  description: string;
  highlights: string[];
  tags: string[];
  pricing: { baseUnitPrice: number; ratePerSqCm: number; setupFee: number; minUnitPrice: number };
  dimensions: {
    minWidthMm: number; maxWidthMm: number; minHeightMm: number; maxHeightMm: number; stepMm: number;
    defaultWidthMm: number; defaultHeightMm: number; presets: { label: string; widthMm: number; heightMm: number }[];
  };
  quantity: { min: number; max: number; step: number; default: number };
  materials: string[];
  finishes: string[];
  print: { bleedMm: number; safeMm: number; dpi: number; shape: 'rect' | 'rounded' | 'circle'; cornerRadiusMm: number; allowedFonts: string[]; minFontSizePt: number; maxFontSizePt: number };
  supportsVariableData?: boolean;
  leadTimeDays: number;
  sortOrder: number;
  attributes: AttrSeed[];
  templates: TemplateSeed[];
};

const NAVY = '#1F2A44';
const PAPER = '#F4EFE6';
const COPPER = '#C8642D';
const FOREST = '#2F5D50';

export const PRODUCTS: ProductSeed[] = [
  /* ---------------------------------------------------------------- labels & stickers */
  {
    slug: 'custom-vinyl-stickers',
    category: 'labels-stickers',
    name: 'Custom Vinyl Stickers',
    summary: 'Contour-cut vinyl stickers in any size, printed in vivid CMYK and rated for three years outdoors.',
    description:
      'Our signature sticker. Printed at 1200 dpi with eco-solvent inks on 80 micron polymeric vinyl, then contour-cut to the exact outline of your artwork. Choose gloss, matte, clear or holographic film and add a laminate for scratch and UV protection. Dishwasher-safe, waterproof and fade-resistant - built for laptops, bottles, packaging and shopfront glass.',
    highlights: [
      'Waterproof, UV-resistant vinyl rated 3 years outdoors',
      'Contour-cut to your artwork - any shape, no minimum complexity',
      'Gloss, matte, clear and holographic films',
      'Free digital proof before anything is printed',
    ],
    tags: ['sticker', 'vinyl', 'die-cut', 'labels', 'laptop', 'packaging'],
    pricing: { baseUnitPrice: 400, ratePerSqCm: 30, setupFee: 19900, minUnitPrice: 600 },
    dimensions: {
      minWidthMm: 20, maxWidthMm: 300, minHeightMm: 20, maxHeightMm: 300, stepMm: 1, defaultWidthMm: 50, defaultHeightMm: 50,
      presets: [
        { label: 'Mini 38 x 38 mm', widthMm: 38, heightMm: 38 },
        { label: 'Standard 50 x 50 mm', widthMm: 50, heightMm: 50 },
        { label: 'Large 75 x 75 mm', widthMm: 75, heightMm: 75 },
        { label: 'XL 100 x 100 mm', widthMm: 100, heightMm: 100 },
        { label: 'Bumper 100 x 50 mm', widthMm: 100, heightMm: 50 },
      ],
    },
    quantity: { min: 25, max: 10000, step: 1, default: 100 },
    materials: ['vinyl-white-gloss', 'vinyl-white-matte', 'vinyl-clear', 'vinyl-holographic'],
    finishes: ['finish-none', 'laminate-gloss', 'laminate-matte'],
    print: { bleedMm: 2, safeMm: 3, dpi: 300, shape: 'rounded', cornerRadiusMm: 3, allowedFonts: [], minFontSizePt: 6, maxFontSizePt: 200 },
    leadTimeDays: 4,
    sortOrder: 10,
    attributes: [
      {
        key: 'cutType', label: 'Cut style', type: 'select', required: true, defaultValue: 'die_cut',
        helpText: 'Die-cut singles are cut through the backing; kiss-cut leaves them on a shared sheet.',
        options: [
          { value: 'die_cut', label: 'Die-cut singles' },
          { value: 'kiss_cut', label: 'Kiss-cut on sheets', pricePerUnit: 0, priceMultiplier: 0.95 },
          { value: 'contour_complex', label: 'Complex contour (inner cut-outs)', priceMultiplier: 1.12 },
        ],
      },
      { key: 'crackPeel', label: 'Crack-and-peel split back', type: 'boolean', defaultValue: false, booleanPrice: { pricePerUnit: 50 }, helpText: 'A slit in the liner makes stickers faster to peel.' },
    ],
    templates: [
      {
        name: 'Round brand badge', description: 'Bold circular badge with a name and tagline.', widthMm: 50, heightMm: 50, background: NAVY, tags: ['badge', 'logo'],
        elements: [
          shp('Badge disc', -2, -2, 54, 54, NAVY, { shape: 'ellipse' }),
          shp('Copper ring', 4, 4, 42, 42, COPPER, { shape: 'ellipse' }),
          shp('Inner disc', 6, 6, 38, 38, NAVY, { shape: 'ellipse' }),
          txt('YOUR BRAND', 8, 17, 34, 12, 'Bebas Neue', 22, { fill: PAPER }),
          txt('EST. 2025', 10, 30, 30, 5, 'Space Grotesk', 8, { fill: COPPER, fontWeight: 700, letterSpacing: 2 }),
        ],
      },
      {
        name: 'Product label strip', description: 'Landscape label for jars and boxes.', widthMm: 100, heightMm: 50, background: PAPER, tags: ['packaging'],
        elements: [
          shp('Side band', -2, -2, 26, 54, FOREST),
          txt('Small Batch', 28, 8, 66, 14, 'Playfair Display', 22, { fontWeight: 700, align: 'left' }),
          txt('Hand-poured soy candle · 200 g', 28, 25, 66, 7, 'Inter', 9, { align: 'left', fill: '#5B6170' }),
          txt('Bengaluru', 28, 36, 66, 6, 'JetBrains Mono', 7, { align: 'left', fill: COPPER }),
        ],
      },
    ],
  },
  {
    slug: 'roll-product-labels',
    category: 'labels-stickers',
    name: 'Roll Product Labels',
    summary: 'Machine-applicable roll labels on paper or BOPP film, wound to your core size and direction.',
    description:
      'Flexo-quality digital roll labels for food, beverage and cosmetics. Choose paper, white or clear BOPP, kraft or metallised film; add inline varnish or laminate; and we wind to your applicator\'s core and unwind direction. Every run ships with a printed roll ticket and a QC sample.',
    highlights: [
      'Wound on 76 mm or 40 mm cores for hand or machine application',
      'Oil- and water-resistant BOPP options for chilled and wet products',
      'Consistent colour across reorders with stored press profiles',
      'Volume pricing from 250 labels',
    ],
    tags: ['roll labels', 'product labels', 'bopp', 'packaging', 'jar labels', 'bottle labels'],
    pricing: { baseUnitPrice: 80, ratePerSqCm: 4, setupFee: 150000, minUnitPrice: 150 },
    dimensions: {
      minWidthMm: 30, maxWidthMm: 150, minHeightMm: 20, maxHeightMm: 200, stepMm: 1, defaultWidthMm: 90, defaultHeightMm: 60,
      presets: [
        { label: 'Jar lid 50 x 50 mm', widthMm: 50, heightMm: 50 },
        { label: 'Jar front 90 x 60 mm', widthMm: 90, heightMm: 60 },
        { label: 'Bottle 100 x 120 mm', widthMm: 100, heightMm: 120 },
        { label: 'Pouch 70 x 100 mm', widthMm: 70, heightMm: 100 },
      ],
    },
    quantity: { min: 250, max: 50000, step: 250, default: 1000 },
    materials: ['label-paper-semigloss', 'label-bopp-white', 'label-bopp-clear', 'label-kraft', 'label-metallic-silver'],
    finishes: ['finish-none', 'varnish-gloss-uv', 'laminate-matte-roll'],
    print: { bleedMm: 1.5, safeMm: 2.5, dpi: 300, shape: 'rounded', cornerRadiusMm: 2, allowedFonts: [], minFontSizePt: 5, maxFontSizePt: 120 },
    leadTimeDays: 6,
    sortOrder: 11,
    attributes: [
      {
        key: 'coreSize', label: 'Core size', type: 'select', required: true, defaultValue: '76',
        options: [
          { value: '76', label: '76 mm (machine applicator)' },
          { value: '40', label: '40 mm (hand dispenser)' },
        ],
      },
      {
        key: 'unwind', label: 'Unwind direction', type: 'select', required: true, defaultValue: 'top_first',
        helpText: 'Which edge of the label comes off the roll first.',
        options: [
          { value: 'top_first', label: 'Top edge first (outside wound)' },
          { value: 'bottom_first', label: 'Bottom edge first (outside wound)' },
          { value: 'left_first', label: 'Left edge first' },
          { value: 'right_first', label: 'Right edge first' },
        ],
      },
      { key: 'perforated', label: 'Perforate between labels', type: 'boolean', defaultValue: false, booleanPrice: { pricePerUnit: 15, pricePerOrder: 50000 } },
    ],
    templates: [
      {
        name: 'Artisan jar label', description: 'Serif product name with a colour footer band.', widthMm: 90, heightMm: 60, background: PAPER, tags: ['food', 'jar'],
        elements: [
          shp('Footer band', -1.5, 43, 93, 18.5, FOREST),
          txt('Wild Forest Honey', 5, 8, 80, 14, 'Playfair Display', 20, { fontWeight: 700 }),
          txt('RAW · UNFILTERED · 350 g', 5, 25, 80, 6, 'Inter', 7, { fontWeight: 700, letterSpacing: 1.5, fill: COPPER }),
          txt('Small batch from the Nilgiri hills', 5, 46, 80, 9, 'Space Grotesk', 8, { fill: PAPER }),
        ],
      },
    ],
  },

  /* ---------------------------------------------------------------- race numbers */
  {
    slug: 'running-race-bibs',
    category: 'race-numbers',
    name: 'Running Race Bibs',
    summary: 'Tear-proof Tyvek race numbers, individually numbered and named from your entry CSV.',
    description:
      'Race bibs that survive sweat, rain and four safety pins. Upload your entry list as a CSV and we variable-data print every runner\'s number and name, check for duplicates and overflowing names before you approve, and pack in start-number order. Optional pre-punched pin holes and tear-off tabs for bag drop or prize draws.',
    highlights: [
      'Tyvek 1056D or synthetic paper - waterproof and tear-proof',
      'Variable-data numbering and names straight from your CSV',
      'Duplicate and long-name checks before you approve the proof',
      'Packed in number order, ready for race-pack collection',
    ],
    tags: ['race bib', 'marathon', 'running', 'race number', 'tyvek', 'event'],
    pricing: { baseUnitPrice: 600, ratePerSqCm: 2.5, setupFee: 49900, minUnitPrice: 800 },
    dimensions: {
      minWidthMm: 100, maxWidthMm: 297, minHeightMm: 80, maxHeightMm: 210, stepMm: 1, defaultWidthMm: 210, defaultHeightMm: 148,
      presets: [
        { label: 'A5 standard 210 x 148 mm', widthMm: 210, heightMm: 148 },
        { label: 'Trail 180 x 140 mm', widthMm: 180, heightMm: 140 },
        { label: 'Marathon 240 x 200 mm', widthMm: 240, heightMm: 200 },
        { label: 'Kids 150 x 110 mm', widthMm: 150, heightMm: 110 },
      ],
    },
    quantity: { min: 50, max: 20000, step: 1, default: 500 },
    materials: ['tyvek-1056d', 'synthetic-paper-200'],
    finishes: [],
    print: { bleedMm: 3, safeMm: 5, dpi: 300, shape: 'rect', cornerRadiusMm: 0, allowedFonts: [], minFontSizePt: 6, maxFontSizePt: 220 },
    supportsVariableData: true,
    leadTimeDays: 5,
    sortOrder: 20,
    attributes: [
      {
        key: 'pinHoles', label: 'Safety-pin holes', type: 'select', required: true, defaultValue: 'none',
        options: [
          { value: 'none', label: 'No holes (pins through the sheet)' },
          { value: 'four', label: '4 pre-punched pin holes', pricePerUnit: 100 },
        ],
      },
      { key: 'tearOffTab', label: 'Tear-off tab (bag drop / prize draw)', type: 'boolean', defaultValue: false, booleanPrice: { pricePerUnit: 150 } },
      { key: 'safetyPins', label: 'Include 4 safety pins per bib', type: 'boolean', defaultValue: false, booleanPrice: { pricePerUnit: 120 } },
    ],
    templates: [
      {
        name: 'Classic road race bib', description: 'Header band, giant number and runner name - variable data ready.', widthMm: 210, heightMm: 148, background: '#FFFFFF', tags: ['variable-data', 'road'],
        elements: [
          shp('Header band', -3, -3, 216, 33, COPPER),
          shp('Footer band', -3, 130, 216, 21, NAVY),
          txt('RIVERSIDE 10K · 2025', 10, 7, 190, 15, 'Oswald', 24, { fill: '#FFFFFF', fontWeight: 700, letterSpacing: 2 }),
          txt('{{bib}}', 10, 35, 190, 74, 'Bebas Neue', 170, { name: 'Bib number', minFontSize: 60, maxFontSize: 200 }),
          txt('{{name}}', 10, 110, 190, 17, 'Space Grotesk', 28, { name: 'Runner name', fontWeight: 700, textTransform: 'uppercase', minFontSize: 12, maxFontSize: 32 }),
          txt('START 06:00  ·  WAVE A  ·  EMERGENCY +91 80 0000 0000', 10, 133, 190, 9, 'Inter', 9, { fill: '#FFFFFF' }),
        ],
      },
    ],
  },
  {
    slug: 'event-lanyard-passes',
    category: 'race-numbers',
    name: 'Event Lanyard Passes',
    summary: 'Personalised delegate, crew and VIP passes with optional printed lanyards.',
    description:
      'Accreditation that looks as considered as your event. Variable-data print every attendee\'s name and role from a CSV, choose card, synthetic or PVC stock, and add plain or custom-printed lanyards. Passes are slot-punched and packed alphabetically for a fast registration desk.',
    highlights: [
      'Name and role personalised for every attendee from your CSV',
      'Silk card, waterproof synthetic or reusable PVC',
      'Plain or custom-printed 20 mm lanyards',
      'Slot-punched and sorted alphabetically for check-in',
    ],
    tags: ['lanyard', 'badge', 'event pass', 'conference', 'accreditation', 'name badge'],
    pricing: { baseUnitPrice: 1500, ratePerSqCm: 4, setupFee: 49900, minUnitPrice: 1800 },
    dimensions: {
      minWidthMm: 54, maxWidthMm: 150, minHeightMm: 54, maxHeightMm: 210, stepMm: 1, defaultWidthMm: 100, defaultHeightMm: 140,
      presets: [
        { label: 'Portrait 100 x 140 mm', widthMm: 100, heightMm: 140 },
        { label: 'A6 105 x 148 mm', widthMm: 105, heightMm: 148 },
        { label: 'Card 86 x 54 mm', widthMm: 86, heightMm: 54 },
      ],
    },
    quantity: { min: 25, max: 5000, step: 1, default: 200 },
    materials: ['card-silk-350', 'synthetic-paper-300', 'pvc-white-076'],
    finishes: ['finish-none', 'laminate-matte', 'laminate-gloss'],
    print: { bleedMm: 2, safeMm: 4, dpi: 300, shape: 'rounded', cornerRadiusMm: 3, allowedFonts: [], minFontSizePt: 6, maxFontSizePt: 120 },
    supportsVariableData: true,
    leadTimeDays: 5,
    sortOrder: 21,
    attributes: [
      {
        key: 'lanyard', label: 'Lanyard', type: 'select', required: true, defaultValue: 'none',
        options: [
          { value: 'none', label: 'Pass only' },
          { value: 'plain_15', label: '15 mm plain lanyard (black / navy)', pricePerUnit: 2500 },
          { value: 'printed_20', label: '20 mm custom-printed lanyard', pricePerUnit: 6500, pricePerOrder: 150000 },
        ],
      },
      {
        key: 'punch', label: 'Hole punch', type: 'select', required: true, defaultValue: 'slot',
        options: [
          { value: 'slot', label: 'Slot punch (top centre)' },
          { value: 'two_round', label: 'Two round holes' },
          { value: 'none', label: 'No punch (pouch)' },
        ],
      },
      { key: 'doubleSided', label: 'Print the reverse (schedule / map)', type: 'boolean', defaultValue: false, booleanPrice: { pricePerUnit: 600 } },
    ],
    templates: [
      {
        name: 'Conference delegate pass', description: 'Name and role personalised per attendee.', widthMm: 100, heightMm: 140, background: '#FFFFFF', tags: ['variable-data', 'conference'],
        elements: [
          shp('Header', -2, -2, 104, 36, NAVY),
          shp('Role band', -2, 110, 104, 32, COPPER),
          txt('MAKERS SUMMIT 2025', 8, 15, 84, 11, 'Space Grotesk', 15, { fill: '#FFFFFF', fontWeight: 700, letterSpacing: 1 }),
          txt('{{name}}', 8, 52, 84, 22, 'Space Grotesk', 28, { name: 'Attendee name', fontWeight: 700, minFontSize: 12, maxFontSize: 32 }),
          txt('Hall B · 12-14 March · Bengaluru', 8, 80, 84, 8, 'Inter', 9, { fill: '#5B6170' }),
          txt('{{role}}', 8, 116, 84, 16, 'Oswald', 22, { name: 'Role', fill: '#FFFFFF', fontWeight: 700, textTransform: 'uppercase', letterSpacing: 2, minFontSize: 10, maxFontSize: 24 }),
        ],
      },
    ],
  },

  /* ---------------------------------------------------------------- MTB boards */
  {
    slug: 'mtb-handlebar-number-boards',
    category: 'mtb-boards',
    name: 'MTB Handlebar Number Boards',
    summary: 'Rigid or flexible race plates, numbered per rider and pre-drilled for cable ties.',
    description:
      'Handlebar plates engineered for gravity, enduro and XC. Choose 3 or 5 mm Foamex, flexible polypropylene or multi-season ACM, finish with our anti-scuff laminate, and we drill the cable-tie holes for you. Upload a start list CSV to print every rider\'s number and name in one run.',
    highlights: [
      'Pre-drilled cable-tie holes, ties included on request',
      'Anti-scuff laminate survives mud, rain and pressure washers',
      'Rider number and name from your start-list CSV',
      'Rounded 10 mm corners - no sharp edges in a crash',
    ],
    tags: ['mtb', 'number board', 'race plate', 'enduro', 'downhill', 'cycling'],
    pricing: { baseUnitPrice: 4000, ratePerSqCm: 15, setupFee: 49900, minUnitPrice: 5000 },
    dimensions: {
      minWidthMm: 120, maxWidthMm: 300, minHeightMm: 100, maxHeightMm: 260, stepMm: 1, defaultWidthMm: 210, defaultHeightMm: 180,
      presets: [
        { label: 'XC 180 x 160 mm', widthMm: 180, heightMm: 160 },
        { label: 'Enduro 210 x 180 mm', widthMm: 210, heightMm: 180 },
        { label: 'Downhill 240 x 210 mm', widthMm: 240, heightMm: 210 },
      ],
    },
    quantity: { min: 10, max: 2000, step: 1, default: 100 },
    materials: ['foamex-3mm', 'foamex-5mm', 'polypropylene-08', 'acm-3mm'],
    finishes: ['finish-none', 'laminate-gloss', 'laminate-antiscuff'],
    print: { bleedMm: 3, safeMm: 6, dpi: 300, shape: 'rounded', cornerRadiusMm: 10, allowedFonts: [], minFontSizePt: 8, maxFontSizePt: 260 },
    supportsVariableData: true,
    leadTimeDays: 6,
    sortOrder: 30,
    attributes: [
      {
        key: 'cableTieHoles', label: 'Cable-tie holes', type: 'select', required: true, defaultValue: 'three',
        options: [
          { value: 'none', label: 'No holes' },
          { value: 'three', label: '3 holes (standard)', pricePerUnit: 300 },
          { value: 'four', label: '4 holes (wide bars)', pricePerUnit: 400 },
        ],
      },
      { key: 'cableTies', label: 'Include UV-stable cable ties', type: 'boolean', defaultValue: false, booleanPrice: { pricePerUnit: 500 } },
      { key: 'reflective', label: 'Reflective number layer', type: 'boolean', defaultValue: false, booleanPrice: { pricePerUnit: 2500 }, helpText: 'Retro-reflective film behind the number for dawn starts and tunnels.' },
    ],
    templates: [
      {
        name: 'Enduro race plate', description: 'Series band, oversized rider number and name.', widthMm: 210, heightMm: 180, background: '#FFFFFF', tags: ['variable-data', 'enduro'],
        elements: [
          shp('Series band', -3, -3, 216, 38, FOREST),
          shp('Bottom stripe', -3, 160, 216, 23, COPPER),
          txt('GRAVITY ENDURO SERIES', 12, 9, 186, 16, 'Oswald', 22, { fill: '#FFFFFF', fontWeight: 700, letterSpacing: 2 }),
          txt('{{number}}', 12, 40, 186, 90, 'Bebas Neue', 200, { name: 'Race number', minFontSize: 80, maxFontSize: 240 }),
          txt('{{rider}}', 12, 135, 186, 20, 'Space Grotesk', 28, { name: 'Rider name', fontWeight: 700, textTransform: 'uppercase', minFontSize: 12, maxFontSize: 32 }),
        ],
      },
    ],
  },
  {
    slug: 'mtb-pit-boards',
    category: 'mtb-boards',
    name: 'MTB Pit Boards',
    summary: 'Large-format team and pit signage for race villages, paddocks and podiums.',
    description:
      'Make your pit easy to find. Large-format boards on Foamex, ACM or budget Correx, printed edge-to-edge and finished with eyelets, ground stakes or a cut-out carry handle. Light enough to strap to a gazebo, tough enough for a full season on the circuit.',
    highlights: [
      'Edge-to-edge print up to 1200 x 900 mm',
      'Brass eyelets or ground-stake brackets fitted',
      'Optional cut-out carry handle',
      'Season-proof ACM option for travelling teams',
    ],
    tags: ['pit board', 'team sign', 'signage', 'paddock', 'mtb'],
    pricing: { baseUnitPrice: 15000, ratePerSqCm: 4, setupFee: 0, minUnitPrice: 20000 },
    dimensions: {
      minWidthMm: 300, maxWidthMm: 1200, minHeightMm: 200, maxHeightMm: 900, stepMm: 5, defaultWidthMm: 600, defaultHeightMm: 400,
      presets: [
        { label: 'Small 450 x 300 mm', widthMm: 450, heightMm: 300 },
        { label: 'Standard 600 x 400 mm', widthMm: 600, heightMm: 400 },
        { label: 'Large 900 x 600 mm', widthMm: 900, heightMm: 600 },
      ],
    },
    quantity: { min: 1, max: 200, step: 1, default: 2 },
    materials: ['foamex-5mm', 'acm-3mm', 'correx-4mm'],
    finishes: ['finish-none', 'laminate-matte', 'laminate-gloss'],
    print: { bleedMm: 3, safeMm: 10, dpi: 150, shape: 'rect', cornerRadiusMm: 0, allowedFonts: [], minFontSizePt: 12, maxFontSizePt: 600 },
    leadTimeDays: 5,
    sortOrder: 31,
    attributes: [
      {
        key: 'mounting', label: 'Mounting', type: 'select', required: true, defaultValue: 'none',
        options: [
          { value: 'none', label: 'No fixings' },
          { value: 'eyelets', label: '4 brass eyelets', pricePerUnit: 2000 },
          { value: 'stake', label: 'Ground-stake bracket', pricePerUnit: 18000 },
        ],
      },
      { key: 'carryHandle', label: 'Cut-out carry handle', type: 'boolean', defaultValue: false, booleanPrice: { pricePerUnit: 3500 } },
    ],
    templates: [
      {
        name: 'Team pit board', description: 'Huge team name with a sponsor band.', widthMm: 600, heightMm: 400, background: NAVY, tags: ['team'],
        elements: [
          shp('Background', -3, -3, 606, 406, NAVY),
          shp('Sponsor band', -3, 280, 606, 123, COPPER),
          txt('TEAM NAME RACING', 30, 50, 540, 120, 'Bebas Neue', 280, { fill: PAPER, minFontSize: 60, maxFontSize: 320 }),
          txt('PIT 14 · MECHANIC ON DUTY', 30, 190, 540, 40, 'Space Grotesk', 60, { fill: COPPER, fontWeight: 700, minFontSize: 24, maxFontSize: 70 }),
          txt('POWERED BY YOUR SPONSOR', 30, 310, 540, 50, 'Oswald', 72, { fill: NAVY, fontWeight: 700, letterSpacing: 4, minFontSize: 24, maxFontSize: 80 }),
        ],
      },
    ],
  },

  /* ---------------------------------------------------------------- stamps */
  {
    slug: 'self-inking-stamps',
    category: 'stamps',
    name: 'Self-Inking Stamps',
    summary: 'Office self-inkers in standard mechanism sizes with a laser-engraved polymer die.',
    description:
      'Crisp, consistent impressions for invoices, envelopes and approvals. Pick a standard mechanism size, a body and ink colour; we laser-engrave the die at 600 dpi so fine text and logos stay sharp for tens of thousands of impressions. Replacement pads available.',
    highlights: [
      'Standard mechanism sizes from 38 x 14 mm to 70 x 25 mm',
      'Laser-engraved dies hold detail down to 5 pt text',
      'Black, blue, red, green or violet ink',
      'Dispatched next working day after proof approval',
    ],
    tags: ['stamp', 'self-inking', 'office', 'address stamp', 'rubber stamp'],
    pricing: { baseUnitPrice: 30000, ratePerSqCm: 1200, setupFee: 0, minUnitPrice: 35000 },
    dimensions: {
      minWidthMm: 10, maxWidthMm: 75, minHeightMm: 10, maxHeightMm: 40, stepMm: 1, defaultWidthMm: 47, defaultHeightMm: 18,
      presets: [
        { label: '38 x 14 mm (3 lines)', widthMm: 38, heightMm: 14 },
        { label: '47 x 18 mm (4 lines)', widthMm: 47, heightMm: 18 },
        { label: '58 x 22 mm (5 lines)', widthMm: 58, heightMm: 22 },
        { label: '64 x 26 mm (6 lines)', widthMm: 64, heightMm: 26 },
        { label: '70 x 25 mm (6 lines)', widthMm: 70, heightMm: 25 },
        { label: '40 x 40 mm square', widthMm: 40, heightMm: 40 },
      ],
    },
    quantity: { min: 1, max: 100, step: 1, default: 1 },
    materials: ['stamp-body-classic', 'stamp-body-eco', 'stamp-body-metal'],
    finishes: [],
    print: { bleedMm: 0, safeMm: 1, dpi: 600, shape: 'rect', cornerRadiusMm: 0, allowedFonts: [], minFontSizePt: 5, maxFontSizePt: 72 },
    leadTimeDays: 2,
    sortOrder: 40,
    attributes: [
      {
        key: 'inkColour', label: 'Ink colour', type: 'select', required: true, defaultValue: 'black',
        options: [
          { value: 'black', label: 'Black' },
          { value: 'blue', label: 'Blue' },
          { value: 'red', label: 'Red' },
          { value: 'green', label: 'Green' },
          { value: 'violet', label: 'Violet' },
          { value: 'two_colour', label: 'Two-colour pad (blue / red)', pricePerUnit: 15000 },
        ],
      },
      { key: 'sparePads', label: 'Spare ink pads', type: 'number', defaultValue: 0, numberConfig: { min: 0, max: 5, pricePerUnitPerStep: 9000 } },
    ],
    templates: [
      {
        name: 'Company address stamp', description: 'Name, address and GSTIN in two type sizes.', widthMm: 47, heightMm: 18, background: '#FFFFFF', tags: ['office'],
        elements: [
          txt('ACME TRADING CO.', 2, 1.5, 43, 5, 'Inter', 10, { fontWeight: 700, fill: '#111111', minFontSize: 6, maxFontSize: 12 }),
          txt('12 MG Road, Bengaluru 560001\nGSTIN 29ABCDE1234F1Z5', 2, 7, 43, 9.5, 'Inter', 7, { fill: '#111111', minFontSize: 5, maxFontSize: 8 }),
        ],
      },
      {
        name: 'Received / paid stamp', description: 'Bold status stamp with a date line.', widthMm: 38, heightMm: 14, background: '#FFFFFF', tags: ['office', 'accounts'],
        elements: [
          txt('PAID', 2, 1.5, 34, 7, 'Oswald', 16, { fontWeight: 700, fill: '#111111', letterSpacing: 3, minFontSize: 8, maxFontSize: 18 }),
          txt('Date: ____ / ____ / ______', 2, 9, 34, 3.5, 'JetBrains Mono', 6, { fill: '#111111', minFontSize: 5, maxFontSize: 7 }),
        ],
      },
    ],
  },
  {
    slug: 'wooden-rubber-stamps',
    category: 'stamps',
    name: 'Wooden Rubber Stamps',
    summary: 'Hand-finished wooden or acrylic-block stamps for makers, packaging and stationery.',
    description:
      'Natural rubber dies, laser-engraved and hand-mounted on beech, sheesham or clear acrylic. Perfect for kraft packaging, tags and wedding stationery. Pair with an ink pad in your brand colour.',
    highlights: [
      'Natural rubber die, laser-engraved for crisp edges',
      'Beech, sheesham or clear acrylic mounts',
      'Any size from 15 x 15 mm to 150 x 100 mm',
      'Matching ink pads available',
    ],
    tags: ['rubber stamp', 'wooden stamp', 'craft', 'packaging', 'logo stamp'],
    pricing: { baseUnitPrice: 18000, ratePerSqCm: 500, setupFee: 0, minUnitPrice: 22000 },
    dimensions: {
      minWidthMm: 15, maxWidthMm: 150, minHeightMm: 15, maxHeightMm: 100, stepMm: 1, defaultWidthMm: 50, defaultHeightMm: 30,
      presets: [
        { label: 'Tag 30 x 30 mm', widthMm: 30, heightMm: 30 },
        { label: 'Logo 50 x 30 mm', widthMm: 50, heightMm: 30 },
        { label: 'Packaging 75 x 50 mm', widthMm: 75, heightMm: 50 },
        { label: 'Large 100 x 75 mm', widthMm: 100, heightMm: 75 },
      ],
    },
    quantity: { min: 1, max: 200, step: 1, default: 1 },
    materials: ['mount-beech', 'mount-sheesham', 'mount-acrylic-block'],
    finishes: [],
    print: { bleedMm: 0, safeMm: 1.5, dpi: 600, shape: 'rect', cornerRadiusMm: 0, allowedFonts: [], minFontSizePt: 5, maxFontSizePt: 120 },
    leadTimeDays: 3,
    sortOrder: 41,
    attributes: [
      {
        key: 'handle', label: 'Grip', type: 'select', required: true, defaultValue: 'block',
        options: [
          { value: 'block', label: 'Flat block grip' },
          { value: 'knob', label: 'Turned knob handle', pricePerUnit: 6000 },
        ],
      },
      {
        key: 'inkPad', label: 'Ink pad', type: 'select', required: true, defaultValue: 'none',
        options: [
          { value: 'none', label: 'No ink pad' },
          { value: 'black', label: 'Black pigment pad', pricePerUnit: 12000 },
          { value: 'brown', label: 'Kraft brown pad', pricePerUnit: 12000 },
          { value: 'white', label: 'White opaque pad (for kraft)', pricePerUnit: 15000 },
        ],
      },
    ],
    templates: [
      {
        name: 'Handmade by maker mark', description: 'Three-line maker mark for packaging.', widthMm: 50, heightMm: 30, background: '#FFFFFF', tags: ['craft'],
        elements: [
          txt('HANDMADE BY', 3, 3.5, 44, 5, 'Oswald', 9, { fill: '#111111', letterSpacing: 2, minFontSize: 6, maxFontSize: 10 }),
          txt('Studio Name', 3, 9.5, 44, 10, 'Playfair Display', 18, { fill: '#111111', fontWeight: 700, minFontSize: 8, maxFontSize: 22 }),
          txt('BENGALURU · EST 2025', 3, 21.5, 44, 4.5, 'JetBrains Mono', 6, { fill: '#111111', minFontSize: 5, maxFontSize: 7 }),
        ],
      },
    ],
  },

  /* ---------------------------------------------------------------- trophies */
  {
    slug: 'acrylic-trophies',
    category: 'trophies',
    name: 'Acrylic Trophies',
    summary: 'Laser-cut cast-acrylic awards with UV colour print, engraving and a choice of bases.',
    description:
      'Awards with real presence. Cut from 5 or 10 mm cast acrylic with flame-polished edges, UV printed in full colour and laser-engraved with each recipient\'s details. Choose a free-standing design or mount on black acrylic, walnut or chrome bases. Gift boxes available.',
    highlights: [
      '5 mm and 10 mm cast acrylic with flame-polished edges',
      'Full-colour UV print plus crisp laser engraving',
      'Black acrylic, walnut or chrome bases',
      'Per-recipient engraving lines at no set-up cost',
    ],
    tags: ['trophy', 'award', 'acrylic', 'corporate award', 'sports trophy'],
    pricing: { baseUnitPrice: 60000, ratePerSqCm: 25, setupFee: 35000, minUnitPrice: 60000 },
    dimensions: {
      minWidthMm: 100, maxWidthMm: 250, minHeightMm: 150, maxHeightMm: 350, stepMm: 1, defaultWidthMm: 150, defaultHeightMm: 220,
      presets: [
        { label: 'Desk 120 x 180 mm', widthMm: 120, heightMm: 180 },
        { label: 'Classic 150 x 220 mm', widthMm: 150, heightMm: 220 },
        { label: 'Grand 200 x 300 mm', widthMm: 200, heightMm: 300 },
      ],
    },
    quantity: { min: 1, max: 500, step: 1, default: 10 },
    materials: ['acrylic-clear-5', 'acrylic-clear-10', 'acrylic-frosted-10', 'acrylic-mirror-gold-5'],
    finishes: ['trophy-uv-print', 'trophy-engrave', 'trophy-uv-engrave'],
    print: { bleedMm: 0, safeMm: 5, dpi: 600, shape: 'rounded', cornerRadiusMm: 8, allowedFonts: [], minFontSizePt: 6, maxFontSizePt: 120 },
    leadTimeDays: 6,
    sortOrder: 50,
    attributes: [
      {
        key: 'base', label: 'Base', type: 'select', required: true, defaultValue: 'acrylic_black',
        options: [
          { value: 'freestanding', label: 'Free-standing (slot foot)' },
          { value: 'acrylic_black', label: 'Black acrylic base', pricePerUnit: 15000 },
          { value: 'walnut', label: 'Walnut wood base', pricePerUnit: 32000 },
          { value: 'chrome', label: 'Chrome metal base', pricePerUnit: 45000 },
        ],
      },
      { key: 'engravingLines', label: 'Personal engraving lines', type: 'number', defaultValue: 0, helpText: 'Priced per line, per trophy.', numberConfig: { min: 0, max: 6, pricePerUnitPerStep: 4000 } },
      { key: 'giftBox', label: 'Presentation gift box', type: 'boolean', defaultValue: false, booleanPrice: { pricePerUnit: 9000 } },
    ],
    templates: [
      {
        name: 'Champion award', description: 'Medal disc, headline award and recipient line.', widthMm: 150, heightMm: 220, background: '#FFFFFF', tags: ['corporate', 'sport'],
        elements: [
          shp('Medal disc', 45, 15, 60, 60, COPPER, { shape: 'ellipse' }),
          shp('Medal centre', 55, 25, 40, 40, '#E9B872', { shape: 'ellipse' }),
          txt('CHAMPION', 10, 85, 130, 18, 'Oswald', 32, { fontWeight: 700, letterSpacing: 3, minFontSize: 14, maxFontSize: 40 }),
          txt('Annual Excellence Awards 2025', 10, 108, 130, 10, 'Playfair Display', 14, { minFontSize: 8, maxFontSize: 16 }),
          txt('Recipient Name', 10, 150, 130, 14, 'Space Grotesk', 22, { fontWeight: 700, minFontSize: 10, maxFontSize: 26 }),
          txt('Presented by Your Company', 10, 190, 130, 8, 'Inter', 10, { fill: '#5B6170', minFontSize: 6, maxFontSize: 12 }),
        ],
      },
    ],
  },
  {
    slug: 'engraved-award-plaques',
    category: 'trophies',
    name: 'Engraved Award Plaques',
    summary: 'Timber, acrylic and brushed-aluminium plaques engraved for service, sport and recognition.',
    description:
      'Heirloom-quality recognition. Walnut veneer or solid sheesham boards, finished with an engraved black acrylic or brushed aluminium plate, gold-filled lettering and a satin lacquer. Keyhole wall fixing as standard, desk easel on request.',
    highlights: [
      'Walnut, sheesham, black acrylic or brushed aluminium faces',
      'Optional hand gold-filled lettering',
      'Keyhole wall fixing as standard; desk easel available',
      'Presentation box for ceremonies',
    ],
    tags: ['plaque', 'award', 'engraved', 'recognition', 'wall plaque'],
    pricing: { baseUnitPrice: 90000, ratePerSqCm: 20, setupFee: 0, minUnitPrice: 90000 },
    dimensions: {
      minWidthMm: 100, maxWidthMm: 400, minHeightMm: 100, maxHeightMm: 500, stepMm: 1, defaultWidthMm: 203, defaultHeightMm: 254,
      presets: [
        { label: '7 x 9 in (178 x 229 mm)', widthMm: 178, heightMm: 229 },
        { label: '8 x 10 in (203 x 254 mm)', widthMm: 203, heightMm: 254 },
        { label: '9 x 12 in (229 x 305 mm)', widthMm: 229, heightMm: 305 },
        { label: 'Landscape 254 x 203 mm', widthMm: 254, heightMm: 203 },
      ],
    },
    quantity: { min: 1, max: 300, step: 1, default: 5 },
    materials: ['plaque-walnut-mdf', 'plaque-black-acrylic', 'plaque-brushed-alu', 'plaque-sheesham'],
    finishes: ['finish-none', 'plaque-satin-lacquer', 'plaque-gold-fill'],
    print: { bleedMm: 0, safeMm: 8, dpi: 600, shape: 'rect', cornerRadiusMm: 0, allowedFonts: [], minFontSizePt: 8, maxFontSizePt: 96 },
    leadTimeDays: 7,
    sortOrder: 51,
    attributes: [
      {
        key: 'mount', label: 'Display', type: 'select', required: true, defaultValue: 'keyhole',
        options: [
          { value: 'keyhole', label: 'Keyhole wall fixing' },
          { value: 'easel', label: 'Desk easel stand', pricePerUnit: 12000 },
          { value: 'both', label: 'Wall fixing + desk easel', pricePerUnit: 14000 },
        ],
      },
      { key: 'presentationBox', label: 'Presentation box', type: 'boolean', defaultValue: false, booleanPrice: { pricePerUnit: 25000 } },
      { key: 'recipientNote', label: 'Engraving notes for our studio', type: 'text', textConfig: { maxLength: 300 }, helpText: 'Optional - e.g. spelling of names or a reference.' },
    ],
    templates: [
      {
        name: 'Recognition plaque', description: 'Classic centred layout with a gold plate.', widthMm: 203, heightMm: 254, background: '#6B4A33', tags: ['corporate', 'service'],
        elements: [
          shp('Engraving plate', 12, 12, 179, 230, '#C9A227', { cornerRadius: 4 }),
          txt('IN RECOGNITION OF', 20, 30, 163, 10, 'Oswald', 14, { letterSpacing: 3, minFontSize: 9, maxFontSize: 16 }),
          txt('Outstanding Service', 20, 48, 163, 26, 'Playfair Display', 30, { fontWeight: 700, minFontSize: 14, maxFontSize: 36 }),
          txt('Recipient Name', 20, 100, 163, 16, 'Playfair Display', 26, { fontWeight: 700, minFontSize: 12, maxFontSize: 30 }),
          txt('For ten years of dedication,\nleadership and craft.', 20, 128, 163, 18, 'Inter', 12, { minFontSize: 8, maxFontSize: 14 }),
          txt('Your Company · 2025', 20, 210, 163, 9, 'Space Grotesk', 11, { fontWeight: 700, minFontSize: 8, maxFontSize: 13 }),
        ],
      },
    ],
  },

  /* ---------------------------------------------------------------- laser-cut */
  {
    slug: 'laser-cut-signs',
    category: 'laser-cut',
    name: 'Laser-Cut Signs',
    summary: 'Plywood, MDF and acrylic signage with cut-out, engraved or layered lettering.',
    description:
      'Shopfront, studio and wayfinding signs cut on our CO2 lasers. Choose birch ply, MDF or cast acrylic in the thickness you need, cut-out or engraved lettering, and fixings from VHB tape to brushed steel stand-offs. Finished with lacquer or a painted face and supplied with a fixing template.',
    highlights: [
      '3 mm and 6 mm birch ply, 6 mm MDF, 3-5 mm cast acrylic',
      'Cut-out, engraved or two-layer raised lettering',
      'Brushed steel stand-offs or VHB tape fixings',
      'Paper drilling template included',
    ],
    tags: ['sign', 'laser cut', 'plywood sign', 'acrylic sign', 'shop sign', 'wayfinding'],
    pricing: { baseUnitPrice: 25000, ratePerSqCm: 12, setupFee: 50000, minUnitPrice: 30000 },
    dimensions: {
      minWidthMm: 150, maxWidthMm: 1200, minHeightMm: 80, maxHeightMm: 600, stepMm: 1, defaultWidthMm: 450, defaultHeightMm: 150,
      presets: [
        { label: 'Door 300 x 100 mm', widthMm: 300, heightMm: 100 },
        { label: 'Studio 450 x 150 mm', widthMm: 450, heightMm: 150 },
        { label: 'Shopfront 900 x 300 mm', widthMm: 900, heightMm: 300 },
        { label: 'Square 400 x 400 mm', widthMm: 400, heightMm: 400 },
      ],
    },
    quantity: { min: 1, max: 100, step: 1, default: 1 },
    materials: ['ply-birch-3', 'ply-birch-6', 'mdf-6', 'sign-acrylic-colour-3', 'sign-acrylic-clear-5'],
    finishes: ['wood-raw', 'wood-clear-lacquer', 'wood-painted-face'],
    print: { bleedMm: 0, safeMm: 8, dpi: 300, shape: 'rect', cornerRadiusMm: 0, allowedFonts: [], minFontSizePt: 14, maxFontSizePt: 400 },
    leadTimeDays: 6,
    sortOrder: 60,
    attributes: [
      {
        key: 'lettering', label: 'Lettering style', type: 'select', required: true, defaultValue: 'cut_out',
        options: [
          { value: 'cut_out', label: 'Cut-out letters on a backer' },
          { value: 'engraved', label: 'Engraved face', priceMultiplier: 0.85 },
          { value: 'layered', label: 'Two-layer raised letters', priceMultiplier: 1.45 },
        ],
      },
      {
        key: 'fixing', label: 'Fixings', type: 'select', required: true, defaultValue: 'none',
        options: [
          { value: 'none', label: 'No fixings' },
          { value: 'vhb', label: 'Double-sided VHB tape', pricePerUnit: 8000 },
          { value: 'screws', label: 'Countersunk screw holes + screws', pricePerUnit: 2500 },
          { value: 'standoffs', label: '4 brushed steel stand-offs', pricePerUnit: 60000 },
        ],
      },
    ],
    templates: [
      {
        name: 'Studio door sign', description: 'Display name with opening hours.', widthMm: 450, heightMm: 150, background: '#E3C99A', tags: ['shop', 'studio'],
        elements: [
          txt('THE MAKER STUDIO', 20, 28, 410, 50, 'Bebas Neue', 110, { minFontSize: 40, maxFontSize: 140 }),
          txt('Open Mon-Sat · 10am-7pm', 20, 92, 410, 22, 'Space Grotesk', 36, { fill: COPPER, minFontSize: 16, maxFontSize: 40 }),
        ],
      },
    ],
  },
  {
    slug: 'laser-cut-acrylic-shapes',
    category: 'laser-cut',
    name: 'Laser-Cut Acrylic Shapes',
    summary: 'Custom acrylic keyrings, magnets, cake toppers and display shapes cut to your outline.',
    description:
      'Your logo, cut to shape. Clear, frosted, glitter or gold-mirror acrylic, UV printed or engraved, with keyring, magnet, badge-pin or stand attachments. Ideal for merch, wedding favours and retail counter displays.',
    highlights: [
      'Clear, frosted, glitter and gold-mirror acrylic',
      'UV print or engraved detail',
      'Keyring, magnet, pin or stand attachments fitted',
      'Cut to your exact outline with polished edges',
    ],
    tags: ['acrylic', 'keyring', 'magnet', 'cake topper', 'laser cut', 'merch'],
    pricing: { baseUnitPrice: 1500, ratePerSqCm: 35, setupFee: 29900, minUnitPrice: 2000 },
    dimensions: {
      minWidthMm: 20, maxWidthMm: 300, minHeightMm: 20, maxHeightMm: 300, stepMm: 1, defaultWidthMm: 80, defaultHeightMm: 80,
      presets: [
        { label: 'Keyring 50 x 50 mm', widthMm: 50, heightMm: 50 },
        { label: 'Badge 80 x 80 mm', widthMm: 80, heightMm: 80 },
        { label: 'Topper 150 x 100 mm', widthMm: 150, heightMm: 100 },
      ],
    },
    quantity: { min: 10, max: 5000, step: 1, default: 100 },
    materials: ['shape-acrylic-clear-3', 'shape-acrylic-frosted-3', 'shape-acrylic-glitter-3', 'shape-acrylic-mirror-gold-3', 'shape-acrylic-clear-5'],
    finishes: ['finish-none', 'acrylic-uv-print', 'acrylic-engraved'],
    print: { bleedMm: 0, safeMm: 4, dpi: 600, shape: 'circle', cornerRadiusMm: 0, allowedFonts: [], minFontSizePt: 6, maxFontSizePt: 150 },
    leadTimeDays: 5,
    sortOrder: 61,
    attributes: [
      {
        key: 'attachment', label: 'Attachment', type: 'select', required: true, defaultValue: 'none',
        options: [
          { value: 'none', label: 'None' },
          { value: 'keyring', label: 'Split keyring + 4 mm hole', pricePerUnit: 1200 },
          { value: 'magnet', label: 'Fridge magnet backing', pricePerUnit: 900 },
          { value: 'pin', label: 'Badge pin', pricePerUnit: 1500 },
          { value: 'stand', label: 'Table stand slot', pricePerUnit: 600 },
        ],
      },
      { key: 'individualBags', label: 'Individually bagged', type: 'boolean', defaultValue: false, booleanPrice: { pricePerUnit: 300 } },
    ],
    templates: [
      {
        name: 'Round keyring tag', description: 'Logo-style circular keyring.', widthMm: 80, heightMm: 80, background: '#FFFFFF', tags: ['keyring', 'merch'],
        elements: [
          shp('Disc', 0, 0, 80, 80, FOREST, { shape: 'ellipse' }),
          shp('Hole guide', 36, 5, 8, 8, PAPER, { shape: 'ellipse' }),
          txt('YOUR LOGO', 10, 30, 60, 18, 'Bebas Neue', 40, { fill: PAPER, minFontSize: 14, maxFontSize: 46 }),
          txt('since 2025', 14, 51, 52, 8, 'Playfair Display', 12, { fill: '#E9B872', minFontSize: 8, maxFontSize: 14 }),
        ],
      },
    ],
  },
];

/* ================================================================ gallery & settings */

const G = (division: string, n: 1 | 2, title: string, client: string, description: string, specs: string[]) => ({
  id: `gallery-${division}-${n}`,
  title,
  categorySlug: division,
  image: `/images/gallery/gallery-${division}-${n}.svg`,
  client,
  description,
  specs,
});

export const GALLERY = [
  G('labels-stickers', 1, 'Cold-brew bottle labels', 'Hill Roast Coffee Co.', 'Clear BOPP labels that disappear on glass, with a matte laminate that survives the ice bucket.', ['Clear BOPP', 'Matte laminate', '95 x 120 mm', '5,000 labels']),
  G('labels-stickers', 2, 'Holographic merch stickers', 'Pixel Bazaar Studio', 'Die-cut holographic stickers for a launch drop - every pack sold out in a weekend.', ['Holographic vinyl', 'Die-cut singles', '75 x 75 mm', '1,000 stickers']),
  G('race-numbers', 1, 'City half-marathon bibs', 'Riverside Runners Club', '4,200 Tyvek bibs numbered and named from the entry CSV, packed in start-wave order.', ['Tyvek 1056D', 'Variable data', '210 x 148 mm', '4 pin holes']),
  G('race-numbers', 2, 'Tech summit delegate passes', 'Makers Summit', 'Personalised passes with role colour-coding and printed lanyards for a three-day conference.', ['Synthetic paper 300 micron', '20 mm printed lanyards', '100 x 140 mm', '1,800 passes']),
  G('mtb-boards', 1, 'Enduro series race plates', 'Western Ghats Gravity Series', 'Season plates on flexible polypropylene with anti-scuff laminate and reflective numbers.', ['0.8 mm polypropylene', 'Anti-scuff laminate', '210 x 180 mm', '3 cable-tie holes']),
  G('mtb-boards', 2, 'Team pit village boards', 'Trailcraft Racing', 'ACM pit boards with ground stakes for a travelling downhill team.', ['3 mm ACM', 'Ground-stake brackets', '900 x 600 mm', 'Gloss laminate']),
  G('stamps', 1, 'Accounts department stamp set', 'Northwind Logistics', 'A matched set of PAID / RECEIVED / APPROVED self-inkers in three ink colours.', ['Professional metal body', '47 x 18 mm', 'Blue, red, green ink', 'Set of 6']),
  G('stamps', 2, 'Bakery packaging stamp', 'Crumb & Co. Bakehouse', 'A sheesham-mounted logo stamp used on every kraft box and bag.', ['Sheesham mount', '75 x 50 mm', 'Knob handle', 'Kraft brown pad']),
  G('trophies', 1, 'Annual excellence awards', 'Brightline Technologies', 'Frosted 10 mm acrylic trophies with UV-printed logos and engraved names on walnut bases.', ['10 mm frosted acrylic', 'Walnut base', '150 x 220 mm', '40 awards']),
  G('trophies', 2, 'Long-service plaques', 'Deccan Engineering Works', 'Walnut plaques with gold-filled engraving for 10, 20 and 25-year milestones.', ['Walnut-veneer MDF', 'Gold-fill engraving', '203 x 254 mm', 'Presentation boxes']),
  G('laser-cut', 1, 'Studio shopfront sign', 'The Maker Studio', 'Two-layer raised lettering in birch ply on a painted backer, mounted on steel stand-offs.', ['6 mm birch plywood', 'Layered letters', '900 x 300 mm', 'Brushed steel stand-offs']),
  G('laser-cut', 2, 'Wedding favour keyrings', 'Ananya & Rohan', 'Gold-mirror acrylic monogram keyrings, individually bagged for 300 guests.', ['3 mm gold mirror acrylic', 'Keyring attachment', '50 x 50 mm', '300 pieces']),
];

export const EXTRA_SETTINGS: Record<string, unknown> = {
  autoIssueProofs: true,
  gallery: GALLERY,
};

export const DEMO_USERS = [
  {
    email: 'admin@digitalheroes.demo',
    password: 'Admin@12345',
    name: 'Studio Admin',
    role: 'admin' as const,
    company: 'Digital Heroes Print Co.',
    phone: '+91 80 4000 1000',
    address: { line1: 'Unit 4, Maker Yard', city: 'Bengaluru', state: 'Karnataka', postalCode: '560001', country: 'IN' },
  },
  {
    email: 'customer@digitalheroes.demo',
    password: 'Customer@12345',
    name: 'Priya Menon',
    role: 'customer' as const,
    company: 'Riverside Runners Club',
    phone: '+91 98450 12345',
    address: { line1: '22 Lakeview Road', line2: 'Indiranagar', city: 'Bengaluru', state: 'Karnataka', postalCode: '560038', country: 'IN' },
  },
];

/* ================================================================ seed */

export interface SeedSummary {
  skipped: boolean;
  categories: number;
  materials: number;
  products: number;
  attributes: number;
  templates: number;
  rules: number;
  users: number;
}

async function upsert<T>(model: { findOneAndUpdate: (...a: any[]) => any }, filter: object, doc: object): Promise<T> { // eslint-disable-line @typescript-eslint/no-explicit-any
  return model.findOneAndUpdate(filter, { $set: doc }, { upsert: true, new: true, setDefaultsOnInsert: true, runValidators: true }).lean();
}

export async function seed(opts: { onlyIfEmpty?: boolean; withDemoOrders?: boolean } = {}): Promise<SeedSummary> {
  const summary: SeedSummary = { skipped: false, categories: 0, materials: 0, products: 0, attributes: 0, templates: 0, rules: 0, users: 0 };
  if (opts.onlyIfEmpty && (await Product.estimatedDocumentCount()) > 0) {
    logger.info('Catalogue already present - seed skipped');
    return { ...summary, skipped: true };
  }

  // Divisions
  const catIds = new Map<string, Types.ObjectId>();
  for (const c of CATEGORIES) {
    const doc = await upsert<{ _id: Types.ObjectId }>(ProductCategory, { slug: c.slug }, { ...c, image: `/images/divisions/${c.slug}.svg`, isActive: true });
    catIds.set(c.slug, doc._id);
    summary.categories++;
  }

  // Substrates & finishes
  const matIds = new Map<string, Types.ObjectId>();
  for (const m of MATERIALS) {
    const doc = await upsert<{ _id: Types.ObjectId }>(Material, { slug: m.slug }, { ...m, isActive: true });
    matIds.set(m.slug, doc._id);
    summary.materials++;
  }
  const ids = (slugs: string[]) =>
    slugs.map((s) => {
      const id = matIds.get(s);
      if (!id) throw new Error(`Seed references unknown material "${s}"`);
      return id;
    });

  // Products, options and templates
  const productIds = new Map<string, Types.ObjectId>();
  for (const p of PRODUCTS) {
    const { attributes, templates, category, materials, finishes, ...rest } = p;
    const product = await upsert<{ _id: Types.ObjectId }>(Product, { slug: p.slug }, {
      ...rest,
      category: catIds.get(category),
      materials: ids(materials),
      finishes: ids(finishes),
      images: [`/images/products/${p.slug}.svg`],
      supportsDesigner: true,
      supportsUpload: true,
      supportsVariableData: !!p.supportsVariableData,
      isActive: true,
    });
    productIds.set(p.slug, product._id);
    summary.products++;

    for (const [i, a] of attributes.entries()) {
      await upsert(ProductAttribute, { product: product._id, key: a.key }, { ...a, required: !!a.required, product: product._id, sortOrder: i });
      summary.attributes++;
    }

    for (const [i, t] of templates.entries()) {
      // Seeded layouts go through the same validation as admin-created templates.
      // Auto-derived shrink limits are clamped to the product's font range; explicit sizes are validated as-is.
      const elements = t.elements.map((el) =>
        el.type === 'text'
          ? {
              ...el,
              minFontSize: Math.max(Number(el.minFontSize), p.print.minFontSizePt),
              maxFontSize: Math.min(Number(el.maxFontSize), p.print.maxFontSizePt),
            }
          : el,
      );
      const v = validateTemplateLayout(p as never, t.widthMm, t.heightMm, elements);
      if (v.issues.length) throw new Error(`Seed template "${t.name}" (${p.slug}) is invalid: ${JSON.stringify(v.issues)}`);
      await upsert(ProductTemplate, { product: product._id, name: t.name }, {
        ...t,
        product: product._id,
        elements: v.elements,
        placeholders: extractPlaceholders(v.elements),
        isActive: true,
        sortOrder: i,
      });
      summary.templates++;
    }
  }

  // Pricing rules (configurable from the admin console)
  await upsert(PricingRule, { name: 'Standard volume discount' }, {
    type: 'volume_discount',
    scope: 'global',
    priority: 0,
    isActive: true,
    tiers: [
      { minQty: 1, maxQty: 49, percent: 0 },
      { minQty: 50, maxQty: 99, percent: 5 },
      { minQty: 100, maxQty: 249, percent: 10 },
      { minQty: 250, maxQty: 499, percent: 15 },
      { minQty: 500, percent: 20 },
    ],
  });
  // Roll labels are sold in long runs; their breaks start higher than the store-wide tiers.
  await upsert(PricingRule, { name: 'Roll label run-length discount' }, {
    type: 'volume_discount',
    scope: 'product',
    product: productIds.get('roll-product-labels'),
    priority: 10,
    isActive: true,
    tiers: [
      { minQty: 250, maxQty: 999, percent: 0 },
      { minQty: 1000, maxQty: 2499, percent: 5 },
      { minQty: 2500, maxQty: 4999, percent: 10 },
      { minQty: 5000, percent: 15 },
    ],
  });
  await upsert(PricingRule, { name: 'GST 18%' }, { type: 'tax', scope: 'global', taxRate: 0.18, taxLabel: 'GST', priority: 0, isActive: true });
  summary.rules = 3;

  // Settings: insert only when missing so admin changes survive re-seeding.
  for (const [key, value] of Object.entries({ ...DEFAULT_SETTINGS, ...EXTRA_SETTINGS })) {
    await Setting.updateOne({ key }, { $setOnInsert: { key, value } }, { upsert: true });
  }

  // Demo accounts (password only set on creation)
  for (const u of DEMO_USERS) {
    if (await User.exists({ email: u.email })) continue;
    const { password, ...profile } = u;
    await User.create({ ...profile, passwordHash: await hashPassword(password) });
    summary.users++;
  }

  if (opts.withDemoOrders !== false) {
    try {
      const { seedDemoOrders } = await import('./seedDemoOrders');
      await seedDemoOrders();
    } catch (err) {
      logger.warn({ err }, 'Demo orders could not be seeded (catalogue seed is complete)');
    }
  }

  logger.info(summary, 'Seed complete');
  return summary;
}
