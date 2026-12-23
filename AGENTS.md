# Project agent instructions

For any game-development task, load the `router` skill first and follow the skill it points to.

- The game-dev skill collection is installed project-locally at `.dsh/skills/` (82 skills + `router`).
- Source: https://github.com/gamedev-skills/awesome-gamedev-agent-skills (Apache-2.0), downloaded 2026-12-22.
- `AGENTS.md` is the instruction entry point for this project. Do not add game-specific architecture rules here; use the active skill and `docs/immersion-plan.md`.

## This project

- Three.js + Vite + TypeScript browser driving game: 《双星渡：青川行记》.
- Keep the simcade handling and existing gameplay systems unless a change is explicitly requested.
- Use `web-game-playtest` / real browser input for meaningful gameplay verification.
