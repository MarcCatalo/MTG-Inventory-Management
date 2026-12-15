import type { Db } from "../db/connection";
import { NOW_UTC_TEXT } from "../repositories/inventoryRepository";
import { CATALOG_DETAIL_PRINTINGS } from "@mtg-inventory/shared";
import type {
  CatalogCardDetail,
  CatalogCardSummary,
  CatalogLotOption,
  CatalogMeta,
  CatalogQuery,
  InventoryLot,
} from "@mtg-inventory/shared";
import { normalizeName, type CatalogRow } from "./scryfallBulk";

const COLUMNS = [
  "scryfall_id",
  "oracle_id",
  "name",
  "name_search",
  "set_code",
  "set_name",
  "set_type",
  "collector_number",
  "collector_number_sort",
  "lang",
  "rarity",
  "colors",
  "color_identity",
  "mana_value",
  "type_line",
  "primary_types",
  "finishes",
  "legal_formats",
  "image_small",
  "image_normal",
  "image_large",
  "released_at",
  "source",
] as const;

const CASTS: Record<string, string> = {
  colors: "::text[]",
  color_identity: "::text[]",
  primary_types: "::text[]",
  finishes: "::text[]",
  legal_formats: "::text[]",
  released_at: "::date",
};

function toParams(row: CatalogRow): unknown[] {
  return [
    row.scryfallId,
    row.oracleId,
    row.name,
    row.nameSearch,
    row.setCode,
    row.setName,
    row.setType,
    row.collectorNumber,
    row.collectorNumberSort,
    row.lang,
    row.rarity,
    row.colors,
    row.colorIdentity,
    row.manaValue,
    row.typeLine,
    row.primaryTypes,
    row.finishes,
    row.legalFormats,
    row.imageSmall,
    row.imageNormal,
    row.imageLarge,
    row.releasedAt,
    row.source,
  ];
}

function valuesTuple(offset: number): string {
  return `(${COLUMNS.map((col, i) => `$${offset + i + 1}${CASTS[col] ?? ""}`).join(", ")})`;
}

/** Minimal catalog row for a card that was added as a lot before the bulk import knew it. */
export function lotToCatalogRow(lot: InventoryLot): CatalogRow {
  return {
    scryfallId: lot.scryfallId,
    oracleId: lot.oracleId,
    name: lot.cardName,
    nameSearch: normalizeName(lot.cardName),
    setCode: lot.setCode,
    setName: lot.setName,
    setType: null,
    collectorNumber: lot.collectorNumber,
    collectorNumberSort: null,
    lang: "en",
    rarity: lot.rarity,
    colors: [],
    colorIdentity: lot.colorIdentity,
    manaValue: null,
    typeLine: null,
    primaryTypes: [],
    finishes: [],
    legalFormats: [],
    imageSmall: lot.imageUris?.small ?? null,
    imageNormal: lot.imageUris?.normal ?? null,
    imageLarge: lot.imageUris?.large ?? null,
    releasedAt: null,
    source: "inventory",
  };
}

/** Fixed ORDER BY fragments; only these keys ever reach the SQL text. */
const SORTS: Record<CatalogQuery["sort"], string> = {
  newest: "s.newest DESC NULLS LAST, c.released_at DESC NULLS LAST",
  "name-asc": "c.name ASC",
  "name-desc": "c.name DESC",
  "price-asc": "s.from_price ASC NULLS LAST",
  "price-desc": "s.from_price DESC NULLS LAST",
  "mv-asc": "c.mana_value ASC NULLS LAST",
  "mv-desc": "c.mana_value DESC NULLS LAST",
  "release-desc": "c.released_at DESC NULLS LAST",
};

const LOT_PRICE = "COALESCE(suggested_price_php, buy_price_php_per_copy)";

const SUMMARY_COLUMNS = `
  c.scryfall_id, c.name, c.set_code, c.set_name, c.collector_number, c.rarity,
  c.image_small, c.image_normal,
  CASE WHEN c.image_tile_source = c.image_normal THEN c.image_tile END AS image_tile,
  s.qty, s.from_price, s.options, s.conditions, s.finishes, s.languages, s.top_lot_id, s.top_lot_qty`;

/** pg returns bigint/numeric aggregates as strings; PGlite may return numbers. */
type Numeric = number | string;

interface SummaryRow {
  scryfall_id: string;
  name: string;
  set_code: string;
  set_name: string;
  collector_number: string;
  rarity: string;
  image_small: string | null;
  image_normal: string | null;
  image_tile: string | null;
  qty: Numeric | null;
  from_price: Numeric | null;
  options: Numeric | null;
  conditions: string[] | null;
  finishes: string[] | null;
  languages: string[] | null;
  top_lot_id: Numeric | null;
  top_lot_qty: Numeric | null;
}

/** Grouped mode adds the card-level (all matching printings) figures. */
interface GroupFields {
  printing_count?: Numeric;
  in_stock_printings?: Numeric;
  group_qty?: Numeric | null;
  group_from_price?: Numeric | null;
}

interface SearchRow extends SummaryRow, GroupFields {
  total: Numeric;
}

interface DetailRow extends SummaryRow {
  oracle_id: string | null;
  type_line: string | null;
  mana_value: Numeric | null;
  color_identity: string[];
  legal_formats: string[];
  image_large: string | null;
  released_at: string | null;
}

interface LotRow {
  id: Numeric;
  condition: string;
  foil_type: string;
  language: string;
  qty: Numeric;
  price: Numeric;
}

/** Card formats offered by the storefront filter; fixed, not derived from catalog data. */
const CATALOG_FORMATS = ["commander", "modern", "standard", "pioneer", "legacy", "vintage", "pauper"];

/** Escapes LIKE wildcards so user text matches literally (paired with ESCAPE '\'). */
function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

function toSummary(row: SummaryRow & GroupFields): CatalogCardSummary {
  const printingQty = Number(row.qty ?? 0);
  const printingInStock = printingQty > 0;
  const grouped = row.printing_count !== undefined;
  const printingCount = grouped ? Number(row.printing_count) : 1;
  const inStockPrintingCount = grouped ? Number(row.in_stock_printings ?? 0) : printingInStock ? 1 : 0;
  // Grouped: copies and "from" price cover every matching printing of the card.
  const stockQty = grouped ? Number(row.group_qty ?? 0) : printingQty;
  const inStock = stockQty > 0;
  const groupPrice = grouped ? row.group_from_price : row.from_price;
  const fromPricePhp = inStock && groupPrice !== null && groupPrice !== undefined ? Number(groupPrice) : null;
  // Options, chips and the direct-add lot describe the shown printing, and only when it is
  // the card's one in-stock printing (several printings → the shopper picks on the card page).
  const singlePrinting = printingInStock && inStockPrintingCount === 1;
  const optionCount = singlePrinting ? Number(row.options ?? 0) : 0;
  const conditions = printingInStock ? (row.conditions ?? []) : [];
  const finishes = printingInStock ? (row.finishes ?? []) : [];
  const languages = printingInStock ? (row.languages ?? []) : [];
  // A single option means every narrowed lot shares one condition/finish/language.
  // top_lot_* is that group's cheapest lot (ties: most qty, then lowest id), so its
  // price equals fromPricePhp and Add puts exactly the shown lot in the cart.
  const soleOption =
    optionCount === 1 && fromPricePhp !== null && row.top_lot_id !== null && row.top_lot_qty !== null
      ? {
          inventoryLotId: Number(row.top_lot_id),
          condition: conditions[0] ?? "",
          finish: finishes[0] ?? "",
          language: languages[0] ?? "",
          qty: Number(row.top_lot_qty),
          pricePhp: fromPricePhp,
        }
      : null;
  return {
    scryfallId: row.scryfall_id,
    name: row.name,
    setCode: row.set_code,
    setName: row.set_name,
    collectorNumber: row.collector_number,
    rarity: row.rarity,
    imageSmall: row.image_small,
    imageNormal: row.image_normal,
    imageTile: row.image_tile ?? null,
    stockQty,
    fromPricePhp,
    optionCount,
    conditions,
    finishes,
    languages,
    soleOption,
    printingCount,
    inStockPrintingCount,
  };
}

/** The `lots` (in-stock lots passing `lotWhere`) and `stock` (per-card aggregates) CTEs. */
function stockCtes(lotWhere: string[]): string {
  return `WITH lots AS (
      SELECT id, scryfall_id, condition, foil_type, language, qty, ${LOT_PRICE} AS price, created_at
      FROM inventory_lots
      WHERE ${lotWhere.join(" AND ")}
    ), stock AS (
      SELECT scryfall_id,
             SUM(qty) AS qty,
             MIN(price) AS from_price,
             COUNT(DISTINCT (condition, foil_type, language)) AS options,
             ARRAY_AGG(DISTINCT condition ORDER BY condition) AS conditions,
             ARRAY_AGG(DISTINCT foil_type ORDER BY foil_type) AS finishes,
             ARRAY_AGG(DISTINCT language ORDER BY language) AS languages,
             (ARRAY_AGG(id ORDER BY price, qty DESC, id))[1] AS top_lot_id,
             (ARRAY_AGG(qty ORDER BY price, qty DESC, id))[1] AS top_lot_qty,
             MAX(created_at) AS newest
      FROM lots
      GROUP BY scryfall_id
    )`;
}

const IN_STOCK_LOTS = ["qty > 0", "NOT is_sold_out"];

/**
 * Grouped-mode ORDER BY over the card-level `groups`/`page` columns, with an optional
 * table prefix ("page."). Only these fixed keys ever reach the SQL text.
 */
function groupedOrder(sort: CatalogQuery["sort"], prefix = ""): string {
  const p = prefix;
  const orders: Record<CatalogQuery["sort"], string> = {
    newest: `${p}group_newest DESC NULLS LAST, ${p}group_released DESC NULLS LAST`,
    "name-asc": `${p}name ASC`,
    "name-desc": `${p}name DESC`,
    "price-asc": `${p}group_from_price ASC NULLS LAST`,
    "price-desc": `${p}group_from_price DESC NULLS LAST`,
    "mv-asc": `${p}mana_value ASC NULLS LAST`,
    "mv-desc": `${p}mana_value DESC NULLS LAST`,
    "release-desc": `${p}group_released DESC NULLS LAST`,
  };
  return `${orders[sort]}, ${p}name, ${p}rep_id`;
}

/** Same card, all printings; printings without an oracle id stand alone. */
const GROUP_KEY = "COALESCE(c.oracle_id, c.scryfall_id)";

/** Builds the shared WITH/FROM/WHERE part of the search; user values only ever go in `params`. */
function buildSearchFrom(query: CatalogQuery): {
  sql: (select: string) => string;
  ctes: string;
  from: string;
  params: unknown[];
} {
  const params: unknown[] = [];
  const param = (value: unknown, cast = ""): string => {
    params.push(value);
    return `$${params.length}${cast}`;
  };

  const lotWhere = [...IN_STOCK_LOTS];
  if (query.condition) lotWhere.push(`condition = ANY(${param(query.condition, "::text[]")})`);
  if (query.finish && query.inStock) lotWhere.push(`foil_type = ANY(${param(query.finish, "::text[]")})`);
  if (query.minPrice !== undefined) lotWhere.push(`${LOT_PRICE} >= ${param(query.minPrice, "::float8")}`);
  if (query.maxPrice !== undefined) lotWhere.push(`${LOT_PRICE} <= ${param(query.maxPrice, "::float8")}`);

  const lotFiltered =
    query.condition !== undefined || query.minPrice !== undefined || query.maxPrice !== undefined;
  const join = query.inStock || lotFiltered ? "JOIN" : "LEFT JOIN";

  const where: string[] = [];
  const term = query.q ? normalizeName(query.q) : "";
  if (term) where.push(`c.name_search ILIKE '%' || ${param(escapeLike(term))} || '%' ESCAPE '\\'`);
  if (query.colors) {
    const colors = param(query.colors, "::text[]");
    if (query.colorMode !== "atmost") where.push(`c.color_identity @> ${colors}`);
    if (query.colorMode !== "includes") where.push(`c.color_identity <@ ${colors}`);
  }
  if (query.colorless) where.push("cardinality(c.color_identity) = 0");
  if (query.multicolor) where.push("cardinality(c.color_identity) >= 2");
  if (query.rarity) where.push(`c.rarity = ANY(${param(query.rarity, "::text[]")})`);
  if (query.set) where.push(`c.set_code = ANY(${param(query.set, "::text[]")})`);
  if (query.type) where.push(`c.primary_types && ${param(query.type, "::text[]")}`);
  if (query.format) where.push(`c.legal_formats && ${param(query.format, "::text[]")}`);
  if (query.finish && !query.inStock) where.push(`c.finishes && ${param(query.finish, "::text[]")}`);

  const ctes = stockCtes(lotWhere);
  const from = `
    FROM catalog_cards c
    ${join} stock s ON s.scryfall_id = c.scryfall_id
    ${where.length > 0 ? `WHERE ${where.join(" AND ")}` : ""}`;
  const sql = (select: string) => `${ctes} SELECT ${select} ${from}`;

  return { sql, ctes, from, params };
}

export class CatalogRepository {
  constructor(private readonly db: Db) {}

  /** One page of catalog cards joined with their in-stock lots, narrowed by the lot-level filters. */
  async search(query: CatalogQuery): Promise<{ items: CatalogCardSummary[]; total: number }> {
    const { sql, ctes, from, params } = buildSearchFrom(query);
    const n = params.length;
    const paging = `LIMIT $${n + 1}::int OFFSET $${n + 2}::int`;
    const pagingParams = [...params, query.pageSize, (query.page - 1) * query.pageSize];
    const grouped = query.printings === "grouped";

    const rows = grouped
      ? await this.db.transaction(async (tx) => {
          // Grouping hashes every matching printing (up to ~99k); Supabase's default 4 MB of
          // work memory makes that spill to disk. Raise it for this transaction only.
          await tx.query("SET LOCAL work_mem = '32MB'");
          // Filters pick printings first. Cards are grouped on narrow columns with a hash
          // (no big sort); each card's representative printing is its cheapest stocked one
          // (few rows, so cheap to sort) or else its newest release (a plain MAX); full
          // details are joined only for the page's rows.
          return tx.query<SearchRow>(
            `${ctes}, matched AS (
               SELECT c.scryfall_id, ${GROUP_KEY} AS group_key, c.name, c.mana_value, c.released_at,
                      s.qty, s.from_price, s.newest
               ${from}
             ), groups AS (
               SELECT group_key, MIN(name) AS name, MIN(mana_value) AS mana_value,
                      COUNT(*) AS printing_count, COUNT(qty) AS in_stock_printings,
                      SUM(qty) AS group_qty, MIN(from_price) AS group_from_price,
                      MAX(newest) AS group_newest, MAX(released_at) AS group_released,
                      MAX(COALESCE(to_char(released_at, 'YYYY-MM-DD'), '0000-00-00') || '|' || scryfall_id) AS newest_pick
               FROM matched
               GROUP BY group_key
             ), stocked_pick AS (
               SELECT DISTINCT ON (group_key) group_key, scryfall_id
               FROM matched
               WHERE qty IS NOT NULL
               ORDER BY group_key, from_price, released_at DESC NULLS LAST, scryfall_id
             ), page AS (
               SELECT g.*, COALESCE(sp.scryfall_id, split_part(g.newest_pick, '|', 2)) AS rep_id,
                      COUNT(*) OVER () AS total
               FROM groups g
               LEFT JOIN stocked_pick sp ON sp.group_key = g.group_key
               ORDER BY ${groupedOrder(query.sort)}
               ${paging}
             )
             SELECT ${SUMMARY_COLUMNS}, page.printing_count, page.in_stock_printings,
                    page.group_qty, page.group_from_price, page.total
             FROM page
             JOIN catalog_cards c ON c.scryfall_id = page.rep_id
             LEFT JOIN stock s ON s.scryfall_id = c.scryfall_id
             ORDER BY ${groupedOrder(query.sort, "page.")}`,
            pagingParams,
          );
        })
      : await this.db.query<SearchRow>(
          `${sql(`${SUMMARY_COLUMNS}, COUNT(*) OVER () AS total`)}
           ORDER BY ${SORTS[query.sort]}, c.name, c.scryfall_id
           ${paging}`,
          pagingParams,
        );

    if (rows[0]) return { items: rows.map(toSummary), total: Number(rows[0].total) };
    if (query.page === 1) return { items: [], total: 0 };

    // Past the last page the window count has no row to ride on, so count separately.
    const counted = await this.db.query<{ total: Numeric }>(
      sql(grouped ? `COUNT(DISTINCT ${GROUP_KEY}) AS total` : "COUNT(*) AS total"),
      params,
    );
    return { items: [], total: Number(counted[0]?.total ?? 0) };
  }

  /** One card with every in-stock lot as an option (no lot filters), or null when the id is unknown. */
  async getDetail(scryfallId: string): Promise<Omit<CatalogCardDetail, "version"> | null> {
    const rows = await this.db.query<DetailRow>(
      `${stockCtes([...IN_STOCK_LOTS, "scryfall_id = $1"])}
       SELECT ${SUMMARY_COLUMNS}, c.oracle_id, c.type_line, c.mana_value, c.color_identity, c.legal_formats, c.image_large,
              to_char(c.released_at, 'YYYY-MM-DD') AS released_at
       FROM catalog_cards c
       LEFT JOIN stock s ON s.scryfall_id = c.scryfall_id
       WHERE c.scryfall_id = $1`,
      [scryfallId],
    );
    const row = rows[0];
    if (!row) return null;

    const lots = await this.db.query<LotRow>(
      `SELECT id, condition, foil_type, language, qty, ${LOT_PRICE} AS price
       FROM inventory_lots
       WHERE scryfall_id = $1 AND qty > 0 AND NOT is_sold_out
       ORDER BY price, id`,
      [scryfallId],
    );
    const options: CatalogLotOption[] = lots.map((lot) => ({
      inventoryLotId: Number(lot.id),
      condition: lot.condition,
      finish: lot.foil_type,
      language: lot.language,
      qty: Number(lot.qty),
      pricePhp: Number(lot.price),
    }));

    // Every other printing of the card, stocked or not: in stock first (cheapest first),
    // then newest release. Basic lands have hundreds, so cap the list and report the total.
    const printingRows = row.oracle_id
      ? await this.db.query<SummaryRow & { other_count: Numeric }>(
          `${stockCtes(IN_STOCK_LOTS)}
           SELECT ${SUMMARY_COLUMNS}, COUNT(*) OVER () AS other_count
           FROM catalog_cards c
           LEFT JOIN stock s ON s.scryfall_id = c.scryfall_id
           WHERE c.oracle_id = $1 AND c.scryfall_id <> $2
           ORDER BY (s.qty IS NOT NULL) DESC, s.from_price ASC NULLS LAST,
                    c.released_at DESC NULLS LAST, c.scryfall_id
           LIMIT $3::int`,
          [row.oracle_id, scryfallId, CATALOG_DETAIL_PRINTINGS],
        )
      : [];
    const otherPrintings = printingRows.map(toSummary);
    const otherPrintingCount = Number(printingRows[0]?.other_count ?? 0);

    return {
      card: {
        ...toSummary(row),
        typeLine: row.type_line,
        manaValue: row.mana_value === null ? null : Number(row.mana_value),
        colorIdentity: row.color_identity,
        legalFormats: row.legal_formats,
        imageLarge: row.image_large,
        releasedAt: row.released_at,
      },
      options,
      otherPrintings,
      otherPrintingCount,
    };
  }

  /** Filter-sidebar options: every set, type and rarity present in the catalog. */
  async getMeta(): Promise<Omit<CatalogMeta, "version">> {
    const [sets, types, rarities] = await Promise.all([
      this.db.query<{ code: string; name: string; released_at: string | null }>(
        `SELECT set_code AS code, MIN(set_name) AS name, to_char(MAX(released_at), 'YYYY-MM-DD') AS released_at
         FROM catalog_cards
         GROUP BY set_code
         ORDER BY MAX(released_at) DESC NULLS LAST, set_code`,
      ),
      this.db.query<{ type: string }>(
        "SELECT DISTINCT unnest(primary_types) AS type FROM catalog_cards ORDER BY type",
      ),
      this.db.query<{ rarity: string }>("SELECT DISTINCT rarity FROM catalog_cards ORDER BY rarity"),
    ]);
    return {
      sets: sets.map((s) => ({ code: s.code, name: s.name, releasedAt: s.released_at })),
      types: types.map((t) => t.type),
      formats: [...CATALOG_FORMATS],
      rarities: rarities.map((r) => r.rarity),
    };
  }

  /** Upserts rows in one statement. The caller batches (Postgres caps params at 65535). */
  async upsertMany(rows: CatalogRow[]): Promise<number> {
    if (rows.length === 0) return 0;

    const tuples = rows.map((_, i) => valuesTuple(i * COLUMNS.length));
    const updates = COLUMNS.filter((col) => col !== "scryfall_id")
      .map((col) => `${col} = EXCLUDED.${col}`)
      .join(", ");

    await this.db.query(
      `INSERT INTO catalog_cards (${COLUMNS.join(", ")})
       VALUES ${tuples.join(", ")}
       ON CONFLICT (scryfall_id) DO UPDATE SET ${updates}, updated_at = ${NOW_UTC_TEXT}`,
      rows.flatMap(toParams),
    );
    return rows.length;
  }

  async insertIfMissing(row: CatalogRow): Promise<void> {
    await this.db.query(
      `INSERT INTO catalog_cards (${COLUMNS.join(", ")})
       VALUES ${valuesTuple(0)}
       ON CONFLICT (scryfall_id) DO NOTHING`,
      toParams(row),
    );
  }

  async findInventoryIdsNeedingBackfill(): Promise<string[]> {
    const rows = await this.db.query<{ scryfall_id: string }>(
      `SELECT DISTINCT l.scryfall_id
       FROM inventory_lots l
       LEFT JOIN catalog_cards c ON c.scryfall_id = l.scryfall_id
       WHERE l.qty > 0 AND NOT l.is_sold_out
         AND (c.scryfall_id IS NULL OR c.source = 'inventory')
       ORDER BY l.scryfall_id`,
    );
    return rows.map((r) => r.scryfall_id);
  }
}
