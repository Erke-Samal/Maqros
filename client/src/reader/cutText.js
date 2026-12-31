// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// translators have a limit for one text, so a long paragraph is given in parts that end with a sentence
const LONGEST = 1500;

// gives the lines of the text, every line = its parts
export function cutText(text, longest = LONGEST) {
  return text.replaceAll('\u00AD', '').split('\n').map((line) => line.replace(/\s+/g, ' ').trim()).filter(Boolean).map((line) => {
    if (line.length <= longest) return [line];
    const parts = [''];
    const sentences = [...new Intl.Segmenter(undefined, { granularity: 'sentence' }).segment(line)].map((one) => one.segment);
    for (const sentence of sentences.flatMap((one) => (one.length > longest ? one.match(new RegExp(`.{1,${longest}}(?:\\s|$)|\\S{1,${longest}}`, 'gu')) : [one]))) {
      if (parts.at(-1) && parts.at(-1).length + sentence.length > longest) parts.push('');
      parts[parts.length - 1] += sentence;
    }
    return parts.map((part) => part.trim());
  });
}
