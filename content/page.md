---
title: On-Policy Distillation for Robot-Use Agents
authors: Eric Ge*, Eddy Kang*, Sophie Zeng*, Jennie Pan*
affiliation: Harvard University
equal_contribution: Equal contribution
paper: https://eddykang.com/images/robot-distillation.pdf
code: https://github.com/ericjkge/robot-distillation
figure: static/images/pipeline.png
figure_alt: Our distillation pipeline: supervised fine-tuning, on-policy distillation, and the thinking cap
figure_caption: We distill a 27B robot-use agent into a 9B student with supervised fine-tuning and on-policy distillation, then bound looping at inference with a thinking cap.
---

# Abstract

Robot-use agents reason in text before taking each action, which can make them slow. We distill a 27B robot-use agent recently released by [Tang et al., 2026](https://arxiv.org/abs/2611.18562) into a Qwen3.5-9B student via supervised fine-tuning (SFT) and on-policy distillation (OPD), in which the teacher scores every token of the student's own simulated rollouts. On 400 matched LIBERO episodes, OPD raises success from 53.50% to 58.75%. The students decode about 1.6× as fast as the teacher on H200s, but repeated reasoning makes their average episode slower. A 16,384-token cap per reasoning round raises the distilled student's success to 61.50% and cuts its mean time from 12.6 to 9.9 minutes per episode, below the teacher's 10.6.

# Method

## Teacher/student setup

The teacher is [PEAR](https://arxiv.org/abs/2611.18562)'s Qwen3.8-27B, trained with reinforcement learning in simulation to reason before outputting end-effector coordinates. Each student starts from Qwen3.5-9B with the teacher's chat template. An episode alternates rounds of observation (camera images and robot state), reasoning, and action.

## Our distillation pipeline

**1. Supervised fine-tuning.** The student learns the teacher's format and reasoning from 819 successful teacher episodes (up to 25 per LIBERO task), with a token-level negative log-likelihood loss. **Compressed SFT** instead trains on episodes where the teacher samples two responses each round and keeps the first to finish with a usable action, which favors shorter reasoning.

**2. On-policy distillation.** SFT only sees states the teacher visits, so the student's mistakes compound in closed loop. OPD trains on the student's own episodes: the student acts in LIBERO, the frozen teacher scores every generated token in one forward pass, and the student takes a clipped policy-gradient step on the per-token advantage

$$
A_t = \log \pi_{\text{teacher}}(x_t \mid x_{<t}) - \log \pi_\theta(x_t \mid x_{<t}),
$$

whose expectation is the negative reverse KL to the teacher. No task reward is used. We run 100 updates of 32 episodes from the SFT checkpoint.

**3. Thinking cap.** Distilled students sometimes loop, repeating the same reasoning until the episode's token budget runs out. At inference, without retraining, we close any round's reasoning after 16,384 tokens with a fixed sentence and `</think>`, and the model writes its action.

# Episodes

# Results

## Accuracy

Success (%) on 400 LIBERO episodes (every fifth initial state) and mean time per episode on a separate 80-episode timing set on H200s. Speedup is the teacher's time divided by the model's.

| Model | Spatial | Object | Goal | Long | Mean | Time (min) | Speedup |
|---|---|---|---|---|---|---|---|
| Teacher 27B, xhigh | 86 | 96 | 59 | 51 | 73.00 | 10.6 | 1.00 |
| Teacher 27B, low | 28 | 32 | 16 | 5 | 20.25 | – | – |
| SFT | 72 | 76 | 41 | 25 | 53.50 | 10.9 | 0.98 |
| Compressed SFT | 70 | 82 | 44 | 33 | 57.25 | 12.2 | 0.87 |
| SFT + OPD | 79 | 87 | 46 | 23 | 58.75 | 12.6 | 0.84 |
| SFT + OPD + thinking cap | 81 | 89 | 50 | 26 | **61.50** | **9.9** | **1.07** |

OPD raises success over SFT by 5.25 points (54 episodes solved only by OPD vs. 33 only by SFT, exact McNemar $p = 0.031$). The thinking cap adds 2.75 more.

## Speed

Students decode 1.6× as fast as the teacher (148 vs. 92 tokens/s) and finish successful episodes 1.3–1.6× faster, but more of their episodes loop until the token budget (9 of 80 for the teacher, 21 for SFT, 30 for OPD). With the cap, OPD is the only student faster per episode than the teacher.

## Generalization

On 480 LIBERO-Pro episodes with perturbed tasks, OPD reaches 48.54% vs. 44.79% for SFT and 61.67% for the teacher ($p = 0.10$, not significant).

## Limitations

320 of the 400 LIBERO episodes use initial states in OPD's training pool, and variation across training seeds is unmeasured.

# BibTeX

```
@misc{ge2026robotdistillation,
  title  = {On-Policy Distillation for Robot-Use Agents},
  author = {Ge, Eric and Kang, Eddy and Zeng, Sophie and Pan, Jennie},
  year   = {2026},
  note   = {COMPSCI 2420 final project, Harvard University}
}
```
