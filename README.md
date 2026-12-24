# Tripo Studio for OhMyGame

An [OhMyGame](https://ohmygame.ai) plugin that connects Canvas **3D Model** nodes, `omg gen 3d`, and 3D file actions directly to **Tripo Studio MCP** (`https://msapi.tripo3d.ai/mcp`) via **OAuth 2.1 PKCE** — so you can spend your **Tripo Studio subscription credits** (Basic, Starter, Pro, Advanced, Max) without buying separate developer API credits.

## Features

- **Native Canvas `model-3d` integration (`provides: "3d"`)**: Select `Tripo HD v3.5`, `Tripo Smart Mesh P2`, `Tripo Smart Mesh P1`, `Tripo HD v3.1`, `v3.0`, or `v2.5` directly inside any Canvas 3D node or via `omg gen 3d`. Supports text-to-3D, single-image-to-3D, and 4-view (`front, left, back, right`) generation.
- **3D file actions (`tool: { media: ["3d"] }`)**: Right-click any `.glb` node on Canvas or open the 3D viewer toolbar to **Retexture**, **Smart Low-Poly**, or **Rig & Animate** using your Studio credits.
- **Zero API Key setup**: Uses RFC 9728 / RFC 8414 OAuth discovery + RFC 7591 Dynamic Client Registration + PKCE S256 with automatic `refresh_token` renewal. Tokens stay owner-only (`0600`) in `<OMG_HOME>/plugin-data/tripo-studio/auth.json`.
- **Credit-safe execution**: Persists 24-hour idempotency task receipts (`pending-tasks/`) so retries resume in-flight jobs instead of double-charging, and caches paid rigs for 6 days (`rigs/`) when re-animating characters.
- **Schema-adaptive MCP client**: Discovers live tool schemas from `tools/list` (supporting JSON and SSE Streamable HTTP responses), adapts arguments dynamically, and verifies downloaded GLB headers.

## Install

```bash
omg plugin add ShiYioo/tripo-studio --yes
```

## Sign in

- **Web / Desktop UI**: Open **Settings → Plugins → Tripo Studio**, click **Sign in with Tripo Studio**, copy and open the sign-in link in your browser, and approve access.
- **CLI**:
  ```bash
  omg tripo-studio login
  ```

## Usage

```bash
# Check Studio credit balance
omg tripo-studio balance

# Generate onto Canvas using Tripo Studio subscription credits
omg gen 3d "a cartoon wooden treasure chest with brass trim" --model tripo-studio/v3.5-20261108

# Optimize a GLB into a game-ready low-poly mesh
omg tripo-studio lowpoly assets/chest.glb --faces 4000 --quad

# Retexture a GLB
omg tripo-studio retexture assets/chest.glb --prompt "weathered pirate gold and dark oak" --pbr

# Rig & animate a character GLB
omg tripo-studio animate assets/hero.glb --moves idle walk run
```

## Development & Tests

```bash
# Run full mock OAuth 2.1 + Streamable HTTP MCP + upload/download test suite
node --test

# Validate plugin manifest, examples, and bundle size against OhMyGame
omg plugin check .
```

## License

MIT
