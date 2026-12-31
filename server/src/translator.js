// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the translation service, chosen in .env. the key stays on the server, the browser never sees it
// DEEPL_KEY           a free or paid DeepL key
// LIBRETRANSLATE_URL  my own LibreTranslate, no key and the text stays on this computer
import { HttpError } from "./HttpError.js";

const { DEEPL_KEY, LIBRETRANSLATE_URL, LIBRETRANSLATE_KEY } = process.env;
// free keys end with ":fx" and have their own address
const DEEPL_URL = process.env.DEEPL_URL || `https://api${DEEPL_KEY?.endsWith(":fx") ? "-free" : ""}.deepl.com`;

export const hasTranslator = Boolean(DEEPL_KEY || LIBRETRANSLATE_URL);

async function post(url, body, headers = {}) {
  let res;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
  } catch (err) {
    console.error("translator:", err.message);
    throw new HttpError(502, "the translation service does not answer");
  }
  const data = await res.json().catch(() => null);
  if (res.ok && data) return data;
  console.error("translator:", res.status, data?.message ?? data?.error);
  if (res.status === 456 || res.status === 429) throw new HttpError(429, "the translation limit is used up, try later");
  throw new HttpError(502, res.status === 400 ? "this language is not supported by the translator" : "the translation service refused the request");
}

// from = "" means "find out yourself". gives { text, lang }, lang = language of the original
export async function translate(text, from, to) {
  if (LIBRETRANSLATE_URL) {
    const data = await post(`${LIBRETRANSLATE_URL.replace(/\/$/, "")}/translate`, {
      q: text, source: from || "auto", target: to, format: "text", ...(LIBRETRANSLATE_KEY && { api_key: LIBRETRANSLATE_KEY }),
    });
    return { text: data.translatedText, lang: from || data.detectedLanguage?.language || "" };
  }
  const body = { text: [text], target_lang: to.toUpperCase(), ...(from && { source_lang: from.toUpperCase() }) };
  const { translations: [first] } = await post(`${DEEPL_URL}/v2/translate`, body, { Authorization: `DeepL-Auth-Key ${DEEPL_KEY}` });
  return { text: first.text, lang: first.detected_source_language.split("-")[0].toLowerCase() };
}
