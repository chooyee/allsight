/**
 * Simple YAML frontmatter serializer/deserializer.
 * No external dependencies — handles flat key-value pairs.
 */

/** Parse a markdown string with YAML frontmatter into { meta, body }. */
export function parseFrontmatter(content) {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
  if (!match) return { meta: {}, body: content };

  const meta = {};
  for (const line of match[1].split("\n")) {
    const idx = line.indexOf(":");
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim();
    let val = line.slice(idx + 1).trim();
    // Attempt numeric coercion
    if (/^-?\d+(\.\d+)?$/.test(val)) val = Number(val);
    meta[key] = val;
  }
  return { meta, body: match[2] };
}

/** Serialize a { meta, body } object into a markdown string with YAML frontmatter. */
export function serializeFrontmatter(meta, body) {
  const yamlLines = Object.entries(meta).map(
    ([k, v]) => `${k}: ${v}`
  );
  return `---\n${yamlLines.join("\n")}\n---\n\n${body}`;
}
