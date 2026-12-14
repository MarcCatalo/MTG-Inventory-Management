import { SlidersHorizontal, X } from "lucide-react";
import { useEffect, useState } from "react";
import { CATALOG_COLORS, CONDITIONS, FOIL_TYPES, type CatalogMeta, type CatalogQuery } from "@mtg-inventory/shared";

export type CatalogFilterPatch = Partial<Omit<CatalogQuery, "page" | "pageSize" | "sort" | "q">>;

type CatalogFiltersProps = {
  query: CatalogQuery;
  meta: CatalogMeta | undefined;
  onChange: (patch: CatalogFilterPatch) => void;
};

const COLOR_NAMES: Record<(typeof CATALOG_COLORS)[number], string> = {
  W: "White",
  U: "Blue",
  B: "Black",
  R: "Red",
  G: "Green",
};

const COLOR_MODE_LABELS: Record<CatalogQuery["colorMode"], string> = {
  includes: "Includes",
  atmost: "At most",
  exactly: "Exactly",
};

const PRICE_BANDS: Array<{ label: string; min?: number; max?: number }> = [
  { label: "<50", max: 50 },
  { label: "50–200", min: 50, max: 200 },
  { label: "200–1000", min: 200, max: 1000 },
  { label: "1000+", min: 1000 },
];

const SET_RESULTS_SHOWN = 30;

function toggle<T extends string>(list: readonly T[] | undefined, value: T): T[] | undefined {
  const current = list ?? [];
  const next = current.includes(value) ? current.filter((item) => item !== value) : [...current, value];
  return next.length > 0 ? next : undefined;
}

export function CatalogFilters({ query, meta, onChange }: CatalogFiltersProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [setSearch, setSetSearch] = useState("");

  // Escape closes the phone drawer.
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen]);

  const sets = meta?.sets ?? [];
  const selectedSets = query.set ?? [];
  const needle = setSearch.trim().toLowerCase();
  const matchingSets = sets
    .filter((set) => !selectedSets.includes(set.code))
    .filter((set) => !needle || set.name.toLowerCase().includes(needle) || set.code.toLowerCase().includes(needle))
    .slice(0, SET_RESULTS_SHOWN);

  return (
    <>
      <button
        aria-expanded={isOpen}
        className="button catalog-filters-toggle"
        onClick={() => setIsOpen((open) => !open)}
        type="button"
      >
        <SlidersHorizontal size={16} />
        Filters
      </button>
      <aside aria-label="Catalog filters" className={isOpen ? "catalog-filters open" : "catalog-filters"}>
        <div className="catalog-filters-header">
          <strong>Filters</strong>
          <button aria-label="Close filters" className="icon-button" onClick={() => setIsOpen(false)} type="button">
            <X size={16} />
          </button>
        </div>

        <fieldset className="filter-group">
          <legend>Color identity</legend>
          <div className="color-pips">
            {CATALOG_COLORS.map((color) => {
              const active = query.colors?.includes(color) ?? false;
              return (
                <button
                  aria-label={COLOR_NAMES[color]}
                  aria-pressed={active}
                  className={`color-pip pip-${color}${active ? " active" : ""}`}
                  key={color}
                  onClick={() => onChange({ colors: toggle(query.colors, color) })}
                  type="button"
                >
                  {color}
                </button>
              );
            })}
          </div>
          <label className="field">
            <span>Color mode</span>
            <select
              onChange={(event) => onChange({ colorMode: event.target.value as CatalogQuery["colorMode"] })}
              value={query.colorMode}
            >
              {Object.entries(COLOR_MODE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <Check label="Colorless" checked={query.colorless === true} onToggle={(on) => onChange({ colorless: on || undefined })} />
          <Check label="Multicolor" checked={query.multicolor === true} onToggle={(on) => onChange({ multicolor: on || undefined })} />
        </fieldset>

        <fieldset className="filter-group">
          <legend>Price (₱)</legend>
          <div className="price-bands">
            {PRICE_BANDS.map((band) => {
              const active = query.minPrice === band.min && query.maxPrice === band.max;
              return (
                <button
                  aria-pressed={active}
                  className={active ? "price-band active" : "price-band"}
                  key={band.label}
                  onClick={() =>
                    onChange(active ? { minPrice: undefined, maxPrice: undefined } : { minPrice: band.min, maxPrice: band.max })
                  }
                  type="button"
                >
                  {band.label}
                </button>
              );
            })}
          </div>
          <div className="price-custom">
            <PriceInput label="Min" value={query.minPrice} onCommit={(minPrice) => onChange({ minPrice })} />
            <PriceInput label="Max" value={query.maxPrice} onCommit={(maxPrice) => onChange({ maxPrice })} />
          </div>
        </fieldset>

        <CheckGroup
          legend="Rarity"
          options={meta?.rarities ?? []}
          selected={query.rarity}
          onToggle={(value) => onChange({ rarity: toggle(query.rarity, value) })}
        />
        <CheckGroup
          legend="Finish"
          options={FOIL_TYPES}
          selected={query.finish}
          onToggle={(value) => onChange({ finish: toggle(query.finish, value) })}
        />
        <CheckGroup
          legend="Condition"
          options={CONDITIONS}
          selected={query.condition}
          onToggle={(value) => onChange({ condition: toggle(query.condition, value) })}
        />
        {!query.inStock ? <p className="filter-hint">Price and condition filters apply to in-stock cards.</p> : null}
        <CheckGroup
          legend="Format"
          options={meta?.formats ?? []}
          selected={query.format}
          onToggle={(value) => onChange({ format: toggle(query.format, value) })}
        />

        <fieldset className="filter-group">
          <legend>Set</legend>
          {selectedSets.map((code) => (
            <Check
              checked
              key={code}
              label={sets.find((set) => set.code === code)?.name ?? code.toUpperCase()}
              onToggle={() => onChange({ set: toggle(query.set, code) })}
            />
          ))}
          <input
            aria-label="Search sets"
            className="filter-search"
            onChange={(event) => setSetSearch(event.target.value)}
            placeholder="Search sets"
            type="search"
            value={setSearch}
          />
          <div className="filter-scroll">
            {matchingSets.map((set) => (
              <Check
                checked={false}
                key={set.code}
                label={set.name}
                onToggle={() => onChange({ set: toggle(query.set, set.code) })}
              />
            ))}
          </div>
        </fieldset>

        <CheckGroup
          legend="Type"
          options={meta?.types ?? []}
          selected={query.type}
          onToggle={(value) => onChange({ type: toggle(query.type, value) })}
        />
      </aside>
      {isOpen ? <div className="catalog-filters-backdrop" onClick={() => setIsOpen(false)} role="presentation" /> : null}
    </>
  );
}

function Check({ label, checked, onToggle }: { label: string; checked: boolean; onToggle: (checked: boolean) => void }) {
  return (
    <label className="filter-check">
      <input checked={checked} onChange={(event) => onToggle(event.target.checked)} type="checkbox" />
      <span>{label}</span>
    </label>
  );
}

function CheckGroup<T extends string>({
  legend,
  options,
  selected,
  onToggle,
}: {
  legend: string;
  options: readonly T[];
  selected: readonly T[] | undefined;
  onToggle: (value: T) => void;
}) {
  return (
    <fieldset className="filter-group">
      <legend>{legend}</legend>
      <div className="filter-scroll">
        {options.map((option) => (
          <Check checked={selected?.includes(option) ?? false} key={option} label={option} onToggle={() => onToggle(option)} />
        ))}
      </div>
    </fieldset>
  );
}

/** Commits on blur or Enter so each keystroke doesn't push a history entry. */
function PriceInput({ label, value, onCommit }: { label: string; value: number | undefined; onCommit: (value: number | undefined) => void }) {
  const [draft, setDraft] = useState(value === undefined ? "" : String(value));
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setDraft(value === undefined ? "" : String(value));
  }

  function commit() {
    const trimmed = draft.trim();
    const parsed = trimmed === "" ? undefined : Number(trimmed);
    const next = parsed === undefined || (Number.isFinite(parsed) && parsed >= 0) ? parsed : value;
    if (next !== value) onCommit(next);
    else setDraft(value === undefined ? "" : String(value));
  }

  return (
    <label className="field">
      <span>{label}</span>
      <input
        inputMode="decimal"
        min="0"
        onBlur={commit}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") commit();
        }}
        type="number"
        value={draft}
      />
    </label>
  );
}
