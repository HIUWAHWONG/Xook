/* Xook - one line icon per tool.
 * All drawn on the same 24 x 24 grid with a 1.6 stroke, round caps and joins, so the set reads as one family.
 * Paths use currentColor; the tile supplies the colour. */
(function (root) {
  "use strict";
  const I = {
    // ---------- Solutions & buffers ----------
    "solution-dilution": '<path d="M3.2 3.2h4.2v12.4a2.1 2.1 0 1 1-4.2 0Z"/><path d="M9.9 3.2h4.2v12.4a2.1 2.1 0 1 1-4.2 0Z"/><path d="M16.6 3.2h4.2v12.4a2.1 2.1 0 1 1-4.2 0Z"/><path d="M3.2 8h4.2M9.9 11.5h4.2M16.6 14.6h4.2"/>',
    buffers: '<path d="M10 2.5h4v3.2l2.7 3.4a3 3 0 0 1 .6 1.8v8.6a2 2 0 0 1-2 2H8.7a2 2 0 0 1-2-2v-8.6a3 3 0 0 1 .6-1.8L10 5.7Z"/><path d="M7.3 12.8h9.4v4.6H7.3z"/>',
    antibody: '<path d="M12 21v-7.3M12 13.7 7 7.2M12 13.7l5-6.5"/><path d="M5.2 4.8 8.8 9.6M18.8 4.8 15.2 9.6"/><circle cx="12" cy="18" r="1.4" fill="currentColor" stroke="none"/>',

    "protocol-builder": '<rect x="5" y="3.4" width="14" height="17.6" rx="2"/><path d="M9 3.4V2h6v1.4"/><path d="M8.6 9.4l1.2 1.2 2-2.2M13.4 9.8h2.4M8.6 14.6l1.2 1.2 2-2.2M13.4 15h2.4"/>',

    // ---------- Cloning & PCR ----------
    oligo: '<path d="M14.6 13.5V4.9a2.6 2.6 0 1 0-5.2 0v8.6a4.4 4.4 0 1 0 5.2 0Z"/><path d="M12 15.4V8.2"/><path d="M16.8 6.4h3.6M16.8 9.6h2.4M16.8 12.8h3.6"/>',
    "pcr-mix": '<path d="M9 2.6h6v4.6l2.1 8.2a5.2 5.2 0 0 1-10.2 0L9 7.2Z"/><path d="M8.2 13.4h7.6"/><path d="M18.5 3.2v3.6M16.7 5h3.6"/>',
    ligation: '<path d="M2.6 8v8M2.6 12h6.2M21.4 8v8M21.4 12h-6.2"/><path d="M12 9.4v5.2M9.4 12h5.2"/>',
    gibson: '<path d="M8.4 4.8a8 8 0 0 1 8.3.5"/><path d="M19.3 8.4a8 8 0 0 1-3.2 10.9"/><path d="M14.3 19.8A8 8 0 0 1 4.7 9.1"/><circle cx="18.6" cy="6.9" r="1.1" fill="currentColor" stroke="none"/><circle cx="16.4" cy="19.9" r="1.1" fill="currentColor" stroke="none"/><circle cx="4.4" cy="7.2" r="1.1" fill="currentColor" stroke="none"/>',
    restriction: '<path d="M6.6 7.4 17 16.8M6.6 16.6 17 7.2"/><circle cx="5" cy="6.2" r="1.9"/><circle cx="5" cy="17.8" r="1.9"/><path d="M19.5 12h2M2.5 12h1"/>',
    "plasmid-map": '<circle cx="12" cy="12" r="7.6"/><path d="M15.9 5.5a7.6 7.6 0 0 1 3.4 4.4" stroke-width="3"/><path d="M6.5 17.9a7.6 7.6 0 0 0 5.5 2.3" stroke-width="3"/><circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none"/>',

    dimer: '<path d="M3 8.4h13.2M3 15.6h13.2"/><path d="M8.2 8.4v7.2M11.2 8.4v7.2M14.2 8.4v7.2" stroke-width="1.3"/><path d="M16.2 8.4c2.4 0 3.4 1.4 3.4 3.6s-1 3.6-3.4 3.6"/><circle cx="21" cy="12" r="1.2" fill="currentColor" stroke="none"/>',

    // ---------- Sequences ----------
    "codon-opt": '<path d="M3 4.5h4.2v4.2H3zM9.9 4.5h4.2v4.2H9.9zM16.8 4.5H21v4.2h-4.2z"/><path d="M12 10.8v2.8l-1.6-1.6M12 13.6l1.6-1.6"/><path d="M4.5 15.8h15v4.2h-15z"/>',
    crispr: '<circle cx="12" cy="10" r="4.6"/><path d="M12 3.2v2.2M12 14.6v2.2M4.8 10H7M17 10h2.2"/><path d="M3 20.4c2.2-2.2 4.4 2.2 6.6 0s4.4 2.2 6.6 0 4.4 2.2 5.8.6"/>',
    "msa-viewer": '<path d="M3 6h18M3 10.4h18M3 14.8h18M3 19.2h18" stroke-dasharray="3 2.2"/><path d="M14 3.6v17.4" stroke-width="2.8"/>',

    // ---------- DNA, RNA & protein ----------
    "nucleic-acid": '<path d="M9 2.8v16.4a2 2 0 0 0 2 2h2a2 2 0 0 0 2-2V2.8"/><path d="M9 11.2h6"/><path d="M2.4 12h4M17.6 12h4.2M20.2 10.3 21.8 12l-1.6 1.7"/>',
    "copy-number": '<path d="M3.4 8.6h11v11h-11z"/><path d="M6.8 8.6V5.2h11v11h-3.4"/><path d="M10.2 5.2V2.4h11v11h-3.4"/>',
    qpcr: '<path d="M3.5 3.5v17h17"/><path d="M6 17.5c3.2 0 3.6-.6 4.6-3.6s1.8-6.4 4.6-6.4h5.4"/>',
    "qpcr-plate": '<circle cx="6" cy="5.6" r="1.7"/><circle cx="12" cy="5.6" r="1.7"/><circle cx="18" cy="5.6" r="1.7"/><path d="M4.5 20.5v-6h3v6M10.5 20.5V10.5h3v10M16.5 20.5v-8.5h3v8.5M3 20.5h18"/>',
    "flow-panel": '<path d="M3.4 3.4v17.2h17.2"/><circle cx="8" cy="15.5" r="1.1"/><circle cx="10.6" cy="13.2" r="1.1"/><circle cx="8.6" cy="11.4" r="1.1"/><circle cx="14.8" cy="8.4" r="1.1"/><circle cx="17.4" cy="6.6" r="1.1"/><circle cx="16.8" cy="10.6" r="1.1"/><path d="M12.6 4.4v10M12.6 14.4h6"/>',
    "protein-mw": '<circle cx="4.6" cy="15.4" r="2.1"/><circle cx="10" cy="9.6" r="2.1"/><circle cx="15" cy="15" r="2.1"/><circle cx="19.8" cy="8.6" r="2.1"/><path d="M6.1 13.9 8.6 11.2M11.5 11.1 13.6 13.4M16.4 13.5l2-3.1"/>',
    "protein-wb": '<rect x="3.4" y="3.4" width="17.2" height="17.2" rx="2"/><path d="M6.6 9h3.8M13.6 9h3.8M6.6 15h3.8M13.6 15h3.8" stroke-width="3.2"/>',

    // ---------- Cell culture & bench ----------
    cells: '<circle cx="12" cy="12" r="8.8"/><circle cx="9.4" cy="9.8" r="2"/><circle cx="15" cy="12.4" r="1.7"/><circle cx="10.6" cy="15.6" r="1.5"/>',

    doubling: '<circle cx="7.6" cy="8.2" r="3"/><circle cx="16.2" cy="8.2" r="3"/><circle cx="16.2" cy="16.6" r="3"/><circle cx="7.6" cy="16.6" r="3"/><path d="M11 8.2h2.2M16.2 11.2v2.2M11 16.6h2.2M7.6 11.2v2.2" stroke-dasharray="1.6 1.8" stroke-width="1.3"/>',

    // ---------- Data & plots ----------
    "de-analysis": '<path d="M3.4 20.4h17M4.4 20.4V3.6"/><path d="M8.6 5v13.4M16.4 5v13.4" stroke-dasharray="2.4 2.2" stroke-width="1.2"/><circle cx="6.6" cy="6.6" r="1.25" fill="currentColor" stroke="none"/><circle cx="7.8" cy="11.4" r="1.25" fill="currentColor" stroke="none"/><circle cx="10.4" cy="16.6" r="1.25" fill="currentColor" stroke="none"/><circle cx="14.4" cy="16.8" r="1.25" fill="currentColor" stroke="none"/><circle cx="17.2" cy="11.6" r="1.25" fill="currentColor" stroke="none"/><circle cx="18.8" cy="6.8" r="1.25" fill="currentColor" stroke="none"/>',
    heatmap: '<path d="M3 4.5h4.6v4.5H3zM9.5 4.5h4.6v4.5H9.5zM3 10.2h4.6v4.5H3zM9.5 10.2h4.6v4.5H9.5zM3 15.9h4.6v4.5H3zM9.5 15.9h4.6v4.5H9.5z"/><path d="M3 4.5h4.6v4.5H3zM9.5 10.2h4.6v4.5H9.5zM3 15.9h4.6v4.5H3z" fill="currentColor" fill-opacity=".55" stroke="none"/><path d="M18 4.5h2.8v15.9H18z"/><path d="M18 4.5h2.8v5.6H18z" fill="currentColor" fill-opacity=".55" stroke="none"/>',
    pca: '<path d="M3.4 20.4h17M4.4 20.4V3.6"/><ellipse cx="9.4" cy="8.6" rx="4.1" ry="3.3"/><ellipse cx="16.4" cy="16" rx="3.7" ry="3"/><circle cx="8.2" cy="7.8" r="1.1" fill="currentColor" stroke="none"/><circle cx="10.8" cy="9.4" r="1.1" fill="currentColor" stroke="none"/><circle cx="15.4" cy="15.2" r="1.1" fill="currentColor" stroke="none"/><circle cx="17.4" cy="16.8" r="1.1" fill="currentColor" stroke="none"/>',
    "enrichment-plot": '<path d="M3.4 20.4h17M4.4 20.4V3.6"/><circle cx="16.6" cy="7.2" r="3.1"/><circle cx="10.2" cy="12" r="2.2"/><circle cx="14.4" cy="16.6" r="1.5"/><circle cx="7.2" cy="17.2" r="1.1" fill="currentColor" stroke="none"/>',
    venn: '<circle cx="9" cy="12" r="6.2"/><circle cx="15" cy="12" r="6.2"/>',

    "blot-composer": '<rect x="3" y="3.5" width="18" height="6.2" rx="1.2"/><rect x="3" y="14.3" width="18" height="6.2" rx="1.2"/><path d="M12 2v20" stroke-dasharray="1.8 2.2"/><path d="M6 6.6h3M15 6.6h3.4M6 17.4h3.4M14.6 17.4h3.6" stroke-width="2.4"/>',
    stdcurve: '<path d="M3.4 20.4h17M4.4 20.4V3.6"/><path d="M6.4 18.2c4.6 0 7.6-2.2 9.4-5.4 1.4-2.5 2-4.6 2.2-6.6"/><circle cx="7.6" cy="17.6" r="1.2" fill="currentColor" stroke="none"/><circle cx="11.4" cy="15.4" r="1.2" fill="currentColor" stroke="none"/><circle cx="15" cy="11.6" r="1.2" fill="currentColor" stroke="none"/><circle cx="17.6" cy="7" r="1.2" fill="currentColor" stroke="none"/>',
    barplot: '<path d="M3.4 20.4h17M4.4 20.4V3.6"/><path d="M7.4 20.4v-6.2h3.4v6.2zM14.2 20.4V8.6h3.4v11.8z"/><path d="M9.1 14.2v-3M9.1 8.4h0M7.9 11.2h2.4M15.9 8.6V5M14.7 5h2.4"/>',
    doseresponse: '<path d="M3.4 20.4h17M4.4 20.4V3.6"/><path d="M6.4 6.6c2.8 0 3.6.6 5 3.6 1.4 3 2.2 7 7 7"/><circle cx="6.8" cy="6.6" r="1.15" fill="currentColor" stroke="none"/><circle cx="11.4" cy="10.2" r="1.15" fill="currentColor" stroke="none"/><circle cx="13.6" cy="14.6" r="1.15" fill="currentColor" stroke="none"/><circle cx="17.8" cy="17.1" r="1.15" fill="currentColor" stroke="none"/>',
    power: '<path d="M3.4 20.4h17M4.4 20.4V3.6"/><path d="M6.2 18.6c4 0 6.6-1.2 8.6-4.2 1.6-2.4 2.4-5 2.8-8"/><path d="M4.4 9.4h13.6" stroke-dasharray="2.6 2.2" stroke-width="1.2"/><circle cx="14.2" cy="9.4" r="1.6"/>',

    // ---------- Lab management ----------
    plate: '<rect x="2.4" y="5" width="19.2" height="14" rx="2"/><circle cx="7" cy="9.4" r="1.5"/><circle cx="12" cy="9.4" r="1.5"/><circle cx="17" cy="9.4" r="1.5"/><circle cx="7" cy="14.6" r="1.5"/><circle cx="12" cy="14.6" r="1.5"/><circle cx="17" cy="14.6" r="1.5"/>',
    boxes: '<path d="M3.2 6.8h17.6v13.2a1.6 1.6 0 0 1-1.6 1.6H4.8a1.6 1.6 0 0 1-1.6-1.6Z"/><path d="M2.2 3.2h19.6v3.6H2.2z"/><path d="M7.4 11.2h2.6v2.6H7.4zM14 11.2h2.6v2.6H14zM7.4 16.2h2.6v2.6H7.4zM14 16.2h2.6v2.6H14z"/>',
    labels: '<path d="M2.6 7.4a2 2 0 0 1 2-2h9.8a2 2 0 0 1 1.5.7l4.4 5a1.4 1.4 0 0 1 0 1.8l-4.4 5a2 2 0 0 1-1.5.7H4.6a2 2 0 0 1-2-2Z"/><path d="M5.6 9.4h4.2v4.2H5.6z"/><path d="M5.6 16.4h8.2"/>',
    inventory: '<path d="M3 5.5h18M3 12h18M3 18.5h18"/><path d="M5.6 2.2h3.6v3.3H5.6zM12.4 1.4h4.4v4.1h-4.4zM5.6 8.6h5v3.4h-5zM14 7.9h4v4.1h-4z"/>',
    maintenance: '<rect x="3.4" y="4.8" width="17.2" height="16" rx="2"/><path d="M3.4 9.6h17.2M8.2 2.6v4M15.8 2.6v4"/><path d="M8.8 14.9l2.4 2.4 4-4.4"/>',
    timers: '<circle cx="12" cy="13.8" r="7.4"/><path d="M12 13.8V9.6M9.4 2.4h5.2M12 2.4v3.9M18.6 7.4l1.7-1.7"/>',

    // ---------- Cell culture & bench (continued) ----------
    centrifuge: '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/><path d="M12 10V6.8M12 14v3.2M10 12H6.8M14 12h3.2" stroke-width="2.8"/><path d="M20.6 8.6a9.6 9.6 0 0 1 .5 3.4M3.4 15.4a9.6 9.6 0 0 1-.5-3.4"/>',
    // ---------- Added with the monochrome home page: every tool has a line icon ----------
    "acid-base-molarity": '<path d="M9 3h6M10 3v5.2l-5.2 9.1A2 2 0 0 0 6.5 20.5h11a2 2 0 0 0 1.7-3.2L14 8.2V3"/><path d="M9.5 15h5M12 12.5v5"/>',
    "complete-media": '<path d="M9 3h6M10 3v4l-3 5v7a2 2 0 002 2h6a2 2 0 002-2v-7l-3-5V3"/><path d="M7.5 13h9"/>',
    "freezing-medium": '<path d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9"/><path d="M9.5 4.5L12 7l2.5-2.5M9.5 19.5L12 17l2.5 2.5"/>',
    "ripa-lysis": '<circle cx="12" cy="12" r="7"/><path d="M12 5v3M12 16v3M5 12h3M16 12h3"/><circle cx="12" cy="12" r="1.5"/>',
    "pfa-fixative": '<path d="M8 3h8M10 3v6l-4.5 8.5A2 2 0 007.300 20.500h9.400a2 2 0 001.800-3L14 9V3"/><path d="M8.500 15h7"/>',
    "facs-buffer": '<path d="M5 4h14l-5.500 7v6l-3 2v-8L5 4z"/>',
    "antibiotic-working": '<g transform="rotate(-45 12 12)"><rect x="2.5" y="8" width="19" height="8" rx="4"/><path d="M12 8v8"/></g>',
    "lb-agar-plates": '<ellipse cx="12" cy="9" rx="8" ry="3.500"/><path d="M4 9v5c0 1.900 3.600 3.500 8 3.500s8-1.600 8-3.500V9"/>',
    "detergent-stock": '<path d="M12 3c3 4 5 6.500 5 9.500a5 5 0 01-10 0C7 9.500 9 7 12 3z"/><path d="M9.500 13.500a2.500 2.500 0 002.500 2.500"/>',
    "primer-resuspension": '<path d="M9 3h6M10 3v3l-4 5v8a2 2 0 002 2h8a2 2 0 002-2v-8l-4-5V3"/><path d="M8 14h8M12 14v-3"/>',
    antibiotics: '<g transform="rotate(-45 12 12)"><rect x="2.5" y="8" width="19" height="8" rx="4"/><path d="M12 8v8"/></g>',
    "batch-nucleic-acid-qc": '<path d="M4 20h16M7 20v-6M12 20V9M17 20v-8"/><path d="m14.5 5 1.6 1.6L19.5 3.2"/>',
    "buffer-ph": '<path d="M5 11h14l-1.2 8.3a2 2 0 0 1-2 1.7H8.2a2 2 0 0 1-2-1.7Z"/><path d="m14.8 3.5-3.2 11"/><path d="m13.9 3.3 1.7.5"/>',
    cfu: '<circle cx="12" cy="12" r="9"/><circle cx="9" cy="10" r="1.2"/><circle cx="14.5" cy="9" r="1"/><circle cx="13" cy="14.5" r="1.4"/><circle cx="8.5" cy="15" r=".8"/>',
    "ab1-viewer": '<path d="M2.5 18c1.7 0 1.7-12 3.3-12s1.7 12 3.4 12 1.5-7 3.2-7 1.8 7 3.5 7 1.4-4 2.6-4"/><path d="M2.5 21.5h19"/>',
    "enzyme-kinetics": '<path d="M3.5 3.5v17h17"/><path d="M6 18c1.8-8 5-11 13-11.5"/><path d="M6 5.5h13" stroke-dasharray="2 2.5"/>',
    "fcs-viewer": '<path d="M3.5 3.5v17h17"/><ellipse cx="13" cy="11.5" rx="5.8" ry="3.8" transform="rotate(-28 13 11.5)"/><circle cx="12" cy="12" r=".7"/><circle cx="15" cy="10" r=".7"/><circle cx="10" cy="14" r=".7"/>',
    "flow-cytometry-mfi": '<path d="M3 20h18"/><path d="M3 20c3 0 3-12 6-12s3 12 6 12"/><path d="M9 20c3 0 3-9 6-9s3 9 6 9"/>',
    "wb-gel-workbench": '<rect x="3" y="3" width="7" height="18" rx="1.5"/><path d="M5 8h3M5 12.5h3M5 17h3"/><path d="M13 20V9M13 20h8"/><path d="M15.5 20v-6M18 20v-9M20.5 20v-4"/>',
    "assay-plate-workbench": '<rect x="3" y="4" width="18" height="12" rx="2"/><circle cx="7.5" cy="8" r="1"/><circle cx="12" cy="8" r="1"/><circle cx="16.5" cy="8" r="1"/><circle cx="7.5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="16.5" cy="12" r="1"/><path d="M4 20c4 0 4-3 8-3s4 3 8 3"/>',
    "gel-densitometry": '<rect x="3" y="3" width="8" height="18" rx="1.5"/><path d="M5.5 8h3M5.5 13h3M5.5 17h3"/><path d="M14 19h2.2l1.6-11 1.6 8 1.2-4 1.4 7"/>',
    "survival-analysis": '<path d="M3.5 3.5v17h17"/><path d="M6 6.5h4v4h4v5h3v3h3"/>',
    "molecular-weight": '<path d="M12 3.5l6.5 3.7v7.4L12 18.3l-6.5-3.7V7.2Z"/><path d="M12 18.3v3M18.5 7.2l3-1.7"/>',
    "primer-designer": '<path d="M3 12h18"/><path d="M5 7.5h8M10.5 5l2.5 2.5-2.5 2.5"/><path d="M19 16.5h-8M13.5 14 11 16.5l2.5 2.5"/>',
    "percent-molarity": '<path d="M19 5 5 19"/><circle cx="7" cy="7" r="2.5"/><circle cx="17" cy="17" r="2.5"/>',
    "plate-reader-parser": '<rect x="2.5" y="3" width="19" height="11" rx="2"/><circle cx="7" cy="7" r="1"/><circle cx="12" cy="7" r="1"/><circle cx="17" cy="7" r="1"/><circle cx="7" cy="10.5" r="1"/><circle cx="12" cy="10.5" r="1"/><circle cx="17" cy="10.5" r="1"/><path d="M12 16.5v4M9.8 18.5l2.2 2.2 2.2-2.2"/>',
    "roc-auc": '<path d="M3.5 3.5v17h17"/><path d="M6 18 18 6" stroke-dasharray="2 2.5"/><path d="M6 18c0-9 3-12 12-12.5"/>',
    "rotor-k": '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="1.5"/><path d="M12 5.5v3M12 15.5v3M5.5 12h3M15.5 12h3"/>',
    "stat-test": '<path d="M4 20h16"/><path d="M6 20v-7h4v7M14 20v-11h4v11"/><path d="M8 9V6.5h8V9"/><path d="M12 3.2v.1"/>',
    "tally-counter": '<path d="M6 5v14M10 5v14M14 5v14M18 5v14M3.5 17 20.5 7"/>',
    "transfection-mix": '<path d="M8 3h8M9 3v13.5l3 4.5 3-4.5V3"/><path d="M9 11h6"/><circle cx="11.2" cy="14" r=".8"/><circle cx="13.2" cy="15.5" r=".8"/>',
    "transformation-efficiency": '<rect x="3" y="11" width="14" height="8" rx="4"/><circle cx="17.5" cy="6" r="2.8"/><path d="m15.7 8.4-2.2 2.6"/>',
    "upset-plot": '<path d="M6 10V6M12 10V3.5M18 10V8"/><circle cx="6" cy="14" r="1.3"/><circle cx="6" cy="19" r="1.3"/><circle cx="12" cy="14" r="1.3"/><circle cx="12" cy="19" r="1.3"/><circle cx="18" cy="19" r="1.3"/><path d="M12 15.3v2.4"/>',
  };
  root.XK = root.XK || {};
  // ---------- Simulations & workflows ----------
  I["lab-flow"] = '<rect x="3" y="4" width="6" height="5" rx="1.5"/><rect x="15" y="4" width="6" height="5" rx="1.5"/>'
    + '<rect x="15" y="15" width="6" height="5" rx="1.5"/><path d="M9 6.5h6M12 6.5v9c0 1.1.9 2 2 2h1"/>';
  I["biochem-sim"] = '<path d="M3 4v16h18"/><path d="M5 17c4 0 5-12 9-12s4 7 6 7"/>';
  // Three lanes with their wells, and bands at different heights: a gel, read at a glance.
  I["gel-sim"] = '<rect x="3.5" y="3" width="17" height="18" rx="2"/>'
    + '<path d="M6 6h3M11 6h2.5M16 6h2.5" stroke-width="2"/>'
    + '<path d="M6 10.5h3M6 14h3M6 17.5h3" stroke-width="2.4"/>'
    + '<path d="M11 12h2.5M11 16h2.5" stroke-width="2.4"/>'
    + '<path d="M16 9.5h2.5M16 15h2.5" stroke-width="2.4"/>';

  // A pipette over a row of wells with one drop falling: the liquid handler's head over its plate.
  I["liquid-handler"] = '<path d="M10 3h4v5l-1 8h-2l-1-8z"/><path d="M12 16v2.2"/>'
    + '<circle cx="12" cy="19.6" r="0.9" fill="currentColor" stroke="none"/>'
    + '<path d="M3.5 21h17"/><path d="M5 21v-2M8 21v-2M16 21v-2M19 21v-2"/>';

  // A plate of wells with a selected block: the plate map designer.
  I["plate-map-designer"] = '<rect x="3" y="5" width="18" height="14" rx="2"/>'
    + '<circle cx="7.5" cy="9.5" r="1.3"/><circle cx="12" cy="9.5" r="1.3"/><circle cx="16.5" cy="9.5" r="1.3"/>'
    + '<circle cx="7.5" cy="14.5" r="1.3"/><circle cx="12" cy="14.5" r="1.3" fill="currentColor" stroke="none"/><circle cx="16.5" cy="14.5" r="1.3" fill="currentColor" stroke="none"/>';

  // A ring with a stepped cut across a double strand: the plasmid editor workbench.
  I["plasmid-editor"] = '<circle cx="12" cy="12" r="8"/><path d="M12 4v3M4 12h3" stroke-width="1.2"/><path d="M8.5 13.5h3v-3h4" stroke-width="1.8"/><circle cx="12" cy="12" r="1" fill="currentColor" stroke="none"/>';

  // Two antiparallel strands with rungs: the sequence converter.
  I["sequence-converter"] = '<path d="M3 8h14"/><path d="M14 5l3 3-3 3"/><path d="M21 16H7"/><path d="M10 13l-3 3 3 3"/><path d="M7 8v8M12 8v8M17 8v8" stroke-width="1" opacity=".6"/>';

  // A tube with beads at the wall and a size curve: magnetic bead cleanup.
  I["bead-cleanup-simulator"] = '<path d="M8 3h5v12a2.5 2.5 0 0 1-5 0z"/><circle cx="9.6" cy="12" r=".9" fill="currentColor" stroke="none"/>'
    + '<circle cx="9.6" cy="14.5" r=".9" fill="currentColor" stroke="none"/><path d="M16 20c1-1 1.5-6 3-6s1.5 4 2.500 4"/><path d="M15.5 20.5h6"/>';

  // A gantry pipette above a deck of wells: the robot protocol compiler.
  I["robot-protocol-compiler"] = '<path d="M3 4h18"/><path d="M12 4v8"/><path d="M10.5 12h3l-1.500 4z"/>'
    + '<rect x="3" y="18" width="18" height="3" rx="1"/><circle cx="7" cy="14.500" r="1" fill="currentColor" stroke="none"/><circle cx="17" cy="14.500" r="1" fill="currentColor" stroke="none"/>';

  // A pipette tip with a drop and an air gap: the liquid class tuner.
  I["liquid-class-tuner"] = '<path d="M9 3h6v7l-2 6v2.500a1 1 0 0 1-2 0V16L9 10z"/><path d="M12 20.500v.5"/><path d="M5 7h2M17 7h2M5 11h2"/>';

  // A plate with a rising curve: the plate reader analyzer.
  I["plate-reader-analyzer"] = '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M6 16c3 0 3-8 6-8s2 0 6-1"/><circle cx="7" cy="16" r=".9" fill="currentColor" stroke="none"/><circle cx="12" cy="8" r=".9" fill="currentColor" stroke="none"/>';

  // A temperature curve with a step profile over a block: the thermocycler profile builder.
  I["figure-assembler"] = '<rect x="3" y="3" width="8" height="8" rx="1"/><rect x="13" y="3" width="8" height="8" rx="1"/><rect x="3" y="13" width="8" height="8" rx="1"/><path d="M13 14v7M13 21h8"/>';
  I["thermocycler-builder"] = '<path d="M3 18h4V8h4v6h4V6h6"/><path d="M3 21h18"/>';

  // A plug and a signal line: the hardware bridge console.
  I["hardware-bridge"] = '<rect x="4" y="9" width="9" height="6" rx="1.500"/><path d="M13 12h3M2 12h2"/><path d="M16 9v6M19 7.500c1.500 2.500 1.500 6.500 0 9"/>';

  // A Sanger trace whose peaks turn into a double trace after the cut mark (dashed line).
  I["crispr-edit"] = '<path d="M3 15c1.5 0 1.5-6 3-6s1.5 6 3 6" /><path d="M12 3v18" stroke-dasharray="2 2"/>'
    + '<path d="M13 15c1.5 0 1.5-7 3-7s1.5 7 3 7M14.5 15c1.5 0 1.5-3.5 3-3.5s1.5 3.5 3 3.5"/><path d="M3 19h18"/>';

  // A plasmid ring with a fragment arc inserted and a junction tick: assembly at a glance.
  I["cloning-sim"] = '<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 6.9 4" stroke-width="3.2"/>'
    + '<path d="M19.4 5.4v3.4h-3.4"/><path d="M12 2v3M12 19v3M3 12h2"/>';

  root.XK.icons = I;
  if (typeof module !== "undefined" && module.exports) module.exports = I;
})(typeof globalThis !== "undefined" ? globalThis : this);
