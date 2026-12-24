---
name: tripo-studio
description: Full official-parity Tripo Studio 3D workbench inside OhMyGame — HD v3.5 / Smart Mesh P2 generation, 4-view turnaround, image split, Texture 4.0 / PBR / Delight / 4K-8K upscale, Smart Low-Poly P1/P2, Remesh, Segment & Complete parts, UV unwrap, Auto-Rig, official Motion Presets, Text-to-Motion, cloud library sync, and 6-format export via OAuth subscription credits.
---

# Tripo Studio

Use OhMyGame's native Tripo Studio commands or open the **Tripo Studio** right-side workspace panel so every generated or refined asset is saved into the project and ready for Canvas.

## Authentication

- Check status/session: `omg tripo-studio balance` or `omg tripo-studio status`.
- If not signed in, open the **Tripo Studio** panel (or **Settings → Tripo Studio**) or run `omg tripo-studio login`.

## Image preprocessing (official Studio multi-view workflow)

- Turn 1 picture into 4 consistent views (`front`, `left`, `back`, `right`): `omg tripo-studio multiview-images <image.png>`
- Split a composite 3-view sheet or multi-subject image into separate files: `omg tripo-studio split-image <sheet.png>`
- Upscale a reference picture: `omg tripo-studio upscale-image <image.png>`

## Generate 3D models onto Canvas

- Always prefer `omg gen 3d --model tripo-studio/<model>` (or `omg tripo-studio 3d`):
  - `tripo-studio/v3.5-20261108` — Tripo HD v3.5 (native 2M faces, or 5M with `--geometry-quality detailed`)
  - `tripo-studio/Nexus-v2.0-20260801` (alias `P2`) — Smart Mesh P2 (quad topology + `--symmetry`)
  - `tripo-studio/v3.1-20260211` — Tripo HD v3.1 (HD detailed + quads)
  - `tripo-studio/Nexus-v1.0-20260214` (alias `P1`) — Smart Mesh P1 (fast low-poly)
- Omit `--faces` to use Tripo Studio's official native high-poly default.
- For multi-view, pass separate view images (`--front f.png --left l.png --back b.png --right r.png` or `--images f.png l.png b.png r.png`). Never pass a combined 3-view sheet as a single image — run `split-image` first!
- Quality flags: `--geometry-quality detailed`, `--texture-mode traditional|native`, `--texture-resolution 2K|4K|8K`, `--pbr`, `--delight`, `--generate-parts --segmentation-granularity balanced`.

## Refine, topology, parts, animation & export

- Retexture: `omg tripo-studio retexture <file.glb> --prompt "..." --texture-mode traditional --texture-resolution 4K --pbr --delight`
- Upscale textures: `omg tripo-studio upscale-texture <file.glb> --texture-resolution 4K|8K`
- Standalone PBR / UV unwrap: `omg tripo-studio pbr <file.glb>`, `omg tripo-studio uv <file.glb>`
- Smart Low-Poly P1/P2: `omg tripo-studio lowpoly <file.glb> --version P2.0 --faces 8000 --quad --bake --smart-uv`
- Remesh (untextured): `omg tripo-studio remesh <file.glb> --faces 10000 --quad`
- Segment & complete parts: `omg tripo-studio segment <file.glb> --granularity balanced`, then `omg tripo-studio complete --model-id <uuid>`
- Rig / preset animations / Text-to-Motion:
  - `omg tripo-studio rig <file.glb> --topology biped --spec unity`
  - `omg tripo-studio presets --topology biped`
  - `omg tripo-studio animate <file.glb> --moves idle walk run`
  - `omg tripo-studio motion <file.glb> --prompt "Jump and wave happily" --duration-seconds 4`
- Cloud library & 6-format export: `omg tripo-studio assets`, `omg tripo-studio export --model-id <uuid> --format fbx --fbx-preset blender --texture-size 4096`
