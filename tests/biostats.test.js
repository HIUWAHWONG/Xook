/* The Stat Test engine (js/lib/biostats.js), checked against SciPy 1.18.1 and statsmodels 0.15.0.
 *
 * Every expected number below was produced outside Xook (scipy.stats / statsmodels in a Python 3.13 venv,
 * data rounded to 2-3 decimals so the same numbers are typed here). The comment on each block names the call.
 * Where SciPy has no function (Games-Howell, Dunn, simple effects) the reference is an independent
 * re-computation from the published formula that uses scipy.stats.studentized_range / norm / t for the tails.
 * Dunnett: scipy.stats.dunnett integrates by quasi-Monte Carlo (its p values move by about 1e-4 from seed to seed),
 * so it is compared at 3e-4 absolute and anchored to Dunnett's published critical value (df 20, 3 comparisons, 2.54).
 */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
require("../js/lib/stats.js");
require("../js/lib/biostats.js");
const B = globalThis.XK.biostats, S = globalThis.XK.stats;

const close = (got, want, tol, what) => {
  const err = Math.abs(got - want) / Math.max(Math.abs(want), 1e-12);
  assert.ok(err <= tol, what + ": got " + got + ", expected " + want + " (relative error " + err.toExponential(2) + ")");
};
const near = (got, want, abs, what) => assert.ok(Math.abs(got - want) <= abs, what + ": got " + got + ", expected " + want);

// ---- reference data (generated once from SciPy / statsmodels; see the header) ----
const REF = {
 "shapiro": [
  {
   "x": [
    11.121,
    7.993,
    9.197
   ],
   "W": 0.9826456958111853,
   "p": 0.7476698200558038
  },
  {
   "x": [
    1.846,
    2.863,
    0.525,
    2.315
   ],
   "W": 0.9486000748170365,
   "p": 0.7073829757919214
  },
  {
   "x": [
    10.171,
    3.416,
    10.168,
    5.857,
    12.816
   ],
   "W": 0.9315027595387201,
   "p": 0.6066536999609027
  },
  {
   "x": [
    0.779,
    1.048,
    1.091,
    0.611,
    1.286,
    1.132
   ],
   "W": 0.9313539445106979,
   "p": 0.5905976698201587
  },
  {
   "x": [
    1.584,
    0.3,
    1.116,
    1.213,
    0.847,
    0.716,
    0.672,
    0.449
   ],
   "W": 0.972150020599185,
   "p": 0.9143252039885164
  },
  {
   "x": [
    10.329,
    7.33,
    11.11,
    11.722,
    9.166,
    14.022,
    9.94,
    9.786,
    11.393,
    10.704,
    7.102
   ],
   "W": 0.9575871887081919,
   "p": 0.7412701169035281
  },
  {
   "x": [
    1.832,
    1.185,
    0.527,
    0.666,
    1.691,
    0.518,
    0.834,
    0.667,
    0.393,
    0.774,
    1.204,
    2.657
   ],
   "W": 0.8618610945104606,
   "p": 0.05158559816686845
  },
  {
   "x": [
    13.642,
    12.058,
    12.092,
    10.754,
    7.365,
    9.894,
    11.718,
    9.952,
    9.592,
    6.21,
    7.642,
    6.275,
    8.774,
    10.214,
    6.463
   ],
   "W": 0.9471383868026386,
   "p": 0.4805618629561674
  },
  {
   "x": [
    0.97,
    1.48,
    0.677,
    0.439,
    0.998,
    0.593,
    1.297,
    1.143,
    0.608,
    1.184,
    2.193,
    1.956,
    1.178,
    1.307,
    1.223,
    0.884,
    1.022,
    0.324,
    0.637,
    0.728
   ],
   "W": 0.9416214539448702,
   "p": 0.2572662154762551
  },
  {
   "x": [
    1.293,
    0.782,
    1.906,
    0.977,
    1.779,
    1.057,
    0.661,
    0.652,
    2.952,
    0.686,
    0.585,
    0.757,
    0.536,
    1.752,
    0.676,
    0.613,
    1.492,
    1.538,
    0.586,
    0.896,
    0.806,
    0.41,
    0.571,
    0.342,
    2.013,
    0.931,
    1.481,
    1.034,
    0.631,
    0.588
   ],
   "W": 0.8483059211089122,
   "p": 0.000571523965420265
  },
  {
   "x": [
    0.677,
    2.134,
    0.888,
    1.938,
    1.143,
    3.384,
    0.682,
    0.601,
    1.266,
    1.837,
    0.658,
    1.688,
    0.797,
    1.352,
    0.809,
    0.633,
    0.72,
    1.452,
    1.01,
    1.22,
    0.609,
    0.631,
    1.715,
    0.842,
    0.789,
    0.499,
    0.628,
    2.113,
    3.374,
    0.426,
    0.634,
    2.969,
    0.398,
    0.335,
    1.451,
    1.027,
    0.5,
    2.257,
    1.359,
    0.875,
    1.346,
    0.977,
    2.93,
    1.233,
    0.789,
    1.638,
    0.647,
    1.251,
    2.292,
    1.176
   ],
   "W": 0.8654660819027318,
   "p": 4.171116519831413e-05
  },
  {
   "x": [
    0.613,
    0.367,
    1.079,
    0.447,
    0.909,
    0.854,
    0.568,
    2.421,
    1.291,
    0.899,
    1.187,
    1.436,
    0.982,
    1.535,
    4.379,
    1.14,
    0.812,
    2.007,
    1.272,
    1.028,
    1.641,
    1.117,
    1.535,
    1.273,
    2.429,
    2.584,
    1.229,
    0.965,
    1.624,
    0.534,
    1.501,
    0.759,
    1.266,
    0.729,
    0.677,
    1.541,
    0.955,
    1.24,
    0.771,
    1.118,
    0.688,
    1.342,
    0.76,
    0.937,
    1.088,
    0.554,
    1.709,
    0.668,
    0.502,
    1.275,
    0.556,
    0.687,
    0.985,
    0.633,
    0.811,
    0.79,
    2.1,
    0.642,
    0.932,
    0.44,
    0.606,
    1.729,
    1.639,
    0.267,
    0.528,
    1.256,
    0.71,
    1.41,
    0.367,
    0.498,
    0.662,
    1.522,
    1.128,
    0.84,
    0.598,
    0.66,
    0.583,
    1.355,
    1.052,
    1.157,
    1.059,
    1.052,
    1.185,
    0.728,
    0.872,
    0.611,
    1.004,
    0.596,
    1.292,
    1.305,
    0.791,
    0.598,
    0.677,
    1.61,
    1.864,
    0.681,
    1.636,
    1.983,
    1.596,
    1.535,
    0.333,
    0.918,
    0.825,
    0.651,
    1.264,
    0.653,
    0.804,
    0.321,
    0.351,
    1.516,
    0.684,
    0.454,
    0.563,
    1.014,
    1.604,
    1.298,
    2.935,
    0.691,
    1.147,
    0.657,
    0.656,
    1.273,
    1.147,
    0.284,
    0.945,
    2.537,
    0.206,
    1.221,
    2.247,
    0.495,
    2.014,
    1.577,
    1.266,
    0.764,
    1.311,
    0.732,
    0.247,
    1.622,
    0.824,
    0.631,
    0.66,
    1.317,
    0.745,
    1.088,
    0.815,
    2.726,
    0.396,
    2.009,
    0.722,
    1.007,
    0.712,
    1.675,
    1.357,
    0.316,
    0.788,
    0.773,
    0.552,
    0.765,
    1.451,
    1.442,
    1.016,
    2.039,
    0.7,
    0.728,
    0.469,
    0.786,
    0.84,
    1.423,
    0.68,
    0.366,
    1.528,
    0.679,
    0.484,
    0.723,
    0.349,
    1.629,
    0.422,
    0.629,
    0.781,
    0.772,
    0.576,
    0.802,
    1.047,
    1.757,
    2.123,
    1.579,
    0.407,
    0.74,
    0.674,
    0.509,
    0.719,
    0.965,
    0.799,
    1.237,
    0.703,
    0.277,
    1.193,
    0.959,
    4.311,
    1.624
   ],
   "W": 0.8453837008093454,
   "p": 2.581196998360892e-13
  }
 ],
 "levene_groups": [
  [
   8.17,
   9.01,
   10.3,
   11.27,
   11.18,
   9.14,
   10.9,
   9.11
  ],
  [
   9.69,
   11.47,
   8.33,
   8.34,
   13.34,
   8.85,
   14.04,
   12.63,
   9.24
  ],
  [
   8.22,
   8.72,
   8.64,
   8.81,
   8.19,
   8.12,
   9.59
  ]
 ],
 "levene_median": {
  "F": 4.752288996942393,
  "p": 0.019836720379181084
 },
 "levene_mean": {
  "F": 14.916901565727091,
  "p": 9.304654825047504e-05
 },
 "t": {
  "a": [
   10.75,
   9.78,
   10.64,
   11.64,
   10.19,
   12.67,
   10.36
  ],
  "b": [
   12.24,
   13.31,
   10.32,
   8.76,
   17.7,
   16.11,
   11.61,
   7.66,
   12.88
  ],
  "welch": {
   "t": -1.2519742132972291,
   "df": 9.835975560069148,
   "p": 0.23953161148980812,
   "lo": -3.9705729719451304,
   "hi": 1.1178745592467214
  },
  "student": {
   "t": -1.1206436322296327,
   "df": 14.0,
   "p": 0.28129560462765296,
   "lo": -4.156222202649808,
   "hi": 1.3035237899513983
  }
 },
 "paired": {
  "a": [
   9.35,
   8.76,
   11.42,
   9.89,
   10.13,
   9.9,
   10.79,
   8.66
  ],
  "b": [
   10.25,
   10.04,
   12.34,
   11.12,
   11.07,
   11.31,
   11.84,
   9.37
  ],
  "t": -12.776988711930045,
  "df": 7,
  "p": 4.168925861798339e-06,
  "lo": -1.2502477725131798,
  "hi": -0.8597522274868197
 },
 "mw_exact": {
  "x": [
   1.1,
   2.3,
   3.8,
   4.2,
   5.9,
   6.4
  ],
  "y": [
   2.9,
   7.1,
   8.4,
   9.0,
   10.2,
   11.5,
   12.7
  ],
  "U": 4.0,
  "p": 0.013986013986013986
 },
 "mw_ties": {
  "x": [
   3,
   1,
   4,
   1,
   5,
   9,
   2,
   6,
   5,
   3,
   5
  ],
  "y": [
   2,
   7,
   1,
   8,
   2,
   8,
   1,
   8,
   2,
   8
  ],
  "U": 50.5,
  "p": 0.7756993479747689
 },
 "mw_big": {
  "x": [
   1.252,
   -0.787,
   0.952,
   -0.211,
   0.945,
   1.14,
   -0.14,
   -1.516,
   2.19,
   0.743,
   0.291,
   2.147,
   -1.404,
   -0.759,
   0.017,
   -1.925,
   0.727,
   -1.731
  ],
  "y": [
   1.531,
   0.507,
   1.149,
   0.573,
   0.551,
   -0.608,
   0.22,
   1.037,
   2.042,
   1.383,
   2.324,
   0.595,
   1.588,
   1.331,
   1.884,
   0.243,
   1.082
  ],
  "U": 85.0,
  "p": 0.02453977033268033
 },
 "mw_asym": {
  "x": [
   -0.312,
   1.214,
   -0.974,
   0.157,
   0.494,
   -0.057,
   2.087,
   -0.032,
   1.651,
   0.759,
   -0.761,
   -1.678,
   0.736,
   -0.826,
   -1.091,
   0.051,
   -0.493,
   -0.937,
   -0.868,
   1.201,
   -0.494,
   -1.092,
   0.867,
   0.096,
   1.014,
   0.467,
   1.141,
   -0.081,
   0.151,
   -1.187
  ],
  "y": [
   -0.351,
   0.176,
   0.125,
   0.264,
   0.954,
   0.969,
   -0.79,
   0.941,
   -0.858,
   -0.234,
   0.625,
   -1.475,
   1.152,
   -1.174,
   -0.329,
   -0.327,
   -0.937,
   0.957,
   -0.05,
   1.973,
   0.605,
   -1.715,
   0.369,
   -1.117,
   1.842
  ],
  "U": 369.5,
  "p": 0.9326454269355317
 },
 "wil_exact": {
  "a": [
   8.53,
   8.99,
   8.69,
   10.36,
   11.15,
   9.29,
   9.6,
   9.4,
   9.9,
   10.67,
   9.86,
   9.59
  ],
  "b": [
   8.34,
   9.23,
   8.32,
   10.72,
   12.49,
   9.87,
   11.53,
   9.51,
   12.12,
   11.28,
   10.15,
   9.95
  ],
  "W": 9.0,
  "p": 0.01611328125
 },
 "wil_ties": {
  "a": [
   5,
   6,
   7,
   8,
   9,
   10,
   11,
   12,
   13
  ],
  "b": [
   5,
   7,
   6,
   9,
   9,
   12,
   13,
   12,
   16
  ],
  "W": 2.0,
  "p": 0.08898415384687434
 },
 "k": [
  [
   9.47,
   9.05,
   11.22,
   10.77,
   9.6,
   10.85
  ],
  [
   10.09,
   11.13,
   11.91,
   13.41,
   7.85,
   11.06,
   10.32
  ],
  [
   15.47,
   13.94,
   12.01,
   14.79,
   16.4,
   11.4,
   16.51,
   7.98
  ],
  [
   9.73,
   10.71,
   10.93,
   11.42,
   10.88,
   10.15
  ]
 ],
 "anova": {
  "F": 4.796474168859695,
  "p": 0.009728569378680605
 },
 "anova_welch": {
  "F": 2.9267963096036858,
  "df1": 3.0,
  "df2": 12.236013255821568,
  "p": 0.07621878105108469
 },
 "anova_bf": {
  "F": 5.7300269658830345,
  "df1": 1.757624491859214,
  "df2": 13.638427047227799,
  "p": 0.018158098828977697
 },
 "kruskal": {
  "H": 9.158352229780803,
  "p": 0.027257937482405452
 },
 "kruskal_ties": {
  "g": [
   [
    1,
    2,
    2,
    3,
    4
   ],
   [
    2,
    3,
    3,
    5,
    6,
    6
   ],
   [
    4,
    6,
    6,
    7,
    8,
    9,
    9
   ]
  ],
  "H": 10.71011089367254,
  "p": 0.004724207547881138
 },
 "tukey": [
  [
   1.0,
   0.9227416922355064,
   0.015344628101794822,
   0.9722363011129197
  ],
  [
   0.9227416922355064,
   1.0,
   0.04944030456613402,
   0.9979804764345585
  ],
  [
   0.015344628101794822,
   0.04944030456613402,
   1.0,
   0.04291543047404167
  ],
  [
   0.9722363011129197,
   0.9979804764345585,
   0.04291543047404167,
   1.0
  ]
 ],
 "tukey_stat": [
  [
   0.0,
   -0.6642857142857093,
   -3.402499999999998,
   -0.4766666666666648
  ],
  [
   0.6642857142857093,
   0.0,
   -2.738214285714289,
   0.18761904761904447
  ],
  [
   3.402499999999998,
   2.738214285714289,
   0.0,
   2.9258333333333333
  ],
  [
   0.4766666666666648,
   -0.18761904761904447,
   -2.9258333333333333,
   0.0
  ]
 ],
 "srange": [
  {
   "q": 3.5,
   "k": 3,
   "df": 20,
   "sf": 0.055891849081749934
  },
  {
   "q": 4.5,
   "k": 4,
   "df": 10,
   "sf": 0.04113776684193382
  },
  {
   "q": 2.2,
   "k": 2,
   "df": 5,
   "sf": 0.18051834490646856
  },
  {
   "q": 6.0,
   "k": 5,
   "df": 30,
   "sf": 0.0017027584562946396
  },
  {
   "q": 3.0,
   "k": 6,
   "df": 2.5,
   "sf": 0.46866979793664154
  },
  {
   "q": 9.0,
   "k": 3,
   "df": 1,
   "sf": 0.14838306535248968
  },
  {
   "q": 4.0,
   "k": 10,
   "df": 60,
   "sf": 0.15045780872208958
  },
  {
   "q": 5.5,
   "k": 3,
   "df": 8,
   "sf": 0.011405799143566764
  },
  {
   "q": 3.2,
   "k": 3,
   "df": 1000,
   "sf": 0.06163161078464097
  },
  {
   "q": 2.9,
   "k": 4,
   "df": 40000.0,
   "sf": 0.16964452003588093
  }
 ],
 "gameshowell": [
  {
   "i": 0,
   "j": 1,
   "p": 0.8087797470299467
  },
  {
   "i": 0,
   "j": 2,
   "p": 0.05410167663349974
  },
  {
   "i": 0,
   "j": 3,
   "p": 0.7083355262984437
  },
  {
   "i": 1,
   "j": 2,
   "p": 0.1703670891769199
  },
  {
   "i": 1,
   "j": 3,
   "p": 0.9925102440919198
  },
  {
   "i": 2,
   "j": 3,
   "p": 0.09738607012531508
  }
 ],
 "dunnett": [
  0.8606843110069755,
  0.00848268760614046,
  0.9458691699702999
 ],
 "dunn": [
  {
   "i": 0,
   "j": 1,
   "z": -0.9489559905211852,
   "p": 0.3426429958012661
  },
  {
   "i": 0,
   "j": 2,
   "z": -2.8188572436790547,
   "p": 0.004819494730569489
  },
  {
   "i": 0,
   "j": 3,
   "z": -0.6546536707079772,
   "p": 0.5126907602619233
  },
  {
   "i": 1,
   "j": 2,
   "z": -1.9213759556927255,
   "p": 0.05468432757701284
  },
  {
   "i": 1,
   "j": 3,
   "z": 0.2695897700344278,
   "p": 0.7874758713745911
  },
  {
   "i": 2,
   "j": 3,
   "z": 2.1190030314552892,
   "p": 0.034090210759525584
  }
 ],
 "twoway_bal": {
  "rec": [
   [
    "WT",
    "0h",
    10.35
   ],
   [
    "WT",
    "0h",
    10.56
   ],
   [
    "WT",
    "0h",
    12.31
   ],
   [
    "WT",
    "0h",
    10.37
   ],
   [
    "WT",
    "6h",
    9.93
   ],
   [
    "WT",
    "6h",
    11.27
   ],
   [
    "WT",
    "6h",
    12.16
   ],
   [
    "WT",
    "6h",
    11.72
   ],
   [
    "WT",
    "24h",
    14.84
   ],
   [
    "WT",
    "24h",
    13.03
   ],
   [
    "WT",
    "24h",
    13.03
   ],
   [
    "WT",
    "24h",
    12.02
   ],
   [
    "KO",
    "0h",
    12.83
   ],
   [
    "KO",
    "0h",
    13.15
   ],
   [
    "KO",
    "0h",
    12.21
   ],
   [
    "KO",
    "0h",
    10.96
   ],
   [
    "KO",
    "6h",
    12.46
   ],
   [
    "KO",
    "6h",
    14.14
   ],
   [
    "KO",
    "6h",
    13.15
   ],
   [
    "KO",
    "6h",
    13.83
   ],
   [
    "KO",
    "24h",
    17.75
   ],
   [
    "KO",
    "24h",
    17.66
   ],
   [
    "KO",
    "24h",
    18.8
   ],
   [
    "KO",
    "24h",
    17.54
   ]
  ],
  "rows": {
   "C(A, Sum)": {
    "ss": 45.07300416666668,
    "df": 1.0,
    "F": 53.68487893320275,
    "p": 8.368384759407615e-07
   },
   "C(B, Sum)": {
    "ss": 72.12880833333325,
    "df": 2.0,
    "F": 42.955050529279454,
    "p": 1.4045352430802606e-07
   },
   "C(A, Sum):C(B, Sum)": {
    "ss": 12.143558333333322,
    "df": 2.0,
    "F": 7.231883818223616,
    "p": 0.004952930743212474
   }
  },
  "res": {
   "ss": 15.112525000000007,
   "df": 18.0
  },
  "mse": 0.8395847222222226
 },
 "twoway_unbal": {
  "rec": [
   [
    "WT",
    "0h",
    10.35
   ],
   [
    "WT",
    "0h",
    12.31
   ],
   [
    "WT",
    "0h",
    10.37
   ],
   [
    "WT",
    "6h",
    9.93
   ],
   [
    "WT",
    "6h",
    11.72
   ],
   [
    "WT",
    "24h",
    14.84
   ],
   [
    "WT",
    "24h",
    13.03
   ],
   [
    "WT",
    "24h",
    13.03
   ],
   [
    "WT",
    "24h",
    12.02
   ],
   [
    "KO",
    "0h",
    12.83
   ],
   [
    "KO",
    "0h",
    12.21
   ],
   [
    "KO",
    "0h",
    10.96
   ],
   [
    "KO",
    "6h",
    12.46
   ],
   [
    "KO",
    "6h",
    14.14
   ],
   [
    "KO",
    "6h",
    13.15
   ],
   [
    "KO",
    "6h",
    13.83
   ],
   [
    "KO",
    "24h",
    17.66
   ],
   [
    "KO",
    "24h",
    18.8
   ],
   [
    "KO",
    "24h",
    17.54
   ]
  ],
  "rows": {
   "C(A, Sum)": {
    "ss": 34.69444999999978,
    "df": 1.0,
    "F": 35.419876312947636,
    "p": 4.812564150450236e-05
   },
   "C(B, Sum)": {
    "ss": 63.548802094240756,
    "df": 2.0,
    "F": 32.43877205163952,
    "p": 8.83999830426202e-06
   },
   "C(A, Sum):C(B, Sum)": {
    "ss": 11.609868062827253,
    "df": 2.0,
    "F": 5.9263094067636874,
    "p": 0.014815378742835084
   }
  },
  "res": {
   "ss": 12.733750000000006,
   "df": 13.0
  },
  "mse": 0.9795192307692312
 },
 "twoway_post": [
  {
   "a": "WT",
   "b1": "0h",
   "b2": "6h",
   "diff": -0.3724999999999987,
   "p": 0.5724607497939821,
   "sidak": 0.9218501814877567,
   "tukey": 0.8350379566871584
  },
  {
   "a": "WT",
   "b1": "0h",
   "b2": "24h",
   "diff": -2.3324999999999996,
   "p": 0.002047127893948847,
   "sidak": 0.006128820062969775,
   "tukey": 0.005522033024299655
  },
  {
   "a": "WT",
   "b1": "6h",
   "b2": "24h",
   "diff": -1.9600000000000009,
   "p": 0.007276958445407964,
   "sidak": 0.021672398308536844,
   "tukey": 0.01897134323034011
  },
  {
   "a": "KO",
   "b1": "0h",
   "b2": "6h",
   "diff": -1.1074999999999982,
   "p": 0.10457316211646027,
   "sidak": 0.28205641229354284,
   "tukey": 0.22895252082719042
  },
  {
   "a": "KO",
   "b1": "0h",
   "b2": "24h",
   "diff": -5.649999999999999,
   "p": 7.028931427262728e-08,
   "sidak": 2.1086792789670739e-07,
   "tukey": 2.0375717124654358e-07
  },
  {
   "a": "KO",
   "b1": "6h",
   "b2": "24h",
   "diff": -4.5425,
   "p": 1.5212878314210545e-06,
   "sidak": 4.563856551120793e-06,
   "tukey": 4.375925990340868e-06
  }
 ],
 "anova_bf_p_classic": 0.009345915658509884
};

test("Shapiro-Wilk W and p match scipy.stats.shapiro for n = 3 ... 200", () => {
  for (const s of REF.shapiro) {
    const r = B.shapiroWilk(s.x);
    close(r.W, s.W, 1e-6, "W (n = " + s.x.length + ")");
    close(r.p, s.p, 1e-5, "p (n = " + s.x.length + ")");
  }
  assert.ok(Number.isNaN(B.shapiroWilk([1, 2]).W), "fewer than 3 values");
  assert.ok(Number.isNaN(B.shapiroWilk([4, 4, 4, 4]).W), "identical values");
});

test("Shapiro-Wilk separates a normal-looking sample from a skewed one", () => {
  const sym = [-1.6, -1.1, -0.7, -0.35, -0.1, 0.1, 0.35, 0.7, 1.1, 1.6];
  const skew = [1, 1.1, 1.2, 1.3, 1.5, 1.8, 2.5, 4, 9, 30];
  assert.ok(B.shapiroWilk(sym).p > 0.5);
  assert.ok(B.shapiroWilk(skew).p < 0.01);
});

test("Brown-Forsythe and Levene match scipy.stats.levene", () => {
  let r = B.levene(REF.levene_groups);                       // levene(*g, center='median')
  close(r.F, REF.levene_median.F, 1e-9, "BF F"); close(r.p, REF.levene_median.p, 1e-7, "BF p");
  assert.strictEqual(r.df1, 2); assert.strictEqual(r.df2, 21);
  r = B.levene(REF.levene_groups, { center: "mean" });       // levene(*g, center='mean')
  close(r.F, REF.levene_mean.F, 1e-9, "Levene F"); close(r.p, REF.levene_mean.p, 1e-7, "Levene p");
});

test("Welch's and Student's t test match scipy.stats.ttest_ind, with the 95% CI of the difference", () => {
  let r = B.ttest(REF.t.a, REF.t.b, "welch");                // ttest_ind(equal_var=False).confidence_interval()
  close(r.t, REF.t.welch.t, 1e-10, "t"); close(r.df, REF.t.welch.df, 1e-10, "df"); close(r.p, REF.t.welch.p, 1e-8, "p");
  close(r.ciLow, REF.t.welch.lo, 1e-8, "CI low"); close(r.ciHigh, REF.t.welch.hi, 1e-8, "CI high");
  r = B.ttest(REF.t.a, REF.t.b, "student");                  // ttest_ind(equal_var=True)
  close(r.t, REF.t.student.t, 1e-10, "t"); assert.strictEqual(r.df, REF.t.a.length + REF.t.b.length - 2);
  close(r.p, REF.t.student.p, 1e-8, "p"); close(r.ciLow, REF.t.student.lo, 1e-8, "CI low");
});

test("paired t test matches scipy.stats.ttest_rel", () => {
  const r = B.ttest(REF.paired.a, REF.paired.b, "paired");
  close(r.t, REF.paired.t, 1e-10, "t"); close(r.p, REF.paired.p, 1e-8, "p"); close(r.ciLow, REF.paired.lo, 1e-8, "CI");
  assert.throws(() => B.ttest([1, 2, 3], [1, 2], "paired"), /same number/);
});

test("Mann-Whitney U: exact p matches scipy.stats.mannwhitneyu(method='exact'), asymptotic matches method='asymptotic'", () => {
  for (const key of ["mw_exact", "mw_big"]) {
    const d = REF[key], r = B.mannWhitney(d.x, d.y);
    assert.strictEqual(r.method, "exact");
    close(r.U, d.U, 1e-12, key + " U"); close(r.p, d.p, 1e-8, key + " p");
  }
  for (const key of ["mw_ties", "mw_asym"]) {                // ties, and n1 + n2 > 40 (use_continuity=True)
    const d = REF[key], r = B.mannWhitney(d.x, d.y);
    assert.ok(/normal approximation/.test(r.method));
    close(r.U, d.U, 1e-12, key + " U"); close(r.p, d.p, 1e-8, key + " p");
  }
  // Complete separation of 3 vs 3 values: exact two-sided p = 2/C(6,3) = 0.1, so it cannot reach 0.05.
  close(B.mannWhitney([1, 2, 3], [4, 5, 6]).p, 0.1, 1e-12, "3 vs 3");
});

test("Wilcoxon signed-rank: exact matches scipy.stats.wilcoxon(method='exact'); ties and zeros match method='approx', correction=True", () => {
  let d = REF.wil_exact, r = B.wilcoxon(d.a, d.b);
  assert.strictEqual(r.method, "exact"); close(r.W, d.W, 1e-12, "W"); close(r.p, d.p, 1e-9, "p");
  d = REF.wil_ties; r = B.wilcoxon(d.a, d.b);
  assert.ok(/normal approximation/.test(r.method)); assert.ok(r.zeros > 0);
  close(r.W, d.W, 1e-12, "W (ties)"); close(r.p, d.p, 1e-7, "p (ties)");
  // Five pairs, all in one direction: exact two-sided p = 2/2^5 = 0.0625, above 0.05 whatever the data.
  close(B.wilcoxon([2, 3, 4, 5, 6], [1, 1, 1, 1, 1]).p, 0.0625, 1e-12, "5 pairs");
});

test("one-way ANOVA matches scipy.stats.f_oneway", () => {
  const r = B.oneWayAnova(REF.k);
  close(r.F, REF.anova.F, 1e-10, "F"); close(r.p, REF.anova.p, 1e-7, "p");
  assert.strictEqual(r.df1, 3); assert.strictEqual(r.df2, 23);
});

test("Welch's ANOVA matches statsmodels anova_oneway(use_var='unequal', welch_correction=True)", () => {
  const r = B.welchAnova(REF.k), ref = REF.anova_welch;
  close(r.F, ref.F, 1e-9, "F"); close(r.df1, ref.df1, 1e-12, "df1"); close(r.df2, ref.df2, 1e-9, "df2"); close(r.p, ref.p, 1e-6, "p");
});

test("Brown-Forsythe ANOVA: F and df2 match statsmodels anova_oneway(use_var='bf'); p from the F(k - 1, df2) tail", () => {
  const r = B.brownForsytheAnova(REF.k), ref = REF.anova_bf;
  close(r.F, ref.F, 1e-9, "F"); close(r.df2, ref.df2, 1e-9, "df2");
  assert.strictEqual(r.df1, 3, "classic F* uses k - 1 numerator degrees of freedom (statsmodels applies a further Satterthwaite correction)");
  close(r.p, REF.anova_bf_p_classic, 1e-6, "p = scipy.stats.f.sf(F*, 3, df2)");
});

test("Kruskal-Wallis matches scipy.stats.kruskal, with and without ties", () => {
  let r = B.kruskalWallis(REF.k);
  close(r.H, REF.kruskal.H, 1e-10, "H"); close(r.p, REF.kruskal.p, 1e-7, "p");
  r = B.kruskalWallis(REF.kruskal_ties.g);
  close(r.H, REF.kruskal_ties.H, 1e-10, "H (ties)"); close(r.p, REF.kruskal_ties.p, 1e-7, "p (ties)");
});

test("studentized range tail matches scipy.stats.studentized_range.sf, including non-integer and huge df", () => {
  for (const s of REF.srange) close(B.tukeyP(s.q, s.k, s.df), s.sf, 2e-4, "sf(q=" + s.q + ", k=" + s.k + ", df=" + s.df + ")");
  for (const s of REF.srange.slice(0, 8)) close(B.tukeyP(s.q, s.k, s.df), s.sf, 1e-6, "tight sf(q=" + s.q + ", k=" + s.k + ", df=" + s.df + ")");
  // The published 5% point of the studentized range: q(3, 20) = 3.578.
  near(B.tukeyP(3.578, 3, 20), 0.05, 5e-4, "q(0.05; 3, 20)");
});

test("Tukey HSD adjusted p values match scipy.stats.tukey_hsd (unequal n: Tukey-Kramer)", () => {
  const r = B.tukeyHSD(REF.k);
  assert.strictEqual(r.pairs.length, 6);
  for (const p of r.pairs) close(p.padj, REF.tukey[p.i][p.j], 2e-5, "p " + p.i + "-" + p.j);
});

test("Games-Howell matches the formula with scipy.stats.studentized_range.sf and Welch df", () => {
  const r = B.gamesHowell(REF.k);
  r.pairs.forEach((p, n) => { assert.strictEqual(p.i, REF.gameshowell[n].i); assert.strictEqual(p.j, REF.gameshowell[n].j); close(p.padj, REF.gameshowell[n].p, 1e-5, "p " + p.i + "-" + p.j); });
});

test("Dunnett's adjusted p values agree with scipy.stats.dunnett and with the published critical value", () => {
  const r = B.dunnett(REF.k, 0);
  r.pairs.forEach((p, n) => near(p.padj, REF.dunnett[n], 3e-4, "p vs control, group " + p.i));
  // Dunnett (1955) table: two-sided 5% point with df = 20 and 3 treatments against one control is 2.54.
  const base = [-1.2, -0.7, -0.2, 0.3, 0.8, 1.3], mse = S.variance(base), se = Math.sqrt(mse * 2 / 6);
  const shift = (d) => base.map((v) => v + d);
  const q = B.dunnett([shift(0), shift(2.54 * se), shift(0), shift(0)], 0);
  assert.strictEqual(q.df, 20);
  near(q.pairs[0].padj, 0.05, 5e-4, "p at the tabulated critical value");
  // One comparison with equal n and df: Dunnett reduces to the ordinary two-sided t test.
  const two = B.dunnett([[10, 11, 12, 13], [14, 15, 16, 18]], 0);
  close(two.pairs[0].padj, two.pairs[0].p === undefined ? 0 : S.tP(two.pairs[0].t, 6), 1e-6, "one comparison = t test");
});

test("Dunn's test: z and p match the rank-sum formula (scipy.stats.rankdata, norm.sf); Holm and Bonferroni adjust", () => {
  const raw = B.dunn(REF.k, "none");
  raw.pairs.forEach((p, n) => { close(p.z, REF.dunn[n].z, 1e-9, "z"); close(p.p, REF.dunn[n].p, 1e-9, "p"); });
  const holm = B.dunn(REF.k, "holm"), bonf = B.dunn(REF.k, "bonferroni");
  const want = S.holm(raw.pairs.map((p) => p.p));
  holm.pairs.forEach((p, n) => close(p.padj, want[n], 1e-12, "Holm"));
  bonf.pairs.forEach((p, n) => close(p.padj, Math.min(1, raw.pairs[n].p * 6), 1e-12, "Bonferroni"));
});

test("two-way ANOVA (Type III, sum coding) matches statsmodels anova_lm(typ=3) on a balanced and an unbalanced design", () => {
  const names = ["C(A, Sum)", "C(B, Sum)", "C(A, Sum):C(B, Sum)"];
  for (const key of ["twoway_bal", "twoway_unbal"]) {
    const d = REF[key], fit = B.twoWayAnova(d.rec.map((r) => ({ a: r[0], b: r[1], y: r[2] })));
    fit.table.forEach((row, i) => {
      close(row.ss, d.rows[names[i]].ss, 1e-8, key + " SS " + row.name); close(row.F, d.rows[names[i]].F, 1e-8, key + " F " + row.name);
      close(row.p, d.rows[names[i]].p, 1e-6, key + " p " + row.name); assert.strictEqual(row.df, d.rows[names[i]].df);
    });
    close(fit.residual.ss, d.res.ss, 1e-8, "residual SS"); assert.strictEqual(fit.residual.df, d.res.df); close(fit.msE, d.mse, 1e-8, "MSE");
  }
});

test("two-way ANOVA: guards for empty cells, no replicates and single-level factors", () => {
  const rec = [["a", "x", 1], ["a", "y", 2], ["b", "x", 3]];
  assert.throws(() => B.twoWayAnova(rec.map((r) => ({ a: r[0], b: r[1], y: r[2] }))), /empty/);
  assert.throws(() => B.twoWayAnova([{ a: "a", b: "x", y: 1 }, { a: "a", b: "y", y: 2 }]), /two levels/);
  // One value per combination: the interaction cannot be told from error, so it is left out and the additive model is fitted.
  const single = B.twoWayAnova([["a", "x", 1], ["a", "y", 2], ["b", "x", 3], ["b", "y", 5]].map((r) => ({ a: r[0], b: r[1], y: r[2] })));
  assert.strictEqual(single.replicated, false); assert.strictEqual(single.table.length, 2); assert.strictEqual(single.residual.df, 1);
});

test("simple-effect comparisons: Sidak and Tukey adjusted p match the independent computation", () => {
  const fit = B.twoWayAnova(REF.twoway_bal.rec.map((r) => ({ a: r[0], b: r[1], y: r[2] })));
  for (const method of ["sidak", "tukey"]) {
    const post = B.twoWayPost(fit, "B within A", method).comparisons;
    assert.strictEqual(post.length, 6);
    for (const c of post) {
      const ref = REF.twoway_post.find((x) => x.a === c.c1.a && x.b1 === c.c1.b && x.b2 === c.c2.b);
      close(c.diff, ref.diff, 1e-9, "difference"); close(c.p, ref.p, 1e-8, "raw p"); close(c.padj, ref[method], 1e-5, method + " p");
    }
  }
  assert.strictEqual(B.twoWayPost(fit, "all", "bonferroni").comparisons.length, 15);
});

test("the advisor follows the design, normality and variance", () => {
  const base = { k: 2, paired: false, normal: true, equalVar: true, minN: 10, nPairs: 0 };
  assert.strictEqual(B.advise(base).test, "student");
  assert.strictEqual(B.advise(Object.assign({}, base, { equalVar: false })).test, "welch");
  assert.strictEqual(B.advise(Object.assign({}, base, { normal: false })).test, "mannwhitney");
  assert.strictEqual(B.advise(Object.assign({}, base, { paired: true })).test, "paired");
  assert.strictEqual(B.advise(Object.assign({}, base, { paired: true, normal: false, nPairs: 5 })).test, "wilcoxon");
  assert.ok(B.advise(Object.assign({}, base, { paired: true, normal: false, nPairs: 5 })).caution.some((c) => /fewer than 6 pairs/.test(c)));
  const k3 = Object.assign({}, base, { k: 3 });
  assert.deepStrictEqual([B.advise(k3).test, B.advise(k3).post], ["anova", "tukey"]);
  assert.deepStrictEqual([B.advise(Object.assign({}, k3, { equalVar: false })).test, B.advise(Object.assign({}, k3, { equalVar: false })).post], ["welch-anova", "gameshowell"]);
  assert.deepStrictEqual([B.advise(Object.assign({}, k3, { normal: false })).test, B.advise(Object.assign({}, k3, { normal: false })).post], ["kruskal", "dunn"]);
  assert.ok(B.advise(Object.assign({}, base, { minN: 4 })).caution.some((c) => /little power/.test(c)));
});

test("analyze(): auto choice, manual override, post-hoc families and paired differences", () => {
  const groups = [{ name: "Control", values: [10.1, 9.8, 10.4, 10.0, 9.9, 10.2] }, { name: "Low", values: [11.2, 11.6, 10.9, 11.4, 11.1, 11.5] }, { name: "High", values: [13.1, 12.8, 13.5, 13.0, 12.9, 13.3] }];
  let r = B.analyze({ groups });
  assert.strictEqual(r.test, "anova"); assert.strictEqual(r.post, "tukey"); assert.strictEqual(r.pairs.length, 3); assert.ok(r.main.p < 1e-6);
  r = B.analyze({ groups, post: "dunnett", control: 0 });
  assert.strictEqual(r.postName, "Dunnett's test"); assert.strictEqual(r.pairs.length, 2);
  r = B.analyze({ groups, test: "kruskal" });
  assert.strictEqual(r.post, "dunn"); assert.ok(r.overridden);
  r = B.analyze({ groups, test: "welch-anova", post: "tukey" });
  assert.strictEqual(r.post, "gameshowell", "a Welch ANOVA is followed by Games-Howell, not by a pooled-variance procedure");
  r = B.analyze({ groups: groups.slice(0, 2), paired: true });
  assert.strictEqual(r.test, "paired"); assert.strictEqual(r.normality.length, 1); assert.ok(/Differences/.test(r.normality[0].name));
  assert.throws(() => B.analyze({ groups: [groups[0], { name: "x", values: [1, 2] }], paired: true }), /same number/);
  assert.throws(() => B.analyze({ groups: [groups[0]] }), /two groups/);
});

test("fmtP uses exact values, then P < 0.0001, and the star toggle", () => {
  assert.strictEqual(B.fmtP(0.0032), "P = 0.0032"); assert.strictEqual(B.fmtP(0.5), "P = 0.50");
  assert.strictEqual(B.fmtP(0.00004), "P < 0.0001"); assert.strictEqual(B.fmtP(0.00042), "P = 0.00042");
  assert.strictEqual(B.fmtP(0.03, "stars"), "*"); assert.strictEqual(B.fmtP(0.004, "stars"), "**");
  assert.strictEqual(B.fmtP(0.0004, "stars"), "***"); assert.strictEqual(B.fmtP(0.2, "stars"), "ns");
});

test("the methods paragraph states n, the checks, the test and the post-hoc, and cites only what is asked", () => {
  const groups = [{ name: "WT", values: [1, 2, 3, 4, 5, 6] }, { name: "KO", values: [3, 4, 5, 6, 7, 9] }, { name: "Rescue", values: [2, 3, 5, 5, 6, 7] }];
  const rep = B.analyze({ groups, post: "dunnett", control: 0 });
  const seen = [];
  const text = B.methodsText(rep, {}, (...k) => { seen.push(...k); return "[" + k.join("+") + "]"; });
  for (const w of ["WT n = 6", "Shapiro", "Brown", "one-way analysis of variance", "Dunnett", "WT", "P < 0.05", "two-sided"]) assert.ok(text.includes(w), w);
  assert.ok(seen.includes("royston") && seen.includes("dunnett"));
  const plain = B.methodsText(rep, {}, null);
  assert.ok(!/\[/.test(plain) && plain.includes("Dunnett"));
});

test("a Stat Test run is deterministic and fast enough for the page", () => {
  const t0 = Date.now();
  const groups = Array.from({ length: 6 }, (_, g) => ({ name: "G" + g, values: Array.from({ length: 10 }, (_, i) => 10 + g * 0.7 + Math.sin(i * 7 + g) * 2) }));
  const r = B.analyze({ groups });
  assert.strictEqual(r.pairs.length, 15);
  assert.ok(Date.now() - t0 < 3000, "analysis took " + (Date.now() - t0) + " ms");
});

// ---- the legal guard for this feature: no third-party analysis software is named ----
const j = (...p) => p.join("");
const FORBIDDEN = [j("graph", "pad"), j("pri", "sm"), j("sp", "ss"), j("med", "calc"), j("mini", "tab"), j("sigma", "plot"), j("flow", "jo"), j("snap", "gene"), j("bench", "ling"), j("image", "j")];
test("Stat Test files, guide and generated pages name no third-party software", () => {
  const re = new RegExp(FORBIDDEN.join("|"), "i");
  const root = path.join(__dirname, "..");
  const files = ["js/lib/biostats.js", "js/tools/stat-test.js", "seo/guides/guide-biostatistics-test-selection.html", "stat-test-calculator.html",
    "guide-biostatistics-test-selection.html", "tests/biostats.test.js"].filter((f) => fs.existsSync(path.join(root, f)));
  assert.ok(files.length >= 4, "found " + files.join(", "));
  for (const f of files) {
    const text = fs.readFileSync(path.join(root, f), "utf8");
    // This test file spells the words from fragments, so it can be scanned as well.
    const m = re.exec(text);
    assert.ok(!m, f + " mentions \"" + (m && m[0]) + "\"");
  }
});
