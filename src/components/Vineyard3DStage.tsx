import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export type StagePhase = 'empty' | 'filling' | 'fermenting' | 'matured' | 'pouring';

interface Vineyard3DStageProps {
  phase: StagePhase;
  daysPassed: number;
  spinCount: number;
  glassFill: number; // 0 to 1
  isPouring: boolean;
  confettiTrigger: number;
  reducedMotion: boolean;
  onJarClick: () => void;
  onGlassClick: () => void;
}

// Pre-allocated math helpers (zero GC inside animation loop)
const _dummy = new THREE.Object3D();
const _color = new THREE.Color();
const _mustColor = new THREE.Color('#8B5CF6');
const _berryColor = new THREE.Color('#C026D3');
const _wineColor = new THREE.Color('#E11D48');

interface GrapeTarget {
  x: number;
  y: number;
  z: number;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  rotX: number;
  rotY: number;
  delay: number;
  color: THREE.Color;
}

function buildGrapeTargets(): GrapeTarget[] {
  const palette = ['#7C3AED', '#9333EA', '#6D28D9', '#A855F7', '#C026D3'];
  const layers = [
    { y: 0.25, count: 8, radius: 0.62 },
    { y: 0.56, count: 9, radius: 0.64 },
    { y: 0.88, count: 8, radius: 0.62 },
    { y: 1.2, count: 7, radius: 0.58 },
    { y: 1.5, count: 5, radius: 0.44 },
  ];

  const targets: GrapeTarget[] = [];
  let idx = 0;

  // Center core grapes + ring grapes per layer
  layers.forEach((layer, layerIdx) => {
    // Center grape
    targets.push({
      x: (layerIdx % 2 === 0 ? 0.05 : -0.05),
      y: layer.y,
      z: (layerIdx % 2 === 0 ? -0.04 : 0.04),
      scaleX: 0.22,
      scaleY: 0.24,
      scaleZ: 0.22,
      rotX: layerIdx * 0.4,
      rotY: layerIdx * 0.8,
      delay: idx * 0.025,
      color: new THREE.Color(palette[idx % palette.length]),
    });
    idx++;

    for (let i = 0; i < layer.count - 1; i++) {
      const angle = (i / (layer.count - 1)) * Math.PI * 2 + layerIdx * 0.45;
      const r = layer.radius * (0.86 + ((i % 3) * 0.06));
      targets.push({
        x: Math.cos(angle) * r,
        y: layer.y + ((i % 2 === 0 ? 1 : -1) * 0.03),
        z: Math.sin(angle) * r,
        scaleX: 0.2 + (i % 3) * 0.014,
        scaleY: 0.22 + (i % 2) * 0.015,
        scaleZ: 0.2 + (i % 3) * 0.014,
        rotX: (i * 0.7) % Math.PI,
        rotY: angle,
        delay: idx * 0.025,
        color: new THREE.Color(palette[(idx + i) % palette.length]),
      });
      idx++;
    }
  });

  return targets;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(128, 128, 12, 128, 128, 124);
    grad.addColorStop(0, 'rgba(76, 29, 75, 0.34)');
    grad.addColorStop(0.55, 'rgba(76, 29, 75, 0.14)');
    grad.addColorStop(1, 'rgba(76, 29, 75, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createJarBadgeTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Warm cream sticker circle with playful border
    ctx.clearRect(0, 0, 256, 256);
    ctx.fillStyle = '#FFFDF9';
    ctx.beginPath();
    ctx.arc(128, 128, 114, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#7C3AED';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(128, 128, 102, 0, Math.PI * 2);
    ctx.stroke();

    // Cute minimal grape bunch icon
    const dots = [
      [108, 104],
      [128, 104],
      [148, 104],
      [118, 126],
      [138, 126],
      [128, 148],
    ];
    dots.forEach(([x, y], i) => {
      ctx.fillStyle = i % 2 === 0 ? '#7C3AED' : '#A855F7';
      ctx.beginPath();
      ctx.arc(x, y, 13, 0, Math.PI * 2);
      ctx.fill();
    });

    // Cute green stem/leaf
    ctx.fillStyle = '#10B981';
    ctx.beginPath();
    ctx.ellipse(134, 78, 18, 8, -0.45, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createSkyBackgroundTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 0, 512);
    grad.addColorStop(0, '#CFE9FF');
    grad.addColorStop(0.38, '#FFE7CC');
    grad.addColorStop(0.72, '#FFF3DE');
    grad.addColorStop(1, '#FCE7F3');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 512);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createPicnicTableTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Base warm cream cloth
    ctx.fillStyle = '#FFF7EB';
    ctx.fillRect(0, 0, 512, 512);

    // Cheerful berry-coral & lavender gingham stripes
    const step = 32;
    ctx.fillStyle = 'rgba(244, 63, 94, 0.14)';
    for (let x = 0; x < 512; x += step * 2) {
      ctx.fillRect(x, 0, step, 512);
    }
    ctx.fillStyle = 'rgba(244, 63, 94, 0.14)';
    for (let y = 0; y < 512; y += step * 2) {
      ctx.fillRect(0, y, 512, step);
    }

    // Subtle sunny gold accent pin-stripes
    ctx.fillStyle = 'rgba(245, 158, 11, 0.12)';
    for (let x = step; x < 512; x += step * 2) {
      ctx.fillRect(x + 14, 0, 3, 512);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function Vineyard3DStage({
  phase,
  daysPassed,
  spinCount,
  glassFill,
  isPouring,
  confettiTrigger,
  reducedMotion,
  onJarClick,
  onGlassClick,
}: Vineyard3DStageProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);

  // Store latest props in refs so WebGL loop stays isolated from React re-renders
  const stateRef = useRef({
    phase,
    daysPassed,
    spinCount,
    glassFill,
    isPouring,
    confettiTrigger,
    reducedMotion,
  });
  stateRef.current = {
    phase,
    daysPassed,
    spinCount,
    glassFill,
    isPouring,
    confettiTrigger,
    reducedMotion,
  };

  const callbacksRef = useRef({ onJarClick, onGlassClick });
  callbacksRef.current = { onJarClick, onGlassClick };

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    // 1. Software WebGL probe
    const isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas').getContext('webgl2');
        if (!probe) return true;
        const ext = probe.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
        const gpu = String(probe.getParameter(param));
        probe.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    const width = container.clientWidth || 800;
    const height = container.clientHeight || 520;

    const scene = new THREE.Scene();
    const skyTex = createSkyBackgroundTexture();
    scene.background = skyTex;
    scene.fog = new THREE.FogExp2('#FFF1DC', 0.018);

    const camera = new THREE.PerspectiveCamera(35, width / height, 0.1, 100);
    const updateCameraDistance = (w: number, h: number) => {
      const aspect = w / Math.max(h, 1);
      camera.aspect = aspect;
      const zDist =
        aspect < 1.15 ? Math.max(9.2, 7.6 / Math.max(aspect, 0.55)) : 7.4;
      camera.position.set(0, 2.35, zDist);
      camera.lookAt(0, 1.25, 0);
      camera.updateProjectionMatrix();
    };
    updateCameraDistance(width, height);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(
      isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2)
    );
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);

    // 2. Studio RoomEnvironment for sparkling glass & glossy grapes
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTexture = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTexture;
    pmremGenerator.dispose();

    // 3. Cheerful 3-Point Sunlit Lighting
    const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0xfde68a, 1.1);
    hemiLight.position.set(0, 10, 0);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff7ed, 2.1);
    keyLight.position.set(4.5, 8.5, 5.5);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 22;
    keyLight.shadow.camera.left = -4;
    keyLight.shadow.camera.right = 4;
    keyLight.shadow.camera.top = 4;
    keyLight.shadow.camera.bottom = -4;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xfef08a, 0.9);
    rimLight.position.set(-4.5, 4.5, -4);
    scene.add(rimLight);

    // Track disposable resources
    const disposables: Array<{ dispose: () => void }> = [envTexture, skyTex];

    // 4. Cheerful Gingham Picnic Tabletop + Rolling Meadow Hills + Clouds
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const picnicTex = createPicnicTableTexture(maxAniso);
    const tableGeo = new THREE.CylinderGeometry(7.2, 7.4, 0.36, 64);
    const tableSideMat = new THREE.MeshStandardMaterial({
      color: '#E7B98A',
      roughness: 0.65,
      metalness: 0.02,
    });
    const tableTopMat = new THREE.MeshStandardMaterial({
      map: picnicTex,
      roughness: 0.82,
      metalness: 0.0,
    });
    const tableMesh = new THREE.Mesh(tableGeo, [
      tableSideMat,
      tableTopMat,
      tableSideMat,
    ]);
    tableMesh.position.y = -0.18;
    tableMesh.receiveShadow = true;
    scene.add(tableMesh);
    disposables.push(picnicTex, tableGeo, tableSideMat, tableTopMat);

    // Rolling sunny vineyard hills behind the table
    const hillGeo = new THREE.SphereGeometry(6.5, 32, 20);
    const hillMatLeft = new THREE.MeshStandardMaterial({
      color: '#9BE3B4',
      roughness: 0.9,
      metalness: 0,
    });
    const hillMatRight = new THREE.MeshStandardMaterial({
      color: '#7DD49D',
      roughness: 0.9,
      metalness: 0,
    });
    const hillLeft = new THREE.Mesh(hillGeo, hillMatLeft);
    hillLeft.scale.set(1.6, 0.42, 0.9);
    hillLeft.position.set(-4.5, -2.1, -9.5);
    const hillRight = new THREE.Mesh(hillGeo, hillMatRight);
    hillRight.scale.set(1.8, 0.48, 0.95);
    hillRight.position.set(4.8, -2.0, -11.2);
    scene.add(hillLeft, hillRight);
    disposables.push(hillGeo, hillMatLeft, hillMatRight);

    // Warm Golden Sun + Halo
    const sunGeo = new THREE.SphereGeometry(0.68, 24, 24);
    const sunMat = new THREE.MeshBasicMaterial({ color: '#FDE047' });
    const sunMesh = new THREE.Mesh(sunGeo, sunMat);
    sunMesh.position.set(-5.2, 4.1, -11.5);
    const sunHaloGeo = new THREE.SphereGeometry(1.05, 24, 24);
    const sunHaloMat = new THREE.MeshBasicMaterial({
      color: '#FEF08A',
      transparent: true,
      opacity: 0.35,
    });
    const sunHalo = new THREE.Mesh(sunHaloGeo, sunHaloMat);
    sunHalo.position.copy(sunMesh.position);
    scene.add(sunMesh, sunHalo);
    disposables.push(sunGeo, sunMat, sunHaloGeo, sunHaloMat);

    // 3 Fluffy Drifting 3D Clouds
    const cloudGeo = new THREE.SphereGeometry(0.45, 16, 14);
    const cloudMat = new THREE.MeshStandardMaterial({
      color: '#FFFFFF',
      roughness: 0.92,
      metalness: 0,
    });
    const clouds: Array<{ group: THREE.Group; baseX: number; speed: number }> = [];
    const cloudConfigs = [
      { x: -3.2, y: 3.35, z: -9.5, scale: 1.0, speed: 0.14 },
      { x: 2.6, y: 3.65, z: -10.8, scale: 1.18, speed: 0.1 },
      { x: 5.8, y: 2.95, z: -8.6, scale: 0.85, speed: 0.18 },
    ];
    cloudConfigs.forEach((cfg) => {
      const cGroup = new THREE.Group();
      const puffs = [
        [0, 0, 0, 1.0],
        [-0.44, -0.08, 0.05, 0.78],
        [0.46, -0.06, 0.04, 0.82],
        [0.16, 0.22, -0.05, 0.72],
      ];
      puffs.forEach(([px, py, pz, ps]) => {
        const puff = new THREE.Mesh(cloudGeo, cloudMat);
        puff.position.set(px, py, pz);
        puff.scale.setScalar(ps);
        cGroup.add(puff);
      });
      cGroup.position.set(cfg.x, cfg.y, cfg.z);
      cGroup.scale.setScalar(cfg.scale);
      scene.add(cGroup);
      clouds.push({ group: cGroup, baseX: cfg.x, speed: cfg.speed });
    });
    disposables.push(cloudGeo, cloudMat);

    // 18 Floating Golden Sunlit Sparkle Motes
    const moteCount = 18;
    const moteGeo = new THREE.SphereGeometry(0.028, 8, 8);
    const moteMat = new THREE.MeshBasicMaterial({
      color: '#FBBF24',
      transparent: true,
      opacity: 0.6,
    });
    const moteMesh = new THREE.InstancedMesh(moteGeo, moteMat, moteCount);
    moteMesh.frustumCulled = false;
    scene.add(moteMesh);
    disposables.push(moteGeo, moteMat);
    const moteSeeds = Array.from({ length: moteCount }, (_, i) => ({
      x: ((i % 6) - 2.5) * 1.35 + (Math.random() - 0.5) * 0.4,
      y: 0.45 + (i % 5) * 0.52,
      z: -1.6 + (i % 3) * 0.9,
      speed: 0.5 + (i % 4) * 0.18,
      phase: i * 0.7,
    }));

    const shadowTex = createContactShadowTexture();
    const shadowPlaneGeo = new THREE.PlaneGeometry(2.6, 2.6);
    const jarShadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.8,
    });
    const jarShadowMesh = new THREE.Mesh(shadowPlaneGeo, jarShadowMat);
    jarShadowMesh.rotation.x = -Math.PI / 2;
    jarShadowMesh.position.y = 0.006;
    scene.add(jarShadowMesh);

    const glassShadowGeo = new THREE.PlaneGeometry(1.75, 1.75);
    const glassShadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.7,
    });
    const glassShadowMesh = new THREE.Mesh(glassShadowGeo, glassShadowMat);
    glassShadowMesh.rotation.x = -Math.PI / 2;
    glassShadowMesh.position.set(1.45, 0.006, 0);
    glassShadowMesh.visible = false;
    scene.add(glassShadowMesh);
    disposables.push(shadowTex, shadowPlaneGeo, jarShadowMat, glassShadowGeo, glassShadowMat);

    // ------------------------------------------------------------------
    // 5. 3D FERMENTATION JAR (Composite Multi-Part Group)
    // ------------------------------------------------------------------
    const jarRoot = new THREE.Group();
    jarRoot.position.set(0, 0, 0);
    scene.add(jarRoot);

    const jarSpinGroup = new THREE.Group();
    jarRoot.add(jarSpinGroup);

    // 5a. Outer 3D Glass Jar Lathe
    const jarProfile = [
      new THREE.Vector2(0.0, 0.02),
      new THREE.Vector2(0.76, 0.02),
      new THREE.Vector2(0.95, 0.14),
      new THREE.Vector2(1.0, 0.34),
      new THREE.Vector2(1.0, 1.56),
      new THREE.Vector2(0.92, 1.82),
      new THREE.Vector2(0.64, 2.02),
      new THREE.Vector2(0.62, 2.24),
      new THREE.Vector2(0.7, 2.31),
      new THREE.Vector2(0.66, 2.38),
      new THREE.Vector2(0.56, 2.38),
      new THREE.Vector2(0.55, 2.15),
    ];
    const jarGlassGeo = new THREE.LatheGeometry(jarProfile, 48);
    const jarGlassMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.06,
      metalness: 0.0,
      transmission: isSoftwareGl ? 0 : 0.9,
      transparent: true,
      opacity: isSoftwareGl ? 0.32 : 1,
      ior: 1.5,
      thickness: 0.4,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const jarGlassMesh = new THREE.Mesh(jarGlassGeo, jarGlassMat);
    jarGlassMesh.renderOrder = 6;
    jarGlassMesh.castShadow = true;
    jarSpinGroup.add(jarGlassMesh);
    disposables.push(jarGlassGeo, jarGlassMat);

    // 5b. 8 Vertical Glass Flutes/Ribs so 3D rotation is unmistakably volumetric
    const ribGeo = new THREE.CapsuleGeometry(0.028, 1.08, 4, 8);
    const ribMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.08,
      transparent: true,
      opacity: isSoftwareGl ? 0.28 : 0.42,
      clearcoat: 1.0,
      depthWrite: false,
    });
    for (let i = 0; i < 8; i++) {
      const angle = (i / 8) * Math.PI * 2;
      const rib = new THREE.Mesh(ribGeo, ribMat);
      rib.position.set(Math.cos(angle) * 1.005, 0.96, Math.sin(angle) * 1.005);
      rib.renderOrder = 7;
      jarSpinGroup.add(rib);
    }
    disposables.push(ribGeo, ribMat);

    // 5c. Cheerful Curved Badge on the front of the Jar (moves with 3D spin!)
    const badgeTex = createJarBadgeTexture(maxAniso);
    const badgeGeo = new THREE.CylinderGeometry(
      1.018,
      1.018,
      0.56,
      24,
      1,
      true,
      -0.28,
      0.56
    );
    const badgeMat = new THREE.MeshStandardMaterial({
      map: badgeTex,
      transparent: true,
      roughness: 0.45,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const badgeMesh = new THREE.Mesh(badgeGeo, badgeMat);
    badgeMesh.position.y = 0.96;
    badgeMesh.renderOrder = 8;
    jarSpinGroup.add(badgeMesh);
    disposables.push(badgeTex, badgeGeo, badgeMat);

    // 5d. Playful Berry-Pink Ribbon Collar + Cute Bow around Jar Neck
    const ribbonMat = new THREE.MeshStandardMaterial({
      color: '#F43F5E',
      roughness: 0.42,
      metalness: 0.05,
    });
    const collarGeo = new THREE.TorusGeometry(0.65, 0.045, 12, 36);
    const collarMesh = new THREE.Mesh(collarGeo, ribbonMat);
    collarMesh.rotation.x = Math.PI / 2;
    collarMesh.position.y = 2.06;
    jarSpinGroup.add(collarMesh);

    const bowLoopGeo = new THREE.TorusGeometry(0.11, 0.032, 10, 20);
    const bowLeft = new THREE.Mesh(bowLoopGeo, ribbonMat);
    bowLeft.position.set(-0.11, 2.08, 0.67);
    bowLeft.rotation.set(0.2, 0.25, 0.35);
    const bowRight = new THREE.Mesh(bowLoopGeo, ribbonMat);
    bowRight.position.set(0.11, 2.08, 0.67);
    bowRight.rotation.set(0.2, -0.25, -0.35);
    const bowKnotGeo = new THREE.SphereGeometry(0.052, 14, 14);
    const bowKnot = new THREE.Mesh(bowKnotGeo, ribbonMat);
    bowKnot.position.set(0, 2.07, 0.69);
    jarSpinGroup.add(bowLeft, bowRight, bowKnot);
    disposables.push(ribbonMat, collarGeo, bowLoopGeo, bowKnotGeo);

    // 5e. Honey-Oak Cork Stopper Group (pops up during filling/pouring)
    const corkGroup = new THREE.Group();
    corkGroup.position.set(0, 2.32, 0);
    jarSpinGroup.add(corkGroup);

    const corkPlugGeo = new THREE.CylinderGeometry(0.56, 0.5, 0.26, 32);
    const corkPlugMat = new THREE.MeshStandardMaterial({
      color: '#C68B59',
      roughness: 0.85,
      metalness: 0.0,
    });
    const corkPlug = new THREE.Mesh(corkPlugGeo, corkPlugMat);
    corkPlug.position.y = 0.02;
    corkGroup.add(corkPlug);

    const corkCapGeo = new THREE.CylinderGeometry(0.69, 0.71, 0.2, 36);
    const corkCapMat = new THREE.MeshStandardMaterial({
      color: '#F59E0B',
      roughness: 0.42,
      metalness: 0.05,
    });
    const corkCap = new THREE.Mesh(corkCapGeo, corkCapMat);
    corkCap.position.y = 0.21;
    corkCap.castShadow = true;
    corkGroup.add(corkCap);

    // Cute knob on top of cork
    const knobGeo = new THREE.SphereGeometry(0.14, 18, 16);
    const knobMesh = new THREE.Mesh(knobGeo, corkCapMat);
    knobMesh.position.y = 0.34;
    corkGroup.add(knobMesh);
    disposables.push(corkPlugGeo, corkPlugMat, corkCapGeo, corkCapMat, knobGeo);

    // 5f. 36 Instanced 3D Grapes inside the Jar
    const grapeTargets = buildGrapeTargets();
    const grapeGeo = new THREE.SphereGeometry(1, 20, 16);
    const grapeMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.26,
      metalness: 0.0,
      clearcoat: 0.78,
      clearcoatRoughness: 0.16,
    });
    const grapeMesh = new THREE.InstancedMesh(
      grapeGeo,
      grapeMat,
      grapeTargets.length
    );
    grapeMesh.frustumCulled = false;
    grapeMesh.castShadow = true;
    grapeMesh.renderOrder = 2;

    grapeTargets.forEach((g, i) => {
      grapeMesh.setColorAt(i, g.color);
      _dummy.position.set(g.x, g.y + 4.5, g.z);
      _dummy.scale.set(0, 0, 0);
      _dummy.updateMatrix();
      grapeMesh.setMatrixAt(i, _dummy.matrix);
    });
    if (grapeMesh.instanceColor) grapeMesh.instanceColor.needsUpdate = true;
    grapeMesh.instanceMatrix.needsUpdate = true;
    jarSpinGroup.add(grapeMesh);
    disposables.push(grapeGeo, grapeMat);

    // 2 Cute Mint-Green Leaves atop grape cluster
    const leafGroup = new THREE.Group();
    const leafShape = new THREE.Shape();
    leafShape.moveTo(0, 0);
    leafShape.quadraticCurveTo(0.22, 0.14, 0.34, 0);
    leafShape.quadraticCurveTo(0.22, -0.14, 0, 0);
    const leafGeo = new THREE.ExtrudeGeometry(leafShape, {
      depth: 0.025,
      bevelEnabled: true,
      bevelThickness: 0.01,
      bevelSize: 0.01,
      bevelSegments: 2,
    });
    const leafMat = new THREE.MeshStandardMaterial({
      color: '#10B981',
      roughness: 0.45,
    });
    const leaf1 = new THREE.Mesh(leafGeo, leafMat);
    leaf1.position.set(0.05, 1.66, 0.12);
    leaf1.rotation.set(0.5, 0.3, 0.4);
    const leaf2 = new THREE.Mesh(leafGeo, leafMat);
    leaf2.position.set(-0.08, 1.64, -0.08);
    leaf2.rotation.set(-0.4, 2.4, 0.35);
    leafGroup.add(leaf1, leaf2);
    leafGroup.scale.setScalar(0.001);
    jarSpinGroup.add(leafGroup);
    disposables.push(leafGeo, leafMat);

    // 5g. Rising 3D Fermenting Juice / Wine inside Jar
    const jarWineGeo = new THREE.CylinderGeometry(0.88, 0.86, 1, 36);
    jarWineGeo.translate(0, 0.5, 0); // Pivot at bottom!
    const jarWineMat = new THREE.MeshPhysicalMaterial({
      color: '#8B5CF6',
      roughness: 0.14,
      metalness: 0.0,
      transparent: true,
      opacity: 0.88,
      clearcoat: 0.8,
      depthWrite: true,
    });
    const jarWineMesh = new THREE.Mesh(jarWineGeo, jarWineMat);
    jarWineMesh.position.y = 0.08;
    jarWineMesh.scale.set(1, 0.001, 1);
    jarWineMesh.visible = false;
    jarWineMesh.renderOrder = 3;
    jarSpinGroup.add(jarWineMesh);
    disposables.push(jarWineGeo, jarWineMat);

    // 5h. Sparkling Fermentation Bubbles inside Jar (16 instances)
    const bubbleCount = 16;
    const bubbleGeo = new THREE.SphereGeometry(0.032, 10, 10);
    const bubbleMat = new THREE.MeshBasicMaterial({
      color: '#FDE68A',
      transparent: true,
      opacity: 0.65,
    });
    const bubbleMesh = new THREE.InstancedMesh(bubbleGeo, bubbleMat, bubbleCount);
    bubbleMesh.frustumCulled = false;
    bubbleMesh.visible = false;
    bubbleMesh.renderOrder = 4;
    jarSpinGroup.add(bubbleMesh);
    disposables.push(bubbleGeo, bubbleMat);

    const bubbleSeeds = Array.from({ length: bubbleCount }, (_, i) => ({
      angle: (i / bubbleCount) * Math.PI * 2 * 1.7,
      radius: 0.25 + (i % 4) * 0.14,
      speed: 0.45 + (i % 5) * 0.12,
      phase: (i * 0.37) % 1,
    }));

    // Invisible Jar Raycast Hit Proxy
    const jarHitGeo = new THREE.CylinderGeometry(1.12, 1.12, 2.7, 16);
    const jarHitMat = new THREE.MeshBasicMaterial({ visible: false });
    const jarHitProxy = new THREE.Mesh(jarHitGeo, jarHitMat);
    jarHitProxy.position.y = 1.35;
    jarHitProxy.userData.target = 'jar';
    jarRoot.add(jarHitProxy);
    disposables.push(jarHitGeo, jarHitMat);

    // ------------------------------------------------------------------
    // 6. 3D CRYSTAL WINE GLASS (Hidden until Day 21!)
    // ------------------------------------------------------------------
    const glassRoot = new THREE.Group();
    glassRoot.position.set(1.45, 0, 0);
    glassRoot.scale.setScalar(0.001);
    glassRoot.visible = false;
    scene.add(glassRoot);

    const glassProfile = [
      new THREE.Vector2(0.0, 0.015),
      new THREE.Vector2(0.44, 0.015),
      new THREE.Vector2(0.45, 0.045),
      new THREE.Vector2(0.12, 0.085),
      new THREE.Vector2(0.045, 0.14),
      new THREE.Vector2(0.042, 0.78),
      new THREE.Vector2(0.11, 0.85),
      new THREE.Vector2(0.44, 1.02),
      new THREE.Vector2(0.58, 1.35),
      new THREE.Vector2(0.55, 1.72),
      new THREE.Vector2(0.48, 1.94),
      new THREE.Vector2(0.45, 1.94),
      new THREE.Vector2(0.51, 1.7),
      new THREE.Vector2(0.53, 1.35),
      new THREE.Vector2(0.39, 1.05),
      new THREE.Vector2(0.0, 0.9),
    ];
    const wineGlassGeo = new THREE.LatheGeometry(glassProfile, 44);
    const wineGlassMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.04,
      metalness: 0.0,
      transmission: isSoftwareGl ? 0 : 0.92,
      transparent: true,
      opacity: isSoftwareGl ? 0.34 : 1,
      ior: 1.52,
      thickness: 0.25,
      clearcoat: 1.0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const wineGlassMesh = new THREE.Mesh(wineGlassGeo, wineGlassMat);
    wineGlassMesh.renderOrder = 6;
    wineGlassMesh.castShadow = true;
    glassRoot.add(wineGlassMesh);
    disposables.push(wineGlassGeo, wineGlassMat);

    // 3D Wine inside Glass Bowl
    const glassWineProfile = [
      new THREE.Vector2(0.0, 0.91),
      new THREE.Vector2(0.36, 1.04),
      new THREE.Vector2(0.5, 1.34),
      new THREE.Vector2(0.49, 1.56),
      new THREE.Vector2(0.0, 1.56),
    ];
    const glassWineGeo = new THREE.LatheGeometry(glassWineProfile, 36);
    // Shift pivot to bowl bottom (y = 0.91) so scaling Y fills from bottom up!
    glassWineGeo.translate(0, -0.91, 0);
    const glassWineMat = new THREE.MeshPhysicalMaterial({
      color: '#E11D48',
      roughness: 0.12,
      metalness: 0.0,
      transparent: true,
      opacity: 0.92,
      clearcoat: 0.9,
    });
    const glassWineMesh = new THREE.Mesh(glassWineGeo, glassWineMat);
    glassWineMesh.position.y = 0.91;
    glassWineMesh.scale.set(0.82, 0.001, 0.82);
    glassWineMesh.visible = false;
    glassWineMesh.renderOrder = 4;
    glassRoot.add(glassWineMesh);
    disposables.push(glassWineGeo, glassWineMat);

    // Invisible Glass Raycast Hit Proxy
    const glassHitGeo = new THREE.CylinderGeometry(0.65, 0.65, 2.05, 14);
    const glassHitMat = new THREE.MeshBasicMaterial({ visible: false });
    const glassHitProxy = new THREE.Mesh(glassHitGeo, glassHitMat);
    glassHitProxy.position.y = 1.02;
    glassHitProxy.userData.target = 'glass';
    glassRoot.add(glassHitProxy);
    disposables.push(glassHitGeo, glassHitMat);

    // ------------------------------------------------------------------
    // 7. 3D ARCHED WINE POUR STREAM
    // ------------------------------------------------------------------
    const streamCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.66, 2.12, 0),
      new THREE.Vector3(1.1, 2.08, 0),
      new THREE.Vector3(1.34, 1.82, 0),
      new THREE.Vector3(1.45, 1.24, 0),
    ]);
    const streamGeo = new THREE.TubeGeometry(streamCurve, 28, 0.048, 12, false);
    const streamMat = new THREE.MeshPhysicalMaterial({
      color: '#E11D48',
      roughness: 0.1,
      clearcoat: 1.0,
      transparent: true,
      opacity: 0.94,
    });
    const streamMesh = new THREE.Mesh(streamGeo, streamMat);
    streamMesh.visible = false;
    streamMesh.renderOrder = 5;
    scene.add(streamMesh);
    disposables.push(streamGeo, streamMat);

    // ------------------------------------------------------------------
    // 8. JOYFUL 3D CONFETTI BURST PARTICLES (InstancedMesh)
    // ------------------------------------------------------------------
    const confettiCount = 36;
    const confettiGeo = new THREE.BoxGeometry(0.09, 0.09, 0.02);
    const confettiMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.35,
      metalness: 0.1,
    });
    const confettiMesh = new THREE.InstancedMesh(
      confettiGeo,
      confettiMat,
      confettiCount
    );
    confettiMesh.frustumCulled = false;
    confettiMesh.visible = false;
    scene.add(confettiMesh);
    disposables.push(confettiGeo, confettiMat);

    const confettiColors = ['#F43F5E', '#7C3AED', '#F59E0B', '#10B981', '#3B82F6'];
    const confettiParticles = Array.from({ length: confettiCount }, (_, i) => {
      const col = new THREE.Color(confettiColors[i % confettiColors.length]);
      confettiMesh.setColorAt(i, col);
      return {
        x: 0,
        y: -10,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        rx: 0,
        ry: 0,
        life: 0,
      };
    });
    if (confettiMesh.instanceColor) confettiMesh.instanceColor.needsUpdate = true;

    let lastConfettiTrigger = stateRef.current.confettiTrigger;
    const spawnConfetti = (originX: number, originY: number) => {
      confettiMesh.visible = true;
      confettiParticles.forEach((p, i) => {
        const angle = (i / confettiCount) * Math.PI * 2 + Math.random() * 0.4;
        const speed = 1.6 + Math.random() * 2.4;
        p.x = originX;
        p.y = originY;
        p.z = (Math.random() - 0.5) * 0.4;
        p.vx = Math.cos(angle) * speed;
        p.vy = 2.6 + Math.random() * 2.5;
        p.vz = Math.sin(angle) * speed * 0.8;
        p.rx = Math.random() * Math.PI;
        p.ry = Math.random() * Math.PI;
        p.life = 1.0;
      });
    };

    // ------------------------------------------------------------------
    // 9. RAYCASTER CLICK & HOVER INTERACTION
    // ------------------------------------------------------------------
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let hoveredTarget: 'jar' | 'glass' | null = null;

    const updatePointer = (clientX: number, clientY: number) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    };

    const pickTarget = (): 'jar' | 'glass' | null => {
      raycaster.setFromCamera(pointer, camera);
      const targets: THREE.Object3D[] = [jarHitProxy];
      if (stateRef.current.daysPassed >= 21) {
        targets.push(glassHitProxy);
      }
      const hits = raycaster.intersectObjects(targets, false);
      if (hits.length === 0) return null;
      return hits[0].object.userData.target as 'jar' | 'glass';
    };

    let lastMoveCheck = 0;
    const onPointerMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastMoveCheck < 40) return;
      lastMoveCheck = now;
      updatePointer(e.clientX, e.clientY);
      hoveredTarget = pickTarget();
      const s = stateRef.current;
      const jarClickable = s.phase !== 'filling' && !s.isPouring;
      const glassClickable = s.daysPassed >= 21 && !s.isPouring;
      const showPointer =
        (hoveredTarget === 'jar' && jarClickable) ||
        (hoveredTarget === 'glass' && glassClickable);
      renderer.domElement.style.cursor = showPointer ? 'pointer' : 'default';
    };

    const onPointerDown = (e: PointerEvent) => {
      updatePointer(e.clientX, e.clientY);
      const hit = pickTarget();
      if (hit === 'jar') {
        callbacksRef.current.onJarClick();
      } else if (hit === 'glass') {
        callbacksRef.current.onGlassClick();
      }
    };

    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerdown', onPointerDown);

    // ------------------------------------------------------------------
    // 10. ANIMATION STATE & LOOP (with Software-WebGL Pacing)
    // ------------------------------------------------------------------
    let fillElapsed = 0;
    let wasFilling = false;
    let currentSpinY = 0;
    let spinVelocity = 0;
    let lastSpinCount = 0;
    let spinHop = 0;

    let currentJarX = 0;
    let currentJarTilt = 0;
    let currentJarLift = 0;
    let currentCorkLift = 0.72;
    let currentCorkTilt = -0.35;
    let currentWineHeight = 0.001;
    let currentGlassScale = 0.001;
    let currentGlassFill = 0.001;
    let pourClock = 0;

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const clock = new THREE.Clock();
    let frameId = 0;
    let disposed = false;

    function afterDraw(cb: () => void) {
      if (disposed) return;
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || !gl.fenceSync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    const tick = () => {
      if (disposed) return;
      const rawDt = clock.getDelta();
      const dt = Math.min(rawDt, 0.05);
      const elapsed = clock.getElapsedTime();
      const s = stateRef.current;

      // Confetti triggers
      if (s.confettiTrigger !== lastConfettiTrigger) {
        lastConfettiTrigger = s.confettiTrigger;
        if (!s.reducedMotion) {
          spawnConfetti(s.daysPassed >= 21 && s.glassFill === 0 ? 1.1 : 0, 2.2);
        }
      }

      // Jar horizontal placement: center (0) until Day 21, then smooth glide left to make room for glass
      const targetJarX = s.daysPassed >= 21 ? -1.05 : 0;
      currentJarX = THREE.MathUtils.damp(currentJarX, targetJarX, 6.5, dt);
      jarRoot.position.x = currentJarX;
      jarShadowMesh.position.x = currentJarX;

      // Pouring tilt & lift
      const targetTilt = s.isPouring ? -0.78 : 0;
      const targetLift = s.isPouring ? 0.45 : 0;
      const pourXOffset = s.isPouring ? 0.05 : 0;
      currentJarTilt = THREE.MathUtils.damp(currentJarTilt, targetTilt, 8, dt);
      currentJarLift = THREE.MathUtils.damp(currentJarLift, targetLift, 8, dt);
      jarRoot.rotation.z = currentJarTilt;
      jarRoot.position.y = currentJarLift;
      jarRoot.position.x =
        currentJarX + (s.isPouring ? pourXOffset * (-currentJarTilt / 0.78) : 0);

      // 3D Jar Y-axis Spin with bouncy spring physics!
      if (s.spinCount > lastSpinCount) {
        const diff = s.spinCount - lastSpinCount;
        lastSpinCount = s.spinCount;
        if (!s.reducedMotion) {
          spinHop = Math.min(spinHop + 0.22 * diff, 0.34);
        }
      }
      const targetSpinY = s.reducedMotion ? 0 : s.spinCount * Math.PI * 2;
      const stiffness = 135;
      const damping = 14.5;
      const force = (targetSpinY - currentSpinY) * stiffness;
      spinVelocity += (force - spinVelocity * damping) * dt;
      currentSpinY += spinVelocity * dt;
      jarSpinGroup.rotation.y = currentSpinY;

      spinHop = THREE.MathUtils.damp(spinHop, 0, 9, dt);
      const hoverLift = hoveredTarget === 'jar' && !s.isPouring ? 0.06 : 0;
      jarSpinGroup.position.y = THREE.MathUtils.damp(
        jarSpinGroup.position.y,
        spinHop + hoverLift,
        14,
        dt
      );
      // Slight playful tilt wobble during active spin
      jarSpinGroup.rotation.x = THREE.MathUtils.clamp(spinVelocity * 0.012, -0.14, 0.14);

      // Cork lid animation (open when empty, filling, or pouring)
      const corkOpen = s.phase === 'empty' || s.phase === 'filling' || s.isPouring;
      currentCorkLift = THREE.MathUtils.damp(
        currentCorkLift,
        corkOpen ? 0.78 : 0,
        10,
        dt
      );
      currentCorkTilt = THREE.MathUtils.damp(
        currentCorkTilt,
        corkOpen ? -0.35 : 0,
        10,
        dt
      );
      corkGroup.position.y = 2.32 + currentCorkLift;
      corkGroup.position.x = corkOpen ? -0.22 * (currentCorkLift / 0.78) : 0;
      corkGroup.rotation.z = currentCorkTilt;
      corkGroup.visible = s.phase !== 'empty';

      // Grapes filling & fermentation settle
      if (s.phase === 'empty') {
        wasFilling = false;
        fillElapsed = 0;
        grapeMesh.visible = false;
        leafGroup.scale.setScalar(0.001);
      } else {
        grapeMesh.visible = true;
        if (s.phase === 'filling') {
          if (!wasFilling) {
            wasFilling = true;
            fillElapsed = 0;
          }
          fillElapsed += dt;
        } else {
          fillElapsed = 5.0;
        }

        const progress = Math.min(s.daysPassed / 21, 1);
        const grapeShrink =
          s.daysPassed >= 21 ? 0.48 : 1 - progress * 0.45;
        const grapeSink = s.daysPassed >= 21 ? 0.18 : progress * 0.14;

        grapeTargets.forEach((g, i) => {
          let yPos = g.y - grapeSink;
          let sMult = grapeShrink;

          if (s.phase === 'filling' && !s.reducedMotion) {
            const localT = Math.max(0, fillElapsed - g.delay);
            if (localT <= 0) {
              yPos = 4.2;
              sMult = 0.001;
            } else {
              const dropDuration = 0.48;
              const u = Math.min(localT / dropDuration, 1);
              // Playful bounce curve
              const bounce =
                u < 0.72
                  ? (u / 0.72) * (u / 0.72)
                  : 1 - Math.abs(Math.sin(((u - 0.72) / 0.28) * Math.PI)) * 0.18;
              yPos = THREE.MathUtils.lerp(3.5, g.y, bounce);
              sMult = Math.min(localT * 8, 1);
            }
          }

          _dummy.position.set(g.x, yPos, g.z);
          _dummy.rotation.set(g.rotX, g.rotY, 0);
          _dummy.scale.set(
            g.scaleX * sMult,
            g.scaleY * sMult,
            g.scaleZ * sMult
          );
          _dummy.updateMatrix();
          grapeMesh.setMatrixAt(i, _dummy.matrix);
        });
        grapeMesh.instanceMatrix.needsUpdate = true;

        const leafTargetScale =
          s.phase === 'filling' && fillElapsed < 0.85
            ? 0.001
            : Math.max(0.45, 1 - progress * 0.5);
        const curLeafS = THREE.MathUtils.damp(
          leafGroup.scale.x,
          leafTargetScale,
          10,
          dt
        );
        leafGroup.scale.setScalar(curLeafS);
      }

      // Rising 3D Fermenting Juice / Wine inside Jar
      const progress = Math.min(s.daysPassed / 21, 1);
      const targetWineH =
        s.phase === 'empty' || s.phase === 'filling'
          ? 0.001
          : s.daysPassed === 0
          ? 0.001
          : 0.14 + progress * 1.46;

      currentWineHeight = THREE.MathUtils.damp(
        currentWineHeight,
        targetWineH,
        6,
        dt
      );
      jarWineMesh.visible = currentWineHeight > 0.02;
      jarWineMesh.scale.set(1, currentWineHeight, 1);

      if (progress < 0.55) {
        _color.copy(_mustColor).lerp(_berryColor, progress / 0.55);
      } else {
        _color.copy(_berryColor).lerp(_wineColor, (progress - 0.55) / 0.45);
      }
      jarWineMat.color.copy(_color);

      // Rising effervescent bubbles during Days 2-20
      const showBubbles =
        s.daysPassed >= 2 && s.daysPassed < 21 && !s.reducedMotion;
      bubbleMesh.visible = showBubbles;
      if (showBubbles) {
        bubbleSeeds.forEach((b, i) => {
          const cycle = (elapsed * b.speed + b.phase) % 1;
          const by = 0.16 + cycle * Math.max(0.2, currentWineHeight - 0.12);
          _dummy.position.set(
            Math.cos(b.angle + elapsed * 0.4) * b.radius,
            by,
            Math.sin(b.angle + elapsed * 0.4) * b.radius
          );
          const bs = Math.sin(cycle * Math.PI) * 1.1;
          _dummy.scale.setScalar(bs);
          _dummy.updateMatrix();
          bubbleMesh.setMatrixAt(i, _dummy.matrix);
        });
        bubbleMesh.instanceMatrix.needsUpdate = true;
      }

      // 3D Wine Glass (STRICTLY hidden before Day 21!)
      const glassVisible = s.daysPassed >= 21;
      if (glassVisible) {
        glassRoot.visible = true;
        glassShadowMesh.visible = true;
        const hoverGlass = hoveredTarget === 'glass' ? 1.05 : 1.0;
        currentGlassScale = THREE.MathUtils.damp(
          currentGlassScale,
          hoverGlass,
          10,
          dt
        );
        glassRoot.scale.setScalar(currentGlassScale);
      } else {
        glassRoot.visible = false;
        glassShadowMesh.visible = false;
        currentGlassScale = 0.001;
        glassRoot.scale.setScalar(0.001);
      }

      // Wine inside the 3D Glass
      currentGlassFill = THREE.MathUtils.damp(
        currentGlassFill,
        Math.max(0.001, s.glassFill),
        6.5,
        dt
      );
      glassWineMesh.visible = currentGlassFill > 0.025 && glassVisible;
      const bowlWobble =
        s.isPouring && !s.reducedMotion ? 1 + Math.sin(elapsed * 16) * 0.03 : 1;
      glassWineMesh.scale.set(
        0.78 + currentGlassFill * 0.18,
        currentGlassFill * bowlWobble,
        0.78 + currentGlassFill * 0.18
      );

      // Arched Pour Stream
      if (s.isPouring) {
        pourClock += dt;
        streamMesh.visible = pourClock > 0.12 || s.reducedMotion;
        const pulse = s.reducedMotion ? 1 : 0.92 + Math.sin(elapsed * 22) * 0.12;
        streamMesh.scale.set(1, 1, pulse);
      } else {
        pourClock = 0;
        streamMesh.visible = false;
      }

      // Confetti Fountain Update
      if (confettiMesh.visible) {
        let anyAlive = false;
        confettiParticles.forEach((p, i) => {
          if (p.life > 0) {
            anyAlive = true;
            p.vy -= 7.8 * dt;
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            p.z += p.vz * dt;
            p.rx += 6 * dt;
            p.ry += 8 * dt;
            p.life = Math.max(0, p.life - dt * 0.72);
            _dummy.position.set(p.x, p.y, p.z);
            _dummy.rotation.set(p.rx, p.ry, 0);
            _dummy.scale.setScalar(Math.min(1, p.life * 2));
            _dummy.updateMatrix();
            confettiMesh.setMatrixAt(i, _dummy.matrix);
          } else {
            _dummy.scale.setScalar(0);
            _dummy.updateMatrix();
            confettiMesh.setMatrixAt(i, _dummy.matrix);
          }
        });
        confettiMesh.instanceMatrix.needsUpdate = true;
        if (!anyAlive) confettiMesh.visible = false;
      }

      // Gentle drifting clouds & floating golden motes
      if (!s.reducedMotion) {
        clouds.forEach((c) => {
          const span = 15;
          const shifted = ((c.baseX + elapsed * c.speed + span / 2) % span) - span / 2;
          c.group.position.x = shifted;
        });

        moteSeeds.forEach((m, i) => {
          _dummy.position.set(
            m.x + Math.sin(elapsed * m.speed + m.phase) * 0.25,
            m.y + Math.cos(elapsed * m.speed * 0.85 + m.phase) * 0.2,
            m.z
          );
          _dummy.rotation.set(0, 0, 0);
          _dummy.scale.setScalar(
            0.75 + Math.sin(elapsed * 2.2 + m.phase) * 0.35
          );
          _dummy.updateMatrix();
          moteMesh.setMatrixAt(i, _dummy.matrix);
        });
        moteMesh.instanceMatrix.needsUpdate = true;
      }

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    if (isSoftwareGl) {
      afterDraw(tick);
    } else {
      frameId = requestAnimationFrame(tick);
    }

    const onResize = () => {
      if (!container || disposed) return;
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || 520;
      updateCameraDistance(w, h);
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div
      ref={mountRef}
      className="w-full h-[360px] sm:h-[440px] md:h-[470px] relative select-none touch-manipulation"
      aria-label="Interactive 3D grape fermentation jar and tasting glass scene"
    />
  );
}
