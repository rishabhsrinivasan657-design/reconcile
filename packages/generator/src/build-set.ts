import { Decimal, lineKey, PlantedErrorType, toCents, type PlantedError } from '@reconcile/core';
import {
  ABBREVIATIONS,
  VENDOR_PRODUCT_NAMES,
  VENDOR_VARIANT_WORDS,
  VENDORS,
} from './catalog/data.ts';
import type { Catalog, CatalogItem, VendorProfile } from './catalog/index.ts';
import { LINE_ERRORS, NEEDS_COMPLETE_SET, type Rates } from './config.ts';
import { addDays, EPOCH } from './dates.ts';
import { PRICE_TOLERANCE } from './truth.ts';
import type { DocSpec, LineLink, LineSpec, Role, SetSpec } from './model.ts';
import { Rng } from './rng.ts';
import { originalOf, situationOf, type Situation } from './situations.ts';

/** Per-PO-line state that planted errors mutate before documents are derived. */
interface WorkLine {
  item: CatalogItem;
  ordered: number;
  received: number;
  billed: number;
  poPrice: string;
  invPrice: string;
  rrDescription: string;
  invDescription: string;
  invSkuOmitted: boolean;
}

/** A work line's share of one receiving report or invoice. */
interface Part {
  wi: number;
  qty: number;
  price?: string;
}

const CARRIERS = ['XPO Logistics', 'Old Dominion', 'Estes Express', 'R+L Carriers', 'Saia LTL'];
const RECEIVERS = ['M. Chen', 'D. Alvarez', 'K. Johnson', 'P. Nguyen', 'S. Patel'];
const BUYERS = ['J. Okafor', 'L. Brennan', 'T. Moreau'];

export const setIdFor = (index: number) => `S${String(index + 1).padStart(4, '0')}`;

/** Abbreviate up to two known words and maybe add one character-level typo. Never a no-op. */
export function mutateDescription(rng: Rng, text: string): string {
  let out = text;
  const candidates = rng.shuffle(Object.keys(ABBREVIATIONS).filter((w) => out.includes(w)));
  for (const word of candidates.slice(0, rng.int(1, 2))) {
    out = out.replace(word, ABBREVIATIONS[word]!);
  }
  if (out === text || rng.chance(0.5)) {
    const words = out.split(' ');
    const idx = words.findIndex((w, i) => i > 0 && /^[A-Za-z]{4,}$/.test(w));
    if (idx > 0) {
      const w = words[idx]!;
      const p = rng.int(1, w.length - 2);
      words[idx] = rng.chance(0.5)
        ? w.slice(0, p) + w[p + 1] + w[p] + w.slice(p + 2) // swap adjacent letters
        : w.slice(0, p) + w.slice(p + 1); // drop a letter
      out = words.join(' ');
    }
  }
  return out === text ? `${text.replace(/,.*$/, '')} (${text.split(', ')[1] ?? 'ea'})` : out;
}

/** Share of SKU-less invoice lines that are also reworded (B-16, generator 0.4.0). */
export const SKU_OMITTED_REWORD_RATE = 0.6;
/** Share of `sku_omitted` sets where the vendor prints no SKUs on the whole invoice. */
export const SKU_OMITTED_WHOLE_INVOICE_RATE = 0.3;

/** "Sunpeak Crunchy Almond Butter, 12 oz" -> "Sunpeak Almond Butter Crunchy, 12 oz". */
export function vendorWordOrder(description: string, brand: string): string {
  const [head = '', size] = description.split(/, (?=[^,]*$)/);
  const rest = head.startsWith(`${brand} `)
    ? head.slice(brand.length + 1).split(' ')
    : head.split(' ');
  if (rest.length < 2) return description.toUpperCase();
  const reordered = [...rest.slice(1), rest[0]].join(' ');
  return `${brand} ${reordered}${size ? `, ${size}` : ''}`;
}

/**
 * "Sunpeak Crunchy Almond Butter, 12 oz" -> "Chunky Nut Spread, Almond, 12 oz".
 * Returns undefined when the product has no vendor names on file.
 */
export function vendorProductName(
  rng: Rng,
  description: string,
  vendorCode: string,
): string | undefined {
  const spec = VENDORS.find((v) => v.code === vendorCode);
  if (!spec) return undefined;
  const [head = '', size] = description.split(/, (?=[^,]*$)/);
  const product = spec.products.find((p) => head.endsWith(` ${p.name}`));
  const names = product ? VENDOR_PRODUCT_NAMES[product.name] : undefined;
  if (!product || !names) return undefined;
  let variant = head.slice(spec.brand.length + 1, head.length - product.name.length - 1).trim();
  for (const [from, to] of Object.entries(VENDOR_VARIANT_WORDS)) {
    variant = variant.replace(new RegExp(`\\b${from}\\b`), to);
  }
  // A vendor's own invoice rarely repeats its brand on every line; variant first, as many ERPs print.
  return `${variant ? `${variant} ` : ''}${rng.pick(names)}${size ? `, ${size}` : ''}`;
}

function chooseErrors(rng: Rng, rates: Rates): PlantedErrorType[] {
  if (rng.chance(rates.cleanSetRate)) return [];
  const types = PlantedErrorType.options;
  let chosen = types.filter((t) => rng.chance(rates.errors[t]));
  if (chosen.length === 0) {
    const weighted = types.map((t) => [t, rates.errors[t]] as const).filter(([, w]) => w > 0);
    if (weighted.length === 0) return [];
    chosen = [rng.weighted(weighted)];
  }
  // An incomplete set can't be 3-way matched, so errors that need matching would be unobservable.
  // Only description/SKU noise survives alongside a missing document.
  if (chosen.includes('missing_document')) {
    chosen = chosen.filter((t) => t === 'missing_document' || !NEEDS_COMPLETE_SET.has(t));
  }
  return chosen;
}

function lineCount(rng: Rng, available: number): number {
  // Skewed toward short orders, bounded by the vendor's catalog size (13-14 SKUs). One SKU is
  // always left unordered so an "extra invoice line" can be planted.
  return Math.min(available - 1, 1 + Math.floor(Math.pow(rng.float(), 1.4) * 24));
}

function invoiceNumber(rng: Rng, vendor: VendorProfile): string {
  const n = rng.int(10 ** (vendor.invoiceDigits - 1), 10 ** vendor.invoiceDigits - 1);
  return `${vendor.invoicePrefix}${n}`;
}

/** A price clearly outside the tolerance, up or down. */
function wrongPrice(rng: Rng, price: string): string {
  const po = new Decimal(price);
  const sign = rng.chance(0.75) ? 1 : -1;
  const changed = new Decimal(toCents(po.times(1 + sign * rng.range(0.02, 0.15))));
  const minDiff = Decimal.max('0.01', po.times('0.005'));
  return toCents(
    changed.minus(po).abs().lessThanOrEqualTo(minDiff) ? po.plus(minDiff.times(2)) : changed,
  );
}

/** Set the quantities and price of the situation's own line (M8 AC-9). */
function plantSituation(
  rng: Rng,
  situation: Situation | undefined,
  work: WorkLine[],
  special: number | undefined,
): PlantedError['details'] {
  if (!situation) return {};
  if (situation.variant === 'equal_halves') {
    for (const w of work) w.ordered = w.received = w.billed = w.ordered + (w.ordered % 2);
    return {};
  }
  if (special === undefined) return {};
  const w = work[special]!;
  w.ordered = w.received = w.billed = Math.max(4, w.ordered); // enough units to split
  const o = w.ordered;
  const few = rng.int(1, Math.max(1, Math.floor(o * 0.3)));
  switch (situation.variant) {
    case 'overbilled':
    case 'overbilled_and_price':
      w.billed = o + few;
      break;
    case 'short':
      w.received = o - few;
      if (rng.chance(0.3)) w.billed = w.received; // the harmless kind of short
      break;
    case 'short_and_price':
      w.received = o - few;
      break;
    case 'over_and_price':
      w.received = w.billed = o + few;
      break;
  }
  if (situation.type === 'two_problems') w.invPrice = wrongPrice(rng, w.poPrice);
  // Repeated lines without item codes can only be recognized by their wording.
  if (situation.type === 'repeated_line' && rng.chance(0.3)) w.invSkuOmitted = true;
  return { ordered: o, received: w.received, billed: w.billed };
}

/** Divide the quantities over receiving reports and invoices. Usually there's one of each. */
function splitParts(
  rng: Rng,
  situation: Situation | undefined,
  work: readonly WorkLine[],
  special: number | undefined,
): { deliveries: Part[][]; bills: Part[][]; details: PlantedError['details'] } {
  const details: PlantedError['details'] = {};
  const received = work.map((w, wi): Part => ({ wi, qty: w.received }));
  const billed = work.map((w, wi): Part => ({ wi, qty: w.billed }));
  // The situation's line is on both halves; the others may fall entirely on one.
  const split = (parts: Part[]): Part[][] => {
    const cut = parts.map((p) => (p.wi === special ? rng.int(1, p.qty - 1) : rng.int(0, p.qty)));
    return [
      parts.map((p, i) => ({ ...p, qty: cut[i]! })).filter((p) => p.qty > 0),
      parts.map((p, i) => ({ ...p, qty: p.qty - cut[i]! })).filter((p) => p.qty > 0),
    ];
  };
  if (situation?.variant === 'equal_halves') {
    const half = billed.map((p) => ({ ...p, qty: p.qty / 2 }));
    return { deliveries: [received], bills: [half, half], details };
  }
  if (situation?.type === 'split_invoice') {
    const bills = split(billed);
    if (situation.variant === 'overbilled' && rng.chance(0.4)) {
      // The later invoice also charges a different price: whose units are extra now matters.
      const later = bills[1]!.find((p) => p.wi === special)!;
      later.price = wrongPrice(rng, work[special!]!.poPrice);
      details.secondPrice = later.price;
    }
    return { deliveries: [received], bills, details };
  }
  if (situation?.type === 'split_delivery')
    return { deliveries: split(received), bills: [billed], details };
  if (situation?.type === 'repeated_line') {
    const side = situation.variant === 'delivery' ? received : billed;
    const part = side.find((p) => p.wi === special)!;
    const again = rng.int(1, part.qty - 1);
    part.qty -= again;
    side.push({ wi: special!, qty: again });
  }
  return { deliveries: [received], bills: [billed], details };
}

export function buildSet(catalog: Catalog, rates: Rates, seed: number, index: number): SetSpec {
  const situation = situationOf(rates, seed, index);
  // A repeat order has the same goods as its original; both stay free of errors so that the only
  // thing to decide is whether the second invoice is a duplicate.
  const source = originalOf(rates, seed, index);
  const inRepeat = source !== index || situationOf(rates, seed, index + 1)?.type === 'repeat_order';
  const rng = new Rng(seed).fork(`set:${source}`);
  const setId = setIdFor(index);
  const vendor = rng.pick(catalog.vendors);
  const vendorItems = catalog.items.filter((i) => i.vendorCode === vendor.code);
  const chosenItems = rng.sample(vendorItems, lineCount(rng, vendorItems.length));
  const maxQty = vendor.uom === 'EA' ? 144 : 60;

  const work: WorkLine[] = chosenItems.map((item) => {
    const ordered = rng.int(2, maxQty);
    return {
      item,
      ordered,
      received: ordered,
      billed: ordered,
      poPrice: item.unitPrice,
      invPrice: item.unitPrice,
      rrDescription: item.description,
      invDescription: item.description,
      invSkuOmitted: false,
    };
  });

  // ---- plant errors -------------------------------------------------------------------
  const planted: PlantedError[] = [];
  const plain = inRepeat || situation?.variant === 'equal_halves';
  const chosen = plain
    ? []
    : chooseErrors(rng.fork('errors'), rates).filter(
        // These would hide or confuse the situation.
        (t) => !situation || (t !== 'missing_document' && t !== 'duplicate_invoice'),
      );
  const plantRng = rng.fork('plant');
  const freeLines = plantRng.shuffle(work.map((_, i) => i));
  const plantedLineIndex: number[] = []; // work-line index of each line-level planted error

  // The situation gets a line of its own, taken from the end the errors below don't reach first.
  const sitRng = rng.fork('situation');
  const active = inRepeat && situation?.type !== 'repeat_order' ? undefined : situation;
  const special = active && active.type !== 'repeat_order' ? freeLines.shift()! : undefined;
  const situationDetails = plantSituation(sitRng, active, work, special);

  for (const type of LINE_ERRORS) {
    if (!chosen.includes(type)) continue;
    const i = freeLines.pop();
    if (i === undefined) continue; // more line errors than lines: drop the extra
    plantedLineIndex.push(i);
    const w = work[i]!;
    const o = w.ordered;
    const details: PlantedError['details'] = {};
    switch (type) {
      case 'short_ship_billed_full':
      case 'short_ship_billed_correctly': {
        const k = plantRng.int(1, Math.max(1, Math.floor(o / 2)));
        w.received = o - k;
        w.billed = type === 'short_ship_billed_full' ? o : o - k;
        Object.assign(details, { ordered: o, received: w.received, billed: w.billed });
        break;
      }
      case 'over_ship': {
        const k = plantRng.int(1, Math.max(1, Math.floor(o * 0.3)));
        w.received = o + k;
        w.billed = plantRng.chance(0.5) ? w.received : o;
        Object.assign(details, { ordered: o, received: w.received, billed: w.billed });
        break;
      }
      case 'billed_not_received': {
        const k = plantRng.int(1, Math.max(1, Math.floor(o * 0.3)));
        w.billed = o + k;
        Object.assign(details, { ordered: o, received: w.received, billed: w.billed });
        break;
      }
      case 'price_change': {
        const po = new Decimal(w.poPrice);
        const sign = plantRng.chance(0.75) ? 1 : -1;
        let inv = new Decimal(toCents(po.times(1 + sign * plantRng.range(0.02, 0.15))));
        const minDiff = Decimal.max('0.01', po.times('0.005'));
        if (inv.minus(po).abs().lessThan(minDiff)) inv = po.plus(minDiff.times(sign).times(2));
        w.invPrice = toCents(inv);
        Object.assign(details, { poPrice: w.poPrice, invoicePrice: w.invPrice });
        break;
      }
      case 'description_typo': {
        const onInvoice = plantRng.chance(0.7);
        const mutated = mutateDescription(plantRng, w.item.description);
        if (onInvoice) w.invDescription = mutated;
        else w.rrDescription = mutated;
        Object.assign(details, {
          document: onInvoice ? 'inv-1' : 'rr',
          original: w.item.description,
          mutated,
        });
        break;
      }
      case 'sku_omitted': {
        // B-16: some vendors print no SKUs at all, and use their own wording. Several SKU-less
        // lines in one invoice force the matcher to choose between similar descriptions.
        const wholeInvoice = plantRng.chance(SKU_OMITTED_WHOLE_INVOICE_RATE);
        const targets = wholeInvoice ? work : [w];
        let reworded = 0;
        for (const t of targets) {
          t.invSkuOmitted = true;
          if (plantRng.chance(SKU_OMITTED_REWORD_RATE)) {
            t.invDescription = plantRng.chance(0.5)
              ? mutateDescription(plantRng, t.invDescription)
              : vendorWordOrder(t.invDescription, vendor.brand);
            reworded++;
          }
        }
        Object.assign(details, {
          sku: w.item.sku,
          linesWithoutSku: targets.length,
          reworded,
          ...(w.invDescription !== w.item.description ? { primaryReworded: w.invDescription } : {}),
        });
        break;
      }
      case 'vendor_name': {
        // M4 AC-15: the vendor's own wording for the product, and no SKU. Size and unit stay.
        const renamed = vendorProductName(plantRng, w.item.description, vendor.code);
        if (renamed) {
          w.invSkuOmitted = true;
          w.invDescription = renamed;
          Object.assign(details, { original: w.item.description, vendorName: renamed });
        }
        break;
      }
      case 'price_noise': {
        // A near miss: a few cents off, but inside the default tolerance, so no exception.
        const po = new Decimal(w.poPrice);
        const tolerance = Decimal.max(PRICE_TOLERANCE.abs, po.times(PRICE_TOLERANCE.pct));
        const maxCents = Math.max(1, tolerance.times(80).floor().toNumber());
        const k = plantRng.int(1, maxCents);
        const sign = plantRng.chance(0.5) || po.lessThanOrEqualTo('0.05') ? 1 : -1;
        w.invPrice = toCents(po.plus(new Decimal(k).dividedBy(100).times(sign)));
        Object.assign(details, { poPrice: w.poPrice, invoicePrice: w.invPrice });
        break;
      }
    }
    planted.push({ type, lineKeys: [], details }); // keys filled in once line numbers exist
  }

  let extra: { item: CatalogItem; qty: number; position: number } | undefined;
  if (chosen.includes('extra_invoice_line')) {
    const unused = vendorItems.filter((i) => !chosenItems.includes(i));
    if (unused.length > 0) {
      extra = {
        item: plantRng.pick(unused),
        qty: plantRng.int(1, 12),
        position: plantRng.int(0, work.length),
      };
    }
  }
  const missingRole = chosen.includes('missing_document')
    ? plantRng.weighted([
        ['rr', 0.45],
        ['inv-1', 0.35],
        ['po', 0.2],
      ] as const)
    : undefined;
  const duplicate = chosen.includes('duplicate_invoice');

  const { deliveries, bills, details: splitDetails } = splitParts(sitRng, active, work, special);

  // ---- header facts ------------------------------------------------------------------
  const hdr = rng.fork('header');
  const own = source === index ? hdr : new Rng(seed).fork(`set:${index}`).fork('header');
  const numbers = (r: Rng) => ({
    po: `HP-PO-${104000 + index * 17 + r.int(0, 16)}`,
    rr: `RCV-${500000 + index * 31 + r.int(0, 30)}`,
    inv: invoiceNumber(r, vendor),
  });
  const first = numbers(hdr);
  const { po: poNumber, rr: rrNumber, inv: invNumber } = own === hdr ? first : numbers(own);
  // Second documents draw from the situation's stream, so the original header draws don't move.
  const secondInvNumber = invoiceNumber(sitRng, vendor);
  // A repeat order comes 14 days after the one before it, well inside the duplicate window.
  const poDate = addDays(EPOCH, hdr.int(0, 270) + 14 * (index - source));
  const rrDate = addDays(poDate, hdr.int(3, 14));
  const invDate = addDays(rrDate, hdr.int(-2, 4));
  const dupDate = addDays(invDate, hdr.int(7, 30));
  const dcIndex = hdr.int(0, catalog.buyer.shipTo.length - 1);
  const shipTo = catalog.buyer.shipTo[dcIndex]!;
  const [dcName, ...dcAddress] = shipTo.split(', ');

  // ---- derive documents ----------------------------------------------------------------
  const poLines: LineSpec[] = work.map((w, i) => ({
    lineNo: i + 1,
    sku: w.item.sku,
    description: w.item.description,
    qty: w.ordered,
    uom: w.item.uom,
    unitPrice: w.poPrice,
    lineTotal: toCents(new Decimal(w.poPrice).times(w.ordered)),
  }));

  // Warehouse systems list lines by SKU, not in PO order.
  const keyOf = { rr: new Map<number, string[]>(), inv: new Map<number, string[]>() };
  const addKey = (side: 'rr' | 'inv', wi: number, key: string) =>
    keyOf[side].set(wi, [...(keyOf[side].get(wi) ?? []), key]);
  const rrLinesOf = (role: Role, parts: readonly Part[]): LineSpec[] =>
    [...parts]
      .sort((a, b) => work[a.wi]!.item.sku.localeCompare(work[b.wi]!.item.sku))
      .map(({ wi, qty }, pos) => {
        const w = work[wi]!;
        addKey('rr', wi, lineKey(role, pos + 1));
        return {
          lineNo: pos + 1,
          sku: w.item.sku,
          description: w.rrDescription,
          qty,
          uom: w.item.uom,
        };
      });

  let extraInvLine: number | undefined;
  const invLinesOf = (role: Role, parts: readonly Part[]): LineSpec[] => {
    const entries: (Part | 'extra')[] = [...parts];
    if (extra && role === 'inv-1') entries.splice(extra.position, 0, 'extra');
    return entries.map((e, pos) => {
      const lineNo = pos + 1;
      if (e === 'extra') {
        extraInvLine = lineNo;
        const { item, qty } = extra!;
        return {
          lineNo,
          sku: item.sku,
          description: item.description,
          qty,
          uom: item.uom,
          unitPrice: item.unitPrice,
          lineTotal: toCents(new Decimal(item.unitPrice).times(qty)),
        };
      }
      const w = work[e.wi]!;
      const price = e.price ?? w.invPrice;
      addKey('inv', e.wi, lineKey(role, lineNo));
      return {
        lineNo,
        ...(w.invSkuOmitted ? {} : { sku: w.item.sku }),
        description: w.invDescription,
        qty: e.qty,
        uom: w.item.uom,
        unitPrice: price,
        lineTotal: toCents(new Decimal(price).times(e.qty)),
      };
    });
  };
  const rrLines = rrLinesOf('rr', deliveries[0]!);
  const rr2Lines = deliveries[1] ? rrLinesOf('rr-2', deliveries[1]) : undefined;
  const invLines = invLinesOf('inv-1', bills[0]!);
  const splitLines = bills[1] ? invLinesOf('inv-2', bills[1]) : undefined;

  const sum = (lines: LineSpec[]) =>
    toCents(lines.reduce((s, l) => s.plus(l.lineTotal ?? 0), new Decimal(0)));
  const poSubtotal = sum(poLines);
  const totalsOf = (lines: LineSpec[]) => {
    const subtotal = sum(lines);
    const tax = toCents(new Decimal(subtotal).times(vendor.taxRate));
    const total = toCents(new Decimal(subtotal).plus(tax).plus(vendor.shippingFee));
    return { subtotal, tax, total };
  };
  const { subtotal: invSubtotal, tax, total: invTotal } = totalsOf(invLines);
  const taxPct = new Decimal(vendor.taxRate).times(100).toDecimalPlaces(2).toString();

  const po: DocSpec = {
    role: 'po',
    type: 'PO',
    title: 'PURCHASE ORDER',
    style: catalog.poStyle,
    docNumber: poNumber,
    docNumberLabel: 'PO Number',
    date: poDate,
    dateLabel: 'Order Date',
    vendorName: vendor.name,
    from: [catalog.buyer.name, catalog.buyer.address],
    parties: [
      { label: 'Vendor', lines: [vendor.name, vendor.address] },
      { label: 'Ship To', lines: [dcName!, dcAddress.join(', ')] },
    ],
    extras: [
      ['Terms', `Net ${vendor.termsDays}`],
      ['Buyer', hdr.pick(BUYERS)],
    ],
    lines: poLines,
    subtotal: poSubtotal,
    total: poSubtotal,
    note: 'Please reference the PO number on all invoices and shipping documents.',
  };

  const rr: DocSpec = {
    role: 'rr',
    type: 'RR',
    title: 'RECEIVING REPORT',
    style: catalog.rrStyles[dcIndex]!,
    docNumber: rrNumber,
    docNumberLabel: 'Receipt #',
    poNumber,
    date: rrDate,
    dateLabel: 'Date Received',
    vendorName: vendor.name,
    from: [`${catalog.buyer.name}`, shipTo],
    parties: [{ label: 'Vendor', lines: [vendor.name] }],
    extras: [
      ['Carrier', hdr.pick(CARRIERS)],
      ['BOL #', String(hdr.int(10_000_000, 99_999_999))],
      ['Received By', hdr.pick(RECEIVERS)],
    ],
    lines: rrLines,
  };

  const invoiceBase: Omit<DocSpec, 'role' | 'date' | 'dueDate'> = {
    type: 'INVOICE',
    title: 'INVOICE',
    style: vendor.style,
    docNumber: invNumber,
    docNumberLabel: hdr.pick(['Invoice #', 'Invoice No.', 'Invoice Number']),
    poNumber,
    dateLabel: 'Invoice Date',
    vendorName: vendor.name,
    from: [vendor.name, vendor.address],
    parties: [
      { label: 'Bill To', lines: [catalog.buyer.name, catalog.buyer.address] },
      { label: 'Ship To', lines: [dcName!, dcAddress.join(', ')] },
    ],
    extras: [['Terms', `Net ${vendor.termsDays}`]],
    lines: invLines,
    subtotal: invSubtotal,
    tax,
    taxLabel: vendor.taxRate === '0.0000' ? 'Tax (resale exempt)' : `Sales Tax (${taxPct}%)`,
    shipping: vendor.shippingFee,
    total: invTotal,
    note: `Thank you for your business. Remit to ${vendor.name}.`,
  };
  const inv1: DocSpec = {
    ...invoiceBase,
    role: 'inv-1',
    date: invDate,
    dueDate: addDays(invDate, vendor.termsDays),
  };
  const secondDate = addDays(invDate, sitRng.int(5, 30));
  const secondRr: DocSpec | undefined = rr2Lines && {
    ...rr,
    role: 'rr-2',
    docNumber: `RCV-${900000 + index}`,
    date: addDays(rrDate, sitRng.int(2, 10)),
    lines: rr2Lines,
  };
  const secondInv: DocSpec | undefined =
    splitLines || active?.type === 'resent_new_number'
      ? {
          ...invoiceBase,
          role: 'inv-2',
          docNumber: secondInvNumber,
          date: secondDate,
          dueDate: addDays(secondDate, vendor.termsDays),
          ...(splitLines ? { lines: splitLines, ...totalsOf(splitLines) } : {}),
        }
      : undefined;
  const inv2: DocSpec | undefined = duplicate
    ? {
        ...invoiceBase,
        role: 'inv-2',
        date: dupDate,
        dueDate: addDays(dupDate, vendor.termsDays),
        ...(hdr.chance(0.5) ? { stamp: 'RE-SENT' } : {}),
      }
    : undefined;

  // ---- line links and planted-error keys -------------------------------------------
  const links: LineLink[] = work.map((_, wi) => ({
    po: lineKey('po', wi + 1),
    rr: keyOf.rr.get(wi) ?? [],
    inv: keyOf.inv.get(wi) ?? [],
  }));
  if (extraInvLine !== undefined) links.push({ rr: [], inv: [lineKey('inv-1', extraInvLine)] });

  const keysFor = (link: LineLink) => [...(link.po ? [link.po] : []), ...link.rr, ...link.inv];
  plantedLineIndex.forEach((wi, p) => {
    planted[p]!.lineKeys = keysFor(links[wi]!);
  });
  if (extra && extraInvLine !== undefined) {
    planted.push({
      type: 'extra_invoice_line',
      lineKeys: [lineKey('inv-1', extraInvLine)],
      details: { sku: extra.item.sku, qty: extra.qty },
    });
  }
  if (missingRole)
    planted.push({ type: 'missing_document', lineKeys: [], details: { missing: missingRole } });
  if (inv2)
    planted.push({
      type: 'duplicate_invoice',
      lineKeys: [],
      details: { invoiceNumber: invNumber },
    });

  if (active)
    planted.push({
      type: active.type,
      lineKeys: special === undefined ? [] : keysFor(links[special]!),
      details: {
        variant: active.variant,
        ...situationDetails,
        ...splitDetails,
        ...(active.type === 'repeat_order' ? { repeatOf: setIdFor(index - 1) } : {}),
      },
    });

  const docs = [po, rr, secondRr, inv1, inv2, secondInv]
    .filter((d) => d !== undefined)
    .filter((d) => d.role !== missingRole);
  const present = (k: string) => !missingRole || !k.startsWith(`${missingRole}:`);
  const presentLinks = links
    .map((l): LineLink => ({
      ...(l.po && present(l.po) ? { po: l.po } : {}),
      rr: l.rr.filter(present),
      inv: l.inv.filter(present),
    }))
    .filter((l) => keysFor(l).length > 0);

  return {
    setId,
    seed,
    poNumber,
    vendor,
    docs,
    ...(missingRole ? { missingRole } : {}),
    links: presentLinks,
    planted: planted.map((pe) => ({
      ...pe,
      lineKeys: pe.lineKeys.filter(present),
    })),
  };
}
