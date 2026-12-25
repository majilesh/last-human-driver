import * as THREE from 'three';
import {
  BLOCK_STEP,
  CITY_BLOCKS,
  JUMP_RAMPS,
  ROAD_COORDS,
  ROAD_HALF,
  ROAD_WIDTH,
  SIDEWALK_OUTER,
  WATER_LEVEL,
  WORLD_BOUND,
  getTerrainHeight,
  getTerrainNormal,
} from './terrain';
import {
  createIntersectionTexture,
  createRoadTexture,
  createVictorianFacadeTexture,
  createYCSignTexture,
} from './textures';

export interface CityHandles {
  waterMesh: THREE.Mesh;
  updateWater: (time: number) => void;
}

// Deterministic seeded PRNG so SF layout is consistent and artistic
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildCity(scene: THREE.Scene): CityHandles {
  const rand = mulberry32(2036);

  buildSkyDome(scene);
  const waterHandles = buildBayWater(scene);
  buildTerrainMesh(scene);
  buildRoadsAndIntersections(scene);
  buildVictorianBlocks(scene, rand);
  buildLandmarksAndSkyline(scene);
  buildJumpRamps(scene);
  buildPalmsLampsAndBollards(scene, rand);

  return waterHandles;
}

function buildSkyDome(scene: THREE.Scene): void {
  const skyGeo = new THREE.SphereGeometry(1400, 32, 20);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color('#27477a') },
      midColor: { value: new THREE.Color('#d97d68') },
      horizonColor: { value: new THREE.Color('#ffd38e') },
      sunDir: { value: new THREE.Vector3(-0.72, 0.27, -0.64).normalize() },
    },
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 midColor;
      uniform vec3 horizonColor;
      uniform vec3 sunDir;
      varying vec3 vWorldDir;
      void main() {
        vec3 d = normalize(vWorldDir);
        float h = clamp(d.y, 0.0, 1.0);
        vec3 col = mix(horizonColor, midColor, smoothstep(0.0, 0.24, h));
        col = mix(col, topColor, smoothstep(0.20, 0.78, h));

        // Golden-hour sun disc & soft warm halo
        float sunAmt = max(dot(d, sunDir), 0.0);
        col += vec3(1.0, 0.78, 0.45) * pow(sunAmt, 10.0) * 0.42;
        col += vec3(1.0, 0.94, 0.76) * smoothstep(0.9965, 0.9992, sunAmt) * 1.4;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const sky = new THREE.Mesh(skyGeo, skyMat);
  scene.add(sky);
}

function buildBayWater(scene: THREE.Scene): CityHandles {
  const waterGeo = new THREE.PlaneGeometry(2400, 2400, 1, 1);
  waterGeo.rotateX(-Math.PI / 2);

  const waterMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(-0.72, 0.27, -0.64).normalize() },
      uDeepColor: { value: new THREE.Color('#1a5276') },
      uShallowColor: { value: new THREE.Color('#2c8c99') },
      uGoldColor: { value: new THREE.Color('#ffcf84') },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uDeepColor;
      uniform vec3 uShallowColor;
      uniform vec3 uGoldColor;
      varying vec3 vWorldPos;

      void main() {
        vec2 p = vWorldPos.xz * 0.028;
        float w1 = sin(p.x * 2.1 + uTime * 1.3) * cos(p.y * 1.7 - uTime * 0.9);
        float w2 = sin(p.x * 4.3 - p.y * 3.1 + uTime * 1.9);
        float ripple = (w1 + w2 * 0.5) * 0.5 + 0.5;

        vec3 col = mix(uDeepColor, uShallowColor, clamp(ripple * 0.65, 0.0, 1.0));

        // Sun glint shimmer across SF Bay
        vec3 n = normalize(vec3((w1 - w2) * 0.09, 1.0, (w1 + w2) * 0.09));
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        vec3 halfDir = normalize(uSunDir + viewDir);
        float spec = pow(max(dot(n, halfDir), 0.0), 42.0);
        col += uGoldColor * spec * 1.25;

        // Atmospheric distance blend into golden horizon
        float dist = length(vWorldPos.xz - cameraPosition.xz);
        float fogAmt = smoothstep(320.0, 1150.0, dist);
        col = mix(col, vec3(0.96, 0.76, 0.58), fogAmt * 0.85);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.position.y = WATER_LEVEL;
  scene.add(waterMesh);

  return {
    waterMesh,
    updateWater: (time: number) => {
      waterMat.uniforms.uTime.value = time;
    },
  };
}

function buildTerrainMesh(scene: THREE.Scene): void {
  const size = WORLD_BOUND * 2 + 24;
  const segs = 128;
  const geo = new THREE.PlaneGeometry(size, size, segs, segs);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const cConcrete = new THREE.Color('#d9d1c5');
  const cGrass = new THREE.Color('#7fa864');
  const cPlaza = new THREE.Color('#e2c9a6');
  const cSeawall = new THREE.Color('#9ea4ad');
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    let y = getTerrainHeight(x, z);

    // Taper outer waterfront cliff cleanly down into SF Bay
    const edgeDist = Math.max(Math.abs(x), Math.abs(z));
    if (edgeDist > WORLD_BOUND - 2) {
      const drop = Math.min(1, (edgeDist - (WORLD_BOUND - 2)) / 14);
      y = y * (1 - drop) + (WATER_LEVEL - 2.2) * drop;
    }
    pos.setY(i, y);

    if (edgeDist > WORLD_BOUND - 6) {
      tmp.copy(cSeawall);
    } else if (y > 9.5) {
      // Sunlit hillside grass tint on upper slopes
      tmp.copy(cConcrete).lerp(cGrass, Math.min(0.65, (y - 9.5) / 14));
    } else {
      tmp.copy(cConcrete);
    }

    // Warm stone tint on pedestrian plazas
    for (let b = 0; b < CITY_BLOCKS.length; b++) {
      const blk = CITY_BLOCKS[b];
      if (blk.isPlaza && x >= blk.minX - 2 && x <= blk.maxX + 2 && z >= blk.minZ - 2 && z <= blk.maxZ + 2) {
        tmp.copy(cPlaza);
        break;
      }
    }

    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.02,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  scene.add(mesh);
}

function buildRoadsAndIntersections(scene: THREE.Scene): void {
  const roadTex = createRoadTexture();
  const interTex = createIntersectionTexture();

  const roadMat = new THREE.MeshStandardMaterial({
    map: roadTex,
    roughness: 0.82,
    metalness: 0.08,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  const interMat = new THREE.MeshStandardMaterial({
    map: interTex,
    roughness: 0.78,
    metalness: 0.1,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });

  // Build draped road segments between intersections
  const segLen = BLOCK_STEP - ROAD_WIDTH; // 46 units between intersection edges
  const lengthSegs = 12;
  const widthSegs = 4;

  const makeDrapedRoad = (
    cx: number,
    cz: number,
    alongZ: boolean
  ): THREE.Mesh => {
    const geo = new THREE.PlaneGeometry(ROAD_WIDTH, segLen, widthSegs, lengthSegs);
    geo.rotateX(-Math.PI / 2);
    if (!alongZ) {
      geo.rotateY(Math.PI / 2);
    }
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const uv = geo.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const wx = pos.getX(i) + cx;
      const wz = pos.getZ(i) + cz;
      pos.setY(i, getTerrainHeight(wx, wz) + 0.09);
      uv.setY(i, uv.getY(i) * 2.2);
    }
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, roadMat);
    m.position.set(cx, 0, cz);
    m.receiveShadow = true;
    return m;
  };

  // North-South avenue segments
  for (let ix = 0; ix < ROAD_COORDS.length; ix++) {
    const rx = ROAD_COORDS[ix];
    for (let iz = 0; iz < ROAD_COORDS.length - 1; iz++) {
      const cz = (ROAD_COORDS[iz] + ROAD_COORDS[iz + 1]) * 0.5;
      scene.add(makeDrapedRoad(rx, cz, true));
    }
  }

  // East-West street segments
  for (let iz = 0; iz < ROAD_COORDS.length; iz++) {
    const rz = ROAD_COORDS[iz];
    for (let ix = 0; ix < ROAD_COORDS.length - 1; ix++) {
      const cx = (ROAD_COORDS[ix] + ROAD_COORDS[ix + 1]) * 0.5;
      scene.add(makeDrapedRoad(cx, rz, false));
    }
  }

  // Intersection squares draped cleanly over terrain
  for (let ix = 0; ix < ROAD_COORDS.length; ix++) {
    for (let iz = 0; iz < ROAD_COORDS.length; iz++) {
      const cx = ROAD_COORDS[ix];
      const cz = ROAD_COORDS[iz];
      const geo = new THREE.PlaneGeometry(ROAD_WIDTH + 0.2, ROAD_WIDTH + 0.2, 4, 4);
      geo.rotateX(-Math.PI / 2);
      const pos = geo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        const wx = pos.getX(i) + cx;
        const wz = pos.getZ(i) + cz;
        pos.setY(i, getTerrainHeight(wx, wz) + 0.11);
      }
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, interMat);
      mesh.position.set(cx, 0, cz);
      mesh.receiveShadow = true;
      scene.add(mesh);
    }
  }
}

function buildVictorianBlocks(scene: THREE.Scene, rand: () => number): void {
  const facadeTex = createVictorianFacadeTexture();
  const palette = [
    new THREE.Color('#f4a698'), // Coral sunset pink
    new THREE.Color('#9ad1b8'), // Mint Painted Lady
    new THREE.Color('#f7dc8c'), // Butter yellow
    new THREE.Color('#c9b5e6'), // SF Lavender
    new THREE.Color('#9bc7e6'), // Bay powder blue
    new THREE.Color('#f2be8c'), // Warm apricot
    new THREE.Color('#ede2d0'), // Cream Victorian
    new THREE.Color('#e28b79'), // Terracotta
  ];

  interface BldgSpec {
    x: number;
    y: number;
    z: number;
    w: number;
    h: number;
    d: number;
    color: THREE.Color;
    hasGable: boolean;
  }

  const specs: BldgSpec[] = [];

  for (const blk of CITY_BLOCKS) {
    if (blk.isPlaza) continue;

    // 2x2 sub-lots of charming SF Victorian rowhouses per city block
    const subW = (blk.maxX - blk.minX) * 0.5;
    const subD = (blk.maxZ - blk.minZ) * 0.5;

    for (let sx = 0; sx < 2; sx++) {
      for (let sz = 0; sz < 2; sz++) {
        const cx = blk.minX + subW * (sx + 0.5);
        const cz = blk.minZ + subD * (sz + 0.5);
        const w = subW - 1.8 - rand() * 1.4;
        const d = subD - 1.8 - rand() * 1.4;

        // Taller downtown mid-rises near NE, charming 3-story Victorians on the hills
        const isDowntown = cx > 60 && cz < -40;
        const h = isDowntown
          ? 24 + rand() * 26
          : 12 + rand() * 11;

        const baseY = getTerrainHeight(cx, cz) - 3.5; // Embed foundation cleanly into steep hillsides
        const color = isDowntown
          ? new THREE.Color().setHSL(0.58 + rand() * 0.06, 0.18, 0.72 + rand() * 0.14)
          : palette[Math.floor(rand() * palette.length)];

        specs.push({ x: cx, y: baseY, z: cz, w, h, d, color, hasGable: !isDowntown });
      }
    }
  }

  const bodyGeo = new THREE.BoxGeometry(1, 1, 1);
  const bodyMat = new THREE.MeshStandardMaterial({
    map: facadeTex,
    roughness: 0.78,
    metalness: 0.05,
  });

  const bodyInst = new THREE.InstancedMesh(bodyGeo, bodyMat, specs.length);
  bodyInst.castShadow = true;
  bodyInst.receiveShadow = true;

  // Decorative rooftop cornice / cap instanced mesh
  const roofGeo = new THREE.BoxGeometry(1.06, 1, 1.06);
  const roofMat = new THREE.MeshStandardMaterial({
    color: '#52494a',
    roughness: 0.85,
  });
  const roofInst = new THREE.InstancedMesh(roofGeo, roofMat, specs.length);
  roofInst.castShadow = true;
  roofInst.receiveShadow = true;

  const dummy = new THREE.Object3D();
  for (let i = 0; i < specs.length; i++) {
    const s = specs[i];
    dummy.position.set(s.x, s.y + s.h * 0.5, s.z);
    dummy.scale.set(s.w, s.h, s.d);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    bodyInst.setMatrixAt(i, dummy.matrix);
    bodyInst.setColorAt(i, s.color);

    dummy.position.set(s.x, s.y + s.h + 0.65, s.z);
    dummy.scale.set(s.w, 1.3, s.d);
    dummy.updateMatrix();
    roofInst.setMatrixAt(i, dummy.matrix);
  }
  bodyInst.instanceMatrix.needsUpdate = true;
  if (bodyInst.instanceColor) bodyInst.instanceColor.needsUpdate = true;
  roofInst.instanceMatrix.needsUpdate = true;

  scene.add(bodyInst, roofInst);
}

function buildLandmarksAndSkyline(scene: THREE.Scene): void {
  // 1. FERRY BUILDING & CLOCK TOWER (East waterfront near Checkpoint 1: x=192, z=-64)
  const ferryGroup = new THREE.Group();
  const ferryBaseY = getTerrainHeight(210, -64);
  ferryGroup.position.set(213, ferryBaseY, -64);

  const creamMat = new THREE.MeshStandardMaterial({ color: '#f3e7d3', roughness: 0.72 });
  const roofMat = new THREE.MeshStandardMaterial({ color: '#4d6073', roughness: 0.65 });
  const clockGlow = new THREE.MeshStandardMaterial({
    color: '#fff6d6',
    emissive: '#ffcf66',
    emissiveIntensity: 0.9,
  });

  // Main long colonnade hall
  const hall = new THREE.Mesh(new THREE.BoxGeometry(16, 14, 78), creamMat);
  hall.position.y = 7;
  hall.castShadow = true;
  hall.receiveShadow = true;
  ferryGroup.add(hall);

  // Iconic Clock Tower
  const tower = new THREE.Mesh(new THREE.BoxGeometry(10, 46, 10), creamMat);
  tower.position.y = 23;
  tower.castShadow = true;
  ferryGroup.add(tower);

  const spire = new THREE.Mesh(new THREE.ConeGeometry(6.5, 14, 4), roofMat);
  spire.position.y = 53;
  spire.rotation.y = Math.PI / 4;
  ferryGroup.add(spire);

  // Glowing clock faces (West-facing towards player + East-facing)
  const clockFace = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.4, 10.6, 20), clockGlow);
  clockFace.rotation.z = Math.PI / 2;
  clockFace.position.y = 38;
  ferryGroup.add(clockFace);

  scene.add(ferryGroup);

  // 2. DOGPATCH YC WAREHOUSE (South-East near Checkpoint 3: x=128, z=192)
  const ycGroup = new THREE.Group();
  const ycY = getTerrainHeight(128, 212);
  ycGroup.position.set(128, ycY, 212);

  const brickMat = new THREE.MeshStandardMaterial({ color: '#c45b3b', roughness: 0.85 });
  const ycBody = new THREE.Mesh(new THREE.BoxGeometry(44, 15, 22), brickMat);
  ycBody.position.y = 7.5;
  ycBody.castShadow = true;
  ycBody.receiveShadow = true;
  ycGroup.add(ycBody);

  const ycRoof = new THREE.Mesh(new THREE.CylinderGeometry(12, 12, 44, 3), roofMat);
  ycRoof.rotation.z = Math.PI / 2;
  ycRoof.rotation.x = Math.PI / 6;
  ycRoof.scale.set(0.55, 1, 1.08);
  ycRoof.position.y = 18.2;
  ycGroup.add(ycRoof);

  // Bold iconic Orange "Y DOGPATCH WAREHOUSE" sign facing North (-Z)
  const ycSignMat = new THREE.MeshStandardMaterial({
    map: createYCSignTexture(),
    emissive: '#ff5500',
    emissiveIntensity: 0.35,
    roughness: 0.4,
  });
  const ycSign = new THREE.Mesh(new THREE.PlaneGeometry(24, 12), ycSignMat);
  ycSign.position.set(0, 9.5, -11.3);
  ycSign.rotation.y = Math.PI;
  ycGroup.add(ycSign);

  // Glowing Orange "YC DOGPATCH" Entrance Arch spanning Drop 3!
  const archGlowMat = new THREE.MeshStandardMaterial({
    color: '#ff6600',
    emissive: '#ff5500',
    emissiveIntensity: 0.95,
    roughness: 0.25,
  });
  const archY = getTerrainHeight(128, 192);
  const archGroup = new THREE.Group();
  archGroup.position.set(128, archY, 192);

  for (const sx of [-11.5, 11.5]) {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(2.2, 13.5, 2.2), archGlowMat);
    pillar.position.set(sx, 6.75, 0);
    pillar.castShadow = true;
    archGroup.add(pillar);
  }
  const archTop = new THREE.Mesh(new THREE.BoxGeometry(25.2, 2.4, 2.6), archGlowMat);
  archTop.position.set(0, 14.2, 0);
  archGroup.add(archTop);

  const archBanner = new THREE.Mesh(new THREE.PlaneGeometry(18, 4.4), ycSignMat);
  archBanner.position.set(0, 14.2, -1.4);
  archBanner.rotation.y = Math.PI;
  const archBannerBack = new THREE.Mesh(new THREE.PlaneGeometry(18, 4.4), ycSignMat);
  archBannerBack.position.set(0, 14.2, 1.4);
  archGroup.add(archBanner, archBannerBack);
  scene.add(archGroup);

  scene.add(ycGroup);

  // 3. LOMBARD HILL STEEP ZIG-ZAG PLANTERS & HYDRANGEA TERRACES (around (-64, -64))
  const flowerColors = [0xff4f8b, 0xff9f45, 0xffe066, 0xb266ff, 0xff5c77, 0x7be0ff];
  const brickPlanterMat = new THREE.MeshStandardMaterial({ color: '#b54c3b', roughness: 0.88 });
  const zigOffsets: [number, number][] = [
    [-12.5, -18], [12.5, -12],
    [-12.5, -4],  [12.5, 4],
    [-12.5, 12],  [12.5, 18],
  ];
  for (let i = 0; i < zigOffsets.length; i++) {
    const [ox, oz] = zigOffsets[i];
    const fx = -64 + ox;
    const fz = -64 + oz;
    const fy = getTerrainHeight(fx, fz);
    const planter = new THREE.Mesh(new THREE.BoxGeometry(7.2, 2.1, 4.8), brickPlanterMat);
    planter.position.set(fx, fy + 0.8, fz);
    planter.rotation.y = i % 2 === 0 ? 0.28 : -0.28;
    planter.castShadow = true;
    scene.add(planter);

    for (const bx of [-1.8, 0, 1.8]) {
      const bush = new THREE.Mesh(
        new THREE.DodecahedronGeometry(1.75, 1),
        new THREE.MeshStandardMaterial({ color: flowerColors[(i + Math.abs(Math.round(bx))) % flowerColors.length], roughness: 0.65 })
      );
      bush.position.set(fx + bx, fy + 2.35, fz);
      bush.scale.set(1.15, 0.72, 1.15);
      scene.add(bush);
    }
  }

  // 4. DISTANT SF SKYLINE SILHOUETTE (Salesforce Tower + Transamerica Pyramid + Bay Bridge)
  const skylineGroup = new THREE.Group();
  const glassMat = new THREE.MeshStandardMaterial({
    color: '#7da1bf',
    emissive: '#ff9f66',
    emissiveIntensity: 0.16,
    roughness: 0.25,
    metalness: 0.6,
  });

  // Salesforce-style tapered glass obelisk
  const sfTower = new THREE.Mesh(new THREE.CylinderGeometry(10, 16, 165, 12), glassMat);
  sfTower.position.set(170, 72, -265);
  skylineGroup.add(sfTower);
  const sfCrown = new THREE.Mesh(
    new THREE.CylinderGeometry(9.5, 10.2, 14, 12),
    new THREE.MeshStandardMaterial({
      color: '#ffcf86',
      emissive: '#ff8a47',
      emissiveIntensity: 0.85,
    })
  );
  sfCrown.position.set(170, 152, -265);
  skylineGroup.add(sfCrown);

  // Transamerica Pyramid silhouette
  const pyramid = new THREE.Mesh(new THREE.ConeGeometry(16, 138, 4), creamMat);
  pyramid.position.set(78, 62, -278);
  pyramid.rotation.y = Math.PI / 4;
  skylineGroup.add(pyramid);

  // Supporting downtown towers
  const towerCoords: [number, number, number, number][] = [
    [122, -272, 18, 96],
    [146, -288, 20, 118],
    [42, -284, 16, 86],
    [206, -280, 18, 84],
  ];
  for (const [tx, tz, tw, th] of towerCoords) {
    const t = new THREE.Mesh(new THREE.BoxGeometry(tw, th, tw), glassMat);
    t.position.set(tx, th * 0.5 - 6, tz);
    skylineGroup.add(t);
  }

  // Distant Golden Gate Bridge (International Orange towers + sweeping red suspension cables!)
  const ggbMat = new THREE.MeshStandardMaterial({
    color: '#d9482e',
    roughness: 0.55,
  });
  const ggbCableMat = new THREE.MeshStandardMaterial({
    color: '#e55436',
    emissive: '#7a1f10',
    emissiveIntensity: 0.25,
    roughness: 0.5,
  });
  const ggbGroup = new THREE.Group();
  ggbGroup.position.set(-300, WATER_LEVEL, -430);
  ggbGroup.rotation.y = 0.42;

  for (const offset of [-90, 90]) {
    const leftLeg = new THREE.Mesh(new THREE.BoxGeometry(6, 118, 6), ggbMat);
    leftLeg.position.set(offset, 59, -11);
    const rightLeg = new THREE.Mesh(new THREE.BoxGeometry(6, 118, 6), ggbMat);
    rightLeg.position.set(offset, 59, 11);
    const crossTop = new THREE.Mesh(new THREE.BoxGeometry(5, 6, 28), ggbMat);
    crossTop.position.set(offset, 110, 0);
    const crossMid = new THREE.Mesh(new THREE.BoxGeometry(5, 5, 28), ggbMat);
    crossMid.position.set(offset, 80, 0);
    const crossLow = new THREE.Mesh(new THREE.BoxGeometry(5, 5, 28), ggbMat);
    crossLow.position.set(offset, 52, 0);
    ggbGroup.add(leftLeg, rightLeg, crossTop, crossMid, crossLow);
  }
  const deck = new THREE.Mesh(new THREE.BoxGeometry(420, 5, 24), ggbMat);
  deck.position.y = 32;
  ggbGroup.add(deck);

  // Sweeping catenary red main suspension cables + vertical suspender cables!
  for (const zSide of [-11, 11]) {
    const mainCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-210, 34, zSide),
      new THREE.Vector3(-150, 62, zSide),
      new THREE.Vector3(-90, 115, zSide),
      new THREE.Vector3(0, 44, zSide),
      new THREE.Vector3(90, 115, zSide),
      new THREE.Vector3(150, 62, zSide),
      new THREE.Vector3(210, 34, zSide),
    ]);
    const cableGeo = new THREE.TubeGeometry(mainCurve, 44, 1.45, 6, false);
    ggbGroup.add(new THREE.Mesh(cableGeo, ggbCableMat));

    // Vertical suspender cables every 18 units
    for (let sx = -180; sx <= 180; sx += 18) {
      if (Math.abs(Math.abs(sx) - 90) < 8) continue;
      const t = (sx + 210) / 420;
      const pt = mainCurve.getPoint(t);
      const h = Math.max(4, pt.y - 32);
      const susp = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, h, 4), ggbCableMat);
      susp.position.set(sx, 32 + h * 0.5, zSide);
      ggbGroup.add(susp);
    }
  }

  skylineGroup.add(ggbGroup);

  scene.add(skylineGroup);
}

function buildJumpRamps(scene: THREE.Scene): void {
  const woodMat = new THREE.MeshStandardMaterial({
    color: '#d98c3f',
    roughness: 0.78,
  });
  const stripeMat = new THREE.MeshStandardMaterial({
    color: '#ffbe3d',
    emissive: '#ff6a00',
    emissiveIntensity: 0.65,
    roughness: 0.35,
  });
  const railMat = new THREE.MeshStandardMaterial({
    color: '#ff4f33',
    emissive: '#ff2b11',
    emissiveIntensity: 0.35,
    roughness: 0.5,
  });

  const up = new THREE.Vector3(0, 1, 0);
  const normal = new THREE.Vector3();

  for (const r of JUMP_RAMPS) {
    const group = new THREE.Group();
    const y = getTerrainHeight(r.x, r.z);
    group.position.set(r.x, y, r.z);

    // Wedge ramp geometry (sloped upwards in +Z local space)
    const deck = new THREE.Mesh(new THREE.BoxGeometry(r.width, 0.35, r.length), woodMat);
    deck.position.set(0, 1.15, 0);
    deck.rotation.x = -0.24;
    deck.castShadow = true;
    deck.receiveShadow = true;
    group.add(deck);

    // Glowing orange-gold launch chevron bars painted across deck
    for (const cz of [-2.4, 0, 2.4]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(r.width * 0.72, 0.08, 0.65), stripeMat);
      bar.position.set(0, 1.36 + cz * 0.24, cz);
      bar.rotation.x = -0.24;
      group.add(bar);
    }

    // Side safety rails & support struts
    for (const sx of [-r.width * 0.48, r.width * 0.48]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.55, r.length), railMat);
      rail.position.set(sx, 1.38, 0);
      rail.rotation.x = -0.24;
      group.add(rail);

      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.4, 2.4, 0.4), woodMat);
      leg.position.set(sx, 1.1, r.length * 0.44);
      group.add(leg);
    }

    getTerrainNormal(r.x, r.z, normal);
    const alignQ = new THREE.Quaternion().setFromUnitVectors(up, normal);
    const yawQ = new THREE.Quaternion().setFromAxisAngle(up, Math.atan2(r.dirX, r.dirZ));
    group.quaternion.copy(alignQ).multiply(yawQ);

    scene.add(group);
  }
}

function buildPalmsLampsAndBollards(scene: THREE.Scene, rand: () => number): void {
  const palmPositions: [number, number, number][] = [];
  const lampPositions: [number, number][] = [];
  const bollardPositions: [number, number][] = [];

  // Embarcadero waterfront palm boulevard + main avenue palms
  for (let z = -190; z <= 190; z += 22) {
    palmPositions.push([203.5, z, 0.9 + rand() * 0.35]);
    if (Math.abs(z % 64) > 12) {
      palmPositions.push([180.5, z, 0.85 + rand() * 0.3]);
    }
  }

  // Sidewalk palms & streetlamps at city block corners
  for (const blk of CITY_BLOCKS) {
    const corners: [number, number][] = [
      [blk.minX - 1.6, blk.minZ - 1.6],
      [blk.maxX + 1.6, blk.minZ - 1.6],
      [blk.minX - 1.6, blk.maxZ + 1.6],
      [blk.maxX + 1.6, blk.maxZ + 1.6],
    ];
    for (let i = 0; i < corners.length; i++) {
      const [cx, cz] = corners[i];
      if (i % 2 === 0) {
        lampPositions.push([cx, cz]);
      } else {
        palmPositions.push([cx, cz, 0.8 + rand() * 0.35]);
      }
    }

    // Pedestrian plaza bollards!
    if (blk.isPlaza) {
      for (let x = blk.minX; x <= blk.maxX; x += 6) {
        bollardPositions.push([x, blk.minZ - 1.2], [x, blk.maxZ + 1.2]);
      }
      for (let z = blk.minZ + 6; z <= blk.maxZ - 6; z += 6) {
        bollardPositions.push([blk.minX - 1.2, z], [blk.maxX + 1.2, z]);
      }
    }
  }

  // Instanced Curved Palm Trunks & 7-Frond Arched Palm Crowns!
  const trunkCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0.35, 3.2, 0.12),
    new THREE.Vector3(0.85, 6.6, 0.2),
    new THREE.Vector3(1.15, 9.6, 0.25),
  ]);
  const trunkGeo = new THREE.TubeGeometry(trunkCurve, 8, 0.34, 6, false);
  const trunkMat = new THREE.MeshStandardMaterial({ color: '#7f5b43', roughness: 0.92 });

  // Build 7 arched low-poly palm fronds merged into a single crown BufferGeometry!
  const frondCount = 7;
  const frondPositions: number[] = [];
  const frondNormals: number[] = [];
  for (let f = 0; f < frondCount; f++) {
    const ang = (f / frondCount) * Math.PI * 2;
    const cosA = Math.cos(ang);
    const sinA = Math.sin(ang);
    const perpX = -sinA;
    const perpZ = cosA;

    // 3 arched segments per frond blade (6 triangles per frond)
    const pts: [number, number, number][] = [
      [0, 0, 0.25],
      [1.35, 0.72, 0.58],
      [2.85, 0.38, 0.44],
      [4.2, -0.75, 0.05],
    ];
    for (let s = 0; s < pts.length - 1; s++) {
      const [r0, y0, w0] = pts[s];
      const [r1, y1, w1] = pts[s + 1];
      const p0L = [cosA * r0 - perpX * w0, y0, sinA * r0 - perpZ * w0];
      const p0R = [cosA * r0 + perpX * w0, y0, sinA * r0 + perpZ * w0];
      const p1L = [cosA * r1 - perpX * w1, y1, sinA * r1 - perpZ * w1];
      const p1R = [cosA * r1 + perpX * w1, y1, sinA * r1 + perpZ * w1];

      // Two triangles (double-sided material handles underside cleanly)
      frondPositions.push(
        p0L[0], p0L[1], p0L[2],
        p1L[0], p1L[1], p1L[2],
        p1R[0], p1R[1], p1R[2],
        p0L[0], p0L[1], p0L[2],
        p1R[0], p1R[1], p1R[2],
        p0R[0], p0R[1], p0R[2]
      );
      for (let k = 0; k < 6; k++) frondNormals.push(0, 1, 0);
    }
  }
  const crownGeo = new THREE.BufferGeometry();
  crownGeo.setAttribute('position', new THREE.Float32BufferAttribute(frondPositions, 3));
  crownGeo.setAttribute('normal', new THREE.Float32BufferAttribute(frondNormals, 3));
  crownGeo.computeVertexNormals();
  const crownMat = new THREE.MeshStandardMaterial({
    color: '#4e9c53',
    roughness: 0.72,
    side: THREE.DoubleSide,
  });

  const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, palmPositions.length);
  const crownInst = new THREE.InstancedMesh(crownGeo, crownMat, palmPositions.length);
  trunkInst.castShadow = true;
  crownInst.castShadow = true;

  const dummy = new THREE.Object3D();
  for (let i = 0; i < palmPositions.length; i++) {
    const [px, pz, scale] = palmPositions[i];
    const py = getTerrainHeight(px, pz);
    const yaw = rand() * Math.PI * 2;
    dummy.position.set(px, py, pz);
    dummy.rotation.set(0, yaw, 0);
    dummy.scale.set(scale, scale, scale);
    dummy.updateMatrix();
    trunkInst.setMatrixAt(i, dummy.matrix);

    // Place 7-frond arched crown right at the curved tip of the trunk
    const tipX = px + (Math.cos(-yaw) * 1.15 - Math.sin(-yaw) * 0.25) * scale;
    const tipZ = pz + (Math.sin(-yaw) * 1.15 + Math.cos(-yaw) * 0.25) * scale;
    dummy.position.set(tipX, py + 9.6 * scale, tipZ);
    dummy.rotation.set(0, yaw, 0);
    dummy.scale.set(scale, scale, scale);
    dummy.updateMatrix();
    crownInst.setMatrixAt(i, dummy.matrix);
  }
  trunkInst.instanceMatrix.needsUpdate = true;
  crownInst.instanceMatrix.needsUpdate = true;
  scene.add(trunkInst, crownInst);

  // Instanced Streetlamps
  const poleGeo = new THREE.CylinderGeometry(0.14, 0.2, 8.2, 6);
  const poleMat = new THREE.MeshStandardMaterial({ color: '#3b4454', metalness: 0.5, roughness: 0.5 });
  const globeGeo = new THREE.SphereGeometry(0.45, 8, 8);
  const globeMat = new THREE.MeshStandardMaterial({
    color: '#fff3cc',
    emissive: '#ffbe55',
    emissiveIntensity: 0.9,
  });

  const poleInst = new THREE.InstancedMesh(poleGeo, poleMat, lampPositions.length);
  const globeInst = new THREE.InstancedMesh(globeGeo, globeMat, lampPositions.length);
  for (let i = 0; i < lampPositions.length; i++) {
    const [lx, lz] = lampPositions[i];
    const ly = getTerrainHeight(lx, lz);
    dummy.position.set(lx, ly + 4.1, lz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    poleInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(lx, ly + 8.3, lz);
    dummy.updateMatrix();
    globeInst.setMatrixAt(i, dummy.matrix);
  }
  poleInst.instanceMatrix.needsUpdate = true;
  globeInst.instanceMatrix.needsUpdate = true;
  scene.add(poleInst, globeInst);

  // Instanced Pedestrian Plaza Bollards (with glowing cyan safety rings!)
  const bolGeo = new THREE.CylinderGeometry(0.24, 0.28, 1.35, 8);
  const bolMat = new THREE.MeshStandardMaterial({ color: '#dde5ee', metalness: 0.4, roughness: 0.4 });
  const bolInst = new THREE.InstancedMesh(bolGeo, bolMat, bollardPositions.length);
  bolInst.castShadow = true;
  for (let i = 0; i < bollardPositions.length; i++) {
    const [bx, bz] = bollardPositions[i];
    const by = getTerrainHeight(bx, bz);
    dummy.position.set(bx, by + 0.65, bz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    bolInst.setMatrixAt(i, dummy.matrix);
  }
  bolInst.instanceMatrix.needsUpdate = true;
  scene.add(bolInst);

  // Guard against unused import warnings
  void ROAD_HALF;
  void SIDEWALK_OUTER;
}
