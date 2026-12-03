import type { ReactNode } from "react";

export type GuideFaq = { q: string; a: ReactNode };

/**
 * The help section under a tool: how to use it, which files it takes,
 * and common questions. Plain words for real people.
 */
export default function ToolGuide({
  toolName,
  steps,
  files,
  faqs,
}: {
  /** e.g. "Convert", used in the headings. */
  toolName: string;
  steps: ReactNode[];
  /** Rows of "what" → "details", e.g. ["Images", "PNG, JPEG … → PNG, JPEG or WebP"]. */
  files: [ReactNode, ReactNode][];
  faqs: GuideFaq[];
}) {
  return (
    <section
      aria-labelledby="guide-how"
      className="mx-auto mt-20 max-w-2xl border-t border-zinc-200 pt-12 text-zinc-600"
    >
      <h2 id="guide-how" className="text-2xl font-semibold tracking-[-0.02em] text-zinc-900">
        How to use {toolName}
      </h2>
      <ol className="mt-4 list-decimal space-y-2 pl-5 marker:text-zinc-400">
        {steps.map((step, i) => (
          <li key={i} className="pl-1">
            {step}
          </li>
        ))}
      </ol>

      <h2 className="mt-12 text-2xl font-semibold tracking-[-0.02em] text-zinc-900">Supported files</h2>
      <dl className="mt-4 divide-y divide-zinc-200 rounded-2xl border border-zinc-200 bg-white">
        {files.map(([what, details], i) => (
          <div key={i} className="grid gap-1 px-4 py-3 sm:grid-cols-[10rem_1fr] sm:gap-4">
            <dt className="font-medium text-zinc-900">{what}</dt>
            <dd>{details}</dd>
          </div>
        ))}
      </dl>

      <h2 className="mt-12 text-2xl font-semibold tracking-[-0.02em] text-zinc-900">Questions</h2>
      <div className="mt-4 divide-y divide-zinc-200 border-y border-zinc-200">
        {faqs.map((f) => (
          <details key={f.q} className="group py-1">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 rounded-lg py-3 font-medium text-zinc-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
              {f.q}
              <span aria-hidden="true" className="text-zinc-400 transition group-open:rotate-45">
                +
              </span>
            </summary>
            <div className="pb-4">{f.a}</div>
          </details>
        ))}
      </div>
    </section>
  );
}
