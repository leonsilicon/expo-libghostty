# Vendored sources — do not edit

Synced by `scripts/sync-vendor.sh` from the tags pinned in
`vendor-manifest.json`. Edit upstream and re-sync instead.

| Directory | Upstream | Tag |
| --- | --- | --- |
| `GhosttyKit/`, `GhosttyTerminal/` | https://github.com/Lakr233/libghostty-spm.git | 2.2.2026113001 |
| `DisplayLink/` | https://github.com/Lakr233/DisplayLink.git | 3.0.1 |

Licenses: `LICENSE-libghostty-spm.txt`, `LICENSE-DisplayLink.txt` (both MIT).
The `Frameworks/` directory is populated at install time by
`scripts/download-xcframework.mjs` and is not committed. CocoaPods-only
glue (such as the resource bundle lookup) lives in `ios/shims/`.
