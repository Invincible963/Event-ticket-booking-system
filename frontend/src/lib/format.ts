const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

export const formatPrice = (price: number): string => (price === 0 ? 'Free' : money.format(price));

/** e.g. "Sat, Jun 1, 2030, 7:00 PM". `timeZone` is injectable for deterministic tests. */
export function formatDateTime(iso: string, timeZone?: string): string {
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone,
  }).format(new Date(iso));
}

const pad = (n: number) => String(n).padStart(2, '0');

/** ISO instant -> value for <input type="datetime-local"> in the viewer's timezone. */
export function toLocalInput(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** <input type="datetime-local"> value (viewer's timezone) -> ISO instant. */
export const fromLocalInput = (local: string): string => new Date(local).toISOString();

const TONES: Record<string, string> = {
  concert: 'bg-fuchsia-100 text-fuchsia-900',
  conference: 'bg-sky-100 text-sky-900',
  sports: 'bg-emerald-100 text-emerald-900',
  theatre: 'bg-amber-100 text-amber-900',
};

/** Tailwind classes for a category chip; unknown categories get a neutral tone. */
export const categoryTone = (category: string): string => TONES[category.toLowerCase()] ?? 'bg-stone-200 text-stone-800';
