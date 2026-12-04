import { bn } from "./bn";
import { en, type Dict } from "./en";

export type Lang = "bn" | "en";
export const LANG_COOKIE = "lang";
export const DEFAULT_LANG: Lang = "bn";

export const dictionaries: Record<Lang, Dict> = { bn, en };

export function getDict(lang: Lang): Dict {
  return dictionaries[lang] ?? dictionaries[DEFAULT_LANG];
}

export function parseLang(v: string | undefined | null): Lang {
  return v === "en" ? "en" : "bn";
}

export type { Dict };
