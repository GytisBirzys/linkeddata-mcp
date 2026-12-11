## linkeddata-mcp v0.1.2

**Atrankos skaidrumas.** Testuojant pastebėta, kad agentas užklausas rašo teisingai, bet kurdamas galutinę lentelę
kartais tyliai atmeta dalį gautų eilučių (pvz. įmones su pasenusiais Sodros duomenimis ar kitos savivaldybės įrašus).
Tada skaitytojas negali atskirti, ar įrašo nėra duomenyse, ar jį praleido agentas.

- Serverio instrukcijose: agentas turi įvardyti visus filtrus ir prielaidas (datas, ribas, teritoriją) ir pasakyti, kuriuos gautus įrašus praleido.
- Kiekvieno `sparql_query` rezultato pabaigoje: priminimas su konkrečiu grąžintų eilučių skaičiumi.
- `npm test` dabar prieš testus pats perkompiliuoja kodą (`pretest`).

**Atnaujinimas Claude Desktop:** Settings → Desktop app → Extensions → pašalink seną versiją → nutempk `linkeddata-lt-0.1.2.mcpb`.
