# Local tooling inventory

Everything lives outside the repo. This file records what is installed, where,
and what is deliberately not used, so a future session does not re-litigate it.

Repos: `D:\game-dev-tools\` (cloned with `--depth 1`; LFS blobs skipped where
they hold multi-GB model weights).
Runtime caches: `E:\dev\cache\` (npm, pip), `E:\dev\runtimes\` (uv, python).

## Active

| Tool | Location | Use |
|---|---|---|
| threejs-game-skills (10 skills) | `~/.config/opencode/skills/threejs-*` | Three.js craft: graphics, VFX, UI, audio, QA, profiling |
| awesome-gamedev-agent-skills (12 skills) | `~/.config/opencode/skills/` | router, scene setup, materials, GLTF, game feel, cameras, perf, procgen, shaders, level design, saves, audio |
| Claude-Code-Game-Studios (12 agents) | `~/.config/opencode/agents/` | game designer, gameplay programmer, systems designer, technical artist, art director, level designer, world builder, performance analyst, QA lead, sound designer, prototyper, producer |

Agents were converted from Claude Code frontmatter: `maxTurns` → `steps`,
`tools`/`disallowedTools` → OpenCode `permissions`, `model: inherit` dropped.

## Cloned but not wired up

| Repo | Reason |
|---|---|
| godot-mcp, godot-ai | Godot is not installed on this machine |
| Unity-MCP | Unity is not installed |
| mcp-for-blender | Blender is not installed (and Blender 4.x needs OpenGL 4.3; this GPU reports 4.0) |
| UnrealClaude | UE 5.x is not installed, and this hardware cannot run the editor |
| ACE-Step-1.5 | CPU-only machine; generation is minutes-to-hours per track. No weights downloaded |
| motionbricks | Requires an NVIDIA GPU + TensorRT |
| opengame | Targets Unity/Unreal; dependencies installed, unrelated to a browser game |

## No MCP servers registered

No supported game engine is installed, so no MCP server was added to
`~/.config/opencode/opencode.json`. When an engine is installed, register it
with `opencode mcp add` rather than hand-editing config.
