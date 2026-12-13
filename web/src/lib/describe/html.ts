// Small HTML builders for the description lists.

import { Loc } from '../localisation';

export const escape = (text: unknown) => Loc.escape(text);

/** Highlighted names and values */
export const yellow = (text: unknown) => `<span class="y">${text}</span>`;
/** Good numbers */
export const green = (text: unknown) => `<span class="g">${text}</span>`;
/** Bad numbers */
export const red = (text: unknown) => `<span class="r">${text}</span>`;
/** Script names shown as they are (flags, variables) */
export const code = (text: unknown) => `<code>${escape(text)}</code>`;

export function li(html: string, children?: string, cls?: string) {
  return `<li${cls ? ` class="${cls}"` : ''}>${html}${children || ''}</li>`;
}

/** A list of the given items, or '' when there are none */
export function ul(items: (string | null | undefined)[], cls?: string) {
  const html = items.filter(Boolean).join('');
  return html ? `<ul${cls ? ` class="${cls}"` : ''}>${html}</ul>` : '';
}

/** Upper-case the first visible letter of an HTML fragment ("[Root.Monarch.GetName] is…" -> "Our ruler is…") */
export const capFirst = (html: unknown) => String(html).replace(/^((?:<[^>]*>|\s)*)([a-z])/, (match, prefix: string, letter: string) => prefix + letter.toUpperCase());

/** The article for a word or HTML fragment: "an" before a vowel */
export const an = (word: unknown) => /^[aeiou]/i.test(String(word).replace(/<[^>]+>/g, '')) ? 'an' : 'a';
