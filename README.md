# Tripo Studio for OhMyGame (`tripo-studio`)

Official-parity **Tripo Studio** 3D workbench inside [OhMyGame](https://ohmygame.ai), powered by [Tripo Studio MCP](https://msapi.tripo3d.ai/mcp) over **OAuth 2.1 PKCE** — spend your personal Tripo Studio subscription credits (Basic / Starter / Pro / Advanced / Max) directly in OhMyGame with **no developer API key required**.

## Features (`v0.2.0`)

- **Dedicated Tripo Studio Workspace Panel** (opens right next to Canvas / Game / Chat):
  - **Generate**: Text-to-3D, Single-Image-to-3D, and **4-slot Multi-View 3D** (`Front * / Left / Back / Right`) with drag-and-drop upload, project image picking, one-click **Generate 4 Views**, **Split Image** (for composite 3-view sheets), and **Upscale Image**.
  - **Full Official Quality Controls**: Tripo HD v3.5 (`standard` 2M / `detailed` 5M native faces), Smart Mesh P2 (quads + symmetry), HD v3.1, Smart Mesh P1, HD v3.0/v2.5; Texture 3.5 / Texture 4.0 / Seamless 3D Native; 2K / 4K / 8K; PBR; Delight; Generate Parts.
  - **Edit & Export**: Retexture (text / image / multi-view / style reference / part-scoped), Texture Upscale 4K/8K, standalone PBR, UV Unwrap, Smart Low-Poly P1.0/P2.0 (up to 25k quads + Bake + Smart UV), Remesh, Segment & Complete Parts, and **6-format Export** (`GLB`, `FBX` [Blender/3dsMax/Mixamo], `OBJ`, `USDZ`, `STL`, `3MF`).
  - **Rig & Motion**: Auto-Rig (8 topologies × 6 engine specs with 6-day paid rig reuse), live searchable official Motion Presets (up to 5 clips), and multi-segment **Text-to-Motion** (1–5 segments).
  - **My Studio Cloud Library**: Browse your `studio.tripo3d.ai` cloud models, pull GLBs straight into your OhMyGame project / Canvas, and monitor or cancel active cloud tasks.
- **Native Canvas Integration (`provides: "3d"`)**: Select `Tripo HD v3.5` / `Smart Mesh P2` directly on any Canvas `model-3d` node.
- **Right-Click File Actions**: Image actions (`multiview-images`, `split-image`, `upscale-image`) and 3D model actions (`retexture`, `upscale-texture`, `pbr`, `uv`, `lowpoly`, `remesh`, `segment`, `complete`, `rig`, `animate`, `motion`, `export`).

## Install in OhMyGame

```bash
omg plugin add ShiYioo/tripo-studio --yes
```

Then open the **Tripo Studio** panel in your project (or **Settings → Tripo Studio**) and sign in with your Tripo Studio account.
