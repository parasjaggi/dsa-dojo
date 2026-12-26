# Killer Paras · art direction and roadmap

Agreed with Paras on Dec 27, 2026. Every change to the Dojo World follows this page.

## How we work
- One pull request at a time. After each one, Paras gets preview pictures before he merges.
- Everything is original. The references below set the mood and the feel only: no characters, costumes, logos, signature moves or level designs from any existing game, film or anime.
- Assets come from free sources that allow use in this game without attribution: MPFB / MakeHuman CC0 assets, Poly Haven CC0 textures, and our own Blender work.

## 1. Art direction: ancient Indian and Persian dark fantasy, with high-contrast anime action
- Feel: the sun-baked, tactile realism of historical action-adventure games, mixed with the sharp silhouettes, fluid acrobatics and explosive combat energy of modern action anime.
- World and atmosphere: sandstone stepwells, carved jaali arches, weathered temple ruins, dark fantasy monoliths, multi-tiered rooftop courtyards. Golden-hour dust motes, flickering brazier firelight, deep indigo shadows.
- Rendering and lighting:
  - ACES Filmic tone mapping and an HDRI sky/environment map, so etched steel, worn leather and wet scales reflect real light.
  - Three-point dramatic lighting: a warm amber sun with crisp soft shadows across sandstone reliefs, a cool indigo or moonlit fill, and a strong anime rim light on the hero's hair, coat edges and monster silhouettes.
  - Post-processing: subtle SSAO (contact shadows under boots, pillars, muscles) and selective HDR bloom so runes, sword trails and energy bursts glow without washing out the stone.
- Sculpt-to-bake workflow: sculpt anatomy, scales and carvings at high detail in Blender, bake normal, roughness and ambient occlusion maps onto optimised meshes.
- Budget for 60 fps on Paras's Mac:
  - compressed .glb (meshopt, which the game already decodes; Draco only if asked)
  - 1K to 2K textures
  - under 15k to 20k triangles per character or monster
  - under 5k triangles per modular building piece
  - spring bones, not cloth simulation, for coat tails and hair

## 2. Combat and movement feel
- Agile, low-centre-of-gravity sprint, wall vaults, coat and hair that swing on sharp turns.
- Impact on sword draws and heavy strikes:
  - 2 to 3 frames of hitstop
  - a light radial screen shake and field-of-view punch
  - directional sparks and dust shockwaves
  - a crisp glowing edge and energy slash arc in cool blue, contrasting with the dark sandstone

## 3. Pull request order
1. **MPFB hero model, outfit and retargetable rig:** Killer Paras built on an MPFB body, with layered Indian/Persian warrior attire (textured linen, worn leather bracers, etched steel), coat tails on spring bones, wrap-lit skin, and clean back and hand weapon sockets.
2. **Over-the-shoulder sword draw and energy trail:** the draw and reverse sheathe along the scabbard, layered over idle and run, with a metallic ring sound and a glowing slash and aura trail.
3. **Indian/Persian modular architecture and lighting pass:** carved sandstone arches, jaali screens, weathered pillars, wooden beams, roof tiles and ruined temple bases on shared tileable Poly Haven textures, lit with the full golden-hour sun, cool rim, SSAO and bloom.
4. **Dark fantasy monsters (preview first):** grounded but monstrous anatomy (chiselled muscle, bone ridges, weathered scales and armour), baked to low-poly PBR, shown as a turnaround render in the scene lighting before they replace the current ones.
5. **Foot IK, heavy knockback and impact polish:** boots that plant on temple steps and uneven stone without sliding, hit weight (hitstop, shockwave particles, camera punch, strong knockback), and ragdoll collapse on defeat.
