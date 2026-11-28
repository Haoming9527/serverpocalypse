# serverpocalypse

[GitHub repository](https://github.com/Haoming9527/serverpocalypse)

A single-player tower defense game. Protect your data center from enemy waves, reposition your defenses during the fight, and send counterattacks against the computer-controlled base.

![serverpocalypse](public/serverpocalypse-logo.png)

## Run locally

```sh
npm install
npm run dev
```

Open [localhost:5173](http://localhost:5173). Run `npm run build` to build the static site into `dist/`.

The battlefield uses a tilted 3D view with the same lettered columns and numbered rows. Click or tap a tile to place a tower, and use the map arrows or a voice command to pan. Browsers without WebGL 2 use the 2D battlefield.

## Demo walkthrough

The blue mobile defense starts on the board as **tower #1**. Select **Talk to
live agent** in Voice controls, then say **Move tower 1 right** or **Move
tower 1 to H8**. The first tower you build is **#2**. Built towers keep their
numbers until sold or destroyed.
If you leave something out, the agent asks a short question. Answer directly
without repeating the original request. The panel displays the spoken reply.

The live agent uses Inworld Realtime with Inworld speech recognition and
synthesis and a routed GPT-4o mini model. Set the server-only
`INWORLD_API_KEY` in `.env.local` for Vite or in the Vercel project environment.
Use localhost or HTTPS. Restrict access to deployments with a live key because
visitors can start billable sessions.
Basic voice, typed commands, and on-screen controls are available without live voice.

1. Select **Play demo** to open the battlefield.
2. Open **Voice controls**, turn on the microphone, and allow browser access. You can also enter the same commands in the text field.
3. Say **Move tower 1 right** into the live mic or run it from the text field. The starting tower moves from F8 to G8.
4. Say **Build a Laser at D7** to build with the live agent. You can also type the command or use the shop. The Laser becomes **#2**. Try **Move tower 2 to E7**. Built towers keep their upgrades and move to empty buildable tiles.
5. Say **Start round** or select **Start wave**. Your towers fire automatically when enemies enter their range.

You can also choose a tower in the shop and click an empty grid tile to build. Click a placed tower to select it, then use the arrow keys, on-screen direction buttons, or a highlighted adjacent tile to move it.

## Voice and typed commands

| Say or type | What happens |
| --- | --- |
| `Move tower 1 right` | Move the blue starting tower one cell. |
| `Move tower 1 to H8` | Move the blue starting tower to H8. |
| `Move tower 2 to E7` | Move built tower #2 to E7. |
| `Build laser at D7` | Build and select a Laser. You can also build Frost or Lightning. |
| `Select tower at D7` | Select your tower at that coordinate. |
| `Move tower right` | Move the selected tower one cell. You can also say left, up, or down. |
| `Move tower to E9` | Move the selected tower to that tile. |
| `Upgrade E9` | Upgrade the tower at E9. |
| `Move mecha to H5` | Move your mobile defense unit. |
| `Scroll right` | Pan the view. You can also say left. |
| `Show my base` | Jump to your data center at the left edge. |
| `Show the enemy base` | Jump to the rival data center at the right edge. |
| `Deploy grunt pack` | Send an attack against the computer-controlled base. |
| `Start wave` | Begin the next wave after preparing your defenses. |
| `Pause` / `Resume` | Pause or resume play. |

Basic voice commands use browser speech recognition where available.

The live agent also handles **Start round**, **Pause**, **Resume**, **Set speed
to 2×**, **Upgrade tower 2**, **Remove tower 2**, **Send a Grunt Pack**, and
questions about gold, energy, or core health. To restart, say **Restart the run**
and then **Confirm restart** when prompted.

## How to win

Keep your base standing through 15 waves or destroy the opposing base with counterattacks. Gold pays for towers and upgrades, while attack energy pays for counterattacks. Enemies that reach your base reduce its health.

## License

MIT
