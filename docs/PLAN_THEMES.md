# Plan: themes

Say who you want to dress like ("a tech person", "finance professional", "uni student", "old money") and get what those people really wear, down to the brands, from today's deals.

## Where it stands today

Tested on 26 December 2026 against a fresh copy of all 15 shops (about 15,700 items):

- "Dress like a tech person", "uni student" and "finance professional" all return the same generic smart casual outfit: a linen shirt, a Fair Isle knit, a blazer and boat shoes. Only "old money" is understood.
- Looks were judged on garment words ("cable", "loafer"). Brands play no part, though they define these themes.
- Key brands are missing. There is no Arc'teryx, lululemon or Allbirds, and only 6 Patagonia items.
- Puffer and fleece vests are filed under Tailoring with suit waistcoats, so a finance outfit could not ask for one.

## What each theme means

Evidence is **good** (several sources agree), **some** (one or two, or anecdotal) or **ours** (an editorial guess to confirm). Most sources are style guides and journalism, not surveys.

| Theme | Pieces | Brands | Evidence |
| --- | --- | --- | --- |
| Tech | Shell or light insulated jacket, fleece or vest, plain tee, technical trousers, runners | Arc'teryx, Patagonia; also lululemon, The North Face, Allbirds, On, Salomon, HOKA | Arc'teryx and Patagonia good; lululemon and The North Face from the person's brief; the rest ours |
| Finance | Blue or white shirt, navy or grey trousers or chinos, fleece or quilted vest, suit or blazer, loafers or Chelsea boots | Patagonia, Charles Tyrwhitt, BOSS; also R.M. Williams, M.J. Bale | Pieces, Patagonia, Charles Tyrwhitt and BOSS good or some; R.M. Williams some (one social post); M.J. Bale ours |
| Old money | Navy blazer, Oxford shirt, cable or cashmere knit, chinos, penny loafers | Polo Ralph Lauren, Barbour; also Gant, G.H. Bass, Sebago, Brooks Brothers | Pieces and first two good; the rest ours |
| Uni student | Hoodie, boxy tee, baggy or straight jeans, retro sneakers | adidas Originals, New Balance, Nike, Converse, Vans, Dr Martens; also Carhartt WIP, Levi's | Pieces and sneakers good, but from US guides; the rest ours |
| Creative | Black, grey and white; boxy shirt, work jacket, wide trousers, plain leather shoes | COS, Carhartt WIP; also Arket, Bassike, Assembly Label | COS good; Carhartt some; the rest ours |
| Outdoors | Technical shell, puffer, utility trousers, trail shoes | Arc'teryx, Salomon, The North Face, HOKA, Nike ACG; also Patagonia, Kathmandu | Good; the last two ours |

Main sources: [NPR on Silicon Valley, 2026](https://www.npr.org/transcripts/nx-s1-5943596), [NPR on the Patagonia vest](https://www.npr.org/2022/03/31/1089994672/patagonia-vest-tech-workers-san-francisco), [SF Standard on tech bros](https://sfstandard.com/2025/10/03/tech-bro-2-0-wrapped-final-report-new-breed-bro/), [Business Insider on Wall Street](https://www.aol.com/wall-street-finance-bros-wear-092401909.html), [CPA Australia on dress codes](https://intheblack.cpaaustralia.com.au/careers-and-workplace/workplace-dress-code), [Ape to Gentleman on old money](https://www.apetogentleman.com/best-old-money-brands-men/), [Student Beans on campus outfits](https://www.studentbeans.com/blog/us/back-to-school-outfits-for-college-students), [Cultured on architects](https://culturedmag.com/article/2026/10/02/architecture-fashion-how-to-dress-like-an-architect/), [Field Mag on gorpcore](https://www.fieldmag.com/articles/what-is-gorpcore-guide).

## Shops to add

These publish the free Shopify feed the app already reads. The counts come from the first 500 products only.

| Shop | Men's items on sale in the sample | For |
| --- | --- | --- |
| Arc'teryx | 31, such as the Beta Jacket at $520, was $660 | Tech, Outdoors |
| Patagonia | 24 | Tech, Finance |
| Salomon | 60 | Outdoors |
| Allbirds | 8 | Tech |
| Carhartt WIP | 19 | Uni, Creative |
| Universal Store | 33 | Uni |
| Find Your Feet | 125, including Nike ACG and Arc'teryx | Outdoors, Tech |

Added while building, since you asked for more brands: Kathmandu, General Pants, Up There, Highs and Lows and Assembly Label. The tier list gained 80 brands, with Arc'teryx at A, lululemon at B and Allbirds at C.

lululemon, R.M. Williams and The North Face refused or lack the feed. We don't work around a refusal: R.M. Williams and The North Face still come through THE ICONIC and David Jones, and lululemon through the optional paid Serper search, as Country Road does. Culture Kings and Stüssy are left out: their samples gave no usable markdowns.

## Phase 1: the right stock

Add the shops, their brand spellings (Patagonia's feed also calls itself "PA") and tiers, and fix the filing mistakes the research found.

- [x] Puffer, fleece, quilted and insulated vests are Outerwear, and suit waistcoats stay Tailoring (unit test with real names)
- [x] Kathmandu's "Tight Shorts" is Shorts (unit test). Salomon's "Aerotrek 40" turned out to be a hiking bag, not a shoe: packs, wetsuits, ski boots and other sports gear are now left out (unit tests)
- [x] Unisex items marked for men are kept: Salomon tags most of its trail shoes for both (unit test)
- [x] Every new shop syncs into a scratch database with more than 0 men's items, each in under 200 seconds (command output: 22 to 4,438 items, the slowest in 60 seconds)
- [x] Every shop that sells its own label has one spelling and a tier (unit test)
- [x] With a Serper key, lululemon can be searched on request and shows as paid; without one, nothing is called (unit test with the fake client)

## Phase 2: themes that know brands

A new `themes.py` holds the table above as data: for each theme, the words that name it, its pieces, and its core and related brands. It works on brand and garment when you search, so nothing needs relabelling and no paid call is made.

A core brand lifts a piece the most and a related brand less. A piece from another brand can still fill a slot if it is the right garment, so a missing brand never leaves a gap.

- [x] "Dress like a tech person", "software engineer", "finance bro", "uni student" and "architect" each find their theme; "tech fleece" and "university stripe shirt" do not (unit tests)
- [x] Each theme returns a different outfit within budget from the same catalogue (unit test)
- [x] With a core and an unrelated brand's jacket at equal deal scores, the core brand wins (unit test)
- [x] A named garment still wins: "tech person, navy jacket" returns a navy jacket (unit test)
- [x] `GET /api/deals?theme=tech` returns only pieces that suit the theme, and `POST /api/outfit` accepts a theme (API tests)
- [x] Run on the real catalogue, at least 3 of the first Tech outfit's 5 pieces are from its brands at a $1,000 budget (command output)

## Phase 3: themes in the app

- **Outfit**: theme chips above looks, and typed themes are recognised.
- **Deals**: a Theme filter, with counts.
- **For You**: themes can be picked beside looks.
- Each result says why in one line, such as "Arc'teryx is a tech staple", and a theme lists its brands, so you can judge it.

- [x] Pick Tech in Outfit and in Deals and see its brands and reasons (end-to-end tests with a made-up shop)
- [x] A For You profile saved before this change still opens (unit test)
- [x] Light, dark and phone layouts match `docs/BRAND.md` (screenshots)
- [x] `docs/SPEC.md`, `docs/STATUS.md` and `README.md` describe themes

## Phase 4: any theme you can type

For a theme we have not written ("Melbourne barista", "yacht owner"), the existing optional Claude reading also names the brands. It is cached per brief and shown as paid. Without a key, the app says it doesn't know the theme and offers the ones it does, in place of today's silent smart casual.

- [x] A fake client's brands lift those brands in the outfit, and asking again makes no second call (unit tests)
- [x] Without a key, an unknown theme shows the known themes (end-to-end test)
- [x] `npm run check` passes

## Not in this plan

- Checking trends on a schedule: themes are edited by hand
- Letting you edit a theme's brands in the app; moving a brand in Brands still changes its score
