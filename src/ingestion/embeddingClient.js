import crypto from "crypto";
import { EMBEDDING } from "../utils/config.js";

let openaiClient = null;

/** Lazily initialize OpenAI client if API key is available. */
async function getOpenAI() {
  if (openaiClient) return openaiClient;
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey || apiKey === "sk-your-key-here") return null;

  const { default: OpenAI } = await import("openai");
  openaiClient = new OpenAI({ apiKey });
  return openaiClient;
}

/**
 * Deterministic hash-based stub embedding.
 * Produces a fixed-length float vector from text for testing without an API key.
 */
function stubEmbedding(text, dimensions) {
  const hash = crypto.createHash("sha256").update(text).digest();
  const vec = new Float32Array(dimensions);
  for (let i = 0; i < dimensions; i++) {
    vec[i] = (hash[i % hash.length] / 255) * 2 - 1;
  }
  // Normalize to unit vector
  const norm = Math.sqrt(vec.reduce((sum, v) => sum + v * v, 0));
  for (let i = 0; i < dimensions; i++) vec[i] /= norm;
  return Array.from(vec);
}

/**
 * Generate an embedding vector for the given text.
 * Uses OpenAI if available, otherwise falls back to deterministic stub.
 */
export async function embed(text) {
  const dimensions = EMBEDDING.dimensions;
  const client = await getOpenAI();

  if (client) {
    const response = await client.embeddings.create({
      model: EMBEDDING.model,
      input: text,
      dimensions,
    });
    return response.data[0].embedding;
  }

  console.log("[embed] No OpenAI key — using deterministic stub embeddings.");
  return stubEmbedding(text, dimensions);
}
