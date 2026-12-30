/* Boundary behaviour of the Cloning & PCR tools, driven in a browser.
 *
 * The unit tests cover the arithmetic and the smoke test covers that every page renders. Neither
 * touches what a tool does when a field holds a zero, a negative number or a paste full of stray
 * letters - which is where a tool silently prints NaN, or quietly drops half a sequence. This
 * drives each one into those states and insists on a message, and on no NaN anywhere on the page.
 *
 * Where a shared library already rejects an input, the message asserted here is the library's: the
 * point is what the user is shown, not which layer produced it.
 */
import { chromium } from "playwright";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
const t = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json" };
const srv = createServer(async (q, r) => { try { const f = path.join(process.cwd(), decodeURIComponent(q.url.split("?")[0]));
  r.writeHead(200, { "content-type": t[path.extname(f)] || "application/octet-stream" }); r.end(await readFile(f)); }
  catch { if (!r.headersSent) r.writeHead(404); r.end(); } });
await new Promise((x) => srv.listen(0, x));
const base = "http://127.0.0.1:" + srv.address().port;
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
let bad = 0;
const open = async (slug) => {
  const p = await b.newPage();
  p.on("pageerror", (e) => { console.log(`  !! ${slug} pageerror: ${e.message}`); bad++; });
  // The molarity, dilution and serial dilution calculators are tabs of one suite page.
  const SUITE_TABS = ["molarity", "dilution", "serial-dilution"];
  const url = slug === "index" ? `${base}/index.html` : SUITE_TABS.includes(slug)
    ? `${base}/solution-dilution-calculator.html#/solution-dilution?tab=${slug}` : `${base}/${slug}-calculator.html`;
  await p.goto(url, { waitUntil: "networkidle" });
  await p.waitForTimeout(500);
  return p;
};
const body = async (p) => (await p.innerText("body")).replace(/\s+/g, " ");
const check = (slug, label, text, want) => {
  const nan = /NaN|Infinity|undefined/.test(text);
  const ok = want.test(text) && !nan;
  if (!ok) { console.log(`  !! ${slug} / ${label}: ${nan ? "NaN/undefined on page" : "no guard"}`); bad++; }
  else console.log(`  ok ${slug} / ${label}`);
};

// ligation: zero length (divides), zero mass, negative concentration
let p = await open("ligation");
const fill = async (page, sel, v) => { await page.fill(sel, v); await page.waitForTimeout(250); };
const inputs = await p.locator(".field input[type=number], .field input").all();
const fillL = async (page, label, v) => { await page.getByRole("textbox", { name: label, exact: true }).fill(v); await page.waitForTimeout(250); };
await fillL(p, "Vector length (bp)", "0");
check("ligation", "vector length 0", await body(p), /greater than zero/i);
await fillL(p, "Vector length (bp)", "5400");
await fillL(p, "Vector mass (ng)", "-50");
check("ligation", "negative vector mass", await body(p), /greater than zero/i);
await fillL(p, "Vector mass (ng)", "50");
check("ligation", "formula bar present", await body(p), /Insert \(ng\) = vector 50 ng/);
await p.close();

// blot-composer: demo blots, splice divider alert and the recorded crop numbers
p = await open("blot-composer");
check("blot-composer", "empty state asks for images", await body(p), /Load the demo blots/i);
await p.getByRole("button", { name: "Load demo blots" }).click();
await p.waitForTimeout(500);
check("blot-composer", "demo panel records crop and linear numbers", await body(p), /crop x=\d+, y=\d+, w=\d+, h=\d+; whole-image linear brightness \+0, contrast x1\.00/);
const blotImgs = await p.locator(".fig-stage svg image").count();
if (blotImgs !== 2) { console.log(`  !! blot-composer / expected 2 strips in the panel, got ${blotImgs}`); bad++; }
else console.log("  ok blot-composer / two strips drawn");
await p.getByLabel("Splice after lane(s)").first().fill("2");
await p.getByLabel("Non-adjacent lanes joined: draw splice divider").first().check();
await p.waitForTimeout(400);
check("blot-composer", "splice raises the journal alert", await body(p), /visible divider where non-adjacent lanes are spliced/);
if (await p.locator(".fig-stage svg line[stroke-dasharray]").count() < 1) { console.log("  !! blot-composer / no dashed divider drawn"); bad++; }
else console.log("  ok blot-composer / dashed divider drawn");
await p.getByLabel("Crop width").first().fill("0");
await p.waitForTimeout(400);
check("blot-composer", "a zero crop width is clamped, not NaN", await body(p), /Crop x, y, w, h/i);
await p.close();

// pcr-mix: zero reactions, over-filled reaction
p = await open("pcr-mix");
await fillL(p, "Reactions", "0");
check("pcr-mix", "zero reactions", await body(p), /whole number of 1 or more/i);
await fillL(p, "Reactions", "10");
await p.getByRole("group", { name: "Reaction volume" }).getByRole("button", { name: "Custom" }).click();
await fillL(p, "Reaction volume", "2");
// masterMix itself rejects this, so the message is the library's, not the tool's.
check("pcr-mix", "components exceed reaction volume", await body(p), /add up to more than the reaction volume/i);
await fillL(p, "Reaction volume", "25");
await fill(p, '.component-row input >> nth=1', "-3");
check("pcr-mix", "negative component volume", await body(p), /volume of zero or more/i);
await p.close();

// transformation efficiency + oligo + dimer + restriction + primer designer + gibson + plasmid map
p = await open("oligo");
await p.fill("textarea", ">header\nACGT ACGTXZ");
await p.waitForTimeout(400);
check("oligo", "stray letters refused", await body(p), /unexpected letter/i);
await p.fill("textarea", "ATGGCGTCTAGCCTGAAGGTCTGCGTAACCGGA");
await p.waitForTimeout(400);
check("oligo", "formula bar present", await body(p), /Tm = .* C for 33 nt/);
await p.close();

p = await open("restriction");
await p.fill("textarea", ">plasmid\nGAATTCxxxGGATCC");
await p.waitForTimeout(400);
check("restriction", "stray letters reported", await body(p), /not nucleotide codes/i);
await p.close();

p = await open("plasmid-map");
await p.getByLabel("Total Length (bp)", { exact: true }).fill("0");
await p.waitForTimeout(250);
check("plasmid-map", "zero plasmid size", await body(p), /cannot be drawn/i);
await p.close();

p = await open("gibson");
await p.waitForTimeout(400);
check("gibson", "formula bar on defaults", await body(p), /Gibson primers: \d+ bp vector homology/);
await p.close();

p = await open("primer-designer");
await p.waitForTimeout(1200);
check("primer-designer", "formula bar on defaults", await body(p), /Top pair: forward \d+ nt/);
await p.close();

p = await open("dimer");
await p.waitForTimeout(400);
check("dimer", "renders with defaults", await body(p), /hairpin|dimer/i);
await p.close();


// ---- Sequences ----
p = await open("codon-opt");
await p.fill("textarea", ">p\nMKVLZZ");
await p.click("button:has-text('Optimize')");
await p.waitForTimeout(400);
// Z has no codon in either table; it used to come out as NNN with nothing said.
check("codon-opt", "residue with no codon", await body(p), /not nucleotide codes|No codon for/i);
await p.fill("textarea", "MKVLAA");
await p.click("button:has-text('Optimize')");
await p.waitForTimeout(400);
check("codon-opt", "formula bar present", await body(p), /Codon optimisation .*6 residues x 3 = 18 bp/);
await p.close();

p = await open("crispr");
await p.fill("textarea", "ACGTACG");
await p.waitForTimeout(400);
check("crispr", "sequence shorter than a guide", await body(p), /guide plus its PAM is 23 bases/i);
await p.fill("textarea", "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAA");
await p.waitForTimeout(400);
check("crispr", "no PAM in the target", await body(p), /No NGG PAM/i);
await p.close();

p = await open("sequence-converter");
await p.fill("textarea", "ACGUACGU");
await p.waitForTimeout(400);
check("sequence-converter", "RNA read as DNA", await body(p), /read as RNA/i);
await p.fill("textarea", "ACGTxxACGT");
await p.waitForTimeout(400);
check("sequence-converter", "stray letters reported", await body(p), /not nucleotide codes/i);
await p.close();

p = await open("msa-viewer");
await p.fill("textarea", ">a\nACGTACGT\n>b\nACGT");
await p.waitForTimeout(400);
check("msa-viewer", "unequal rows refused as an alignment", await body(p), /not an aligned block/i);
await p.fill("textarea", ">a\nACGTACGT\n>b\nACGTACGA");
await p.waitForTimeout(400);
check("msa-viewer", "identity in the formula bar", await body(p), /Identity to a over 8 columns/);
await p.close();

p = await open("ab1-viewer");
await p.waitForTimeout(900);
check("ab1-viewer", "read summary in the formula bar", await body(p), /Sanger read .*calls, mean quality/);
await p.close();


// ---- DNA, RNA & protein ----
p = await open("nucleic-acid");
await fill(p, ".field input >> nth=0", "0.02");
check("nucleic-acid", "A260 below the linear range", await body(p), /below 0\.05, where the reading is mostly instrument noise/i);
await fill(p, ".field input >> nth=0", "2.4");
check("nucleic-acid", "A260 above the linear range", await body(p), /beyond the linear range/i);
await fill(p, ".field input >> nth=0", "0.8");
check("nucleic-acid", "formula bar present", await body(p), /Concentration = A260 0\.8 x \d+ ng\/uL per A260/);
await p.close();

p = await open("copy-number");
await fill(p, ".field input >> nth=0", "0");
check("copy-number", "zero template length", await body(p), /positive values/i);
await fill(p, ".field input >> nth=0", "5000");
// U.AMOUNT, not U.MOLES: the wrong table used to blank the whole tool.
check("copy-number", "moles row renders", await body(p), /Moles of template/);
check("copy-number", "formula bar present", await body(p), /Copies = mass .* x 6\.022e23/);
await p.close();

p = await open("protein-mw");
await p.fill("textarea", ">p\nMKVLBBB");
await p.waitForTimeout(400);
check("protein-mw", "residue with no mass", await body(p), /not nucleotide codes|no mass in this table/i);
await p.fill("textarea", "MKVLAAGG");
await p.waitForTimeout(400);
check("protein-mw", "no Trp or Tyr for A280", await body(p), /cannot be quantified by A280/i);
await p.close();

p = await open("gel-densitometry");
await p.getByRole("button", { name: "Paste CSV/TSV" }).click();
await p.fill("textarea.dt-text", ["L1\tControl\tTarget\t255\t0", "L1\tControl\tGAPDH\t200\t0", "L2\tControl\tTarget\t250\t0", "L2\tControl\tGAPDH\t198\t0",
  "L3\tTreated\tTarget\t255\t0", "L3\tTreated\tGAPDH\t201\t0", "L4\tTreated\tTarget\t254\t0", "L4\tTreated\tGAPDH\t199\t0"].join("\n"));
await p.waitForTimeout(500);
check("gel-densitometry", "saturated bands", await body(p), /saturated/i);
await p.close();

p = await open("qpcr");
const cell = (label, n) => p.getByLabel(label + " Rep " + n, { exact: true });
const CT = "Control \u2014 Target Gene Ct (replicates)";
await cell(CT, 1).fill("38.1");
await cell(CT, 2).fill("38.4");
await cell(CT, 3).fill("38.0");
// The result updates live from the Ct grid; a change event commits the edit at once.
await cell(CT, 3).dispatchEvent("change");
await p.waitForTimeout(500);
check("qpcr", "Ct beyond the limit of detection", await body(p), /above 35/i);
check("qpcr", "formula bar present", await body(p), /\u0394\u0394Ct = .*fold = 2/);
// One Excel-style grid: three Rep columns by default, + adds Rep 4, x removes it, a pasted block fills rows and columns.
{
  const cols = () => p.locator(".qpcr-grid thead th.qpcr-g-col");
  check("qpcr", "three replicate columns by default", String(await cols().count()), /^3$/);
  await p.locator(".qpcr-col-add").click();
  check("qpcr", "plus adds Rep 4", String(await cols().count()), /^4$/);
  await p.locator(".qpcr-col-del").click();
  check("qpcr", "x removes the extra replicate", String(await cols().count()), /^3$/);
  await cell(CT, 1).evaluate((el) => {
    const dt = new DataTransfer(); dt.setData("text", "25.1\t25.2\t25.3\t25.4\n18.1\t18.2\t18.3\t18.4");
    el.focus(); el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  await p.waitForTimeout(400);
  check("qpcr", "pasted block fills two rows and four columns", String(await cols().count()) + " " + await p.locator('input[name="ct-control-target"]').inputValue() + " | " + await p.locator('input[name="ct-control-reference"]').inputValue(), /^4 25\.1, 25\.2, 25\.3, 25\.4 \| 18\.1, 18\.2, 18\.3, 18\.4$/);
  await cell(CT, 1).focus(); await p.keyboard.press("Enter");
  check("qpcr", "Enter moves down a row", await p.evaluate(() => document.activeElement.getAttribute("aria-label")), /Reference Gene Ct Rep 1$/);
  const geo = await p.evaluate(() => ({ over: document.documentElement.scrollWidth <= innerWidth, tab: getComputedStyle(document.querySelector(".qpcr-cell")).fontVariantNumeric }));
  check("qpcr", "no horizontal overflow, tabular numerals", String(geo.over) + " " + geo.tab, /^true .*tabular-nums/);
}

await p.close();

// Phone width: nothing in the qPCR card pushes the page wider than the viewport, even with every reference gene shown.
p = await open("qpcr");
await p.setViewportSize({ width: 390, height: 844 });
await p.click("button:has-text('+ Add Reference Gene')");
await p.click("button:has-text('+ Add Reference Gene')");
for (const side of ["Control", "Treatment"]) await p.locator(".field").filter({ has: p.locator("label", { hasText: new RegExp("^" + side + ".*Reference 2 Gene Ct") }) }).locator("input").fill("20.1, 20.0, 20.2");
await p.locator(".field").filter({ has: p.locator("label", { hasText: /^Control.*Reference 3 Gene Ct/ }) }).locator("input").fill("19.5, 19.6, 19.4");
await p.locator(".field").filter({ has: p.locator("label", { hasText: /^Treatment.*Reference 3 Gene Ct/ }) }).locator("input").fill("19.5, 19.4, 19.6");
await p.waitForTimeout(500);
const qOver = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth,
  wide: [...document.querySelectorAll(".fig-side input, .fig-side select")].filter((e) => e.offsetParent && e.getBoundingClientRect().right > window.innerWidth + 1).length }));
check("qpcr", "390x844 has no horizontal overflow", String(qOver.sw <= qOver.cw && qOver.wide === 0), /^true$/);
check("qpcr", "reference stability and test shown", await body(p), /Reference stability \(M\)[\s\S]*Welch/);
await p.close();

// A worked-example link fills the inputs by label key and must calculate without a button press.
p = await open("qpcr");
await p.goto("about:blank");
await p.goto(`${base}/qpcr-calculator.html#/qpcr?control-target-gene-ct=24.1,24.0,23.9&control-reference-gene-ct=18.1,18.0,17.9&treatment-target-gene-ct=21.1,21.0,20.9&treatment-reference-gene-ct=18.0,18.1,17.9`, { waitUntil: "networkidle" });
await p.waitForTimeout(600);
check("qpcr", "URL params auto-calculate", await body(p), /8\.00/);
check("qpcr", "URL params fill Control Target by label", await p.locator("input[name=\"ct-control-target\"]").inputValue(), /^24\.1,24\.0,23\.9$/);
await p.close();

// Multi-gene plate analyzer: the example has one outlier well and one Undetermined well.
p = await open("qpcr-plate");
check("qpcr-plate", "replicate SD flagged", await body(p), /replicate SD .* above 0\.3/i);
check("qpcr-plate", "Undetermined flagged", await body(p), /Undetermined well/i);
check("qpcr-plate", "formula bar present", await body(p), /Reference = geometric mean of GAPDH, ACTB; calibrator = Control/);
await p.click("button:has-text('Exclude flagged wells')");
await p.waitForTimeout(300);
{
  const t = await body(p);
  if (/replicate SD .* above 0\.3|Undetermined well\(s\)/.test(t)) { console.log("  !! qpcr-plate / exclusion did not clear the flags"); bad++; }
  else console.log("  ok qpcr-plate / one-click exclusion clears the flags");
}
// Reference and calibrator are found by label text, never by position.
await p.locator(".fig-field").filter({ has: p.locator("span", { hasText: /^Calibrator sample$/ }) }).locator("select").selectOption("Drug A");
await p.waitForTimeout(300);
check("qpcr-plate", "calibrator change recalculates", await body(p), /calibrator = Drug A/);
await p.locator("label.fig-check").filter({ hasText: /^ACTB$/ }).locator("input").uncheck();
await p.waitForTimeout(300);
check("qpcr-plate", "single reference gene", await body(p), /Reference = GAPDH; calibrator = Drug A/);
await p.locator("label.fig-check").filter({ hasText: /^GAPDH$/ }).locator("input").uncheck();
await p.waitForTimeout(300);
check("qpcr-plate", "no reference gene is explained", await body(p), /at least one reference gene/i);
await p.getByRole("button", { name: "Paste CSV/TSV" }).click();
await p.getByLabel("Raw Ct table").fill("");
await p.waitForTimeout(300);
check("qpcr-plate", "empty paste is explained", await body(p), /Paste columns named Sample, Target and Ct/);
await p.close();

// Flow panel: channels are found by their label text, never by position.
p = await open("flow-panel");
check("flow-panel", "spillover matrix is drawn", await p.locator(".fig-stage svg").count() > 0 ? "svg" : "none", /svg/);
check("flow-panel", "FITC into PE flagged", await body(p), /FITC \u2192 PE spillover is about/);
check("flow-panel", "tandem alert shown", await body(p), /tandem dyes?/i);
check("flow-panel", "checklist shown", await body(p), /Compensation controls checklist/);
check("flow-panel", "formula bar present", await body(p), /6-colour panel: CD3-BV421/);
await p.getByLabel("Channel 2 fluorophore", { exact: true }).selectOption("AF488");
await p.getByLabel("Channel 1 fluorophore", { exact: true }).selectOption("AF488");
await p.waitForTimeout(300);
check("flow-panel", "same detector is an error", await body(p), /read in the same detector/);
await p.locator(".fig-check").filter({ hasText: /561 nm yellow-green laser/ }).locator("input").check();
await p.waitForTimeout(300);
check("flow-panel", "561 nm laser accepted", await body(p), /Panel score/);
await p.click("button:has-text('Add channel')");
await p.waitForTimeout(300);
check("flow-panel", "channel 7 appears", await p.getByLabel("Channel 7 antigen", { exact: true }).count() > 0 ? "yes" : "no", /yes/);
await p.close();

// Flow panel: click-to-edit spillover cells.
p = await open("flow-panel");
const cellFitcPe = p.locator('.fp-hit[aria-label^="Edit spillover FITC into PE"]');
check("flow-panel", "no reset button before an edit", String(await p.locator(".fp-reset").isVisible()), /false/);
await cellFitcPe.click();
await p.getByLabel("Spillover FITC into PE (percent)", { exact: true }).fill("2");
await p.keyboard.press("Enter");
await p.waitForTimeout(300);
check("flow-panel", "edited cell is marked as custom", await cellFitcPe.getAttribute("aria-label"), /2\.0% \(custom value\)/);
check("flow-panel", "tooltip names the model estimate", await cellFitcPe.locator("title").textContent(), /Custom value \(Model estimate: \d+%\)/);
check("flow-panel", "low user value drops the FITC to PE alert", await body(p), /1 spillover value was edited by hand/);
check("flow-panel", "FITC to PE alert is gone", String(/FITC \u2192 PE spillover is about/.test(await body(p))), /false/);
check("flow-panel", "reset button appears", String(await p.locator(".fp-reset").isVisible()), /true/);
check("flow-panel", "edit rides in the share field", await p.getByLabel("Spillover edits", { exact: true }).inputValue(), /FITC>PE=2/);
await cellFitcPe.click();
await p.getByLabel("Spillover FITC into PE (percent)", { exact: true }).fill("14");
await p.keyboard.press("Tab");
await p.waitForTimeout(300);
check("flow-panel", "blur commits and the 10% outline logic sees 14%", await body(p), /FITC \u2192 PE spillover is about 14% \(user value; model estimate/);
await cellFitcPe.click();
await p.getByLabel("Spillover FITC into PE (percent)", { exact: true }).fill("77");
await p.keyboard.press("Escape");
await p.waitForTimeout(200);
check("flow-panel", "Escape cancels", await cellFitcPe.getAttribute("aria-label"), /14%/);
await p.locator(".fp-reset").click();
await p.waitForTimeout(300);
check("flow-panel", "Reset edits restores the estimate", await body(p), /FITC \u2192 PE spillover is about \d+% \(estimate\)/);
check("flow-panel", "reset button hides again", String(await p.locator(".fp-reset").isVisible()), /false/);
await p.close();

p = await open("protein-wb");
await p.waitForTimeout(600);
check("protein-wb", "formula bar present", await body(p), /Standard curve: OD = /);
await p.close();

p = await open("batch-nucleic-acid-qc");
await p.waitForTimeout(500);
check("batch-nucleic-acid-qc", "purity summary alert", await body(p), /fall outside the purity band/i);
check("batch-nucleic-acid-qc", "formula bar present", await body(p), /uL of sample = \(target/);
await p.close();


// ---- Simulations & workflows ----
p = await open("lab-flow");
await p.waitForTimeout(900);
// The digest preset is the default: eight blocks, seven wires, and a gel at the end.
const nodeCount = await p.locator("g.flow-node").count();
if (nodeCount !== 8) { console.log(`  !! lab-flow / preset blocks: expected 8, got ${nodeCount}`); bad++; }
else console.log("  ok lab-flow / preset loads its blocks");
const wireCount = await p.locator("path.flow-wire").count();
if (wireCount !== 7) { console.log(`  !! lab-flow / preset wires: expected 7, got ${wireCount}`); bad++; }
else console.log("  ok lab-flow / preset loads its wires");
check("lab-flow", "virtual gel rendered", await body(p), /Gel|Final volume/);
// The digest preset must actually digest: two fragments on the gel, not the uncut plasmid.
const bands = await p.locator(".flow-gel rect").count();
check("lab-flow", "the digest produced fragments", await body(p), /3400 bp[\s\S]*2000 bp|2000 bp[\s\S]*3400 bp/);
if (bands < 8) { console.log(`  !! lab-flow / gel lanes: only ${bands} rects drawn`); bad++; }
else console.log("  ok lab-flow / ladder and sample lanes drawn");
check("lab-flow", "heat inactivation reported", await body(p), /inactivated/i);
check("lab-flow", "formula bar present", await body(p), /Flow \(\d+ steps, run in order/);

// Dragging a block must move it, and must not create or lose a wire.
const firstBox = await p.locator("g.flow-node").first().boundingBox();
await p.mouse.move(firstBox.x + 60, firstBox.y + 30);
await p.mouse.down();
await p.mouse.move(firstBox.x + 160, firstBox.y + 90, { steps: 6 });
await p.mouse.up();
await p.waitForTimeout(300);
const movedBox = await p.locator("g.flow-node").first().boundingBox();
if (Math.abs(movedBox.x - firstBox.x) < 20) { console.log("  !! lab-flow / dragging a block did not move it"); bad++; }
else console.log("  ok lab-flow / a block can be dragged");
if ((await p.locator("path.flow-wire").count()) !== 7) { console.log("  !! lab-flow / dragging changed the wiring"); bad++; }
else console.log("  ok lab-flow / dragging leaves the wiring alone");

// A plain click on a block must leave the editing panel open. It used to appear and vanish in the
// same gesture, because the click bubbled to the canvas, which cleared the selection.
const target = await p.locator("g.flow-node").nth(1).boundingBox();
await p.mouse.click(target.x + 60, target.y + 30);
await p.waitForTimeout(350);
const panelFields = await p.locator(".flow-panel input, .flow-panel select").count();
if (panelFields < 2) { console.log(`  !! lab-flow / clicking a block left ${panelFields} fields in the panel`); bad++; }
else console.log("  ok lab-flow / a plain click keeps the editing panel open");
// And typing into a field must survive the redraw that follows.
const field = p.locator(".flow-panel input").first();
await field.fill("Renamed");
await p.waitForTimeout(350);
if ((await field.inputValue()) !== "Renamed") { console.log("  !! lab-flow / the edited field was rebuilt from under the pointer"); bad++; }
else console.log("  ok lab-flow / an edited field keeps its value");

// The gel sits beside the readout's numbers, not below everything.
if (!(await p.locator(".flow-readout .flow-gel").count())) { console.log("  !! lab-flow / the gel is not beside the readout"); bad++; }
else console.log("  ok lab-flow / the gel sits beside the readout");

await p.selectOption("select >> nth=0", "harvest");
await p.waitForTimeout(500);
check("lab-flow", "another preset loads", await body(p), /Cleared lysate|Final volume/);
await p.close();


p = await open("biochem-sim");
await p.waitForTimeout(900);
// Each tab must draw and report numbers that match the model, not just render something.
const tabValue = async (i) => { await p.locator(".sim-tab").nth(i).click(); await p.waitForTimeout(400);
  return (await p.locator(".sim-metric b").allTextContents()); };
const hillM = await tabValue(0);
// n = 2 gives an EC90/EC10 window of sqrt(81) = 9.
if (!/^9\.0/.test(hillM[1])) { console.log(`  !! biochem-sim / Hill window: got ${hillM[1]}`); bad++; }
else console.log("  ok biochem-sim / Hill window is 81^(1/n)");
const pcrM = await tabValue(1);
// At 95% efficiency a tenfold difference is ln(10)/ln(1.95) = 3.45 cycles.
if (!/^3\.4[45]/.test(pcrM[1])) { console.log(`  !! biochem-sim / dCt: got ${pcrM[1]}`); bad++; }
else console.log("  ok biochem-sim / dCt matches the efficiency");
const titM = await tabValue(2);
if (titM[0] !== "7.20") { console.log(`  !! biochem-sim / pH at 1.5 equivalents: got ${titM[0]}`); bad++; }
else console.log("  ok biochem-sim / phosphate sits at its second pKa");
const fretM = await tabValue(3);
if (!/^47\.0/.test(fretM[0])) { console.log(`  !! biochem-sim / FRET efficiency: got ${fretM[0]}`); bad++; }
else console.log("  ok biochem-sim / FRET efficiency matches r and R0");
const chromM = await tabValue(4);
if (chromM[0] !== "1.00") { console.log(`  !! biochem-sim / Rs: got ${chromM[0]}`); bad++; }
else console.log("  ok biochem-sim / resolution matches the spacing and width");
check("biochem-sim", "formula bar present", await body(p), /Rs = dt \/ \(2\(s1 \+ s2\)\)/);
// Moving a slider must update the figure without rebuilding the control under the pointer.
const before = await p.locator(".sim-metric b").first().textContent();
await p.locator('.sim-slider input[type="range"]').first().fill("8");
await p.waitForTimeout(300);
if ((await p.locator(".sim-metric b").first().textContent()) === before) { console.log("  !! biochem-sim / the slider did not change anything"); bad++; }
else console.log("  ok biochem-sim / a slider updates the figure live");
await p.close();

// ---- the home page has one announcement: the update capsule, no static promo banner ----
p = await open("index");
await p.waitForTimeout(600);
if (await p.locator(".spotlight, .spotlight-card").count()) { console.log("  !! home / the old static promo banner is back"); bad++; }
else console.log("  ok home / no static promo banner");
if ((await p.locator(".update-capsule").count()) > 1) { console.log("  !! home / more than one update capsule"); bad++; }
else console.log("  ok home / at most one update capsule");
await p.close();

// ---- Cell culture & bench ----
p = await open("cells");
await fill(p, ".field input >> nth=0", "4");
check("cells", "too few cells per square", await body(p), /Below about 20 the Poisson scatter/i);
await fill(p, ".field input >> nth=0", "900");
check("cells", "too many cells per square", await body(p), /they overlap and are undercounted/i);
await fill(p, ".field input >> nth=0", "160");
check("cells", "counting formula present", await body(p), /Cells\/mL = live 160 \/ /);
await p.close();

p = await open("doubling");
// Two counts a hair apart: less than one doubling, so the answer is mostly counting error.
const byLabel = (page, label) => page.locator(`.field:has(label:text-is("${label}")) input`);
await byLabel(p, "Cells seeded").fill("1");
await byLabel(p, "Cells counted").fill("1.4");
await p.waitForTimeout(350);
check("doubling", "less than one doubling", await body(p), /Less than one doubling/i);
await byLabel(p, "Cells counted").fill("8");
await p.waitForTimeout(350);
check("doubling", "doubling formula present", await body(p), /Doubling time = t x ln2/);
await p.close();

p = await open("transfection-mix");
await p.locator('.field:has(label:text-is("DNA per well")) input').fill("20");
await p.waitForTimeout(400);
check("transfection-mix", "DNA density above the toxic ceiling", await body(p), /above the 0\.5 µg\/cm² most protocols/i);
await p.locator('.field:has(label:text-is("DNA per well")) input').fill("1");
await p.waitForTimeout(400);
check("transfection-mix", "density formula present", await body(p), /DNA density = 1 µg \/ /);
await p.close();

p = await open("centrifuge");
await fill(p, ".field input >> nth=0", "400");
check("centrifuge", "radius in the wrong unit", await body(p), /larger than any benchtop rotor/i);
await fill(p, ".field input >> nth=0", "9");
await fill(p, ".field input >> nth=1", "60000");
check("centrifuge", "speed past the rotor rating", await body(p), /past what a fixed-angle|past the rating/i);
await p.close();

p = await open("cfu");
await p.fill("textarea", "4");
await p.waitForTimeout(400);
check("cfu", "below the countable range", await body(p), /Poisson error/i);
await p.fill("textarea", "900");
await p.waitForTimeout(400);
check("cfu", "above the countable range", await body(p), /colonies merge and compete/i);
await p.fill("textarea", "148");
await p.waitForTimeout(400);
check("cfu", "formula present", await body(p), /CFU\/mL = mean colonies/);
await p.close();

p = await open("enrichment-plot");
await p.waitForTimeout(400);
await p.getByRole("button", { name: "Load worked example" }).click();
await p.waitForTimeout(300);
check("enrichment-plot", "the example draws points and says it is illustrative", await body(p), /Illustrative example values/);
const dots = await p.locator(".fig-stage svg circle").count();
if (dots < 5) { console.log(`  !! enrichment-plot / only ${dots} points drawn`); bad++; }
else console.log(`  ok enrichment-plot / ${dots} points drawn`);
await p.getByLabel("FDR below").fill("1e-10");
await p.getByLabel("FDR below").dispatchEvent("input");
await p.waitForTimeout(300);
check("enrichment-plot", "a strict FDR threshold keeps only the strongest terms", await body(p), /pass the threshold|top \d+ of \d+ terms at FDR < 1e-10/);
await p.close();

p = await open("tally-counter");
await p.waitForTimeout(400);
check("tally-counter", "renders with no counts", await body(p), /Start clicking/i);
await p.close();

p = await open("flow-cytometry-mfi");
await fill(p, ".field input >> nth=4", "80");
check("flow-cytometry-mfi", "too few bead events", await body(p), /Poisson error is/i);
await p.close();


// molecular-weight: reagent names, hydrate switch, purity, tips and the composition bar
p = await open("molecular-weight");
await fillL(p, "Formula or reagent name", "Tris");
check("molecular-weight", "name resolves with a badge", await p.innerText(".mw-badge"), /Tris base . C4H11NO3/);
await fillL(p, "Formula or reagent name", "CaCl2");
await p.getByRole("button", { name: "\u00B76H2O" }).click();
await p.waitForTimeout(250);
check("molecular-weight", "hydrate pill rewrites the formula", await p.inputValue(".mw-formula textarea"), /CaCl2\u00B76H2O/);
check("molecular-weight", "hydrate weight", await body(p), /219\.07/);
await fillL(p, "Make up at", "1");
await fillL(p, "Volume", "1");
check("molecular-weight", "small mass offers a 10x stock", await body(p), /Make 10\u00D7 Stock/);
await fillL(p, "Make up at", "1000");
await fillL(p, "Volume", "1000");
check("molecular-weight", "large mass says to dissolve in 80%", await body(p), /about 80% of the final volume/);
await fillL(p, "Make up at", "100");
await fillL(p, "Volume", "500");
await fillL(p, "Purity (%)", "50");
check("molecular-weight", "purity doubles the mass", await body(p), /Theoretical mass/);
await p.locator(".mw-seg").first().hover();
if (!(await p.locator(".mw-comp tr.is-hl").count())) { console.log("  !! molecular-weight / bar hover does not highlight a row"); bad++; }
else console.log("  ok molecular-weight / bar hover highlights its row");
await p.close();

// ---- a tool opened from another page, which is when its libraries are fetched ----
p = await open("index");
await p.waitForSelector(".chips", { timeout: 15000 });
for (const id of ["lab-flow", "biochem-sim", "ab1-viewer", "upset-plot", "molecular-weight"]) {
  await p.goto(`${base}/index.html#/${id}`, { waitUntil: "domcontentloaded" });
  await p.waitForTimeout(1200);
  // Any error panel, not just the download message: a library that half-loads leaves the tool
  // throwing on its first call instead, which looks different and is the same fault.
  const errs = await p.locator("p.error").allTextContents();
  if (errs.length) { console.log(`  !! ${id} / opened from another page: ${errs[0].slice(0, 80)}`); bad++; }
  else console.log(`  ok ${id} / loads when opened from another page`);
}
await p.close();

// ---- a route change to another page lands at the top, a same-page update does not jump ----
{
  const q = await open("index");
  await q.waitForSelector(".chips", { timeout: 15000 });
  const y = () => q.evaluate(() => Math.round(window.scrollY));
  await q.goto(`${base}/index.html#/solution-dilution`, { waitUntil: "domcontentloaded" });
  await q.waitForTimeout(1200);
  await q.evaluate(() => { document.body.style.minHeight = "4000px"; window.scrollTo({ top: 1500, behavior: "instant" }); });
  await q.waitForTimeout(200);
  const before = await y();
  await q.evaluate(() => { location.hash = "#/centrifuge"; });
  await q.waitForTimeout(1500);
  const after = await y();
  if (before < 500 || after !== 0) { console.log(`  !! navigation / new tool did not scroll to top (${before} -> ${after})`); bad++; }
  else console.log("  ok navigation / a different tool opens at the top");
  await q.evaluate(() => { document.body.style.minHeight = "4000px"; window.scrollTo({ top: 1200, behavior: "instant" }); });
  await q.waitForTimeout(200);
  await q.evaluate(() => { location.hash = "#/centrifuge?s=e30"; });
  await q.waitForTimeout(1000);
  const same = await y();
  if (same < 500) { console.log(`  !! navigation / same-tool update jumped to ${same}`); bad++; }
  else console.log("  ok navigation / a same-tool update keeps its position");
  await q.close();
}

// ---- the in-silico cloning simulator ----
p = await open("cloning-sim");
check("cloning-sim", "the demo assembles and reports the frame", await body(p), /Assembled length 977 bp circular[\s\S]*in frame from position \d+, 96 aa/);
check("cloning-sim", "the scope is stated once, plainly", await body(p), /Scope: an idealised rehearsal on exact sequence matches/);
const frag1 = p.getByLabel("Fragment 1");
const fragText = await frag1.inputValue();
await frag1.fill(fragText.replace("GTGAGC", "GTGTAGC"));
await p.waitForTimeout(300);
check("cloning-sim", "a shifted insert is reported", await body(p), /(Frameshift|Premature stop codon)/);
await frag1.fill(fragText.slice(14, -14));
await p.waitForTimeout(300);
check("cloning-sim", "a fragment with no usable overlap is explained", await body(p), /No 12\+ bp end overlap/);
await frag1.fill(fragText);
await p.getByLabel("Verification gel").selectOption("pcr");
await p.waitForTimeout(300);
check("cloning-sim", "colony PCR sizes are listed", await body(p), /empty vector 2\d\d bp; positive clone [\d,]+ bp/);
const cloneBands = await p.locator(".cl-gel rect[fill-opacity]").count();
if (cloneBands < 20) { console.log(`  !! cloning-sim / only ${cloneBands} bands drawn`); bad++; }
else console.log(`  ok cloning-sim / ${cloneBands} bands on the verification gel`);
await p.getByLabel("Cloning mode").selectOption("restriction");
await p.getByRole("button", { name: "Load demo construct" }).click();
await p.waitForTimeout(300);
check("cloning-sim", "restriction demo ligates", await body(p), /EcoRI \/ BamHI, \d+ bp stuffer removed/);
await p.locator(`.fig-field:has(span:text-is("Enzyme 2")) select`).selectOption("EcoRI");
await p.waitForTimeout(300);
check("cloning-sim", "one enzyme twice warns about orientation", await body(p), /compatible/);
await p.close();

// ---- the gel simulator ----
p = await open("gel-sim");
await p.waitForTimeout(400);
const bandCount = async () => p.locator(".gel-svg rect[fill-opacity]").count();
const drawn = await bandCount();
if (drawn < 20) { console.log(`  !! gel-sim / only ${drawn} bands drawn`); bad++; }
else console.log(`  ok gel-sim / ${drawn} bands on the gel`);
check("gel-sim", "the gel says what it resolves", await body(p), /resolves 500.10000 bp/);
check("gel-sim", "the dye front is drawn and measured", await body(p), /bromophenol blue \u00b7 \d\.\d cm/);
// A long run at high voltage has to carry the small fragment off the bottom and say so.
await p.getByLabel("Lane 2 sizes in bp").fill("8000, 300");
await p.getByLabel("Run time").fill("180");
await p.getByLabel("Run time").dispatchEvent("input");
await p.waitForTimeout(400);
check("gel-sim", "a fragment run off the gel is reported", await body(p), /run off the bottom of the gel/);
// The same fragments on a short run are fine again: the warning tracks the run, not the lane.
await p.getByLabel("Run time").fill("30");
await p.getByLabel("Run time").dispatchEvent("input");
await p.waitForTimeout(400);
if (/run off the bottom/.test(await body(p))) { console.log("  !! gel-sim / the warning did not clear"); bad++; }
else console.log("  ok gel-sim / the warning clears when the run is short enough");
// Two fragments 50 bp apart at 2 kb are one band on a 1% gel, and the simulator says which.
await p.getByLabel("Lane 2 sizes in bp").fill("2000, 2050");
await p.waitForTimeout(400);
// The pair is named in the order they sit on the gel, which is the larger one first.
check("gel-sim", "unresolvable bands are named", await body(p), /2050 and 2000 bp are [\d.]+ mm apart and will read as one band/);
// Switching to protein swaps the ladders, the units and the percentages together.
await p.getByLabel("Gel type").selectOption("protein");
await p.waitForTimeout(500);
check("gel-sim", "the protein gel comes with its own ladder", await body(p), /PageRuler Plus/);
check("gel-sim", "and its own range", await body(p), /resolves 10.100 kDa/);
const coloured = await p.locator('.gel-svg rect[fill="#e8821a"]').count();
if (coloured !== 2) { console.log(`  !! gel-sim / expected two orange reference bands, got ${coloured}`); bad++; }
else console.log("  ok gel-sim / the prestained reference bands keep their colours");
await p.getByLabel("Gel percentage").selectOption("gradient");
await p.waitForTimeout(400);
check("gel-sim", "a gradient gel covers the whole range", await body(p), /resolves 5.250 kDa/);
await p.close();

// ---- a workflow travels as a link ----
const wctx = await b.newContext({ permissions: ["clipboard-read", "clipboard-write"] });
const wp = await wctx.newPage();
wp.on("pageerror", (e) => { console.log(`  !! lab-flow share pageerror: ${e.message}`); bad++; });
await wp.goto(`${base}/lab-flow-calculator.html`, { waitUntil: "networkidle" });
await wp.waitForTimeout(1200);
// Change the graph first, so what comes back is this canvas and not the default template.
await wp.evaluate(() => { window.XK.tubes.add({ value: "25", unit: "µL", name: "Shared tube" }); });
await wp.locator(".tool-body select").filter({ hasText: "Active Tubes" }).selectOption({ index: 1 });
await wp.waitForTimeout(600);
const beforeShare = (await wp.locator(".flow-node").allTextContents()).join(" | ");
await wp.locator("button", { hasText: "Share workflow" }).click();
await wp.waitForTimeout(400);
const flowLink = await wp.evaluate(() => navigator.clipboard.readText());
check("flow-share", "the link carries the graph", flowLink, /#\/lab-flow\?w=[A-Za-z0-9_-]{40,}$/);
await wctx.close();
// Open it as someone who has never been here: nothing but the link can rebuild the canvas.
const rctx = await b.newContext();
const rpf = await rctx.newPage();
rpf.on("pageerror", (e) => { console.log(`  !! shared workflow pageerror: ${e.message}`); bad++; });
await rpf.goto(`${base}/index.html` + flowLink.slice(flowLink.indexOf("#")), { waitUntil: "domcontentloaded" });
await rpf.waitForTimeout(1800);
const afterShare = (await rpf.locator(".flow-node").allTextContents()).join(" | ");
if (afterShare !== beforeShare) { console.log(`  !! flow-share / the canvas came back as ${afterShare.slice(0, 90)}`); bad++; }
else console.log("  ok flow-share / a first-time visitor gets the same canvas");
if (!/Shared tube/.test(afterShare)) { console.log("  !! flow-share / the imported block did not travel"); bad++; }
else console.log("  ok flow-share / blocks added before sharing travel with it");
// And it has already run: the gel is on screen with no clicks.
if (await rpf.locator(".flow-gel").count() === 0) { console.log("  !! flow-share / the shared flow did not run itself"); bad++; }
else console.log("  ok flow-share / the shared flow runs itself");
await rctx.close();

// ---- the timer alarm can be heard before it matters ----
// The bug this guards: an AudioContext made outside a click is created suspended, and resume() from
// a setInterval is ignored, so the alarm an hour later is silent. Every context the page makes is
// recorded here, so the test can see which state it ended up in.
// A second browser with the autoplay policy actually enforced: the default headless Chromium lets
// any page open audio, so a context made outside a gesture would look fine here and be silent on a
// real machine.
const ab = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined,
  args: ["--autoplay-policy=user-gesture-required"] });
const actx = await ab.newContext();
await actx.addInitScript(() => {
  window.__ctxs = [];
  const Real = window.AudioContext || window.webkitAudioContext;
  if (!Real) return;
  const Wrapped = function (...args) {
    const c = new Real(...args);
    window.__ctxs.push(c);
    return c;
  };
  Wrapped.prototype = Real.prototype;
  window.AudioContext = Wrapped;
  window.webkitAudioContext = Wrapped;
});
const tp = await actx.newPage();
tp.on("pageerror", (e) => { console.log(`  !! timers pageerror: ${e.message}`); bad++; });
await tp.goto(`${base}/timers-calculator.html`, { waitUntil: "networkidle" });
await tp.waitForTimeout(600);
if (await tp.evaluate(() => window.__ctxs.length)) { console.log("  !! timers / audio was opened before any click"); bad++; }
else console.log("  ok timers / nothing is opened until the user acts");
await tp.getByLabel("Minutes").fill("1");
await tp.locator("button", { hasText: "Start" }).first().click();
await tp.waitForTimeout(500);
const state = await tp.evaluate(() => (window.__ctxs[0] ? window.__ctxs[0].state : "none"));
// What this can show: that starting a timer opens an audio output at all, and that it is running
// rather than left suspended. Whether it was opened inside the click is not observable here -
// headless Chromium does not enforce the autoplay policy either way - so that part is pinned
// against the source in tests/timers.test.js instead.
if (state !== "running") { console.log(`  !! timers / the audio context is "${state}" after Start, so the alarm will be silent`); bad++; }
else console.log("  ok timers / starting a timer opens an audio output, and it is running");
// The listen-before-you-need-it button, and the switch beside it.
await tp.locator("button", { hasText: "Test sound" }).click();
await tp.waitForTimeout(300);
check("timers", "the test tone plays without an error", await body(tp), /Test sound/);
await tp.locator("button", { hasText: "Sound on" }).click();
await tp.waitForTimeout(200);
check("timers", "sound can be turned off", await body(tp), /Sound off/);
if (!(await tp.locator("button", { hasText: "Test sound" }).isDisabled())) {
  console.log("  !! timers / Test sound still offers to play while muted"); bad++;
} else console.log("  ok timers / muting disables the test tone too");
await actx.close(); await ab.close();

// ---- Bench Mode: the result as one card at a time ----
p = await open("pcr-mix");
await p.locator(".pill-btn", { hasText: "Bench Mode" }).click();
await p.waitForTimeout(400);
const nCards = await p.locator(".bench-card").count();
if (nCards < 4) { console.log(`  !! bench / only ${nCards} cards for a master mix`); bad++; }
else console.log(`  ok bench / the master mix became ${nCards} cards`);
check("bench", "it starts on step one", await p.locator(".bench-count").textContent(), new RegExp("^Step 1 / " + nCards + "$"));
check("bench", "the first card is the current one", String(await p.locator(".bench-card").first().getAttribute("class")), /is-current/);
// The whole card is the target: the tap lands in the middle of it, not on a control.
await p.locator(".bench-card").first().click();
await p.waitForTimeout(500);
check("bench", "tapping a card ticks it off", String(await p.locator(".bench-card").first().getAttribute("class")), /is-done/);
check("bench", "and moves on", await p.locator(".bench-count").textContent(), new RegExp("^Step 2 / " + nCards + "$"));
const width = await p.locator(".bench-bar-fill").evaluate((e) => e.style.width);
if (width === "0%" || !width) { console.log("  !! bench / the progress bar did not move"); bad++; }
else console.log(`  ok bench / the progress bar reads ${width}`);
await p.locator(".bench-card").first().click(); // tapping a finished step undoes it
await p.waitForTimeout(300);
check("bench", "undo puts the step back", String(await p.locator(".bench-card").first().getAttribute("class")), /is-current/);
check("bench", "and the counter with it", await p.locator(".bench-count").textContent(), new RegExp("^Step 1 / " + nCards + "$"));
await p.keyboard.press("Escape");
await p.waitForTimeout(300);
if (await p.locator(".bench-overlay").count()) { console.log("  !! bench / Escape did not leave Bench Mode"); bad++; }
else console.log("  ok bench / Escape leaves Bench Mode");
await p.close();

// A protocol with a wait in it offers a countdown, and only on the steps that wait.
p = await open("transfection-mix");
await p.locator(".pill-btn", { hasText: "Bench Mode" }).click();
await p.waitForTimeout(400);
const timers = await p.locator(".bench-timer").allTextContents();
if (timers.length !== 2) { console.log(`  !! bench / expected two timers, got ${timers.length}: ${timers.join(" / ")}`); bad++; }
else console.log("  ok bench / only the waiting steps offer a timer");
check("bench", "the timer reads mm:ss", timers.join(" "), /Start 5:00 timer[\s\S]*Start 15:00 timer/);
// Starting it counts down without ticking the step off: the wait and the action are separate.
await p.locator(".bench-timer").first().click();
await p.waitForTimeout(1400);
check("bench", "a started timer counts down", await p.locator(".bench-timer").first().textContent(), /^4:5[0-9]$/);
const owner = p.locator(".bench-card").filter({ has: p.locator(".bench-timer") }).first();
check("bench", "and does not tick the card off", String(await owner.getAttribute("class")), /^(?!.*is-done).*bench-card/);
await p.locator('.bench-icon[aria-label="Sound"]').click();
await p.waitForTimeout(200);
check("bench", "sound can be silenced", String(await p.locator('.bench-icon[aria-label="Sound"]').getAttribute("aria-pressed")), /true/);
await p.locator(".bench-exit").click();
// A countdown is running, so leaving asks first.
await p.locator(".bench-leave").click();
await p.waitForTimeout(300);
if (await p.locator(".bench-overlay").count()) { console.log("  !! bench / the close button did not work"); bad++; }
else console.log("  ok bench / the close button leaves Bench Mode");
await p.close();

// A single-answer tool must not offer it at all.
p = await open("molarity");
if (await p.locator(".pill-btn", { hasText: "Bench Mode" }).count()) { console.log("  !! bench / offered on a single-answer tool"); bad++; }
else console.log("  ok bench / not offered where there is no protocol");
await p.close();

// ---- Active Tubes: save a value here, fill it in there ----
p = await open("dilution");
// A deliberately odd answer: 100 -> 10 in 37 µL is 3.7 µL, a number no other tool defaults to, so
// finding it in a field proves the fill happened rather than matching something already there.
await fill(p, ".field input >> nth=0", "100");
await fill(p, ".field input >> nth=1", "");
await fill(p, ".field input >> nth=2", "10");
await fill(p, ".field input >> nth=3", "37");
check("dilution", "result offers to save a tube", (await p.locator(".pill-btn").allTextContents()).join(" "), /Save Tube/);
const saved = (await p.locator(".primary-value").first().textContent()).trim();
if (!/^3\.7\s/.test(saved)) { console.log(`  !! tubes / expected 3.7 µL to save, got ${saved}`); bad++; }
await p.locator(".pill-btn", { hasText: "Save Tube" }).click();
await p.waitForTimeout(300);
check("dilution", "the dock counts the tube", (await p.locator(".tubes-btn .dock-badge").textContent()) + " " + (await p.locator(".tubes-btn").getAttribute("aria-label")), /^1 Tubes, 1 saved$/);
// The rack lives in localStorage, so the next tool in the same origin sees it.
await p.goto(`${base}/index.html#/pcr-mix`, { waitUntil: "domcontentloaded" });
await p.waitForTimeout(1200);
// A second tube in a unit no field here offers: with both on the rack, the highlight has to choose.
await p.evaluate(() => window.XK.tubes.add({ value: "5400", unit: "mM", name: "Vector" }));
await p.locator(".tubes-btn").click();
await p.waitForTimeout(250);
const rows = await p.locator(".tube-row").count();
const matched = await p.locator(".tube-row.is-match").count();
if (rows !== 2 || matched !== 1) { console.log(`  !! tubes / of ${rows} tubes, ${matched} were offered to pcr-mix (want 1 of 2)`); bad++; }
else console.log("  ok tubes / only the µL tube is offered to pcr-mix");
const off = p.locator(".tube-row:not(.is-match) .tube-fill");
if (await off.count() !== 1 || !(await off.first().isDisabled())) { console.log("  !! tubes / a tube with no matching field must not be fillable"); bad++; }
else console.log("  ok tubes / a tube with no matching field is not fillable");
await p.locator(".tube-row.is-match .tube-fill").first().click();
await p.waitForTimeout(400);
// It must land in the field whose unit menu says µL, not merely somewhere on the page.
const landed = await p.evaluate(() => Array.from(document.querySelectorAll(".tool-body .field"))
  .filter((f) => /µL/.test((f.querySelector(".unit-tag, .input-group select") || {}).textContent || ""))
  .map((f) => (f.querySelector(".input-group input") || {}).value));
if (!landed.includes("3.7")) { console.log(`  !! tubes / Fill did not reach a µL field (saw ${landed.join("|") || "none"})`); bad++; }
else console.log("  ok tubes / Fill lands in the field that takes that unit");
check("tubes", "the filled tool still computes", await body(p), /Per reaction/i);
if (await p.locator(".tubes-panel").isVisible()) { console.log("  !! tubes / the drawer stayed open after filling"); bad++; }
else console.log("  ok tubes / the drawer closes once a tube is used");
await p.evaluate(() => window.XK.tubes.clear());
await p.close();

// ---- the simulator takes a tube as a starting block ----
p = await open("index");
await p.evaluate(() => window.XK.tubes.add({ value: "25", unit: "µL", name: "Eluate" }));
await p.goto(`${base}/index.html#/lab-flow`, { waitUntil: "domcontentloaded" });
await p.waitForTimeout(1500);
const blocksBefore = await p.locator(".flow-node, .flow-block, svg g[data-node]").count();
const picker = p.locator(".tool-body select").filter({ hasText: "Active Tubes" });
if (await picker.count() !== 1) { console.log("  !! lab-flow / no Active Tubes import menu"); bad++; }
else {
  // Index 1 is the first tube: index 0 is the "Import from Active Tubes…" prompt.
  await picker.selectOption({ index: 1 });
  await p.waitForTimeout(600);
  const text = await body(p);
  // Read the canvas, not the page: the menu option itself says "Eluate · 25 µL", so page text alone
  // would pass whether or not a block was ever created.
  const drawn = (await p.locator(".flow-node").allTextContents()).join(" | ");
  if (!/Eluate/.test(drawn) || !/25 µL/.test(drawn)) { console.log(`  !! lab-flow / no Eluate block on the canvas (${drawn.slice(0, 90)})`); bad++; }
  else console.log("  ok lab-flow / a tube is imported as a stock block carrying its volume");
  const blocksAfter = await p.locator(".flow-node, .flow-block, svg g[data-node]").count();
  if (blocksAfter <= blocksBefore) { console.log(`  !! lab-flow / no block was added (${blocksBefore} -> ${blocksAfter})`); bad++; }
  else console.log("  ok lab-flow / the block count grew by the import");
  check("lab-flow", "no NaN after the import", drawn, /Eluate/);
}
await p.evaluate(() => window.XK.tubes.clear());
await p.close();

// ---- Active Tubes drawer: no stray "null", batch hand-over to the Stat Test ----
p = await open("dilution");
await p.evaluate(() => window.XK.tubes.clear());
await p.locator(".tubes-btn").click();
const emptyPanel = (await p.locator(".tubes-panel").innerText()).replace(/\s+/g, " ");
if (/\bnull\b/.test(emptyPanel)) { console.log(`  !! tubes / the empty drawer shows the text "null": ${emptyPanel}`); bad++; }
else console.log("  ok tubes / the empty drawer carries no stray null");
await p.evaluate(() => { for (const [n, v] of [["Ctrl_1", 10], ["Ctrl_2", 12], ["Drug_1", 20], ["Drug_2", 22]]) window.XK.tubes.add({ name: n, value: String(v), unit: "%", toolId: "fcs-viewer" }); });
await p.waitForTimeout(200);
const picks = p.locator(".tubes-panel input.tube-pick");
if (await picks.count() !== 4) { console.log(`  !! tubes / ${await picks.count()} tick boxes for 4 tubes`); bad++; }
else console.log("  ok tubes / two or more tubes can be ticked");
if (!(await p.locator(".tubes-panel .tube-send").first().isDisabled())) { console.log("  !! tubes / Send must wait for two ticked tubes"); bad++; }
await p.locator(".tubes-panel .tube-clear", { hasText: "Select all" }).click();
await p.locator(".tubes-panel .tube-send", { hasText: "Send to Stat Test" }).click();
await p.waitForTimeout(900);
if (!/#\/stat-test/.test(p.url())) { console.log(`  !! tubes / Send to Stat Test did not open the tool (${p.url()})`); bad++; }
else console.log("  ok tubes / Send to Stat Test opens the analyzer");
const loaded = (await p.locator(".pipe-bar").first().innerText().catch(() => "")).replace(/\s+/g, " ");
if (!/Loaded from Active Tubes/.test(loaded) || !(await p.locator(".pipe-bar .pipe-x").count())) { console.log(`  !! tubes / no dismissible Loaded-from banner (${loaded})`); bad++; }
else console.log("  ok tubes / the dismissible Loaded-from banner shows");
check("stat-test", "the tube groups arrive", await body(p), /Ctrl/);
await p.evaluate(() => window.XK.tubes.clear());
await p.close();

// ---- a link that carries the values opens ready to read ----
const ctx = await b.newContext({ permissions: ["clipboard-read", "clipboard-write"] });
const sp = await ctx.newPage();
sp.on("pageerror", (e) => { console.log(`  !! share link pageerror: ${e.message}`); bad++; });
await sp.goto(`${base}/solution-dilution-calculator.html#/solution-dilution?tab=dilution`, { waitUntil: "networkidle" });
await sp.waitForTimeout(500);
const dil = await sp.locator(".tool-body .field input").all();
// C1, V1, C2, V2: three of the four are given, which is what the tool asks for.
await dil[0].fill("123"); await dil[1].fill(""); await dil[2].fill("4.5"); await dil[3].fill("67");
await sp.waitForTimeout(400);
await sp.locator(".tool-actions button, .tool-head button", { hasText: /^Share$/ }).first().click();
await sp.waitForTimeout(400);
const link = await sp.evaluate(() => navigator.clipboard.readText());
check("share", "keys are the labels", link, /#\/dilution\?.*\bc1=123\b/);
check("share", "every value travels", link, /c2=4\.5(&|$)[\s\S]*v2=67/);
if (/[?&]s=/.test(link)) { console.log("  !! share / fell back to the packed form"); bad++; }
else console.log("  ok share / no packed state in the link");
await ctx.close();
// Open it as the recipient does: a browser that has never been here, so nothing but the link itself
// can fill the fields. Reusing the sender's context would read its remembered inputs and prove nothing.
const rc = await b.newContext();
const rp = await rc.newPage();
rp.on("pageerror", (e) => { console.log(`  !! shared link pageerror: ${e.message}`); bad++; });
await rp.goto(`${base}/index.html` + link.slice(link.indexOf("#")), { waitUntil: "domcontentloaded" });
await rp.waitForTimeout(1400);
const back = await rp.evaluate(() => Array.from(document.querySelectorAll(".tool-body .field input")).map((i) => i.value));
if (back.join("|") !== "123||4.5|67") { console.log(`  !! share / a first-time visitor got ${back.join("|") || "nothing"}`); bad++; }
else console.log("  ok share / the inputs are restored exactly for a first-time visitor");
// Zero clicks: the answer and the units chosen by the sender are both on screen already.
check("share", "and it has already calculated", await rp.locator(".primary-value").first().textContent(), /^2\.451 µL$/);
await rc.close();

// Tube labels: the print view opens in a new window that has no browser chrome on a phone, so it must
// carry its own way back to the calculator.
const lp = await open("labels");
const [pv] = await Promise.all([lp.context().waitForEvent("page"), lp.getByRole("button", { name: "Print labels" }).click()]);
await pv.waitForLoadState("domcontentloaded");
const backBtn = pv.locator("#pv-back");
if (await backBtn.count() !== 1) { console.log("  !! labels / the print view has no Back button"); bad++; }
else {
  console.log("  ok labels / the print view has a Back button");
  await backBtn.click();
  await lp.waitForTimeout(600);
  if (!pv.isClosed()) { console.log("  !! labels / Back did not leave the print view"); bad++; }
  else console.log("  ok labels / Back closes the print view");
}
await lp.close();

// Reference tables: the home page filter bar links to the hub, and the hub's button reaches a working calculator.
const hp = await open("index");
const refChip = hp.getByRole("link", { name: "Reference tables (20)" });
if (await refChip.count() !== 1 || !/reference\.html$/.test(await refChip.getAttribute("href"))) { console.log("  !! home / no Reference tables (20) link to reference.html"); bad++; }
else console.log("  ok home / the filter bar links to the reference tables");
await hp.close();
const rf = await b.newPage();
rf.on("pageerror", (e) => { console.log(`  !! reference pageerror: ${e.message}`); bad++; });
await rf.goto(`${base}/ecori-restriction-enzyme-reference.html`, { waitUntil: "networkidle" });
// The test server has no clean-URL rewrite, so follow the link's target by its .html file.
const cta = await rf.getByRole("link", { name: /restriction calculator/ }).getAttribute("href");
await rf.goto(`${base}/${cta}.html`, { waitUntil: "networkidle" });
await rf.waitForTimeout(500);
if (cta !== "restriction-calculator" || !(await rf.getByLabel("Enzyme 1", { exact: true }).count())) { console.log(`  !! reference / the button did not lead to the restriction calculator (${cta})`); bad++; }
else console.log("  ok reference / the EcoRI page leads to the restriction calculator");
await rf.close();

// bench log: "+ Log" on the formula bar files today's calculation, the dock counts it, and the drawer exports Markdown.
{
  const lp = await open("dilution");
  await lp.evaluate(() => { localStorage.removeItem("xk.benchlog"); });
  await lp.locator('.field:has(label:text-is("Final volume (V2)")) input').fill("250");
  await lp.waitForTimeout(300);
  await lp.locator(".formula-log").click();
  check("bench-log", "the button confirms with Logged", await lp.locator(".formula-log").textContent(), /Logged/);
  check("bench-log", "the dock counts the entry", (await lp.locator(".log-btn .dock-badge").textContent()) + " " + (await lp.locator(".log-btn").getAttribute("aria-label")), /^1 Open your 7-day Bench Log, 1 saved$/);
  // The very first save on a device opens the drawer by itself (7.2.0), so it is already open here.
  await lp.waitForTimeout(200);
  check("bench-log", "the first save opens the drawer", String(await lp.locator(".log-panel").isVisible()), /^true$/);
  const drawer = await lp.locator(".log-panel").innerText();
  check("bench-log", "the drawer lists tool, input with unit and result", drawer.replace(/\s+/g, " "), /Stock dilution.*Final volume \(V2\) 250 µL/);
  const md = await lp.evaluate(() => window.XK.benchLog.toMarkdown());
  check("bench-log", "the Markdown carries the inputs block", md, /\*\*Inputs\*\*[\s\S]*Final volume \(V2\): 250 µL/);
  if (await lp.locator(".log-eln").isDisabled()) { console.log("  !! bench-log / Copy for ELN must be enabled with an entry"); bad++; }
  // Quick Guide: shown on the first open, Escape closes it before the panel, the pill brings it back, Got it remembers.
  check("bench-log", "the guide opens by itself on the first visit", String(await lp.locator(".log-panel .guide-card").count()), /^1$/);
  check("bench-log", "the pill reports expanded", await lp.locator(".log-panel .guide-pill").getAttribute("aria-expanded"), /true/);
  await lp.keyboard.press("Escape");
  await lp.waitForTimeout(100);
  check("bench-log", "Escape closes the guide first", String(await lp.locator(".log-panel .guide-card").count()) + (await lp.locator(".log-panel").isVisible()), /^0true$/);
  await lp.locator(".log-panel .guide-pill").click();
  check("bench-log", "the pill reopens the guide", await lp.locator(".log-panel .guide-card .guide-title").textContent(), /Welcome to Bench Log/);
  await lp.locator(".log-panel .guide-ok").click();
  check("bench-log", "Got it is remembered", await lp.evaluate(() => localStorage.getItem("xk.help.benchlog")), /^1$/);
  await lp.locator(".log-panel .log-del").click();
  await lp.waitForTimeout(200);
  check("bench-log", "deleting the entry resets the count", String(await lp.locator(".log-btn .dock-badge").isHidden()) + " " + (await lp.locator(".log-btn").getAttribute("aria-label")), /^true Open your 7-day Bench Log$/);
  await lp.close();
}

// ---- Share link round trip and Copy Methods, with the real clipboard ----
{
  const sctx = await b.newContext({ permissions: ["clipboard-read", "clipboard-write"] });
  const sp = await sctx.newPage();
  sp.on("pageerror", (e) => { console.log(`  !! share pageerror: ${e.message}`); bad++; });
  const route = (page, id) => page.goto(`${base}/index.html#/${id}`, { waitUntil: "networkidle" }).then(() => page.waitForTimeout(700));
  const clip = (page) => page.evaluate(() => navigator.clipboard.readText());
  // A form tool: a changed field, with a Greek letter and a newline-free note, comes back in a fresh visit.
  await route(sp, "qpcr");
  await byLabel(sp, "Treatment — Target Gene Ct (replicates)").fill("20.10, 20.20, 20.15");
  await byLabel(sp, "Treatment — Target Gene Ct (replicates)").dispatchEvent("change");
  await sp.waitForTimeout(300);
  await sp.locator("button.action", { hasText: /^Share$/ }).click();
  await sp.waitForTimeout(300);
  const copied = await clip(sp);
  check("share-link", "Share gives a Result line and a canonical Reproduce link", copied, /^Result: .+\nReproduce: https:\/\/xook\.uk\/#\/qpcr\?s=[A-Za-z0-9_-]+$/);
  // Open the copied link on the local server instead of the live site.
  const link = copied.split("Reproduce: ")[1].replace("https://xook.uk/", `${base}/index.html`);
  const rp = await sctx.newPage();
  rp.on("pageerror", (e) => { console.log(`  !! share pageerror: ${e.message}`); bad++; });
  await rp.goto(link, { waitUntil: "networkidle" });
  await rp.waitForTimeout(800);
  const restored = await byLabel(rp, "Treatment — Target Gene Ct (replicates)").inputValue();
  if (restored !== "20.10, 20.20, 20.15") { console.log(`  !! share-link / the field came back as "${restored}"`); bad++; }
  else console.log("  ok share-link / the changed input is restored");
  check("share-link", "it calculated and says so", await body(rp), /Loaded shared parameters[\s\S]*Relative Fold Change/);
  // A grid tool: Greek, micro sign and a newline inside the table survive the trip.
  await route(sp, "barplot");
  const table = "Dose (\u00b5M)\t\u03b1 group\tcontrol\n1\t10\t20\n2\t11\t21\n3\t12\t22";
  await sp.evaluate((t) => window.XK.grid.live[0].load(t), table);
  await sp.waitForTimeout(300);
  await sp.locator("button.action", { hasText: /^Share$/ }).click();
  await sp.waitForTimeout(300);
  const link2 = (await clip(sp)).split("Reproduce: ").pop().replace("https://xook.uk/", `${base}/index.html`);
  const gp = await sctx.newPage();
  await gp.goto(link2, { waitUntil: "networkidle" });
  await gp.waitForTimeout(800);
  const gridText = await gp.evaluate(() => window.XK.grid.live[0].value);
  if (!gridText.includes("\u00b5M") || !gridText.includes("\u03b1 group") || gridText.split("\n").slice(0, 4).join("\n") !== table) { console.log(`  !! share-link / the grid came back as ${JSON.stringify(gridText)}`); bad++; }
  else console.log("  ok share-link / a pasted table with µ and α travels intact");
  check("share-link", "a grid tool shows the notice too", await body(gp), /Loaded shared parameters/);
  // Copy Methods follows the settings on screen.
  await route(sp, "barplot");
  await sp.locator('.fig-field:has(span:text-is("Test")) select').selectOption("mann-whitney");
  await sp.waitForTimeout(300);
  await sp.locator("button", { hasText: "Copy Methods" }).click();
  await sp.waitForTimeout(300);
  const m1 = await clip(sp);
  check("methods", "Mann-Whitney is cited when chosen", m1, /Mann\u2013Whitney[\s\S]*Holm[\s\S]*References[\s\S]*Xook/);
  if (/Welch/.test(m1)) { console.log("  !! methods / a Welch citation appears although Mann-Whitney is selected"); bad++; }
  await sp.locator('.fig-field:has(span:text-is("Test")) select').selectOption("t");
  await sp.waitForTimeout(300);
  await sp.locator("button", { hasText: "Copy Methods" }).click();
  await sp.waitForTimeout(300);
  check("methods", "Welch is cited for the t test", await clip(sp), /Welch[\s\S]*Biometrika/);
  // A layout() tool puts the button beside Copy result.
  await route(sp, "oligo");
  await sp.getByRole("button", { name: "Copy Methods", exact: true }).first().click();
  await sp.waitForTimeout(300);
  check("methods", "oligo cites SantaLucia 1998 with the salt and concentration in use", await clip(sp), /SantaLucia, 1998[\s\S]*250 nM[\s\S]*50 mM Na\+/);
  await sctx.close();
}

// XK.dataTable: the Visual Grid and the Paste CSV/TSV view over one text, driven by label and role.
{
  const dp = await open("qpcr-plate");
  const flat = async (page, sel) => (await page.locator(sel).first().innerText()).replace(/\s+/g, " ");
  check("datatable", "the grid shows the header of the table", await dp.locator(".dt-wrap .sheet thead input.sheet-h").evaluateAll((els) => els.map((e) => e.value).join(" ")), /^Sample Target Ct$/);
  check("datatable", "the status counts rows", await flat(dp, ".dt-status"), /^36 rows/);
  // Grid edit reaches the paste view and the analysis.
  await dp.locator('.dt-wrap td[data-r="1"][data-c="2"]').click();
  await dp.keyboard.press("Control+A");
  await dp.keyboard.type("19.9");
  await dp.waitForTimeout(300);
  await dp.getByRole("button", { name: "Paste CSV/TSV" }).click();
  const pasted = await dp.getByLabel("Raw Ct table").inputValue();
  if (!/^Sample\tTarget\tCt\nControl\tGENE1\t19\.9\n/.test(pasted)) { console.log("  !! datatable / grid edit did not reach the paste view: " + JSON.stringify(pasted.slice(0, 80))); bad++; }
  else console.log("  ok datatable / a grid edit appears in the paste view");
  // Paste edit with a bad Ct reaches the grid as an outlined cell.
  await dp.getByLabel("Raw Ct table").fill(pasted.replace("\t24.25", "\toops"));
  await dp.getByRole("button", { name: "Visual grid" }).click();
  await dp.waitForTimeout(300);
  const outlined = await dp.locator(".dt-wrap td.invalid").count();
  if (outlined !== 1) { console.log(`  !! datatable / expected one outlined cell, got ${outlined}`); bad++; } else console.log("  ok datatable / a non-numeric Ct is outlined");
  check("datatable", "the status says so", await flat(dp, ".dt-status"), /1 cell outlined \(not a number\)/);
  // Template download: header and two example rows.
  const [dl] = await Promise.all([dp.waitForEvent("download"), dp.getByRole("button", { name: "Template (.csv)" }).click()]);
  const tpl = (await readFile(await dl.path(), "utf8"));
  if (tpl !== "Sample,Gene,Ct\nControl,GAPDH,18.2\nControl,GAPDH,18.4\n") { console.log("  !! datatable / template was " + JSON.stringify(tpl)); bad++; } else console.log("  ok datatable / Template (.csv) has the header and two example rows");
  // Import by file picker.
  await dp.locator('.dt-wrap input[type="file"]').setInputFiles({ name: "ct.tsv", mimeType: "text/tab-separated-values", buffer: Buffer.from("Sample\tGene\tCt\nA\tG1\t20.1\nA\tG1\t20.2\nB\tG1\t22.0\nB\tG1\t22.1\nA\tREF\t18\nA\tREF\t18.1\nB\tREF\t18\nB\tREF\t18.1\n") });
  await dp.waitForTimeout(500);
  check("datatable", "an imported file is read", await flat(dp, ".dt-status"), /^8 rows/);
  check("datatable", "and analysed", await body(dp), /8 wells/);
  // An instrument export with metadata lines stays as pasted, read-only in the grid.
  await dp.getByRole("button", { name: "Paste CSV/TSV" }).click();
  const qs = "* Block Type = 96-Well\n[Results]\nWell,Sample Name,Target Name,CT\n1,Ctrl,GAPDH,18.1\n2,Ctrl,GAPDH,18.2\n3,Drug,GAPDH,18.0\n4,Ctrl,GENE1,24.1\n5,Drug,GENE1,22.0";
  await dp.getByLabel("Raw Ct table").fill(qs);
  await dp.getByRole("button", { name: "Visual grid" }).click();
  check("datatable", "a vendor export is used exactly as pasted", await body(dp), /used exactly as pasted/);
  const kept = await dp.evaluate(() => window.XK.grid.live[0].value);
  if (kept !== qs) { console.log("  !! datatable / the vendor text was rewritten"); bad++; } else console.log("  ok datatable / the vendor text is untouched by the view switch");
  await dp.close();

  // Dynamic columns: + Add group, and more than 40 rows opens the text view.
  const bp = await open("barplot");
  const before = await bp.locator(".dt-wrap .sheet thead input.sheet-h").count();
  await bp.getByRole("button", { name: "+ Add group" }).click();
  await bp.waitForTimeout(200);
  const after = await bp.locator(".dt-wrap .sheet thead input.sheet-h").count();
  if (after !== before + 1) { console.log(`  !! datatable / + Add group gave ${before} -> ${after} columns`); bad++; } else console.log("  ok datatable / + Add group adds a sample column");
  const big = ["Gene\tS1\tS2"].concat(Array.from({ length: 60 }, (_, i) => `G${i}\t${i}\t${i + 1}`)).join("\n");
  await bp.evaluate((t) => window.XK.grid.live[0].load(t), big);
  await bp.waitForTimeout(300);
  const pressed = await bp.locator(".dt-tab[aria-pressed=true]").innerText();
  if (pressed !== "Paste CSV/TSV") { console.log("  !! datatable / a 60-row table opened in " + pressed); bad++; } else console.log("  ok datatable / more than 40 rows defaults to the text view");
  await bp.close();

  // Phone width: the toolbar wraps and nothing overflows the page horizontally.
  const mctx = await b.newContext({ viewport: { width: 375, height: 800 } });
  const mp = await mctx.newPage();
  await mp.goto(`${base}/heatmap-calculator.html`, { waitUntil: "networkidle" });
  await mp.getByRole("button", { name: "Load Demo Matrix" }).click();
  await mp.waitForTimeout(400);
  const overflow = await mp.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  if (overflow > 1) { console.log(`  !! datatable / the page scrolls sideways by ${overflow}px at 375px`); bad++; } else console.log("  ok datatable / no sideways overflow at 375px");
  await mctx.close();
}

{
  // Survival and ROC tools: sample loads, an unusable row is reported, the cutoff slider and the direction menu act.
  const sp = await open("survival-analysis");
  const km = async () => sp.locator(".fig-stage svg").first().evaluate((s) => s.textContent);
  if (!/Number at risk/.test(await km())) { console.log("  !! survival / the number-at-risk table is missing"); bad++; } else console.log("  ok survival / number at risk is drawn");
  await sp.getByRole("button", { name: "Sample: cohort PFS" }).click(); await sp.waitForTimeout(300);
  if (!/Standard/.test(await km()) || !/Time \(months\)/.test(await km())) { console.log("  !! survival / the PFS sample did not load"); bad++; } else console.log("  ok survival / the second sample loads with its time unit");
  await sp.getByLabel("Number at risk table").uncheck(); await sp.waitForTimeout(200);
  if (/Number at risk/.test(await km())) { console.log("  !! survival / the number-at-risk table stayed"); bad++; } else console.log("  ok survival / the number-at-risk table can be hidden");
  await sp.getByLabel("Report survival at time").fill("12"); await sp.waitForTimeout(300);
  if (!/S\(12\)/.test(await sp.locator(".card").filter({ hasText: "Survival by group" }).first().innerText())) { console.log("  !! survival / survival at a time is missing"); bad++; } else console.log("  ok survival / survival at a chosen time is reported");
  await sp.close();
  const rp = await open("roc-auc");
  const auc = async () => (await rp.locator(".card").filter({ hasText: "Area under the curve" }).first().innerText());
  if (!/0\.928/.test(await auc())) { console.log("  !! roc / the sample AUC is not 0.928"); bad++; } else console.log("  ok roc / the sample AUC is 0.928");
  await rp.getByLabel("Direction").selectOption("lower"); await rp.waitForTimeout(300);
  if (!/0\.072/.test(await auc())) { console.log("  !! roc / the lower-is-positive direction did not give 0.072"); bad++; } else console.log("  ok roc / switching the direction gives 1 - AUC");
  await rp.getByLabel("Direction").selectOption("higher");
  await rp.locator("input[type=range]").evaluate((el) => { el.value = 5.0; el.dispatchEvent(new Event("input", { bubbles: true })); }); await rp.waitForTimeout(300);
  if (!/cutoff \u2265 4\.998/.test(await rp.locator(".card").filter({ hasText: "Confusion matrix" }).first().innerText())) { console.log("  !! roc / the cutoff slider did not update the table"); bad++; } else console.log("  ok roc / the cutoff slider updates the confusion matrix");
  await rp.close();
}

{
  // Plasmid editor workbench: tabs, map sync, base editing with feature shifts, auto-annotate, the cloning wizards, GenBank round trip and Sanger alignment.
  const pe = await open("plasmid-editor");
  const stat = async () => (await pe.locator(".pe-status").innerText()).replace(/\s+/g, " ");
  const tabCount = () => pe.locator(".pe-tab").count();
  const ok = (name, cond, detail) => { if (!cond) { console.log("  !! plasmid-editor / " + name + (detail ? ": " + detail : "")); bad++; } else console.log("  ok plasmid-editor / " + name); };
  ok("three demo constructs open as tabs", (await tabCount()) === 3);
  ok("the circular map is drawn with a feature and unique cutters", (await pe.locator(".pe-map-svg .pe-feat").count()) >= 2 && (await pe.locator(".pe-map-svg .pe-enz").count()) >= 5);
  await pe.locator(".pe-map-svg .pe-enz[data-enz='EcoRI'] text").click();
  ok("clicking an enzyme selects its 6 bp site in the sequence", /Length 6 bp/.test(await stat()), await stat());
  await pe.locator(".pe-map-svg .pe-enz[data-enz='EcoRI'] text").hover();
  ok("hovering an enzyme shows the stepped cut", /5'-G\^AATTC-3'/.test(await pe.locator(".pe-tip").innerText()));
  await pe.locator(".pe-map-svg .pe-enz[data-enz='BamHI'] text").click({ modifiers: ["Shift"] });
  ok("shift-click between two sites selects the fragment between the cuts", /Length 21 bp/.test(await stat()), await stat());
  pe.setDefaultTimeout(8000);
  const featRange = (label) => pe.evaluate((l) => { for (const tr of document.querySelectorAll(".pe-sidebody tbody tr")) if (tr.querySelector("input").value === l) return tr.children[2].innerText; return null; }, label);
  const before = await featRange("AmpR");
  await pe.locator(".pe-seq .pe-line").first().click({ position: { x: 120, y: 30 } });
  await pe.keyboard.type("ACGT");
  const after = await featRange("AmpR");
  const shifted = (r) => +r.split("..")[0];
  ok("typing four bases shifts the downstream feature by four", shifted(after) === shifted(before) + 4, before + " -> " + after);
  await pe.keyboard.press("Control+z");
  ok("undo puts the feature back", (await featRange("AmpR")) === before);
  // Inline Undo/Redo beside Replace and Delete, and the workspace shortcuts.
  const inl = (n) => pe.locator(".pe-editrow button[data-undo='" + n + "']");
  ok("inline Undo and Redo sit beside Replace and Delete with shortcut tooltips", (await inl("undo").getAttribute("title")).startsWith("Undo (Ctrl+Z)") && (await inl("redo").getAttribute("title")).startsWith("Redo (Ctrl+Y)"));
  ok("inline Redo is enabled after an undo", !(await inl("redo").isDisabled()));
  await inl("redo").click();
  ok("inline Redo re-applies the typed bases", (await featRange("AmpR")) === after);
  await inl("undo").click();
  ok("inline Undo reverses them again", (await featRange("AmpR")) === before);
  await pe.keyboard.press("Control+y");
  ok("Ctrl+Y redoes", (await featRange("AmpR")) === after);
  await pe.keyboard.press("Control+Shift+z");
  ok("Ctrl+Shift+Z redoes nothing more and does not break", (await featRange("AmpR")) === after);
  await pe.keyboard.press("Control+z");
  ok("Ctrl+Z undoes", (await featRange("AmpR")) === before);
  await pe.locator("input.pe-insert").focus();
  await pe.keyboard.press("Control+y");
  ok("shortcuts do not fire while a text field has focus", (await featRange("AmpR")) === before);
  await pe.locator(".pe-seq").focus();
  await pe.keyboard.press("Control+y");
  ok("shortcuts work again from the sequence view", (await featRange("AmpR")) === after);
  await inl("undo").click();
  await pe.selectOption("select[aria-label='Add a demo construct']", "3");
  await pe.getByRole("button", { name: "Auto-annotate" }).click();
  ok("auto-annotate finds EGFP in an unannotated insert", /EGFP/.test(await pe.locator(".pe-notice").innerText()), await pe.locator(".pe-notice").innerText());
  await pe.locator(".pe-tab", { hasText: "pUC19" }).click();
  await pe.getByRole("tab", { name: "Clone" }).click();
  ok("the ligation wizard reports the incompatible orientation", /ends do not fit/.test(await pe.locator(".pe-wiz-out").innerText()));
  await pe.getByRole("button", { name: "Open product in new tab" }).first().click();
  ok("the ligated product opens as a tab with its history", (await tabCount()) === 5 && /Original[\s\S]*Digested[\s\S]*Ligated/.test((await pe.locator(".pe-hist").innerText())));
  await pe.locator(".pe-seq").focus();
  await pe.keyboard.press("Control+z");
  ok("Undo on a fresh cloning product closes it and returns to the source tab", (await tabCount()) === 4);
  await pe.keyboard.press("Control+y");
  ok("Redo reopens the cloning product", (await tabCount()) === 5);
  await pe.selectOption("select[aria-label='Add a demo construct']", "gg");
  await pe.getByRole("tab", { name: "Clone" }).click();
  await pe.getByRole("tab", { name: "Golden Gate" }).click();
  // Earlier steps left other constructs open (real pUC19, ligation products) that are ticked by default; assemble only the demo set.
  for (const row of await pe.locator(".pe-check").all()) await row.locator("input").setChecked(/GG-/.test(await row.innerText()));
  await pe.getByRole("button", { name: "Assemble", exact: true }).click();
  ok("Golden Gate joins the destination and two parts by overhang", /no BsaI site left/.test(await pe.locator(".pe-wiz-out").innerText()));
  await pe.locator(".pe-tab", { hasText: "pCMV-EGFP" }).first().click();
  await pe.getByRole("tab", { name: "Clone" }).click();
  await pe.getByRole("tab", { name: "Site-directed mutagenesis" }).click();
  ok("mutagenesis shows the codon change and primers", /Mut_F/.test(await pe.locator(".pe-wiz-out").innerText()));
  await pe.getByRole("tab", { name: "Sanger" }).click();
  await pe.getByRole("button", { name: "Try a synthetic read" }).click();
  await pe.waitForTimeout(300);
  ok("a Sanger read aligns, lists its mismatch and draws the trace", /1 mismatch/.test(await pe.locator(".pe-sanger-out").innerText()) && (await pe.locator(".pe-trace").count()) === 1);
  const dl = pe.waitForEvent("download");
  await pe.getByRole("button", { name: "GenBank", exact: true }).click();
  const file = await dl;
  const gbPath = "/tmp/xook-pe-roundtrip.gb";
  await file.saveAs(gbPath);
  const nBefore = await tabCount();
  await pe.getByLabel("Open GenBank or FASTA files").setInputFiles(gbPath);
  await pe.waitForTimeout(400);
  ok("an exported GenBank file reopens as a new tab", (await tabCount()) === nBefore + 1);
  await pe.close();
  const mob = await b.newContext({ viewport: { width: 390, height: 800 } });
  const mp = await mob.newPage();
  await mp.goto(`${base}/plasmid-editor-calculator.html`, { waitUntil: "networkidle" });
  await mp.waitForTimeout(500);
  const ov = await mp.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  ok("no sideways page scroll at 390 px", ov <= 1, ov + "px");
  const cols = await mp.evaluate(() => getComputedStyle(document.querySelector(".pe-grid")).gridTemplateColumns.split(" ").length);
  ok("the two panes stack on a phone", cols === 1, cols + " columns");
  await mob.close();
}

console.log(bad ? `\n${bad} problem(s)` : "\nall edge cases guarded");
await b.close(); srv.close();
process.exit(bad ? 1 : 0);
