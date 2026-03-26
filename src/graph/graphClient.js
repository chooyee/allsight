import kuzu from "kuzu";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { PATHS } from "../utils/config.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCHEMA_PATH = path.join(__dirname, "kuzu_schema.cypher");

let db = null;
let conn = null;

function attachQueryContext(err, cypher, params) {
  const error = err instanceof Error ? err : new Error(String(err));
  error.queryContext = {
    cypher,
    params: params ?? null,
  };

  if (!error.message.includes("params:")) {
    const serializedParams = params === undefined ? "null" : JSON.stringify(params);
    error.message = `${error.message} | params: ${serializedParams}`;
  }

  return error;
}

/** Initialize KuzuDB and apply schema. Returns the connection. */
export async function initGraph() {
  if (conn) return conn;

  // KuzuDB creates its own directory — ensure only the parent exists
  fs.mkdirSync(path.dirname(PATHS.kuzuDb), { recursive: true });

  db = new kuzu.Database(PATHS.kuzuDb);
  conn = new kuzu.Connection(db);

  // Apply schema — each statement separated by semicolons
  const schema = fs.readFileSync(SCHEMA_PATH, "utf-8");
  const statements = schema
    .split(";")
    .map((s) => s.replace(/\/\/.*$/gm, "").trim())
    .filter((s) => s.length > 0);

  for (const stmt of statements) {
    try {
      await conn.query(stmt);
    } catch (err) {
      const msg = err?.message || "";
      // Only ignore "already exists" for ALTER TABLE migrations — surface all other errors
      if (stmt.toUpperCase().startsWith("ALTER TABLE") && msg.includes("already has property")) continue;
      throw err;
    }
  }

  return conn;
}

/** Run a Cypher query and return all rows as plain objects. */
export async function query(cypher, params) {
  const c = await initGraph();
  try {
    if (params) {
      const prepared = await c.prepare(cypher);
      const result = await c.execute(prepared, params);
      return result.getAll();
    }
    const result = await c.query(cypher);
    return result.getAll();
  } catch (err) {
    throw attachQueryContext(err, cypher, params);
  }
}

/** Close the database connection. */
export async function closeGraph() {
  if (conn) {
    conn = null;
  }
  if (db) {
    await db.close();
    db = null;
  }
}
