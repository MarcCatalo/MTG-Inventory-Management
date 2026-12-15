import { Grid2X2, List, Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { CATALOG_SORTS, catalogQuerySchema, type CatalogCardSummary, type CatalogQuery } from "@mtg-inventory/shared";
import { AddToCartModal } from "./AddToCartModal";
import type { CartItem } from "./cart";
import { CatalogFilters, type CatalogFilterPatch } from "./CatalogFilters";
import { CatalogResults, type CatalogView } from "./CatalogResults";
import { parseCatalogSearch, serializeCatalogQuery } from "./catalogUrlState";
import { useCatalogMeta, useCatalogPage, usePrefetchCatalogCard, usePrefetchCatalogPage } from "./useCatalog";

type CustomerCatalogPageProps = {
  onViewDetails: (scryfallId: string) => void;
  onAddToCart: (item: Omit<CartItem, "quantity">) => void;
};

const SEARCH_DEBOUNCE_MS = 300;
const DEFAULT_QUERY = catalogQuerySchema.parse({});

const SORT_LABELS: Record<(typeof CATALOG_SORTS)[number], string> = {
  newest: "Newest stock",
  "name-asc": "Name: A to Z",
  "name-desc": "Name: Z to A",
  "price-asc": "Price: low to high",
  "price-desc": "Price: high to low",
  "mv-asc": "Mana value: low to high",
  "mv-desc": "Mana value: high to low",
  "release-desc": "Release date: newest",
};

function writeUrl(query: CatalogQuery, mode: "push" | "replace") {
  const s = serializeCatalogQuery(query);
  const url = "/customer" + (s ? "?" + s : "");
  if (mode === "push") window.history.pushState(null, "", url);
  else window.history.replaceState(null, "", url);
}

export function CustomerCatalogPage({ onViewDetails, onAddToCart }: CustomerCatalogPageProps) {
  const [query, setQuery] = useState<CatalogQuery>(() => parseCatalogSearch(window.location.search));
  const [searchText, setSearchText] = useState(query.q ?? "");
  const [view, setView] = useState<CatalogView>("grid");
  const [choosing, setChoosing] = useState<CatalogCardSummary | null>(null);
  // Latest committed query, read by the debounced search without re-arming its timer.
  const queryRef = useRef(query);

  const meta = useCatalogMeta();
  const page = useCatalogPage(query);
  const prefetchCard = usePrefetchCatalogCard();
  const prefetchPage = usePrefetchCatalogPage(query);

  function commit(next: CatalogQuery, mode: "push" | "replace") {
    queryRef.current = next;
    setQuery(next);
    writeUrl(next, mode);
  }

  function changeFilters(patch: CatalogFilterPatch & { sort?: CatalogQuery["sort"] }) {
    commit({ ...queryRef.current, ...patch, page: 1 }, "push");
  }

  useEffect(() => {
    function handlePopState() {
      const next = parseCatalogSearch(window.location.search);
      queryRef.current = next;
      setQuery(next);
      setSearchText(next.q ?? "");
    }
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  useEffect(() => {
    const q = searchText.trim() || undefined;
    if (q === queryRef.current.q) return;
    const timer = setTimeout(() => commit({ ...queryRef.current, q, page: 1 }, "replace"), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [searchText]);

  return (
    <section className="storefront">
      <div className="storefront-topbar">
        <label className="input-with-icon storefront-search">
          <Search size={16} />
          <input
            aria-label="Search cards"
            maxLength={100}
            onChange={(event) => setSearchText(event.target.value)}
            placeholder="Search cards"
            type="search"
            value={searchText}
          />
        </label>
        <label className="filter-check">
          <input checked={query.inStock} onChange={(event) => changeFilters({ inStock: event.target.checked })} type="checkbox" />
          <span>In stock</span>
        </label>
        <label className="filter-check">
          <input
            checked={query.printings === "all"}
            onChange={(event) => changeFilters({ printings: event.target.checked ? "all" : "grouped" })}
            type="checkbox"
          />
          <span>Show every printing</span>
        </label>
        <label className="field storefront-sort">
          <span>Sort</span>
          <select onChange={(event) => changeFilters({ sort: event.target.value as CatalogQuery["sort"] })} value={query.sort}>
            {CATALOG_SORTS.map((sort) => (
              <option key={sort} value={sort}>
                {SORT_LABELS[sort]}
              </option>
            ))}
          </select>
        </label>
        <div className="segmented" aria-label="View mode" role="group">
          <button aria-pressed={view === "grid"} className={view === "grid" ? "active" : ""} onClick={() => setView("grid")} type="button">
            <Grid2X2 size={16} />
            Grid
          </button>
          <button aria-pressed={view === "list"} className={view === "list" ? "active" : ""} onClick={() => setView("list")} type="button">
            <List size={16} />
            List
          </button>
        </div>
      </div>

      <div className="storefront-body">
        <CatalogFilters meta={meta.data} onChange={changeFilters} query={query} />
        <CatalogResults
          error={meta.isError || page.isError}
          isUpdating={page.isPlaceholderData}
          onAdd={onAddToCart}
          onChooseOptions={setChoosing}
          onHover={prefetchCard}
          onOpen={onViewDetails}
          onPage={(n) => commit({ ...queryRef.current, page: n }, "push")}
          onPageIntent={prefetchPage}
          onReset={() => {
            setSearchText("");
            commit({ ...DEFAULT_QUERY, sort: queryRef.current.sort }, "push");
          }}
          page={page.data}
          view={view}
        />
      </div>
      {choosing ? <AddToCartModal onAdd={onAddToCart} onClose={() => setChoosing(null)} printing={choosing} /> : null}
    </section>
  );
}
