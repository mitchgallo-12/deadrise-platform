// Single-stroke drawings for the helm, in the manner of a pen that never
// leaves the page. Each path is measured as length 1 so CSS can draw it in.
// Plain SVG, drawn on the server, hidden from screen readers.

type Art = { viewBox: string; paths: string[] };

const WATER = "M0 98 C40 94 80 102 120 98 S200 94 240 98 S300 102 320 97";

const ART = {
  // A sportfish convertible: flybridge, tower and outriggers.
  convertible: {
    viewBox: "0 0 320 104",
    paths: [
      "M12 66 L16 84 C90 90 200 88 268 78 C290 74 304 64 314 50 C250 56 140 62 12 66",
      "M84 64 L92 44 L214 42 L240 57 L246 51 L306 49",
      "M104 52 C140 51 170 51 200 51",
      "M108 44 L114 32 L188 32 L196 43",
      "M124 32 L132 8 L168 8 L176 32",
      "M150 32 Q100 14 34 6",
      WATER,
    ],
  },
  // An express cruiser: low windscreen sweeping back under a hardtop.
  express: {
    viewBox: "0 0 320 104",
    paths: [
      "M12 64 L16 84 C90 90 200 88 268 78 C290 74 304 64 314 50 C250 56 140 62 12 64",
      "M70 63 C82 56 102 50 132 46 L192 44 L226 57",
      "M120 47 L130 34 L190 33 L198 44",
      "M150 52 C170 51 186 51 204 52",
      WATER,
    ],
  },
  // A centre console: T-top, leaning post and outboards on the transom.
  console: {
    viewBox: "0 0 320 104",
    paths: [
      "M16 60 L20 82 C100 88 210 86 270 76 C292 72 306 60 314 46 C240 52 140 56 16 60",
      "M142 57 L148 40 L186 40 L190 56 M148 40 L154 30 L182 30 L186 40",
      "M134 57 L138 16 M196 56 L192 16 M122 16 C150 13 180 13 208 15",
      "M106 58 L108 44 L122 44",
      "M18 62 L8 60 L6 84 L14 90 M26 61 L18 61",
      WATER,
    ],
  },
  // Bow-on section through a hull: the V of the deadrise and its angle.
  section: {
    viewBox: "0 0 200 130",
    paths: [
      "M22 34 C70 28 130 28 178 34",
      "M22 34 L30 76 L100 112 L170 76 L178 34",
      "M30 76 L22 80 M170 76 L178 80",
      "M100 112 L162 112",
      "M150 112 A50 50 0 0 0 144.5 89.1",
      "M0 92 C50 88 150 96 200 91",
    ],
  },
  // A sounding lead on its line, the marks tied in, the seabed under it.
  lead: {
    viewBox: "0 0 120 150",
    paths: [
      "M60 0 C57 28 64 58 60 92",
      "M54 24 L66 22 M54 44 L66 44 M55 64 L65 64",
      "M60 92 m-4 0 a4 4 0 1 0 8 0 a4 4 0 1 0 -8 0",
      "M53 96 L67 96 L71 132 C71 138 49 138 49 132 Z",
      "M0 144 C30 140 90 148 120 142",
    ],
  },
  // A shop's signature, ruled underneath.
  signature: {
    viewBox: "0 0 200 90",
    paths: [
      "M10 62 C18 24 42 18 40 48 C38 74 20 70 30 50 C44 24 58 56 70 46 C80 36 86 60 96 50 C106 40 112 58 126 48 C140 38 150 54 168 44 C176 40 182 42 188 38",
      "M8 78 C60 74 130 76 192 72",
    ],
  },
  // A deck cleat, the weight the brand is meant to carry.
  cleat: {
    viewBox: "0 0 200 80",
    paths: [
      "M14 34 C30 26 60 28 72 36 L128 36 C140 28 170 26 186 34 C176 42 150 44 128 44 L72 44 C50 44 24 42 14 34",
      "M80 44 L86 60 M120 44 L114 60",
      "M58 62 C90 60 110 60 142 62",
    ],
  },
} satisfies Record<string, Art>;

export type ArtName = keyof typeof ART;

export function LineArt({ name, className = "" }: { name: ArtName; className?: string }) {
  const art = ART[name];
  return (
    <svg className={`line-art ${className}`} viewBox={art.viewBox} aria-hidden focusable="false">
      {art.paths.map((d, i) => (
        <path key={i} d={d} pathLength={1} style={{ animationDelay: `${i * 0.18}s` }} />
      ))}
    </svg>
  );
}

/** The drawing for a boat, by the hull type the owner gave. */
export function hullArt(type: string | null | undefined): ArtName {
  const t = (type ?? "").toLowerCase();
  if (t.includes("console") || t.includes("walkaround") || t.includes("skiff")) return "console";
  if (t.includes("express") || t.includes("cruiser")) return "express";
  return "convertible";
}
