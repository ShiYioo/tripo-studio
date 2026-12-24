---
name: tripo-studio
description: Generate, retexture, optimize low-poly meshes, rig, and animate 3D models (GLB) using the user's Tripo Studio subscription credits via OhMyGame Canvas and `omg gen 3d`. Use when the user asks to create or edit 3D assets with Tripo Studio or spend Tripo Studio credits.
---

# Tripo Studio

Use OhMyGame's native generation and tool commands so every generated GLB is saved into the project, registered in `.ohmygame/assets.json`, and placed cleanly onto the Canvas.

## Authentication

- Check connection or balance first if unsure: `omg tripo-studio balance`.
- If not signed in, instruct the user to sign in under **Settings → Plugins → Tripo Studio** or run `omg tripo-studio login`.

## Generate 3D models onto Canvas

- Always prefer `omg gen 3d --model tripo-studio/<model>` so OhMyGame automatically creates/updates the `model-3d` node on the Canvas and records assets:
  - `tripo-studio/v3.5-20261108` — Tripo HD v3.5 (default, high quality)
  - `tripo-studio/P2` — Smart Mesh P2 (game-ready low-poly topology, paid plans)
  - `tripo-studio/P1` — Smart Mesh P1 (clean game mesh)
  - `tripo-studio/v3.1-20260211`, `tripo-studio/v3.0-20250812`, `tripo-studio/v2.5-20250123` — HD legacy versions
- Pass `--images` for single-image or 4-view (`front, left, back, right`) generation.

## Refine & animate existing `.glb` assets

- Retexture: `omg tripo-studio retexture <file.glb> --prompt "..."` (or `--image <ref.png>`)
- Low-poly optimize / remesh: `omg tripo-studio lowpoly <file.glb> --faces 4000 --quad`
- Rig & animate: `omg tripo-studio animate <file.glb> --moves idle walk run`
