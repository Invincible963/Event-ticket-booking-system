import { useId, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react';

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost';

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-accent text-white hover:bg-accent-dark disabled:bg-ink/20 disabled:text-ink/50',
  secondary: 'bg-white text-ink ring-1 ring-inset ring-ink/15 hover:bg-paper-dark disabled:text-ink/40',
  danger: 'bg-white text-accent-dark ring-1 ring-inset ring-accent/40 hover:bg-accent-soft disabled:opacity-50',
  ghost: 'text-ink-soft hover:bg-ink/5 disabled:opacity-50',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
}

/** Design-system button. Disabled state is both visual and semantic (the `disabled` attribute). */
export function Button({ variant = 'primary', className = '', type = 'button', ...rest }: ButtonProps) {
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed ${VARIANTS[variant]} ${className}`}
      {...rest}
    />
  );
}

export interface FieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  hint?: string;
}

/** A labelled input; the label is always programmatically associated. */
export function Field({ label, hint, className = '', id, ...rest }: FieldProps) {
  const auto = useId();
  const inputId = id ?? auto;
  return (
    <div className={className}>
      <label htmlFor={inputId} className="mb-1 block text-sm font-medium text-ink">
        {label}
      </label>
      <input
        id={inputId}
        className="w-full rounded-xl border-0 bg-white px-3 py-2.5 text-ink ring-1 ring-inset ring-ink/15 placeholder:text-ink-faint focus:outline-none focus:ring-2 focus:ring-accent"
        {...rest}
      />
      {hint && <p className="mt-1 text-xs text-ink-faint">{hint}</p>}
    </div>
  );
}

export function ErrorMessage({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="rounded-xl bg-accent-soft px-3 py-2 text-sm font-medium text-accent-dark">
      {children}
    </p>
  );
}

export function Spinner({ label = 'Loading' }: { label?: string }) {
  return (
    <span role="status" className="inline-flex items-center gap-2 text-ink-soft">
      <span className="h-4 w-4 animate-spin rounded-full border-2 border-ink/20 border-t-accent" aria-hidden />
      {label}…
    </span>
  );
}
