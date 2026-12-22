/*
 * Which young repos Spool puts in front of people. The query keeps them small, the rule keeps adult apps out.
 * No imports, so scripts/check-sources.mjs can read it too.
 */

/** Past this a project isn't "still small". */
export const SMALL = 3000;

export const youngRepos = (qualifier: string, since: string) => `${qualifier} created:>${since} stars:26..${SMALL - 1} archived:false`;

// Tools that find or block adult content say so right beside the word. Their phrases are taken out first, but not "unfiltered".
const NAMES = "nsfw|porn(?:ography)?|adult[- ]content|色情|成人内容";
const GUARDS = new RegExp(
  `(?<!un-?)(?:detect|filter|block|classif|moderat|remov|flag|anti|prevent)\\w*[- ](?:[\\w,]+[- ]){0,6}(?:${NAMES})|(?:${NAMES})[- ]?(?:\\w+[- ])?(?:detect|filter|block|classif|moderat|remov|flag|safe|scan|check)\\w*|(?:no|non|not)[- ](?:${NAMES})`,
  "giu",
);
// Only words with one meaning. "18+", "sex", "adult" and "xxx" alone also mean Node 18+, a data column and a placeholder.
const ADULT = /(?<![a-z])(?:futanari|(?<!stock[- ])porn(?:hub|ography)?|nsfw|rule ?34|doujin(?:shi)?|onlyfans|nudify|adult[- ](?:content|videos?|games?|sites?|films?))(?![a-z])|hentai(?!gana)|色情|成人(?:内容|视频|影片|游戏)|里番/iu;

export function isAdult(r: { full: string; description: string; topics: string[] }) {
  const text = [r.full, r.description, ...r.topics].join(" \n ").replace(/[_/]/g, " ");
  return ADULT.test(text.replace(GUARDS, " "));
}
