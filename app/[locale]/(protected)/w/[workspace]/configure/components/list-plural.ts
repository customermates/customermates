import {
  ENGLISH_RULES,
  FRENCH_RULES,
  GERMAN_RULES,
  ITALIAN_RULES,
  pluralByRule,
  SPANISH_RULES,
} from "./list-plural-rules";

function withEnding(word: string, ending: string) {
  return word === word.toUpperCase() && /\p{Lu}{2}/u.test(word) ? `${word}${ending.toUpperCase()}` : `${word}${ending}`;
}

function englishPlural(word: string) {
  const byRule = pluralByRule(word, ENGLISH_RULES);
  if (byRule) return byRule;
  if (/[^su]s$/i.test(word) && !/is$/i.test(word)) return word;
  if (/[^aeiou]y$/i.test(word)) return withEnding(word.slice(0, -1), "ies");
  if (/(s|x|z|ch|sh)$/i.test(word)) return withEnding(word, "es");
  return withEnding(word, "s");
}

function germanPlural(word: string) {
  const byRule = pluralByRule(word, GERMAN_RULES);
  if (byRule) return byRule;
  if (/(en|s)$/i.test(word)) return word;
  if (/(ung|heit|keit|schaft|ion|tät|ei)$/i.test(word)) return withEnding(word, "en");
  if (/(er|el|en|chen|lein)$/i.test(word)) return word;
  if (/e$/i.test(word)) return withEnding(word, "n");
  if (/a$/i.test(word)) return withEnding(word.slice(0, -1), "en");
  if (/[aiouy]$/i.test(word)) return withEnding(word, "s");
  return withEnding(word, "e");
}

function spanishPlural(word: string) {
  const byRule = pluralByRule(word, SPANISH_RULES);
  if (byRule) return byRule;
  if (/z$/i.test(word)) return withEnding(word.slice(0, -1), "ces");
  if (/[aeiouáéó]$/i.test(word)) return withEnding(word, "s");
  if (/s$/i.test(word)) return word;
  return withEnding(word, "es");
}

function frenchPlural(word: string) {
  const byRule = pluralByRule(word, FRENCH_RULES);
  if (byRule) return byRule;
  if (/[sxz]$/i.test(word)) return word;
  if (/(eau|au|eu)$/i.test(word)) return withEnding(word, "x");
  if (/al$/i.test(word)) return withEnding(word.slice(0, -2), "aux");
  return withEnding(word, "s");
}

function italianPlural(word: string) {
  const byRule = pluralByRule(word, ITALIAN_RULES);
  if (byRule) return byRule;
  if (/(ca|ga)$/i.test(word)) return withEnding(word.slice(0, -1), "he");
  if (/a$/i.test(word)) return withEnding(word.slice(0, -1), "e");
  if (/[oe]$/i.test(word)) return withEnding(word.slice(0, -1), "i");
  return word;
}

function portuguesePlural(word: string) {
  if (/s$/i.test(word)) return word;
  if (/^(banner|e?mail|deal|designer|freelancer|influencer|newsletter|partner|voucher)$/i.test(word))
    return withEnding(word, "s");
  if (/(^m|irm|cidad|órg)ão$/i.test(word)) return withEnding(word, "s");
  if (/ão$/i.test(word)) return withEnding(word.slice(0, -2), "ões");
  if (/m$/i.test(word)) return withEnding(word.slice(0, -1), "ns");
  if (/[áâéêíóôú].*[ei]l$/i.test(word)) return withEnding(word.slice(0, -2), "eis");
  if (/el$/i.test(word)) return withEnding(word.slice(0, -2), "éis");
  if (/il$/i.test(word)) return withEnding(word.slice(0, -2), "is");
  if (/ol$/i.test(word)) return withEnding(word.slice(0, -2), "óis");
  if (/[au]l$/i.test(word)) return withEnding(word.slice(0, -1), "is");
  if (/[rz]$/i.test(word)) return withEnding(word, "es");
  return withEnding(word, "s");
}

function polishPlural(word: string) {
  if (/[iyąęóń]$/i.test(word)) return word;
  if (/specjalista$/i.test(word)) return withEnding(word.slice(0, -3), "ści");
  if (/członek$/i.test(word)) return withEnding(word.slice(0, -2), "kowie");
  if (/[kg]a$/i.test(word)) return withEnding(word.slice(0, -1), "i");
  if (/[^aeiouyąęó]ca$/i.test(word)) return withEnding(word.slice(0, -1), "y");
  if (/([jilc]|[csrd]z|ż)a$/i.test(word)) return withEnding(word.slice(0, -1), "e");
  if (/a$/i.test(word)) return withEnding(word.slice(0, -1), "y");
  if (/[eo]$/i.test(word)) return withEnding(word.slice(0, -1), "a");
  if (/ść$/i.test(word)) return withEnding(word.slice(0, -1), "ci");
  if (/(kli|pacj|ag|stud|produc|konkur|kontrah|konsum|prezyd|refer|ofer|abon|rezyd)ent$/i.test(word))
    return withEnding(word.slice(0, -1), "ci");
  if (/(pracow|użytkow|kierow)nik$/i.test(word)) return withEnding(word.slice(0, -1), "cy");
  if (/mieszkaniec$/i.test(word)) return withEnding(word.slice(0, -4), "ńcy");
  if (/(?<!^p)iec$/i.test(word)) return withEnding(word.slice(0, -3), "cy");
  if (/(partner|menedżer|lider|inwestor)$/i.test(word)) return withEnding(word, "zy");
  if (/(?<!^c)zek$|\p{L}[^iz]ek$/iu.test(word)) return withEnding(word.slice(0, -2), "ki");
  if (/ó[łrd]$/i.test(word)) return withEnding(word.slice(0, -2), `o${word.slice(-1)}y`);
  if (/[kg]$/i.test(word)) return withEnding(word, "i");
  if (/([jlcż]|[csr]z)$/i.test(word)) return withEnding(word, "e");
  return withEnding(word, "y");
}

function dutchPlural(word: string) {
  if (/(kans|keur|kleur)$/i.test(word)) return withEnding(word, "en");
  if (/prijs$/i.test(word)) return withEnding(word.slice(0, -1), "zen");
  if (/(adres|budget|map|model|pakket|plan|stel|vak)$/i.test(word)) return withEnding(`${word}${word.slice(-1)}`, "en");
  if (/(en|s)$/i.test(word)) return word;
  if (/heid$/i.test(word)) return withEnding(word.slice(0, -3), "eden");
  if (/(ij|ie)f$/i.test(word)) return withEnding(word.slice(0, -1), "ven");
  if (/ee$/i.test(word)) return withEnding(word, "ën");
  if (/(e|(?<!e)el|er|(?<!e)em|eau|eur)$/i.test(word)) return withEnding(word, "s");
  if (/(account|app|asset|bug|call|chat|club|deal|event|job|lead|mail|meeting|post)$/i.test(word))
    return withEnding(word, "s");
  if (/(restaurant|shop|sprint|station|tag|task|team|ticket|tool)$/i.test(word)) return withEnding(word, "s");
  if (/[aiouy]$/i.test(word)) return withEnding(word, "'s");
  if (/(aa|ee|oo|uu)[^aeiou]$/i.test(word)) return withEnding(`${word.slice(0, -2)}${word.slice(-1)}`, "en");
  return withEnding(word, "en");
}

const pluralizers: Record<string, (word: string) => string> = {
  en: englishPlural,
  de: germanPlural,
  es: spanishPlural,
  fr: frenchPlural,
  it: italianPlural,
  pt: portuguesePlural,
  pl: polishPlural,
  nl: dutchPlural,
};

const singleWordPluralizers = new Set([portuguesePlural, polishPlural]);

export function suggestListPlural(name: string, locale: string) {
  const trimmed = name.trimEnd();
  const match = /^(.*?)(?<![\p{L}\p{N}])(\p{L}+)$/u.exec(trimmed);
  if (!match) return trimmed;
  const pluralize = pluralizers[locale.slice(0, 2).toLowerCase()] ?? englishPlural;
  if (/\s/.test(trimmed) && singleWordPluralizers.has(pluralize)) return trimmed;
  return `${match[1]}${pluralize(match[2])}`;
}
