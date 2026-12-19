# Bundled component notices

xizhou (栖舟) bundles an unmodified Codex Runtime and its companion binaries so
that the application can run without a separate Codex installation.

- `Apache-2.0.txt` is the Apache License 2.0 text used by the Codex project.
- `PDFJS-NOTICE.txt` covers PDF.js (Apache-2.0) and bundled Foxit / Liberation fonts and Adobe CMaps used for internal PDF preview.
- `CODEX-NOTICE` is the notice file distributed with the Codex source tree.
- `BRIDGE-NOTICES.txt` covers the optional local model adapter, including the
  CLIProxyAPI translation SDK (MIT), Go standard library and linked dependencies.
  Recheck the linked modules and notices when updating `bridge/go.mod`.
- `MALTESE-NOTICE.txt` preserves the non-commercial fan collection's notice for
  the desktop pet GIFs. Artwork © Moonlab Studio and Myeongmi Lee. Source:
  https://github.com/n0tssss/maltese-gif/tree/49319d2467d0f5211ac18883b7d701370141bb88.
  The software licenses do not apply to these assets.
- `RIPGREP-MIT.txt` covers the separately bundled, unmodified ripgrep 15.2.0
  Windows x64 MSVC executable under the MIT license (upstream also offers
  the Unlicense). Source and release: https://github.com/BurntSushi/ripgrep/tree/15.2.0.
  The archive and executable SHA-256 pins are in `scripts/stage-ripgrep.ps1`.

The Codex Runtime is an independent component of xizhou. xizhou does
not modify Codex Core and is not an official OpenAI product or an OpenAI
endorsed application. The installer does not contain an API key or model
credentials; each user supplies and stores their own credentials.

For the Runtime version and SHA-256 hashes of a published build, see
`bundled/runtime-manifest.json` in the source repository at the matching release
tag. This manifest is not installed with the application. The development
branch may use a different Runtime even when the application version matches.
