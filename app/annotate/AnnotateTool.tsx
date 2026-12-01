"use client";

import { useEffect } from "react";
import Dropzone from "@/components/Dropzone";
import { createFilePolicy } from "@/lib/files";
import { useStore, takeLostWorkNote } from "@/lib/image/sessionStore";
import { LOST_FILE_MESSAGE, openDocument } from "@/lib/annotate/open";
import { annotateSession } from "@/lib/annotate/session";
import Editor from "./_components/Editor";
import Spinner from "./_components/Spinner";

const policy = createFilePolicy(["pdf", "jpg", "png", "webp", "heic"]);

export default function AnnotateTool() {
  const s = useStore(annotateSession);

  // After a refresh the file is gone (nothing is stored yet), so say so instead of showing a blank page.
  useEffect(() => {
    if (annotateSession.get().status === "empty" && takeLostWorkNote("annotate")) {
      annotateSession.set((x) => ({ ...x, notice: LOST_FILE_MESSAGE }));
    }
  }, []);

  if (s.status === "ready" && s.doc) return <Editor />;

  return (
    <div className="mx-auto max-w-3xl py-8 sm:py-12">
      <h1 className="text-4xl font-semibold tracking-[-0.03em] text-zinc-900 sm:text-5xl">Annotate</h1>
      <p className="mt-3 text-lg text-zinc-500">
        Highlight, underline, add notes, draw and type on PDFs and pictures, then download a marked-up copy. Your
        file never leaves your device.
      </p>
      <div className="mt-10 space-y-4">
        {s.status !== "opening" && (
          <Dropzone policy={policy} multiple={false} onFiles={(files) => void openDocument(files[0])} />
        )}
        {s.status === "opening" && (
          <p className="flex items-center gap-2 rounded-2xl border border-zinc-200 bg-white px-4 py-6 text-sm text-zinc-500">
            <Spinner className="size-4" /> Opening your file…
          </p>
        )}
        {s.notice && (
          <p role="alert" className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            {s.notice}
          </p>
        )}
      </div>
    </div>
  );
}
