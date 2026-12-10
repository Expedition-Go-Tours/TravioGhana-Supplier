/**
 * Display-only price for a product card or table row.
 *
 * The cheapest number is not always a per-person number: age-based products
 * sell Adult/Child/... rates, per-group products sell one price for the whole
 * party, and same-for-everyone products sell a uniform rate. `unit` is the
 * booking unit the amount refers to, so the list can label the price correctly
 * instead of guessing "/ person".
 */

export function parseSchedulesBlob(value) {
  if (typeof value === "string") {
    try { return JSON.parse(value); } catch { return null; }
  }
  return value || null;
}

// Categories are user-named, so singularise the common ones for a label
// ("/ adult", not "/ adults"). Anything else keeps its own name.
const SINGULAR = {
  adults: "adult",
  children: "child",
  kids: "child",
  infants: "infant",
  seniors: "senior",
  students: "student",
};

const ADULT_NAME = /^adult/i;

function toAmount(value) {
  if (value === null || value === undefined || value === "") return NaN;
  return Number(value);
}

function cleanUnit(name) {
  const label = String(name || "")
    .replace(/\([^)]*\)/g, " ")
    .trim()
    .toLowerCase();
  return SINGULAR[label] || label;
}

function cheapest(entries) {
  return entries.reduce((best, entry) => (entry.amount < best.amount ? entry : best), entries[0]);
}

// Quote the adult rate when the product sells one: a child ticket would
// understate what an adult booking costs (same rule as the special-offers
// catalogue). Without an adult rate, the cheapest priced category wins.
function pickEntry(entries) {
  const adults = entries.filter((entry) => ADULT_NAME.test(entry.name));
  return cheapest(adults.length > 0 ? adults : entries);
}

export function productPriceInfo(tour) {
  const blob = parseSchedulesBlob(tour?.schedulesAndPricing);
  if (!blob) return null;

  const td = blob.travelerDetails || {};
  const pricingModel = td.pricingModel || "perPerson";
  const pricingApproach = td.pricingApproach || "dependsOnAge";
  const currency = blob.pricingSchedules?.currency || blob.currency || "USD";
  const schedules = Array.isArray(blob.pricingSchedules?.schedules) ? blob.pricingSchedules.schedules : [];

  // A group product sells one price for the whole party.
  if (pricingModel === "perGroup") {
    const groupPrices = (Array.isArray(td.groupSizes) ? td.groupSizes : [])
      .map((size) => toAmount(size?.price))
      .filter((amount) => Number.isFinite(amount));
    if (groupPrices.length === 0) return null;
    return { amount: Math.min(...groupPrices), currency, unit: "group" };
  }

  // One price for everyone, regardless of age.
  if (pricingApproach === "sameForEveryone") {
    const uniform = toAmount(td.uniformPrice);
    if (Number.isFinite(uniform)) return { amount: uniform, currency, unit: "person" };
  }

  // One price row per option, each carrying the age group it belongs to. This
  // is authoritative across every option, so it outranks the top-level
  // categories (which only describe the primary option).
  const priced = schedules
    .flatMap((schedule) => (Array.isArray(schedule?.prices) ? schedule.prices : []))
    .map((price) => ({
      name: cleanUnit(price?.ageGroup ?? price?.travelerType),
      amount: toAmount(price?.retailPrice ?? price?.price),
    }))
    .filter((price) => Number.isFinite(price.amount));

  const categories = (Array.isArray(td.pricingCategories) && td.pricingCategories.length > 0
    ? td.pricingCategories
    : (Array.isArray(td.ageGroups) ? td.ageGroups : []))
    .map((category) => ({
      name: cleanUnit(category?.name ?? category?.label),
      amount: toAmount(category?.price),
    }))
    .filter((category) => Number.isFinite(category.amount));

  // Legacy blobs predate the derived schedule prices; the categories are the
  // only source left. Never invent a price: both empty means "not set".
  const entries = priced.length > 0 ? priced : categories;
  if (entries.length === 0) return null;

  const entry = pickEntry(entries);
  return { amount: entry.amount, currency, unit: entry.name || "person" };
}
