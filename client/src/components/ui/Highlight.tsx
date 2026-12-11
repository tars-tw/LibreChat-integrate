/** Escapes the characters that would otherwise make the query a pattern. */
const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Splits text around the search term.
 *
 * Returns plain segments rather than HTML so untrusted user or document text never reaches
 * `dangerouslySetInnerHTML`.
 */
export const highlightParts = (text: string, query: string): { text: string; match: boolean }[] => {
  const needle = query.trim();
  if (needle === '') {
    return [{ text, match: false }];
  }
  return text
    .split(new RegExp(`(${escapeRegExp(needle)})`, 'gi'))
    .filter((part) => part !== '')
    .map((part) => ({ text: part, match: part.toLowerCase() === needle.toLowerCase() }));
};

/** Marks case-insensitive search matches inside surrounding text using React nodes. */
export default function Highlight({ text, query }: { text: string; query: string }) {
  return (
    <>
      {highlightParts(text, query).map((part, index) =>
        part.match ? (
          <mark
            key={`${index}-${part.text}`}
            className="bg-accent-primary/20 rounded-sm text-inherit"
          >
            {part.text}
          </mark>
        ) : (
          <span key={`${index}-${part.text}`}>{part.text}</span>
        ),
      )}
    </>
  );
}
