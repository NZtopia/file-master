# PDF editor engine

`pdfium.wasm` is PDFium (the PDF engine in Google Chrome) built for the
browser, copied from `@embedpdf/pdfium` 2.15.1. The Edit PDF tool
(`/pdf-editor`) loads it from here, so nothing is fetched from anywhere else
and it works offline (including in the desktop app).

| File | Licence |
|---|---|
| `pdfium.wasm` (the @embedpdf wrapper) | MIT, see `LICENSE` |
| PDFium itself, inside `pdfium.wasm` | Apache-2.0 / BSD-3-Clause, see `LICENSE.pdfium` |

SHA-256 of `pdfium.wasm`:
`5e4cd023c3dad4a895b3571ca573d3fc51bac6de48360d95283134385b954eaa`

When upgrading `@embedpdf/pdfium` (and `@embedpdf/engines`, which must match),
copy `node_modules/@embedpdf/pdfium/dist/pdfium.wasm` here again: the engine
file must match the package version.
