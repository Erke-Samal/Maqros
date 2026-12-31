// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the little that ../public/archive/worker.js needs from libarchive: only reading, and only what comics come in
#include <archive.h>
#include <archive_entry.h>
#include <emscripten.h>
#include <locale.h>
#include <stdlib.h>
#include <sys/stat.h>

EMSCRIPTEN_KEEPALIVE struct archive *reader_open(const void *bytes, size_t size) {
  setlocale(LC_ALL, "en_US.UTF-8");
  struct archive *a = archive_read_new();
  if (!a) return NULL;
  archive_read_support_filter_gzip(a);
  archive_read_support_filter_bzip2(a);
  archive_read_support_filter_xz(a);
  archive_read_support_format_rar(a);
  archive_read_support_format_rar5(a);
  archive_read_support_format_7zip(a);
  archive_read_support_format_tar(a);
  archive_read_support_format_zip(a);
  archive_read_open_memory(a, bytes, size); // an error is seen at the first entry
  return a;
}

EMSCRIPTEN_KEEPALIVE void reader_close(struct archive *a) { archive_read_free(a); }

EMSCRIPTEN_KEEPALIVE const char *reader_error(struct archive *a) { return archive_error_string(a); }

// NULL = the end or an error. a warning is not an error: the entry can still be read
EMSCRIPTEN_KEEPALIVE struct archive_entry *reader_next(struct archive *a) {
  struct archive_entry *entry;
  int result = archive_read_next_header(a, &entry);
  return result == ARCHIVE_OK || result == ARCHIVE_WARN ? entry : NULL;
}

EMSCRIPTEN_KEEPALIVE const char *entry_name(struct archive_entry *entry) {
  const char *name = archive_entry_pathname_utf8(entry);
  return name ? name : archive_entry_pathname(entry);
}

// double: a 64-bit number would come to JS as a BigInt
EMSCRIPTEN_KEEPALIVE double entry_size(struct archive_entry *entry) { return (double)archive_entry_size(entry); }

EMSCRIPTEN_KEEPALIVE int entry_is_file(struct archive_entry *entry) {
  int type = archive_entry_filetype(entry);
  return type == S_IFREG || type == 0; // 0 = the program that made the archive did not say what it is
}

EMSCRIPTEN_KEEPALIVE int entry_is_locked(struct archive_entry *entry) { return archive_entry_is_encrypted(entry); }

// the size comes from the file, so it can be a lie: too big = NULL, and what was not read stays zero
EMSCRIPTEN_KEEPALIVE void *reader_read(struct archive *a, double size) {
  if (!(size >= 0 && size <= 0x7fffffff)) return NULL;
  void *data = calloc(1, size > 0 ? (size_t)size : 1);
  if (data && archive_read_data(a, data, (size_t)size) < 0) {
    free(data);
    return NULL;
  }
  return data;
}
