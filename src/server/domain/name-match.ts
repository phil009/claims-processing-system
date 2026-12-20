/**
 * Whether two names look like the same person: ignores case, accents, punctuation and word order.
 * Only ever a suggestion to an officer. A matching name is not proof of identity.
 */
export function namesMatch(a: string, b: string): boolean {
  const [x, y] = [words(a), words(b)];
  return x.length > 0 && x.join(" ") === y.join(" ");
}

const words = (name: string) =>
  name
    .normalize("NFD")
    .replace(/[\p{M}'’]/gu, "")
    .toLowerCase()
    .split(/[^\p{L}]+/u)
    .filter(Boolean)
    .sort();
