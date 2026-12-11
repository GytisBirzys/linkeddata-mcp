## linkeddata-mcp v0.1.1

Patikimumo ir saugumo pataisymai po kodo peržiūros.

- **Ištaisyta klaida:** užklausos su kintamaisiais kaip `?add`, `?copy`, `?create` ar `?with` buvo klaidingai atmetamos kaip „ne read-only“.
- **`SERVICE` užklausos draudžiamos**, kad agentas neverstų linkeddata.lt serverio kreiptis į kitus endpoint'us.
- **Atsakymo dydžio riba – 5 MB** (`LTLOD_MAX_BYTES`): per didelis atsakymas nutraukiamas skaitymo metu, o agentas gauna patarimą susiaurinti užklausą.
- **`lookup_company` grąžina dalinius rezultatus:** jei vienas šaltinis (pvz. VPT) nepasiekiamas, kiti blokai vis tiek rodomi, o nepavykęs pažymimas ⚠.
- **Kešas ribotas:** daugiausia 500 įrašų, LRU, pasenę įrašai šalinami.

Visos 53 projekto pavyzdinės užklausos praeina naują validaciją.

**Atnaujinimas Claude Desktop:** Settings → Desktop app → Extensions → pašalink seną versiją → nutempk `linkeddata-lt-0.1.1.mcpb`.
