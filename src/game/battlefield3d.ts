import {
  ACESFilmicToneMapping, BoxGeometry, Color, DirectionalLight, Group, HemisphereLight, IcosahedronGeometry,
  InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, Object3D,
  OrthographicCamera, PCFShadowMap, Plane, Quaternion, Raycaster, RingGeometry, Scene,
  Vector2, Vector3, WebGLRenderer,
} from 'three';
import type { BufferGeometry, Material } from 'three';
import {
  CANVAS_H, CANVAS_W, CELL_SIZE, GRID_COLS, GRID_ROWS, MAP_H, MAP_W, RIGHT_BUILD_MIN_COL,
  TOWER_DEFS, VIEWPORT_W, isPlayerBuildableCell,
} from './constants';
import type { GameState, PlayerTowerType, Vec2 } from './types';
import { drawBoardLabels } from './boardLabels3d';
import {
  createCoreModel, createEnemyModel, createHeroModel, createSpawnModel, createTowerModel, disposeSceneModelCache,
} from './sceneModels3d';

type Cell = { x: number; y: number };

const FLOOR_Y = 0;
const MAX_CAMERA_X = MAP_W - VIEWPORT_W;
const PLAYER_LIGHT = 0x60e8ff;
const ENEMY_LIGHT = 0xff756f;
const CAMERA_SCALE = 1.14;
const TILE_SIZE = CELL_SIZE - 0.95;
const UP = new Vector3(0, 1, 0);

export function createBattlefield3D(canvas: HTMLCanvasElement, labels: HTMLCanvasElement, initial: GameState) {
  const ctx = labels.getContext('2d');
  if (!ctx) throw new Error('The battlefield label canvas is unavailable.');

  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
  renderer.setClearColor(0x08131d, 0);
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  const leftClip = new Plane(new Vector3(1, 0, 0));
  const rightClip = new Plane(new Vector3(-1, 0, 0));
  renderer.clippingPlanes = [leftClip, rightClip];
  const pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(CANVAS_W, CANVAS_H, false);
  labels.width = Math.round(CANVAS_W * pixelRatio);
  labels.height = Math.round(CANVAS_H * pixelRatio);
  ctx.setTransform(labels.width / CANVAS_W, 0, 0, labels.height / CANVAS_H, 0, 0);

  const scene = new Scene();
  const camera = new OrthographicCamera(-CANVAS_W * CAMERA_SCALE / 2, CANVAS_W * CAMERA_SCALE / 2,
    CANVAS_H * CAMERA_SCALE / 2, -CANVAS_H * CAMERA_SCALE / 2, 1, 2100);
  const raycaster = new Raycaster();
  const pointer = new Vector2();
  const groundPlane = new Plane(UP, -FLOOR_Y);
  const intersection = new Vector3();
  const projected = new Vector3();
  let cameraX = NaN;
  let titleView = false;
  let drawnState: GameState | undefined;
  let drawnHover: Cell | null = null;
  const invalidateFrame = () => { drawnState = undefined; };
  canvas.addEventListener('webglcontextrestored', invalidateFrame);

  const geometries = new Set<BufferGeometry>();
  const materials = new Set<Material>();
  const geometry = <T extends BufferGeometry>(value: T) => { geometries.add(value); return value; };
  const material = <T extends Material>(value: T) => { materials.add(value); return value; };
  const box = geometry(new BoxGeometry(1, 1, 1));
  const sphere = geometry(new IcosahedronGeometry(1, 0));
  const ring = geometry(new RingGeometry(0.983, 1, 64).rotateX(-Math.PI / 2));
  const white = material(new MeshBasicMaterial({ color: 0xffffff }));
  const structure = new Group();
  const entities = new Group();
  scene.add(structure, entities, new HemisphereLight(0xb6daf4, 0x273448, 1.32));
  const rim = new DirectionalLight(0x72ceff, 1.12);
  rim.position.set(540, 340, -680);
  scene.add(rim);
  const sun = new DirectionalLight(0xffead2, 2.85);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1536, 1024);
  Object.assign(sun.shadow.camera, { left: -780, right: 780, top: 520, bottom: -520, near: 1, far: 1600 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.normalBias = 0.7;
  scene.add(sun, sun.target);

  const deckParts: Mesh<BoxGeometry, Material>[] = [];
  const addBox = (x: number, y: number, z: number, w: number, h: number, d: number, paint: Material) => {
    const object = new Mesh(box, paint);
    object.position.set(x, y, z);
    object.scale.set(w, h, d);
    deckParts.push(object);
    return object;
  };
  const paint = (color: number) => material(new MeshStandardMaterial({ color, roughness: 0.81, metalness: 0.17 }));
  const lightPaint = (color: number) => material(new MeshBasicMaterial({ color, toneMapped: false }));
  const floorPaint = paint(0x101c2b);
  const basePaint = paint(0x0b1521);
  const railPaint = paint(0x243a4c);
  addBox(MAP_W / 2, -10, MAP_H / 2, MAP_W + 12, 19, MAP_H + 12, floorPaint).receiveShadow = true;
  addBox(MAP_W / 2, -23, MAP_H / 2, MAP_W + 29, 9, MAP_H + 26, basePaint);
  addBox(MAP_W / 2, -17.4, MAP_H / 2, MAP_W + 19, 2, MAP_H + 20, railPaint);

  const tilePaint = paint(0xffffff);
  const tiles = new InstancedMesh(box, tilePaint, GRID_COLS * GRID_ROWS);
  tiles.receiveShadow = true;
  const dummy = new Object3D();
  const color = new Color();
  const friendlyPath = new Set<number>();
  for (let i = 1; i < initial.attackPath.length; i++) {
    const a = initial.attackPath[i - 1];
    const b = initial.attackPath[i];
    for (let z = Math.floor(Math.min(a.y, b.y) / CELL_SIZE); z <= Math.floor(Math.max(a.y, b.y) / CELL_SIZE); z++) {
      for (let x = Math.floor(Math.min(a.x, b.x) / CELL_SIZE); x <= Math.floor(Math.max(a.x, b.x) / CELL_SIZE); x++) {
        friendlyPath.add(z * GRID_COLS + x);
      }
    }
  }

  for (let z = 0; z < GRID_ROWS; z++) {
    for (let x = 0; x < GRID_COLS; x++) {
      const index = z * GRID_COLS + x;
      const path = initial.grid[z][x] === 'path';
      const tileColor = path ? (friendlyPath.has(index) ? 0x1c3b4b : 0x3c2b39)
        : isPlayerBuildableCell(x) ? 0x173244 : x >= RIGHT_BUILD_MIN_COL ? 0x342938 : 0x1a2737;
      dummy.position.set((x + 0.5) * CELL_SIZE, -1.85, (z + 0.5) * CELL_SIZE);
      dummy.scale.set(TILE_SIZE, 3.7, TILE_SIZE);
      dummy.updateMatrix();
      tiles.setMatrixAt(index, dummy.matrix);
      color.setHex(tileColor).multiplyScalar((x + z) % 2 === 0 ? 1 : 0.97);
      tiles.setColorAt(index, color);
    }
  }
  structure.add(tiles);

  function traceRoute(path: Vec2[], laneColor: number, borderColor: number, signalColor: number) {
    const lane = paint(laneColor);
    const line = lightPaint(borderColor);
    const fixture = lightPaint(signalColor);
    for (let i = 1; i < path.length; i++) {
      const from = path[i - 1];
      const to = path[i];
      const dx = to.x - from.x;
      const dz = to.y - from.y;
      const length = Math.hypot(dx, dz);
      if (length === 0) continue;
      const mx = (from.x + to.x) / 2;
      const mz = (from.y + to.y) / 2;
      addBox(mx, 0.17, mz, Math.abs(dx) + 22, 0.3, Math.abs(dz) + 22, lane);
      for (const side of [-1, 1]) {
        addBox(mx - (dz / length) * 10 * side, 0.55, mz + (dx / length) * 10 * side,
          Math.abs(dx) + 2.45, 0.35, Math.abs(dz) + 2.45, line);
      }
      const heading = Math.atan2(dz, dx);
      for (let step = CELL_SIZE; step < length - CELL_SIZE / 2; step += CELL_SIZE * 2) {
        const x = from.x + dx * step / length;
        const z = from.y + dz * step / length;
        for (const wing of [-1, 1]) {
          const angle = heading + wing * Math.PI / 4;
          const slat = addBox(x - Math.cos(angle) * 3.2, 0.68, z - Math.sin(angle) * 3.2, 6.4, 0.42, 1.8, fixture);
          slat.rotation.y = -angle;
        }
      }
    }
  }
  traceRoute(initial.path, 0x4b2939, 0x9c4052, ENEMY_LIGHT);
  traceRoute(initial.attackPath, 0x163948, 0x297591, PLAYER_LIGHT);

  const markerPaint = lightPaint(0x3b869d);
  for (const z of [-5, MAP_H + 5]) {
    addBox(MAP_W / 2, 0.25, z, MAP_W + 12, 4, 4, railPaint);
    for (let x = 18; x < MAP_W; x += 72) {
      addBox(x, 2.75, z, 13, 0.8, 3.4, markerPaint);
      if (z > 0) {
        addBox(x, -10.5, MAP_H + 7, 49, 7.5, 2.2, basePaint);
        addBox(x, -7.8, MAP_H + 8.2, 19, 0.9, 1, railPaint);
      }
    }
  }

  for (const receiveShadow of [false, true]) {
    const piecesByMaterial = new Map<Material, Mesh<BoxGeometry, Material>[]>();
    for (const piece of deckParts) {
      if (piece.receiveShadow !== receiveShadow) continue;
      const pieces = piecesByMaterial.get(piece.material);
      if (pieces) pieces.push(piece);
      else piecesByMaterial.set(piece.material, [piece]);
    }
    for (const [surface, pieces] of piecesByMaterial) {
      const batch = new InstancedMesh(box, surface, pieces.length);
      batch.receiveShadow = receiveShadow;
      pieces.forEach((piece, index) => {
        piece.updateMatrix();
        batch.setMatrixAt(index, piece.matrix);
      });
      structure.add(batch);
    }
  }

  const playerCore = createCoreModel(false);
  const opponentCore = createCoreModel(true);
  playerCore.position.set(48, FLOOR_Y, MAP_H / 2);
  opponentCore.position.set(MAP_W - 48, FLOOR_Y, MAP_H / 2);
  structure.add(playerCore, opponentCore);
  for (const [first, opponent] of [[initial.attackPath[0], false], [initial.path[0], true]] as const) {
    const spawn = createSpawnModel(opponent);
    spawn.position.set(first.x, FLOOR_Y, first.y);
    structure.add(spawn);
  }

  const hero = createHeroModel(false);
  const opponentHero = createHeroModel(true);
  entities.add(hero, opponentHero);
  const towerMeshes = new Map<string, Group>();
  const enemyMeshes = new Map<string, Group>();
  let matchRandom = initial.random;

  function meshBatch(shape: BufferGeometry, surface: Material, capacity: number) {
    const mesh = new InstancedMesh(shape, surface, capacity);
    mesh.frustumCulled = false;
    mesh.count = 0;
    scene.add(mesh);
    return { mesh, capacity };
  }
  const shots = meshBatch(sphere, white, 540);
  const motes = meshBatch(sphere, white, 780);
  const beams = meshBatch(box, white, 480);
  const hitRings = meshBatch(ring, material(new MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false })), 240);
  const marks = meshBatch(box, material(new MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.50, depthWrite: false })), 8);
  const rangeRing = new Mesh(ring, material(new MeshBasicMaterial({ color: PLAYER_LIGHT, opacity: 0.7, transparent: true, depthWrite: false })));
  const waypoint = new Mesh(ring, material(new MeshBasicMaterial({ color: PLAYER_LIGHT, opacity: 0.92, transparent: true, depthWrite: false })));
  scene.add(rangeRing, waypoint);
  const previews = new Map<PlayerTowerType, Group>();
  const previewSurface = material(new MeshBasicMaterial({
    color: PLAYER_LIGHT, transparent: true, opacity: 0.34, depthWrite: false, toneMapped: false,
  }));
  let previewVisible: Group | undefined;
  function previewTower(type: PlayerTowerType, x: number, z: number) {
    let preview = previews.get(type);
    if (!preview) {
      preview = createTowerModel(type, false);
      preview.traverse(part => {
        if (part instanceof Mesh) {
          part.material = previewSurface;
          part.castShadow = false;
          part.receiveShadow = false;
        }
      });
      previews.set(type, preview);
      scene.add(preview);
    }
    previewSurface.color.set(TOWER_DEFS[type].accentColor);
    preview.position.set(x, 1.5, z);
    preview.visible = true;
    previewVisible = preview;
  }

  const beamFrom = new Vector3();
  const beamTo = new Vector3();
  const direction = new Vector3();
  const rotation = new Quaternion();
  const transform = new Matrix4();
  const identity = new Quaternion();

  function scatter(batch: ReturnType<typeof meshBatch>, x: number, height: number, z: number, sx: number, sy: number, sz: number, tint: string | number) {
    if (batch.mesh.count === batch.capacity) return;
    dummy.position.set(x, height, z);
    dummy.scale.set(sx, sy, sz);
    transform.compose(dummy.position, identity, dummy.scale);
    const index = batch.mesh.count++;
    batch.mesh.setMatrixAt(index, transform);
    batch.mesh.setColorAt(index, color.set(tint));
  }

  function beam(ax: number, ah: number, az: number, bx: number, bh: number, bz: number, width: number, tint: string | number) {
    if (beams.mesh.count === beams.capacity) return;
    beamFrom.set(ax, ah, az);
    beamTo.set(bx, bh, bz);
    direction.subVectors(beamTo, beamFrom);
    const length = direction.length();
    if (length < 0.01) return;
    rotation.setFromUnitVectors(UP, direction.multiplyScalar(1 / length));
    transform.compose(beamFrom.addScaledVector(direction, length / 2), rotation, dummy.scale.set(width, length, width));
    const index = beams.mesh.count++;
    beams.mesh.setMatrixAt(index, transform);
    beams.mesh.setColorAt(index, color.set(tint));
  }

  function updateCamera(offset: number, title = false) {
    if (offset === cameraX && title === titleView) return;
    cameraX = offset;
    titleView = title;
    const center = offset + VIEWPORT_W * (title ? 0.72 : 0.5);
    camera.zoom = title ? 1.18 : 1;
    camera.position.set(center - 280, 610, MAP_H / 2 + 675);
    camera.lookAt(center, 52, MAP_H / 2);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    leftClip.constant = offset === 0 ? 15 : -offset;
    rightClip.constant = offset + VIEWPORT_W + (offset === MAX_CAMERA_X ? 15 : 0);
    sun.position.set(center - 250, 610, MAP_H / 2 + 410);
    sun.target.position.set(center, 0, MAP_H / 2);
  }

  function project(x: number, height: number, z: number) {
    projected.set(x, height, z).project(camera);
    return { x: (projected.x + 1) * CANVAS_W / 2, y: (1 - projected.y) * CANVAS_H / 2 };
  }

  function setRay(x: number, y: number, offset: number) {
    updateCamera(offset);
    pointer.set(2 * x / CANVAS_W - 1, 1 - 2 * y / CANVAS_H);
    raycaster.setFromCamera(pointer, camera);
  }

  function pick(x: number, y: number, offset: number): Vec2 | null {
    setRay(x, y, offset);
    if (!raycaster.ray.intersectPlane(groundPlane, intersection)) return null;
    const visibleX = intersection.x - offset;
    if (visibleX < 0 || visibleX >= VIEWPORT_W || intersection.x < 0 || intersection.x >= MAP_W ||
      intersection.z < 0 || intersection.z >= MAP_H) return null;
    return { x: intersection.x, y: intersection.z };
  }

  function pickTower(x: number, y: number, offset: number): Vec2 | null {
    setRay(x, y, offset);
    const owned = [...towerMeshes.values()].filter(object => object.visible && object.userData.playerTower);
    const first = raycaster.intersectObjects(owned, true)[0];
    if (!first) return null;
    let object = first.object;
    while (object.parent && !object.userData.playerTower) object = object.parent;
    return object.userData.playerTower ? { x: object.position.x, y: object.position.z } : null;
  }

  function syncModels(state: GameState, offset: number) {
    if (state.random !== matchRandom) {
      for (const object of towerMeshes.values()) object.removeFromParent();
      for (const object of enemyMeshes.values()) object.removeFromParent();
      towerMeshes.clear();
      enemyMeshes.clear();
      matchRandom = state.random;
    }
    const place = (object: Group, x: number, z: number, angle = 0) => {
      object.position.set(x, FLOOR_Y, z);
      object.rotation.y = angle;
      object.visible = x >= offset - 55 && x <= offset + VIEWPORT_W + 55;
    };
    place(hero, state.hero.x, state.hero.y, -state.hero.angle);
    hero.visible &&= state.hero.isAlive;
    place(opponentHero, state.opponentHero.x, state.opponentHero.y, -state.opponentHero.angle);
    opponentHero.visible &&= state.opponentHero.isAlive;
    const presentTowers = new Set<string>();
    for (const tower of state.towers) {
      presentTowers.add(tower.id);
      let object = towerMeshes.get(tower.id);
      if (!object) {
        object = createTowerModel(tower.type, tower.owner === 'opponent');
        object.userData.playerTower = tower.owner === 'player';
        towerMeshes.set(tower.id, object);
        entities.add(object);
      }
      place(object, tower.x, tower.y);
      const head = object.getObjectByName('aim');
      if (head) head.rotation.y = -tower.angle;
    }
    for (const [id, object] of towerMeshes) {
      if (!presentTowers.has(id)) { object.removeFromParent(); towerMeshes.delete(id); }
    }

    const presentEnemies = new Set<string>();
    for (const enemy of state.enemies) {
      presentEnemies.add(enemy.id);
      const visible = enemy.x >= offset - 55 && enemy.x <= offset + VIEWPORT_W + 55 && enemy.isAlive;
      let object = enemyMeshes.get(enemy.id);
      if (!object && !visible) continue;
      if (!object) {
        object = createEnemyModel(enemy.type, enemy.owner === 'opponent');
        enemyMeshes.set(enemy.id, object);
        entities.add(object);
      }
      const path = enemy.pathRole === 'attack' ? state.attackPath : state.path;
      const target = path[enemy.pathIndex + 1];
      const angle = target ? -Math.atan2(target.y - enemy.y, target.x - enemy.x) : object.rotation.y;
      place(object, enemy.x, enemy.y, angle);
      object.visible = visible;
    }
    for (const [id, object] of enemyMeshes) {
      if (!presentEnemies.has(id)) { object.removeFromParent(); enemyMeshes.delete(id); }
    }
  }

  function render(state: GameState, hovered: Cell | null, time: number) {
    if (state === drawnState && hovered?.x === drawnHover?.x && hovered?.y === drawnHover?.y) return;
    drawnState = state;
    drawnHover = hovered;
    const offset = state.phase === 'menu' ? MAX_CAMERA_X : state.cameraX;
    updateCamera(offset, state.phase === 'menu');
    syncModels(state, offset);

    const batches = [shots, motes, beams, hitRings, marks];
    for (const { mesh } of batches) mesh.count = 0;
    for (const projectile of state.projectiles) {
      if (projectile.x < offset - CELL_SIZE || projectile.x > offset + VIEWPORT_W + CELL_SIZE) continue;
      const radius = Math.max(1.5, projectile.size * 0.65);
      scatter(shots, projectile.x, projectile.type === 'machine_round' ? 13 : 18, projectile.y, radius, radius, radius, projectile.color);
    }
    const enemyById = new Map(state.enemies.map(enemy => [enemy.id, enemy]));
    for (const tower of state.towers) {
      if (tower.type !== 'laser' || !tower.beamTargetId) continue;
      const target = enemyById.get(tower.beamTargetId);
      if (target?.isAlive) beam(tower.x, 21, tower.y, target.x, 10, target.y, 2.2, 0xf2a8ff);
    }
    for (const particle of state.particles) {
      if (particle.x < offset - CELL_SIZE || particle.x > offset + VIEWPORT_W + CELL_SIZE) continue;
      const radius = Math.max(0.5, particle.size * particle.life / particle.maxLife);
      scatter(motes, particle.x, 6 + 17 * particle.life / particle.maxLife, particle.y, radius, radius, radius, particle.color);
    }
    for (const effect of state.effects) {
      const progress = 1 - effect.life / effect.maxLife;
      if (effect.type === 'lightning_zap') {
        for (let i = 1; i < effect.points.length; i++) {
          const a = effect.points[i - 1];
          const b = effect.points[i];
          beam(a.x, 16, a.y, b.x, 16 + Math.sin(time * 32 + i) * 4, b.y, 2.8 * (1 - progress) + 0.45, 0xffdc73);
        }
      } else {
        const tint = effect.type === 'frost_blast' ? 0x8ee8ff : effect.color;
        const limit = effect.type === 'frost_blast' ? effect.radius : CELL_SIZE * 0.82;
        const radius = limit * (0.22 + progress * 0.78);
        scatter(hitRings, effect.x, 1.4, effect.y, radius, 1, radius, tint);
      }
    }

    const selected = state.towers.find(tower => tower.id === state.selectedTowerId);
    const canBuild = (x: number, z: number) => isPlayerBuildableCell(x) && state.grid[z]?.[x] === 'empty';
    const mark = (x: number, z: number, tint: number) => scatter(marks, (x + 0.5) * CELL_SIZE, 0.95, (z + 0.5) * CELL_SIZE, CELL_SIZE - 4, 0.28, CELL_SIZE - 4, tint);
    rangeRing.visible = false;
    if (previewVisible) previewVisible.visible = false;
    if (selected) {
      mark(selected.gridX, selected.gridY, PLAYER_LIGHT);
      for (const [dx, dz] of [[0, -1], [-1, 0], [0, 1], [1, 0]]) {
        const x = selected.gridX + dx;
        const z = selected.gridY + dz;
        if (canBuild(x, z)) mark(x, z, 0x408089);
      }
      rangeRing.visible = true;
      rangeRing.position.set(selected.x, 1.12, selected.y);
      rangeRing.scale.set(selected.range, 1, selected.range);
    }
    if (hovered && state.selectedTowerType) {
      const valid = canBuild(hovered.x, hovered.y);
      mark(hovered.x, hovered.y, valid ? PLAYER_LIGHT : ENEMY_LIGHT);
      if (valid) {
        const radius = TOWER_DEFS[state.selectedTowerType].range * CELL_SIZE;
        const x = (hovered.x + 0.5) * CELL_SIZE;
        const z = (hovered.y + 0.5) * CELL_SIZE;
        previewTower(state.selectedTowerType, x, z);
        rangeRing.visible = true;
        rangeRing.position.set(x, 1.12, z);
        rangeRing.scale.set(radius, 1, radius);
      }
    } else if (hovered) {
      mark(hovered.x, hovered.y, 0x366477);
    }
    waypoint.visible = state.phase !== 'menu' && (!state.hero.isAlive || Math.hypot(state.hero.targetX - state.hero.x, state.hero.targetY - state.hero.y) > 3);
    waypoint.position.set(state.hero.targetX, 1.2, state.hero.targetY);
    const pulse = waypoint.visible ? 11 + Math.sin(time * 5) * 1.8 : 11;
    waypoint.scale.set(pulse, 1, pulse);

    for (const { mesh } of batches) {
      if (mesh.count === 0) continue;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
    renderer.render(scene, camera);
    ctx!.clearRect(0, 0, CANVAS_W, CANVAS_H);
    drawBoardLabels(ctx!, state, offset, project, hovered);
  }

  function dispose() {
    canvas.removeEventListener('webglcontextrestored', invalidateFrame);
    scene.clear();
    for (const resource of geometries) resource.dispose();
    for (const resource of materials) resource.dispose();
    disposeSceneModelCache();
    sun.shadow.dispose();
    renderer.dispose();
  }

  return { render, pick, pickTower, dispose };
}

export type Battlefield3D = ReturnType<typeof createBattlefield3D>;
