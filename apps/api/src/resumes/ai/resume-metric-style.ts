// Limit automatic formatting to unambiguous English count phrases. The model
// handles other languages, complex quantities and explicit stylistic requests.
const smallCounts =
  "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(
    " ",
  );
const measuredCount = new RegExp(
  `\\b(${smallCounts.join("|")})(?= (?:small[ \\p{Pd}]business |business |daily |active |new )?(?:clients?|customers?|users?|projects?|teams?|years?|months?|weeks?|days?|hours?|minutes?|seconds?|tests?|releases?)\\b)`,
  "giu",
);
export function formatResumeCounts(text: string) {
  return text.replace(
    measuredCount,
    (word: string, _count: string, offset: number) => {
      const prefix = text.slice(0, offset);
      // Do not convert a fragment of "twenty-four", "one hundred and four",
      // "point four" or a range ending in a written count.
      if (
        /[\p{L}\p{N}][\p{Pd}./]$|\b(?:point|hundred|thousand|million|billion|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?: and)?\s+$/iu.test(
          prefix,
        )
      )
        return word;
      return String(smallCounts.indexOf(word.toLowerCase()));
    },
  );
}
