## linkeddata-mcp v0.1.0

Pirmoji versija: MCP serveris [linkeddata.lt](https://linkeddata.lt) žinių grafui.

**Diegimas Claude Desktop:** parsisiųsti `linkeddata-lt-0.1.0.mcpb` → Settings → Desktop app → Extensions → nutempti failą → Install.

**Tool'ai:** `sparql_query`, `lookup_company`, `describe_entity`, `list_example_queries`, `get_example_query`, `get_uri_scheme`.

**Patikrinta realiu klausimu:** „Kurios Klaipėdos įmonės, turinčios daugiau nei 50 darbuotojų, turi mokestinių nepriemokų?“
Naujame pokalbyje agentas peržiūrėjo pavyzdines užklausas, įvykdė 3 SPARQL užklausas be klaidų ir sujungė Sodros
ir VMI duomenis pagal JAR kodą.

**Žinomi ribotumai:** veikia tik su Claude Desktop ir Claude Code, nes tai lokalus serveris. Nuotolinė (HTTP) versija,
skirta claude.ai web ir kitiems klientams, dar nepadaryta.
