import React from "react";

export function CharacterOriginalName({ name, as: Element = "span", className }: {
  name?: string | null;
  as?: "span" | "p" | "dd";
  className?: string;
}) {
  if (!name?.trim()) return null;
  // The catalogue primarily stores Japanese originals, including kanji-only names.
  const lang = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(name) ? "ja" : undefined;
  return <Element className={className} lang={lang}>{name}</Element>;
}
