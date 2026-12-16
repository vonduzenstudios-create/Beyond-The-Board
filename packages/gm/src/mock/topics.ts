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
 * topic name: all of the `about` phrase's words used, and only one topic matches best. Two or more
 * topics matching equally well (the same phrase, or phrases as long) are `ambiguous`, which is not
 * the same as no match: the NPC asks which is meant and volunteers nothing. A live GM judges
 * paraphrase by meaning; this stand-in reads words only.
 */
export function aboutTopic(
  text: string,
  topics: readonly { readonly topic: string; readonly about?: string }[],
): { readonly topic: string } | 'ambiguous' | undefined {
  const matched = topics.filter((topic) => {
    if (topic.about === undefined) return false;
    const words = topicWords(topic.about);
    return words.length > 0 && words.every((word) => hasWord(text, word));
  });
  if (matched.length === 0) return undefined;
  const length = (topic: { readonly about?: string }) => topicWords(topic.about!).length;
  const longest = Math.max(...matched.map(length));
  const best = matched.filter((topic) => length(topic) === longest);
  return best.length === 1 ? { topic: best[0]!.topic } : 'ambiguous';
}
