// What Isa orders and how she describes it, worked out from what she typed. Nothing in the sheet is
// categorized, so this only counts what the words say outright

// "Iced Matcha Latte (oat milk)" and "Iced matcha latte with oat milk" are the same drink. One review can
// have several, split by "/" or numbered
export function drinksIn(ordered) {
  return (ordered || '')
    .replace(/\([^)]*\)/g, ' ')
    .split(/\/|(?:^|\s)\d+\.\s/)
    .map((drink) =>
      drink
        .replace(/\s+with oat ?milk\b/i, '')
        .replace(/\s+/g, ' ')
        .trim()
    )
    .filter(Boolean);
}

const PARTS = {
  cloud: /\bcloud\b|cold foam|einspanner/i,
  iced: /\biced\b|cold brew/i,
  oat: /\boat ?milk\b|\boat\b/i,
  strawberry: /strawb/i,
};

// The drink she orders most, how often each part of a drink comes up, and everything off the usual
export function summarizeOrders(matchas) {
  const ordered = matchas.filter(({ ordered: text }) => drinksIn(text).length);
  const counts = new Map();
  ordered.forEach(({ ordered: text }) =>
    new Set(drinksIn(text).map((drink) => drink.toLowerCase())).forEach((drink) => counts.set(drink, (counts.get(drink) || 0) + 1))
  );
  const [usual, times] = [...counts].sort((a, b) => b[1] - a[1])[0] || [];
  const hasUsual = times >= 3;
  return {
    usual: hasUsual ? usual : null,
    times: hasUsual ? times : 0,
    of: ordered.length,
    parts: Object.fromEntries(
      Object.entries(PARTS).map(([part, pattern]) => [part, ordered.filter(({ ordered: text }) => pattern.test(text)).length])
    ),
    others: ordered
      .filter(({ ordered: text }) => !hasUsual || !drinksIn(text).some((drink) => drink.toLowerCase() === usual))
      .map((matcha) => ({ ...matcha, drink: drinksIn(matcha.ordered)[0] })),
  };
}

// The words people use for matcha, and the forms she writes them in
const TASTES = {
  sweet: /\bsweet(ness|er)?\b/i,
  subtle: /\bsubtle\b/i,
  creamy: /\bcream(y|iness)\b/i,
  milky: /\bmilky\b/i,
  smooth: /\bsmooth(er|ness)?\b/i,
  thick: /\bthick(er|ness)?\b|\bthicc/i,
  thin: /\bthin(ner)?\b/i,
  light: /\blight(er)?\b/i,
  strong: /\bstrong(er)?\b/i,
  bitter: /\bbitter(ness)?\b/i,
  grassy: /\bgrass(y|iness)?\b/i,
  earthy: /\bearth(y|iness)\b/i,
  nutty: /\bnutt(y|iness)\b/i,
  floral: /\bfloral\b/i,
  vibrant: /\bvibrant\b/i,
  astringent: /\bastringen(t|cy)\b/i,
  refreshing: /\brefreshing\b/i,
  ceremonial: /\bceremonial\b/i,
  rich: /\brich(er|ness)?\b/i,
  mild: /\bmild\b/i,
  watery: /\bwater(y|ed)\b/i,
};

// Most used first, counted once per review, with the sentence each review used it in. The ones that read well
// on their own come first
export function tastingWords(matchas, most = 9) {
  return Object.entries(TASTES)
    .map(([word, pattern]) => {
      const said = matchas
        .filter(({ notes }) => pattern.test(notes || ''))
        .map((matcha) => ({ matcha, ...sentenceWith(matcha.notes, pattern) }))
        .sort((a, b) => Number(b.short) - Number(a.short));
      return { word, count: said.length, said };
    })
    .filter(({ count }) => count > 1)
    .sort((a, b) => b.count - a.count)
    .slice(0, most);
}

// Her notes a sentence at a time. She uses asterisks both for *emphasis* and to start each point of a list,
// where nothing else ends the one before it
export function sentencesIn(notes) {
  return (notes || '')
    .replace(/\*([^\s*](?:[^*\n]*[^\s*])?)\*/g, '$1')
    .split(/[*\n]/)
    .flatMap((point) => point.match(/.+?(?:[.!?]+(?=\s|$)|$)/g) || [])
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

// Exactly as she wrote it, split around the word
function sentenceWith(notes, pattern) {
  const sentence = sentencesIn(notes).find((each) => pattern.test(each)) || notes;
  const { index, 0: match } = sentence.match(pattern);
  return {
    before: sentence.slice(0, index),
    match,
    after: sentence.slice(index + match.length),
    short: sentence.length > 24 && sentence.length < 130,
  };
}
