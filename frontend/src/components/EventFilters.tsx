import type { SearchParams } from '../api/types';
import { fromLocalInput } from '../lib/format';
import { Button, Field } from './ui';

export interface Filters {
  q: string;
  category: string;
  from: string;
  to: string;
  minPrice: string;
  maxPrice: string;
}

export const EMPTY_FILTERS: Filters = { q: '', category: '', from: '', to: '', minPrice: '', maxPrice: '' };

export const CATEGORIES = ['concert', 'conference', 'sports', 'theatre'];

/**
 * Converts the form state into API query params, or `null` when the combination is invalid
 * (min price above max price) so no pointless request is sent.
 */
export function filtersToParams(f: Filters): SearchParams | null {
  if (f.minPrice && f.maxPrice && Number(f.minPrice) > Number(f.maxPrice)) return null;
  const params: SearchParams = {};
  if (f.q.trim()) params.q = f.q.trim();
  if (f.category) params.category = f.category;
  if (f.from) params.from = fromLocalInput(`${f.from}T00:00`);
  if (f.to) params.to = fromLocalInput(`${f.to}T23:59`);
  if (f.minPrice) params.minPrice = f.minPrice;
  if (f.maxPrice) params.maxPrice = f.maxPrice;
  return params;
}

interface EventFiltersProps {
  value: Filters;
  onChange: (next: Filters) => void;
  onClear: () => void;
  canClear: boolean;
}

/** Search box plus category, date range and price range filters. */
export function EventFilters({ value, onChange, onClear, canClear }: EventFiltersProps) {
  const set = (key: keyof Filters) => (e: { target: { value: string } }) => onChange({ ...value, [key]: e.target.value });

  return (
    <form role="search" aria-label="Filter events" onSubmit={(e) => e.preventDefault()} className="-mt-6 relative rounded-3xl bg-white p-5 shadow-ticket sm:mx-8">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-6">
        <Field className="sm:col-span-2" label="Search events" type="search" placeholder="Name, venue or code" value={value.q} onChange={set('q')} />
        <div>
          <label htmlFor="filter-category" className="mb-1 block text-sm font-medium text-ink">
            Category
          </label>
          <select
            id="filter-category"
            value={value.category}
            onChange={set('category')}
            className="w-full rounded-xl border-0 bg-white px-3 py-2.5 capitalize text-ink ring-1 ring-inset ring-ink/15 focus:outline-none focus:ring-2 focus:ring-accent"
          >
            <option value="">All categories</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
        <Field label="From date" type="date" value={value.from} onChange={set('from')} />
        <Field label="To date" type="date" value={value.to} onChange={set('to')} />
        <div className="grid grid-cols-2 gap-2">
          <Field label="Min price" type="number" min={0} inputMode="decimal" placeholder="0" value={value.minPrice} onChange={set('minPrice')} />
          <Field label="Max price" type="number" min={0} inputMode="decimal" placeholder="Any" value={value.maxPrice} onChange={set('maxPrice')} />
        </div>
      </div>
      {canClear && (
        <div className="mt-3 flex justify-end">
          <Button variant="ghost" onClick={onClear}>
            Clear filters
          </Button>
        </div>
      )}
    </form>
  );
}
