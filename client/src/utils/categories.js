// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// every shop and every program has its own names for genres. here they become a few categories that a reader can choose.
// first the codes of fb2, then words of the genres in English, Russian and Kazakh. the first category that fits is taken
const RULES = [
  { key: 'fantasy', label: 'Fantasy', code: /^(sf_fantasy|fantasy|sf_mystic|sf_horror|russian_fantasy|popadan)/, words: 'fantasy|фэнтези|фентези|horror|ужас|қорқын|paranormal|мистик' },
  { key: 'sf', label: 'Science fiction', code: /^sf(_|$)/, words: 'science fiction|sci-fi|фантастик|cyberpunk|киберпанк|dystopia|антиутопи|қиял' },
  { key: 'detective', label: 'Detectives and thrillers', code: /^(det_|detective|thriller)/, words: 'detective|детектив|thriller|триллер|crime|mystery|mysteries|криминал|шытырман' },
  { key: 'children', label: 'For children', code: /^child(_|ren)/, words: "juvenile|children|детск|для детей|сказк|fairy tale|балалар|ертег" },
  { key: 'comics', label: 'Comics', code: /^comics?$/, words: 'comic|комикс|manga|манга|graphic novel' },
  { key: 'poetry', label: 'Poetry and drama', code: /^(poetry|dramaturgy|drama$|lyrics|in_verse)/, words: 'poetry|poems|поэзи|стих|drama|драматург|пьес|өлең|поэзия|жыр' },
  { key: 'programming', label: 'Computers and programming', code: /^(comp_|computers|sci_computers)/, words: 'computer|программир|программалау|programming|software|algorithm|алгоритм|информатик|database|базы данных|machine learning|машинное обучение|neural network|нейронн|operating system|операционн|javascript|python|java|linux|rust|c\\+\\+|web development|networking|cybersecurity|деректер' },
  { key: 'math', label: 'Mathematics', code: /^sci_math/, words: 'math|mathematic|матем|calculus|algebra|алгебр|geometry|геометри|statistics|статистик|probability|вероятност|ықтималд|differential equation|дифференциал|topology|топологи' },
  { key: 'physics', label: 'Physics and astronomy', code: /^sci_(phys|cosmos)/, words: 'physics|физик|mechanics|механик|astronom|астроном|quantum|квантов|thermodynamic|термодинам|cosmology|космолог|electrodynamic' },
  { key: 'biology', label: 'Biology, chemistry and medicine', code: /^(sci_(biology|chem|medicine|biophys|biochem|zoo|botany|ecology|orgchem|anachem)|home_health)/, words: 'biolog|биолог|chemist|chemical|biochemi|хими|medicine|medical|медицин|anatomy|анатоми|genetic|генети|денсаулық' },
  { key: 'engineering', label: 'Engineering', code: /^(sci_(tech|transport|build|metal|radio)|architecture_book|auto_regulations)/, words: 'engineering|инженер|техник|technology|electronics|электроник|robot|robotics|робот|architecture|архитектур|construction|строительств' },
  { key: 'psychology', label: 'Psychology and self-help', code: /^(sci_psychology|psy_|home_sex)/, words: 'psycholog|психолог|self-help|саморазвит|personal development|personal growth|motivat|мотивац' },
  { key: 'philosophy', label: 'Philosophy and religion', code: /^(sci_philosophy|sci_religion|religion|antique_east)/, words: 'philosoph|философ|православ|religio|религи|islam|ислам|christian|христиан|buddhis|буддизм|bible|библи|quran|коран|құран|ethics|этика|дін' },
  { key: 'business', label: 'Business and economics', code: /^(sci_business|sci_economy|economics|banking|management|marketing|stock|accounting|org_behavior|personal_finance|small_business|job_hunting|popular_business|real_estate|trade|paper_work|industries|global_economy)/, words: 'business|бизнес|econom|эконом|finance|финанс|management|менеджмент|marketing|маркетинг|investing|investment|investor|инвест|кәсіпкер|қаржы' },
  { key: 'biography', label: 'Biographies and memoirs', code: /^nonf_biography/, words: 'biograph|биограф|memoir|мемуар|өмірбаян|воспоминан|естелік' },
  { key: 'history', label: 'History', code: /^(sci_history|military_history|sci_archeology|military)/, words: 'history|histories|истори[яи]|тарих|archaeolog|археолог|civilization|цивилизац|world war' },
  { key: 'languages', label: 'Languages', code: /^(sci_linguistic|foreign_language|ref_dict)/, words: 'linguistic|лингвист|языкознан|language arts|language study|foreign language|grammar|грамматик|иностранн\\S* язык|тіл білімі|dictionar|словар|сөздік|vocabulary|ielts|toefl' },
  { key: 'art', label: 'Art, music and design', code: /^(design|visual_arts|cine|music|theatre|art_|nonf_criticism|painting)/, words: 'art|arts|искусств|music|музык|design|дизайн|photography|фотограф|painting|живопис|cinema|кино|өнер' },
  { key: 'home', label: 'Home, food and hobbies', code: /^(home_|cooking|sport)/, words: 'cook|cooking|recipe|кулинар|рецепт|garden|садовод|crafts|рукодел|hobby|hobbies|хобби|sport|sports|спорт|health|здоровь|тағам' },
  { key: 'romance', label: 'Romance', code: /^love_/, words: 'romance|love stor|любовн|о любви|махаббат' },
  { key: 'adventure', label: 'Adventure and travel', code: /^(adv_|adventure)/, words: 'adventure|приключен|travel|путешеств|саяхат|sea stories|western' },
  { key: 'humor', label: 'Humour', code: /^humor/, words: 'humor|humour|юмор|satire|сатир|сықақ' },
  { key: 'society', label: 'Society, politics and law', code: /^(sci_(politics|juris|social|culture|pedagogy|state)|nonf_publicism|publicism)/, words: 'politic|политик|law|право|юридич|sociolog|социолог|social science|culture|культур|education|педагогик|образован|саясат|құқық|қоғам|білім беру' },
  { key: 'science', label: 'Science', code: /^(sci|science)/, words: 'science|наук|ғылым|scientific|geograph|географи|geolog|геолог' },
  { key: 'prose', label: 'Prose and classics', code: /^(prose|literature|antique|folk|epistolary|foreign|gothic|great_story|short_story|story|roman|essay|narrative|novel)/, words: 'fiction|novel|novels|проза|роман|романы|classic|классик|short stor|рассказ|повест|literature|литератур|әдебиет|әңгіме|epic|эпос' },
];
// a short English word must be the whole word: "art" is not in "article". other words are only their beginnings
const isWhole = (word) => word.length <= 5 && /^[ -~]+$/.test(word);
const WORDS = RULES.map(({ key, words }) => [key, new RegExp(
  words.split('|').map((word) => `(?<!\\p{L})${word}${isWhole(word) ? '(?!\\p{L})' : ''}`).join('|'), 'iu',
)]);
// a title tells only what a textbook is about, "The History of Mr Polly" is a novel
const BY_TITLE = new Set(['programming', 'math', 'physics', 'biology', 'engineering', 'psychology', 'philosophy', 'business', 'languages']);

export const CATEGORIES = Object.fromEntries(RULES.map(({ key, label }) => [key, label]));

function categoryOf(genre) {
  const code = genre.trim().toLowerCase();
  return (/^[a-z]+(_[a-z]+)*$/.test(code) && RULES.find((rule) => rule.code.test(code))?.key) || WORDS.find(([, words]) => words.test(genre))?.[0];
}

export const categoryOfTitle = (title) => WORDS.find(([key, words]) => BY_TITLE.has(key) && words.test(title))?.[0];

// "prose" says less than the other categories, so it is the last one
const known = new WeakMap();
export function categoriesOf(book) {
  let found = known.get(book);
  if (!found) {
    found = [...new Set((book.genres ?? []).map(categoryOf).filter(Boolean))];
    if (found.length > 1) found.sort((a, b) => (a === 'prose') - (b === 'prose'));
    if (!found.length) found = [categoryOfTitle(book.title)].filter(Boolean);
    known.set(book, found);
  }
  return found;
}

// the languages a reader can choose for a book
export const LANGUAGE_CODES = ['kk', 'ru', 'en', 'ar', 'az', 'be', 'cs', 'de', 'el', 'es', 'fa', 'fr', 'he', 'hi', 'it', 'ja', 'ko', 'ky', 'la', 'nl', 'pl', 'pt', 'sv', 'tr', 'tt', 'uk', 'uz', 'zh'];

// calibre writes "rus", a file "ru-RU", and all of it is "ru"
export function languageCode(tag) {
  if (!tag) return '';
  try {
    return new Intl.Locale(tag.replaceAll('_', '-')).language;
  } catch {
    return '';
  }
}

export function languageName(code, locale) {
  try {
    const name = new Intl.DisplayNames([locale], { type: 'language' }).of(code);
    return name[0].toLocaleUpperCase(locale) + name.slice(1);
  } catch {
    return code;
  }
}

const textOf = (value) => {
  const first = [value].flat()[0];
  const text = typeof first === 'object' && first ? first.name ?? Object.values(first)[0] : first;
  return typeof text === 'object' && text ? String(Object.values(text)[0] ?? '') : String(text ?? '');
};

// what foliate-js found in the file, in the form of our library
export function detailsFromFile(metadata = {}) {
  const year = textOf(metadata.published).match(/(?<!\d)(1[0-9]|20)\d\d(?!\d)/)?.[0];
  const genres = [metadata.subject].flat().flatMap((subject) => textOf(subject).split(/[;,]\s*/)).map((genre) => genre.trim());
  const publisher = textOf(metadata.publisher).trim();
  const about = textOf(metadata.description).trim();
  return {
    language: languageCode(textOf(metadata.language)) || null,
    year: year ? Number(year) : null,
    publisher: publisher || null,
    about: about || null,
    genres: genres.filter(Boolean),
  };
}
