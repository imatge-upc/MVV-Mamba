// The Neurocomputing studio renderer and inset layout, adapted to a calibrated camera rig.
// The inset and the animated meshes follow the same presented video frame.
const demo = document.querySelector('#reconstruction');
const fallback = document.querySelector('#mesh-fallback');
const status = document.querySelector('.mesh-status');
const scenePicker = demo.querySelector('.mesh-scenes');
const sceneButtons = [...scenePicker.querySelectorAll('button')];
const assetVersions = { grappling: 'harmony4d-clips', ballroom: 'ballroom-12-cameras' };
let viewer = demo.querySelector('.mesh-viewer');
const viewerTemplate = viewer.cloneNode(true);
let active;

async function fetchAsset(directory, name, signal) {
  const url = new URL(name, directory);
  url.searchParams.set('v', directory.searchParams.get('v'));
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`Unable to load ${name} (${response.status})`);
  return response;
}

async function loadTracks(directory, meta, signal) {
  const response = await fetchAsset(directory, 'tracks.bin.gz', signal);
  let data = await response.arrayBuffer();
  const header = new Uint8Array(data, 0, 2);
  // Some static hosts already decompress files served with Content-Encoding.
  if (header[0] === 31 && header[1] === 139) {
    const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'));
    data = await new Response(stream).arrayBuffer();
  }
  const stride = meta.people * meta.vertices * 3;
  if (data.byteLength !== 2 * (meta.indices + stride * meta.frameCount)) {
    throw new Error('Incomplete mesh track');
  }
  const faces = new Uint16Array(data, 0, meta.indices);
  const positions = new Int16Array(data, faces.byteLength);
  for (let i = stride; i < positions.length; i++) positions[i] += positions[i - stride];
  const supportHeights = new Float32Array(meta.frameCount);
  const personHeights = new Float32Array(meta.frameCount * meta.people);
  const personStride = meta.vertices * 3;
  for (let frame = 0; frame < meta.frameCount; frame++) {
    let support = Infinity;
    for (let person = 0; person < meta.people; person++) {
      const start = frame * stride + person * personStride;
      let lowest = Infinity;
      for (let z = start + 2; z < start + personStride; z += 3) {
        lowest = Math.min(lowest, positions[z]);
      }
      personHeights[frame * meta.people + person] = lowest;
      support = Math.min(support, lowest);
    }
    supportHeights[frame] = support;
  }
  // The models can drift vertically in world space. Smooth the displayed
  // plane while keeping it just below the lowest foot, knee, or hand contact.
  const floorHeights = supportHeights.map((height, frame) => {
    let weightedHeight = 0;
    for (let offset = -4; offset <= 4; offset++) {
      const neighbor = Math.max(0, Math.min(meta.frameCount - 1, frame + offset));
      weightedHeight += (5 - Math.abs(offset)) * supportHeights[neighbor];
    }
    return (Math.max(height - 10, Math.min(height, weightedHeight / 25)) - 3) / 1000;
  });
  return { faces, positions, floorHeights, personHeights };
}

async function loadVideo(directory, video, signal) {
  // A local preview or static host may serve MP4 without byte-range support.
  // A blob URL gives the decoder the same seekable clip on every host.
  const blob = await (await fetchAsset(directory, 'cameras.mp4', signal)).blob();
  signal.throwIfAborted();
  const url = URL.createObjectURL(blob);
  return new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => {
      video.pause();
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(url);
      reject(signal.reason);
    }, { once: true });
    video.addEventListener('loadeddata', resolve, { once: true, signal });
    video.addEventListener('error', () => reject(new Error('Camera video unavailable')), { once: true, signal });
    video.muted = true;
    video.playsInline = true;
    video.loop = true;
    video.preload = 'auto';
    video.src = url;
    video.load();
  });
}

async function start(root, sceneName, controller) {
  const { signal } = controller;
  const directory = new URL(`../3d/${sceneName}/`, import.meta.url);
  directory.searchParams.set('v', assetVersions[sceneName]);
  const video = document.createElement('video');
  const [THREE, meta] = await Promise.all([
    import('./vendor/three-viewer-0.170.0.js?v=camera-rig'),
    fetchAsset(directory, 'scene.json', signal).then(response => response.json())
  ]);
  const [track] = await Promise.all([loadTracks(directory, meta, signal), loadVideo(directory, video, signal)]);
  signal.throwIfAborted();
  const source = root.querySelector('.mesh-source');
  const canvas = root.querySelector('.mesh-render');
  const play = root.querySelector('.mesh-play');
  const scrub = root.querySelector('.mesh-scrub');
  const frameLabel = root.querySelector('.mesh-frame');
  const reset = root.querySelector('.mesh-reset');
  const rigButton = root.querySelector('.mesh-rig');
  const picker = root.querySelector('.mesh-camera-buttons');
  const { tileWidth: width, tileHeight: height } = meta;
  source.width = width;
  source.height = height;
  const sourceContext = source.getContext('2d', { alpha: false });
  // Keep the entire presented frame so a paused camera change is synchronous.
  const mosaic = document.createElement('canvas');
  mosaic.width = video.videoWidth;
  mosaic.height = video.videoHeight;
  const mosaicContext = mosaic.getContext('2d', { alpha: false });
  const mosaicTexture = new THREE.CanvasTexture(mosaic);
  mosaicTexture.colorSpace = THREE.SRGBColorSpace;
  mosaicTexture.generateMipmaps = false;
  mosaicTexture.minFilter = THREE.LinearFilter;
  const renderer = new THREE.WebGLRenderer({
    canvas, antialias: true, alpha: false, powerPreference: 'high-performance'
  });
  signal.addEventListener('abort', () => {
    mosaicTexture.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  }, { once: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = .98;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xffffff);
  scene.fog = new THREE.Fog(0xffffff, 6, 12);
  const center = new THREE.Vector3().fromArray(meta.center);
  const sky = new THREE.HemisphereLight(0xffffff, 0xdbe4ef, .85);
  sky.position.set(0, 0, 12);
  scene.add(sky);
  // Studio key, fill and rim lights follow the original viewer in a Z-up scene.
  const studioLights = [
    [0xfffdf9, 1.2, [4.5, -5.5, 8.5]],
    [0xeef5ff, .55, [-6, -3, 4]],
    [0xffffff, .4, [0, 6.5, 5]]
  ];
  studioLights.forEach(([color, intensity, offset], index) => {
    const light = new THREE.DirectionalLight(color, intensity);
    light.position.fromArray(offset).add(center);
    light.target.position.copy(center);
    if (index === 0) {
      light.castShadow = true;
      light.shadow.mapSize.set(1024, 1024);
      Object.assign(light.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3, near: 1, far: 22 });
      light.shadow.camera.updateProjectionMatrix();
      light.shadow.bias = -.0005;
      light.shadow.normalBias = .018;
      light.shadow.radius = 3.5;
    }
    scene.add(light.target);
    scene.add(light);
  });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(22, 22), new THREE.ShadowMaterial({ opacity: .16 }));
  ground.position.set(center.x, center.y, meta.floor);
  ground.receiveShadow = true;
  scene.add(ground);
  const grid = new THREE.GridHelper(22, 44, 0xcbd5e1, 0xe2e8f0);
  grid.rotation.x = Math.PI / 2;
  grid.position.set(center.x, center.y, meta.floor + .002);
  grid.material.transparent = true;
  grid.material.opacity = .64;
  scene.add(grid);

  const camera = new THREE.PerspectiveCamera(42, width / height, 0.05, 50);
  camera.up.set(0, 0, 1);
  camera.position.set(0, -4, 1);
  const controls = new THREE.OrbitControls(camera, canvas);
  signal.addEventListener('abort', () => controls.dispose(), { once: true });
  controls.enablePan = false;
  controls.minDistance = .8;
  controls.maxDistance = 27;
  const render = () => renderer.render(scene, camera);
  controls.addEventListener('change', render);
  controls.addEventListener('start', () => { reset.disabled = false; });

  const meshes = Array.from({ length: meta.people }, (_, p) => {
    const geometry = new THREE.BufferGeometry();
    geometry.setIndex(new THREE.BufferAttribute(track.faces, 1));
    const position = new THREE.BufferAttribute(new Float32Array(meta.vertices * 3), 3);
    position.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', position);
    const material = new THREE.MeshStandardMaterial({
      color: [0x9b8ec4, 0xd99694][p], roughness: .84
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.castShadow = true;
    scene.add(mesh);
    return mesh;
  });

  const rig = new THREE.Group();
  scene.add(rig);
  const planeMaterial = new THREE.MeshBasicMaterial({
    map: mosaicTexture, side: THREE.DoubleSide, toneMapped: false, fog: false
  });
  const outlineMaterial = new THREE.LineBasicMaterial({
    color: 0x526581, transparent: true, opacity: .8, fog: false
  });
  const hoverMaterial = new THREE.LineBasicMaterial({ color: 0x2563eb, fog: false, toneMapped: false });
  const frustums = [];
  const rigPoints = [center];
  const cameraPlanes = meta.cameras.map((view, index) => {
    const origin = new THREE.Vector3().fromArray(view.position);
    const forward = new THREE.Vector3().fromArray(view.forward);
    const up = new THREE.Vector3().fromArray(view.up);
    const right = new THREE.Vector3().crossVectors(forward, up);
    const distance = Math.min(1.5, origin.distanceTo(center) * .32);
    const corners = [[0, 0], [width, 0], [width, height], [0, height]].map(([x, y]) =>
      origin.clone().addScaledVector(forward, distance)
        .addScaledVector(right, (x - view.cx) / view.fx * distance)
        .addScaledVector(up, (view.cy - y) / view.fy * distance)
    );
    rigPoints.push(origin, ...corners);
    const col = index % meta.tileColumns;
    const row = Math.floor(index / meta.tileColumns);
    const u0 = (col * width + .5) / mosaic.width;
    const u1 = ((col + 1) * width - .5) / mosaic.width;
    const v0 = 1 - (row * height + .5) / mosaic.height;
    const v1 = 1 - ((row + 1) * height - .5) / mosaic.height;
    const geometry = new THREE.BufferGeometry().setFromPoints(corners);
    geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([u0, v0, u1, v0, u1, v1, u0, v1]), 2));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    const plane = new THREE.Mesh(geometry, planeMaterial);
    plane.userData.index = index;
    const edges = corners.flatMap((corner, i) => [origin, corner, corner, corners[(i + 1) % 4]]);
    const frustum = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(edges), outlineMaterial);
    frustums.push(frustum);
    rig.add(plane, frustum);
    return plane;
  });
  const rigCenter = new THREE.Box3().setFromPoints(rigPoints).getCenter(new THREE.Vector3());
  const rigDirection = new THREE.Vector3(0, -1, 1.25).normalize();

  let selected = meta.cameras.findIndex(view => view.id === '10');
  if (selected < 0) selected = 0;
  let rigMode = true;
  let frame = -1;
  function updateProjection() {
    if (rigMode) {
      camera.aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight);
      camera.updateProjectionMatrix();
      return;
    }
    const view = meta.cameras[selected];
    const n = camera.near;
    const top = view.cy * n / view.fy;
    const bottom = -(height - view.cy) * n / view.fy;
    // Keep the source camera's vertical framing and principal point. Widen
    // the horizontal frustum for the larger studio canvas without stretching.
    const midpoint = (width / 2 - view.cx) * n / view.fx;
    const halfWidth = (top - bottom) * canvas.clientWidth / Math.max(1, canvas.clientHeight) / 2;
    camera.projectionMatrix.makePerspective(
      midpoint - halfWidth, midpoint + halfWidth, top, bottom, n, camera.far
    );
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  }

  function resetView() {
    if (rigMode) {
      const aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight);
      const tangent = Math.tan(camera.fov * Math.PI / 360);
      const right = new THREE.Vector3(0, 0, 1).cross(rigDirection).negate().normalize();
      const up = new THREE.Vector3().crossVectors(rigDirection, right);
      const offset = new THREE.Vector3();
      const distance = Math.max(...rigPoints.map(point => {
        offset.copy(point).sub(rigCenter);
        const fit = Math.max(Math.abs(offset.dot(up)), Math.abs(offset.dot(right)) / aspect);
        return offset.dot(rigDirection) + 1.14 * fit / tangent;
      }));
      // The elevated overview sits farther away than the source cameras.
      // Keep the subjects crisp and let the studio floor fade beyond the rig.
      scene.fog.near = distance + .35;
      scene.fog.far = distance + 8;
      camera.up.set(0, 0, 1);
      camera.position.copy(rigCenter).addScaledVector(rigDirection, distance);
      controls.target.copy(rigCenter);
    } else {
      scene.fog.near = 6;
      scene.fog.far = 12;
      const view = meta.cameras[selected];
      camera.position.fromArray(view.position);
      camera.up.fromArray(view.up);
      const forward = new THREE.Vector3().fromArray(view.forward);
      const depth = center.clone().sub(camera.position).dot(forward);
      controls.target.copy(camera.position).addScaledVector(forward, depth);
    }
    updateProjection();
    controls.update();
    reset.disabled = true;
    render();
  }

  function drawSource() {
    sourceContext.drawImage(mosaic, selected % meta.tileColumns * width, Math.floor(selected / meta.tileColumns) * height,
      width, height, 0, 0, width, height);
  }

  function present(time) {
    const next = Math.max(0, Math.min(meta.frameCount - 1, Math.floor(time * meta.fps + .0001)));
    mosaicContext.drawImage(video, 0, 0);
    mosaicTexture.needsUpdate = true;
    drawSource();
    if (frame === next) return;
    frame = next;
    ground.position.z = track.floorHeights[frame];
    grid.position.z = ground.position.z + .002;
    for (const [p, mesh] of meshes.entries()) {
      const attr = mesh.geometry.attributes.position;
      const offset = (frame * meta.people + p) * attr.array.length;
      for (let i = 0; i < attr.array.length; i++) attr.array[i] = track.positions[offset + i] / 1000;
      // Bring likely contacts down to the display floor. Fade the correction
      // out for higher poses so an airborne person can still lift off.
      const clearance = track.personHeights[frame * meta.people + p] / 1000 - ground.position.z;
      const lift = Math.max(0, Math.min(1, (clearance - .075) / .105));
      const contactWeight = 1 - lift * lift * (3 - 2 * lift);
      mesh.position.z = -Math.max(0, clearance - .003) * contactWeight;
      attr.needsUpdate = true;
      mesh.geometry.computeVertexNormals();
    }
    scrub.value = frame;
    const label = `Frame ${String(meta.firstFrame + frame).padStart(3, '0')}`;
    frameLabel.value = label;
    scrub.setAttribute('aria-valuetext', label);
    render();
  }

  const cameraButtons = meta.cameras.map((view, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = view.id;
    button.setAttribute('aria-label', `Camera ${view.id}`);
    button.addEventListener('click', () => selectCamera(index));
    picker.append(button);
    return button;
  });
  const hint = root.querySelector('.mesh-hint');
  const rigHint = hint.textContent;
  let hoveredCamera = null;
  function highlightCamera(index) {
    if (index === hoveredCamera) return;
    if (hoveredCamera !== null) {
      frustums[hoveredCamera].material = outlineMaterial;
      cameraButtons[hoveredCamera].classList.remove('is-previewed');
    }
    hoveredCamera = index;
    if (index !== null) {
      frustums[index].material = hoverMaterial;
      cameraButtons[index].classList.add('is-previewed');
    }
    canvas.classList.toggle('is-camera-target', index !== null);
    hint.textContent = index === null ? rigHint : `Click to view Camera ${meta.cameras[index].id}`;
    render();
  }
  function selectCamera(index) {
    selected = index;
    root.querySelector('#mesh-camera-name').textContent = `Camera ${meta.cameras[index].id}`;
    drawSource();
    setView(false);
  }
  function setView(showRig) {
    highlightCamera(null);
    rigMode = showRig;
    rig.visible = showRig;
    root.dataset.view = showRig ? 'rig' : 'camera';
    rigButton.setAttribute('aria-pressed', String(showRig));
    cameraButtons.forEach((button, index) => button.setAttribute('aria-pressed', String(!showRig && index === selected)));
    root.querySelector('#mesh-title').textContent = showRig ? `${meta.cameras.length}-camera rig` : '3D reconstruction';
    hint.textContent = showRig ? rigHint : 'Drag to orbit · Scroll to zoom';
    resetView();
  }
  rigButton.addEventListener('click', () => setView(true));
  reset.addEventListener('click', resetView);
  const pointer = new THREE.Vector2();
  const raycaster = new THREE.Raycaster();
  function cameraAtPointer(event) {
    const rect = canvas.getBoundingClientRect();
    pointer.set((event.clientX - rect.left) / rect.width * 2 - 1, 1 - (event.clientY - rect.top) / rect.height * 2);
    raycaster.setFromCamera(pointer, camera);
    const [hit] = raycaster.intersectObjects(cameraPlanes, false);
    return hit?.object.userData.index ?? null;
  }
  let down;
  canvas.addEventListener('pointerdown', event => {
    down = event.isPrimary && event.button === 0 ? [event.clientX, event.clientY] : null;
  });
  canvas.addEventListener('pointercancel', () => { down = null; });
  canvas.addEventListener('pointermove', event => {
    if (rigMode && event.pointerType === 'mouse') {
      highlightCamera(event.buttons === 0 ? cameraAtPointer(event) : null);
    }
  });
  canvas.addEventListener('pointerleave', () => highlightCamera(null));
  canvas.addEventListener('pointerup', event => {
    const start = down;
    down = null;
    if (!rigMode || !event.isPrimary || !start || Math.hypot(event.clientX - start[0], event.clientY - start[1]) > 5) return;
    const index = cameraAtPointer(event);
    if (index !== null) selectCamera(index);
  });
  canvas.addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    const offset = camera.position.clone().sub(controls.target);
    const axis = event.key === 'ArrowLeft' || event.key === 'ArrowRight'
      ? new THREE.Vector3(0, 0, 1)
      : new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
    offset.applyAxisAngle(axis, ['ArrowLeft', 'ArrowUp'].includes(event.key) ? .1 : -.1);
    camera.position.copy(controls.target).add(offset);
    controls.update();
    reset.disabled = false;
  });

  let visible = false;
  let wantsPlay = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  function updatePlayback() {
    if (wantsPlay && visible && !document.hidden) {
      video.play().catch(error => {
        if (error.name !== 'AbortError') wantsPlay = false;
      });
    } else {
      video.pause();
    }
  }
  function updateButton() {
    play.classList.toggle('playing', !video.paused);
    play.setAttribute('aria-label', video.paused ? 'Play sequence' : 'Pause sequence');
  }
  video.addEventListener('play', updateButton);
  video.addEventListener('pause', updateButton);
  play.addEventListener('click', () => {
    wantsPlay = video.paused;
    updatePlayback();
  });
  scrub.max = meta.frameCount - 1;
  scrub.addEventListener('input', () => {
    wantsPlay = false;
    video.pause();
    // Seek inside the frame interval to avoid rounding down at its boundary.
    video.currentTime = (Number(scrub.value) + .25) / meta.fps;
  });
  video.addEventListener('seeked', () => { if (!video.seeking) present(video.currentTime); });

  if ('requestVideoFrameCallback' in video) {
    let callback;
    const decoded = (_, info) => {
      if (!video.seeking && !video.paused) present(info.mediaTime);
      callback = video.requestVideoFrameCallback(decoded);
    };
    callback = video.requestVideoFrameCallback(decoded);
    signal.addEventListener('abort', () => video.cancelVideoFrameCallback(callback), { once: true });
  } else {
    let raf;
    const tick = () => {
      if (!video.paused && !video.seeking) present(video.currentTime);
      if (!video.paused) raf = requestAnimationFrame(tick);
    };
    video.addEventListener('play', () => { cancelAnimationFrame(raf); tick(); });
    video.addEventListener('pause', () => cancelAnimationFrame(raf));
    signal.addEventListener('abort', () => cancelAnimationFrame(raf), { once: true });
  }

  function fail() {
    if (!signal.aborted) showFallback(controller);
  }
  canvas.addEventListener('webglcontextlost', fail, { once: true, signal });
  video.addEventListener('error', fail, { once: true, signal });
  root.hidden = false;
  fallback.hidden = true;
  delete root.dataset.loading;
  const resize = () => {
    renderer.setSize(Math.max(1, canvas.clientWidth), Math.max(1, canvas.clientHeight), false);
    if (rigMode && reset.disabled) {
      resetView();
      return;
    }
    updateProjection();
    render();
  };
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(canvas);
  resize();
  present(0);
  setView(true);
  const intersectionObserver = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    updatePlayback();
  });
  intersectionObserver.observe(root);
  signal.addEventListener('abort', () => {
    resizeObserver.disconnect();
    intersectionObserver.disconnect();
  }, { once: true });
  document.addEventListener('visibilitychange', updatePlayback, { signal });
}

function showFallback(controller) {
  if (active !== controller) return;
  controller.abort();
  viewer.hidden = true;
  fallback.hidden = false;
  status.textContent = 'The interactive reconstruction is unavailable. The project figure is shown below.';
  status.hidden = false;
}

function selectScene(button) {
  if (active && !active.signal.aborted && button.getAttribute('aria-pressed') === 'true') return;
  const alreadyVisible = !viewer.hidden;
  active?.abort();
  const controller = new AbortController();
  active = controller;
  const next = viewerTemplate.cloneNode(true);
  next.hidden = !alreadyVisible;
  next.dataset.loading = '';
  viewer.replaceWith(next);
  viewer = next;
  status.hidden = true;
  sceneButtons.forEach(item => item.setAttribute('aria-pressed', String(item === button)));
  start(next, button.dataset.meshScene, controller).catch(error => {
    if (controller.signal.aborted) return;
    console.warn('MVV-Mamba viewer:', error);
    showFallback(controller);
  });
}

sceneButtons.forEach(button => button.addEventListener('click', () => selectScene(button)));
scenePicker.hidden = false;
selectScene(sceneButtons[0]);
window.addEventListener('pagehide', event => {
  if (!event.persisted) active?.abort();
});
