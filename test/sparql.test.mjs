import { test } from "node:test";
import assert from "node:assert/strict";
import { analyse, formatSelect, documentOf, assertLtlodIri } from "../dist/sparql.js";

test("rejects updates, ignores keywords in comments/strings/IRIs", () => {
  assert.throws(() => analyse("DELETE WHERE { ?s ?p ?o }"));
  assert.throws(() => analyse("INSERT DATA { <a> <b> <c> }"));
  assert.equal(analyse('# DELETE this\nSELECT ?x WHERE { GRAPH ?g { ?x ?p "DROP" } }').form, "SELECT");
  assert.equal(analyse("SELECT * WHERE { GRAPH ?g { ?s ?p <https://x/#with> } }").form, "SELECT");
});

test("detects outer LIMIT, not subquery LIMIT", () => {
  assert.equal(analyse("SELECT * WHERE { GRAPH ?g { ?s ?p ?o } } LIMIT 5").hasLimit, true);
  assert.equal(analyse("SELECT * WHERE { { SELECT ?s WHERE { GRAPH ?g { ?s ?p ?o } } LIMIT 5 } }").hasLimit, false);
  assert.equal(analyse("SELECT ?c (COUNT(?s) AS ?n) WHERE { GRAPH ?g { ?s a ?c } } GROUP BY ?c ORDER BY DESC(?n) LIMIT 50").hasLimit, true);
});

test("GRAPH detection", () => {
  assert.equal(analyse("SELECT * WHERE { ?s ?p ?o }").hasGraph, false);
  assert.equal(analyse("SELECT * WHERE { GRAPH ?g { ?s ?p ?o } }").hasGraph, true);
});

test("formatting and IRIs", () => {
  const out = formatSelect({ head: { vars: ["s", "o"] }, results: { bindings: [
    { s: { type: "uri", value: "https://linkeddata.lt/legal-entities/121215434/#this" }, o: { type: "literal", value: "Telia Lietuva, AB", "xml:lang": "lt" } } ] } }, 10);
  assert.match(out, /<https:\/\/linkeddata.lt\/legal-entities\/121215434\/#this> \| Telia Lietuva, AB@lt/);
  assert.equal(documentOf("https://linkeddata.lt/persons/1/#this"), "https://linkeddata.lt/persons/1/");
  assert.throws(() => assertLtlodIri("https://evil.example/> } DROP ALL #"));
  assertLtlodIri("https://linkeddata.lt/legal-entities/121215434/#this");
});

test("prefix shortening keeps linkeddata.lt IRIs full, hides WKT", () => {
  const out = formatSelect({ head: { vars: ["s", "p", "o"] }, results: { bindings: [
    { s: { type: "uri", value: "https://linkeddata.lt/admin-units/21/#this" },
      p: { type: "uri", value: "http://www.opengis.net/ont/geosparql#asWKT" },
      o: { type: "literal", value: "POLYGON ((21.1 55.6, 21.2 55.7))" } } ] } }, 10);
  assert.match(out, /<https:\/\/linkeddata.lt\/admin-units\/21\/#this> \| geosparql:asWKT \| \[WKT geometry/);
  assert.match(out, /Prefixes: geosparql: <http:\/\/www.opengis.net\/ont\/geosparql#>/);
});

test("variables and prefixed names that look like keywords are allowed", () => {
  assert.equal(analyse("SELECT ?add ?copy WHERE { GRAPH ?g { ?add ?p ?copy } }").form, "SELECT");
  assert.equal(analyse("SELECT $with WHERE { GRAPH ?g { ?s ex:create $with } }").form, "SELECT");
  assert.equal(analyse("PREFIX ex: <http://e/> SELECT * WHERE { GRAPH ?g { ?s ex:delete ?o } }").form, "SELECT");
  assert.throws(() => analyse("ADD <http://a> TO <http://b>"));
  assert.throws(() => analyse("WITH <http://g> DELETE { ?s ?p ?o } WHERE { ?s ?p ?o }"));
});

test("federated SERVICE queries are rejected", () => {
  assert.throws(() => analyse("SELECT * WHERE { SERVICE <https://query.wikidata.org/sparql> { ?s ?p ?o } }"), /SERVICE/);
  assert.equal(analyse('SELECT * WHERE { GRAPH ?g { ?s ?p "public service" } }').form, "SELECT");
  assert.equal(analyse("SELECT ?service WHERE { GRAPH ?g { ?service ?p ?o } }").form, "SELECT");
});

test("cache drops entries over the limit, oldest first", async () => {
  const { cacheSet, cacheSize } = await import("../dist/sparql.js");
  for (let i = 0; i < 600; i++) cacheSet("k" + i, "v");
  assert.equal(cacheSize(), 500);
});
