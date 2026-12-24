# Local AI background-removal model

`npm run models:download` fills this folder with the IMG.LY background-removal
model and the ONNX Runtime CPU files (about 54 MB). The editor loads them from
`/models/imgly`, so removal runs in the browser and does not contact a vendor
CDN at runtime.

Only two things are kept:

- `isnet_quint8`, the small quantised model (42 MB)
- the ONNX Runtime CPU WebAssembly build (11 MB)

The larger `isnet_fp16` / `isnet` models and the WebGPU runtime are not
downloaded. In testing, the small model gave the same cut-out after the editor's
speckle cleanup and ran about twice as fast.

The binaries are gitignored because they are large. `npm run build` downloads
them automatically (the `prebuild` script), and `setup_windows.bat` does it for
local setup. Each file is checked against its SHA-256 hash, and files from
models that are no longer used are removed.
