// Isa's notes come from a plain form field: line breaks, "* " bullets, bullets run
// together on one line ("*Oat milk tasted fire *The matcha was..."), and *emphasis*

function parseBlocks(text) {
  const blocks = [];
  const addItems = (items) => {
    const last = blocks[blocks.length - 1];
    if (last?.type === 'list') last.items.push(...items);
    else blocks.push({ type: 'list', items });
  };

  text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .forEach((line) => {
      const bullet = line.match(/^[*\-•]\s+(.*)/);
      if (bullet) addItems([bullet[1]]);
      else if (/^\*[^\s*].*\s\*[^\s*]/.test(line)) addItems(line.slice(1).split(/\s\*(?=[^\s*])/));
      else blocks.push({ type: 'paragraph', text: line });
    });
  return blocks;
}

function Inline({ text, mentions, renderMention }) {
  return text.split(/(\*[^\s*](?:[^*]*[^\s*])?\*)/).map((part, index) =>
    index % 2 ? (
      <em key={index}>{part.slice(1, -1)}</em>
    ) : (
      <Mentions key={index} text={part} mentions={mentions} renderMention={renderMention} />
    )
  );
}

// Other reviewed places Isa names in her notes (see findMentions in lib/links.js)
function Mentions({ text, mentions, renderMention }) {
  const mention = mentions.find((each) => text.includes(each.text));
  if (!mention) return text;
  const start = text.indexOf(mention.text);
  const rest = mentions.filter((each) => each !== mention);
  return (
    <>
      <Mentions text={text.slice(0, start)} mentions={rest} renderMention={renderMention} />
      {renderMention(mention)}
      <Mentions text={text.slice(start + mention.text.length)} mentions={rest} renderMention={renderMention} />
    </>
  );
}

export default function Notes({ text, mentions = [], renderMention }) {
  const inline = { mentions, renderMention };
  return (
    <div className="notes">
      {parseBlocks(text).map((block, index) =>
        block.type === 'list' ? (
          <ul key={index}>
            {block.items.map((item, itemIndex) => (
              <li key={itemIndex}>
                <Inline text={item.trim()} {...inline} />
              </li>
            ))}
          </ul>
        ) : (
          <p key={index}>
            <Inline text={block.text} {...inline} />
          </p>
        )
      )}
    </div>
  );
}
