import type { ReactNode } from "react";

/**
 * Layout for text pages (Privacy, Terms, About, Contact): Convert's page
 * width, a centred heading, and readable body text.
 */
export default function TextPage({
  title,
  intro,
  updated,
  children,
}: {
  title: string;
  intro?: ReactNode;
  /** e.g. "3 December 2026", shown under the heading. */
  updated?: string;
  children: ReactNode;
}) {
  return (
    <section className="mx-auto max-w-2xl px-4 py-16 sm:px-6 sm:py-20">
      <div className="text-center">
        <h1 className="text-4xl font-semibold tracking-[-0.03em] text-zinc-900 sm:text-5xl">{title}</h1>
        {intro && <p className="mt-4 text-lg text-zinc-500">{intro}</p>}
        {updated && <p className="mt-3 text-sm text-zinc-400">Last updated {updated}</p>}
      </div>
      <div
        className="mt-12 space-y-4 leading-relaxed text-zinc-600 [&_a]:font-medium [&_a]:text-accent-strong [&_a]:underline [&_a]:underline-offset-2 [&_h2]:pt-6 [&_h2]:text-xl [&_h2]:font-semibold [&_h2]:tracking-[-0.01em] [&_h2]:text-zinc-900 [&_li]:pl-1 [&_strong]:font-medium [&_strong]:text-zinc-900 [&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:pl-5"
      >
        {children}
      </div>
    </section>
  );
}

/** The contact email as a link, or a note that it's coming soon. */
export function ContactEmail({ email }: { email: string | null }) {
  return email ? <a href={`mailto:${email}`}>{email}</a> : <strong>(email address coming soon)</strong>;
}
