/**
 * 3D Electromagnetic Induction Generator Simulator
 * Powered by Three.js
 */

// --- Global Simulation State ---
const params = {
  speedRPM: 30,         // Rotation speed in RPM
  bFieldStrength: 0.5,  // Magnetic field strength (Tesla)
  coilTurns: 10,       // Number of turns (N)
  coilWidth: 2.0,      // Width of the rectangular coil (meters)
  coilHeight: 2.0,     // Height of the rectangular coil (meters)
  isAC: true,          // true = AC (Slip Rings), false = DC (Commutator)
  showBField: true,
  showCurrent: true,
  showForce: true,
  showLabels: true,
  isPlaying: true
};

// Physics derived states
let angle = 0;          // Current loop rotation angle (radians)
let omega = 0;          // Angular velocity (rad/s)
let inducedEMF = 0;     // V_induced = N * B * A * omega * sin(theta)
let outputVoltage = 0;  // V_out (AC = V_induced, DC = |V_induced| * sign(omega))
let magneticFlux = 0;   // Phi = B * A * cos(theta)

// Three.js Core Objects
let scene, camera, renderer, controls;
let container = document.getElementById('canvas-container');

// Three.js Mesh Groups
let rotorGroup;          // Group containing rotating parts (shaft, coil, rings)
let magnetsGroup;        // Group containing stator magnets
let fieldLinesGroup;     // Group containing B-field lines
let brushesGroup;        // Group containing carbon brushes
let circuitGroup;        // Group containing external wires and outputs
let particleGroup;       // Group containing flowing current particles
let vectorsGroup;        // Group containing force/velocity arrows
let labelsGroup;         // Group containing text/symbol sprites

// Specific Dynamic Meshes
let coilMesh = null;
let slipRingsGroup = null;
let commutatorGroup = null;
let brushLeft = null;
let brushRight = null;
let galvanometerNeedle = null;
let bulbFilament = null;
let bulbLight = null;

// Target positions for brush lerping
let targetBrushLeftPos = new THREE.Vector3();
let targetBrushRightPos = new THREE.Vector3();

// Curves for particle tracking
let rotorWireCurve = null;
let extCurve1 = null;    // Brush 1 -> Galvanometer Left
let extCurve2 = null;    // Galvanometer Right -> Bulb Left
let extCurve3 = null;    // Bulb Right -> Brush 2

// Particles lists
let rotorParticles = [];
let extParticles1 = [];
let extParticles2 = [];
let extParticles3 = [];
let bFieldParticles = [];

// Vector helpers
let forceArrowLeft = null;
let forceArrowRight = null;
let velArrowLeft = null;
let velArrowRight = null;

// Label Sprites
let labelN = null, labelS = null;
let labelFLeft = null, labelFRight = null;
let labelVLeft = null, labelVRight = null;

// Camera animation targets
let targetCamPos = new THREE.Vector3(6, 4, 8);
let targetLookAt = new THREE.Vector3(0, 0, 0);

// Oscilloscope state
let canvas2D = document.getElementById('oscilloscope-canvas');
let ctx2D = canvas2D.getContext('2d');
let graphHistory = [];
const maxHistoryLength = 300;

// Clock for time stepping
const clock = new THREE.Clock();

// --- 1. Initialization ---
function init() {
  setupThreeJS();
  setupEnvironment();
  buildStators();
  buildRotor();
  buildBrushes();
  buildExternalCircuit();
  buildFieldLines();
  setupUIEventListeners();
  
  // Trigger initial UI setup
  updatePhysicsParameters();
  resizeCanvas2D();
  
  // Set default view target
  setCameraPreset('perspective');

  // Start loop
  animate();
}

function setupThreeJS() {
  // Create Scene
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x07080d);
  scene.fog = new THREE.FogExp2(0x07080d, 0.04);

  // Create Camera
    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 1000);
    camera.position.set(6, 4, 8);
  
    // Create Renderer
    renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    container.appendChild(renderer.domElement);

  // Orbit Controls
  controls = new THREE.OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.05;
  controls.maxDistance = 25;
  controls.minDistance = 2.5;

  // Lights
  const ambientLight = new THREE.AmbientLight(0xffffff, 0.3);
  scene.add(ambientLight);

  const dirLight1 = new THREE.DirectionalLight(0xffffff, 1.2);
  dirLight1.position.set(5, 10, 7);
  dirLight1.castShadow = true;
  dirLight1.shadow.mapSize.width = 1024;
  dirLight1.shadow.mapSize.height = 1024;
  scene.add(dirLight1);

  const dirLight2 = new THREE.DirectionalLight(0x00d2ff, 0.4);
  dirLight2.position.set(-10, -2, -5);
  scene.add(dirLight2);

  // Groups
  rotorGroup = new THREE.Group();
  scene.add(rotorGroup);

  magnetsGroup = new THREE.Group();
  scene.add(magnetsGroup);

  fieldLinesGroup = new THREE.Group();
  scene.add(fieldLinesGroup);

  brushesGroup = new THREE.Group();
  scene.add(brushesGroup);

  circuitGroup = new THREE.Group();
  scene.add(circuitGroup);

  particleGroup = new THREE.Group();
  scene.add(particleGroup);

  vectorsGroup = new THREE.Group();
  scene.add(vectorsGroup);

  labelsGroup = new THREE.Group();
  scene.add(labelsGroup);

  window.addEventListener('resize', onWindowResize);
}

function setupEnvironment() {
  // Sci-fi Floor Grid
  const gridHelper = new THREE.GridHelper(30, 30, 0x00d2ff, 0x1f2438);
  gridHelper.position.y = -3.8;
  gridHelper.material.opacity = 0.25;
  gridHelper.material.transparent = true;
  scene.add(gridHelper);

  // Circular accent glow on floor
  const floorGlowGeom = new THREE.RingGeometry(0, 8, 64);
  const floorGlowMat = new THREE.MeshBasicMaterial({
    color: 0x00d2ff,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.03,
    depthWrite: false
  });
  const floorGlow = new THREE.Mesh(floorGlowGeom, floorGlowMat);
  floorGlow.rotation.x = Math.PI / 2;
  floorGlow.position.y = -3.79;
  scene.add(floorGlow);
}

// --- 2. 3D Model Building ---

// Helper to create glowing sprite labels
function createTextSprite(text, colorStr, glowColorStr) {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  
  // Glowing effect
  ctx.shadowColor = glowColorStr;
  ctx.shadowBlur = 10;
  ctx.fillStyle = colorStr;
  ctx.font = 'bold 74px Outfit, Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 64, 64);
  
  const texture = new THREE.CanvasTexture(canvas);
  const spriteMat = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthWrite: false,
    depthTest: false
  });
  const sprite = new THREE.Sprite(spriteMat);
  sprite.scale.set(0.6, 0.6, 0.6);
  return sprite;
}

function buildStators() {
  // Materials
  const magnetMatN = new THREE.MeshStandardMaterial({
    color: 0xcc2244, // Darker neon red
    roughness: 0.3,
    metalness: 0.6,
    bumpScale: 0.05
  });

  const magnetMatS = new THREE.MeshStandardMaterial({
    color: 0x2255cc, // Darker neon blue
    roughness: 0.3,
    metalness: 0.6,
    bumpScale: 0.05
  });

  // Concave magnet shapes
  const w = 1.8; // thickness
  const rMin = 2.4; // inner radius
  const angleSpan = 0.8; // arc span (rad)

  // North Magnet shape (Left side, -x)
  const shapeN = new THREE.Shape();
  shapeN.moveTo(-3.8, -1.2);
  shapeN.lineTo(-2.2, -1.2);
  shapeN.absarc(0, 0, rMin, Math.PI + angleSpan/2, Math.PI - angleSpan/2, true);
  shapeN.lineTo(-2.2, 1.2);
  shapeN.lineTo(-3.8, 1.2);
  shapeN.closePath();

  // South Magnet shape (Right side, +x)
  const shapeS = new THREE.Shape();
  shapeS.moveTo(3.8, -1.2);
  shapeS.lineTo(2.2, -1.2);
  shapeS.absarc(0, 0, rMin, -angleSpan/2, angleSpan/2, false);
  shapeS.lineTo(2.2, 1.2);
  shapeS.lineTo(3.8, 1.2);
  shapeS.closePath();

  const extrudeSettings = {
    depth: 3.0,
    bevelEnabled: true,
    bevelSegments: 5,
    steps: 1,
    bevelSize: 0.05,
    bevelThickness: 0.05
  };

  const geomN = new THREE.ExtrudeGeometry(shapeN, extrudeSettings);
  geomN.center(); // centers relative to bounding box
  const magnetN = new THREE.Mesh(geomN, magnetMatN);
  magnetN.position.set(-3.0, 0, 0); // Position left
  magnetN.rotation.x = Math.PI / 2; // Orient along rotation axis
  magnetsGroup.add(magnetN);

  const geomS = new THREE.ExtrudeGeometry(shapeS, extrudeSettings);
  geomS.center();
  const magnetS = new THREE.Mesh(geomS, magnetMatS);
  magnetS.position.set(3.0, 0, 0); // Position right
  magnetS.rotation.x = Math.PI / 2;
  magnetsGroup.add(magnetS);

  // Add 3D text labels above magnets
  labelN = createTextSprite('N', '#ff3366', 'rgba(255,51,102,0.8)');
  labelN.position.set(-3.0, 1.9, 0);
  labelsGroup.add(labelN);

  labelS = createTextSprite('S', '#00d2ff', 'rgba(0,210,255,0.8)');
  labelS.position.set(3.0, 1.9, 0);
  labelsGroup.add(labelS);
}

function buildRotor() {
  // Shaft
  const shaftGeom = new THREE.CylinderGeometry(0.08, 0.08, 5.8, 32);
  const shaftMat = new THREE.MeshStandardMaterial({
    color: 0x444855,
    metalness: 0.9,
    roughness: 0.2
  });
  const shaft = new THREE.Mesh(shaftGeom, shaftMat);
  shaft.position.y = -0.5;
  rotorGroup.add(shaft);

  // Slip Rings (For AC)
  slipRingsGroup = new THREE.Group();
  
  const ringMat = new THREE.MeshStandardMaterial({
    color: 0xe5a93b, // Golden shiny brass
    metalness: 0.95,
    roughness: 0.15
  });
  
  const ringSpacerMat = new THREE.MeshStandardMaterial({
    color: 0x111115,
    roughness: 0.8
  });

  // Ring 1 (AC Upper)
  const ring1Spacer = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.2, 16), ringSpacerMat);
  ring1Spacer.position.y = -1.8;
  slipRingsGroup.add(ring1Spacer);
  const ring1 = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.15, 32), ringMat);
  ring1.position.y = -1.8;
  slipRingsGroup.add(ring1);

  // Ring 2 (AC Lower)
  const ring2Spacer = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.2, 16), ringSpacerMat);
  ring2Spacer.position.y = -2.2;
  slipRingsGroup.add(ring2Spacer);
  const ring2 = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.15, 32), ringMat);
  ring2.position.y = -2.2;
  slipRingsGroup.add(ring2);

  rotorGroup.add(slipRingsGroup);

  // Commutator (For DC Split Ring)
  commutatorGroup = new THREE.Group();
  
  // A single ring split into two halves (separated by gaps)
  const commSpacer = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.35, 16), ringSpacerMat);
  commSpacer.position.y = -2.0;
  commutatorGroup.add(commSpacer);

  const commRadius = 0.18;
  const commHeight = 0.3;
  const gapRad = 0.12; // Gap size (~7 degrees)
  const shellRadLength = Math.PI - gapRad;

  // Segment 1 (Conceives current from Side A)
  const segment1Geom = new THREE.CylinderGeometry(commRadius, commRadius, commHeight, 32, 1, true, gapRad/2, shellRadLength);
  const segment1 = new THREE.Mesh(segment1Geom, ringMat);
  segment1.position.y = -2.0;
  commutatorGroup.add(segment1);

  // Segment 2 (Conceives current from Side B)
  const segment2Geom = new THREE.CylinderGeometry(commRadius, commRadius, commHeight, 32, 1, true, Math.PI + gapRad/2, shellRadLength);
  const segment2 = new THREE.Mesh(segment2Geom, ringMat);
  segment2.position.y = -2.0;
  commutatorGroup.add(segment2);

  rotorGroup.add(commutatorGroup);

  // Rebuild coil and curves initially
  rebuildCoilGeometry();
}

function rebuildCoilGeometry() {
  if (coilMesh) {
    rotorGroup.remove(coilMesh);
  }

  const w = params.coilWidth;
  const h = params.coilHeight;
  const r1 = -1.8; // AC Ring 1 connection point
  const r2 = -2.2; // AC Ring 2 connection point
  const R_shaft = 0.08;

  // Define 3D wire path
  const pathPoints = [
    new THREE.Vector3(0, r1, R_shaft + 0.05),     // Connection 1 (from ring 1)
    new THREE.Vector3(0, -h/2, R_shaft + 0.05),  // Run inside shaft
    new THREE.Vector3(0, -h/2, w/2),             // Out to bottom right
    new THREE.Vector3(0, h/2, w/2),              // Up to top right (Side A)
    new THREE.Vector3(0, h/2, -w/2),             // Across to top left
    new THREE.Vector3(0, -h/2, -w/2),            // Down to bottom left (Side B)
    new THREE.Vector3(0, -h/2, -R_shaft - 0.05), // In to shaft
    new THREE.Vector3(0, r2, -R_shaft - 0.05)    // Down to connection 2
  ];

  rotorWireCurve = new THREE.CatmullRomCurve3(pathPoints, false, 'catmullrom', 0.15);

  const tubeGeom = new THREE.TubeGeometry(rotorWireCurve, 80, 0.045, 12, false);
  const copperMat = new THREE.MeshStandardMaterial({
    color: 0xd35400,
    metalness: 0.9,
    roughness: 0.15,
    emissive: 0xff3300,
    emissiveIntensity: 0
  });

  coilMesh = new THREE.Mesh(tubeGeom, copperMat);
  coilMesh.castShadow = true;
  rotorGroup.add(coilMesh);

  // Re-instantiate loop particles
  setupRotorParticles();
}

function buildBrushes() {
  const brushMat = new THREE.MeshStandardMaterial({
    color: 0x1d1e22, // Dark carbon grey
    roughness: 0.7,
    metalness: 0.2
  });

  const holderMat = new THREE.MeshStandardMaterial({
    color: 0x666b7a,
    metalness: 0.8,
    roughness: 0.3
  });

  // Left Brush Assembly
  const brushBoxLeft = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.25), brushMat);
  const brushHolderLeft = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 0.3), holderMat);
  brushHolderLeft.position.z = 0.25;
  
  brushLeft = new THREE.Group();
  brushLeft.add(brushBoxLeft);
  brushLeft.add(brushHolderLeft);
  brushesGroup.add(brushLeft);

  // Right Brush Assembly
  const brushBoxRight = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.25), brushMat);
  const brushHolderRight = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 0.3), holderMat);
  brushHolderRight.position.z = -0.25;

  brushRight = new THREE.Group();
  brushRight.add(brushBoxRight);
  brushRight.add(brushHolderRight);
  brushesGroup.add(brushRight);

  updateBrushPositions(true); // Snap to initial target positions
}

// Handle brush positions and targets based on AC / DC modes
function updateBrushPositions(snap = false) {
  const commRadius = 0.18;
  const brushDist = commRadius + 0.06; // brush touching radius

  if (params.isAC) {
    // In AC: Left brush touches Ring 1 (Upper), Right brush touches Ring 2 (Lower)
    targetBrushLeftPos.set(0, -1.8, brushDist);
    targetBrushRightPos.set(0, -2.2, -brushDist);
    
    // Rotate brushes to touch along Z axis
    brushLeft.rotation.set(0, 0, 0);
    brushRight.rotation.set(0, 0, 0);
  } else {
    // In DC: Both brushes at y = -2.0, Left brush touches +x, Right brush touches -x
    targetBrushLeftPos.set(brushDist, -2.0, 0);
    targetBrushRightPos.set(-brushDist, -2.0, 0);

    // Rotate brushes to touch along X axis
    brushLeft.rotation.set(0, Math.PI / 2, 0);
    brushRight.rotation.set(0, Math.PI / 2, 0);
  }

  if (snap) {
    brushLeft.position.copy(targetBrushLeftPos);
    brushRight.position.copy(targetBrushRightPos);
  }
}

function buildExternalCircuit() {
  const holderMat = new THREE.MeshStandardMaterial({
    color: 0x666b7a,
    metalness: 0.8,
    roughness: 0.3
  });

  // 1. Galvanometer (Retro meter style)
  const galvGroup = new THREE.Group();
  galvGroup.position.set(0, -3.4, 2.2);

  // Galvanometer Base casing
  const baseGeom = new THREE.BoxGeometry(0.9, 0.55, 0.3);
  const baseMat = new THREE.MeshStandardMaterial({ color: 0x14161f, roughness: 0.5, metalness: 0.4 });
  const casing = new THREE.Mesh(baseGeom, baseMat);
  galvGroup.add(casing);

  // Dial plate
  const dialGeom = new THREE.PlaneGeometry(0.75, 0.35);
  const dialCanvas = document.createElement('canvas');
  dialCanvas.width = 256;
  dialCanvas.height = 128;
  const dctx = dialCanvas.getContext('2d');
  
  // Render Galvanometer Dial scale
  dctx.fillStyle = '#1c1f2e';
  dctx.fillRect(0,0,256,128);
  dctx.strokeStyle = '#8892b0';
  dctx.lineWidth = 2;
  
  // Arch
  dctx.beginPath();
  dctx.arc(128, 120, 100, Math.PI, 0, false);
  dctx.stroke();

  // Tick marks
  dctx.font = '16px monospace';
  dctx.fillStyle = '#8892b0';
  dctx.textAlign = 'center';
  for (let i = 0; i <= 10; i++) {
    const a = Math.PI - (i * Math.PI / 10);
    const x1 = 128 + 100 * Math.cos(a);
    const y1 = 120 - 100 * Math.sin(a);
    const x2 = 128 + 90 * Math.cos(a);
    const y2 = 120 - 90 * Math.sin(a);
    dctx.beginPath();
    dctx.moveTo(x1, y1);
    dctx.lineTo(x2, y2);
    dctx.stroke();
    
    // Labels
    if (i % 2 === 0) {
      const val = (i - 5) * 2;
      const lx = 128 + 75 * Math.cos(a);
      const ly = 120 - 75 * Math.sin(a);
      dctx.fillText((val > 0 ? '+' : '') + val, lx, ly + 6);
    }
  }
  
  // Title "G"
  dctx.fillStyle = '#00d2ff';
  dctx.font = 'bold 24px Outfit';
  dctx.fillText('G', 128, 110);

  const dialTex = new THREE.CanvasTexture(dialCanvas);
  const dialMat = new THREE.MeshBasicMaterial({ map: dialTex });
  const dialPlate = new THREE.Mesh(dialGeom, dialMat);
  dialPlate.position.set(0, 0.05, 0.16);
  galvGroup.add(dialPlate);

  // Needle
  const needleGeom = new THREE.BoxGeometry(0.02, 0.35, 0.01);
  needleGeom.translate(0, 0.15, 0); // pivot at base
  const needleMat = new THREE.MeshBasicMaterial({ color: 0xff3366 });
  galvanometerNeedle = new THREE.Mesh(needleGeom, needleMat);
  galvanometerNeedle.position.set(0, -0.08, 0.17); // place on dial
  galvGroup.add(galvanometerNeedle);

  // Terminals (Left/Right)
  const termGeom = new THREE.CylinderGeometry(0.04, 0.04, 0.1, 16);
  const termMat = new THREE.MeshStandardMaterial({ color: 0xaa0000, metalness: 0.8 });
  const termLeft = new THREE.Mesh(termGeom, termMat);
  termLeft.position.set(-0.35, -0.27, 0);
  termLeft.rotation.x = Math.PI / 2;
  galvGroup.add(termLeft);
  
  const termMatBlack = new THREE.MeshStandardMaterial({ color: 0x111111, metalness: 0.8 });
  const termRight = new THREE.Mesh(termGeom, termMatBlack);
  termRight.position.set(0.35, -0.27, 0);
  termRight.rotation.x = Math.PI / 2;
  galvGroup.add(termRight);

  circuitGroup.add(galvGroup);

  // 2. Lightbulb
  const bulbGroup = new THREE.Group();
  bulbGroup.position.set(1.4, -3.4, 2.2);

  // Metal Base
  const bulbBase = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.15, 16), holderMat);
  bulbGroup.add(bulbBase);

  // Filament support
  const filamentSupport = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.2, 8), holderMat);
  filamentSupport.position.y = 0.15;
  bulbGroup.add(filamentSupport);

  // Filament loop
  const filCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.04, 0.25, 0),
    new THREE.Vector3(-0.02, 0.32, 0.01),
    new THREE.Vector3(0.02, 0.32, -0.01),
    new THREE.Vector3(0.04, 0.25, 0)
  ]);
  const filGeom = new THREE.TubeGeometry(filCurve, 16, 0.008, 8, false);
  bulbFilament = new THREE.MeshStandardMaterial({
    color: 0x442200,
    emissive: 0xffaa00,
    emissiveIntensity: 0,
    roughness: 0.1
  });
  const filMesh = new THREE.Mesh(filGeom, bulbFilament);
  bulbGroup.add(filMesh);

  // Glass Bulb (translucent sphere)
  const glassGeom = new THREE.SphereGeometry(0.2, 32, 32);
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.25,
    roughness: 0.05,
    metalness: 0.1,
    transmission: 0.9,
    ior: 1.5,
    depthWrite: false
  });
  const glassBulb = new THREE.Mesh(glassGeom, glassMat);
  glassBulb.position.y = 0.3;
  bulbGroup.add(glassBulb);

  // Bulbs lights
  bulbLight = new THREE.PointLight(0xffcc44, 0, 4);
  bulbLight.position.set(1.4, -3.1, 2.2);
  scene.add(bulbLight);

  circuitGroup.add(bulbGroup);

  // 3. Copper Wires (connecting series loop)
  // Define static curves for wiring
  const wireMat = new THREE.MeshStandardMaterial({
    color: 0x472f22, // Dark brownish insulated copper
    metalness: 0.7,
    roughness: 0.4
  });

  // Brush 1 (upper post) -> Galv Left
  // Fixed post 1: (0, -1.9, 0.45)
  // Galv Left term: (-0.35, -3.67, 2.2)
  const wirePoints1 = [
    new THREE.Vector3(0, -1.9, 0.45),
    new THREE.Vector3(0, -1.9, 1.4),
    new THREE.Vector3(-0.35, -3.0, 1.4),
    new THREE.Vector3(-0.35, -3.67, 2.2)
  ];
  extCurve1 = new THREE.CatmullRomCurve3(wirePoints1, false, 'catmullrom', 0.1);
  const wireMesh1 = new THREE.Mesh(new THREE.TubeGeometry(extCurve1, 32, 0.025, 8, false), wireMat);
  circuitGroup.add(wireMesh1);

  // Galv Right -> Bulb Base
  // Galv Right term: (0.35, -3.67, 2.2)
  // Bulb connection: (1.28, -3.4, 2.2)
  const wirePoints2 = [
    new THREE.Vector3(0.35, -3.67, 2.2),
    new THREE.Vector3(0.35, -3.67, 2.35),
    new THREE.Vector3(1.28, -3.48, 2.35),
    new THREE.Vector3(1.28, -3.4, 2.2)
  ];
  extCurve2 = new THREE.CatmullRomCurve3(wirePoints2, false, 'catmullrom', 0.1);
  const wireMesh2 = new THREE.Mesh(new THREE.TubeGeometry(extCurve2, 32, 0.025, 8, false), wireMat);
  circuitGroup.add(wireMesh2);

  // Bulb Base -> Brush 2 (lower post)
  // Bulb connection: (1.52, -3.4, 2.2)
  // Fixed post 2: (0, -2.1, -0.45)
  const wirePoints3 = [
    new THREE.Vector3(1.52, -3.4, 2.2),
    new THREE.Vector3(1.7, -3.4, 2.2),
    new THREE.Vector3(1.7, -3.4, -1.4),
    new THREE.Vector3(0, -2.1, -1.4),
    new THREE.Vector3(0, -2.1, -0.45)
  ];
  extCurve3 = new THREE.CatmullRomCurve3(wirePoints3, false, 'catmullrom', 0.1);
  const wireMesh3 = new THREE.Mesh(new THREE.TubeGeometry(extCurve3, 64, 0.025, 8, false), wireMat);
  circuitGroup.add(wireMesh3);

  // Instantiate external particles
  setupExternalParticles();
}

function buildFieldLines() {
  const lineMat = new THREE.LineBasicMaterial({
    color: 0x00d2ff,
    transparent: true,
    opacity: 0.18
  });

  const gridY = 4;
  const gridZ = 4;
  const startX = -2.4;
  const endX = 2.4;

  for (let i = 0; i < gridY; i++) {
    for (let j = 0; j < gridZ; j++) {
      const y = -0.9 + (i * 1.8 / (gridY - 1));
      const z = -0.7 + (j * 1.4 / (gridZ - 1));

      // Draw horizontal line
      const lineGeom = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(startX, y, z),
        new THREE.Vector3(endX, y, z)
      ]);
      const line = new THREE.Line(lineGeom, lineMat);
      fieldLinesGroup.add(line);

      // Create animated B-field particle
      const pGeom = new THREE.SphereGeometry(0.025, 8, 8);
      const pMat = new THREE.MeshBasicMaterial({ color: 0x00d2ff, transparent: true, opacity: 0.8 });
      const pMesh = new THREE.Mesh(pGeom, pMat);
      
      bFieldParticles.push({
        mesh: pMesh,
        y: y,
        z: z,
        progress: Math.random() // Start random
      });
      fieldLinesGroup.add(pMesh);
    }
  }
}

// --- 3. Particles & Vectors Instantiation ---

function setupRotorParticles() {
  // Clear old
  rotorParticles.forEach(p => {
    if (p.mesh.parent) p.mesh.parent.remove(p.mesh);
  });
  rotorParticles = [];

  const particleCount = 20;
  const geom = new THREE.SphereGeometry(0.04, 8, 8);
  const mat = new THREE.MeshBasicMaterial({ color: 0xffdd44 });

  for (let i = 0; i < particleCount; i++) {
    const mesh = new THREE.Mesh(geom, mat);
    rotorGroup.add(mesh);
    rotorParticles.push({
      mesh: mesh,
      progress: i / particleCount // Even distribution
    });
  }
}

function setupExternalParticles() {
  // Clear old
  extParticles1.forEach(p => {
    if (p.mesh.parent) p.mesh.parent.remove(p.mesh);
  });
  extParticles2.forEach(p => {
    if (p.mesh.parent) p.mesh.parent.remove(p.mesh);
  });
  extParticles3.forEach(p => {
    if (p.mesh.parent) p.mesh.parent.remove(p.mesh);
  });
  extParticles1 = [];
  extParticles2 = [];
  extParticles3 = [];

  const geom = new THREE.SphereGeometry(0.035, 8, 8);
  const mat = new THREE.MeshBasicMaterial({ color: 0xffdd44 });

  // Curve 1 (8 particles)
  for (let i = 0; i < 8; i++) {
    const mesh = new THREE.Mesh(geom, mat);
    scene.add(mesh);
    extParticles1.push({ mesh: mesh, progress: i / 8 });
  }

  // Curve 2 (3 particles)
  for (let i = 0; i < 3; i++) {
    const mesh = new THREE.Mesh(geom, mat);
    scene.add(mesh);
    extParticles2.push({ mesh: mesh, progress: i / 3 });
  }

  // Curve 3 (12 particles)
  for (let i = 0; i < 12; i++) {
    const mesh = new THREE.Mesh(geom, mat);
    scene.add(mesh);
    extParticles3.push({ mesh: mesh, progress: i / 12 });
  }
}

function buildVectorHelpers() {
  // Remove existing
  if (forceArrowLeft) vectorsGroup.remove(forceArrowLeft);
  if (forceArrowRight) vectorsGroup.remove(forceArrowRight);
  if (velArrowLeft) vectorsGroup.remove(velArrowLeft);
  if (velArrowRight) vectorsGroup.remove(velArrowRight);
  
  if (labelFLeft) labelsGroup.remove(labelFLeft);
  if (labelFRight) labelsGroup.remove(labelFRight);
  if (labelVLeft) labelsGroup.remove(labelVLeft);
  if (labelVRight) labelsGroup.remove(labelVRight);

  // Direction templates (placeholder, will be updated)
  const dir = new THREE.Vector3(0, 1, 0);
  const pos = new THREE.Vector3(0, 0, 0);

  // Lorentz Force Arrows (Green)
  forceArrowLeft = new THREE.ArrowHelper(dir, pos, 1, 0x00ff66, 0.25, 0.12);
  forceArrowRight = new THREE.ArrowHelper(dir, pos, 1, 0x00ff66, 0.25, 0.12);
  vectorsGroup.add(forceArrowLeft);
  vectorsGroup.add(forceArrowRight);

  // Velocity Arrows (Orange)
  velArrowLeft = new THREE.ArrowHelper(dir, pos, 1, 0xff7700, 0.25, 0.12);
  velArrowRight = new THREE.ArrowHelper(dir, pos, 1, 0xff7700, 0.25, 0.12);
  vectorsGroup.add(velArrowLeft);
  vectorsGroup.add(velArrowRight);

  // Text overlays (F / v)
  labelFLeft = createTextSprite('F', '#00ff66', 'rgba(0,255,102,0.8)');
  labelFRight = createTextSprite('F', '#00ff66', 'rgba(0,255,102,0.8)');
  labelVLeft = createTextSprite('v', '#ff7700', 'rgba(255,119,0,0.8)');
  labelVRight = createTextSprite('v', '#ff7700', 'rgba(255,119,0,0.8)');

  labelsGroup.add(labelFLeft);
  labelsGroup.add(labelFRight);
  labelsGroup.add(labelVLeft);
  labelsGroup.add(labelVRight);
}

// --- 4. Physics Engine ---

function updatePhysicsParameters() {
  // Convert sliders to float values
  params.speedRPM = parseFloat(document.getElementById('speed-slider').value);
  params.bFieldStrength = parseFloat(document.getElementById('bfield-slider').value);
  params.coilTurns = parseInt(document.getElementById('turns-slider').value);
  params.coilWidth = parseFloat(document.getElementById('width-slider').value);
  params.coilHeight = parseFloat(document.getElementById('height-slider').value);

  // Convert speed RPM to angular velocity omega (rad/s)
  // RPM = rotations per minute -> rad/s: RPM * 2*pi / 60
  omega = params.speedRPM * 2 * Math.PI / 60;

  // Update UI readouts
  document.getElementById('speed-val').innerText = `${params.speedRPM} RPM`;
  document.getElementById('bfield-val').innerText = `${params.bFieldStrength.toFixed(2)} T`;
  document.getElementById('turns-val').innerText = `${params.coilTurns} Turns`;
  document.getElementById('width-val').innerText = `${params.coilWidth.toFixed(1)} m`;
  document.getElementById('height-val').innerText = `${params.coilHeight.toFixed(1)} m`;

  // Sync checkboxes
  params.showBField = document.getElementById('show-bfield-cb').checked;
  params.showCurrent = document.getElementById('show-current-cb').checked;
  params.showForce = document.getElementById('show-force-cb').checked;
  params.showLabels = document.getElementById('show-labels-cb').checked;

  // Re-generate geometry/helpers if scale changes
  rebuildCoilGeometry();
  buildVectorHelpers();

  // Visibility toggles
  fieldLinesGroup.visible = params.showBField;
  particleGroup.visible = params.showCurrent;
  vectorsGroup.visible = params.showForce;
  labelsGroup.visible = params.showLabels;

  // Toggle AC / DC ring groups visibility
  slipRingsGroup.visible = params.isAC;
  commutatorGroup.visible = !params.isAC;
  updateBrushPositions();
}

function runPhysicsTick(dt) {
  // 1. Update Angle (if playing)
  if (params.isPlaying) {
    angle += omega * dt;
    // Keep angle in range [0, 2*PI)
    angle = (angle + 2 * Math.PI) % (2 * Math.PI);
  }

  // Set rotor rotation
  rotorGroup.rotation.y = angle;
  rotorGroup.updateMatrixWorld(true);

  // 2. Physics Equations
  const area = params.coilWidth * params.coilHeight;
  
  // Magnetic Flux: Phi = B * A * cos(theta)
  // Since our coil normal vector aligned with Z at angle = 0, and B field along X:
  // Normal vector is (sin(angle), 0, cos(angle)). B vector is (B, 0, 0).
  // Dot product is B * A * sin(angle).
  // Let's use standard convention: normal points along X at angle = PI/2, so Phi = B*A*cos(angle - PI/2) = B*A*sin(angle)
  magneticFlux = params.bFieldStrength * area * Math.sin(angle);

  // Induced EMF (Faraday's Law): V = -N * dPhi/dt
  // dPhi/dt = B * A * omega * cos(angle)
  // So V_induced = -N * B * A * omega * cos(angle)
  inducedEMF = -params.coilTurns * params.bFieldStrength * area * omega * Math.cos(angle);

  // Output Voltage (after commutation)
  if (params.isAC) {
    outputVoltage = inducedEMF;
  } else {
    // DC split ring commutation acts as absolute value,
    // but the output polarity is determined by rotation direction (omega sign)
    outputVoltage = Math.abs(inducedEMF) * Math.sign(omega);
  }

  // Update telemetry displays
  const angleDeg = (angle * 180 / Math.PI).toFixed(1);
  document.getElementById('stat-angle').innerText = `${angleDeg}°`;
  document.getElementById('stat-flux').innerText = `${magneticFlux.toFixed(3)} Wb`;
  document.getElementById('stat-voltage').innerText = `${outputVoltage.toFixed(2)} V`;
  
  const polarityElement = document.getElementById('stat-polarity');
  if (outputVoltage > 0.05) {
    polarityElement.innerText = '+';
    polarityElement.className = 'stat-value polarity-plus';
  } else if (outputVoltage < -0.05) {
    polarityElement.innerText = '-';
    polarityElement.className = 'stat-value polarity-minus';
  } else {
    polarityElement.innerText = '0';
    polarityElement.className = 'stat-value';
  }

  // 3. Galvanometer Needle Deflection
  // Max voltage corresponds roughly to V_max = N_max * B_max * A_max * omega_max
  // V_max_possible = 25 * 1.0 * (3*3) * (90 * 2*pi/60) = 25 * 9 * 9.4 = ~2100 V (arbitrary scaling)
  // Let's normalize the dial deflection based on the current variables
  const maxVoltageRating = 200; // Reference maximum
  const deflectionAngle = -Math.min(Math.max(outputVoltage / maxVoltageRating, -1.0), 1.0) * (Math.PI / 4.5); // Max 40 deg swing
  
  // Smoothly interpolate needle deflection
  if (galvanometerNeedle) {
    galvanometerNeedle.rotation.z += (deflectionAngle - galvanometerNeedle.rotation.z) * 0.15;
  }

  // 4. Lightbulb glow
  // Filament emissive scale
  const bulbFactor = Math.min(Math.abs(outputVoltage) / 120, 1.5); // saturation limit
  if (bulbFilament && bulbLight) {
    // Filament material glows orange/yellow
    bulbFilament.emissiveIntensity = bulbFactor * 2.5;
    bulbFilament.color.setHex(bulbFactor > 0.1 ? 0xffcc44 : 0x442200);

    // Light source intensity
    bulbLight.intensity = bulbFactor * 1.8;
  }

  // 5. Coil glow matching the induced current
  if (coilMesh) {
    const currentIntensity = Math.min(Math.abs(inducedEMF) / 120, 1.0);
    coilMesh.material.emissiveIntensity = currentIntensity * 1.5;
  }

  // 6. Vector update (Lorentz Force & Velocity)
  updateForcesAndVelocity();
}

function updateForcesAndVelocity() {
  if (!forceArrowLeft || !velArrowLeft) return;

  const w = params.coilWidth;
  const h = params.coilHeight;

  // Find world position of Left vertical segment (z = w/2)
  // and Right vertical segment (z = -w/2) in rotor coordinates
  const localPosLeft = new THREE.Vector3(0, 0, w/2);
  const localPosRight = new THREE.Vector3(0, 0, -w/2);
  
  const worldPosLeft = localPosLeft.clone().applyMatrix4(rotorGroup.matrixWorld);
  const worldPosRight = localPosRight.clone().applyMatrix4(rotorGroup.matrixWorld);

  // Position the arrows at the midpoints of the vertical wires
  forceArrowLeft.position.copy(worldPosLeft);
  forceArrowRight.position.copy(worldPosRight);
  velArrowLeft.position.copy(worldPosLeft);
  velArrowRight.position.copy(worldPosRight);

  // Calculate Velocity vectors
  // v = omega x r. For circular orbit, velocity is tangent.
  // Left side at z_local = w/2. In world: pos = (x, y, z).
  // Velocity direction: tangent CCW viewed from top: (-z_world, 0, x_world)
  const velDirLeft = new THREE.Vector3(-worldPosLeft.z, 0, worldPosLeft.x).normalize();
  const velDirRight = new THREE.Vector3(-worldPosRight.z, 0, worldPosRight.x).normalize();

  // If rotating clockwise (omega < 0), flip velocity vectors
  if (omega < 0) {
    velDirLeft.negate();
    velDirRight.negate();
  }

  const speedScale = Math.min(Math.abs(omega) * w * 0.15, 1.5);
  if (speedScale > 0.05 && params.showForce) {
    velArrowLeft.setDirection(velDirLeft);
    velArrowLeft.setLength(speedScale, 0.18, 0.08);
    velArrowRight.setDirection(velDirRight);
    velArrowRight.setLength(speedScale, 0.18, 0.08);
    
    velArrowLeft.visible = true;
    velArrowRight.visible = true;
  } else {
    velArrowLeft.visible = false;
    velArrowRight.visible = false;
  }

  // Calculate Lorentz force on charges: F = q * (v x B)
  // B field vector is purely along X axis (B, 0, 0)
  const bFieldVec = new THREE.Vector3(params.bFieldStrength, 0, 0);
  
  // left velocity vector in world (unnormalized)
  const worldVelLeft = velDirLeft.clone().multiplyScalar(Math.abs(omega) * w / 2);
  const worldVelRight = velDirRight.clone().multiplyScalar(Math.abs(omega) * w / 2);

  // F = v x B
  const forceLeft = new THREE.Vector3().crossVectors(worldVelLeft, bFieldVec);
  const forceRight = new THREE.Vector3().crossVectors(worldVelRight, bFieldVec);

  // Scale force vector length for visual display
  const forceScale = 1.8;
  const lenLeft = forceLeft.length() * forceScale;
  const lenRight = forceRight.length() * forceScale;

  if (lenLeft > 0.05 && params.showForce) {
    forceArrowLeft.setDirection(forceLeft.clone().normalize());
    forceArrowLeft.setLength(Math.min(lenLeft, 1.8), 0.18, 0.08);
    forceArrowRight.setDirection(forceRight.clone().normalize());
    forceArrowRight.setLength(Math.min(lenRight, 1.8), 0.18, 0.08);

    forceArrowLeft.visible = true;
    forceArrowRight.visible = true;
  } else {
    forceArrowLeft.visible = false;
    forceArrowRight.visible = false;
  }

  // Update label sprite positions
  if (params.showLabels) {
    if (lenLeft > 0.05) {
      labelFLeft.position.copy(worldPosLeft).add(forceLeft.clone().normalize().multiplyScalar(lenLeft * 0.6 + 0.3));
      labelFLeft.visible = true;
    } else {
      labelFLeft.visible = false;
    }
    
    if (lenRight > 0.05) {
      labelFRight.position.copy(worldPosRight).add(forceRight.clone().normalize().multiplyScalar(lenRight * 0.6 + 0.3));
      labelFRight.visible = true;
    } else {
      labelFRight.visible = false;
    }
    
    if (speedScale > 0.05) {
      labelVLeft.position.copy(worldPosLeft).add(velDirLeft.clone().multiplyScalar(speedScale * 0.6 + 0.3));
      labelVRight.position.copy(worldPosRight).add(velDirRight.clone().multiplyScalar(speedScale * 0.6 + 0.3));
      labelVLeft.visible = true;
      labelVRight.visible = true;
    } else {
      labelVLeft.visible = false;
      labelVRight.visible = false;
    }
  } else {
    labelFLeft.visible = false;
    labelFRight.visible = false;
    labelVLeft.visible = false;
    labelVRight.visible = false;
  }
}

// --- 5. Animating Elements (Current Flow, Field Particles) ---

function updateCurrentParticles(dt) {
  // Speed factor proportional to current magnitude (induced EMF)
  // Limit max speed
  const rotorSpeedFactor = inducedEMF * 0.015; 
  const extSpeedFactor = outputVoltage * 0.015;

  // 1. Rotor Loop Particles
  if (params.showCurrent && rotorWireCurve) {
    rotorParticles.forEach(p => {
      // Advance progress parameter along path
      // Handle wrapping in both directions
      p.progress += rotorSpeedFactor * dt;
      if (p.progress > 1.0) p.progress -= 1.0;
      if (p.progress < 0.0) p.progress += 1.0;

      // Position sphere on rotating wire curve
      const localPos = rotorWireCurve.getPointAt(p.progress);
      
      // Convert to world pos and set mesh position
      const worldPos = localPos.clone().applyMatrix4(rotorGroup.matrixWorld);
      p.mesh.position.copy(worldPos);

      // Glow intensity based on current
      p.mesh.material.opacity = Math.min(Math.abs(inducedEMF) / 40, 1.0);
      particleGroup.add(p.mesh); // Ensure it's in the visual container
    });
  } else {
    rotorParticles.forEach(p => particleGroup.remove(p.mesh));
  }

  // 2. External Circuit Wires Particles
  if (params.showCurrent && extCurve1 && extCurve2 && extCurve3) {
    // Wire 1: Brush 1 -> Galv Left (flowing with output voltage)
    extParticles1.forEach(p => {
      p.progress += extSpeedFactor * dt;
      if (p.progress > 1.0) p.progress -= 1.0;
      if (p.progress < 0.0) p.progress += 1.0;

      p.mesh.position.copy(extCurve1.getPointAt(p.progress));
      p.mesh.material.opacity = Math.min(Math.abs(outputVoltage) / 40, 1.0);
      particleGroup.add(p.mesh);
    });

    // Wire 2: Galv Right -> Bulb Left
    extParticles2.forEach(p => {
      p.progress += extSpeedFactor * dt;
      if (p.progress > 1.0) p.progress -= 1.0;
      if (p.progress < 0.0) p.progress += 1.0;

      p.mesh.position.copy(extCurve2.getPointAt(p.progress));
      p.mesh.material.opacity = Math.min(Math.abs(outputVoltage) / 40, 1.0);
      particleGroup.add(p.mesh);
    });

    // Wire 3: Bulb Right -> Brush 2
    extParticles3.forEach(p => {
      p.progress += extSpeedFactor * dt;
      if (p.progress > 1.0) p.progress -= 1.0;
      if (p.progress < 0.0) p.progress += 1.0;

      p.mesh.position.copy(extCurve3.getPointAt(p.progress));
      p.mesh.material.opacity = Math.min(Math.abs(outputVoltage) / 40, 1.0);
      particleGroup.add(p.mesh);
    });
  } else {
    extParticles1.forEach(p => particleGroup.remove(p.mesh));
    extParticles2.forEach(p => particleGroup.remove(p.mesh));
    extParticles3.forEach(p => particleGroup.remove(p.mesh));
  }
}

function updateBFieldParticles(dt) {
  // Speed is constant but scaled by field strength
  const speed = params.bFieldStrength * 1.5;

  bFieldParticles.forEach(p => {
    if (params.isPlaying) {
      p.progress += speed * dt;
      if (p.progress > 1.0) p.progress -= 1.0;
    }

    // Horizontal path: x goes from -2.4 to 2.4
    const x = -2.4 + (p.progress * 4.8);
    p.mesh.position.set(x, p.y, p.z);
    
    // Scale visibility & glow with field strength
    p.mesh.material.opacity = params.bFieldStrength * 0.8;
  });
}

// --- 6. 2D Oscilloscope Renderer ---

function resizeCanvas2D() {
  const width = canvas2D.parentElement.clientWidth;
  const height = canvas2D.parentElement.clientHeight;
  canvas2D.width = width;
  canvas2D.height = height;
}

function drawOscilloscope() {
  const w = canvas2D.width;
  const h = canvas2D.height;

  // Clear background
  ctx2D.fillStyle = '#0a0b12';
  ctx2D.fillRect(0, 0, w, h);

  // Draw Grid lines
  ctx2D.strokeStyle = 'rgba(255, 255, 255, 0.04)';
  ctx2D.lineWidth = 1;

  // Horizontal Grid
  const horizLines = 6;
  for (let i = 1; i < horizLines; i++) {
    const y = i * h / horizLines;
    ctx2D.beginPath();
    ctx2D.moveTo(0, y);
    ctx2D.lineTo(w, y);
    ctx2D.stroke();
  }

  // Vertical Grid
  const vertLines = 10;
  for (let i = 1; i < vertLines; i++) {
    const x = i * w / vertLines;
    ctx2D.beginPath();
    ctx2D.moveTo(x, 0);
    ctx2D.lineTo(x, h);
    ctx2D.stroke();
  }

  // Zero-line (Center reference)
  ctx2D.strokeStyle = 'rgba(255, 255, 255, 0.12)';
  ctx2D.beginPath();
  ctx2D.moveTo(0, h / 2);
  ctx2D.lineTo(w, h / 2);
  ctx2D.stroke();

  // Save history values
  if (params.isPlaying) {
    graphHistory.push({
      ac: inducedEMF,
      dc: outputVoltage
    });
    
    if (graphHistory.length > maxHistoryLength) {
      graphHistory.shift();
    }
  }

  if (graphHistory.length < 2) return;

  // Scaling Factor
  // Reference Max voltage fits in half screen height
  const scaleY = (h / 2) * 0.7 / 150; // scales EMF to fit comfortably

  // Plot AC Wave (Blue)
  ctx2D.strokeStyle = '#00d2ff';
  ctx2D.shadowColor = 'rgba(0, 210, 255, 0.4)';
  ctx2D.shadowBlur = 6;
  ctx2D.lineWidth = 2.5;
  ctx2D.beginPath();

  const stepX = w / maxHistoryLength;
  for (let i = 0; i < graphHistory.length; i++) {
    const x = i * stepX;
    const y = h / 2 - (graphHistory[i].ac * scaleY);
    if (i === 0) {
      ctx2D.moveTo(x, y);
    } else {
      ctx2D.lineTo(x, y);
    }
  }
  ctx2D.stroke();

  // Plot DC Output Wave (Yellow/Orange)
  ctx2D.strokeStyle = '#ffcc00';
  ctx2D.shadowColor = 'rgba(255, 204, 0, 0.4)';
  ctx2D.shadowBlur = 6;
  ctx2D.lineWidth = 2;
  ctx2D.beginPath();

  for (let i = 0; i < graphHistory.length; i++) {
    const x = i * stepX;
    const y = h / 2 - (graphHistory[i].dc * scaleY);
    if (i === 0) {
      ctx2D.moveTo(x, y);
    } else {
      ctx2D.lineTo(x, y);
    }
  }
  ctx2D.stroke();

  // Remove shadow blur for performance/clear text
  ctx2D.shadowBlur = 0;

  // Draw current marker (Vertical line at end of history)
  const currentX = (graphHistory.length - 1) * stepX;
  ctx2D.strokeStyle = 'rgba(255, 255, 255, 0.5)';
  ctx2D.lineWidth = 1;
  ctx2D.beginPath();
  ctx2D.moveTo(currentX, 0);
  ctx2D.lineTo(currentX, h);
  ctx2D.stroke();

  // Pulse dot at current point
  const currentY = h / 2 - (outputVoltage * scaleY);
  ctx2D.fillStyle = '#ffffff';
  ctx2D.beginPath();
  ctx2D.arc(currentX, currentY, 4, 0, Math.PI * 2);
  ctx2D.fill();
}

// --- 7. Event Handlers & Camera Presets ---

function setupUIEventListeners() {
  // Modes toggles
  document.getElementById('mode-ac-btn').addEventListener('click', (e) => {
    params.isAC = true;
    e.currentTarget.classList.add('active');
    document.getElementById('mode-dc-btn').classList.remove('active');
    updatePhysicsParameters();
  });

  document.getElementById('mode-dc-btn').addEventListener('click', (e) => {
    params.isAC = false;
    e.currentTarget.classList.add('active');
    document.getElementById('mode-ac-btn').classList.remove('active');
    updatePhysicsParameters();
  });

  // Inputs
  const sliders = ['speed-slider', 'bfield-slider', 'turns-slider', 'width-slider', 'height-slider'];
  sliders.forEach(id => {
    document.getElementById(id).addEventListener('input', updatePhysicsParameters);
  });

  const checkboxes = ['show-bfield-cb', 'show-current-cb', 'show-force-cb', 'show-labels-cb'];
  checkboxes.forEach(id => {
    document.getElementById(id).addEventListener('change', updatePhysicsParameters);
  });

  // Controls Buttons
  const playBtn = document.getElementById('play-btn');
  playBtn.addEventListener('click', () => {
    params.isPlaying = !params.isPlaying;
    const statusVal = document.getElementById('system-status-val');
    
    if (params.isPlaying) {
      playBtn.className = 'control-circle-btn pause';
      statusVal.innerText = 'RUNNING';
      statusVal.className = 'status-value running';
    } else {
      playBtn.className = 'control-circle-btn play';
      statusVal.innerText = 'PAUSED';
      statusVal.className = 'status-value paused';
    }
  });

  document.getElementById('step-prev-btn').addEventListener('click', () => {
    params.isPlaying = false;
    playBtn.className = 'control-circle-btn play';
    document.getElementById('system-status-val').innerText = 'PAUSED';
    document.getElementById('system-status-val').className = 'status-value paused';
    
    // Step back 5 degrees
    angle = (angle - (5 * Math.PI / 180) + 2 * Math.PI) % (2 * Math.PI);
    runPhysicsTick(0);
  });

  document.getElementById('step-next-btn').addEventListener('click', () => {
    params.isPlaying = false;
    playBtn.className = 'control-circle-btn play';
    document.getElementById('system-status-val').innerText = 'PAUSED';
    document.getElementById('system-status-val').className = 'status-value paused';

    // Step forward 5 degrees
    angle = (angle + (5 * Math.PI / 180)) % (2 * Math.PI);
    runPhysicsTick(0);
  });

  document.getElementById('reset-btn').addEventListener('click', () => {
    angle = 0;
    graphHistory = [];
    runPhysicsTick(0);
  });

  // Cameras
  const camButtons = {
    'cam-perspective-btn': 'perspective',
    'cam-top-btn': 'top',
    'cam-side-btn': 'side',
    'cam-commutator-btn': 'commutator'
  };

  Object.entries(camButtons).forEach(([id, preset]) => {
    document.getElementById(id).addEventListener('click', (e) => {
      // Clear active states
      Object.keys(camButtons).forEach(bId => document.getElementById(bId).classList.remove('active'));
      
      e.currentTarget.classList.add('active');
      setCameraPreset(preset);
    });
  });
}

function setCameraPreset(preset) {
  if (preset === 'perspective') {
    targetCamPos.set(6, 4, 8);
    targetLookAt.set(0, 0, 0);
  } else if (preset === 'top') {
    targetCamPos.set(0.01, 8.5, 0); // Slight x offset avoids gimbal lock in OrbitControls
    targetLookAt.set(0, 0, 0);
  } else if (preset === 'side') {
    targetCamPos.set(8.5, 0, 0);
    targetLookAt.set(0, 0, 0);
  } else if (preset === 'commutator') {
    targetCamPos.set(1.4, -1.5, 1.2);
    targetLookAt.set(0, -2.0, 0);
  }
}

function onWindowResize() {
  const w = container.clientWidth || window.innerWidth;
  const h = container.clientHeight || window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  resizeCanvas2D();
}

// --- 8. Animation & Render Loop ---

function animate() {
  requestAnimationFrame(animate);

  const dt = clock.getDelta();

  // Smoothly interpolate camera position and controls target (lerping)
  camera.position.lerp(targetCamPos, 0.06);
  controls.target.lerp(targetLookAt, 0.06);
  controls.update();

  // Lerp brushes position based on target AC/DC state
  if (brushLeft && brushRight) {
    brushLeft.position.lerp(targetBrushLeftPos, 0.12);
    brushRight.position.lerp(targetBrushRightPos, 0.12);
  }

  // Physics updating
  runPhysicsTick(dt);

  // Particles animations
  updateCurrentParticles(dt);
  updateBFieldParticles(dt);

  // Oscilloscope drawing
  drawOscilloscope();

  // 3D Rendering
  renderer.render(scene, camera);
}

// Start everything
window.addEventListener('DOMContentLoaded', init);
