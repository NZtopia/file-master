import type { Metadata } from "next";
import Link from "next/link";
import UpscaleTool from "./UpscaleTool";
import { UpscaleGuide } from "../guides";

export const metadata: Metadata = {
  title: "Upscale images",
  description:
    "Make a small or blurry picture 2× or 4× bigger and sharper, with optional AI. On your device.",
};

export default function Page() {
  return (
    <section className="mx-auto max-w-4xl px-4 py-12 sm:px-6 sm:py-16">
      <Link
        href="/image-tools"
        className="text-sm text-zinc-500 underline-offset-4 hover:text-zinc-900 hover:underline"
      >
        ← Image tools
      </Link>
      <div className="mx-auto mt-4 max-w-[39rem] text-center">
        <h1 className="text-4xl font-semibold tracking-[-0.03em] text-zinc-900 sm:text-5xl">
          Upscale a picture
        </h1>
        <p className="mt-4 text-lg text-zinc-500">
          Make a small or blurry picture bigger and sharper. It never leaves your device.
        </p>
      </div>
      <div className="mt-10">
        <UpscaleTool />
      </div>
      <UpscaleGuide />
    </section>
  );
}
