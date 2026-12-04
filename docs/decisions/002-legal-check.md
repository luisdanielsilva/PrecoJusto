# Decision record 002: legal check before going public (step 067)

**Status:** proposed — waiting for the owner's decision. This is research to frame the decision, **not legal advice**.
Where it says "ask a lawyer/accountant", that's a real open question, not a formality.

## 1. Showing the chains' online prices to other people

**The law.** In Portugal the EU Database Directive (96/9/EC) is transposed by **Decreto-Lei 122/2000** (amended by
Lei 92/2019, DL 47/2023 and Lei 11/2023). Besides copyright, it gives a database producer a *direito especial do
fabricante* (art. 12): the right to authorise or forbid **extraction and re-use of a substantial part** of a database
that needed substantial investment to obtain, verify or present, for 15 years.

**Case law that matters here.**
- *Innoweb v Wegener* (CJEU C-202/12, 2013): systematically collecting data from websites and showing it elsewhere
  (a meta-search engine for car ads) **can infringe** the database right.
- *Ryanair v PR Aviation* (CJEU C-30/14, 2015): where a database is **not** protected by that right, the owner can
  still forbid automated extraction **through its terms of use**, which then bind as a contract.

So a chain's online catalogue is very likely protected, and if not, its terms of use can still forbid scraping.
Either route can be used against systematic copying and republishing of prices.

**What we actually do and plan.**
| Use | Risk | Why |
|---|---|---|
| Part 1: the tracker reads one page per matched product, for two people's own use | low | private use, tiny volume, a few hundred products, not a substantial part of the catalogue |
| Continente | **stop** | they refuse automated access outright (Cloudflare challenge even on robots.txt, #24). Their wish is clear; we don't read their site at all |
| Part 2: showing a chain's **online prices** to strangers, per product, with history | **real** | systematic re-use of the chain's data for the public is exactly what Innoweb is about |
| Part 2: **community shelf prices** (what people paid / saw on a label) | low | facts observed by our own users, not extracted from the chain's database |
| Part 2: the **basket index** built from community prices | low | an aggregate of our own users' observations |

**Recommendation.**
1. In Part 2, **publish only community prices** (shelf, receipt, label photo). Keep online prices **private**:
   each person sees the online prices only as a personal tool, never published as a dataset or a public page.
2. Read Pingo Doce's terms of use for automated access before Part 2, and stop the tracker for them if forbidden.
3. Before showing online prices to anyone beyond the household: a short written opinion from a Portuguese IP lawyer.

## 2. Open Food Facts and OpenStreetMap (ODbL)

- Both databases are licensed **ODbL** (Open Food Facts product photos are CC BY-SA).
- **Attribution is required**: "© OpenStreetMap contributors" and "Open Food Facts" wherever their data is shown.
  Already done on the store list (#12) and the product screen (#28); step 068 adds the footer credit site-wide.
- **Share-alike applies to a *derivative database* that is *publicly used***: if we publicly use a database that
  mixes their data with ours, we must offer that derived database under ODbL. A *produced work* (a screen, a chart,
  an email) is not itself share-alike, but its public use triggers the duty to offer the derived database behind it.
  Whether produced works themselves must be ODbL is debated in the OSM community and not settled.
- **What that means for us:**
  - The **store list** (OSM data plus our chain mapping) is a derivative database. Publishing the app publicly means
    being ready to offer it under ODbL. That's cheap: it's a public list of supermarkets anyway.
  - **Product details** from Open Food Facts mixed into our products table: same. Keep the Open Food Facts fields
    separable (they already are, `off_status` / `name_source`) so we can offer exactly that part.
  - **Our own prices** are a separate, collective database, not derived from theirs: they can stay closed,
    which the plan wants ("the pool is closed").

**Recommendation:** credit both everywhere (068), keep their fields separable, and add a line to the terms saying
the OSM- and OFF-derived parts are available under ODbL on request.

## 3. Paying contributors (the 500 € boost)

- Money or gift cards given for work (scanning prices) are likely **income for the recipient** in Portugal
  (in kind for gift cards). Small, occasional amounts may fall under simplified rules, but this needs an
  **accountant's answer** before step 124, including whether you need to report the payments.
- Prizes "for merit" (top contributor) may be treated differently from per-price payments.
- **Recommendation:** keep step 124 blocked until an accountant confirms how to pay (cash vs gift cards) and what to report.

## Decision (owner, 2026-12-04)
- [x] Part 2 publishes **community prices only**; online prices stay a private, per-person tool.
- [x] Online prices are **revisited later**: check (with a lawyer) whether they may be shown for an immediate comparison.
  If not, the alternative is to **ask people in the store for the current price** (see the follow-up issue).
- [x] Credit OSM and OFF everywhere; offer the derived parts under ODbL on request.
- [ ] Boost payouts (#124): the method is **decided later**; ask an accountant first.

## Sources
- DL 122/2000 (consolidated, Universidade de Coimbra): https://www.uc.pt/site/assets/files/475840/20000704_dl_122_proteccao_juridica_das_bases_de_dados.pdf
- WIPO Lex entry for DL 122/2000: https://www.wipo.int/wipolex/en/legislation/details/3555
- EU "Your Europe" on database protection: https://europa.eu/youreurope/business/running-business/intellectual-property/database-protection/index_pt.htm
- Lei 11/2023 (art. 11 offence also covers the art. 12 right): https://diariodarepublica.pt/dr/detalhe/lei/11-2023-210531713
- Innoweb (C-202/12) summary: https://www.ifj.org/media-centre/news/detail/category/authors-rights/article/use-of-meta-search-engine-for-data-scraping-infringes-eu-database-right-decides-cjeu
- Ryanair v PR Aviation (C-30/14): https://www.pinsentmasons.com/out-law/news/website-operators-can-prohibit-screen-scraping-of-unprotected-data-via-terms-and-conditions-says-eu-court-in-ryanair-case
- ODbL text and FAQ: https://opendatacommons.org/faq/licenses ; https://interoperable-europe.ec.europa.eu/licence/odc-open-database-license-odbl
- OSM on derivative databases vs produced works: https://wiki.openstreetmap.org/wiki/Open_Data_License/Use_Cases
