# Dojo World: notes for Claude

The art direction and the pull-request roadmap are in `docs/ART_DIRECTION.md`. Follow them for every visual change.

## Mandatory QA Gate
Before presenting any PR or visual update to the user, run `node scripts/qa-capture.mjs` and invoke the `visual-realism-critic` sub-agent. Loop through fixes and re-captures until `visual-realism-critic` outputs PASS.

- Cap: at most 2 retries per PR (the first audit plus two fix-and-recapture rounds). If it still says FAIL, present the screenshots and the critic's open points to Paras and let him decide.

- The capture script saves its screenshots and `report.json` to `.qa-renders/` (not committed).
- FPS is only meaningful on a real GPU (on a Mac the script uses ANGLE on Metal). On a machine without a GPU it falls back to software WebGL; say so rather than report that number as the game's frame rate.
- The game's models are compressed with meshopt, which the game already decodes (agreed in `docs/ART_DIRECTION.md`), so treat meshopt as meeting the compression rule.
- After a new hero bake and its meshopt step, run `tools/smooth_armpit_weights.mjs` on `assets/world/models/ninja-armored.glb`, so the tunic does not tear at the armpit when the arm goes over the shoulder.
