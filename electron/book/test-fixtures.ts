/**
 * Test fixtures for WS-C tests (not used at runtime).
 */

import AdmZip from "adm-zip";

/** Minimal EPUB 2 with the given chapter bodies (xhtml body inner html). */
export function makeEpub(file: string, bodies: string[], titles?: string[]): string {
  const zip = new AdmZip();
  zip.addFile("mimetype", Buffer.from("application/epub+zip"));
  zip.addFile("META-INF/container.xml", Buffer.from(
    `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">` +
    `<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`,
  ));
  const items = bodies.map((_, i) => `<item id="ch${i}" href="text/ch${i}.xhtml" media-type="application/xhtml+xml"/>`).join("");
  const spine = bodies.map((_, i) => `<itemref idref="ch${i}"/>`).join("");
  zip.addFile("OEBPS/content.opf", Buffer.from(
    `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="2.0"><metadata/>` +
    `<manifest>${items}</manifest><spine>${spine}</spine></package>`,
  ));
  bodies.forEach((b, i) => {
    const title = titles?.[i] ?? `Chapter ${i + 1}`;
    zip.addFile(`OEBPS/text/ch${i}.xhtml`, Buffer.from(
      `<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>${title}</title></head><body>${b}</body></html>`,
    ));
  });
  zip.writeZip(file);
  return file;
}

/** Files of an EPUB, by path inside `OEBPS/`; every `text/*.xhtml` body is wrapped and spined. */
function writeEpub(file: string, version: "2.0" | "3.0", chapters: { name: string; title: string; body: string }[], extra: { path: string; data: Buffer; type: string }[] = []): string {
  const zip = new AdmZip();
  zip.addFile("mimetype", Buffer.from("application/epub+zip"));
  zip.addFile("META-INF/container.xml", Buffer.from(
    `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">` +
    `<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`,
  ));
  const items = [
    ...chapters.map((c, i) => `<item id="c${i}" href="text/${c.name}.xhtml" media-type="application/xhtml+xml"/>`),
    ...extra.map((x, i) => `<item id="x${i}" href="${x.path}" media-type="${x.type}"/>`),
  ].join("");
  zip.addFile("OEBPS/content.opf", Buffer.from(
    `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="${version}"><metadata/>` +
    `<manifest>${items}</manifest><spine>${chapters.map((_, i) => `<itemref idref="c${i}"/>`).join("")}</spine></package>`,
  ));
  for (const c of chapters) {
    zip.addFile(`OEBPS/text/${c.name}.xhtml`, Buffer.from(
      `<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">` +
      `<head><title>${c.title}</title></head><body>${c.body}</body></html>`,
    ));
  }
  for (const x of extra) zip.addFile(`OEBPS/${x.path}`, x.data);
  zip.writeZip(file);
  return file;
}

const filler = (tag: string, n: number, from = 0) =>
  Array.from({ length: n }, (_, i) =>
    `<p>${tag} ${from + i + 1}. The harbour lights burned low, and the tide whispered against the stones while the watch changed on the wall above the town.</p>`).join("");

/** A small landscape, as an SVG file (illustrations). */
const picture = (sky: string, sea: string) => Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800" viewBox="0 0 1200 800"><rect width="1200" height="800" fill="${sky}"/>` +
  `<circle cx="880" cy="230" r="90" fill="#f5e6b8"/><path d="M0 520 L260 330 L460 500 L700 300 L1200 560 V800 H0Z" fill="#3c4a5e"/>` +
  `<rect y="590" width="1200" height="210" fill="${sea}"/></svg>`,
);

/**
 * A book with everything `shared/pipeline/links.ts` resolves (tests and the UI harness):
 * EPUB 2 notes (a separate notes file, `<sup>` markers, `<li>` notes without `<p>`), EPUB 3 notes
 * (`epub:type`), cross-references, external and hostile urls, and two illustrations.
 */
export function makeLinkedEpub(file: string): string {
  const wall = Array.from({ length: 16 }, (_, i) => `Sentence ${i + 1} of a long unbroken paragraph describes the slow turning of the harbour lamp above the sleeping town.`);
  wall[9] += `<a href="notes.xhtml#fn3"><sup>3</sup></a>`;
  return writeEpub(file, "3.0", [
    { name: "ch1", title: "The Keeper", body:
      `<h1>The Keeper</h1>${filler("Opening", 2)}` +
      `<p>The keeper lit the lamp at six<a id="r1" href="notes.xhtml#fn1"><sup>1</sup></a> and wrote it in the <em>log</em><a id="r2" href="notes.xhtml#fn2">[2]</a>, as always.</p>` +
      `<p>A café stood by the quay. Mira’s “naïve” cousin waited there.</p>` +
      `<p>${wall.join(" ")}</p>` +
      `<p>First line of the letter<br/>second line, signed at the pier<a href="notes.xhtml#fn4">*</a><br/>last line.</p>${filler("Watch", 30)}` },
    { name: "ch2", title: "The Chart", body:
      `<h1>The Chart</h1><p>The chart was older than the town.<a epub:type="noteref" id="nr1" href="#n1">1</a> The story of the storm is told in <a href="ch4.xhtml#harbour">the harbour chapter</a>, ` +
      `and the <a href="ch4.xhtml">whole of it</a> is worth reading.</p>` +
      `<p>See <a href="https://example.com/charts?x=1&amp;y=2">the chart archive</a>, not <a href="javascript:alert(1)">this</a>, ` +
      `<a href="file:///etc/passwd">this</a>, <a href="mailto:a@example.com">this</a> or <a href="#missing">that</a>.</p>` +
      `<figure><img src="../img/chart.svg" alt="The old chart of the bay"/><figcaption>The old chart of the bay</figcaption></figure>${filler("Chart", 24)}` +
      `<p><img src="../img/storm.svg" alt="Storm over the point"/></p>` +
      `<aside epub:type="footnote" id="n1"><p>1. Drawn before the wall was built. <a epub:type="backlink" href="#nr1">↩</a></p><p>Its maker signed it only with a gull.</p></aside>` },
    { name: "ch3", title: "The Crossing", body: `<h1>The Crossing</h1>${filler("Crossing", 40)}` },
    { name: "ch4", title: "The Harbour", body:
      `<h1>The Harbour</h1>${filler("Harbour", 40)}<p id="harbour">The storm came in from the west on the third night, and the lamp went out.</p>${filler("Harbour", 20, 40)}` },
    { name: "ch5", title: "The Return", body: `<h1>The Return</h1>${filler("Return", 40)}` },
    { name: "notes", title: "Notes", body:
      `<h1>Notes</h1><p id="fn1"><a href="ch1.xhtml#r1">1</a>. By the <i>old</i> clock, which ran slow.</p>` +
      `<ol><li id="fn2"><a href="ch1.xhtml#r2">2</a>. The log is lost.</li><li id="fn3">Some say the lamp never turned.</li></ol>` +
      `<p><a id="fn4"></a>* The pier burned down later.</p>` },
  ], [
    { path: "img/chart.svg", data: picture("#8fb3c9", "#456b84"), type: "image/svg+xml" },
    { path: "img/storm.svg", data: picture("#4a5568", "#1f2b3a"), type: "image/svg+xml" },
  ]);
}
