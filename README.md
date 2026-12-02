# serverpocalypse

![OpenAI Track Winner — Best use of ChatGPT Site](https://img.shields.io/badge/OpenAI%20Track%20Winner-Best%20use%20of%20ChatGPT%20Site-1B6B4A)

Defend your data center in a single-player tower defense game where you can reposition towers mid-wave and command the battlefield by voice. Survive 15 waves or win early by destroying the rival base with counterattacks.

<img src="public/serverpocalypse-logo.png" alt="serverpocalypse logo" width="160">

[Try the demo locally](#run-locally) · [Demo walkthrough](#demo-walkthrough) · [Command reference](#voice-and-typed-commands)

## Play by voice

Say “Build a Laser at D7,” then “Move tower 2 to E7” to reposition it without losing its upgrades. The GPT-Live-1.1 agent can also start waves, deploy reinforcements against the rival base, and report your gold, energy, or core health. If a command needs more detail, the agent asks a follow-up and applies your answer to the same command.

## Run locally

```sh
npm install
npm run dev
```

Open [localhost:5173](http://localhost:5173). Run `npm run build` to build the static site into `dist/`.

The battlefield uses a tilted 3D view with lettered columns and numbered rows. Browsers without WebGL 2 use the 2D battlefield.

### Enable the live agent

Set `OPENAI_API_KEY` in `.env.local` for Vite or in the Vercel project environment. Existing `VITE_OPENAI_API_KEY` settings also work as a server-only fallback. Use localhost or HTTPS. Restrict access to deployments with a live key because visitors can start billable sessions. Basic voice, typed commands, and on-screen controls are available without live voice.

## Demo walkthrough

The blue mobile defense starts on the board as **tower #1**. The first tower you build is **#2**. Built towers keep their numbers until sold or destroyed. The Voice controls panel displays the agent’s spoken replies.

1. Select **Play demo** to open the battlefield.
2. Open **Voice controls**, select **Talk to live agent**, and allow microphone access. You can also enter the same commands in the text field.
3. Say **Move tower 1 right** into the live mic or run it from the text field. The starting tower moves from F8 to G8.
4. Say **Build a Laser at D7** to build with the live agent. You can also type the command or use the shop. The Laser becomes **#2**. Try **Move tower 2 to E7**. Built towers keep their upgrades and move to empty buildable tiles.
5. Say **Start round** or select **Start wave**. Your towers fire automatically when enemies enter their range.

You can also choose a tower in the shop and click or tap an empty grid tile to build. Click a placed tower to select it, then use the arrow keys, on-screen direction buttons, or a highlighted adjacent tile to move it. Use the map arrows or a voice command to pan across the battlefield.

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

Spend gold on towers and upgrades to stop enemies before they reach your base. Use attack energy to send packs against the rival base while your towers handle incoming waves.

## License

MIT
