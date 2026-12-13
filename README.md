# 8 GB laptop LLM leaderboard

Open-weight models measured on one ordinary gaming laptop (RTX 4060, 8 GB VRAM, 32 GB RAM) by the TeckyTalkAI YouTube channel.
Every score is computed by code, not by an AI judge: the raw replies of every run are in `results/`, so you can check each verdict or rerun it.

Hardware: 13th Gen Intel(R) Core(TM) i9-13900H, NVIDIA GeForce RTX 4060 Laptop GPU, 8188 MiB, 32 GB RAM, llama.cpp 1.1.1-dev

| # | Model | Quant | Where | Score | Code | Summary | Tools | Gen tok/s (0 / 4k / 32k ctx) | Gen tok/s in tasks | VRAM peak | Settings | Date | Video |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | Qwen4-35B-A3B | UD-IQ4_XS | local | 100 | 17/17 | 5/5 | 3/3 | 27.8 / 29.9 / 29.2 | 30.2 | 6183 MiB | `auto fit (llama-server); speed: llama-bench -ncmoe 99` | 2026-12-07 | [watch](https://youtu.be/367tuWuOJlw) |
| 2 | Qwen4-35B-A3B (cpu-moe + MTP) | UD-IQ4_XS | local | 100 | 17/17 | 5/5 | 3/3 | - / - / - | 18 | 5545 MiB | `--cpu-moe --moe-cache-mib 2048 --spec-type draft-mtp --spec-draft-n-max 2` | 2026-12-07 | [watch](https://youtu.be/367tuWuOJlw) |
| 3 | openai/gpt-6-luna |  | api (OpenRouter) | 100 | 17/17 | 5/5 | 3/3 | - / - / - | - | - | `temperature 0` | 2026-12-07 |  |

## Hardware
- Intel Core i9-13900H
- NVIDIA RTX 4060 Laptop GPU, 8 GB VRAM
- 32 GB RAM
- Windows 11
- llama.cpp (build written in each result)

## What is measured (suite 2026-12-07.1)

| Part | How | Scored by |
|---|---|---|
| Speed | `llama-bench`, prompt 512 + generation 128 tokens, at context depth 0, 4k and 32k, 2 repetitions | tokens/s as printed by llama-bench |
| Memory | Peak VRAM (nvidia-smi, minus what was in use before) and peak RAM of the llama process | sampled every 2 s |
| Code | 3 JavaScript functions (slugify, parseDuration, mergeIntervals), 17 unit tests in total | tests run in an isolated Node sandbox |
| Summary | 70-word summary of a fixed invented passage | 5 facts checked with patterns; over 70 words = 0 |
| Tools | 3 cases: right tool + valid JSON arguments, and no tool when none is needed | exact checks |

- **Settings for the tasks:** `llama-server`, temperature 0, seed 1, the same token budget for every task. A model that reasons spends part of that budget thinking.
- **Score:** 0-100, equal weight for code, summary and tools.
- **Reference:** an API model can be run on the same tasks for reference.
- **Models that do not fit in 8 GB:** listed as "does not fit", never with estimated numbers.

## Rerun it
Needs Node 22+ and a llama.cpp build (`llama-server`, `llama-bench`).
```
node bench/run.mjs --model <file.gguf> --name "<model>" --quant <quant> --llama <llama.cpp folder> --out <results folder> \
  --bench "-ncmoe 99" --server "--cpu-moe" [--no-think]
```

Suite 2026-12-07.1. 3 runs published. Results of different suite versions are never compared.
