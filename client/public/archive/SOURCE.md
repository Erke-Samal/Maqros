`libarchive.js` and `libarchive.wasm` are built from `client/archive-wasm` with its `build.sh`, don't edit them.
Inside is [libarchive](https://github.com/libarchive/libarchive) 3.8.12, BSD (`LICENSE-libarchive`), with [zlib](https://github.com/madler/zlib) 1.4
(`LICENSE-zlib`), [bzip2](https://sourceware.org/bzip2/) 1.0.8 (`LICENSE-bzip2`) and liblzma of [XZ Utils](https://github.com/tukaani-project/xz) 5.8.5
(0BSD, `LICENSE-xz`), and my small wrapper. The script around it is made by [Emscripten](https://github.com/emscripten-core/emscripten) 7.0.5, MIT.
It opens only rar, 7z, tar and zip. It has no code of UnRAR. Old solid RAR 4 archives and archives with a password can't be opened by it.
`worker.js` is mine.
