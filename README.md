# linkeddata-mcp

MCP serveris [linkeddata.lt](https://linkeddata.lt) žinių grafui – Lietuvos atviriesiems duomenims,
sujungtiems į vieną grafą (Registrų centras, Seimas, VRK, VTEK, VMI, VPT, Sodra, AVNT ir kt.).

Su juo Claude gali atsakyti į klausimus, kurie apima kelis registrus, pvz. „Kurios Klaipėdos įmonės su
daugiau nei 50 darbuotojų turi mokestinių nepriemokų?“. Agentas pats peržiūri pavyzdines užklausas, parašo SPARQL,
įvykdo jį ir pateikia atsakymą su nuorodomis (IRI) į šaltinius.

## Diegimas – Claude Desktop (paprasčiausia)

1. Iš [Releases](https://github.com/GytisBirzys/linkeddata-mcp/releases) reikia parsisiųsti `linkeddata-lt-<versija>.mcpb`.
2. Claude Desktop: **Settings → Desktop app → Extensions**.
3. Nutempti `.mcpb` failą į langą ir spausti **Install**.

Node.js diegti nereikia, Claude naudoja savo. Atnaujinimai neateina automatiškai: išėjus naujai versijai, reikia
įdiegti naują `.mcpb`.

## Diegimas iš kodo

Reikia Node.js 18+.

```bash
npm install
npm run build
npm test             # testai su netikru endpoint'u, interneto nereikia
npm run inspect      # MCP Inspector – tool'us galima kviesti ranka
npm run pack:mcpb    # build/linkeddata-lt-<versija>.mcpb
```

**Claude Code:**

```bash
claude mcp add linkeddata-lt -- node /kelias/iki/linkeddata-mcp/dist/index.js
```

**Claude Desktop be .mcpb:** Settings → Desktop app → Extensions → _Local MCP servers_ → **Edit config**.
Atsidarys tas konfigūracijos failas, kurį Claude tikrai skaito. Jo vieta skiriasi priklausomai nuo diegimo
(pvz. Microsoft Store versijoje), todėl kelio ranka geriau nespėlioti.

```json
{
  "mcpServers": {
    "linkeddata-lt": {
      "command": "node",
      "args": ["C:\\kelias\\iki\\linkeddata-mcp\\dist\\index.js"]
    }
  }
}
```

## Tool'ai

| Tool                                         | Ką daro                                                                                                                                     |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `sparql_query`                               | Bet kuri read-only SPARQL užklausa. Be LIMIT pridedamas `LIMIT 100`. Jei rezultatas tuščias ir užklausoje nėra `GRAPH`, grąžinama užuomina. |
| `lookup_company`                             | Įmonės profilis pagal 9 skaitmenų JAR kodą: JAR, Sodra, VMI, bankrotai, laimėti viešieji pirkimai.                                          |
| `describe_entity`                            | Visi objekto dokumento faktai ir įeinantys ryšiai, sugrupuoti pagal predikatą.                                                              |
| `list_example_queries` / `get_example_query` | 53 veikiančios projekto užklausos, iš kurių agentas mokosi žodyno.                                                                          |
| `get_uri_scheme`                             | Projekto `URI-SCHEME.md`: konteineriai, raktai, klasės, fragmentai.                                                                         |

Taip pat pridedami: tos pačios užklausos ir URI schema kaip MCP _resources_, prompt'as `investigate_company`.

**Svarbiausia duomenų modelio taisyklė:** kiekvienas objektas yra savo named graph'e. Užklausa be `GRAPH`
grąžina tuščią rezultatą ir jokios klaidos nerodo. Ši taisyklė įrašyta į serverio instrukcijas ir `sparql_query` aprašymą.

## Apkrovos ribojimas

- ne daugiau kaip ~2 užklausos per sekundę (vykdomos eilėje);
- atsakymai kešuojami 1 val. (duomenys atnaujinami kasnakt);
- kliento timeout'as 65 s (serveris pats nutraukia užklausą po 60 s);
- `User-Agent` su kontaktu (keičiamas per `LTLOD_USER_AGENT`).

## Ribotumai

- Atsakymai tiek patikimi, kiek patikimi duomenys ir agento parašyta užklausa. Svarbias išvadas tikrink
  pagal pateiktus IRI.
- Kai kurie ryšiai (pvz. deklaracijų teikėjai) susieti pagal vardą, ne kodą, todėl gali būti klaidingi.
- Duomenų apimtis ribota: pvz. viešieji pirkimai – tik paskutinių 12 mėn. sutartys nuo 10 000 €, VMI nepriemokos –
  tik dabartinė būklė.
- Platūs klausimai apie visą Lietuvą gali viršyti serverio 60 s limitą.

## Aplinkos kintamieji

| Kintamasis         | Numatyta                                  |
| ------------------ | ----------------------------------------- |
| `LTLOD_ENDPOINT`   | `https://linkeddata.lt/sparql`            |
| `LTLOD_USER_AGENT` | `linkeddata-mcp/0.1 (https://liepu27.lt)` |

## Licencija ir šaltiniai

Apache-2.0. Autorius: GytisMartinas ([liepu27.lt](https://liepu27.lt)).

`resources/queries/*.rq` ir `resources/URI-SCHEME.md` paimti iš
[AtomGraph/LTLOD](https://github.com/AtomGraph/LTLOD) (Apache-2.0, žr. `resources/LICENSE`).
Duomenys: Registrų centras, Seimo kanceliarija, etc., CC BY 4.0.
