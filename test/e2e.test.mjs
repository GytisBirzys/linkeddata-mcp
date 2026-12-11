// End-to-end: real MCP client over stdio, mock SPARQL endpoint.
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const received = [];
const server = http.createServer((req, res) => {
  let body = ""; req.on("data", (c) => (body += c));
  req.on("end", () => {
    received.push(body);
    if (/epo:/.test(body)) { res.statusCode = 500; res.end("boom"); return; }
    if (/BIGRESPONSE/.test(body)) {
      res.setHeader("Content-Type", "application/sparql-results+json");
      res.end(JSON.stringify({ head: { vars: ["o"] }, results: { bindings: Array.from({ length: 5000 },
        () => ({ o: { type: "literal", value: "x".repeat(100) } })) } }));
      return;
    }
    res.setHeader("Content-Type", "application/sparql-results+json");
    const empty = !/GRAPH/.test(body);
    res.end(JSON.stringify({ head: { vars: ["s", "p", "o"] }, results: { bindings: empty ? [] : [
      { s: { type: "uri", value: "https://linkeddata.lt/legal-entities/121215434/#this" },
        p: { type: "uri", value: "http://www.w3.org/2004/02/skos/core#prefLabel" },
        o: { type: "literal", value: "Telia Lietuva, AB", "xml:lang": "lt" } } ] } }));
  });
});

test("tools over stdio", async () => {
  await new Promise((r) => server.listen(0, r));
  const transport = new StdioClientTransport({ command: "node", args: ["dist/index.js"],
    env: { ...process.env, LTLOD_MAX_BYTES: "100000", LTLOD_ENDPOINT: `http://127.0.0.1:${server.address().port}/sparql` } });
  const client = new Client({ name: "test", version: "0" });
  await client.connect(transport);
  try {
    const tools = (await client.listTools()).tools.map((t) => t.name).sort();
    assert.deepEqual(tools, ["describe_entity", "get_example_query", "get_uri_scheme", "list_example_queries", "lookup_company", "sparql_query"]);

    let r = await client.callTool({ name: "sparql_query", arguments: { query: "SELECT * WHERE { GRAPH ?g { ?s ?p ?o } }" } });
    assert.match(r.content[0].text, /Telia Lietuva/);
    assert.match(received.at(-1), /LIMIT 100$/);
    assert.match(r.content[0].text, /Reminder: this query returned 1 row\(s\)/);

    r = await client.callTool({ name: "sparql_query", arguments: { query: "SELECT * WHERE { ?s ?p ?o }" } });
    assert.match(r.content[0].text, /no GRAPH clause/);

    r = await client.callTool({ name: "sparql_query", arguments: { query: "DROP ALL" } });
    assert.equal(r.isError, true);

    r = await client.callTool({ name: "lookup_company", arguments: { code: "121215434" } });
    assert.match(r.content[0].text, /## Register \(JAR\)/);
    assert.match(r.content[0].text, /procurement/);
    // partial results: the procurement block failed, the others are still there
    assert.notEqual(r.isError, true);
    assert.match(r.content[0].text, /Could not fetch this block: SPARQL endpoint returned HTTP 500/);
    assert.match(r.content[0].text, /## Taxes \(VMI\)[\s\S]*Telia Lietuva/);

    // response size cap
    r = await client.callTool({ name: "sparql_query", arguments: { query: "SELECT * WHERE { GRAPH ?g { ?s ?p \"BIGRESPONSE\" } }" } });
    assert.equal(r.isError, true);
    assert.match(r.content[0].text, /larger than/);

    r = await client.callTool({ name: "sparql_query", arguments: { query: "SELECT ?add WHERE { GRAPH ?g { ?add ?p ?o } }" } });
    assert.notEqual(r.isError, true);

    r = await client.callTool({ name: "describe_entity", arguments: { uri: "https://linkeddata.lt/admin-units/13/#this" } });
    assert.match(r.content[0].text, /Incoming links/);

    r = await client.callTool({ name: "list_example_queries", arguments: {} });
    assert.equal(r.content[0].text.split("\n").length, 53);

    r = await client.callTool({ name: "get_example_query", arguments: { name: "vtek-interest-procurement" } });
    assert.match(r.content[0].text, /epo:Contract/);

    const res = await client.listResources();
    assert.equal(res.resources.length, 54);
    const prompts = await client.listPrompts();
    assert.equal(prompts.prompts[0].name, "investigate_company");
  } finally {
    await client.close(); server.close();
  }
});
