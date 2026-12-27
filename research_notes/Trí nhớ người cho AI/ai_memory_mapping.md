# AI systems whose memory is learned and updated inside the model, compared with human memory

Evidence tags: **[PR]** peer-reviewed; **[PP]** preprint; **[VENDOR]** company blog, or company authors reporting on their own system with no independent replication; **[SPEC]** speculation. GitHub states were read from the GitHub API on 2026-12-22. Papers were read as abstracts plus targeted passages, not cover to cover. NOTE: almost every headline number below is reported by the method's own authors.

Plain-language glossary for the writer: *weights* = the numbers inside a network that hold what it learned. *Fast weights / test-time training (TTT)* = some weights keep changing while the model is being used. *Catastrophic forgetting* = learning new things abruptly overwrites old ones. *Replay* = re-practising old examples (real or self-generated). *Perplexity* = how badly the next word is predicted; lower is better. *Surprise / prediction error* = gap between what the model expected and what arrived. *Class-incremental* = new categories arrive over time and the model must tell all of them apart without being told which batch a test item came from.

**Summary map (human principle -> closest AI mechanism -> how solid)**

| Human principle | Closest in-model mechanism | State of evidence (Dec 2026) |
|---|---|---|
| Always taking in, no "save" command | TTT layers, Titans, TTT-E2E, In-Place TTT | Works within one long input; lasting retention is weak or untested |
| Surprise is remembered better | Titans (gradient = surprise); Spens & Burgess (prediction-error threshold) | Mechanism exists; that it chooses *content* in a human-like way is doubtful |
| Forgetting | Weight decay / forget gates | Helps strongly, but looks like a learned timescale rather than choosing what to forget |
| Fast hippocampus + slow cortex | Hopfield net -> VAE; HOPE multi-speed memory; replay buffers | Good small models; large-scale versions come from one research line, not independently replicated |
| Sleep consolidation | SRC, WSCL, Google "Sleep", llm-sleep | Reduces forgetting; still below joint training in the small benchmarks |
| Reconstruction / false memory | VAE-based consolidation model | Demonstrated in a small open model |
| Recall order, primacy, recency | Small RNNs/seq2seq fitted to PEERS; induction heads | Best direct match to human data, but over seconds to minutes, not days |

## 1. What do test-time learning and neural memory approaches do and show?

### Takeaway
Memory that updates its own weights while reading is real and works in published benchmarks, but the evidence is mostly about long inputs, not lifelong memory. The strongest independent checks found that Titans' memory helps, that memory-only updates were not enough for meaningful learning at test time, and that its "forgetting" may mostly be a fixed schedule.

### Cited Findings

**Titans (Google; Dec 2024 preprint; NeurIPS 2025)**
- An added memory network learns during use. "Surprise" is the gradient of its own memory error; momentum carries surprise forward so that what follows a surprising moment is also stored; a gate from 0 (keep) to 1 (wipe) does the forgetting — [Titans, arXiv 2501.00663](https://arxiv.org/html/2501.00663v1) [PR per [NeurIPS listing](https://nips.cc/virtual/2025/poster/119639)].
- Tested at 170M-760M parameters. Ablation (memory module alone): perplexity 27.01; without forgetting 29.04; without momentum 28.98; linear instead of deep memory 28.49. Long-context accuracy fell from 92.68 to 85.60 without forgetting. So forgetting was the single most useful component on perplexity — [Titans, Table 5](https://arxiv.org/html/2501.00663v1).
- The abstract claims scaling beyond a 2M-token context — [Titans](https://arxiv.org/abs/2501.00663).

**Independent checks of Titans**
- Sapienza University re-implementation (Oct 2025) [PP]: no public code and an ambiguous description hinder reproduction. Titans "does not always outperform established baselines due to chunking", though the neural memory consistently beat attention-only variants — [Titans Revisited](https://arxiv.org/abs/2510.09551).
- Effects were small on masked text (F1 0.0431 for the full version, 0.0399 without memory, 0.0420 baseline). In movie recommendation memory raised MRR from about 0.34 to 0.43 but still lost to BERT4Rec — [Titans Revisited, Tables 1-2](https://arxiv.org/html/2510.09551v1).
- **Most relevant to this project:** with the backbone frozen and only the memory updating, scores moved only in the 4th decimal over 50 epochs, then slowly worsened: "memory updates alone are insufficient for meaningful test-time learning" — [Titans Revisited, "Learning at test time"](https://arxiv.org/html/2510.09551v1). Caveat: small models, short sequences (128-512), other tasks than the original.
- "What Should Titans Forget?" (single author, NeurIPS 2026 NewInML *affinity event* poster, i.e. not a main-conference paper) [weak PR]: removing decay badly hurts, but hand-designed forgetting rules based on surprise, novelty or recency did *worse* than learned decay. A simple constant decay per layer recovered nearly all the gap; most memory was cleared every chunk while one layer kept information for ~1.4 chunks. Conclusion: learned forgetting mostly sets a timescale, not what to forget — [NeurIPS 2026 listing](https://neurips.cc/virtual/2026/180037).
  - Conflict: search text for a second listing of the same title reports that content-dependent assignment gave a small but consistent benefit (beat a shuffled control on 93.2% of 1,954 sequences). That page returned 404 when opened, so this is unverified — [second listing](https://neurips.cc/virtual/2026/159153).

**Titans' successors (same Google group)**
- MIRAS (Apr 2025) [PP]: one framework with four choices: memory structure, objective, retention gate, learning rule. Three models (Moneta, Yaad, Memora). It reinterprets forgetting as "how strongly to stay near the previous state" and draws an analogy to human memories becoming inaccessible rather than erased — [arXiv 2504.13173](https://arxiv.org/html/2504.13173).
- ATLAS (May 2025) [PP]: names Titans-style weaknesses as limited capacity, purely online updating and weak management of fixed-size memory; optimises memory over current and past tokens — [arXiv 2505.23735](https://arxiv.org/abs/2505.23735).
- Nested Learning / HOPE (arXiv 31 Dec 2025; a version at NeurIPS 2025) [PR + VENDOR]: a "continuum memory system" of blocks updating at different speeds, so what a fast block loses may survive in a slower one — [arXiv 2512.24695](https://arxiv.org/html/2512.24695).
  - Best on class-incremental text classification (CLINC, Banking, DBpedia) versus in-context learning, EWC and InCA, using Llama-3B/8B plus 15B tokens of further pretraining. On two new languages learned in sequence, the 3-level version almost recovered non-sequential performance while in-context learning dropped sharply — [HOPE, sec. 9.1](https://arxiv.org/html/2512.24695).
  - **Authors' own caveat:** catastrophic forgetting "is not 'solved' in general"; it is "a natural consequence of compression" in limited capacity; Nested Learning is "a roadmap rather than a destination" — [HOPE, sec. 10](https://arxiv.org/html/2512.24695).

**TTT line (mostly Stanford/UC and collaborators)**
- TTT layers (Jul 2024) [PP as read]: the hidden state is itself a small model trained by self-supervision while reading; 125M-1.3B parameters. Kept improving with more context, where Mamba stopped after 16k tokens — [arXiv 2407.04620](https://arxiv.org/abs/2407.04620).
- TTT-E2E (Dec 2025) [PP]: a standard transformer keeps learning next-word prediction on what it reads, compressing it into weights; starting weights are meta-trained for this. At 3B parameters it scaled with context like full attention and was 2.7x faster at 128K — [arXiv 2512.23675](https://arxiv.org/abs/2512.23675).
  - It keeps the gist and drops details: full attention "dramatically outperforms" it on needle-in-a-haystack, because compression "leaves out seemingly irrelevant details". Training is 3.4x slower at 8K context — [TTT-E2E, sec. 3](https://arxiv.org/html/2512.23675). The paper itself frames this as human-like: imperfect recall, lasting intuition.
  - Protection against forgetting pretraining: a second, static MLP kept as "safe" storage — [TTT-E2E, sec. 2.3](https://arxiv.org/html/2512.23675).
- In-Place TTT (ByteDance, Apr 2026; ICLR 2026 oral) [PR]: turns the last matrix of existing MLP blocks into fast weights, so existing LLMs can be upgraded; tested on a 4B model to 128k context — [arXiv 2604.06169](https://arxiv.org/abs/2604.06169).
- Fast-weight Product Key Memory (Jan 2026) [PP]: sparse memory slots written by gradient steps while reading. Re-reading raised retrieval from <10% to >70%. But across six domains in sequence it "adapts quickly but struggles with retention": earlier fast-weight knowledge is "flushed and replaced" — [arXiv 2601.00671](https://arxiv.org/html/2601.00671). This is a clean demonstration of the exact gap the user cares about.

**LM2** (Convergence, Feb 2025) [PP/VENDOR]: a memory bank with input/forget/output gates beside a decoder. Claims +37.1% over RMT and +86.3% over Llama-3.2 on BABILong on average — [arXiv 2502.06049](https://arxiv.org/abs/2502.06049). The bank is a gated state read by attention, not weights learned by gradient descent.

**Older foundations**
- Fast weights to attend to the recent past (2016): a middle timescale between activity and slow weights, avoiding storing copies of activity — [arXiv 1610.06258](https://arxiv.org/abs/1610.06258).
- Linear attention is formally equivalent to 1990s fast-weight programmers and has limited capacity; replacing pure addition with an error-correcting "delta rule" helps (2021) — [arXiv 2102.11174](https://arxiv.org/abs/2102.11174).
- Differentiable plasticity (ICML 2018) [PR]: Hebbian connections ("fire together, wire together") whose plasticity is trained by gradient descent. 2M+ parameter plastic networks memorised and rebuilt new 1000+ pixel images; non-plastic recurrent ones failed — [arXiv 1804.02464](https://arxiv.org/abs/1804.02464).
- Modern Hopfield networks (2020): content-addressable memory, exponentially many patterns, retrieval in one step; the update rule is equivalent to transformer attention — [arXiv 2008.02217](https://arxiv.org/abs/2008.02217). A partial cue brings back the whole pattern, which resembles effortless recall.
- Gated DeltaNet (ICLR 2025) [PR]: gating gives rapid erasure, the delta rule gives targeted edits; the two are complementary — [arXiv 2412.06464](https://arxiv.org/abs/2412.06464).

### Inferences
- "Test-time memory" in these papers usually means "within one long document or stream". Do not present it as months-long personal memory.
- Compression into weights gives gist plus lost detail, which is a *failure* on standard benchmarks but close to what the user asked for.
- An attention/Hopfield store that appends every pattern is close to a stored list. It is "in-model" but does not by itself learn or forget; it needs a companion that does.

### Gaps
- No official Titans or HOPE code was found, and no independent full-scale replication of HOPE. Third-party HOPE code states that it targets mechanism fidelity, "not full paper-scale results parity" — [kmccleary3301/nested_learning](https://github.com/kmccleary3301/nested_learning).
- Found no test of any of these systems over weeks of real personal experience.

## 2. Which systems implement surprise-gated writing, decay, replay/sleep consolidation or complementary learning systems?

### Takeaway
Every ingredient exists separately, and one small open model (Spens & Burgess 2024) combines several of them in the most human-like way. That model explicitly omits hippocampal decay and capacity limits, leaving a concrete, small-scale opening.

### Cited Findings

**Closest match: Spens & Burgess, "A generative model of memory construction and consolidation" (Nature Human Behaviour, 2024) [PR]**
- A modern Hopfield network (fast "hippocampus") stores experiences in one shot; its replay trains a variational autoencoder (slow generative "neocortex"). Explains schema-based distortion, imagination and semantic memory — [abstract](https://ideas.repec.org/a/nat/nathum/v8y2024i3d10.1038_s41562-023-01799-z.html).
- Surprise gating: only elements with reconstruction error above a threshold are stored in detail; predictable parts are stored as concepts. A higher threshold gives cheaper, more prototypical memories — [full text](https://pmc.ncbi.nlm.nih.gov/articles/PMC10963272/).
- Simulates DRM false memory (recalling an unshown but related word); lure recall rises with longer lists — [full text](https://pmc.ncbi.nlm.nih.gov/articles/PMC10963272/).
- **Stated gap:** "we did not simulate decay, deletion or capacity constraints in the autoassociative memory"; the main forgetting would be interference in the generative network. The DRM model ignores word order, so list-position effects could not be tested — [full text](https://pmc.ncbi.nlm.nih.gov/articles/PMC10963272/).

**Surprise and event boundaries**
- Lu, Hasson & Norman (eLife 2022) [PR]: a network with episodic memory predicted better when it stored selectively at the *end* of events and retrieved mainly when uncertain — [eLife 74445](https://doi.org/10.7554/eLife.74445).
- EM-LLM (ICLR 2025) [PR]: splits text into events using Bayesian surprise and retrieves by similarity plus temporal closeness — [arXiv 2407.09450](https://arxiv.org/abs/2407.09450). *Baseline only:* it stores and retrieves pieces of the past with no weight learning, so it is close to what the user ruled out.
- Surprise-gated robot memory (Jun 2026) [PP]: >=12% better than earlier robot memories on several question types — [arXiv 2606.03787](https://arxiv.org/abs/2606.03787). *Baseline only:* writes to an external scene graph.
- Surprise-gated speaker memory (Nov 2026) [PP; single-seed, 3 meetings + 5 sessions]: shows habituation to familiar voices; a replay window limited to *recent* items was worse than no replay — [arXiv 2611.20819](https://arxiv.org/abs/2611.20819).

**Sleep and replay**
- Sleep Replay Consolidation, Tadros et al. (Nature Communications 2022) [PR]: noise-driven Hebbian "sleep" with *no stored data*. Accuracy, sequential -> with sleep -> ideal: MNIST 19.5 -> 48.5 -> 98.0; CIFAR-10 19.0 -> 44.6 -> 72.4. Rehearsing 0.75% of old data gave 79.9% on MNIST; that plus sleep gave 86.5% — [PMC9755223](https://pmc.ncbi.nlm.nih.gov/articles/PMC9755223/).
- Brain-inspired replay, van de Ven et al. (Nature Communications 2020) [PR]: the network replays its own internally generated representations, state of the art at the time on class-incremental CIFAR-100 without storing data — [abstract](https://doi.org/10.1038/s41467-020-17866-2). It used *pretrained* convolution layers and class labels; plain generative replay degraded after ~15 tasks — [full text](https://pmc.ncbi.nlm.nih.gov/articles/PMC7426273/).
- Wake-Sleep Consolidated Learning (Dec 2023) [PP as read]: wake, NREM (replay) and REM ("dreaming"). Gains of ~2 points (FG-ImageNet) to ~12 points (CIFAR-10) and positive forward transfer. "Dreaming" is really an *extra external image dataset*, and it needs a buffer of real samples — [arXiv 2401.08623](https://arxiv.org/html/2401.08623v1).
- Singh, Norman & Schapiro (PNAS 2022) [PR]: hippocampus and cortex models replay autonomously; alternating NREM (recent) and REM (remote) supports graceful continual learning — [PMC9636926](https://pmc.ncbi.nlm.nih.gov/articles/PMC9636926).
- Go-CLS, Sun et al. (Nature Neuroscience 2023) [PR, theory]: memories should consolidate only when doing so improves generalisation; otherwise the network overfits — [Nature Neuroscience](https://www.nature.com/articles/s41593-023-01382-9).

**LLM-scale "sleep" (2026)**
- "Language Models Need Sleep" (Google; Jun 2026; earlier version on OpenReview from Sep 2025) [PP/VENDOR]: consolidation = distil fast memory into newly unlocked parameters; dreaming = self-generated practice data chosen with reinforcement learning — [arXiv 2606.03979](https://arxiv.org/abs/2606.03979). The Oct 2026 blog reports near-zero drop on sequential translation and results to 10M tokens on BABILong; no code or costs mentioned — [Google Research blog, 27 Oct 2026](https://research.google/blog/the-sleep-framework-a-new-way-for-llms-to-retain-knowledge-in-continual-learning/). Unlocking new parameters means it partly avoids forgetting by *growing capacity*.
- "Do Language Models Need Sleep?" (different team; NeurIPS 2026) [PR]: before clearing its attention cache, the model re-reads recent context N times and writes it to fast weights. More sleep helped most on harder reasoning. Training can be slow and unstable; mainly synthetic tasks plus maths — [arXiv 2605.26099](https://arxiv.org/html/2605.26099).
- FOREVER (ACL 2026) [PR]: times replay by a forgetting curve measured in amount of weight change rather than steps; 0.6B-13B models — [arXiv 2601.03938](https://arxiv.org/abs/2601.03938).
- "Can an LLM dream?" (Oct 2026) [PP, *text-notes baseline*]: corrupting nightly replay did not improve transfer in any of 30 runs; 40% detail corruption lowered recall from 76% to 60% — [arXiv 2611.21648](https://arxiv.org/abs/2611.21648). A useful warning: adding "dream noise" is not automatically beneficial.

### Inferences
- "Sleep" is the best-supported addition to an always-learning network; surprise gating and content-aware forgetting are more intuitive than proven.
- Replay should mix *old and recent* memories. Several independent lines (Singh 2022, SGM 2026, class-incremental results in section 3) point that way.
- Replay needs *something* to replay: stored samples, a Hopfield store or the network's own generator. The generator option best fits "no notes".

### Gaps
- No verified system was found combining always-on input + surprise gating + decay + limited capacity + self-generated sleep replay *and* tested against human forgetting data. This is absence in my search, not proof that none exists.
- WSCL's publication venue could not be confirmed (search results conflicted).

## 3. How serious are catastrophic forgetting, capacity and interference, and which mitigations work?

### Takeaway
Very serious: naive sequential learning can wipe old knowledge almost completely, even on handwritten digits. Replay is the most reliable remedy; sparse updating is the most promising recent option for language models; no method is a general solution.

### Cited Findings
- **Small-scale benchmark (Split MNIST, 20 seeds; class-incremental accuracy)** — nothing 19.9%; EWC 20.0%; SI 20.0%; LwF 23.9%; generative replay 90.8%; with distillation 91.8%; iCaRL with 2,000 stored examples 94.6%; trained on everything together 97.9% — [van de Ven & Tolias 2019, Table 4](https://arxiv.org/abs/1904.07734) [PP; the later journal version is [Three types of incremental learning, 2022](https://www.nature.com/articles/s42256-022-00568-3)].
- The same EWC scores 98.6% if told which task it is in (same table). Always check which scenario a claim uses. EWC (2017) works by slowing changes to important weights — [arXiv 1612.00796](https://arxiv.org/abs/1612.00796).
- **LLMs:** forgetting is generally observed in 1B-7B models during continual fine-tuning, and it *intensified* with size in that range — [Luo et al., 2023](https://arxiv.org/abs/2308.08747) [PP].
- **Sparse memory finetuning (Meta/Berkeley, Oct 2025) [PP]:** after learning new facts, an older QA score fell 89% with full finetuning, 71% with LoRA and 11% with sparse updates, at equal new learning (1.3B model) — [arXiv 2510.15103](https://arxiv.org/abs/2510.15103).
  - **Independent re-implementation (May 2026; ICML 2026 listing)** on Qwen-2.5-0.5B: forgetting stayed within ~1 point, but it also learned less: +2.5 points on a medical exam versus +4.6 (LoRA) and +5.4 (full). Full finetuning lost 9.3 points on TriviaQA versus 0.4 for the best sparse version. A variant that *overwrote* existing layers failed, so new memory slots had to be added — [arXiv 2605.03229](https://arxiv.org/abs/2605.03229), [ICML listing](https://icml.cc/virtual/2026/69392). So the stability-learning trade-off remains.
- **The opposite failure, loss of plasticity (Nature 2024) [PR]:** standard networks gradually lose the ability to learn *new* things, down to shallow-network level. Reinitialising a tiny fraction of little-used units (continual backpropagation) prevented it; L2 regularisation helped — [PMC11338828](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC11338828/). An always-learning system must guard against both failures.
- **Natural environment effect:** if old tasks recur with power-law probability, as in real life, ordinary training forgets much less, and beat existing mitigation methods in that study — [arXiv 2401.10393](https://arxiv.org/abs/2401.10393) [PP]. Networks also forgot less with each additional related task — [arXiv 1905.10837](https://arxiv.org/abs/1905.10837).
- **Theory:** for memories organised by meaning, interference and false recall cannot be entirely tuned away; growing memory gives power-law forgetting under power-law arrivals — [arXiv 2603.27116](https://arxiv.org/abs/2603.27116) [PP, single author, not independently checked].

| Mitigation | Works when | Cost / limit |
|---|---|---|
| Replay (stored or generated) | Class-incremental, the hard case | Storage, or generator quality |
| Protect important weights (EWC/SI) | Task identity is known | Failed in class-incremental tests |
| Sparse / slot updates | Adding facts to LLMs | Learns less in replication |
| Multi-speed weights (HOPE) | Authors' tests | No independent replication |
| Growing capacity (Sleep) | Authors' tests | Model gets larger |
| Decay / gating | Long streams, fixed memory | Erases indiscriminately if timescale is wrong |
| Reinitialise idle units | Long-run learning ability | Does not itself protect old memories |

### Inferences
- The goal is not zero forgetting but *graceful* forgetting: gradual, sparing repeated, surprising or meaningful items. Catastrophic forgetting is abrupt and indiscriminate, so it is **not** human-like, even though both are called "forgetting".
- Forgetting is a necessary consequence of finite capacity, which supports the user's instinct that it should be designed in.

### Gaps
- No head-to-head ranking of all these methods on one benchmark was found.

## 4. Which work directly compares model memory with human memory data?

### Takeaway
Comparisons exist for recall order, false memory and event segmentation, with the best evidence from small recurrent models fitted to real human recall data. Large language models look human-like in some respects but are generally too accurate, and evidence for human-like *long-term* forgetting curves is thin.

### Cited Findings

**Serial position and recall order**
- Li, Jensen, Zhang, Lu & Mattar: a 128-unit recurrent network with a slot memory, trained only to maximise recall, developed several strategies, including a "memory palace"-like one, and human participants in PEERS grouped similarly — [bioRxiv 2025.09.25.678592](https://www.biorxiv.org/content/10.1101/2025.09.25.678592.full). Supplementary and peer-review files indicate publication in Nature Machine Intelligence, 2026 — [peer-review file](https://media.springernature.com/original/springer-static/esm/art%3A10.1038%2Fs42256-026-01274-0/MediaObjects/42256_2026_1274_MOESM3_ESM.pdf).
- Salvatore & Zhang (Jun 2025) [PP]: a small (128-dimension) translation-style network was fitted to 171 individual PEERS participants, reproducing serial position, first-recall and transition curves about as well as the standard cognitive model CMR — [arXiv 2506.17424](https://arxiv.org/html/2506.17424v1).
- Transformer "induction heads" behave like CMR; ablation suggests a causal role in in-context learning — [NeurIPS 2024, arXiv 2405.14992](https://arxiv.org/abs/2405.14992) [PR]. GPT-2 heads show contiguity, primacy and recency, and the serial-recall tendency vanishes when induction heads are removed — [arXiv 2502.06902](https://arxiv.org/abs/2502.06902).
- LLMs retrieve the middle of a prompt least reliably, in both transformer and state-space models — [arXiv 2510.22752](https://arxiv.org/abs/2510.22752).
- But GPT-4.1 recognised 12-word lists perfectly at every position: *no* serial position effect — [arXiv 2509.17138](https://arxiv.org/html/2509.17138) [PP, latest version Nov 2026]. Ceiling performance hides any curve.

**False memory (DRM)** — results conflict
- GPT-4.1 falsely accepted related lures 11.4% of the time versus 5.3% for other unstudied words — [arXiv 2509.17138, Table 2](https://arxiv.org/html/2509.17138).
- Another study found accuracy on lures of 79.8% for Gemma-9B but 100% for Gemma-27B and Qwen-72B, 98.9% for Llama-70B; the human comparison was ~30% accuracy (70% false recognition) — [arXiv 2504.02789 **v1**, Table 2](https://arxiv.org/pdf/2504.02789v1). The word "DRM" does not appear in the text I extracted from the later v2, so treat this as an early-draft result.
- Both agree that LLMs are far less prone to it than people. The small VAE model in section 2 shows the effect by design.

**Forgetting curves**
- A 3x256-unit MLP trained without digit "8" for 80 epochs: recall score fell quickly from 0.29 to ~0.20 and then levelled near 0.18, fitted by a power law. Brief reviews restored it and intervals between needed reviews grew from ~4 to 31 epochs — [arXiv 2506.12034](https://arxiv.org/html/2506.12034v2) [PP]. Caveats: one digit, a resemblance to a curve *shape*, no fit to human data, and "time" is training epochs.
- Curve shape is unsettled: in one CNN study a power law fitted training data better while an exponential predicted held-out data better — [arXiv 1905.10837](https://arxiv.org/abs/1905.10837) (detail from search summary).

**Event segmentation**
- GPT-3 event boundaries correlated with human ones and were closer to the group consensus than the average individual was — [arXiv 2301.10297](https://arxiv.org/abs/2301.10297); reported as published in Behavior Research Methods, 2025 [PR].
- Human boundaries in stories go with rises in *Bayesian surprise* (how much beliefs change) but not plain surprisal (how unlikely the word was) — [Kumar et al. 2023, Cognitive Science](https://pmc.ncbi.nlm.nih.gov/articles/PMC9900968) [PR]. **Design hint:** gate memory on "how much did this change my model", not "how rare was this". Titans' gradient-based measure is nearer the former in spirit.

### Inferences
- LLM comparisons mostly test the *context window*, a near-perfect short-term copy. They say little about memory consolidated in weights.
- A flattening curve alone is weak evidence of human-likeness. A stronger test asks for several signatures together: steep-then-flat forgetting, spacing benefit, surprise advantage, related-lure errors, and gist outlasting detail.

### Gaps
- No verified study compares a *continually updating weight-based* memory with human retention over days or weeks. "Time" has no agreed equivalent in a network; candidates are items seen, updates or amount of weight change (FOREVER uses the last).

## 5. What are the gaps, and what small experiment could someone run first?

### Takeaway
Start with a tiny two-part memory (fast store + slow generative network + sleep), not a language model, and test whether adding decay and limited capacity to it yields human-like forgetting. The base code exists, the images are small, and the missing piece is one the original authors say they did not simulate.

### Cited Findings

**Open code checked on 2026-12-22 (existence and last push verified; none was installed or run)**

| Repository | State | Use and hardware |
|---|---|---|
| [ellie-as/generative-memory](https://github.com/ellie-as/generative-memory) | 39 stars; last push Mar 2025; **no licence file detected**; Colab link removed by author; tested on macOS, Python 3.10.9 | Best starting point: Hopfield + VAE, Shapes3D/MNIST notebooks, DRM folder |
| [Veritaria/rnn-free-recall](https://github.com/Veritaria/rnn-free-recall) | 11 stars; Jul 2026; MIT | Small RNN free recall + PEERS notebook; default run trains 1.6M episodes per the paper |
| [GMvandeVen/continual-learning](https://github.com/GMvandeVen/continual-learning) | 1,894 stars; Nov 2025; MIT | Baselines (EWC, SI, LwF, replay). README: ~6 min for one Split MNIST demo on a desktop CPU |
| [GMvandeVen/brain-inspired-replay](https://github.com/GMvandeVen/brain-inspired-replay) | 255 stars; Jul 2023; MIT | Self-generated replay |
| [aimagelab/mammoth](https://github.com/aimagelab/mammoth) | 855 stars; Dec 2026; MIT | Active continual-learning framework |
| [ContinualAI/avalanche](https://github.com/ContinualAI/avalanche) | 2,122 stars; Mar 2025; MIT | Continual-learning library, quieter |
| [lucidrains/titans-pytorch](https://github.com/lucidrains/titans-pytorch) | 2,018 stars; Dec 2026; MIT; **unofficial** | Titans-style memory; examples use a GPU |
| [kmccleary3301/nested_learning](https://github.com/kmccleary3301/nested_learning) | 712 stars; Feb 2026; Apache-2.0; **unofficial** | HOPE mechanisms; CPU smoke test. Open issues report very slow steps on 8xA100 and ask for missing baselines |
| [test-time-training/ttt-lm-pytorch](https://github.com/test-time-training/ttt-lm-pytorch) | 1,415 stars; Jul 2024; MIT; official | TTT layers |
| [test-time-training/e2e](https://github.com/test-time-training/e2e) | 722 stars; Feb 2026; no licence detected; official, JAX | Tested on GPUs; not for modest hardware |
| [ByteDance-Seed/In-Place-TTT](https://github.com/ByteDance-Seed/In-Place-TTT) | 316 stars; Apr 2026; Apache-2.0; official | LLM scale |
| [sangyun884/llm-sleep](https://github.com/sangyun884/llm-sleep) | 4 stars; Aug 2026; no licence detected; official | Sleep on synthetic tasks |
| [ml-jku/hopfield-layers](https://github.com/ml-jku/hopfield-layers) | 1,981 stars; Apr 2023 | Hopfield layers; stable, not active |
| [uber-research/differentiable-plasticity](https://github.com/uber-research/differentiable-plasticity) | 418 stars; Oct 2019 | Old; good for reading |
| [qihongl/learn-hippo](https://github.com/qihongl/learn-hippo) | 47 stars; Aug 2026; MIT | When to store/retrieve |
| [shibhansh/loss-of-plasticity](https://github.com/shibhansh/loss-of-plasticity) | 404 stars; Oct 2026 | Loss-of-plasticity experiments |
| [prakharg55/SMF-ICML-FG](https://github.com/prakharg55/SMF-ICML-FG) | May 2026 | Sparse memory finetuning at 0.5B |
| [convergence-ai/lm2](https://github.com/convergence-ai/lm2) | 49 stars; Feb 2025 | Apparently inactive |

**Human data**
- PEERS, a large free-recall study, is on OpenNeuro as ds004395, licence CC0. **Do not download it whole:** the API reports ~9.58 TB, since it includes EEG — [OpenNeuro ds004395](https://openneuro.org/datasets/ds004395).
- The lab describes a smaller behaviour-only file for PEERS 1-3 — [Kahana Lab PEERS page](https://memory.psych.upenn.edu/PEERS). The direct link given in the Li et al. paper (memory.psych.upenn.edu/files/PEERS.data.tgz) did not answer my check, so availability and size are unverified.

### Inferences

**Proposed first experiment (my design [SPEC], not a published protocol)**

*Question:* does a small network that always takes in input, with limited capacity, decay, surprise gating and sleep, forget more like a person than a plain network?

1. **Parts.** Fast store: Hopfield memory with *fixed capacity* and a strength for each trace that decays and is refreshed on recall. Slow store: small VAE. Start with MNIST or Fashion-MNIST.
2. **Stream.** Items arrive one after another; no save or search command. Some repeat (massed or spaced), some are odd (for example an unusual overlay), some are ordinary.
3. **Write.** Stored strength grows with the VAE's reconstruction error. Everything leaves *some* trace.
4. **Sleep.** Every N items, feed noise to the fast store, train the VAE on what comes back mixed with the VAE's own samples of older material, then weaken consolidated traces.
5. **Recall.** Give a partial cue (half an image) and score the completion. No lookup by ID.
6. **Compare versions:** (a) plain VAE trained on the stream; (b) + ordinary replay buffer; (c) fast + slow without decay (the original design); (d) + decay; (e) + surprise gate; (f) full system. Also include a *constant decay* control and a *random gate matched for write rate*, because the Titans forgetting study suggests a simple timescale may explain most of the benefit.
7. **Measure five signatures:** retention versus number of intervening items (fit power law *and* exponential on held-out points); spaced versus massed repetition; odd versus ordinary items; gist (right class) versus detail (exact pixels) over time; false recognition of never-shown prototypes.
8. **Decide in advance.** Encouraging if (f) shows at least 4 of 5 signatures over >=5 seeds and beats the random-gate control. If constant decay matches the surprise gate, report that surprise added nothing here.

- *Hardware:* MNIST-scale networks of this size are plausible on a laptop CPU, judging by the ~6-minute CPU Split MNIST demo above. This is an estimate; nothing was run. The machine used for this research has 8 CPU threads, ~15 GB RAM and only integrated Intel graphics (Iris Xe), so Titans, HOPE or TTT at published scale are unrealistic on it; a rented GPU or Colab would be needed for small-LLM work.
- *Suggested order:* (0) run the van de Ven Split MNIST demo to *see* catastrophic forgetting; (1) reproduce one generative-memory notebook; (2) add decay and capacity; (3) add gate and sleep; (4) compare with human list recall using rnn-free-recall/PEERS; (5) only then try text, with a tiny Titans-style memory.
- *Honest expectation for a beginner:* a good result would be a toy that remembers and forgets images in a human-like *pattern*. It would not be a conversational assistant with human memory.

**Open problems for the report**
1. Long-term retention across many topics in always-updating weights (FwPKM shows the flush).
2. Choosing *what* to forget, rather than only how fast.
3. Mapping network "time" to human time.
4. Avoiding both catastrophic forgetting and loss of plasticity over very long streams.
5. Human signatures measured *jointly* in one learning system.
6. Practical and safety issues: a memory inside weights is hard to inspect, correct or delete, and false information can be absorbed. This is my reasoning, though the "LLM dream" study did find plausible false details stored as fact in a text memory ([arXiv 2611.21648](https://arxiv.org/abs/2611.21648)).

### Gaps
- None of the repositories was executed; old dependencies (notably generative-memory on Python 3.10, TensorFlow/Keras) may need fixing.
- No licence was detected for generative-memory: running it privately to learn is one thing, but ask the author before redistributing modified code.
- TIMA (26 Nov 2026) claims test-time internalised latent memory that carries across episodes and beats Titans by up to 4.47-15.96%, but uses a *bank with retrieval*; only the abstract was read — [arXiv 2611.35707](https://arxiv.org/abs/2611.35707) [PP].
- Coverage of Nov-Dec 2026 work is partial: based on a few searches, not a systematic review.
