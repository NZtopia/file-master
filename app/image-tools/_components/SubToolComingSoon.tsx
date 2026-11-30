import Link from "next/link";

/** Temporary body for image sub-tools that haven't been built yet. */
export default function SubToolComingSoon({
  name,
  tagline,
}: {
  name: string;
  tagline: string;
}) {
  return (
    <section className="mx-auto max-w-2xl px-4 py-24 text-center sm:px-6">
      <span className="inline-flex rounded-full bg-accent-soft px-3 py-1 text-xs font-semibold uppercase tracking-wide text-accent-strong">
        Coming soon
      </span>
      <h1 className="mt-5 text-4xl font-semibold tracking-[-0.03em] text-zinc-900 sm:text-5xl">
        {name}
      </h1>
      <p className="mt-4 text-lg text-zinc-500">{tagline}</p>
      <Link
        href="/image-tools"
        className="mt-10 inline-block text-sm font-medium text-zinc-900 underline-offset-4 hover:underline"
      >
        ← Back to image tools
      </Link>
    </section>
  );
}
