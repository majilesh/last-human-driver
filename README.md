# LAST HUMAN DRIVER

**San Francisco, 2036.** Every vehicle on the road is a whisper-quiet autonomous pod gliding through traffic-light-free intersections at 2× speed while passengers nap on lounger beds inside.

You are the **last stubborn human driver** in a rattling 2004 teal/primer-grey hatchback with a crate of warm sourdough strapped to the roof and a bumper sticker reading `"MY OTHER CAR IS A HORSE"`. Complete 3 iconic hilly SF deliveries (**Ferry Building → Lombard Hill Crest → Dogpatch YC Warehouse**) before your Legacy Human Driving Permit expires.

## Highlights
- **100% Procedural & Self-Contained:** Zero external 3D models, textures, or MP3s — all geometry, CanvasTextures, shaders, and Web Audio sound effects/music are generated procedurally.
- **Golden-Hour San Francisco:** Real rolling SF hills with airtime crests, pastel Victorian rowhouses (`InstancedMesh`), Ferry Building clock tower, Lombard floral terraces, Dogpatch YC Warehouse, Salesforce-style skyline, Golden Gate Bridge silhouette, and animated SF Bay water.
- **Real-Time AV Fleet AI & "Lidar Panic":** 48 autonomous pods & robo-buses coordinate through intersections without stopping for each other — until you swerve near them or smash `H` to **HONK**, triggering flashing red lidar cones, polite ripple-braking chains, deadpan rooftop LED ticker messages (`"LEGACY HUMAN DETECTED"`, `"PASSENGER WOKE UP :("`, `"PLEASE USE WAYMO"`), and a hovering **DMV Compliance Drone**.
- **Procedural Web Audio Engine:** Sputtering 4-cylinder engine, tire screech, landing thuds, obnoxious dual-tone 2004 car horn, AV hum/chimes, and an upbeat sunny lo-fi synth-funk groove that intensifies on the final checkpoint.

## Controls
| Key | Action |
|---|---|
| `W A S D` / `↑ ↓ ← →` | Drive & Steer |
| `SPACE` | Handbrake Drift (skidmarks & sparks) |
| `SHIFT` | Sketchy Redline Boost |
| `H` | Obnoxious 2004 Horn (triggers Lidar Panic!) |
| `C` | Toggle Camera (Chase / Hood / Cinematic Orbit) |
| `M` | Mute / Unmute Audio |
| `R` | Instant Restart |

## Run Locally
```bash
npm install && npm run dev
```

## Build for Production (Vercel / Netlify / Astra Games)
```bash
npm run build
```
The static, self-contained bundle is emitted to `dist/` with relative asset paths (`base: './'`), ready for instant static hosting or upload to Astra Games.
