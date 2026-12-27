# Human memory retrieval, and how retrieval changes memory

**How to read this.** Most findings below were checked against the paper's abstract (via PubMed / Europe PMC), not the full text; exceptions are marked. Tags: [HUMAN], [ANIMAL], [MODEL/THEORY]. Strength labels: **Established** = many studies or a large/registered study; **Contested** = credible evidence on both sides; **Preliminary** = few or small studies, or a preprint. Strength labels are the note-taker's judgement.

**Verdict on the user's intuition ("recall and memorising happen spontaneously and simultaneously, not as receive -> write -> look up")**

| Part of the intuition | Verdict |
|---|---|
| Recall is often spontaneous | Well supported. Involuntary memories are at least as common as deliberate ones. |
| Recall is not like looking up a stored note | Well supported. It is cue-driven reconstruction by pattern completion. |
| Memorising happens without intending to | Supported (incidental encoding, even during a memory test). |
| Recalling also changes memory | Well supported behaviourally; the "reconsolidation" explanation is contested in humans. |
| Encoding and retrieval are truly simultaneous | Not well supported in the strict sense. They interact within the same second, but tend to compete or alternate. The exact timing mechanism (theta) is contested. |
| It feels like one seamless event, so it is one | Not a safe inference. Introspection does not show the mechanism. |

## How common is involuntary memory compared with voluntary recall, what triggers it, and how do they differ?

### Takeaway
Spontaneous recall is a normal, frequent mode of remembering, at least as common as deliberate recall. It is usually set off by a distinctive cue while attention is loose. It appears to use largely the same memory network as deliberate recall, with less frontal "search" control.

### Cited Findings
**Frequency (Established that it is common; exact ratio is uncertain)**
- [HUMAN] 48 Danish undergraduates counted memories for one day with a mechanical counter: involuntary memories were reported three times as often as voluntary ones. They came mostly during unfocused attention, and were linked to daydreaming and boredom — [Rasmussen & Berntsen 2011](https://pubmed.ncbi.nlm.nih.gov/21852157/)
- [HUMAN] In 988 adults aged 15 to over 90 rating one important event from the past week (and 992 others rating a memory from about age 14), involuntary and voluntary retrieval frequencies were *similar*, not 3:1. Emotional intensity and centrality to the life story predicted both — [Rubin & Berntsen 2009](https://pubmed.ncbi.nlm.nih.gov/19487759/)
- [HUMAN] Older adults had as many involuntary memories as younger adults, but slower (Study 1) and fewer (Study 2) voluntary ones — [Berntsen et al. 2017](https://pubmed.ncbi.nlm.nih.gov/28287788/)
- A 2024 theory review says involuntary recollection in daily life exceeds voluntary recollection, and that a leading model (Self-Memory System) failed to predict this — [Berntsen 2024](https://pubmed.ncbi.nlm.nih.gov/38109122/)
- **Measurement caveat** [HUMAN]: telling people the study is about involuntary memories, or probing them on a schedule, significantly raises the number reported, and awareness also changes what kind of memories are reported. Counts depend on method — [Vannucci et al. 2014](https://pubmed.ncbi.nlm.nih.gov/24717536/)

**Triggers**
- [HUMAN] Experiment that controlled triggers: unique (distinctive) sounds produced the most involuntary memories. Repeated sounds rarely did, though they could still work under deliberate search. This fits "cue overload": a cue tied to many memories triggers none well. Involuntary retrieval was also faster — [Berntsen, Staugaard & Sørensen 2013](https://pubmed.ncbi.nlm.nih.gov/22746701/)
- Review: involuntary recall is context-sensitive and associative, needs little executive control, and favours recent events and events sharing a distinctive feature with the current situation. It should not be equated with mind wandering — [Berntsen 2021](https://pubmed.ncbi.nlm.nih.gov/33308074/)
- [HUMAN] In the lab, most involuntary memories were reported as triggered by irrelevant phrases on screen during an undemanding task — [Schlagman & Kvavilashvili 2008](https://pubmed.ncbi.nlm.nih.gov/18630199/)
- [HUMAN] Priming: after reminiscing about high school, people later had more spontaneous high-school memories than controls — [Barzykowski & Niedźwieńska 2018](https://pubmed.ncbi.nlm.nih.gov/28718347/)

**Differences**
- [HUMAN] A 2026 systematic review (31 studies: 18 diary, 13 experimental) found robustly higher episodic specificity and more mood impact for involuntary memories. Differences in vividness, rehearsal, recency and importance varied by method. Both types were mostly positive or neutral — [Buzzo & Berntsen 2026](https://pubmed.ncbi.nlm.nih.gov/43062992/)
- [HUMAN] fMRI: voluntary recall used dorsal frontal regions more. Medial temporal, ventral occipitotemporal and ventral parietal regions were engaged similarly — [Hall et al. 2014](https://pubmed.ncbi.nlm.nih.gov/24702453/)
- [HUMAN] Not a clean two-way split: "wanting to remember" (intention) and "trying to remember" (effort) are separable. Some voluntary memories arrive directly without effort — [Barzykowski & Staugaard 2016](https://pubmed.ncbi.nlm.nih.gov/26514399/)
- [HUMAN] More involuntary memories are seen across mental disorders (79 studies reviewed), so more spontaneous recall is not simply better — [Shan, Rubin & Berntsen 2025](https://pubmed.ncbi.nlm.nih.gov/39874680/)

### Inferences
- The user is right to treat spontaneous recall as a default mode. "Spontaneous" means without intention, not without cause: many cases have an identifiable cue, internal or external.
- For an AI: let current input continuously activate stored items, and surface one only when the match is strong *and* distinctive. A separate, costlier deliberate search can use the same store.

### Gaps
- No trustworthy single daily count. The 3:1 ratio is from 48 students on one day.
- Whether involuntary recall strengthens memory as much as deliberate recall does: no direct test found.

## How do cues, context, spreading activation, pattern completion and pattern separation work, and how good is the human evidence?

### Takeaway
Memory is accessed by content: a partial cue reactivates the rest of a pattern. Cue-dependence, priming and event-level completion are well supported in humans. The precise division of labour between hippocampal subregions is less certain, and human pattern separation is actively disputed.

### Cited Findings
**Cues and context**
- Greater cue-memory match can improve, not affect, or even reduce recall. What matters is how *diagnostic* the cue is, i.e. how well it singles out the target. This qualifies the classic "encoding specificity" idea — [Nairne 2002](https://pubmed.ncbi.nlm.nih.gov/12396651/) [THEORY]
- [HUMAN, Established but modest] Meta-analysis of 22 articles (33 studies, 106 effects, N = 2,177): reinstating the learning context helped memory, Hedges' g = 0.32, with no age difference. (Hedges' g is a standardised difference: roughly 0.2 small, 0.5 medium, 0.8 large.) — [Symeonidou et al. 2026](https://pubmed.ncbi.nlm.nih.gov/41525397/)
- [HUMAN] Earlier meta-analysis: environmental context effects are reliable, but shrink when better cues are present at learning or test, or when people mentally reinstate the context — [Smith & Vela 2001](https://pubmed.ncbi.nlm.nih.gov/11495110/)
- [HUMAN] The famous "divers" experiment did not replicate: 16 divers showed no same-context benefit — [Murre 2021](https://pubmed.ncbi.nlm.nih.gov/34760281/). **Do not use the diver study as the headline proof**; the general effect survives, small to moderate.

**Spreading activation**
- [HUMAN, Established as a behavioural effect] Registered Report across 19 languages with 25,163 participants analysed: people respond faster to a word after a related word. Size varies by language — [Buchanan et al. 2026](https://pubmed.ncbi.nlm.nih.gov/40993402/)
- Priming reflects both automatic and strategic processes, and separating them remains a major challenge — [Mangat et al. 2026](https://pubmed.ncbi.nlm.nih.gov/41858445/). So priming fits spreading activation but does not prove that literal activation flows along links.

**Pattern completion (partial cue -> whole memory)**
- [HUMAN fMRI] After learning events made of place + person + object, cueing one pair reactivated cortical activity for *all* elements, including irrelevant ones, and this correlated with hippocampal activity — [Horner et al. 2015](https://pubmed.ncbi.nlm.nih.gov/26136141/)
- [HUMAN fMRI, 7T, n = 30] Same paradigm: holistic recollection correlated with activity in hippocampal area CA3, as models predict — [Grande et al. 2019](https://pubmed.ncbi.nlm.nih.gov/31405925/)
- [HUMAN single neurons] Hippocampal firing rose about 500-1500 ms after the cue in successful recall, preceding and predicting reinstatement of the target in entorhinal cortex — [Staresina et al. 2019](https://pubmed.ncbi.nlm.nih.gov/30944325/)
- Timeline review: cue reaches the medial temporal lobe within about 500 ms; completion and cortical reinstatement run about 500-1500 ms — [Staresina & Wimber 2019](https://pubmed.ncbi.nlm.nih.gov/31672429/)
- [HUMAN single neurons] In free recall, the same hippocampal/entorhinal neurons active when viewing a clip reactivated *before* the person reported the memory — [Gelbard-Sagiv et al. 2008](https://pubmed.ncbi.nlm.nih.gov/18772395/)
- [HUMAN intracranial] Hippocampal ripples (brief synchronised bursts) increased 1-2 s before recall, in a content-selective way — [Norman et al. 2019](https://pubmed.ncbi.nlm.nih.gov/31416934/). Ripple increases before recall were also found for autobiographical and semantic memories — [Norman et al. 2021](https://pubmed.ncbi.nlm.nih.gov/34297916/)
- [HUMAN intracranial] Firing sequences seen at learning were replayed at successful retrieval — [Vaz et al. 2020](https://pubmed.ncbi.nlm.nih.gov/32139543/)
- [ANIMAL, rats] Simultaneous recording showed CA3 output closer to the stored pattern than its degraded dentate gyrus input: direct circuit evidence — [Neunuebel & Knierim 2014](https://pubmed.ncbi.nlm.nih.gov/24462102/)

**Pattern separation (keeping similar memories apart): Contested in humans**
- For: [HUMAN fMRI] separation-like signals in CA3/dentate gyrus — [Bakker et al. 2008](https://pubmed.ncbi.nlm.nih.gov/18356518/); 7T evidence specific to dentate gyrus — [Berron et al. 2016](https://pubmed.ncbi.nlm.nih.gov/27445136/)
- Against: single-neuron evidence suggests human memories are coded by co-active, context-independent neurons, with possibly no pattern separation — [Quian Quiroga 2020](https://pubmed.ncbi.nlm.nih.gov/33162337/). Published rebuttal — [Suthana et al. 2021](https://pubmed.ncbi.nlm.nih.gov/33820660/)
- [HUMAN single neurons, 30 participants] Some hippocampal neurons code a whole specific episode, not one element — [Kolibius et al. 2023](https://pubmed.ncbi.nlm.nih.gov/37798368/). A proposed reconciliation: such "index" neurons turn into concept neurons as memories overlap — [Kolibius et al. 2025](https://pubmed.ncbi.nlm.nih.gov/40037964/) [THEORY]
- Newest, Preliminary (preprints, not peer reviewed): 3,506 neurons in 97 patients, reporting a single-cell correlate of pattern separation — [Kurilenko et al. 2026](https://doi.org/10.64898/2026.09.18.752786); 7T data suggesting separation and reinstatement shift dynamically rather than being fixed to subregions — [Gellersen et al. 2026](https://doi.org/10.64898/2026.04.24.720552)

### Inferences
- fMRI measures blood flow over many thousands of neurons, so "pattern separation" in fMRI is indirect. Single-neuron data are more direct but come from epilepsy patients, with electrodes placed for clinical reasons.
- Neural reactivation 1-2 s before reported recall gives a plausible account of the "magical" feeling: preparation occurs before awareness. This link to the feeling is an inference, not a tested result.
- For an AI: use content-addressable lookup from partial cues; return linked elements of an event together; penalise cues attached to too many items; keep similar episodes distinguishable.

### Gaps
- The original 1970s papers on encoding specificity and spreading activation were not retrieved, so they are not cited.
- No clean causal test in humans that CA3 performs completion was found.

## Can the brain encode and retrieve at the same time, or do they compete and alternate?

### Takeaway
The best-supported reading is "interleaved and competing, but tightly coupled": retrieval can impair encoding for roughly half a second, and the brain shows encoding-leaning and retrieval-leaning states. Yet a retrieval episode also lays down new memory. The popular theta-rhythm explanation has supportive human data from small samples, and important evidence against it.

### Cited Findings
**A. Evidence that they compete or alternate**
- [HUMAN, behaviour + fMRI] People recognised old words while new scenes appeared behind them. Successfully remembering a word went with worse learning of the simultaneous scene (sensitivity d' 0.63 vs 0.76 in the first experiment; 0.46 vs 0.60 in the fMRI experiment; numbers checked in the full text), with suppressed learning activity in visual and medial temporal areas. A control experiment suggested it was not merely attention. The authors propose rapid switching — [Huijbers et al. 2009](https://pubmed.ncbi.nlm.nih.gov/19143473/)
- [HUMAN, behaviour + EEG] Retrieval attempts disrupted concurrent encoding for about 450 ms, but encoding barely disturbed retrieval: the competition is *asymmetric* — [Allan & Allen 2005](https://pubmed.ncbi.nlm.nih.gov/16148220/)
- [HUMAN EEG] When new events overlap old ones, brain patterns leaning towards "encoding" (away from "retrieval") predicted better later memory for the new event — [Long & Kuhl 2019](https://pubmed.ncbi.nlm.nih.gov/31299369/)
- [HUMAN, behaviour] States linger: just having encoded something new improved noticing subtle differences; just having retrieved something old increased blending stored information into new memories — [Duncan et al. 2012](https://pubmed.ncbi.nlm.nih.gov/22837528/). Recent familiarity boosted associative recall, fading over seconds — [Patil & Duncan 2018](https://pubmed.ncbi.nlm.nih.gov/29116882/)
- [HUMAN fMRI] Violated predictions shifted hippocampal connectivity towards an encoding-like state (more CA1-entorhinal, less CA1-CA3) — [Bein et al. 2020](https://pubmed.ncbi.nlm.nih.gov/32651370/)
- [HUMAN EEG] A retrieval state can be induced by goals alone, even for items that are not old — [Smith & Long 2024](https://pubmed.ncbi.nlm.nih.gov/38926086/)

**B. The theta model: alternation within a fraction of a second**
- [MODEL] Encoding and retrieval occupy opposite phases of each theta cycle, so old memories do not contaminate new ones — [Hasselmo et al. 2002](https://pubmed.ncbi.nlm.nih.gov/11936962/). The author's 2025 review gives a cycle of about 125 ms and argues separation is needed to store overlapping memories; a slower version is regulated by acetylcholine — [Hasselmo 2025](https://pubmed.ncbi.nlm.nih.gov/39721980/)
- [ANIMAL, mice, causal] Inhibiting CA1 at theta peak helped during encoding; at trough, during retrieval — [Siegle & Wilson 2014](https://pubmed.ncbi.nlm.nih.gov/25073927/). [ANIMAL, rats] Novelty and acetylcholine shift firing phase as predicted — [Douchamps et al. 2013](https://pubmed.ncbi.nlm.nih.gov/23678113/)
- [HUMAN EEG] Decodability of remembered objects fluctuated at 7-8 Hz; the best phase differed by about 180° between encoding and retrieval — [Kerrén et al. 2018](https://pubmed.ncbi.nlm.nih.gov/30344116/)
- [HUMAN intracranial, only 10 patients] Gamma activity was tied to opposite theta phases in encoding and recall; the opposition was related to memory performance — [Saint Amour di Chanaz et al. 2023](https://pubmed.ncbi.nlm.nih.gov/37060906/). Similar opposite-phase clustering — [Pacheco Estefan et al. 2021](https://pubmed.ncbi.nlm.nih.gov/33674388/)
- [HUMAN intracranial] During free viewing, theta peak preceded looks to remembered places and trough followed looks at new ones: "two interleaved processes" — [Kragel et al. 2020](https://pubmed.ncbi.nlm.nih.gov/32167468/)
- [HUMAN MEG, preregistered hypotheses] Two competing memories separated onto different theta phases after repeated recall — [Kerrén et al. 2022](https://pubmed.ncbi.nlm.nih.gov/36394367/)

**C. Evidence against a simple theta clock**
- [HUMAN, drug study, 12 patients] Scopolamine (blocks acetylcholine) disrupted slow theta (2-4 Hz) and impaired recollection when present at encoding. Present at retrieval alone, it still disrupted theta but *did not impair memory*. The authors argue theta is not necessary for retrieval and reflects an encoding-related state — [Gedankien et al. 2026](https://pubmed.ncbi.nlm.nih.gov/43013411/)
- [HUMAN] Allan & Allen state that fast (<100 ms), interference-free switching was not seen, and that human episodic memory lacks the equality and speed of the rodent theta model — [Allan & Allen 2005](https://pubmed.ncbi.nlm.nih.gov/16148220/)
- [HUMAN] A related but *different* claim, that 4 Hz audio-visual flicker improves memory, has failed to replicate in [Simeonov & Das 2025](https://pubmed.ncbi.nlm.nih.gov/40183112/) and in the preprint by [Serin et al. 2026](https://doi.org/10.31234/osf.io/b3wne_v7). This weakens one line of causal human theta evidence; it does not test phase separation directly.

**D. Evidence for the user's side: coupled, and encoding continues during retrieval**
- [HUMAN fMRI] During a recognition test, people incidentally encoded the test items; medial temporal activity predicted later memory for them, in the same subregions as intentional study — [Stark & Okado 2003](https://pubmed.ncbi.nlm.nih.gov/12890767/)
- [HUMAN fMRI] Old memories are reinstated *while* encoding related new events, and this supports linking separate events and inferring new relations — [Zeithamova et al. 2012](https://pubmed.ncbi.nlm.nih.gov/22794270/)
- [HUMAN] Attention matters asymmetrically: dividing attention strongly harms learning but only slightly harms retrieval accuracy, though retrieval still consumes resources and slows — [Craik et al. 2018](https://pubmed.ncbi.nlm.nih.gov/29934748/)

### Inferences
- "Simultaneous" depends on timescale. Over seconds, recalling and storing overlap. Over tens to hundreds of milliseconds, they appear to trade off. If alternation occurs several times a second, it could feel simultaneous. This is plausible, not demonstrated.
- "Compete" does not mean "exclusive": Huijbers' d' for new scenes dropped but stayed above zero.
- For an AI: every retrieval should trigger a write (strengthen, link, log context), but read and write should be separated in small steps. Read old state first, compare with input, then write; let surprise push towards creating a new memory. The brain motivates this design; it does not prove it optimal.

### Gaps
- No direct multi-lab or registered replication of human theta phase separation was found. Published support rests largely on small patient samples.
- The scopolamine study tested recognition of word pairs in 12 patients; it may not generalise to free recall.
- No study was found testing encode/retrieve competition specifically during *involuntary* recall. This is the exact case the user describes.

## How does retrieval change memory: testing effect, retrieval-induced forgetting, reconsolidation?

### Takeaway
Retrieval is not read-only: it strengthens what is retrieved, can weaken related competitors, and can write errors into memory. The first is very robust; the second is real but conditional. Whether human memories are chemically "unlocked and re-saved" (reconsolidation) is unresolved, with prominent failed replications.

### Cited Findings
**Strengthening: the testing effect (Established)**
- [HUMAN] Meta-analysis: testing beats restudy; recall tests help more than recognition tests — [Rowland 2014](https://pubmed.ncbi.nlm.nih.gov/25150680/). Overall g = 0.50, rising to g = 0.69 with delays over a day; another meta-analysis reports g = 0.70. *These numbers come from a secondary review*, checked in its text — [PMC10409703](https://pmc.ncbi.nlm.nih.gov/articles/PMC10409703)
- [HUMAN] Classrooms: 222 studies, 48,478 students, g = 0.499 — [Yang et al. 2021](https://pubmed.ncbi.nlm.nih.gov/33683913/)
- [HUMAN] Crossover: after 5 minutes restudy was better; after 2 days or 1 week testing was much better, even without feedback — [Roediger & Karpicke 2006](https://pubmed.ncbi.nlm.nih.gov/16507066/)
- [HUMAN] Silent (covert) recall helped as much as spoken/written recall — [Smith et al. 2013](https://pubmed.ncbi.nlm.nih.gov/23815513/)

**Weakening competitors: retrieval-induced forgetting, RIF (effect Established; mechanism Contested)**
- [HUMAN] Original finding: practising some category members impaired later recall of unpractised members — [Anderson, Bjork & Bjork 1994](https://pubmed.ncbi.nlm.nih.gov/7931095/)
- [HUMAN] Meta-analysis largely supports active inhibition, with some challenging evidence — [Murayama et al. 2014](https://pubmed.ncbi.nlm.nih.gov/25180807/). Rival view: context change explains it without inhibition — [Jonker et al. 2013](https://pubmed.ncbi.nlm.nih.gov/24219851/)
- [HUMAN fMRI] Retrieval suppressed cortical patterns of competing memories, predicting later forgetting — [Wimber et al. 2015](https://pubmed.ncbi.nlm.nih.gov/25774450/)
- [HUMAN] Boundary: with well-integrated material and a delayed test, retrieval can *help* related items instead (somewhat smaller than first reported) — [Oliva & Storm 2023](https://pubmed.ncbi.nlm.nih.gov/36040544/)
- [HUMAN, preprint, 3 preregistered experiments] RIF did not occur when competitors were more emotionally salient than targets — [Liu et al. 2026](https://doi.org/10.31234/g5z6c_v1)

**Distorting**
- [HUMAN] Retrieval improved later memory for object locations, but later recall was also pulled towards the location *retrieved last time* rather than the original one — [Bridge & Paller 2012](https://pubmed.ncbi.nlm.nih.gov/22933797/)

**Reconsolidation (Contested in humans)**
- Definition: a recalled memory becomes temporarily unstable and must be stabilised again. Founding result [ANIMAL, rats]: blocking protein synthesis in the amygdala after reactivation caused amnesia for fear; without reactivation, or 6 h later, it did not — [Nader et al. 2000](https://pubmed.ncbi.nlm.nih.gov/10963596/)
- [ANIMAL] Even here, the rodent contextual-fear literature shows publication bias and looks less robust than claimed — [Schroyens et al. 2021](https://pubmed.ncbi.nlm.nih.gov/33355289/)

| Human evidence for | Human evidence against or cautionary |
|---|---|
| Motor memory became fragile after recall — [Walker et al. 2003](https://pubmed.ncbi.nlm.nih.gov/14534587/) | Four direct replications (n = 64) failed; in three conceptual ones (n = 48) retrieval seemed to *protect* memory — [Hardwicke et al. 2016](https://pubmed.ncbi.nlm.nih.gov/27114514/) |
| Extinction soon after recall reduced return of fear: meta-analysis g = 0.40 in humans — [Kredlow et al. 2016](https://pubmed.ncbi.nlm.nih.gov/26689086/) | Highly powered registered replication found no benefit — [Chalkia et al. 2020a](https://pubmed.ncbi.nlm.nih.gov/32580869/). Re-analysis called the original (Schiller 2010) results "unreliable and flawed" — [Chalkia et al. 2020b](https://pubmed.ncbi.nlm.nih.gov/32563517/) |
| Propranolol with recall: g = -0.51 in healthy adults (14 studies, n = 478), -0.42 in clinical samples (12 studies, n = 446); authors call it "robust, well-replicated" — [Pigeon et al. 2022](https://pubmed.ncbi.nlm.nih.gov/35361699/) | One of the originating labs failed to reproduce its own effect — [Bos et al. 2014](https://pubmed.ncbi.nlm.nih.gov/25506319/); a further unsuccessful human replication — [Stemerding et al. 2022](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC8831535/) (read via search summary only) |
| Episodic memory: meta-analysis finds interference after reactivation alters memory and adds intrusions — [Scully et al. 2017](https://pubmed.ncbi.nlm.nih.gov/28025069/); relearning soon after recall impaired facts in six experiments — [Chan & LaPaglia 2013](https://pubmed.ncbi.nlm.nih.gov/23690586/) | Hard to replicate, small, and explainable by ordinary interference — [Klingmüller et al. 2017](https://pubmed.ncbi.nlm.nih.gov/28416633/); three within-subject experiments found nothing — [Levy et al. 2018](https://pubmed.ncbi.nlm.nih.gov/29522808/) |
| Electroconvulsive therapy after recall disrupted only the recalled emotional story, in patients — [Kroes et al. 2014](https://pubmed.ncbi.nlm.nih.gov/24362759/) | Major critical review: much is *consistent* with reconsolidation, but it cannot be conclusively inferred; "hotly contested" — [Elsey et al. 2018](https://pubmed.ncbi.nlm.nih.gov/29792441/) |

- [HUMAN] Proposed condition: surprise (prediction error) at recall is needed to open the memory — [Sevenster et al. 2013](https://pubmed.ncbi.nlm.nih.gov/23413355/)
- [HUMAN, preregistered, N = 41] Neutral film memories could be shifted emotionally by new scenes after recall, but effects were "modest and inconsistent" — [Duken et al. 2024](https://pubmed.ncbi.nlm.nih.gov/38593572/)

### Inferences
- Separate two claims. "Recalled memories can change" is solid. "Because recall re-opens the original trace biologically" is not settled; adding new traces plus interference can explain much of it.
- For an AI: on retrieval, boost the item, mildly lower close competitors, and allow small updates when the input is surprising. Avoid overwriting originals wholesale, since the human evidence does not require it. "Forgetting" here can mean lower accessibility rather than deletion.

### Gaps
- Overall RIF effect size and its publication-bias analysis could not be verified (full text blocked); no number is given on purpose.
- No 2023-2026 meta-analysis of human episodic reconsolidation was found; the search was not exhaustive.

## What does introspection miss?

### Takeaway
People feel the products of memory, not the process. "I know this" and "I'm sure" are informative signals but are inferred from clues, not read off the memory itself, and they can come apart from accuracy.

### Cited Findings
- [HUMAN] Feeling of knowing (sensing you would recognise something you cannot recall) is computed from whatever partial information comes to mind, right or wrong. This challenges the idea of a privileged internal monitor — [Koriat 1993](https://pubmed.ncbi.nlm.nih.gov/8255951/)
- Tip of the tongue: nearly universal, about once a week, increases with age, often for names, first letter often available, resolved about half the time — [Brown 1991](https://pubmed.ncbi.nlm.nih.gov/2034750/)
- The tip-of-the-tongue *feeling* rests on clues such as partial information and cue familiarity, even though we attribute it to the missing word — [Schwartz & Metcalfe 2011](https://pubmed.ncbi.nlm.nih.gov/21264637/)
- These feelings are still useful: with a bias-controlled method, they went with better recognition — [Pournaghdali et al. 2025 preprint](https://doi.org/10.31234/osf.io/6bxza_v1) — and with more informative confidence — [Pournaghdali et al. 2025](https://pubmed.ncbi.nlm.nih.gov/40322618/)
- [HUMAN] Vivid is not accurate: memories of hearing about 9/11 (54 students) became inconsistent at the same rate as everyday ones, but vividness and belief in accuracy stayed high — [Talarico & Rubin 2003](https://pubmed.ncbi.nlm.nih.gov/12930476/). Over 10 years confidence stayed high despite rapid early forgetting, and errors tended to be repeated — [Hirst et al. 2015](https://pubmed.ncbi.nlm.nih.gov/25751741/)
- **Counterpoint** [HUMAN]: confidence is not worthless. On a first, uncontaminated, fair test, eyewitness confidence strongly tracks accuracy; poor procedures break the link — [Wixted & Wells 2017](https://pubmed.ncbi.nlm.nih.gov/28395650/)
- [HUMAN] People misjudge learning: predictions were uncorrelated with actual later recall, and people did not notice the benefit of retrieval — [Karpicke & Roediger 2008](https://pubmed.ncbi.nlm.nih.gov/18276894/). They also expect memory to stay stable, underestimating future learning (12 experiments) — [Kornell & Bjork 2009](https://pubmed.ncbi.nlm.nih.gov/19883130/)

### Inferences
- The "magical, synchronous" feeling is good evidence about *experience* and weak evidence about *mechanism*. Reactivation precedes reported recall by up to 1-2 s (see Norman 2019, Gelbard-Sagiv 2008 above), a stage people do not report.
- The feeling does correctly rule out one picture: a conscious note-and-lookup procedure for everyday memory. (Deliberate search does exist, as voluntary recall shows.)
- For an AI: keep "confidence" separate from "strength/vividness", and allow a "something is there but I can't retrieve it" state that triggers further search.

### Gaps
- No study directly asked whether people perceive encoding and retrieval as simultaneous and compared that with neural timing.
- No pooled accuracy figure for feeling-of-knowing judgements was found.
