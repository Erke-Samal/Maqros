#!/bin/sh
# SPDX-License-Identifier: AGPL-3.0-or-later
# Additional terms under section 7: see NOTICE
# makes ../public/djvu/maqros_djvu.js and .wasm. needs rust with the target wasm32-unknown-unknown
# and wasm-bindgen: cargo install wasm-bindgen-cli --version 0.2.131
set -e
cd "$(dirname "$0")"
target="${CARGO_TARGET_DIR:-target}"
RUSTFLAGS="-C target-feature=+simd128 --remap-path-prefix=$HOME=~" cargo build --release --locked --target wasm32-unknown-unknown
wasm-bindgen --target web --no-typescript --out-dir ../public/djvu "$target/wasm32-unknown-unknown/release/maqros_djvu.wasm"
