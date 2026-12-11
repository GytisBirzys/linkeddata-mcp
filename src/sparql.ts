// SPARQL client for https://linkeddata.lt/sparql: validation, polite rate limiting,
// caching and compact formatting of results for an LLM.

export const ENDPOINT = process.env.LTLOD_ENDPOINT ?? "https://linkeddata.lt/sparql";
export const BASE = "https://linkeddata.lt/";

const USER_AGENT =
  process.env.LTLOD_USER_AGENT ?? "linkeddata-mcp/0.1 (https://liepu27.lt)";
const TIMEOUT_MS = 65_000; // the server cancels queries after 60 s
const MIN_INTERVAL_MS = 500; // at most ~2 requests per second
const CACHE_TTL_MS = 60 * 60 * 1000; // data refreshes nightly; 1 h is safe
const DEFAULT_LIMIT = 100;

export type QueryForm = "SELECT" | "ASK" | "CONSTRUCT" | "DESCRIBE";

export class SparqlError extends Error {}

/** Remove comments and string literals so keyword checks don't trip on them. */
function stripCommentsAndStrings(q: string): string {
  return q
    .replace(/"""[\s\S]*?"""|'''[\s\S]*?'''/g, '""')
    .replace(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/g, '""')
    .replace(/<[^<>\s]*>/g, "<>") // IRIs may contain '#'
    .replace(/#[^\n]*/g, "");
}

const UPDATE_KEYWORDS =
  /\b(INSERT|DELETE|LOAD|CLEAR|DROP|CREATE|ADD|MOVE|COPY|WITH)\b/i;

export function analyse(query: string): { form: QueryForm; hasLimit: boolean; hasGraph: boolean } {
  const bare = stripCommentsAndStrings(query);
  if (UPDATE_KEYWORDS.test(bare)) {
    throw new SparqlError("Only read-only queries (SELECT, ASK, CONSTRUCT, DESCRIBE) are allowed.");
  }
  const m = bare.match(/\b(SELECT|ASK|CONSTRUCT|DESCRIBE)\b/i);
  if (!m) throw new SparqlError("Could not find SELECT, ASK, CONSTRUCT or DESCRIBE in the query.");
  return {
    form: m[1].toUpperCase() as QueryForm,
    // A LIMIT after the last closing brace is the outer LIMIT (subquery LIMITs sit inside braces).
    hasLimit: /\bLIMIT\s+\d+/i.test(bare.slice(bare.lastIndexOf("}") + 1)),
    hasGraph: /\bGRAPH\b/i.test(bare),
  };
}

// ---- politeness: serialise requests with a minimum gap, cache answers ----

let queue: Promise<unknown> = Promise.resolve();
let lastRequest = 0;
const cache = new Map<string, { at: number; value: string }>();

function schedule<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(async () => {
    const wait = lastRequest + MIN_INTERVAL_MS - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastRequest = Date.now();
    return fn();
  });
  queue = run.catch(() => undefined);
  return run;
}

async function post(query: string, accept: string): Promise<string> {
  const key = accept + "\n" + query;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.value;

  const body = await schedule(async () => {
    let res: Response;
    try {
      res = await fetch(ENDPOINT, {
        method: "POST",
        headers: {
          "Content-Type": "application/sparql-query",
          Accept: accept,
          "User-Agent": USER_AGENT,
        },
        body: query,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (e) {
      if (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError")) {
        throw new SparqlError(
          "The query timed out (the server stops queries after 60 s). Narrow it: bind a specific " +
            "entity or graph, add filters before joins, or aggregate in a subquery.",
        );
      }
      throw new SparqlError(`Network error: ${(e as Error).message}`);
    }
    const text = await res.text();
    if (!res.ok) {
      const hint =
        res.status === 503 || res.status === 504
          ? " The query probably took too long (60 s limit) - narrow it."
          : "";
      throw new SparqlError(`SPARQL endpoint returned HTTP ${res.status}.${hint}\n${text.slice(0, 1500)}`);
    }
    return text;
  });

  cache.set(key, { at: Date.now(), value: body });
  return body;
}

// ---- result formatting ----

type Term = { type: "uri" | "literal" | "bnode" | "typed-literal"; value: string; "xml:lang"?: string; datatype?: string };
type SelectResult = { head: { vars: string[] }; results: { bindings: Record<string, Term>[] } };
type AskResult = { boolean: boolean };

const MAX_CELL = 300;

// Vocabulary namespaces are shortened in output; linkeddata.lt entity IRIs stay full,
// because the agent cites and reuses them.
export const PREFIXES: [string, string][] = [
  ["rdf", "http://www.w3.org/1999/02/22-rdf-syntax-ns#"],
  ["rdfs", "http://www.w3.org/2000/01/rdf-schema#"],
  ["owl", "http://www.w3.org/2002/07/owl#"],
  ["xsd", "http://www.w3.org/2001/XMLSchema#"],
  ["dct", "http://purl.org/dc/terms/"],
  ["foaf", "http://xmlns.com/foaf/0.1/"],
  ["skos", "http://www.w3.org/2004/02/skos/core#"],
  ["org", "http://www.w3.org/ns/org#"],
  ["rov", "http://www.w3.org/ns/regorg#"],
  ["locn", "http://www.w3.org/ns/locn#"],
  ["time", "http://www.w3.org/2006/time#"],
  ["schema", "https://schema.org/"],
  ["ltlod", "http://linkeddata.lt/ns#"],
  ["qb", "http://purl.org/linked-data/cube#"],
  ["sdmx-dimension", "http://purl.org/linked-data/sdmx/2009/dimension#"],
  ["epo", "http://data.europa.eu/a4g/ontology#"],
  ["eli-dl", "http://data.europa.eu/eli/eli-draft-legislation-ontology-eli#"],
  ["cv", "http://data.europa.eu/m8g/"],
  ["atu-type", "http://publications.europa.eu/resource/authority/atu-type/"],
  ["geo", "http://www.w3.org/2003/01/geo/wgs84_pos#"],
  ["geosparql", "http://www.opengis.net/ont/geosparql#"],
  ["sioc", "http://rdfs.org/sioc/ns#"],
  ["dh", "https://w3id.org/atomgraph/linkeddatahub/document-hierarchy#"],
  ["wd", "http://www.wikidata.org/entity/"],
];

function shorten(iri: string, used: Set<string>): string {
  for (const [p, ns] of PREFIXES) {
    if (iri.startsWith(ns) && /^[A-Za-z0-9_\-]*$/.test(iri.slice(ns.length))) {
      used.add(p);
      return `${p}:${iri.slice(ns.length)}`;
    }
  }
  return `<${iri}>`;
}

function cell(t: Term | undefined, used: Set<string>): string {
  if (!t) return "";
  if (t.type !== "uri" && /^\s*(MULTI)?(POLYGON|LINESTRING)\s*\(/i.test(t.value)) {
    return `[WKT geometry, ${t.value.length} chars omitted]`;
  }
  let v = t.type === "uri" ? shorten(t.value, used) : t.value;
  if (t.type !== "uri" && t["xml:lang"]) v += `@${t["xml:lang"]}`;
  v = v.replace(/\s+/g, " ").replace(/\|/g, "\\|");
  return v.length > MAX_CELL ? v.slice(0, MAX_CELL) + "…" : v;
}

export function formatSelect(json: SelectResult, maxRows: number): string {
  const vars = json.head.vars;
  const rows = json.results.bindings;
  if (rows.length === 0) return "(no results)";
  const shown = rows.slice(0, maxRows);
  const used = new Set<string>();
  const lines = [
    `| ${vars.join(" | ")} |`,
    `| ${vars.map(() => "---").join(" | ")} |`,
    ...shown.map((b) => `| ${vars.map((v) => cell(b[v], used)).join(" | ")} |`),
  ];
  let out = `${rows.length} row(s)` + (rows.length > shown.length ? `, showing first ${shown.length}` : "") + "\n";
  if (used.size) {
    out += "Prefixes: " + PREFIXES.filter(([p]) => used.has(p)).map(([p, ns]) => `${p}: <${ns}>`).join(", ") + "\n";
  }
  return out + "\n" + lines.join("\n");
}

export interface RunOptions {
  maxRows?: number;
  addLimit?: boolean;
}

/** Run any read-only query and return text suitable for an LLM. */
export async function runQuery(query: string, opts: RunOptions = {}): Promise<{ text: string; empty: boolean; hasGraph: boolean }> {
  const maxRows = opts.maxRows ?? DEFAULT_LIMIT;
  const info = analyse(query);
  let q = query.trim();
  if (info.form === "SELECT" && !info.hasLimit && opts.addLimit !== false) q += `\nLIMIT ${DEFAULT_LIMIT}`;

  if (info.form === "SELECT") {
    const json = JSON.parse(await post(q, "application/sparql-results+json")) as SelectResult;
    return { text: formatSelect(json, maxRows), empty: json.results.bindings.length === 0, hasGraph: info.hasGraph };
  }
  if (info.form === "ASK") {
    const json = JSON.parse(await post(q, "application/sparql-results+json")) as AskResult;
    return { text: String(json.boolean), empty: false, hasGraph: info.hasGraph };
  }
  const turtle = await post(q, "text/turtle");
  const limit = 20_000;
  const text = turtle.length > limit ? turtle.slice(0, limit) + "\n# … truncated" : turtle;
  return { text: text || "(empty graph)", empty: turtle.trim().length === 0, hasGraph: info.hasGraph };
}

/** Raw SELECT for internal use by the helper tools. */
export async function select(query: string): Promise<SelectResult> {
  analyse(query);
  return JSON.parse(await post(query, "application/sparql-results+json")) as SelectResult;
}

/** The document (named graph) URI of an entity URI: drop the #fragment. */
export function documentOf(uri: string): string {
  const i = uri.indexOf("#");
  return i === -1 ? uri : uri.slice(0, i);
}

/** Only allow IRIs on linkeddata.lt to be spliced into queries. */
export function assertLtlodIri(uri: string): void {
  if (!/^https:\/\/linkeddata\.lt\/[A-Za-z0-9\-._~\/%]*(#[A-Za-z0-9\-._~%]*)?$/.test(uri)) {
    throw new SparqlError(`Expected an IRI under ${BASE} without spaces or angle brackets, got: ${uri}`);
  }
}
