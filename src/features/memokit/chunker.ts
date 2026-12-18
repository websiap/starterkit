export type DocChunk = { seq: number; heading: string; content: string };

const TARGET_CHARS = 1_000;
const MAX_CHARS = 1_200;

export function chunkDocument(markdown: string): DocChunk[] {
  const sections: { heading: string; body: string[] }[] = [];
  let heading = '';
  let body: string[] = [];

  const flushSection = () => {
    const text = body.join('\n\n').trim();
    if (text) sections.push({ heading, body: splitText(text) });
    body = [];
  };

  for (const line of markdown.split(/\r?\n/)) {
    const match = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (match) {
      flushSection();
      heading = match[2].trim();
    } else if (!line.trim()) {
      if (body.length && body[body.length - 1] !== '') body.push('');
    } else {
      body.push(line);
    }
  }
  flushSection();

  const chunks: DocChunk[] = [];
  for (const section of sections) {
    let current = '';
    const flush = () => {
      if (!current) return;
      chunks.push({ seq: chunks.length, heading: section.heading, content: current });
      current = '';
    };
    for (const paragraph of section.body) {
      if (!current) current = paragraph;
      else if (current.length + paragraph.length + 2 <= TARGET_CHARS) current += `\n\n${paragraph}`;
      else {
        flush();
        current = paragraph;
      }
      if (current.length >= MAX_CHARS) flush();
    }
    flush();
  }
  return chunks;
}

function splitText(text: string): string[] {
  const paragraphs = text.split(/\n\s*\n/).map((part) => part.trim()).filter(Boolean);
  const result: string[] = [];
  for (const paragraph of paragraphs) {
    if (paragraph.length <= MAX_CHARS) {
      result.push(paragraph);
      continue;
    }
    let rest = paragraph;
    while (rest.length > MAX_CHARS) {
      let end = rest.lastIndexOf(' ', MAX_CHARS);
      if (end < TARGET_CHARS) end = MAX_CHARS;
      result.push(rest.slice(0, end).trim());
      rest = rest.slice(end).trim();
    }
    if (rest) result.push(rest);
  }
  return result;
}

export function extractDocSlugs(content: string): string[] {
  return [...new Set(Array.from(content.matchAll(/\[\[([a-z0-9-]+)\]\]/g), (match) => match[1]))];
}
