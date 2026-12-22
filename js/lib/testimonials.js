/*
 * Xook - curated researcher testimonials for the home page banner.
 *
 * Edit this list freely as real feedback arrives. Each entry is plain text (the banner builds its
 * nodes with textContent, so no HTML or entities are needed): { quote, author, role }.
 */
(function (root) {
  "use strict";
  const XK = root.XK = root.XK || {};

  XK.testimonials = [
    { quote: "Saved me 15 minutes setting up qPCR and antibody dilutions right at the bench.", author: "M. Chen", role: "Postdoc \u00b7 Molecular Biology" },
    { quote: "Fast, zero-login plasmid maps and gel simulations that actually work offline in the lab.", author: "J. Park", role: "Research Associate \u00b7 Cell & Gene Therapy" },
    { quote: "Love having Bench Log and QR tube labels in one place without uploading sequences anywhere.", author: "A. Patel", role: "PhD Candidate \u00b7 Bioinformatics" },
  ];
})(typeof globalThis !== "undefined" ? globalThis : this);
