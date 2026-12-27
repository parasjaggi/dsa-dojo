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

## 4. Exact standards for PRs 2 to 5 (agreed with Paras, Dec 27)
The anime and game names here describe the mood and the feel only; every design, effect and sound is our own.

### PR 2 · over-the-shoulder sword draw and energy trail
- **Anime keyframe rhythm, never linear:** a quick reach and grab over the right shoulder, a tiny 2-frame tension hold as the hilt clicks free, then an explosive, snappy pull arc.
- **Luminous ribbon trail and sparks:** a smooth, velocity-based ribbon trail along the blade edge, deep cobalt-blue core with a bright white-cyan edge (matching his hair streak), driving selective HDR bloom; a burst of fine blue embers as the blade clears the scabbard.
- **Metallic foley and sheathe:** a crisp steel-ring scrape on the draw, and an audible clack as the guard locks back into the scabbard when combat ends.

### PR 3 · ancient Indian and Persian sandstone world
- **Architecture:** weathered red-and-gold sandstone inspired by stepwells, temples and Persian courtyards: carved jaali lattice windows, scalloped horseshoe arches, stepped stone plinths, mossy mortar cracks, crimson and indigo fabric banners swaying in the wind, flickering brass braziers. These replace the wood and stone huts.
- **Golden-hour atmosphere:** a low, warm amber sun with long crisp shadows, cool indigo shadow fill, SSAO contact shadows where walls and pillars meet the ground, golden dust motes in sunbeams, subtle heat haze and distance fog.

### PR 4 · dark-fantasy anime monsters (preview first)
- **Grounded anatomy, menacing silhouette:** realistic muscle fibres, weathered bone plates, scarred hide and scales, glowing weak-point veins and eyes (cursed-spirit menace meets desert sand-wraith).
- **Rim-lit presence:** every monster catches a strong rim light on shoulders, horns or claws so it reads instantly against dark ruins.
- Paras sees a Blender render and an in-scene preview before they replace the current monsters.

### PR 5 · foot IK and combat impact weight
- **Grounded foot IK and lean:** boots plant on slopes, stairs and uneven temple stones with zero foot sliding; the torso leans subtly into sharp turns and sprints.
- **Heavy impact on every sword hit:** a 3-frame hitstop at contact, a radial shockwave ring with a dust and spark burst, a subtle camera punch and shake, knockback in proportion to the strike's weight, and a heavy collapse or ragdoll when a monster is defeated.

## 5. QA gate limit
The visual-realism-critic loop runs at most 2 retries per PR (the first audit plus two fix-and-recapture rounds). After that, Paras gets the screenshots and the critic's open points and decides.
