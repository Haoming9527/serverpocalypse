import {
  BoxGeometry, BufferGeometry, CylinderGeometry, ExtrudeGeometry, Group, Mesh,
  MeshStandardMaterial, Shape, SphereGeometry, TorusGeometry,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { EnemyType, TowerType } from './types';

const quarterTurn = Math.PI / 2;
const materials = new Map<string, MeshStandardMaterial>();
const templates = new Map<string, Group>();

function material(color: string, lit = false) {
  const key = lit ? `light:${color}` : color;
  let surface = materials.get(key);
  if (!surface) {
    surface = new MeshStandardMaterial({
      color,
      emissive: lit ? color : '#000000',
      emissiveIntensity: lit ? 1.05 : 0,
      metalness: lit ? 0.08 : 0.28,
      roughness: lit ? 0.4 : 0.62,
    });
    materials.set(key, surface);
  }
  return surface;
}

function palette(opponent: boolean) {
  return {
    floor: material('#303f51'),
    dark: material('#162638'),
    steel: material('#6e879e'),
    pale: material('#c6d6df'),
    armor: material(opponent ? '#914d59' : '#247b98'),
    signal: material(opponent ? '#ff896f' : '#3de5ff', true),
  };
}

class Parts {
  private readonly geometry = new Map<MeshStandardMaterial, BufferGeometry[]>();

  add(surface: MeshStandardMaterial, geometry: BufferGeometry, x: number, y: number, z: number) {
    const solid = geometry.index ? geometry.toNonIndexed() : geometry;
    if (solid !== geometry) geometry.dispose();
    solid.clearGroups();
    solid.translate(x, y, z);
    const existing = this.geometry.get(surface);
    if (existing) existing.push(solid);
    else this.geometry.set(surface, [solid]);
  }

  box(surface: MeshStandardMaterial, w: number, h: number, d: number, x: number, y: number, z: number) {
    this.add(surface, new BoxGeometry(w, h, d), x, y, z);
  }

  plate(surface: MeshStandardMaterial, w: number, h: number, d: number, x: number, y: number, z: number, bevel = 0.8) {
    const left = -w / 2 + bevel;
    const right = w / 2 - bevel;
    const near = -d / 2 + bevel;
    const far = d / 2 - bevel;
    const outline = new Shape();
    outline.moveTo(left, near);
    outline.lineTo(left, far);
    outline.lineTo(right, far);
    outline.lineTo(right, near);
    outline.closePath();
    const solid = new ExtrudeGeometry(outline, {
      depth: h - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, steps: 1,
    });
    solid.rotateX(-quarterTurn);
    solid.translate(0, -h / 2 + bevel, 0);
    this.add(surface, solid, x, y, z);
  }

  cylinder(surface: MeshStandardMaterial, top: number, bottom: number, length: number, x: number, y: number, z: number, axis: 'x' | 'y' | 'z' = 'y', sides = 8) {
    const solid = new CylinderGeometry(top, bottom, length, sides);
    if (axis === 'x') solid.rotateZ(-quarterTurn);
    if (axis === 'z') solid.rotateX(quarterTurn);
    this.add(surface, solid, x, y, z);
  }

  ring(surface: MeshStandardMaterial, radius: number, thickness: number, x: number, y: number, z: number, axis: 'x' | 'y' | 'z' = 'y') {
    const solid = new TorusGeometry(radius, thickness, 6, 14);
    if (axis === 'x') solid.rotateY(quarterTurn);
    if (axis === 'y') solid.rotateX(quarterTurn);
    this.add(surface, solid, x, y, z);
  }

  globe(surface: MeshStandardMaterial, w: number, h: number, d: number, x: number, y: number, z: number) {
    const solid = new SphereGeometry(1, 10, 6);
    solid.scale(w, h, d);
    this.add(surface, solid, x, y, z);
  }

  group(name = '') {
    const result = new Group();
    result.name = name;
    for (const [surface, parts] of this.geometry) {
      const solid = parts.length === 1 ? parts[0] : mergeGeometries(parts);
      if (parts.length > 1) parts.forEach(part => part.dispose());
      if (!solid) throw new Error('Unable to combine model geometry');
      const mesh = new Mesh(solid, surface);
      mesh.castShadow = surface.emissiveIntensity === 0;
      mesh.receiveShadow = true;
      result.add(mesh);
    }
    return result;
  }
}

function model(key: string, build: () => Group) {
  let template = templates.get(key);
  if (!template) {
    template = build();
    templates.set(key, template);
  }
  return template.clone();
}

function towerFoundation(opponent: boolean) {
  const paint = palette(opponent);
  const foundation = new Parts();
  foundation.plate(paint.dark, 30, 3.6, 30, 0, 1.8, 0);
  foundation.plate(paint.armor, 27, 3.5, 27, 0, 4.25, 0);
  foundation.cylinder(paint.steel, 9.1, 11, 3.7, 0, 7.3, 0, 'y', 10);
  foundation.ring(paint.signal, 9.1, 0.64, 0, 8.8, 0);
  for (const side of [-1, 1]) {
    foundation.box(paint.signal, 12, 1.4, 1.3, 0, 3.8, side * 13.4);
    for (const end of [-1, 1]) {
      foundation.cylinder(paint.dark, 1.6, 1.6, 1, end * 10.8, 4.1, side * 10.8, 'y', 6);
    }
  }
  return foundation.group();
}

export function createTowerModel(type: TowerType, isOpponent: boolean) {
  return model(`tower:${isOpponent}:${type}`, () => {
    const paint = palette(isOpponent);
    const mount = towerFoundation(isOpponent);
    const turret = new Parts();
    switch (type) {
      case 'laser': {
        const shell = material(isOpponent ? '#97536b' : '#8c3d9f');
        const light = material(isOpponent ? '#ffa098' : '#f758e3', true);
        const iris = material('#ffe2fe', true);
        turret.plate(paint.dark, 14, 12, 16, -2, 14, 0, 1);
        turret.plate(paint.steel, 22.5, 15, 20, -2, 24.5, 0, 1.6);
        turret.plate(shell, 18.5, 5, 17.5, -3, 31.8, 0, 1);
        turret.cylinder(paint.dark, 7.2, 8.4, 5.5, 8.4, 25, 0, 'x', 10);
        turret.ring(light, 5.7, 1.18, 11.4, 25, 0, 'x');
        turret.cylinder(iris, 3.3, 3.3, 1.2, 11.5, 25, 0, 'x', 10);
        turret.box(light, 10, 0.9, 4, -3.4, 34.5, 0);
        for (const side of [-1, 1]) {
          const z = side * 10.1;
          turret.plate(shell, 17.3, 9, 2.9, -2.4, 23.3, z, 0.6);
          turret.box(light, 10, 2.1, 1, -2.2, 26.1, side * 11.9);
          for (const x of [-7.8, -4.9, -2]) turret.box(paint.dark, 1.3, 3, 1, x, 21.4, side * 11.8);
        }
        break;
      }
      case 'frost': {
        const coolant = material(isOpponent ? '#dd716b' : '#268fff', true);
        const ice = material(isOpponent ? '#ffb3a8' : '#bdf8ff', true);
        turret.plate(paint.steel, 21, 7, 22, -0.8, 12, 0, 1.15);
        turret.plate(paint.armor, 16, 12, 12, -1.6, 19, 0, 1.25);
        turret.cylinder(paint.steel, 6.7, 5.5, 8, 6.5, 20.7, 0, 'x', 10);
        turret.cylinder(paint.dark, 6.2, 6.2, 3, 10.4, 20.7, 0, 'x', 10);
        turret.ring(ice, 4.8, 1.35, 12, 20.7, 0, 'x');
        for (const z of [-7.1, 7.1]) {
          const x = z > 0 ? -3.9 : -4.8;
          const height = z > 0 ? 10 : 16;
          const cap = 21.8 + height;
          turret.cylinder(paint.dark, 5.4, 5.4, 4.6, x, 20, z, 'y', 10);
          turret.cylinder(coolant, 4.15, 4.15, height, x, 21.8 + height / 2, z, 'y', 10);
          turret.ring(paint.pale, 4.05, 1.05, x, 25.1, z);
          turret.cylinder(paint.pale, 4, 4.85, 2.8, x, cap, z, 'y', 10);
          turret.cylinder(ice, 2.2, 3.15, 1.3, x, cap + 1.65, z, 'y', 10);
        }
        break;
      }
      case 'tesla': {
        const copper = material(isOpponent ? '#9c554d' : '#a96935');
        const arc = material(isOpponent ? '#ffac75' : '#ffb63c', true);
        const center = material('#fff2b1', true);
        turret.plate(paint.steel, 17, 7, 20, 0, 12.3, 0, 1.1);
        turret.plate(copper, 13, 5.6, 15, -1.5, 17.6, 0);
        turret.box(arc, 1.9, 2.9, 9.8, 5.4, 18.5, 0);
        for (const z of [-6.5, 6.5]) {
          const tip = z < 0 ? 38 : 34.6;
          turret.cylinder(paint.dark, 4.6, 5.1, 3.7, -0.8, 21.1, z, 'y', 8);
          turret.cylinder(paint.steel, 2.2, 2.6, tip - 21.4, -0.8, (tip + 21.4) / 2, z);
          for (const y of [25.4, 28.3, 31.2]) {
            turret.ring(copper, 3.6, 1.1, -0.8, y, z);
            turret.ring(arc, 3.65, 0.52, -0.8, y + 0.63, z);
          }
          turret.globe(paint.pale, 3.9, 3.3, 3.9, -0.8, tip, z);
          turret.ring(arc, 3.87, 0.88, -0.8, tip, z);
          turret.globe(center, 1.55, 1.65, 1.55, -0.8, tip + 2.4, z);
        }
        break;
      }
      case 'missile':
      case 'cannon': {
        turret.plate(paint.dark, 14, 11, 16, -1, 13.5, 0);
        turret.plate(paint.armor, 17, 10.6, 18, -3, 21, 0, 1.3);
        turret.plate(paint.pale, 14, 2.9, 13, -3, 27, 0);
        const barrels = type === 'missile' ? [-4, 4] : [0];
        for (const z of barrels) {
          turret.cylinder(paint.steel, 3.1, 4.6, 13, 5, 22.7, z, 'x');
          turret.cylinder(paint.dark, 3, 3, 3, 11.8, 22.7, z, 'x');
          turret.ring(paint.signal, 2.5, 0.59, 13.4, 22.7, z, 'x');
        }
        turret.box(paint.signal, 8, 2, 1.1, -5, 23, 8.9);
        break;
      }
    }
    mount.add(turret.group('aim'));
    return mount;
  });
}

export function createHeroModel(isOpponent: boolean) {
  return model(`hero:${isOpponent}`, () => {
    const paint = palette(isOpponent);
    const blueShell = material(isOpponent ? '#aa5e62' : '#278fae');
    const cockpit = material(isOpponent ? '#ffc2a6' : '#ccfdff', true);
    const body = new Parts();
    for (const z of [-9.8, 9.8]) {
      body.plate(paint.dark, 21, 5.5, 7.2, -0.8, 2.9, z);
      body.plate(paint.steel, 17, 4, 6.5, -0.7, 6.7, z);
      body.plate(blueShell, 9.5, 10.2, 7.9, -1.5, 12.4, z, 1.2);
      body.plate(paint.pale, 12.5, 5.7, 8.5, -1.7, 21.6, z, 1.0);
      body.plate(blueShell, 12, 6.1, 3.9, -1.9, 19, z + Math.sign(z) * 3.4);
      body.cylinder(paint.steel, 2.1, 3.3, 8.5, 7.8, 16.8, z, 'x');
      body.cylinder(paint.dark, 2.3, 2.3, 2.5, 12.2, 16.8, z, 'x');
      body.ring(paint.signal, 1.58, 0.54, 13.4, 16.8, z, 'x');
      body.box(paint.signal, 8.6, 2, 1, -1.5, 20.5, z + Math.sign(z) * 5.35);
      body.box(paint.signal, 8, 1, 2.2, -1.7, 24.4, z);
    }
    body.plate(paint.steel, 13, 13.5, 13, -1.7, 12.7, 0, 1.1);
    body.plate(blueShell, 15.3, 9.8, 13.4, -0.2, 21.4, 0, 1.4);
    body.plate(paint.dark, 10.5, 6.9, 9.7, 1.2, 26, 0, 1.3);
    body.plate(paint.pale, 9.2, 2.5, 8.8, 1, 29.6, 0, 0.65);
    body.box(cockpit, 1.7, 2.8, 7.1, 6.5, 26.8, 0);
    body.ring(paint.signal, 3.2, 0.75, 7.3, 20.4, 0, 'x');
    body.cylinder(cockpit, 2.1, 2.1, 1.8, 7.5, 20.4, 0, 'x');
    body.plate(paint.dark, 4.5, 9.6, 11, -8, 19.9, 0);
    body.box(paint.signal, 0.9, 4.8, 7.2, -10.5, 20, 0);
    return body.group();
  });
}

function addRunner(parts: Parts, paint: ReturnType<typeof palette>, length: number, z: number) {
  parts.plate(paint.dark, length, 4.5, 4.8, 0, 2.35, z, 0.55);
  parts.plate(paint.steel, length - 2.6, 2.3, 4.6, 0, 5.3, z, 0.45);
  for (const x of [-length * 0.27, 0, length * 0.27]) {
    parts.box(paint.armor, 2.9, 2.7, 0.9, x, 2.5, z + Math.sign(z) * 2.2);
  }
}

export function createEnemyModel(type: EnemyType, isOpponent: boolean) {
  return model(`enemy:${isOpponent}:${type}`, () => {
    const paint = palette(isOpponent);
    const body = new Parts();
    switch (type) {
      case 'speeder':
        body.plate(paint.armor, 23, 4.5, 7, 1.5, 6.4, 0);
        body.plate(paint.steel, 11, 3, 12, -2.4, 6.3, 0);
        body.plate(paint.dark, 7, 3.8, 5.8, 2.6, 9.1, 0);
        body.box(paint.signal, 5, 0.9, 3.9, 3, 11.1, 0);
        for (const z of [-5.6, 5.6]) {
          body.cylinder(paint.steel, 2, 2.5, 12.6, -4.6, 6.2, z, 'x');
          body.ring(paint.signal, 2.2, 0.58, -11, 6.2, z, 'x');
        }
        break;
      case 'swarm':
        for (const [x, z] of [[4, 0], [-3, -6], [-4, 6]]) {
          body.plate(paint.armor, 7.5, 3.8, 4.8, x, 5.8, z, 0.6);
          body.plate(paint.dark, 4.6, 1.8, 8.4, x - 0.9, 5.6, z, 0.4);
          body.box(paint.signal, 2, 1.2, 2.4, x + 1.3, 7.7, z);
        }
        break;
      case 'tank':
        for (const z of [-8, 8]) addRunner(body, paint, 25, z);
        body.plate(paint.armor, 22, 6.8, 14.8, 0, 7.2, 0);
        body.plate(paint.steel, 15, 5, 12.6, -1, 12.6, 0);
        body.cylinder(paint.dark, 2.6, 3.05, 10.5, 8.1, 12.8, 0, 'x');
        body.box(paint.signal, 1, 2, 9.2, 10.5, 8.2, 0);
        break;
      case 'boss':
        for (const z of [-12.5, 12.5]) {
          addRunner(body, paint, 30, z);
          body.plate(paint.steel, 20, 7, 6.8, -0.9, 10.3, z);
          body.cylinder(paint.dark, 2.4, 3.8, 9.2, 7, 13.5, z, 'x');
          body.ring(paint.signal, 2.15, 0.75, 12.3, 13.5, z, 'x');
        }
        body.plate(paint.armor, 26, 11, 19, -1, 11.1, 0, 1.5);
        body.plate(paint.pale, 18, 4.5, 13.5, -2, 18.4, 0);
        body.cylinder(paint.dark, 4.4, 6.4, 2.2, -2, 21.15, 0);
        body.ring(paint.signal, 4.9, 0.9, -2, 22.5, 0);
        body.box(paint.signal, 1.1, 3, 9, 12.3, 12.8, 0);
        break;
      case 'grunt':
        for (const z of [-5.8, 5.8]) addRunner(body, paint, 16.5, z);
        body.plate(paint.armor, 14, 6, 8.6, 0, 6.1, 0);
        body.plate(paint.steel, 8.8, 3, 7.4, -1, 10.6, 0);
        body.box(paint.signal, 1.1, 2.6, 5.4, 6.8, 7.5, 0);
        break;
    }
    return body.group();
  });
}

export function createCoreModel(isOpponent: boolean) {
  return model(`core:${isOpponent}`, () => {
    const paint = palette(isOpponent);
    const campus = new Parts();
    const utilityLight = material('#ffd383', true);
    campus.plate(paint.floor, 91, 5, 190, 0, 2.5, 0, 1.5);
    campus.plate(paint.dark, 83, 2.7, 179, -1, 5.1, 0);

    // The center cabinet has two tiers of server racks and a raised dispatch spine.
    campus.plate(paint.armor, 53, 62, 81, -5.5, 36.5, 0, 1.5);
    campus.plate(paint.steel, 56, 6.5, 84, -5.5, 65.5, 0, 1.25);
    campus.plate(paint.armor, 36, 11, 73, -10, 74, 0, 1.45);
    campus.plate(paint.pale, 40, 3.8, 77, -10, 80.2, 0);
    campus.box(paint.dark, 2.3, 48, 71, 21.2, 35, 0);
    for (const z of [-26.7, -8.8, 8.8, 26.7]) {
      campus.plate(paint.steel, 4.8, 46, 15.2, 22, 35, z);
      campus.box(paint.dark, 2.7, 41, 12.7, 24.5, 35, z);
      for (const y of [19, 26, 33, 43, 50]) {
        campus.box(paint.armor, 1.6, 4.7, 11.7, 26, y, z);
        campus.box(paint.signal, 1.2, 1.55, 6.8, 27, y, z - 1.5);
        campus.box(utilityLight, 1, 1.45, 1.4, 27, y, z + 3.7);
      }
    }
    campus.box(paint.pale, 3.5, 4.1, 79, 23, 59.4, 0);
    campus.box(paint.signal, 1.6, 2.2, 67, 25, 60, 0);

    // The transfer bay and the side panels remain recognizable from low camera angles.
    campus.plate(paint.dark, 20, 4.8, 42, 32, 8.8, 0, 0.9);
    campus.plate(paint.steel, 18, 6, 36, 32, 16, 0, 1.1);
    campus.box(paint.dark, 2, 4, 25, 41, 15.7, 0);
    campus.box(paint.signal, 1.5, 2, 24, 42.3, 17.4, 0);
    for (const side of [-1, 1]) {
      campus.box(paint.signal, 15, 1, 1.8, 32.5, 11.2, side * 19);
      campus.box(paint.dark, 42, 39, 3.1, -5.5, 35, side * 40.2);
      for (const x of [-20, -6, 8]) {
        campus.box(paint.steel, 9.8, 35, 1.7, x, 35, side * 42.3);
        campus.box(paint.dark, 6.1, 31, 1.6, x, 35, side * 43.2);
        for (const y of [25, 33.6, 43]) {
          campus.box(paint.signal, 5.4, 2.1, 1.15, x, y, side * 44.4);
        }
      }
      campus.box(paint.pale, 45, 4.3, 2, -5.5, 57.3, side * 42.2);
      campus.box(paint.signal, 46.2, 1.8, 1.1, -5.5, 58.1, side * 43.8);
    }

    for (const z of [-64, 64]) {
      const height = z < 0 ? 40 : 32;
      campus.plate(paint.armor, 48, height, 37, -9, 6.5 + height / 2, z, 1.2);
      campus.plate(paint.pale, 51, 4.3, 41, -9, height + 7, z, 0.9);
      campus.box(paint.dark, 2.4, 21, 31, 15.5, 6.1 + height * 0.5, z);
      for (const fanZ of [z - 7.6, z + 7.6]) {
        const fanY = 6.1 + height * 0.5;
        campus.cylinder(paint.steel, 6.1, 6.1, 2.3, 17, fanY, fanZ, 'x', 10);
        campus.cylinder(paint.dark, 4.65, 4.65, 1.9, 18.2, fanY, fanZ, 'x', 10);
        campus.box(paint.steel, 0.8, 6.7, 1.8, 19.3, fanY, fanZ);
        campus.box(paint.steel, 0.8, 1.8, 6.7, 19.3, fanY, fanZ);
        campus.cylinder(paint.signal, 1.35, 1.35, 1.3, 19.8, fanY, fanZ, 'x', 8);
      }
      campus.box(paint.dark, 29, 19, 2.3, -8, height * 0.56 + 3.5, z + Math.sign(z) * 18.8);
      for (const x of [-17, -8, 1]) {
        campus.box(paint.steel, 5, 13.8, 1, x, height * 0.56 + 4.4, z + Math.sign(z) * 20.1);
        campus.box(paint.signal, 3.1, 10, 0.8, x, height * 0.56 + 4.4, z + Math.sign(z) * 20.8);
      }
      campus.cylinder(paint.dark, 10.6, 10.6, 2.8, -10, height + 10.7, z, 'y', 12);
      campus.ring(paint.steel, 8.5, 0.9, -10, height + 12.1, z);
      for (const offset of [-4, 0, 4]) {
        campus.box(paint.armor, 11.7, 0.85, 1.25, -10, height + 12.5, z + offset);
      }
      campus.box(utilityLight, 1.2, 1.7, 24, 17, height + 0.8, z);
    }

    for (const z of [-88, 88]) {
      for (const x of [-37, 36]) {
        campus.plate(paint.steel, 4.8, 9, 4.8, x, 8, z, 0.5);
        campus.box(paint.signal, 3.6, 1.1, 3.6, x, 12.9, z);
      }
    }
    campus.box(paint.armor, 1.5, 4, 160, -39, 7.8, 0);
    for (const z of [-23, 23]) {
      campus.plate(paint.steel, 13, 4.3, 16, -10, 83.3, z);
      campus.box(paint.dark, 9, 1, 11, -10, 85.8, z);
      for (const offset of [-3, 0, 3]) campus.box(paint.steel, 6.7, 1.1, 1.4, -10, 86.4, z + offset);
    }
    campus.cylinder(paint.steel, 1.8, 2.35, 12.2, -21, 87, 8);
    campus.globe(paint.signal, 2.2, 2, 2.2, -21, 93.8, 8);
    const root = new Group();
    const building = campus.group();
    if (isOpponent) building.rotation.y = Math.PI;
    root.add(building);
    return root;
  });
}

export function createSpawnModel(isOpponent: boolean) {
  return model(`spawn:${isOpponent}`, () => {
    const paint = palette(isOpponent);
    const portal = new Parts();
    portal.plate(paint.floor, 32, 3.6, 28, 0, 1.8, 0);
    portal.plate(paint.armor, 27, 2.8, 23, 0, 4.2, 0);
    portal.box(paint.signal, 21, 1.45, 1.5, 0, 4, 11.6);
    portal.ring(paint.dark, 12.4, 2.55, 0, 22, 0, 'z');
    portal.ring(paint.steel, 12.7, 1.42, 0, 22, 1.4, 'z');
    portal.ring(paint.steel, 12.7, 1.42, 0, 22, -1.4, 'z');
    portal.ring(paint.signal, 9.85, 1.7, 0, 22, 2, 'z');
    portal.ring(paint.signal, 9.85, 1.7, 0, 22, -2, 'z');
    for (const x of [-10.1, 10.1]) {
      portal.plate(paint.armor, 6.4, 12, 8.2, x, 10.7, 0);
      portal.box(paint.signal, 2.7, 8.2, 0.95, x, 11.1, 4.4);
    }
    portal.plate(paint.dark, 10.4, 5.1, 6.2, 0, 37.1, 0);
    portal.box(paint.signal, 7, 2.55, 0.95, 0, 37.6, 3.4);
    const root = new Group();
    const frame = portal.group();
    if (isOpponent) frame.rotation.y = Math.PI;
    root.add(frame);
    return root;
  });
}

export function disposeSceneModelCache() {
  for (const template of templates.values()) {
    template.traverse(object => {
      if (object instanceof Mesh) object.geometry.dispose();
    });
  }
  for (const surface of materials.values()) surface.dispose();
  templates.clear();
  materials.clear();
}
