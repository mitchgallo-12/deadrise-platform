# USCG data checks

Reviews of the Coast Guard vessel data before it goes into print. The import
itself is `scripts/uscg-import.ts`; these files record what an editor checked
afterwards and why.

## inferred-builders-review-2026-12.csv

The December 2026 MVUS file left the builder blank on 108 Carolina sportfish
hulls. We filled each one from the first three characters of its HIN, the
manufacturer identification code (MIC), and labelled it "(inferred from HIN)".
This file records the check of each of those 108.

**How each hull was checked**

1. **Who holds the code.** The MIC was looked up in the Coast Guard's MIC
   database (uscgboating.org). Where the Coast Guard's own page for a code
   could not be found, a mirror of the same database (carwhere.com) was used,
   and the `evidence` column says so.
2. **Does the code mean that builder in our own data.** For every code, other
   hulls in the same MVUS file are documented with the builder's name by the
   Coast Guard (12 to 67 hulls per code). The inferred hull's serial number was
   checked against that builder's run of serials and years.
3. **HIN date code.** The last four characters were checked against the
   registered build year.
4. **Public listings.** Matches from the YachtWorld hull-match list and a few
   press mentions are given where they exist. Most of these hulls have no public
   listing, so this step adds little.

**Result: 106 confirmed, 2 unverified, none changed to another builder.**

| Status | What it means |
| --- | --- |
| confirmed | The code is registered to that builder and the serial fits the builder's own documented run. `builder` holds the name to print. |
| unverified | The code points to a builder but the record contradicts it. `builder` is blank; print "builder unknown" until the owner or yard confirms. |

The two unverified hulls:

- **AMANTE** (1359087, 2025, 57 ft, IBR57009E525). IBR is Island Boat Works of
  Hatteras, out of business since 2013, and every other IBR hull uses a 000xx
  serial.
- **DUN AENGUS** (663341, 1983, 43.5 ft, JCM43005M84A). JCM is Shearline
  Boatworks, registered 2002, but the official number was issued around 1983.

Notes on confirmed hulls flag oddities that do not change the builder: six
irregular HIN date codes (common when a custom hull sits for years before it is
finished), a repeated Chadwick serial, and one Winter serial outside its usual
pattern.

`supabase/scripts/2026-12-inferred-builder-review.sql` writes these results
into the live builder observations.

## davis-builder-names-2026-12.csv

The Coast Guard file spells Buddy Davis's companies 20 ways. This maps each
spelling to its maker and company era:

- **Davis Boat Works, 1973-1984**, Wanchese (MIC DBL). Includes "Thicket Lump
  Enterprises T/A Davis Boat Works"; Thicket Lump is in Wanchese.
- **Davis Yachts Inc, 1985-1993**, Wanchese and Elizabeth City (MIC DYW).
- **Davis Boatworks Inc, 1993-2003**, Wanchese (MIC DBF). Davis reorganised
  into this smaller company in 1993 (Virginian-Pilot, June 1995). Two HINs in
  this group start DBW, which is Dargel Boat Works of Texas, but their serials
  fill gaps in the DBF runs, so they are typos for DBF.

All of these are Buddy Davis. The one other Davis shop nearby, Davis Custom
Boatworks of Newport NC (MIC DVS, registered 2023), has no hulls in this file.
"Davies Yachts of Hyannis" is a different builder and must not be merged with
Davis.
