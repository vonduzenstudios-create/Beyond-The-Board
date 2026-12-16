/**
 * Which topic a question names, for the mock GM: the same reading when it decides an NPC tells
 * something (adjudication) and when it repeats what was told (narration). Structure only, no
 * adventure vocabulary.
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
