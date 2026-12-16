/**
 * Which topic a question names, for the mock GM's adjudication. Its narration repeats the topic
 * the adjudication matched; it never reads the question again. Structure only, no adventure
 * vocabulary.
 */

const IGNORED = ['the', 'and', 'about', 'what', 'who'];

function hasWord(text: string, word: string): boolean {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`\\b${escaped}`, 'i').test(text);
}

/** The words of a topic name that a question about it would use. */
export function topicWords(topic: string): string[] {
  return topic
    .toLowerCase()
    .split(/[^a-z']+/)
    .filter((word) => word.length >= 3 && !IGNORED.includes(word));
}

/** The topic the words ask about, if they name exactly one of these (all of its words used). */
export function namedTopic(text: string, topics: readonly string[]): string | undefined {
  const named = topics.filter((topic) => {
    const words = topicWords(topic);
    return words.length > 0 && words.every((word) => hasWord(text, word));
  });
  if (named.length === 0) return undefined;
  const longest = Math.max(...named.map((topic) => topicWords(topic).length));
  const best = [...new Set(named.filter((topic) => topicWords(topic).length === longest))];
  return best.length === 1 ? best[0] : undefined;
}

/**
 * The topic whose authored `about` the words ask about (task #74), when they name none by its
 * topic name: all of the `about` phrase's words used, and only one topic matches best. A live GM
 * judges paraphrase by meaning; this stand-in reads words only.
 */
export function aboutTopic(
  text: string,
  topics: readonly { readonly topic: string; readonly about?: string }[],
): string | undefined {
  const withAbout = topics.filter((topic) => topic.about !== undefined);
  const about = namedTopic(
    text,
    withAbout.map((topic) => topic.about!),
  );
  if (about === undefined) return undefined;
  // Two topics with the same `about` are ambiguous: volunteer neither.
  const matches = withAbout.filter((topic) => topic.about === about);
  return matches.length === 1 ? matches[0]!.topic : undefined;
}
