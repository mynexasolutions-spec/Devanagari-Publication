// Building blocks of the Settings page. No hooks, so both the page and the client forms can use them.
import type { ComponentType, InputHTMLAttributes, ReactNode } from "react";
import { card, inputCls, labelCls } from "./ui";

export function SettingsSection({
  id,
  icon: Icon,
  title,
  description,
  children,
}: {
  id?: string;
  icon: ComponentType<{ className?: string }>;
  title: string;
  description?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section id={id} className={`${card} scroll-mt-24`}>
      <header className="flex items-start gap-3 border-b border-gray-100 px-5 py-4 sm:px-6">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
          <Icon className="h-5 w-5" />
        </span>
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-gray-900">{title}</h2>
          {description && <p className="mt-0.5 text-sm text-gray-500">{description}</p>}
        </div>
      </header>
      <div className="space-y-5 px-5 py-5 sm:px-6">{children}</div>
    </section>
  );
}

/** A small heading for a group of fields inside a section. */
export function GroupTitle({ children }: { children: ReactNode }) {
  return <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-gray-500">{children}</h3>;
}

/** An on/off switch with its label. It submits like a checkbox ("on" when ticked). */
export function ToggleRow({ name, label, hint, defaultChecked }: { name: string; label: ReactNode; hint?: string; defaultChecked?: boolean }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-4 rounded-lg border border-gray-200 px-4 py-3 transition hover:border-gray-300 has-[:checked]:border-brand-200 has-[:checked]:bg-brand-50/50">
      <span className="min-w-0">
        <span className="block text-sm font-medium text-gray-900">{label}</span>
        {hint && <span className="mt-0.5 block text-xs text-gray-500">{hint}</span>}
      </span>
      <input
        type="checkbox"
        name={name}
        defaultChecked={defaultChecked}
        className="relative h-6 w-11 shrink-0 cursor-pointer appearance-none rounded-full bg-gray-300 transition-colors before:absolute before:left-0.5 before:top-0.5 before:h-5 before:w-5 before:rounded-full before:bg-white before:shadow before:transition-transform checked:bg-brand-600 checked:before:translate-x-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 focus-visible:ring-offset-1"
      />
    </label>
  );
}

/** Label, input and an optional unit inside the box (`lead` before the value, `trail` after it). */
export function Field({
  label,
  lead,
  trail,
  wrapperClass = "",
  ...input
}: InputHTMLAttributes<HTMLInputElement> & { label: ReactNode; lead?: string; trail?: string; wrapperClass?: string }) {
  return (
    <label className={`${labelCls} ${wrapperClass}`}>
      {label}
      <span className="relative mt-1 block">
        {lead && <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm font-normal text-gray-400">{lead}</span>}
        <input {...input} className={`${inputCls} font-normal${lead ? " pl-7" : ""}${trail ? " pr-10" : ""}`} />
        {trail && <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm font-normal text-gray-400">{trail}</span>}
      </span>
    </label>
  );
}
