import type { Metadata } from "next";
import ToolCard from "@/components/ToolCard";
import type { Tool } from "@/lib/tools";

export const metadata: Metadata = { title: "Image tools" };

// Local card data for the two image tools. Kept here (not in lib/tools.ts)
// because these are sub-tools of Image tools, not top-level tools.
const imageTools: Tool[] = [
  {
    slug: "image-compress",
    name: "Compress",
    href: "/image-tools/compress",
    icon: "image",
    description:
      "Make your pictures smaller so they're quicker to send and upload, without them looking worse.",
    tagline: "Make your pictures smaller.",
    inNav: false,
  },
  {
    slug: "image-upscale",
    name: "Upscale",
    href: "/image-tools/upscale",
    icon: "image",
    description:
      "Make a small or blurry picture bigger and sharper, ready for printing or a big screen.",
    tagline: "Make your pictures bigger and sharper.",
    inNav: false,
  },
];

export default function Page() {
  return (
    <section className="mx-auto max-w-4xl px-4 py-16 sm:px-6 sm:py-20">
      <h1 className="text-4xl font-semibold tracking-[-0.03em] text-zinc-900 sm:text-5xl">
        Image tools
      </h1>
      <p className="mt-4 text-lg text-zinc-500">
        What would you like to do with your pictures? Everything happens on
        your device, so your photos are never uploaded.
      </p>

      <div className="mt-10 grid gap-4 sm:grid-cols-2">
        {imageTools.map((tool) => (
          <ToolCard key={tool.slug} tool={tool} />
        ))}
      </div>
    </section>
  );
}
