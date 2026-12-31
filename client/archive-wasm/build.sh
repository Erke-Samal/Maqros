#!/bin/sh
# SPDX-License-Identifier: AGPL-3.0-or-later
# Additional terms under section 7: see NOTICE
# makes ../public/archive/libarchive.js and .wasm. needs cmake and emscripten 7.0.5 (emcc in PATH)
# the sources are downloaded to $WORK. a new version: change it here with its sum, then in scripts/bundled.json
set -e
here="$(cd "$(dirname "$0")" && pwd)"
WORK="${WORK:-$HOME/.cache/maqros-libarchive}"
mkdir -p "$WORK"
cd "$WORK"

get() { # name, sum, address
  [ -f "$1.tar.gz" ] || curl -sSfL -o "$1.tar.gz" "$3"
  echo "$2  $1.tar.gz" | sha256sum -c --quiet
  [ -d "$1" ] || tar xzf "$1.tar.gz"
}
get zlib-1.4 02dd159783677a749c04adbdd02b55b8a2bcc7e054f51b76b549199a916ad584 https://github.com/madler/zlib/releases/download/v1.4/zlib-1.4.tar.gz
get bzip2-1.0.8 ab5a03176ee106d3f0fa90e381da478ddae405918153cca248e682cd0c4a2269 https://sourceware.org/pub/bzip2/bzip2-1.0.8.tar.gz
get xz-5.8.5 7393bd41ebac79c9817547f27b599a55db5574978f5902453f5a9e6665fec789 https://github.com/tukaani-project/xz/releases/download/v5.8.5/xz-5.8.5.tar.gz
get libarchive-3.8.12 6f7a14d9988277aa115ef9b6c83a4aaae8e0ff0aa5861ed1e743dbd81f4d7454 https://github.com/libarchive/libarchive/releases/download/v3.8.12/libarchive-3.8.12.tar.gz

out="$WORK/out"
# the paths of this computer must not stay in the files
export CFLAGS="-O3 -ffile-prefix-map=$WORK=."
build() { # name, options
  name="$1"; shift
  emcmake cmake -S "$name" -B "build-$name" -DCMAKE_BUILD_TYPE=Release -DCMAKE_INSTALL_PREFIX="$out" -DCMAKE_FIND_ROOT_PATH="$out" \
    -DBUILD_SHARED_LIBS=OFF "$@" > "build-$name.log" 2>&1
  cmake --build "build-$name" -j4 --target install >> "build-$name.log" 2>&1
}
mkdir -p "$out/lib" "$out/include"
(cd bzip2-1.0.8 && for file in blocksort huffman crctable randtable compress decompress bzlib; do emcc $CFLAGS -c "$file.c" -o "$file.o"; done
  emar rcs "$out/lib/libbz2.a" ./*.o && cp bzlib.h "$out/include")
build zlib-1.4 -DZLIB_BUILD_SHARED=OFF -DZLIB_BUILD_TESTING=OFF
build xz-5.8.5 -DXZ_THREADS=no -DXZ_NLS=OFF
build libarchive-3.8.12 -DENABLE_TEST=OFF -DENABLE_TAR=OFF -DENABLE_CPIO=OFF -DENABLE_CAT=OFF -DENABLE_UNZIP=OFF -DENABLE_WERROR=OFF \
  -DENABLE_OPENSSL=OFF -DENABLE_MBEDTLS=OFF -DENABLE_NETTLE=OFF -DENABLE_LIBXML2=OFF -DENABLE_EXPAT=OFF -DENABLE_LZ4=OFF -DENABLE_ZSTD=OFF \
  -DENABLE_LIBB2=OFF -DENABLE_ACL=OFF -DENABLE_XATTR=OFF \
  -DZLIB_LIBRARY="$(ls "$out"/lib/libz*.a | head -1)" -DZLIB_INCLUDE_DIR="$out/include" \
  -DBZIP2_LIBRARIES="$out/lib/libbz2.a" -DBZIP2_INCLUDE_DIR="$out/include" \
  -DLIBLZMA_LIBRARY="$out/lib/liblzma.a" -DLIBLZMA_INCLUDE_DIR="$out/include"

emcc $CFLAGS "$here/reader.c" -I"$out/include" "$out/lib/libarchive.a" "$out"/lib/libz*.a "$out/lib/libbz2.a" "$out/lib/liblzma.a" \
  -o "$WORK/libarchive.js" -sMODULARIZE -sEXPORT_ES6 -sEXPORT_NAME=libarchive -sENVIRONMENT=worker -sFILESYSTEM=0 -sDYNAMIC_EXECUTION=0 \
  -sALLOW_MEMORY_GROWTH -sABORTING_MALLOC=0 -sSTACK_SIZE=1MB -sEXPORTED_RUNTIME_METHODS=cwrap,HEAPU8 -sEXPORTED_FUNCTIONS=_malloc,_free \
  -sINCOMING_MODULE_JS_API=wasmBinary,print,printErr
cp "$WORK/libarchive.js" "$WORK/libarchive.wasm" "$here/../public/archive/"
