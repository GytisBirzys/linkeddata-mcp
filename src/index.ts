#!/usr/bin/env node
// MCP server for Lithuanian Linked Open Data (https://linkeddata.lt).
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { BASE, SparqlError, assertLtlodIri, documentOf, formatSelect, runQuery, select } from "./sparql.js";

const RES_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "resources");
const QUERIES_DIR = join(RES_DIR, "queries");
const URI_SCHEME = readFileSync(join(RES_DIR, "URI-SCHEME.md"), "utf8");

/** Example queries: name -> { summary (first comment lines), text }. */
const examples = new Map<string, { summary: string; text: string }>();
for (const f of readdirSync(QUERIES_DIR).filter((f) => f.endsWith(".rq")).sort()) {
  const text = readFileSync(join(QUERIES_DIR, f), "utf8");
  const comment = text
    .split("\n")
    .filter((l) => l.startsWith("#"))
    .slice(0, 3)
    .map((l) => l.replace(/^#\s?/, ""))
    .join(" ");
  examples.set(f.replace(/\.rq$/, ""), { summary: comment, text });
}

const RULES = `Data model rules for linkeddata.lt (read before writing SPARQL):
- Every entity lives in its OWN named graph (its "document"). Patterns outside GRAPH match nothing,
  so wrap the triple patterns of each document in GRAPH ?g { ... } and join documents on shared variables.
- Entity IRI = {document}#this, e.g. <${BASE}legal-entities/121215434/#this> in graph <${BASE}legal-entities/121215434/>.
  Secondary entities are #fragments in the same graph (#registered-address, #tenure-..., #value).
- IRIs are minted from official codes, so you can build them without lookup: legal-entities/{9-digit JAR code}/,
  employment/{JAR}/, taxes/{JAR}/, persons/{Seimas asmens_id or Wikidata Q-id}/, admin-units/{AR code}/.
- The ltlod: prefix is <http://linkeddata.lt/ns#> (http, not https).
- There is no full-text index and the server stops queries after 60 s: avoid FILTER(CONTAINS(...)) over all
  legal entities; bind specific IRIs or codes instead.
- Before writing a non-trivial query, call list_example_queries / get_example_query and get_uri_scheme.
- In answers, cite the entity IRIs that support each claim; in a table, give each row its own IRI (e.g. the taxes/ or legal-entities/ document).
- Be transparent about selection. State every filter and assumption in your answer (dates or periods,
  thresholds, territory, which snapshot). If you drop rows the query returned (stale records, small amounts,
  another area), say how many and which ones, or list them briefly. The reader must be able to tell
  "not in the data" from "left out by you". Never assert a link between a person and a company
  that the data does not show; links matched by name (not code) may be wrong.`;

const server = new McpServer(
  { name: "linkeddata-lt", version: "0.1.2" },
  { instructions: RULES },
);

function ok(text: string) {
  return { content: [{ type: "text" as const, text }] };
}
function fail(e: unknown) {
  const msg = e instanceof SparqlError ? e.message : `Unexpected error: ${(e as Error).message}`;
  return { content: [{ type: "text" as const, text: msg }], isError: true };
}

// ---- tools ----

server.registerTool(
  "sparql_query",
  {
    title: "Run a SPARQL query on linkeddata.lt",
    description:
      "Run a read-only SPARQL 1.1 query (SELECT, ASK, CONSTRUCT, DESCRIBE) against the Lithuanian " +
      "Linked Open Data knowledge graph: legal entities (JAR), Seimas members, votes, bills, elections, " +
      "campaign finance, VTEK declarations, VMI taxes, Sodra employment, procurement contracts, public " +
      "spending, insolvency, EU funds, land acquisitions, schools, health care, heritage.\n\n" +
      RULES +
      "\n\nA SELECT without an outer LIMIT gets LIMIT 100 added.",
    inputSchema: {
      query: z.string().describe("Full SPARQL query including PREFIX declarations"),
      max_rows: z.number().int().min(1).max(1000).optional().describe("Rows to show (default 100)"),
    },
  },
  async ({ query, max_rows }) => {
    try {
      const r = await runQuery(query, { maxRows: max_rows });
      let text = r.text;
      const rows = /^(\d+) row\(s\)/.exec(text)?.[1];
      if (rows && Number(rows) > 0) {
        text +=
          `\n\nReminder: this query returned ${rows} row(s). In your answer, state the filters you used ` +
          `and account for every row: if you show fewer than ${rows}, say how many and which ones you left out and why.`;
      }
      if (r.empty && !r.hasGraph) {
        text +=
          "\n\nHint: the query has no GRAPH clause. All data is in named graphs - wrap each " +
          "document's patterns in GRAPH ?g { ... }.";
      }
      return ok(text);
    } catch (e) {
      return fail(e);
    }
  },
);

server.registerTool(
  "describe_entity",
  {
    title: "Describe an entity",
    description:
      "Return every fact in an entity's document (its named graph, including #fragments) and a " +
      "summary of incoming links from other documents, grouped by predicate. Use it to explore the " +
      "graph one hop at a time.",
    inputSchema: {
      uri: z.string().describe(`Entity or document IRI under ${BASE}, e.g. ${BASE}persons/7213/#this`),
      max_triples: z.number().int().min(1).max(1000).optional(),
    },
  },
  async ({ uri, max_triples }) => {
    try {
      assertLtlodIri(uri);
      const doc = documentOf(uri);
      const entity = uri.includes("#") ? uri : `${doc}#this`;
      const limit = max_triples ?? 200;
      const facts = await select(`SELECT ?s ?p ?o WHERE { GRAPH <${doc}> { ?s ?p ?o FILTER(?s != <${doc}>) } } ORDER BY ?s ?p LIMIT ${limit}`);
      const incoming = await select(
        `SELECT ?p (COUNT(*) AS ?n) (SAMPLE(?g) AS ?example_document)
         WHERE { GRAPH ?g { ?s ?p <${entity}> } FILTER(?g != <${doc}>) }
         GROUP BY ?p ORDER BY DESC(?n) LIMIT 30`,
      );
      return ok(
        `## Document <${doc}>\n\n${formatSelect(facts, limit)}\n\n` +
          `## Incoming links to <${entity}>\n\n${formatSelect(incoming, 30)}`,
      );
    } catch (e) {
      return fail(e);
    }
  },
);

server.registerTool(
  "lookup_company",
  {
    title: "Look up a Lithuanian legal entity by JAR code",
    description:
      "Company profile by 9-digit JAR code (juridinio asmens kodas): register data, Sodra employment, " +
      "VMI taxes and arrears, insolvency proceedings and won public procurement contracts. Every block " +
      "comes with the IRIs it is based on.",
    inputSchema: { code: z.string().regex(/^\d{9}$/).describe("9-digit JAR code, e.g. 121215434") },
  },
  async ({ code }) => {
    try {
      const entity = `${BASE}legal-entities/${code}/#this`;
      const sections: string[] = [];

      // Each block is fetched on its own: one failing source must not hide the others.
      const block = async (title: string, query: string, rows: number) => {
        try {
          sections.push(`## ${title}\n\n${formatSelect(await select(query), rows)}`);
        } catch (e) {
          const msg = e instanceof SparqlError ? e.message : (e as Error).message;
          sections.push(`## ${title}\n\n⚠ Could not fetch this block: ${msg.split("\n")[0]}`);
        }
      };

      const reg = await select(
        `SELECT ?s ?p ?o WHERE { GRAPH <${BASE}legal-entities/${code}/> { ?s ?p ?o FILTER(?s != <${BASE}legal-entities/${code}/>) } } ORDER BY ?s ?p LIMIT 100`,
      );
      if (reg.results.bindings.length === 0) {
        return ok(`No legal entity with JAR code ${code} on linkeddata.lt (<${entity}>).`);
      }
      sections.push(`## Register (JAR) <${entity}>\n\n${formatSelect(reg, 100)}`);

      for (const [title, container] of [
        ["Employment (Sodra)", "employment"],
        ["Taxes (VMI)", "taxes"],
      ] as const) {
        await block(
          `${title} <${BASE}${container}/${code}/>`,
          `SELECT ?s ?p ?o WHERE { GRAPH <${BASE}${container}/${code}/> { ?s ?p ?o FILTER(?s != <${BASE}${container}/${code}/>) } } ORDER BY ?s ?p LIMIT 80`,
          80,
        );
      }

      await block(
        "Insolvency proceedings (AVNT)",
        `PREFIX ltlod: <http://linkeddata.lt/ns#>
         SELECT ?proceeding ?p ?o WHERE {
           GRAPH ?g { ?proceeding ltlod:insolvent <${entity}> ; ?p ?o }
         } LIMIT 50`,
        50,
      );

      await block(
        "Public procurement contracts won (VPT, last 12 months, >= 10 000 EUR)",
        `PREFIX epo: <http://data.europa.eu/a4g/ontology#>
         SELECT (COUNT(?contract) AS ?contracts) (SUM(?amount) AS ?total_eur)
                (SAMPLE(?contract) AS ?example_contract)
         WHERE {
           # one row per contract, so a company with several roles in one contract
           # (e.g. a consortium) is not counted twice
           { SELECT DISTINCT ?contract ?amount WHERE {
               GRAPH ?g {
                 ?contract epo:bindsContractor ?role .
                 ?role epo:playedBy <${entity}> .
                 OPTIONAL { ?contract epo:hasContractValue/epo:hasAmountValue ?amount }
               }
           } }
         }`,
        5,
      );

      return ok(sections.join("\n\n"));
    } catch (e) {
      return fail(e);
    }
  },
);

server.registerTool(
  "list_example_queries",
  {
    title: "List example SPARQL queries",
    description:
      "List the project's curated, working example queries with a one-line summary each. Read a " +
      "relevant one with get_example_query before writing your own query - they show the real " +
      "classes, properties and GRAPH patterns.",
    inputSchema: {},
  },
  async () => ok([...examples].map(([name, e]) => `- ${name}: ${e.summary}`).join("\n")),
);

server.registerTool(
  "get_example_query",
  {
    title: "Get an example SPARQL query",
    description: "Return the full text of one example query from list_example_queries.",
    inputSchema: { name: z.string() },
  },
  async ({ name }) => {
    const e = examples.get(name.replace(/\.rq$/, ""));
    return e ? ok(e.text) : fail(new SparqlError(`No example named "${name}". Call list_example_queries.`));
  },
);

server.registerTool(
  "get_uri_scheme",
  {
    title: "Get the URI scheme and data model",
    description:
      "Return the project's URI-SCHEME.md: every container (dataset), its natural key, RDF class, " +
      "source and #fragments. Use it to build IRIs and find the right classes.",
    inputSchema: {},
  },
  async () => ok(URI_SCHEME),
);

// ---- resources (for clients that let the user attach them) ----

server.registerResource(
  "uri-scheme",
  "ltlod://docs/uri-scheme",
  { title: "linkeddata.lt URI scheme", mimeType: "text/markdown" },
  async (uri) => ({ contents: [{ uri: uri.href, text: URI_SCHEME, mimeType: "text/markdown" }] }),
);
for (const [name, e] of examples) {
  server.registerResource(
    `query-${name}`,
    `ltlod://queries/${name}`,
    { title: name, description: e.summary, mimeType: "application/sparql-query" },
    async (uri) => ({ contents: [{ uri: uri.href, text: e.text, mimeType: "application/sparql-query" }] }),
  );
}

// ---- prompt ----

server.registerPrompt(
  "investigate_company",
  {
    title: "Investigate a company",
    description: "Step-by-step profile of a legal entity across registers, with sources",
    argsSchema: { code: z.string().describe("9-digit JAR code") },
  },
  ({ code }) => ({
    messages: [
      {
        role: "user",
        content: {
          type: "text",
          text:
            `Investigate the Lithuanian legal entity with JAR code ${code} using the linkeddata-lt tools.\n` +
            `1. lookup_company for register data, employees, taxes, insolvency and procurement.\n` +
            `2. Use list_example_queries (pinreg-*, vtek-*, finance-*, eu-funds-*) and adapt the relevant ` +
            `queries to this one company: declared ties of politicians, campaign donations, EU funds.\n` +
            `3. Write a short summary in Lithuanian. Cite the IRI behind every claim. Separate facts from ` +
            `interpretation, and say explicitly where a link is matched by name rather than by code.`,
        },
      },
    ],
  }),
);

await server.connect(new StdioServerTransport());
