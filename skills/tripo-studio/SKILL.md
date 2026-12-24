---
name: tripo-studio
description: Autonomous AI 3D production workflow using Tripo Studio subscription credits (OAuth, no API key) — inspect & split/multiview images, generate high-detail 3D models, chain refinements (Texture 4.0, 4K/8K upscale, PBR, Smart Low-Poly P2, segment/complete, rig, preset & text-to-motion), and place the finished GLB onto OhMyGame's Canvas.
---

# Tripo Studio — Autonomous Agent 3D Workflow

When the user asks you to create, refine, rig, animate, or place a 3D model using Tripo Studio, drive the complete pipeline end-to-end instead of stopping after a raw draft.

## 0. Verify sign-in first
- Run `omg tripo-studio status` (or `omg tripo-studio balance`).
- If not signed in, ask the user to sign in via the **Tripo Studio** panel (or **Settings → Tripo Studio** / `omg tripo-studio login`).

## 1. Inspect the reference image before generating (CRITICAL)
- **Composite turnaround / 3-view sheet** (one image showing front + side + back side-by-side):
  - **NEVER** pass a composite sheet directly to single-image 3D — Tripo will reconstruct all 3 figures standing side-by-side!
  - First run `omg tripo-studio split-image <sheet.png>`, inspect the saved crops, and pass each separate view via `--front <front.png> --left <left.png> --back <back.png>` (optional `--right <right.png>`).
  - If the sheet's poses are inconsistent across views (e.g. raised arm in front view, arms down in side/back), use only the clean cropped front view (or regenerate consistent 4 views with `multiview-images`).
- **Single front reference picture** (when strong back/side consistency is desired):
  - Optionally run `omg tripo-studio multiview-images <front.png>` to generate consistent `front / left / back / right` views, then feed them into multi-view 3D.
- **Low-res reference picture**: run `omg tripo-studio upscale-image <ref.png>` first.

## 2. Generate the base 3D model (native official high-poly quality)
- Run `omg tripo-studio 3d` (or `omg gen 3d --model tripo-studio/<model>`):
  - **High detail hero/character**: `--model v3.5-20261108 --geometry-quality detailed --texture-mode traditional --texture-resolution 4K --pbr` (omit `--faces` so Tripo Studio uses its official native high-poly default up to 5M faces!).
  - **Clean quad game asset directly**: `--model Nexus-v2.0-20260801 --quad --symmetry --texture-resolution 4K --pbr`.
  - Add `--delight` for evenly-lit game assets without baked shadows.
- Note the **`(modelId: <uuid>)`** printed in the output!

## 3. Chain refinements with `--model-id` (zero re-upload)
Pass `--model-id <uuid>` from the previous step into any follow-up refinement instead of re-uploading the local `.glb`:
- **Retexture**: `omg tripo-studio retexture --model-id <uuid> --prompt "..." --texture-mode traditional --texture-resolution 4K --pbr --delight`
- **Upscale texture**: `omg tripo-studio upscale-texture --model-id <uuid> --texture-resolution 4K|8K`
- **Standalone PBR / UV**: `omg tripo-studio pbr --model-id <uuid>`, `omg tripo-studio uv --model-id <uuid>`
- **Game-ready low-poly (bake high-poly details)**: `omg tripo-studio lowpoly --model-id <uuid> --model P2.0 --faces 6000 --quad --bake --smart-uv`
- **Parts**: `omg tripo-studio segment --model-id <uuid> --granularity balanced` → inspect returned `partNames` → `omg tripo-studio complete --model-id <uuid>` or targeted `retexture --part-names ...`
- **Rig & Animate**:
  - Presets: `omg tripo-studio presets --topology biped`, then `omg tripo-studio animate --model-id <uuid> --topology biped --spec tripo --moves idle walk run`
  - Custom text animation: `omg tripo-studio motion --model-id <uuid> --prompt "Wave happily then spin" --duration-seconds 4`
- **Multi-format export**: `omg tripo-studio export --model-id <uuid> --format fbx --fbx-preset blender --texture-size 4096`

## 4. Place the finished model onto the Canvas
After the final `.glb` is saved into `.ohmygame/media/plugins/tripo-studio/...`, add it to the project's Canvas automatically with `omg canvas edit` (adding an `asset` node with `path` set to the saved `.glb`), so the user immediately sees the finished interactive 3D result on the Canvas.
