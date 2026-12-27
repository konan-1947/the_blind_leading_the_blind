# Encoding, storage and consolidation of human memory

Reading note for the report writer:
- **Depth of reading.** Most items were checked against the paper's abstract (Europe PMC). Full text was searched for the numbers from Newbury 2021, Hu 2020, Parra 2026 and the 2026 Mak correction. Abstracts state conclusions, not every caveat, so avoid quoting details beyond what is written here.
- **Labels.** [H] = human evidence, [A] = animal evidence, [M] = computer model, [R] = review/theory, [PP] = preprint, not peer reviewed.
- **Effect sizes.** Hedges' g and Cohen's d express a difference in standard deviations. By convention ~0.2 is small, ~0.5 medium, ~0.8 large.

## 1. Which memory systems are distinguished, and how separate are they really?

### Takeaway
The split between consciously recallable memory (episodic, semantic) and skill/habit memory is well supported by amnesia patients. The split between episodic and semantic memory is real but blurry: current reviews see them as intertwined, and some question calling them two systems at all.

### Cited Findings
**Established**
- [R] Evidence from healthy people, amnesic patients and animals converged from about 1980 on a basic split between memory open to conscious recollection and memory that is not. This grew into a multi-system view (hippocampus and neighbours, amygdala, neostriatum, cerebellum) — [Squire 2004](https://pubmed.ncbi.nlm.nih.gov/15464402/)
- [H] Amnesic patients learned mirror-reading at the same rate as controls and kept the skill for at least 3 months: "knowing how" survives when "knowing that" is lost — [Cohen & Squire 1980](https://pubmed.ncbi.nlm.nih.gov/7414331/)
- [H] Working memory holds only about 3–5 chunks when rehearsal and grouping are blocked, not the popular "7" — [Cowan 2001](https://pubmed.ncbi.nlm.nih.gov/11515286/)
- [H] Three people with early hippocampal damage had severe amnesia for daily events, yet reached low-average to average language, literacy and factual knowledge. Only the episodic part seemed fully hippocampus-dependent (n = 3) — [Vargha-Khadem et al. 1997](https://pubmed.ncbi.nlm.nih.gov/9219696/)

**Contested**
- [R] Episodic and semantic memory are "inextricably intertwined, yet retain a measure of distinctiveness", with considerable overlap in brain activity — [Renoult et al. 2019](https://pubmed.ncbi.nlm.nih.gov/31672430/)
- [R][PP] A stricter 2026 critique finds that patient evidence does not support a strong double dissociation and shows substantial interdependence — [Rugg & Renoult 2026](https://doi.org/10.31234/tnm3h)
- [R] An alternative framing based on human single-neuron recordings: the main difference is the structure of links, i.e. sparse arbitrary links (episodic, hippocampus) versus ordered hierarchical representations (semantic, neocortex) — [Arruda & Quian Quiroga 2026](https://pmc.ncbi.nlm.nih.gov/articles/PMC13184804/)
- Whether the hippocampus also serves working memory is disputed. One review says it can, especially for familiarity-based judgements — [Yonelinas et al. 2024](https://pmc.ncbi.nlm.nih.gov/articles/PMC10872349/); contradicted by [Slotnick 2023](https://pubmed.ncbi.nlm.nih.gov/37300307/), who finds "no convincing evidence"

### Inferences
- For a design, "systems" are safer read as different learning rules and link structures than as sealed boxes. One network with a fast sparse part and a slow structured part fits the evidence at least as well as four separate databases.
- A small working-memory bottleneck is among the best-supported features to copy.

### Gaps
- Semantic dementia (knowledge lost, recent events relatively spared) is the classic opposite pattern to amnesia. No primary paper was retrieved for it here.

## 2. Synaptic plasticity and engrams: how solid is storage in connections, and what are the alternatives?

### Takeaway
In rodents, evidence that specific cells and strengthened connections are needed for, and can trigger, specific memories is strong and causal. That synapses are the *only* or final storage site is not proven, and direct causal evidence in humans is lacking.

Terms: *synapse* = junction between two neurons; *plasticity* = lasting change in its strength; *LTP/LTD* = long-term strengthening/weakening; *engram* = the physical trace of a memory, usually studied as the set of cells active during learning.

### Cited Findings
**Strong, animal**
- [A] Light-activating hippocampal cells tagged during fear learning made mice freeze in a different, safe context: activation is sufficient for recall-like behaviour — [Liu et al. 2012](https://pmc.ncbi.nlm.nih.gov/articles/PMC3331914/)
- [A] A fear memory was switched off by inducing LTD and on again by LTP in the same pathway, a causal link between synaptic strength and memory — [Nabavi et al. 2014](https://pmc.ncbi.nlm.nih.gov/articles/PMC4210354/)
- [A] Shrinking only the recently strengthened spines erased a newly learned motor skill; shrinking spines from a different task did not — [Hayashi-Takagi et al. 2015](https://pmc.ncbi.nlm.nih.gov/articles/PMC4634641/)
- [A] Erasing LTP in time windows showed stages: first in the hippocampus, then during same-day sleep, then in cortex during sleep on day 2 — [Goto et al. 2021](https://pubmed.ncbi.nlm.nih.gov/34762472/)

**Human**
- [H] In neurosurgery patients, single medial-temporal neurons began responding to a newly paired picture within a few trials: fast, one-shot-like association — [Ison et al. 2015](https://pmc.ncbi.nlm.nih.gov/articles/PMC4509714/)
- [H] Brain-tissue changes in parietal cortex were detected by diffusion MRI within 1 hour of learning and lasted over 12 hours (an indirect measure, not synapses) — [Brodt et al. 2018](https://pubmed.ncbi.nlm.nih.gov/30498125/)

**Contested: strength, wiring, or something else?**
- [R] "Still without conclusive proof that memories reside at synapses", although the vast majority of studies support a role for them; non-synaptic candidates are growing in number — [Abraham, Jones & Glanzman 2019](https://pmc.ncbi.nlm.nih.gov/articles/PMC6606636/). A more favourable review: [Takeuchi et al. 2014](https://pmc.ncbi.nlm.nih.gov/articles/PMC3843897/)
- [A] With protein synthesis blocked, engram cells lacked the usual strengthening and mice seemed amnesic, but direct light activation still brought the memory back. The authors propose that the *pattern of connections* stores information while *strength* serves retrieval — [Ryan et al. 2015](https://pmc.ncbi.nlm.nih.gov/articles/PMC5583719/)
- [A] A 3D electron-microscopy study complicates "cells that fire together wire together": engram neurons showed no strong preference for wiring to each other and instead expanded through multi-synaptic boutons — [Uytiepo et al. 2025](https://pmc.ncbi.nlm.nih.gov/articles/PMC12233322/)
- [A] RNA from trained sea slugs produced sensitisation in untrained ones. This is a simple reflex-like memory, so generalising to human episodic memory is speculative — [Bédécarrats et al. 2018](https://pmc.ncbi.nlm.nih.gov/articles/PMC5962046/)
- [Human cells, non-neural] Spaced chemical pulses gave a stronger, longer-lasting response than one massed pulse, even in non-brain cell lines. Spacing sensitivity may be built into basic cell signalling (a proxy, not memory itself) — [Kukushkin et al. 2024](https://pmc.ncbi.nlm.nih.gov/articles/PMC11544106/)
- [R] A proposed synthesis: synapses and molecules inside the cell store different kinds of parameters (theoretical) — [Gershman 2023](https://pubmed.ncbi.nlm.nih.gov/36610586/)

**How can memory outlast its parts?**
- [A] A persistent interaction between two molecules (KIBRA and PKMζ) maintains one-month-old memories although the molecules themselves are replaced — [Tsokas et al. 2024](https://pmc.ncbi.nlm.nih.gov/articles/PMC11204205/)
- [A] Memories that lasted passed through successive waves of gene activity over days to weeks. Disrupting the regulators did not affect forming the memory but did affect keeping it, so persistence is a series of later gates, not one decision at encoding — [Terceros et al., Nature](https://pmc.ncbi.nlm.nih.gov/articles/PMC13137153/)
- [A] One experience creates several parallel hippocampal traces with different time courses — [Kveim et al. 2024](https://pubmed.ncbi.nlm.nih.gov/39146420/)
- [A] Which hippocampal cells respond to a place drifts over time, while the overall geometry of the population code is preserved — [Sylte et al. 2026](https://pmc.ncbi.nlm.nih.gov/articles/PMC13842034/)

### Inferences
- "Knowledge lives in weighted links, not in notes" is well-motivated by biology. "Biology has proven memory is link weights" would overstate it.
- Separating *whether a link exists* from *how easily it is reached now* mirrors Ryan 2015 and allows "forgotten but recoverable" memories.
- Staged persistence (many memories start, few pass each later gate) suits an always-on system better than a single save/discard choice.

### Gaps
- No study was found that causally manipulates engrams in healthy humans; the tools (genetic tagging, light stimulation) are not used that way in people.

## 3. What decides what gets encoded? Does surprise always help? How much is automatic?

### Takeaway
Attention and deep processing are the main gate; intent to remember matters less than people think, but is not irrelevant. Surprise does **not** always help: results depend on the type of surprise, the test and prior knowledge. Things that fit existing knowledge often win.

### Cited Findings
**Attention, intent and automatic encoding**
- [H] Dividing attention during learning causes large memory losses; dividing it at retrieval causes small or none — [Craik et al. 1996](https://pubmed.ncbi.nlm.nih.gov/8683192/); confirmed in [Craik et al. 2018](https://pubmed.ncbi.nlm.nih.gov/29934748/)
- [H] The textbook claim that intent has no effect was challenged by 11 experiments: when to-be-remembered and other items are mixed, intent helps substantially, and incidental learners also show weaker source memory — [Popov & Dames 2023](https://pubmed.ncbi.nlm.nih.gov/35901412/)
- [H] After viewing 2,500 object pictures over 5.5 h, people picked the seen item at 92% (new category), 88% (same category) and 87% (same object, different state). This is two-choice recognition, not free recall — [Brady et al. 2008](https://pmc.ncbi.nlm.nih.gov/articles/PMC2533687/)
- [H] Counterexample: "attribute amnesia". People use a feature for a task, then cannot report it when unexpectedly asked. In one navigation study, navigation was perfect but the first surprise colour question was at chance — [Ieong & Hu 2025, PP](https://doi.org/10.31234/osf.io/b8eaz_v1)
- [H] Sequence regularities can be learned without awareness; half of participants reported no structure — [Wittkuhn et al. 2025](https://pmc.ncbi.nlm.nih.gov/articles/PMC12403150/)

**Surprise / prediction error** (*prediction error* = gap between expected and actual)
- [H] Pro: larger absolute reward surprises gave better recognition, across several experiments — [Rouhani et al. 2018](https://pmc.ncbi.nlm.nih.gov/articles/PMC6117220/)
- [H] Pro: surprise linked to shocks (n = 355, four experiments) improved memory for neutral items seen up to ~10 s *before* it — [Loock et al. 2025](https://pubmed.ncbi.nlm.nih.gov/39847001/)
- [H] Mixed: bigger surprise helped when the person's prediction was correct, but *impaired* memory when it was wrong — [Pupillo et al. 2023](https://pmc.ncbi.nlm.nih.gov/articles/PMC10226026/)
- [H] Null: no significant boost in children, young or older adults; in children, violations lowered memory specificity — [Nolden et al. 2025](https://pubmed.ncbi.nlm.nih.gov/40388174/)
- [H] Critical: a widely used paradigm for "better-than-expected" surprise has a confound; once removed, results did not fit the prediction-error account — [Gurunandan et al. 2026](https://pmc.ncbi.nlm.nih.gov/articles/PMC13461684/)
- [R] Emotion and surprise appear to be two separate routes to stronger memory, sometimes with opposite effects on whether events are linked or split — [Rouhani et al. 2023](https://pubmed.ncbi.nlm.nih.gov/37479601/)

**Prior knowledge (schemas) and novelty**
- [H] "U-shape": very expected *and* very unexpected object locations were remembered better than neutral ones (4 experiments, 137 adults, preregistered prediction) — [Quent et al. 2022](https://pubmed.ncbi.nlm.nih.gov/36221196/); similar in [Greve et al. 2019](https://pmc.ncbi.nlm.nih.gov/articles/PMC6390882/)
- [H] The U-shape is not universal: in four newer experiments item recognition favoured *expected* items only, while source memory was U-shaped — [Yacoby et al. 2026](https://pmc.ncbi.nlm.nih.gov/articles/PMC13773941/)
- [R] Novelty improves memory in some studies and impairs it in others — [Quent et al. 2021](https://pmc.ncbi.nlm.nih.gov/articles/PMC8024513/)

**Emotion, stress and reward**
- [H] Emotional content is a trade-off, not a pure gain. Memory for the *source/context* was slightly worse for negative (d = −0.14) and positive (d = −0.11) than neutral items, but better for high than low arousal (d = 0.27); 53 studies — [Pereira et al. 2023](https://pubmed.ncbi.nlm.nih.gov/36480404/)
- [H] Stress before or during learning usually impairs memory; stress *after* learning usually helps (113 studies, 6,216 people) — [Shields et al. 2017](https://pmc.ncbi.nlm.nih.gov/articles/PMC5436944/). A later meta-analysis of psychosocial stress found only a small post-learning benefit — [McManus et al. 2022](https://pubmed.ncbi.nlm.nih.gov/34748879/)
- [H] Expecting a reward improves memory accuracy, d ≈ 0.54 (58 effects, N = 2,072), with strong dependence on task design — [Bowen et al. 2026](https://pubmed.ncbi.nlm.nih.gov/42242478/)

**Strengthening after the fact ("tagging")**: a weak memory lasts because something important happened nearby in time
- [H] Pro: across six data sets, reward strengthened memory for objects seen before it, most for those closest to it, and only after 24 h — [Braun et al. 2018](https://pmc.ncbi.nlm.nih.gov/articles/PMC6244210/)
- [H] Pro with a cost: fear learning strengthened earlier related items but made people misplace *when* they saw them — [Hennings et al. 2021](https://pmc.ncbi.nlm.nih.gov/articles/PMC8139636/)
- [H] Con: in a large sample (n = 285) no reliable group-level effect across phases; it varied between people — [Baczkowski et al. 2026](https://pmc.ncbi.nlm.nih.gov/articles/PMC13246875/)
- [H] Novelty exploration as a booster: one group failed twice to replicate, and suggests the VR experience itself, not spatial novelty, matters — [Servais & Bastin 2026](https://pubmed.ncbi.nlm.nih.gov/40454447/)

**Repetition, retrieval and the item itself**
- [H] Spacing: a review of 839 comparisons in 317 experiments found the best gap between repetitions grows with how long you need to remember — [Cepeda et al. 2006](https://pubmed.ncbi.nlm.nih.gov/16719566/). Limit: for motor sequences spacing gave little or no lasting gain — [Gupta & Rickard 2026](https://pmc.ncbi.nlm.nih.gov/articles/PMC13421480/)
- [R] Recalling something may act as fast consolidation in its own right (a proposal) — [Antony et al. 2017](https://pmc.ncbi.nlm.nih.gov/articles/PMC5912918/)
- [H] Some faces are consistently more memorable across viewers, beyond what 20 measured traits explain — [Bainbridge et al. 2013](https://pubmed.ncbi.nlm.nih.gov/24246059/)
- [R] Continuous experience is cut into events, guided by prior knowledge — [Zacks 2020](https://pmc.ncbi.nlm.nih.gov/articles/PMC8679009/)

### Inferences
- The user's intuition that remembering "just happens" is largely supported: encoding is a by-product of attending and processing. But it is selective, not a full recording.
- A single rule "more surprise = stronger memory" would be un-humanlike. A better sketch: strength rises with attention, fit to existing links, relevance/reward and arousal; surprise helps mainly when it is processed and matters, and it can blur context.
- Keep weak traces for a while, so that a later important event can promote them. Plausible, but human evidence is mixed.

### Gaps
- No meta-analysis of schema congruency or of prediction-error effects on episodic memory was found, so no pooled effect size can be given.
- No figure exists here for "what share of experience is encoded"; none should be quoted.

## 4. Complementary learning systems, standard consolidation, multiple trace / transformation: how do they compare?

### Takeaway
All agree on a fast hippocampal learner working with a slower, structure-building neocortex. They disagree on whether detailed memories ever become independent of the hippocampus. The simple "copied from hippocampus to cortex, then deleted" picture is outdated.

### Cited Findings
| Theory | Core claim | Vivid old memories need the hippocampus? | Source |
|---|---|---|---|
| Complementary learning systems (CLS) | Fast learner stores specifics; slow learner extracts structure by interleaved replay, avoiding overwriting | Not its main question | [McClelland et al. 1995](https://pubmed.ncbi.nlm.nih.gov/7624455/) |
| Standard systems consolidation | Hippocampus needed for a limited time, then cortex suffices | No | [Squire & Bayley 2007](https://pmc.ncbi.nlm.nih.gov/articles/PMC2277361/) |
| Multiple trace / trace transformation | Detailed episodes stay hippocampal; memories change form over a lifetime | Yes, for detail | [Moscovitch et al. 2016](https://pmc.ncbi.nlm.nih.gov/articles/PMC5060006/); hippocampal claim seen in a search summary of [Moscovitch & Gilboa](https://neuropsychologylab.psych.utoronto.ca/files/Systems%20consolidation,%20transformation%20and%20reorganization%20Multiple%20Trace%20Theory,%20Trace%20Transformation%20Theory%20and%20their%20Competitors.pdf) |
| Contextual binding | Hippocampus binds item to context; forgetting is mostly contextual interference; sleep helps by reducing interference | Yes | [Yonelinas et al. 2019](https://pmc.ncbi.nlm.nih.gov/articles/PMC7233541/) |

**Human lesion evidence conflicts directly**
- [H] Patients with damage limited to the medial temporal lobe recalled remote life events in normal detail; recent memories were impaired — [Kirwan et al. 2008](https://pmc.ncbi.nlm.nih.gov/articles/PMC2268195/); [Bayley et al. 2005](https://pmc.ncbi.nlm.nih.gov/articles/PMC1459336/)
- [H] Contradicted by: patients with focal damage to hippocampal area CA3 lost episodic detail for both recent *and* remote memories — [Miller et al. 2020](https://pmc.ncbi.nlm.nih.gov/articles/PMC6980860/). Kirwan et al. argue that remote-memory loss in such patients likely reflects damage outside the medial temporal lobe; the Miller patients are described as having focal CA3 damage, so the conflict stands
- [H] A year-long 7T fMRI study (8 people, ~135,000 recognition trials) fits multiple-trace better than simple transfer — [Vanasse et al. 2022](https://pmc.ncbi.nlm.nih.gov/articles/PMC9636924/)

**The cortex is not always slow**
- [R] Human and animal work shows cortical traces can form at learning and support hippocampus-independent memory within hours or days, helped by prior knowledge, active use and repeated retrieval — [Hebscher et al. 2019](https://pubmed.ncbi.nlm.nih.gov/31703929/)
- [A] Rats with an existing schema absorbed new facts after one trial, and these quickly became hippocampus-independent — [Tse et al. 2007](https://pubmed.ncbi.nlm.nih.gov/17412951/)
- [A] In mice, cortical engram cells form at learning but mature later while hippocampal ones go silent — [Kitamura et al. 2017](https://pmc.ncbi.nlm.nih.gov/articles/PMC5493329/)
- [H] Fast word learning without the hippocampus ("fast mapping") was not confirmed in severe amnesia (small sample, 4 severe cases) — [Warren & Duff 2014](https://pmc.ncbi.nlm.nih.gov/articles/PMC4301585/)
- [M/R] CLS was updated accordingly: cortex can learn fast when information fits known structure, and replay can be weighted by goals — [Kumaran et al. 2016](https://pubmed.ncbi.nlm.nih.gov/27315762/); [McClelland et al. 2020](https://pmc.ncbi.nlm.nih.gov/articles/PMC7209926/)

**Newer ideas**
- [M] Transferring everything would cause overfitting; the model holds that memories should consolidate only when this helps generalisation — [Sun et al. 2023](https://pmc.ncbi.nlm.nih.gov/articles/PMC10400413/)
- [R] Two leading authors propose dropping "systems consolidation" for "memory systems reorganization" — [Moscovitch & Gilboa 2022](https://pmc.ncbi.nlm.nih.gov/articles/PMC9720899/)

### Inferences
- The most transferable principle is CLS: one store that learns at once, one that changes slowly through mixed replay. It solves a real engineering problem (new learning overwriting old).
- Fast-track what fits existing structure; route odd items through the fast store first.
- Do not delete the detailed trace on "transfer". A gradual shift from detail to gist, with detail sometimes kept, matches more of the evidence.

### Gaps
- The human timescale (years vs decades) is not settled; animal timescales of days to weeks do not translate directly.

## 5. Sleep, replay and waking rest: what do they do and how robust is it?

### Takeaway
Sleep very probably helps people keep declarative memories, but the effect is small and conditional, and inflated by publication bias. Replay is well shown in rodents, with growing direct human evidence. Quiet waking rest also helps, though only slightly in healthy young adults.

### Cited Findings
**Size and bias**

| Question [H] | Raw effect | After bias correction | Source |
|---|---|---|---|
| Total sleep loss *after* learning | g = 0.277 [0.177, 0.377] | g = 0.166 [0.086, 0.247] | [Newbury et al. 2021](https://pmc.ncbi.nlm.nih.gov/articles/PMC8893218/) |
| Total sleep loss *before* learning | g = 0.621 [0.473, 0.769] | g = 0.463 [0.326, 0.601] | same |
| Cueing memories in sleep (TMR), 91 experiments, N = 2,004 | g = 0.29 [0.21, 0.38] | 0.18 (trim-and-fill); 0.15–0.21 under moderate or severe two-tailed and moderate one-tailed selection; −0.05 under severe one-tailed selection | [Hu et al. 2020](https://pmc.ncbi.nlm.nih.gov/articles/PMC7144680/), [full manuscript](https://par.nsf.gov/servlets/purl/10148571) |
| Quiet waking rest, all groups, 142 effects | g = 0.34 [0.26, 0.43] | not pooled | [Parra et al. 2026](https://pmc.ncbi.nlm.nih.gov/articles/PMC12808189/) |
| — healthy (younger) adults | g = 0.20 [0.12, 0.27] | no bias detected | same |
| — healthy older adults | g = 0.57 [0.40, 0.74] | no bias detected | same |
| — patients | g = 1.18 [0.74, 1.61] | bias indicated; tiny samples | same |

- Newbury et al. caution that their corrected values are preliminary, and that most studies had very low statistical power. Losing sleep *before* learning hurts more than after: being rested to encode matters at least as much as consolidation.
- [H] For studied words, sleep's benefit was far larger in recall (g = 0.407) than recognition (g = 0.005), per a meta-analysis cited in [Newbury et al. 2021](https://pmc.ncbi.nlm.nih.gov/articles/PMC8893218/)
- [R] Review of failed replications: sleep effects are "smaller, more task-dependent, less SWS-related, less robust and less long-lasting than previously assumed" — [Cordi & Rasch 2021](https://pubmed.ncbi.nlm.nih.gov/32711356/)

**Replications and corrections**
- [H] Registered report (N = 488): people who slept recalled more studied words. This survived a November 2026 correction (sleep vs wake p = 0.013). The original claim that sleep also raises *false* recall did **not** survive (p = 0.102) — [original](https://pmc.ncbi.nlm.nih.gov/articles/PMC10698482/), [correction](https://pmc.ncbi.nlm.nih.gov/articles/PMC13750926/). **Do not cite the original false-memory result as standing.**
- [H] "Sleep shields memories from interference": failed in [Bailes et al. 2020](https://pmc.ncbi.nlm.nih.gov/articles/PMC7018054/); replicated in [Abel et al. 2023](https://pmc.ncbi.nlm.nih.gov/articles/PMC10728269/)
- [H] Sleep does not in general favour emotional over neutral memories — [Lipinska et al. 2019](https://pmc.ncbi.nlm.nih.gov/articles/PMC6524658/); [Schäfer et al. 2020](https://pubmed.ncbi.nlm.nih.gov/32179376/)
- [H] Motor skill: after correcting for "severe publication bias", the sleep gain was slightly negative and no different from wake — [Rickard et al. 2022](https://pubmed.ncbi.nlm.nih.gov/35084925/). This conflicts with Newbury's finding of larger effects of sleep loss on procedural tasks
- [H] Capacity limit: sleep helped with 160 word pairs, not 320, and made no difference at 640 — [Kolibius et al. 2020](https://pmc.ncbi.nlm.nih.gov/articles/PMC7821853/)

**Mechanism: replay and brain rhythms** (*replay* = re-running activity patterns from an experience; *ripples*, *spindles*, *slow oscillations* = brain rhythms thought to coordinate it)
- [A] In mice, trial blocks replayed during waking ripples just after reward were the ones replayed in later sleep: a tag for what to keep — [Yang et al. 2024](https://pmc.ncbi.nlm.nih.gov/articles/PMC11068097/)
- [H] Causal, small invasive study: stimulation timed to slow waves in patients strengthened spindle/ripple coupling and improved recognition; mistimed stimulation did not — [Geva-Sagiv et al. 2023](https://pmc.ncbi.nlm.nih.gov/articles/PMC10244181/)
- [H] Memory reactivation in sleep coincided with ripples locked to spindles — [Schreiner et al. 2024](https://pmc.ncbi.nlm.nih.gov/articles/PMC11187142/)
- [H][PP] In 1,466 human neurons, cells tuned to later-remembered items fired more during ripples than those for forgotten items, in sleep only — [Kehl et al. 2026](https://doi.org/10.64898/2026.03.27.714528)
- [H] Spindles themselves are disputed. A meta-analysis finds a small-to-moderate link with memory — [Kumral et al. 2023](https://pubmed.ncbi.nlm.nih.gov/37597610/); re-analysis says it vanishes after bias correction — [Ujma 2024](https://pubmed.ncbi.nlm.nih.gov/38608930/) ([preprint abstract](https://doi.org/10.31234/osf.io/hjdex)). The *timing* between slow waves and spindles has stronger support — [Ng et al. 2025](https://pmc.ncbi.nlm.nih.gov/articles/PMC12507438/)
- [R] A rival or complementary idea: sleep mainly turns synapses down overall, saving energy and improving signal-to-noise — [Tononi & Cirelli 2014](https://pmc.ncbi.nlm.nih.gov/articles/PMC3921176/)

**Waking rest**
- [H] A second meta-analysis gives a larger pooled effect (g = 0.448; still 0.270 after 7 days), stronger in older adults and in recall — [Weng et al. 2025](https://pubmed.ncbi.nlm.nih.gov/40087245/)
- [H] A preregistered replication found no significant effect in its own sample, though pooled d = 0.38 across 10 studies — [Humiston et al. 2019](https://pmc.ncbi.nlm.nih.gov/articles/PMC6920145/)
- [H] Second-scale rest: skill "replay" during short breaks was reported to predict gains — [Buch et al. 2021](https://pmc.ncbi.nlm.nih.gov/articles/PMC8259719/); contradicted by five experiments showing these gains vanish within seconds after training and appear even for random sequences — [Das et al. 2025](https://pmc.ncbi.nlm.nih.gov/articles/PMC12595466/)
- [R] In rodents, waking replay is better supported as offline learning and tagging than as live decision-making — [van der Meer & Bendor 2025](https://pubmed.ncbi.nlm.nih.gov/40121166/)
- [H] Cueing memories while awake during another task did not help and sometimes hurt — [Hoffman et al. 2025](https://pmc.ncbi.nlm.nih.gov/articles/PMC11868201/)

### Inferences
- An "offline phase" that replays, mixes and trims memories is reasonable, but the human data suggest a modest nudge, not a dramatic upgrade. Its best justification in AI is protecting old knowledge (section 4).
- Replay should be *selective and limited* (tagged items, finite budget), consistent with the capacity findings.
- Low-input pauses can host the same process; it need not be nightly.
- Strengthening selected traces and globally weakening the rest can coexist, giving remembering and forgetting from one process.

### Gaps
- No large multi-lab replication of the basic sleep–declarative memory effect was found.
- The bias-correction methods used have known limits; the "true" effect is best described as small and uncertain.

## Summary for the report writer: confidence by claim

### Takeaway
What to state plainly, what to hedge, and what to flag as speculation.

### Cited Findings
Sources for each line are in the sections above.
- **Established:** small working-memory capacity; skill memory separable from conscious memory; attention at encoding is critical; spacing helps verbal learning; the hippocampus is needed to form new episodic memories; plastic, specific engram cells matter in rodents.
- **Likely, with modest or variable size:** sleep and quiet rest aid retention; reward expectation helps; prior knowledge helps.
- **Contested:** whether surprise reliably helps; retroactive tagging in humans; hippocampal role in old memories; spindles as a marker; sleep gains in motor skill; episodic and semantic memory as separate systems.
- **Speculative for humans:** RNA/intracellular storage; consolidation decided by usefulness for generalisation (model); any exact "strength formula".

### Inferences
- No human data give numeric parameters (decay rates, thresholds, replay counts) that can be copied into an AI. The principles transfer; the numbers must be tuned by testing.

### Gaps
- Retrieval, forgetting, false memory and AI architectures are covered by other researchers and were deliberately not developed here.
