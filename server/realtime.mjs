
const tools = [
  { type: 'function', name: 'end_live_voice', description: 'Immediately end the current live voice session and turn off the microphone when the player says “stop speaking” or asks to end live voice.', parameters: { type: 'object', properties: {}, additionalProperties: false } },
  { type: 'function', name: 'start_wave', description: 'Immediately start the next enemy wave when the player says “start wave”, “start round”, or otherwise asks to begin the next wave. The player’s request is enough. The game checks whether a wave can start.', parameters: { type: 'object', properties: {}, additionalProperties: false } },
  { type: 'function', name: 'list_towers', description: 'Get the current player tower numbers and positions and the selected tower number.', parameters: { type: 'object', properties: {}, additionalProperties: false } },
  { type: 'function', name: 'get_game_status', description: 'Read the current wave, phase, resources, speed, core health, selected build type, and available counterattack packages.', parameters: { type: 'object', properties: {}, additionalProperties: false } },
  { type: 'function', name: 'control_match', description: 'Enter the demo from the title screen, pause or resume, set game speed, or request a restart.', parameters: {
    type: 'object', properties: {
      action: { type: 'string', enum: ['play', 'pause', 'resume', 'speed', 'restart'] },
      speed: { type: 'integer', enum: [1, 2, 3], description: 'Required for the speed action only.' },
    }, required: ['action'], additionalProperties: false,
  } },
  { type: 'function', name: 'manage_tower', description: 'Select or upgrade a built player tower, choose a tower type to place later, or clear the selection.', parameters: {
    type: 'object', properties: {
      action: { type: 'string', enum: ['select', 'upgrade', 'prepare_build', 'clear'] },
      number: { type: 'integer', minimum: 2 },
      tile: { type: 'string', description: 'Alternative to tower number, e.g. D7.' },
      tower_type: { type: 'string', enum: ['laser', 'frost', 'lightning'], description: 'The tower type to choose for prepare_build.' },
    }, required: ['action'], additionalProperties: false,
  } },
  { type: 'function', name: 'remove_tower', description: 'Remove one explicitly identified built player tower, free its tile, and refund the normal sale value.', parameters: {
    type: 'object', properties: {
      number: { type: 'integer', minimum: 1, description: 'The exact tower number the player gave. Tower 1 is permanent and the game will reject it.' },
      tile: { type: 'string', description: 'The exact tile the player gave, such as D7. Use either tile or number.' },
    }, additionalProperties: false,
  } },
  { type: 'function', name: 'deploy_counterattack', description: 'Spend energy to send the named counterattack against the rival core.', parameters: {
    type: 'object', properties: {
      package_id: { type: 'string', enum: ['grunt_pack', 'speeder_rush', 'tank_push', 'swarm_burst', 'boss_signal'] },
    }, required: ['package_id'], additionalProperties: false,
  } },
  { type: 'function', name: 'build_tower', description: 'Build one explicitly requested tower on a specific grid tile if the player has enough gold and can build there.', parameters: {
    type: 'object', properties: {
      tower_type: { type: 'string', enum: ['laser', 'frost', 'lightning'] },
      tile: { type: 'string', description: 'Build tile with a column letter and row number, such as D7.' },
    }, required: ['tower_type', 'tile'], additionalProperties: false,
  } },
  { type: 'function', name: 'move_tower', description: 'Move one explicitly identified player tower one tile in a direction or to a grid coordinate.', parameters: {
    type: 'object', properties: {
      number: { type: 'integer', minimum: 1 },
      destination: { type: 'string', description: 'up, down, left, right, or a coordinate such as E9' },
    }, required: ['number', 'destination'], additionalProperties: false,
  } },
  {
    type: 'function',
    name: 'scroll_map',
    description: 'Pan the battlefield camera without moving a unit. Use start for the player base and end for the enemy base.',
    parameters: {
      type: 'object',
      properties: {
        direction: { type: 'string', enum: ['left', 'right', 'start', 'end'] },
        steps: { type: 'integer', minimum: 1, maximum: 5, description: 'For left or right only. One step is eight columns. Default: 1.' },
      },
      required: ['direction'],
      additionalProperties: false,
    },
  },
];

export function realtimeKey(env) {
  return env.OPENAI_API_KEY?.trim() || env.VITE_OPENAI_API_KEY?.trim();
}

export async function realtimeHandler(req, res, key) {
  if (req.method !== 'POST') { res.writeHead(405).end(); return; }
  if (req.headers['sec-fetch-site'] === 'cross-site') { res.writeHead(403).end(); return; }
  if (!key) { res.writeHead(503).end('Live voice needs OPENAI_API_KEY on the server.'); return; }
  try {
    let sdp = typeof req.body === 'string' ? req.body : '';
    if (!req.body) {
      for await (const chunk of req) {
        sdp += chunk;
        if (sdp.length > 65536) { res.writeHead(413).end(); return; }
      }
    }
    if (sdp.length > 65536 || !sdp.startsWith('v=0')) { res.writeHead(400).end('Invalid audio connection offer.'); return; }
    const session = {
      model: 'gpt-live-1.1',
      audio: { output: { voice: 'marin' } },
      store: false,
      instructions: [
        'You are the live voice for serverpocalypse, a single-player tower defense game. Speak briefly in English and ignore background conversations.',
        'Delegate every clear gameplay request or live game status question. For example, delegate “Play demo”, “Start wave”, “Scroll right”, “Build a Laser at D7”, and “Move tower one to V seven”. Do not report success until the game returns a result.',
        'If the player says “Stop speaking” or asks to end live voice, delegate immediately and stay quiet. Leaving voice and pausing the game are distinct player commands.',
        'Ask one concise question if intent, tower or tile is unclear. A letter and number like “V seven” is a complete tile. When the player clarifies a game request, delegate it with that context.',
        'If the player speaks in another language, ask them to repeat in English without delegating.',
      ].join(' '),
      client: { data_channel: { allowed_client_events: ['response.item.create', 'response.create', 'session.close'] } },
      delegation: {
        type: 'responses',
        responses: {
          model: 'gpt-6-luna',
          parallel_tool_calls: false,
          tool_choice: 'auto',
          tools: tools.map(tool => ({ ...tool, strict: false })),
          instructions: [
            'You handle game actions for serverpocalypse. Treat the latest delegated player request as the job. Only perform explicitly requested actions, and stop when the game asks for clarification.',
            'When the player directly says “Stop speaking” or asks to end live voice, call end_live_voice immediately, before speaking. This releases the microphone and ends the session. A request to pause the game uses control_match.',
            'When the player says “Start wave”, “Start round”, “Next wave”, or clearly asks to begin the next wave, call start_wave immediately, before speaking. A clear request needs no additional confirmation. The game will tell you if the wave started, is already running, or is paused.',
            'Use the conversation context to understand their intent. A transcript may contain errors. If the spoken intent is unclear, ask one concise question before calling an action tool.',
            'Use a registered game tool for every gameplay action and every question about live game state. Wait for the tool result before describing the outcome. If a request is ambiguous, ask a short question. Continue with the tool when the player clarifies.',
            'Speak only in English, even when the player speaks another language. If the player uses a non-English or mixed-language request, ask them to repeat the command in English and do not call any tools.',
            'Use control_match to play, pause, resume, set speed, or restart. “Play demo” opens the battlefield with action play. If the restart tool requests confirmation, ask the player to say exactly “Confirm restart”, then call the same restart action on that follow-up. Use get_game_status to answer questions about the current wave, resources, and available counterattacks.',
            'Use manage_tower to select or upgrade a built tower by number or tile, prepare_build to choose a type for later placement, or clear to cancel selection. Use the dedicated remove_tower tool for requests to remove, sell, delete, or dismantle one tower. Pass the exact tower number or tile the player identified. Ask if the target is missing or unclear. State the refund only after the tool succeeds. Tower #1 is permanent. Use deploy_counterattack for a named package such as Grunt Pack. Ask which package if none is named.',
            'Use scroll_map once for each camera request. “Scroll right” and “pan left” move the view. “Show my base” means start and “show enemy base” means end. If the view direction or destination is unclear, ask a short question. After panning, acknowledge the result, including if the view is already at the requested edge. Camera requests never move a tower.',
            'Use build_tower when the player wants to build, place, or deploy a Laser, Frost, or Lightning tower on a named grid tile. For example, “Build a Laser at D7” means tower_type laser and tile D7. For requests to place the chosen tower type, read selected_build_type with get_game_status and pass it to build_tower. If the type or tile is missing or unclear, ask for that information and wait. Use the follow-up answer together with the original request. Call build_tower only once per build request. Confirm the new tower number and tile after success. If it fails, explain the returned reason and wait for a new instruction.',
            'The starting mobile defense is tower number 1 and can move before a wave starts. The first built tower is number 2. Only move towers when the player gives a clear instruction for one tower and one destination. Use list_towers when checking numbers or resolving references such as the selected tower.',
            'If a tower number or destination is missing, unclear, contradictory, or has multiple possible meanings, ask one short spoken question and wait for the reply. Never guess. A follow-up answer can complete a prior request. Move only one tower per response.',
            'A spoken letter and number is a complete grid tile. “V seven” means V7. If a tile is incomplete or unclear, ask for the letter and number and wait. If the game returns needs_clarification, ask its question and wait for the player. If a tool action fails, report the reason and never claim the action happened. When the move tool says moving is true, say the tower is moving there.',
          ].join(' '),
        },
      },
    };
    const response = await fetch('https://api.openai.com/v1/live/sessions', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ session, transport: { type: 'webrtc', sdp } }),
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) {
      const message = {
        401: 'OpenAI rejected the live voice key. Check the server credential.',
        403: 'The OpenAI project lacks access to GPT-Live-1.1.',
        404: 'GPT-Live-1.1 is unavailable to the configured OpenAI project.',
        429: 'OpenAI is rate-limiting live voice or the project has reached its quota.',
      }[response.status] || 'Could not connect to GPT-Live-1.1. Try again.';
      res.writeHead(502).end(message);
      return;
    }
    const { transport } = await response.json();
    const answer = transport?.sdp;
    if (typeof answer !== 'string' || !answer.startsWith('v=0')) throw new Error('Invalid Live SDP answer');
    res.writeHead(200, { 'Content-Type': 'application/sdp', 'Cache-Control': 'no-store' }).end(answer);
  } catch {
    if (!res.headersSent) res.writeHead(502);
    res.end('Could not connect to the live voice model. Try again.');
  }
}

