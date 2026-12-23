/* Kaplan-Meier survival analysis (js/lib/survival.js) and ROC analysis (js/lib/roc.js), checked against independent software.
 *
 * Every expected number in REF was produced outside Xook by tests/reference/survival_roc_reference.py (Python 3.13 with
 * lifelines 0.30.3, scipy 1.18.1, scikit-learn 1.10.0 and statsmodels), and typed here rounded to 12 significant digits:
 *   - KM survival and the exponential-Greenwood (log-log) interval: lifelines KaplanMeierFitter; also scipy.stats.ecdf(...).sf with
 *     confidence_interval(method="log-log") and method="linear" (the plain interval); median and its interval: lifelines
 *     median_survival_times on the interval.
 *   - Log-rank: lifelines multivariate_logrank_test and pairwise_logrank_test (raw P values).
 *   - Hazard ratio: no library routine gives the log-rank estimator, so the script recomputes O, E and V from their definitions
 *     (sums over event times of hypergeometric moments) with plain numpy.
 *   - ROC: sklearn roc_auc_score and roc_curve(drop_intermediate=False); DeLong SE from the O(m n) placement-value definition;
 *     Mann-Whitney P: scipy.stats.mannwhitneyu(method="asymptotic", use_continuity=False); Fisher: scipy.stats.fisher_exact;
 *     Wilson intervals: statsmodels proportion_confint(method="wilson"); Hanley-McNeil: the published formula in numpy.
 * Published anchor: the 6-MP trial (Freireich et al., Blood 1963) gives medians 23 and 8 weeks and a log-rank chi-square of
 * about 16.8, which the engine reproduces. The two sample sets in the tool are simulated.
 */
"use strict";
const REF = {"km":{"leukemia":{"6-MP":{"rows":[{"t":6.0,"S":0.857142857143,"sciS":0.857142857143,"lifeLo":0.619717955266,"lifeHi":0.951551747647,"linLo":0.707479311825,"linHi":1.0,"llLo":0.619717955266,"llHi":0.951551747647},{"t":7.0,"S":0.806722689076,"sciS":0.806722689076,"lifeLo":0.563146564622,"lifeHi":0.922809019203,"linLo":0.636332661137,"linHi":0.977112717014,"llLo":0.563146564622,"llHi":0.922809019203},{"t":9.0,"S":0.806722689076,"sciS":0.806722689076,"lifeLo":0.563146564622,"lifeHi":0.922809019203,"linLo":0.636332661137,"linHi":0.977112717014,"llLo":0.563146564622,"llHi":0.922809019203},{"t":10.0,"S":0.752941176471,"sciS":0.752941176471,"lifeLo":0.5031995108,"lifeHi":0.889361835169,"linLo":0.564099326679,"linHi":0.941783026262,"llLo":0.5031995108,"llHi":0.889361835169},{"t":11.0,"S":0.752941176471,"sciS":0.752941176471,"lifeLo":0.5031995108,"lifeHi":0.889361835169,"linLo":0.564099326679,"linHi":0.941783026262,"llLo":0.5031995108,"llHi":0.889361835169},{"t":13.0,"S":0.690196078431,"sciS":0.690196078431,"lifeLo":0.431610222486,"lifeHi":0.849065963349,"linLo":0.480843098173,"linHi":0.89954905869,"llLo":0.431610222486,"llHi":0.849065963349},{"t":16.0,"S":0.627450980392,"sciS":0.627450980392,"lifeLo":0.367510855988,"lifeHi":0.804912189472,"linLo":0.403909512191,"linHi":0.850992448593,"llLo":0.367510855988,"llHi":0.804912189472},{"t":17.0,"S":0.627450980392,"sciS":0.627450980392,"lifeLo":0.367510855988,"lifeHi":0.804912189472,"linLo":0.403909512191,"linHi":0.850992448593,"llLo":0.367510855988,"llHi":0.804912189472},{"t":19.0,"S":0.627450980392,"sciS":0.627450980392,"lifeLo":0.367510855988,"lifeHi":0.804912189472,"linLo":0.403909512191,"linHi":0.850992448593,"llLo":0.367510855988,"llHi":0.804912189472},{"t":20.0,"S":0.627450980392,"sciS":0.627450980392,"lifeLo":0.367510855988,"lifeHi":0.804912189472,"linLo":0.403909512191,"linHi":0.850992448593,"llLo":0.367510855988,"llHi":0.804912189472},{"t":22.0,"S":0.53781512605,"sciS":0.53781512605,"lifeLo":0.267778936767,"lifeHi":0.746790717635,"linLo":0.28648159113,"linHi":0.789148660971,"llLo":0.267778936767,"llHi":0.746790717635},{"t":23.0,"S":0.448179271709,"sciS":0.448179271709,"lifeLo":0.188052005959,"lifeHi":0.680142628495,"linLo":0.184384863841,"linHi":0.711973679577,"llLo":0.188052005959,"llHi":0.680142628495},{"t":25.0,"S":0.448179271709,"sciS":0.448179271709,"lifeLo":0.188052005959,"lifeHi":0.680142628495,"linLo":0.184384863841,"linHi":0.711973679577,"llLo":0.188052005959,"llHi":0.680142628495},{"t":32.0,"S":0.448179271709,"sciS":0.448179271709,"lifeLo":0.188052005959,"lifeHi":0.680142628495,"linLo":0.184384863841,"linHi":0.711973679577,"llLo":0.188052005959,"llHi":0.680142628495},{"t":34.0,"S":0.448179271709,"sciS":0.448179271709,"lifeLo":0.188052005959,"lifeHi":0.680142628495,"linLo":0.184384863841,"linHi":0.711973679577,"llLo":0.188052005959,"llHi":0.680142628495},{"t":35.0,"S":0.448179271709,"sciS":0.448179271709,"lifeLo":0.188052005959,"lifeHi":0.680142628495,"linLo":0.184384863841,"linHi":0.711973679577,"llLo":0.188052005959,"llHi":0.680142628495}],"median":23.0,"medCI":[13.0,null],"n":21,"events":9},"Control":{"rows":[{"t":1.0,"S":0.904761904762,"sciS":0.904761904762,"lifeLo":0.670045882235,"lifeHi":0.975294149038,"linLo":0.779213572746,"linHi":1.0,"llLo":0.670045882235,"llHi":0.975294149038},{"t":2.0,"S":0.809523809524,"sciS":0.809523809524,"lifeLo":0.568905059924,"lifeHi":0.923888828559,"linLo":0.641576285632,"linHi":0.977471333416,"llLo":0.568905059924,"llHi":0.923888828559},{"t":3.0,"S":0.761904761905,"sciS":0.761904761905,"lifeLo":0.519391415328,"lifeHi":0.893257109782,"linLo":0.579740095668,"linHi":0.944069428142,"llLo":0.519391415328,"llHi":0.893257109782},{"t":4.0,"S":0.666666666667,"sciS":0.666666666667,"lifeLo":0.425350435565,"lifeHi":0.825044008797,"linLo":0.465047327587,"linHi":0.868286005746,"llLo":0.425350435565,"llHi":0.825044008797},{"t":5.0,"S":0.571428571429,"sciS":0.571428571429,"lifeLo":0.337976953859,"lifeHi":0.749240709943,"linLo":0.359772355848,"linHi":0.78308478701,"llLo":0.337976953859,"llHi":0.749240709943},{"t":8.0,"S":0.380952380952,"sciS":0.380952380952,"lifeLo":0.18306654882,"lifeHi":0.577788677746,"linLo":0.173252705187,"linHi":0.588652056717,"llLo":0.18306654882,"llHi":0.577788677746},{"t":11.0,"S":0.285714285714,"sciS":0.285714285714,"lifeLo":0.116561326437,"lifeHi":0.481819648009,"linLo":0.0924994795311,"linHi":0.478929091898,"llLo":0.116561326437,"llHi":0.481819648009},{"t":12.0,"S":0.190476190476,"sciS":0.190476190476,"lifeLo":0.0594817013612,"lifeHi":0.377434890585,"linLo":0.0225286665841,"linHi":0.358423714368,"llLo":0.0594817013612,"llHi":0.377434890585},{"t":15.0,"S":0.142857142857,"sciS":0.142857142857,"lifeLo":0.0356573551907,"lifeHi":0.321161574681,"linLo":0.0,"linHi":0.292520688175,"llLo":0.0356573551907,"llHi":0.321161574681},{"t":17.0,"S":0.0952380952381,"sciS":0.0952380952381,"lifeLo":0.0162592602122,"lifeHi":0.261249981969,"linLo":0.0,"linHi":0.220786427254,"llLo":0.0162592602122,"llHi":0.261249981969},{"t":22.0,"S":0.047619047619,"sciS":0.047619047619,"lifeLo":0.00332446304253,"lifeHi":0.197044905699,"linLo":0.0,"linHi":0.138701380738,"llLo":0.00332446304253,"llHi":0.197044905699},{"t":23.0,"S":0.0,"sciS":0.0,"lifeLo":0.0,"lifeHi":0.0,"linLo":null,"linHi":null,"llLo":null,"llHi":null}],"median":8.0,"medCI":[4.0,11.0],"n":21,"events":21}},"xenograft":{"Vehicle":{"rows":[{"t":7.0,"S":0.9,"sciS":0.9,"lifeLo":0.473009271362,"lifeHi":0.985281393367,"linLo":0.714061490309,"linHi":1.0,"llLo":0.473009271362,"llHi":0.985281393367},{"t":16.0,"S":0.8,"sciS":0.8,"lifeLo":0.408690781633,"lifeHi":0.945872645839,"linLo":0.552081987078,"linHi":1.0,"llLo":0.408690781633,"llHi":0.945872645839},{"t":17.0,"S":0.7,"sciS":0.7,"lifeLo":0.32871659328,"lifeHi":0.891949041225,"linLo":0.415974234911,"linHi":0.984025765089,"llLo":0.32871659328,"llHi":0.891949041225},{"t":19.0,"S":0.6,"sciS":0.6,"lifeLo":0.252668897004,"lifeHi":0.827220967029,"linLo":0.296363685148,"linHi":0.903636314852,"llLo":0.252668897004,"llHi":0.827220967029},{"t":20.0,"S":0.6,"sciS":0.6,"lifeLo":0.252668897004,"lifeHi":0.827220967029,"linLo":0.296363685148,"linHi":0.903636314852,"llLo":0.252668897004,"llHi":0.827220967029},{"t":22.0,"S":0.48,"sciS":0.48,"lifeLo":0.160854669118,"lifeHi":0.744665726758,"linLo":0.158661528758,"linHi":0.801338471242,"llLo":0.160854669118,"llHi":0.744665726758},{"t":31.0,"S":0.36,"sciS":0.36,"lifeLo":0.0898715051082,"lifeHi":0.648422637271,"linLo":0.0444518853924,"linHi":0.675548114608,"llLo":0.0898715051082,"llHi":0.648422637271},{"t":35.0,"S":0.24,"sciS":0.24,"lifeLo":0.0376984682906,"lifeHi":0.537252888188,"linLo":0.0,"linHi":0.524836111287,"llLo":0.0376984682906,"llHi":0.537252888188},{"t":40.0,"S":0.12,"sciS":0.12,"lifeLo":0.00664851806734,"lifeHi":0.407910595063,"linLo":0.0,"linHi":0.338955260458,"llLo":0.00664851806734,"llHi":0.407910595063},{"t":42.0,"S":0.0,"sciS":0.0,"lifeLo":0.0,"lifeHi":0.0,"linLo":null,"linHi":null,"llLo":null,"llHi":null}],"median":22.0,"medCI":[7.0,40.0],"n":10,"events":9},"Treatment A":{"rows":[{"t":10.0,"S":0.9,"sciS":0.9,"lifeLo":0.473009271362,"lifeHi":0.985281393367,"linLo":0.714061490309,"linHi":1.0,"llLo":0.473009271362,"llHi":0.985281393367},{"t":19.0,"S":0.8,"sciS":0.8,"lifeLo":0.408690781633,"lifeHi":0.945872645839,"linLo":0.552081987078,"linHi":1.0,"llLo":0.408690781633,"llHi":0.945872645839},{"t":21.0,"S":0.7,"sciS":0.7,"lifeLo":0.32871659328,"lifeHi":0.891949041225,"linLo":0.415974234911,"linHi":0.984025765089,"llLo":0.32871659328,"llHi":0.891949041225},{"t":29.0,"S":0.583333333333,"sciS":0.583333333333,"lifeLo":0.229786518924,"lifeHi":0.820739497172,"linLo":0.267749149901,"linHi":0.898917516766,"llLo":0.229786518924,"llHi":0.820739497172},{"t":31.0,"S":0.466666666667,"sciS":0.466666666667,"lifeLo":0.14955181809,"lifeHi":0.736610236678,"linLo":0.14175286357,"linHi":0.791580469763,"llLo":0.14955181809,"llHi":0.736610236678},{"t":34.0,"S":0.35,"sciS":0.35,"lifeLo":0.0847990875984,"lifeHi":0.639759803009,"linLo":0.035997702135,"linHi":0.664002297865,"llLo":0.0847990875984,"llHi":0.639759803009},{"t":36.0,"S":0.233333333333,"sciS":0.233333333333,"lifeLo":0.0359991042031,"lifeHi":0.528827911112,"linLo":0.0,"linHi":0.513830691071,"llLo":0.0359991042031,"llHi":0.528827911112},{"t":41.0,"S":0.116666666667,"sciS":0.116666666667,"lifeLo":0.0064324438972,"lifeHi":0.400650480338,"linLo":0.0,"linHi":0.330706273616,"llLo":0.0064324438972,"llHi":0.400650480338},{"t":50.0,"S":0.0,"sciS":0.0,"lifeLo":0.0,"lifeHi":0.0,"linLo":null,"linHi":null,"llLo":null,"llHi":null}],"median":31.0,"medCI":[10.0,41.0],"n":10,"events":9},"Combination":{"rows":[{"t":4.0,"S":1.0,"sciS":1.0,"lifeLo":1.0,"lifeHi":1.0,"linLo":1.0,"linHi":1.0,"llLo":null,"llHi":null},{"t":18.0,"S":1.0,"sciS":1.0,"lifeLo":1.0,"lifeHi":1.0,"linLo":1.0,"linHi":1.0,"llLo":null,"llHi":null},{"t":29.0,"S":1.0,"sciS":1.0,"lifeLo":1.0,"lifeHi":1.0,"linLo":1.0,"linHi":1.0,"llLo":null,"llHi":null},{"t":33.0,"S":0.857142857143,"sciS":0.857142857143,"lifeLo":0.334053879292,"lifeHi":0.978561058526,"linLo":0.597917992612,"linHi":1.0,"llLo":0.334053879292,"llHi":0.978561058526},{"t":37.0,"S":0.714285714286,"sciS":0.714285714286,"lifeLo":0.258153665459,"lifeHi":0.919797456045,"linLo":0.379627853202,"linHi":1.0,"llLo":0.258153665459,"llHi":0.919797456045},{"t":42.0,"S":0.571428571429,"sciS":0.571428571429,"lifeLo":0.171866015529,"lifeHi":0.837082780349,"linLo":0.204829252304,"linHi":0.938027890553,"llLo":0.171866015529,"llHi":0.837082780349},{"t":49.0,"S":0.428571428571,"sciS":0.428571428571,"lifeLo":0.0977522021169,"lifeHi":0.734373417051,"linLo":0.0619721094473,"linHi":0.795170747696,"llLo":0.0977522021169,"llHi":0.734373417051},{"t":50.0,"S":0.285714285714,"sciS":0.285714285714,"lifeLo":0.0411317034148,"lifeHi":0.61150683265,"linLo":0.0,"linHi":0.620372146798,"llLo":0.0411317034148,"llHi":0.61150683265},{"t":60.0,"S":0.285714285714,"sciS":0.285714285714,"lifeLo":0.0411317034148,"lifeHi":0.61150683265,"linLo":0.0,"linHi":0.620372146798,"llLo":0.0411317034148,"llHi":0.61150683265}],"median":49.0,"medCI":[33.0,null],"n":10,"events":5}},"pfs":{"Standard":{"rows":[{"t":1.0,"S":0.975,"sciS":0.975,"lifeLo":0.835485459112,"lifeHi":0.996440183014,"linLo":0.926617265798,"linHi":1.0,"llLo":0.835485459112,"llHi":0.996440183014},{"t":1.3,"S":0.975,"sciS":0.975,"lifeLo":0.835485459112,"lifeHi":0.996440183014,"linLo":0.926617265798,"linHi":1.0,"llLo":0.835485459112,"llHi":0.996440183014},{"t":1.6,"S":0.923684210526,"sciS":0.923684210526,"lifeLo":0.781691763401,"lifeHi":0.974737421457,"linLo":0.840662306912,"linHi":1.0,"llLo":0.781691763401,"llHi":0.974737421457},{"t":2.2,"S":0.923684210526,"sciS":0.923684210526,"lifeLo":0.781691763401,"lifeHi":0.974737421457,"linLo":0.840662306912,"linHi":1.0,"llLo":0.781691763401,"llHi":0.974737421457},{"t":2.3,"S":0.897293233083,"sciS":0.897293233083,"lifeLo":0.748940641756,"lifeHi":0.960188779885,"linLo":0.801881135549,"linHi":0.992705330616,"llLo":0.748940641756,"llHi":0.960188779885},{"t":2.5,"S":0.870902255639,"sciS":0.870902255639,"lifeLo":0.717057175373,"lifeHi":0.944173514113,"linLo":0.765201418202,"linHi":0.976603093076,"llLo":0.717057175373,"llHi":0.944173514113},{"t":3.4,"S":0.844511278195,"sciS":0.844511278195,"lifeLo":0.686019412379,"lifeHi":0.927014211213,"linLo":0.730055031022,"linHi":0.958967525369,"llLo":0.686019412379,"llHi":0.927014211213},{"t":3.5,"S":0.818120300752,"sciS":0.818120300752,"lifeLo":0.655753462732,"lifeHi":0.908916768588,"linLo":0.696111428934,"linHi":0.94012917257,"llLo":0.655753462732,"llHi":0.908916768588},{"t":3.7,"S":0.763578947368,"sciS":0.763578947368,"lifeLo":0.594389751043,"lifeHi":0.869478242125,"linLo":0.628300356066,"linHi":0.898857538671,"llLo":0.594389751043,"llHi":0.869478242125},{"t":4.4,"S":0.736308270677,"sciS":0.736308270677,"lifeLo":0.564830759637,"lifeHi":0.848712972492,"linLo":0.595697820608,"linHi":0.876918720745,"llLo":0.564830759637,"llHi":0.848712972492},{"t":6.3,"S":0.709037593985,"sciS":0.709037593985,"lifeLo":0.535916726243,"lifeHi":0.827339652533,"linLo":0.563831108179,"linHi":0.854244079791,"llLo":0.535916726243,"llHi":0.827339652533},{"t":6.7,"S":0.681766917293,"sciS":0.681766917293,"lifeLo":0.507595008177,"lifeHi":0.805405921838,"linLo":0.532632173453,"linHi":0.830901661134,"llLo":0.507595008177,"llHi":0.805405921838},{"t":8.4,"S":0.62722556391,"sciS":0.62722556391,"lifeLo":0.45257910533,"lifeHi":0.759996945089,"linLo":0.472043287972,"linHi":0.782407839847,"llLo":0.45257910533,"llHi":0.759996945089},{"t":9.9,"S":0.599954887218,"sciS":0.599954887218,"lifeLo":0.425832045428,"lifeHi":0.736572700016,"linLo":0.442583805345,"linHi":0.757325969091,"llLo":0.425832045428,"llHi":0.736572700016},{"t":10.0,"S":0.572684210526,"sciS":0.572684210526,"lifeLo":0.399567994795,"lifeHi":0.712692875196,"linLo":0.413648367073,"linHi":0.73172005398,"llLo":0.399567994795,"llHi":0.712692875196},{"t":10.8,"S":0.545413533835,"sciS":0.545413533835,"lifeLo":0.373775356741,"lifeHi":0.688369737032,"linLo":0.385220634353,"linHi":0.705606433316,"llLo":0.373775356741,"llHi":0.688369737032},{"t":11.7,"S":0.518142857143,"sciS":0.518142857143,"lifeLo":0.348446998829,"lifeHi":0.663611512126,"linLo":0.357289650666,"linHi":0.67899606362,"llLo":0.348446998829,"llHi":0.663611512126},{"t":11.9,"S":0.490872180451,"sciS":0.490872180451,"lifeLo":0.323579876552,"lifeHi":0.638422729517,"linLo":0.329849304835,"linHi":0.651895056067,"llLo":0.323579876552,"llHi":0.638422729517},{"t":12.9,"S":0.436330827068,"sciS":0.436330827068,"lifeLo":0.275236691632,"lifeHi":0.586754040719,"linLo":0.27643879571,"linHi":0.596222858426,"llLo":0.275236691632,"llHi":0.586754040719},{"t":13.0,"S":0.409060150376,"sciS":0.409060150376,"lifeLo":0.251774217833,"lifeHi":0.560265575843,"linLo":0.250479115967,"linHi":0.567641184785,"llLo":0.251774217833,"llHi":0.560265575843},{"t":13.5,"S":0.381789473684,"sciS":0.381789473684,"lifeLo":0.22880066375,"lifeHi":0.533329055741,"linLo":0.225031537027,"linHi":0.538547410341,"llLo":0.22880066375,"llHi":0.533329055741},{"t":14.1,"S":0.354518796992,"sciS":0.354518796992,"lifeLo":0.206334229598,"lifeHi":0.505930214172,"linLo":0.200114197372,"linHi":0.508923396613,"llLo":0.206334229598,"llHi":0.505930214172},{"t":14.8,"S":0.327248120301,"sciS":0.327248120301,"lifeLo":0.184398921942,"lifeHi":0.478049787734,"linLo":0.175751805127,"linHi":0.478744435474,"llLo":0.184398921942,"llHi":0.478049787734},{"t":15.0,"S":0.327248120301,"sciS":0.327248120301,"lifeLo":0.184398921942,"lifeHi":0.478049787734,"linLo":0.175751805127,"linHi":0.478744435474,"llLo":0.184398921942,"llHi":0.478049787734},{"t":16.9,"S":0.327248120301,"sciS":0.327248120301,"lifeLo":0.184398921942,"lifeHi":0.478049787734,"linLo":0.175751805127,"linHi":0.478744435474,"llLo":0.184398921942,"llHi":0.478049787734},{"t":18.0,"S":0.294523308271,"sciS":0.294523308271,"lifeLo":0.157136929445,"lifeHi":0.446004180758,"linLo":0.145215235382,"linHi":0.443831381159,"llLo":0.157136929445,"llHi":0.446004180758},{"t":18.4,"S":0.261798496241,"sciS":0.261798496241,"lifeLo":0.131215108127,"lifeHi":0.412974144513,"linLo":0.1159529734,"linHi":0.407644019082,"llLo":0.131215108127,"llHi":0.412974144513},{"t":18.6,"S":0.261798496241,"sciS":0.261798496241,"lifeLo":0.131215108127,"lifeHi":0.412974144513,"linLo":0.1159529734,"linHi":0.407644019082,"llLo":0.131215108127,"llHi":0.412974144513},{"t":18.9,"S":0.261798496241,"sciS":0.261798496241,"lifeLo":0.131215108127,"lifeHi":0.412974144513,"linLo":0.1159529734,"linHi":0.407644019082,"llLo":0.131215108127,"llHi":0.412974144513},{"t":19.0,"S":0.218165413534,"sciS":0.218165413534,"lifeLo":0.0951839302373,"lifeHi":0.373225489534,"linLo":0.073714414264,"linHi":0.362616412804,"llLo":0.0951839302373,"llHi":0.373225489534},{"t":19.9,"S":0.218165413534,"sciS":0.218165413534,"lifeLo":0.0951839302373,"lifeHi":0.373225489534,"linLo":0.073714414264,"linHi":0.362616412804,"llLo":0.0951839302373,"llHi":0.373225489534},{"t":20.2,"S":0.16362406015,"sciS":0.16362406015,"lifeLo":0.0534667998967,"lifeHi":0.326655714331,"linLo":0.0211188405832,"linHi":0.306129279718,"llLo":0.0534667998967,"llHi":0.326655714331},{"t":27.6,"S":0.109082706767,"sciS":0.109082706767,"lifeLo":0.0228561608941,"lifeHi":0.272747887525,"linLo":0.0,"linHi":0.238094093384,"llLo":0.0228561608941,"llHi":0.272747887525},{"t":29.7,"S":0.0545413533835,"sciS":0.0545413533835,"lifeLo":0.00433197770149,"lifeHi":0.211220322785,"linLo":0.0,"linHi":0.153912838271,"llLo":0.00433197770149,"llHi":0.211220322785},{"t":31.4,"S":0.0545413533835,"sciS":0.0545413533835,"lifeLo":0.00433197770149,"lifeHi":0.211220322785,"linLo":0.0,"linHi":0.153912838271,"llLo":0.00433197770149,"llHi":0.211220322785}],"median":11.9,"medCI":[8.4,14.8],"n":40,"events":31},"Experimental":{"rows":[{"t":0.1,"S":1.0,"sciS":1.0,"lifeLo":1.0,"lifeHi":1.0,"linLo":1.0,"linHi":1.0,"llLo":null,"llHi":null},{"t":0.5,"S":1.0,"sciS":1.0,"lifeLo":1.0,"lifeHi":1.0,"linLo":1.0,"linHi":1.0,"llLo":null,"llHi":null},{"t":2.5,"S":0.973684210526,"sciS":0.973684210526,"lifeLo":0.827512731941,"lifeHi":0.996250682023,"linLo":0.92278939341,"linHi":1.0,"llLo":0.827512731941,"llHi":0.996250682023},{"t":2.6,"S":0.947368421053,"sciS":0.947368421053,"lifeLo":0.805557303638,"lifeHi":0.986571179403,"linLo":0.876371593283,"linHi":1.0,"llLo":0.805557303638,"llHi":0.986571179403},{"t":3.6,"S":0.921052631579,"sciS":0.921052631579,"lifeLo":0.77486516165,"lifeHi":0.973833347686,"linLo":0.835315816663,"linHi":1.0,"llLo":0.77486516165,"llHi":0.973833347686},{"t":5.2,"S":0.894736842105,"sciS":0.894736842105,"lifeLo":0.743415432312,"lifeHi":0.959134578493,"linLo":0.797161035446,"linHi":0.992312648764,"llLo":0.743415432312,"llHi":0.959134578493},{"t":5.3,"S":0.868421052632,"sciS":0.868421052632,"lifeLo":0.712345551708,"lifeHi":0.943010221347,"linLo":0.760944267264,"linHi":0.975897838,"llLo":0.712345551708,"llHi":0.943010221347},{"t":5.6,"S":0.842105263158,"sciS":0.842105263158,"lifeLo":0.681884594755,"lifeHi":0.925769904552,"linLo":0.726167928897,"linHi":0.958042597419,"llLo":0.681884594755,"llHi":0.925769904552},{"t":5.8,"S":0.842105263158,"sciS":0.842105263158,"lifeLo":0.681884594755,"lifeHi":0.925769904552,"linLo":0.726167928897,"linHi":0.958042597419,"llLo":0.681884594755,"llHi":0.925769904552},{"t":6.6,"S":0.81494057725,"sciS":0.81494057725,"lifeLo":0.650528050316,"lifeHi":0.907196431322,"linLo":0.691120104747,"linHi":0.938761049752,"llLo":0.650528050316,"llHi":0.907196431322},{"t":8.0,"S":0.760611205433,"sciS":0.760611205433,"lifeLo":0.59015878439,"lifeHi":0.867638772519,"linLo":0.624057665155,"linHi":0.89716474571,"llLo":0.59015878439,"llHi":0.867638772519},{"t":8.6,"S":0.733446519525,"sciS":0.733446519525,"lifeLo":0.56098274236,"lifeHi":0.846838834974,"linLo":0.591770179303,"linHi":0.875122859746,"llLo":0.56098274236,"llHi":0.846838834974},{"t":11.1,"S":0.706281833616,"sciS":0.706281833616,"lifeLo":0.532402662961,"lifeHi":0.82544362918,"linLo":0.560190793206,"linHi":0.852372874027,"llLo":0.532402662961,"llHi":0.82544362918},{"t":11.6,"S":0.679117147708,"sciS":0.679117147708,"lifeLo":0.504377523155,"lifeHi":0.80349886657,"linLo":0.529256914518,"linHi":0.828977380897,"llLo":0.504377523155,"llHi":0.80349886657},{"t":12.3,"S":0.6519524618,"sciS":0.6519524618,"lifeLo":0.476875543214,"lifeHi":0.781040064413,"linLo":0.498920838961,"linHi":0.804984084638,"llLo":0.476875543214,"llHi":0.781040064413},{"t":12.4,"S":0.624787775891,"sciS":0.624787775891,"lifeLo":0.449872223856,"lifeHi":0.758094857098,"linLo":0.46914601935,"linHi":0.780429532432,"llLo":0.449872223856,"llHi":0.758094857098},{"t":14.2,"S":0.597623089983,"sciS":0.597623089983,"lifeLo":0.423348994352,"lifeHi":0.734684579269,"linLo":0.439904588014,"linHi":0.755341591952,"llLo":0.423348994352,"llHi":0.734684579269},{"t":15.2,"S":0.570458404075,"sciS":0.570458404075,"lifeLo":0.397292275892,"lifeHi":0.710825363481,"linLo":0.411175680463,"linHi":0.729741127687,"llLo":0.397292275892,"llHi":0.710825363481},{"t":15.6,"S":0.516129032258,"sciS":0.516129032258,"lifeLo":0.346545396355,"lifeHi":0.661802946908,"linLo":0.35520054355,"linHi":0.677057520966,"llLo":0.346545396355,"llHi":0.661802946908},{"t":15.7,"S":0.516129032258,"sciS":0.516129032258,"lifeLo":0.346545396355,"lifeHi":0.661802946908,"linLo":0.35520054355,"linHi":0.677057520966,"llLo":0.346545396355,"llHi":0.661802946908},{"t":16.4,"S":0.458781362007,"sciS":0.458781362007,"lifeLo":0.294013831365,"lifeHi":0.608983471212,"linLo":0.297295939729,"linHi":0.620266784285,"llLo":0.294013831365,"llHi":0.608983471212},{"t":16.7,"S":0.458781362007,"sciS":0.458781362007,"lifeLo":0.294013831365,"lifeHi":0.608983471212,"linLo":0.297295939729,"linHi":0.620266784285,"llLo":0.294013831365,"llHi":0.608983471212},{"t":17.3,"S":0.428195937873,"sciS":0.428195937873,"lifeLo":0.266333167902,"lifeHi":0.580560629151,"linLo":0.266732543054,"linHi":0.589659332692,"llLo":0.266333167902,"llHi":0.580560629151},{"t":17.6,"S":0.428195937873,"sciS":0.428195937873,"lifeLo":0.266333167902,"lifeHi":0.580560629151,"linLo":0.266732543054,"linHi":0.589659332692,"llLo":0.266333167902,"llHi":0.580560629151},{"t":17.9,"S":0.395257788806,"sciS":0.395257788806,"lifeLo":0.236627638605,"lifeHi":0.550021397695,"linLo":0.233823756838,"linHi":0.556691820775,"llLo":0.236627638605,"llHi":0.550021397695},{"t":19.3,"S":0.395257788806,"sciS":0.395257788806,"lifeLo":0.236627638605,"lifeHi":0.550021397695,"linLo":0.233823756838,"linHi":0.556691820775,"llLo":0.236627638605,"llHi":0.550021397695},{"t":19.4,"S":0.359325262551,"sciS":0.359325262551,"lifeLo":0.204462251893,"lifeHi":0.516870015489,"linLo":0.197934557627,"linHi":0.520715967475,"llLo":0.204462251893,"llHi":0.516870015489},{"t":20.1,"S":0.359325262551,"sciS":0.359325262551,"lifeLo":0.204462251893,"lifeHi":0.516870015489,"linLo":0.197934557627,"linHi":0.520715967475,"llLo":0.204462251893,"llHi":0.516870015489},{"t":21.8,"S":0.319400233379,"sciS":0.319400233379,"lifeLo":0.169211070573,"lifeHi":0.480374768166,"linLo":0.158082964409,"linHi":0.480717502349,"llLo":0.169211070573,"llHi":0.480374768166},{"t":22.4,"S":0.279475204206,"sciS":0.279475204206,"lifeLo":0.136432845782,"lifeHi":0.442238556862,"linLo":0.12047218274,"linHi":0.438478225673,"llLo":0.136432845782,"llHi":0.442238556862},{"t":22.6,"S":0.279475204206,"sciS":0.279475204206,"lifeLo":0.136432845782,"lifeHi":0.442238556862,"linLo":0.12047218274,"linHi":0.438478225673,"llLo":0.136432845782,"llHi":0.442238556862},{"t":22.7,"S":0.232896003505,"sciS":0.232896003505,"lifeLo":0.0991486879657,"lifeHi":0.399022714405,"linLo":0.0763637543593,"linHi":0.389428252651,"llLo":0.0991486879657,"llHi":0.399022714405},{"t":27.3,"S":0.232896003505,"sciS":0.232896003505,"lifeLo":0.0991486879657,"lifeHi":0.399022714405,"linLo":0.0763637543593,"linHi":0.389428252651,"llLo":0.0991486879657,"llHi":0.399022714405},{"t":27.7,"S":0.174672002629,"sciS":0.174672002629,"lifeLo":0.0557493476841,"lifeHi":0.348335170837,"linLo":0.0212132886855,"linHi":0.328130716572,"llLo":0.0557493476841,"llHi":0.348335170837},{"t":28.5,"S":0.174672002629,"sciS":0.174672002629,"lifeLo":0.0557493476841,"lifeHi":0.348335170837,"linLo":0.0212132886855,"linHi":0.328130716572,"llLo":0.0557493476841,"llHi":0.348335170837},{"t":29.7,"S":0.0873360013145,"sciS":0.0873360013145,"lifeLo":0.0084043383605,"lifeHi":0.28830605111,"linLo":0.0,"linHi":0.230646524083,"llLo":0.0084043383605,"llHi":0.28830605111},{"t":30.7,"S":0.0873360013145,"sciS":0.0873360013145,"lifeLo":0.0084043383605,"lifeHi":0.28830605111,"linLo":0.0,"linHi":0.230646524083,"llLo":0.0084043383605,"llHi":0.28830605111}],"median":16.4,"medCI":[12.3,21.8],"n":40,"events":28}}},"logrank":{"leukemia":{"chi2":16.7929409892,"p":4.16880910933e-05,"df":1},"xenograft":{"chi2":9.6100494547,"p":0.00818849853201,"df":2},"pfs":{"chi2":2.58993507381,"p":0.107544744094,"df":1}},"pairs":{"xenograft":[{"a":"Vehicle","b":"Treatment A","chi2":0.47505226568,"p":0.490672025979},{"a":"Vehicle","b":"Combination","chi2":9.11977568355,"p":0.00252860966187},{"a":"Treatment A","b":"Combination","chi2":5.85523207213,"p":0.015530809968}]},"hr":{"leukemia":[{"ref":"6-MP","g":"Control","hr":5.14618487838,"lo":2.35068374433,"hi":11.2661768587,"O":21.0,"E":10.749499052,"V":6.25696057368}],"xenograft":[{"ref":"Vehicle","g":"Treatment A","hr":0.71065070018,"lo":0.269040147024,"hi":1.87713403837,"O":9.0,"E":10.3907730642,"V":4.07165664899},{"ref":"Vehicle","g":"Combination","hr":0.148734567125,"lo":0.0431810551948,"hi":0.512307338442,"O":5.0,"E":9.78579660793,"V":2.51144874252}],"pfs":[{"ref":"Standard","g":"Experimental","hr":0.649917317961,"lo":0.384540589662,"hi":1.09843416155,"O":28.0,"E":34.0103833946,"V":13.9481135707}]},"roc":{"continuous":{"neg":[10.0,10.6,9.45,8.22,9.09,8.02,10.12,12.68,9.02,8.76,10.98,10.71,10.21,8.14,9.94,11.39,7.31,9.08,6.2,7.42,6.32,9.53,7.47,10.54,10.31,9.63,4.97,8.92,9.9,10.23,6.94,9.04,8.04,8.38,12.12,8.38,9.93,11.77,8.83,9.78],"pos":[12.47,12.35,9.26,12.38,15.46,8.49,14.26,12.49,10.66,17.0,14.03,9.32,12.38,13.58,11.75,13.84,12.04,13.8,15.65,10.58,12.69,11.09,12.51,9.35,10.81,11.73,14.36,14.95,9.02,10.29,13.75,7.42],"auc":0.8515625,"delongAuc":0.8515625,"delongSE":0.0472825498809,"lo":0.758890405136,"hi":0.944234594864,"hmSE":0.0475997902968,"mwP":3.40064390485e-07,"youdenCut":10.58,"youdenJ":0.60625,"curve":[[0.0,0.0],[0.0,0.03125],[0.0,0.0625],[0.0,0.09375],[0.0,0.125],[0.0,0.15625],[0.0,0.1875],[0.0,0.21875],[0.0,0.25],[0.0,0.28125],[0.0,0.3125],[0.0,0.34375],[0.0,0.375],[0.025,0.375],[0.025,0.40625],[0.025,0.4375],[0.025,0.46875],[0.025,0.53125],[0.025,0.5625],[0.05,0.5625],[0.05,0.59375],[0.075,0.59375],[0.075,0.625],[0.075,0.65625],[0.1,0.65625],[0.1,0.6875],[0.125,0.6875],[0.125,0.71875],[0.15,0.71875],[0.15,0.75],[0.175,0.75],[0.175,0.78125],[0.2,0.78125],[0.225,0.78125],[0.225,0.8125],[0.25,0.8125],[0.275,0.8125],[0.3,0.8125],[0.325,0.8125],[0.35,0.8125],[0.375,0.8125],[0.4,0.8125],[0.425,0.8125],[0.45,0.8125],[0.475,0.8125],[0.5,0.8125],[0.5,0.84375],[0.5,0.875],[0.5,0.90625],[0.525,0.90625],[0.55,0.90625],[0.575,0.90625],[0.6,0.9375],[0.625,0.9375],[0.65,0.9375],[0.675,0.9375],[0.675,0.96875],[0.725,0.96875],[0.75,0.96875],[0.775,0.96875],[0.8,0.96875],[0.825,0.96875],[0.85,0.96875],[0.875,1.0],[0.9,1.0],[0.925,1.0],[0.95,1.0],[0.975,1.0],[1.0,1.0]],"conf":[{"c":10.58,"tp":25,"fn":7,"fp":7,"tn":33,"fisherP":2.7439049163e-07,"OR":16.8367346939,"sensCI":[0.612450063508,0.889761637474],"specCI":[0.680500096682,0.91254586254]},{"c":10.22,"tp":26,"fn":6,"fp":10,"tn":30,"fisherP":3.73353083321e-06,"OR":13.0,"sensCI":[0.646908447986,0.911104553104],"specCI":[0.598060385792,0.858128813609]}]},"ties":{"neg":[1.0,1.0,2.0,2.0,2.0,3.0,3.0,4.0,5.0,5.0,6.0,7.0],"pos":[2.0,3.0,3.0,4.0,4.0,5.0,6.0,6.0,7.0,7.0,8.0,9.0,9.0],"auc":0.766025641026,"delongAuc":0.766025641026,"delongSE":0.0946454793969,"lo":0.580523910108,"hi":0.951527371943,"hmSE":0.0961503856867,"mwP":0.022967120679,"youdenCut":6.0,"youdenJ":0.371794871795,"curve":[[0.0,0.0],[0.0,0.153846153846],[0.0,0.230769230769],[0.0833333333333,0.384615384615],[0.166666666667,0.538461538462],[0.333333333333,0.615384615385],[0.416666666667,0.769230769231],[0.583333333333,0.923076923077],[0.833333333333,1.0],[1.0,1.0]],"conf":[{"c":6.0,"tp":7,"fn":6,"fp":2,"tn":10,"fisherP":0.0968421052632,"OR":5.83333333333,"sensCI":[0.291437957145,0.767939321905],"specCI":[0.551969137747,0.953034857816]},{"c":4.0,"tp":10,"fn":3,"fp":5,"tn":7,"fisherP":0.110701305694,"OR":4.66666666667,"sensCI":[0.497436240533,0.918204712815],"specCI":[0.31951131255,0.806739686341]}]},"small":{"neg":[0.2,0.4,0.5,0.9,1.1],"pos":[0.8,1.3,1.6,2.0],"auc":0.9,"delongAuc":0.9,"delongSE":0.117260393996,"lo":0.670173850956,"hi":1,"hmSE":0.11938839356,"mwP":0.0500435212487,"youdenCut":1.3,"youdenJ":0.75,"curve":[[0.0,0.0],[0.0,0.25],[0.0,0.5],[0.0,0.75],[0.2,0.75],[0.4,0.75],[0.4,1.0],[0.6,1.0],[0.8,1.0],[1.0,1.0]],"conf":[{"c":1.3,"tp":3,"fn":1,"fp":0,"tn":5,"fisherP":0.047619047619,"OR":null,"sensCI":[0.300641842582,0.95441273919],"specCI":[0.565517535217,1.0]},{"c":0.9,"tp":3,"fn":1,"fp":2,"tn":3,"fisherP":0.52380952381,"OR":4.5,"sensCI":[0.300641842582,0.95441273919],"specCI":[0.230724281276,0.882379225767]}]}},"fisher":[{"t":[[8,2],[1,5]],"p":0.034965034965},{"t":[[10,0],[0,10]],"p":1.08250882245e-05},{"t":[[3,7],[7,3]],"p":0.178895407998},{"t":[[50,20],[30,60]],"p":2.91599418817e-06},{"t":[[0,5],[5,0]],"p":0.00793650793651}]};
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
require("../js/lib/stats.js");
require("../js/lib/biostats.js");
require("../js/lib/survival.js");
require("../js/lib/roc.js");
const SV = globalThis.XK.survival, R = globalThis.XK.roc;
const root = path.join(__dirname, "..");

const close = (got, want, tol, what) => {
  const err = Math.abs(got - want) / Math.max(Math.abs(want), 1e-12);
  assert.ok(err <= tol, what + ": got " + got + ", expected " + want + " (relative error " + err.toExponential(2) + ")");
};
const near = (got, want, abs, what) => assert.ok(Math.abs(got - want) <= abs, what + ": got " + got + ", expected " + want);

// The three survival data sets: the 6-MP leukaemia trial of Freireich et al. (Blood 1963; 21 + 21 patients, typed from the
// published table) and the two simulated sets shipped with the tool.
const LEUK_T = [6, 6, 6, 6, 7, 9, 10, 10, 11, 13, 16, 17, 19, 20, 22, 23, 25, 32, 32, 34, 35, 1, 1, 2, 2, 3, 4, 4, 5, 5, 8, 8, 8, 8, 11, 11, 12, 12, 15, 17, 22, 23];
const LEUK_E = [1, 1, 1, 0, 1, 0, 1, 0, 0, 1, 1, 0, 0, 0, 1, 1, 0, 0, 0, 0, 0].concat(new Array(21).fill(1));
const LEUK = LEUK_T.map((time, i) => ({ time, status: LEUK_E[i], group: i < 21 ? "6-MP" : "Control" }));
const DATA = {
  leukemia: LEUK,
  xenograft: SV.parseTable(SV.SAMPLES.xenograft.data).records,
  pfs: SV.parseTable(SV.SAMPLES.pfs.data).records,
};
const groupsOf = (recs) => Array.from(new Set(recs.map((r) => r.group))).map((name) => {
  const rs = recs.filter((r) => r.group === name);
  return { name, times: rs.map((r) => r.time), status: rs.map((r) => r.status) };
});

// ---------- Kaplan-Meier ----------
test("Kaplan-Meier S(t) equals lifelines KaplanMeierFitter and scipy.stats.ecdf at every observed time", () => {
  let checked = 0;
  for (const [set, byGroup] of Object.entries(REF.km)) for (const [g, ref] of Object.entries(byGroup)) {
    const grp = groupsOf(DATA[set]).find((x) => x.name === g);
    const km = SV.kaplanMeier(grp.times, grp.status);
    assert.strictEqual(km.n, ref.n); assert.strictEqual(km.events, ref.events);
    for (const row of ref.rows) {
      const s = SV.survivalAt(km, row.t);
      close(s.S, row.S, 1e-10, set + "/" + g + " S(" + row.t + ") vs lifelines");
      close(s.S, row.sciS, 1e-10, set + "/" + g + " S(" + row.t + ") vs scipy");
      checked++;
    }
  }
  assert.ok(checked > 100);
});

test("the log-log (exponential Greenwood) interval equals lifelines and scipy method='log-log'; the plain interval equals scipy method='linear'", () => {
  let checked = 0;
  for (const [set, byGroup] of Object.entries(REF.km)) for (const [g, ref] of Object.entries(byGroup)) {
    const grp = groupsOf(DATA[set]).find((x) => x.name === g);
    const ll = SV.kaplanMeier(grp.times, grp.status, { ci: "loglog" }), pl = SV.kaplanMeier(grp.times, grp.status, { ci: "plain" });
    for (const row of ref.rows) {
      const a = SV.survivalAt(ll, row.t), b = SV.survivalAt(pl, row.t);
      if (row.S > 0 && row.S < 1 && row.lifeLo !== null && row.lifeHi !== null) {
        close(a.lo, row.lifeLo, 1e-9, set + "/" + g + " log-log low at " + row.t + " vs lifelines");
        close(a.hi, row.lifeHi, 1e-9, set + "/" + g + " log-log high at " + row.t + " vs lifelines");
        checked++;
      }
      if (row.llLo !== null && row.llHi !== null && row.S > 0 && row.S < 1) {
        close(a.lo, row.llLo, 1e-9, set + "/" + g + " log-log low at " + row.t + " vs scipy");
        close(a.hi, row.llHi, 1e-9, set + "/" + g + " log-log high at " + row.t + " vs scipy");
      }
      if (row.linLo !== null && row.linHi !== null && row.S > 0 && row.S < 1) {
        near(b.lo, row.linLo, 1e-10, set + "/" + g + " plain low at " + row.t + " vs scipy linear");
        near(b.hi, row.linHi, 1e-10, set + "/" + g + " plain high at " + row.t + " vs scipy linear");
      }
    }
  }
  assert.ok(checked > 80);
});

test("median survival and its interval equal lifelines; a curve that stays above 0.5 reports not reached", () => {
  for (const [set, byGroup] of Object.entries(REF.km)) for (const [g, ref] of Object.entries(byGroup)) {
    const grp = groupsOf(DATA[set]).find((x) => x.name === g);
    const km = SV.kaplanMeier(grp.times, grp.status);
    assert.strictEqual(km.median, ref.median, set + "/" + g + " median");
    const want = ref.medCI.slice().sort((a, b) => (a === null ? 1 : b === null ? -1 : a - b));
    assert.deepStrictEqual([km.medianLo, km.medianHi], want, set + "/" + g + " median interval");
  }
  const km = SV.kaplanMeier([5, 8, 12], [1, 0, 0]);
  assert.strictEqual(km.median, null);
  assert.strictEqual(SV.fmtTime(km.median), "not reached");
});

test("published anchors: 6-MP median 23 and control median 8 weeks, log-rank chi-square about 16.8 on 1 df", () => {
  const g = groupsOf(LEUK);
  assert.strictEqual(SV.kaplanMeier(g[0].times, g[0].status).median, 23);
  assert.strictEqual(SV.kaplanMeier(g[1].times, g[1].status).median, 8);
  const lr = SV.logRank(g);
  near(lr.chi2, 16.79, 0.01, "chi-square");
  assert.ok(lr.p < 1e-4 && lr.p > 3e-5);
  near(SV.survivalAt(SV.kaplanMeier(g[0].times, g[0].status), 6).S, 0.857, 0.001, "S(6) of 6-MP");
});

test("Greenwood standard error follows the formula by hand on a six-subject example", () => {
  // times 2, 3+, 5, 5, 8, 9+: S(2) = 5/6; at 5, n = 4 with 2 events: S = 5/6 * 2/4 = 5/12
  const km = SV.kaplanMeier([2, 3, 5, 5, 8, 9], [1, 0, 1, 1, 1, 0]);
  const at = (t) => SV.survivalAt(km, t);
  close(at(2).S, 5 / 6, 1e-12, "S(2)"); close(at(5).S, 5 / 12, 1e-12, "S(5)"); close(at(8).S, 5 / 24, 1e-12, "S(8)");
  const g2 = 1 / (6 * 5), g5 = 2 / (4 * 2);
  close(at(5).se, (5 / 12) * Math.sqrt(g2 + g5), 1e-12, "se(5)");
  assert.strictEqual(km.censorMarks.length, 2);
  assert.deepStrictEqual(km.censorMarks.map((c) => c.t), [3, 9]);
  close(km.censorMarks[0].S, 5 / 6, 1e-12, "censor tick sits on the curve");
});

// ---------- log-rank and hazard ratio ----------
test("log-rank chi-square and P equal lifelines multivariate_logrank_test for two and three groups", () => {
  for (const [set, ref] of Object.entries(REF.logrank)) {
    const lr = SV.logRank(groupsOf(DATA[set]));
    assert.strictEqual(lr.df, ref.df);
    close(lr.chi2, ref.chi2, 1e-9, set + " chi-square");
    close(lr.p, ref.p, 1e-7, set + " P");
  }
});

test("pairwise log-rank P values equal lifelines pairwise_logrank_test, and Holm adjusts them", () => {
  const pairs = SV.pairwise(groupsOf(DATA.xenograft));
  assert.strictEqual(pairs.length, 3);
  for (const ref of REF.pairs.xenograft) {
    const mine = pairs.find((p) => p.a === ref.a && p.b === ref.b);
    close(mine.chi2, ref.chi2, 1e-9, ref.a + " vs " + ref.b + " chi-square"); close(mine.p, ref.p, 1e-7, ref.a + " vs " + ref.b + " P");
  }
  const sorted = pairs.slice().sort((a, b) => a.p - b.p);
  close(sorted[0].padj, Math.min(1, sorted[0].p * 3), 1e-12, "smallest P times 3");
  for (let i = 1; i < sorted.length; i++) assert.ok(sorted[i].padj >= sorted[i - 1].padj && sorted[i].padj <= 1);
});

test("the log-rank hazard ratio and its interval equal an independent (O - E) / V computation", () => {
  for (const [set, list] of Object.entries(REF.hr)) {
    const groups = groupsOf(DATA[set]);
    const hrs = SV.analyze(DATA[set]).hrs;
    assert.strictEqual(hrs.length, list.length);
    list.forEach((ref, i) => {
      close(hrs[i].hr, ref.hr, 1e-9, set + " HR"); close(hrs[i].lo, ref.lo, 1e-9, set + " HR low"); close(hrs[i].hi, ref.hi, 1e-9, set + " HR high");
      close(hrs[i].V, ref.V, 1e-9, set + " V");
      assert.strictEqual(hrs[i].ref, groups[0].name); assert.strictEqual(hrs[i].group, ref.g);
    });
  }
});

test("a group that does worse than the reference has a hazard ratio above 1; swapping the groups inverts it", () => {
  const [a, b] = groupsOf(LEUK);   // 6-MP, Control
  const h1 = SV.hazardRatio(a, b), h2 = SV.hazardRatio(b, a);
  assert.ok(h1.hr > 3 && h1.lo > 1, "control vs 6-MP");
  close(h1.hr * h2.hr, 1, 1e-9, "reciprocal");
});

// ---------- reading a table ----------
test("parseTable reads headers by name, tolerates word status codes and reports dropped rows", () => {
  const t = SV.parseTable("Arm\tEvent\tDays\nA\t1\t5\nA\tcensored\t7\nB\tdead\t3\nB\t2\t4\nB\t1\t0\nB\t1\tx");
  assert.deepStrictEqual(t.records, [{ time: 5, status: 1, group: "A" }, { time: 7, status: 0, group: "A" }, { time: 3, status: 1, group: "B" }]);
  assert.strictEqual(t.dropped.length, 3);
  assert.ok(/status/.test(t.dropped[0].why) && /greater than 0/.test(t.dropped[1].why) && /time/.test(t.dropped[2].why));
  const plain = SV.parseTable("5,1,Ctrl\n7,0,Ctrl\n3,1,Drug");
  assert.deepStrictEqual(plain.groups, ["Ctrl", "Drug"]);
  assert.strictEqual(SV.parseTable("5 1\n7 0\n3 1").groups[0], "All");
});

test("both sample sets are simulated, parse cleanly and are labelled as simulated", () => {
  for (const key of ["xenograft", "pfs"]) {
    const s = SV.SAMPLES[key], p = SV.parseTable(s.data);
    assert.strictEqual(p.dropped.length, 0);
    assert.ok(/simulated/i.test(s.label + s.note), key);
    assert.ok(p.records.some((r) => r.status === 0) && p.records.some((r) => r.status === 1));
  }
  assert.strictEqual(SV.parseTable(SV.SAMPLES.xenograft.data).groups.length, 3);
  assert.strictEqual(SV.parseTable(SV.SAMPLES.pfs.data).groups.length, 2);
});

test("number at risk counts subjects with time >= t", () => {
  const t = [2, 3, 5, 5, 8, 9];
  assert.deepStrictEqual([0, 3, 5, 6, 9, 10].map((x) => SV.numberAtRisk(t, x)), [6, 5, 4, 2, 1, 0]);
});

// ---------- ROC ----------
test("AUC equals sklearn roc_auc_score and the DeLong SE equals an independent O(m n) computation", () => {
  for (const [name, ref] of Object.entries(REF.roc)) {
    const r = R.analyze(ref.neg, ref.pos);
    close(r.auc, ref.auc, 1e-12, name + " AUC");
    close(r.delong.se, ref.delongSE, 1e-10, name + " DeLong SE");
    near(r.delong.lo, ref.lo, 1e-10, name + " DeLong low"); near(r.delong.hi, ref.hi, 1e-10, name + " DeLong high");
    close(r.hanley.se, ref.hmSE, 1e-10, name + " Hanley-McNeil SE");
    close(r.U / (ref.neg.length * ref.pos.length), ref.auc, 1e-12, name + " U / mn");
  }
});

test("the P value of AUC = 0.5 equals scipy mannwhitneyu (asymptotic, no continuity correction, ties corrected)", () => {
  for (const [name, ref] of Object.entries(REF.roc)) close(R.analyze(ref.neg, ref.pos).p, ref.mwP, 1e-8, name + " P");
});

test("the ROC points equal sklearn roc_curve(drop_intermediate=False) and the Youden cutoff matches", () => {
  for (const [name, ref] of Object.entries(REF.roc)) {
    const r = R.analyze(ref.neg, ref.pos);
    // sklearn lists a leading (0, 0) with an infinite threshold, then one point per distinct value
    assert.strictEqual(r.points.length, ref.curve.length, name + " points");
    r.points.forEach((p, i) => { near(p.fpr, ref.curve[i][0], 1e-12, name + " fpr " + i); near(p.sens, ref.curve[i][1], 1e-12, name + " tpr " + i); });
    assert.strictEqual(r.youden.cutoff, ref.youdenCut, name + " Youden cutoff");
    close(r.youden.j, ref.youdenJ, 1e-12, name + " Youden J");
  }
});

test("lower-is-positive flips the orientation: AUC becomes 1 - AUC and the cutoff rule uses <=", () => {
  const ref = REF.roc.continuous;
  const up = R.analyze(ref.neg, ref.pos), down = R.analyze(ref.neg, ref.pos, { direction: "lower" });
  close(up.auc + down.auc, 1, 1e-12, "AUC pair");
  const flipped = R.analyze(ref.pos, ref.neg, { direction: "lower" });
  close(flipped.auc, up.auc, 1e-12, "swap labels and direction");
  const c = R.confusion(ref.neg, ref.pos, down.youden.cutoff, { direction: "lower" });
  assert.strictEqual(c.tp, down.youden.tp); assert.strictEqual(c.fp, down.youden.fp);
});

test("the 2 x 2 table, Wilson intervals, Fisher exact P and odds ratio equal scipy and statsmodels at two cutoffs", () => {
  for (const [name, ref] of Object.entries(REF.roc)) ref.conf.forEach((c, i) => {
    const t = R.confusion(ref.neg, ref.pos, c.c);
    assert.deepStrictEqual([t.tp, t.fn, t.fp, t.tn], [c.tp, c.fn, c.fp, c.tn], name + " table " + i);
    close(t.fisherP, c.fisherP, 1e-9, name + " Fisher P " + i);
    if (c.OR !== null) close(t.oddsRatio, c.OR, 1e-10, name + " odds ratio " + i);
    near(t.sensCI.lo, c.sensCI[0], 1e-10, "sens low"); near(t.sensCI.hi, c.sensCI[1], 1e-10, "sens high");
    near(t.specCI.lo, c.specCI[0], 1e-10, "spec low"); near(t.specCI.hi, c.specCI[1], 1e-10, "spec high");
  });
});

test("Fisher's exact test equals scipy.stats.fisher_exact on small and large tables", () => {
  for (const f of REF.fisher) close(R.fisherExact(f.t[0][0], f.t[0][1], f.t[1][0], f.t[1][1]).p, f.p, 1e-9, JSON.stringify(f.t));
});

test("sensitivity, specificity, predictive values and likelihood ratios follow their definitions; a prevalence re-weights PPV and NPV", () => {
  const c = R.confusion([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], [6, 7, 8, 9, 10, 11, 12, 13], 7);
  assert.deepStrictEqual([c.tp, c.fn, c.fp, c.tn], [7, 1, 4, 6]);
  close(c.sens, 7 / 8, 1e-12, "sens"); close(c.spec, 6 / 10, 1e-12, "spec"); close(c.ppv, 7 / 11, 1e-12, "PPV"); close(c.npv, 6 / 7, 1e-12, "NPV");
  close(c.accuracy, 13 / 18, 1e-12, "accuracy"); close(c.lrPos, (7 / 8) / 0.4, 1e-12, "LR+"); close(c.lrNeg, (1 / 8) / 0.6, 1e-12, "LR-"); close(c.j, 7 / 8 + 0.6 - 1, 1e-12, "J");
  const p = R.confusion([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], [6, 7, 8, 9, 10, 11, 12, 13], 7, { prevalence: 0.01 });
  close(p.ppv, (7 / 8 * 0.01) / (7 / 8 * 0.01 + 0.4 * 0.99), 1e-12, "PPV at 1% prevalence");
  assert.ok(p.ppv < 0.05 && p.prevalenceGiven);
});

test("degenerate input is handled: perfect separation, complete overlap, one group empty", () => {
  const perfect = R.analyze([1, 2, 3], [4, 5, 6]);
  assert.strictEqual(perfect.auc, 1); assert.strictEqual(perfect.youden.j, 1); assert.strictEqual(perfect.youden.cutoff, 4);
  const same = R.analyze([1, 1, 1, 1], [1, 1, 1]);
  assert.strictEqual(same.auc, 0.5); assert.strictEqual(same.p, 1);
  assert.strictEqual(R.analyze([], [1, 2]), null);
  assert.strictEqual(R.analyze([1, 2], [NaN, "x"]), null);
});

// ---------- hand-over into the ROC analyzer ----------
require("../js/lib/pipe-units.js");
require("../js/lib/pipe-payloads.js");
test("event and well values are thinned evenly into a group-values payload that declares its unit", () => {
  const PD = globalThis.XK.pipeData;
  const big = Array.from({ length: 10000 }, (_, i) => i), small = [1, 2, 3, NaN, 5];
  const p = PD.fromValueGroups([{ name: "Neg", values: big }, { name: "Pos", values: small }], { label: "B530-A", unit: "a.u.", max: 2000 });
  assert.strictEqual(p.kind, "group-values");
  assert.strictEqual(p.datasets[0].unit, "a.u.");
  assert.strictEqual(p.datasets[0].groups[0].values.length, 2000);
  assert.strictEqual(p.datasets[0].groups[0].values[0], 0); assert.strictEqual(p.datasets[0].groups[0].values[1999], 9995);
  assert.deepStrictEqual(p.datasets[0].groups[1].values, [1, 2, 3, 5], "non-finite values dropped, short groups untouched");
  assert.ok(/thinned/.test(p.note));
  assert.ok(/2 groups/.test(PD.summarize(p)));
  assert.strictEqual(PD.fromValueGroups([{ name: "only", values: [1, 2] }], {}), null, "one group cannot be compared");
  // the receiving table keeps one column per group
  const m = PD.groupsMatrix(p.datasets[0]);
  assert.deepStrictEqual(m[0], ["Neg", "Pos"]);
});

test("the ROC analyzer gets the same AUC from thinned events as from the full events, within sampling noise", () => {
  const PD = globalThis.XK.pipeData;
  const a = Array.from({ length: 6000 }, (_, i) => Math.sin(i * 12.9898) * 43758.5453 % 1), b = a.map((x) => x + 0.3);
  const full = R.analyze(a, b).auc, thin = R.analyze(PD.thin(a, 2000), PD.thin(b, 2000)).auc;
  assert.ok(Math.abs(full - thin) < 0.02, full + " vs " + thin);
});

// ---------- legal: no commercial product names anywhere in the new files ----------
const j = (...p) => p.join("");
const FORBIDDEN = [j("graph", "pad"), j("pri", "sm"), j("sp", "ss"), j("med", "calc"), j("flow", "jo"), j("sta", "ta "), j("sy", "stat"), j("mini", "tab"), j("x", "lstat"), j("jm", "p "), j("pr", "oc "), j("Matl", "ab")];
test("the new tools, libraries, guides and this test mention no commercial software", () => {
  const files = ["js/lib/survival.js", "js/lib/roc.js", "js/tools/survival-analysis.js", "js/tools/roc-auc.js", "tests/survival-roc.test.js", "seo/guides/guide-kaplan-meier-survival-analysis.html", "seo/guides/guide-roc-curve-auc-biomarkers.html",
    "survival-analysis-calculator.html", "roc-auc-calculator.html", "guide-kaplan-meier-survival-analysis.html", "guide-roc-curve-auc-biomarkers.html"];
  for (const f of files) {
    const full = path.join(root, f);
    if (!fs.existsSync(full)) continue;
    const text = fs.readFileSync(full, "utf8").toLowerCase();
    // The forbidden list is written out here only as fragments; the file's own FORBIDDEN line is skipped.
    const body = text.split("\n").filter((l) => !/forbidden = \[|const j = /.test(l)).join("\n");
    for (const w of FORBIDDEN) assert.ok(!body.includes(w.toLowerCase()), f + " mentions " + w);
  }
});
