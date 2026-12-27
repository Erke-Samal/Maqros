# Translation on this device

| File | From | License |
|---|---|---|
| `bergamot-translator.js`, `bergamot-translator.wasm` | [Firefox](https://github.com/mozilla-firefox/firefox/tree/main/toolkit/components/translations/bergamot-translator), built from [mozilla/translations](https://github.com/mozilla/translations) v0.6.0+eea6e5a8, not changed | MPL-2.0, `LICENSE-MPL-2.0` |
| `worker.js` | Maqros | AGPL-3.0-or-later |

The models are not here. The reader downloads them, their list is in `desktop/src/languages.rs`.
A second model in the same worker breaks the first one, so every direction has a worker of its own.
