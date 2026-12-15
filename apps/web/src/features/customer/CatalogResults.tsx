import { ChevronLeft, ChevronRight, RotateCcw } from "lucide-react";
import { CATALOG_MAX_PAGE, type CatalogCardSummary, type CatalogPage } from "@mtg-inventory/shared";
import type { CartItem } from "./cart";
import { CatalogTile } from "./CatalogTile";

export type CatalogView = "grid" | "list";

type CatalogResultsProps = {
  page: CatalogPage | undefined;
  view: CatalogView;
  isUpdating: boolean;
  error: boolean;
  onPage: (page: number) => void;
  onReset: () => void;
  onOpen: (scryfallId: string) => void;
  onHover: (scryfallId: string, detailImage: string | null) => void;
  /** Pointer on or focus into a pager button: prefetch that page. */
  onPageIntent: (page: number) => void;
  onAdd: (item: Omit<CartItem, "quantity">) => void;
  onChooseOptions: (card: CatalogCardSummary) => void;
};

/** The first two rows (of 7) load immediately; the first row at high priority; the rest lazily. */
const EAGER_TILES = 14;
const PRIORITY_TILES = 7;

export function CatalogResults({
  page,
  view,
  isUpdating,
  error,
  onPage,
  onPageIntent,
  onReset,
  onOpen,
  onHover,
  onAdd,
  onChooseOptions,
}: CatalogResultsProps) {
  if (error) {
    return (
      <section className="catalog-results" aria-label="Catalog results">
        <div className="inline-alert" role="alert">
          The catalog could not be loaded. Please try again shortly.
        </div>
      </section>
    );
  }

  if (!page) {
    return (
      <section className="catalog-results" aria-busy="true" aria-label="Catalog results">
        <p className="catalog-results-status">Loading cards…</p>
      </section>
    );
  }

  const first = page.total === 0 ? 0 : (page.page - 1) * page.pageSize + 1;
  const last = Math.min(page.page * page.pageSize, page.total);
  const cap = CATALOG_MAX_PAGE * page.pageSize;

  return (
    <section className={isUpdating ? "catalog-results updating" : "catalog-results"} aria-busy={isUpdating} aria-label="Catalog results">
      <div className="catalog-results-bar">
        <strong>
          {page.total === 0 ? "No cards match these filters." : `${first}–${last} of ${page.total.toLocaleString("en-US")}`}
        </strong>
        <button className="button ghost compact" onClick={onReset} type="button">
          <RotateCcw size={14} />
          Reset filters
        </button>
      </div>
      {page.total > cap ? (
        <p className="catalog-results-note">Showing the first {cap.toLocaleString("en-US")} — narrow your filters.</p>
      ) : null}

      <div className={view === "grid" ? "catalog-tiles" : "catalog-tiles list"}>
        {page.items.map((card, index) => (
          <CatalogTile
            card={card}
            eager={index < EAGER_TILES}
            priority={index < PRIORITY_TILES}
            key={card.scryfallId}
            onAdd={onAdd}
            onChooseOptions={onChooseOptions}
            onHover={onHover}
            onOpen={onOpen}
          />
        ))}
      </div>

      {page.totalPages > 1 ? (
        <Pager current={page.page} totalPages={page.totalPages} onPage={onPage} onPageIntent={onPageIntent} />
      ) : null}
    </section>
  );
}

function Pager({
  current,
  totalPages,
  onPage,
  onPageIntent,
}: {
  current: number;
  totalPages: number;
  onPage: (page: number) => void;
  onPageIntent: (page: number) => void;
}) {
  const intent = (target: number) => ({
    onFocus: () => onPageIntent(target),
    onPointerEnter: () => onPageIntent(target),
  });

  return (
    <nav aria-label="Pages" className="catalog-pager">
      <button
        aria-label="Previous page"
        className="button secondary compact"
        disabled={current <= 1}
        onClick={() => onPage(current - 1)}
        type="button"
        {...intent(current - 1)}
      >
        <ChevronLeft size={16} />
      </button>
      {pageNumbers(current, totalPages).map((item, index) =>
        item === null ? (
          <span aria-hidden="true" className="catalog-pager-gap" key={`gap-${index}`}>
            …
          </span>
        ) : (
          <button
            aria-current={item === current ? "page" : undefined}
            aria-label={`Page ${item}`}
            className={item === current ? "button compact active" : "button secondary compact"}
            key={item}
            onClick={() => onPage(item)}
            type="button"
            {...intent(item)}
          >
            {item}
          </button>
        )
      )}
      <button
        aria-label="Next page"
        className="button secondary compact"
        disabled={current >= totalPages}
        onClick={() => onPage(current + 1)}
        type="button"
        {...intent(current + 1)}
      >
        <ChevronRight size={16} />
      </button>
    </nav>
  );
}

/** 1 … (current ± 2) … last; null marks a gap. */
function pageNumbers(current: number, totalPages: number): Array<number | null> {
  const pages: Array<number | null> = [];
  const start = Math.max(2, current - 2);
  const end = Math.min(totalPages - 1, current + 2);
  pages.push(1);
  if (start > 2) pages.push(null);
  for (let n = start; n <= end; n++) pages.push(n);
  if (end < totalPages - 1) pages.push(null);
  if (totalPages > 1) pages.push(totalPages);
  return pages;
}
