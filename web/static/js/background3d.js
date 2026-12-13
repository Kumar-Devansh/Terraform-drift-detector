// Decorative, input-transparent infrastructure scene. Three.js is loaded on demand
// from a pinned CDN version; failure leaves the dashboard unchanged.
(async function startBackgroundScene() {
  const THREE_CDN = 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';
  const canvas = document.getElementById('bg-3d');
  if (!canvas) return;

  let THREE;
  try {
    THREE = await import(THREE_CDN);
  } catch (_) {
    return;
  }

  let renderer;
  let observer;
  let frameId = 0;
  let disposed = false;
  const listeners = [];
  const props = [];
  const links = [];
  const sharedGeometries = new Set();
  const sharedMaterials = new Set();
  const pointer = { x: 0, y: 0, targetX: 0, targetY: 0 };
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  const listen = (target, name, handler, options) => {
    target.addEventListener(name, handler, options);
    listeners.push(() => target.removeEventListener(name, handler, options));
  };

  function dispose() {
    if (disposed) return;
    disposed = true;
    if (frameId) cancelAnimationFrame(frameId);
    observer?.disconnect();
    listeners.forEach(remove => remove());
    sharedGeometries.forEach(geometry => geometry.dispose());
    sharedMaterials.forEach(material => material.dispose());
    renderer?.dispose();
  }

  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: window.innerWidth >= 768,
      powerPreference: 'low-power',
    });
  } catch (_) {
    return;
  }

  try {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;

    const scene = new THREE.Scene();
    const halfHeight = 5.1;
    const camera = new THREE.OrthographicCamera(-8, 8, halfHeight, -halfHeight, 0.1, 60);
    camera.position.set(0, 0, 18);
    camera.lookAt(0, 0, 0);

    const ambient = new THREE.AmbientLight(0xe4edff, 1.7);
    const directional = new THREE.DirectionalLight(0xd9e7ff, 2.0);
    directional.position.set(-5, 8, 10);
    scene.add(ambient, directional);

    const materials = createMaterials();
    const geometries = createGeometries();
    const propSpecs = [
      { kind: 'server', u: -0.79, v: 0.13, z: 0.1 },
      { kind: 'database', u: -0.79, v: -0.46, z: 0.2 },
      { kind: 'cloud', u: -0.38, v: 0.72, z: -0.3 },
      { kind: 'server', u: 0.79, v: 0.53, z: 0.15 },
      { kind: 'database', u: 0.80, v: -0.08, z: 0.3 },
      { kind: 'cloud', u: 0.34, v: -0.72, z: -0.25 },
      { kind: 'server', u: 0.78, v: -0.65, z: 0.05 },
      { kind: 'database', u: -0.78, v: 0.68, z: 0.25 },
    ];

    propSpecs.forEach((spec, index) => {
      const group = spec.kind === 'server'
        ? createServer(THREE, geometries, materials)
        : spec.kind === 'database'
          ? createDatabase(THREE, geometries, materials)
          : createCloud(THREE, geometries, materials);
      group.userData.sceneIndex = index;
      group.userData.kind = spec.kind;
      group.userData.anchor = spec;
      group.userData.phase = index * 0.83;
      group.userData.baseRotation = spec.kind === 'server' ? 0.08 : 0;
      group.userData.leds = group.userData.leds || [];
      scene.add(group);
      props.push(group);
    });

    createConnections(THREE, scene, props, geometries, materials);

    const isDark = () => {
      const root = document.documentElement;
      return root.dataset.theme === 'dark' || root.classList.contains('dark');
    };

    function applyTheme() {
      const dark = isDark();
      materials.body.color.set(dark ? '#263758' : '#dce8fb');
      materials.slot.color.set(dark ? '#111c31' : '#f5f8ff');
      materials.database.color.set(dark ? '#263b63' : '#dbe6fa');
      materials.cloud.color.set(dark ? '#1b3154' : '#eaf2ff');
      materials.body.emissive.set(dark ? '#153a72' : '#000000');
      materials.slot.emissive.set(dark ? '#133a72' : '#000000');
      materials.database.emissive.set(dark ? '#173d79' : '#000000');
      materials.cloud.emissive.set(dark ? '#10305c' : '#000000');
      [materials.body, materials.slot, materials.database, materials.cloud].forEach(material => {
        material.wireframe = dark;
        material.opacity = dark ? 0.48 : 0.42;
        material.emissiveIntensity = dark ? 0.48 : 0;
        material.needsUpdate = true;
      });
      materials.connection.color.set(dark ? '#60cfff' : '#6b89d9');
      materials.packet.color.set(dark ? '#83e4ff' : '#526ee8');
      materials.connection.opacity = dark ? 0.42 : 0.2;
      materials.packet.opacity = dark ? 0.95 : 0.72;
      materials.ledGreen.emissiveIntensity = dark ? 2.4 : 0.75;
      materials.ledBlue.emissiveIntensity = dark ? 2.8 : 0.9;
      materials.ledOrange.emissiveIntensity = dark ? 2.1 : 0.65;
      canvas.style.opacity = dark ? '0.7' : '0.62';
      renderOnce();
    }

    function applyResponsiveLayout() {
      const width = window.innerWidth;
      const height = window.innerHeight;
      const aspect = Math.max(width / Math.max(height, 1), 0.35);
      const halfWidth = halfHeight * aspect;
      camera.left = -halfWidth;
      camera.right = halfWidth;
      camera.top = halfHeight;
      camera.bottom = -halfHeight;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(width, height, false);

      const mobile = width < 768;
      props.forEach((group, index) => {
        const anchor = group.userData.anchor;
        group.position.set(anchor.u * halfWidth, anchor.v * halfHeight, anchor.z);
        group.scale.setScalar(mobile ? 0.72 : 1);
        group.visible = !mobile || index < 5;
      });
      updateConnections(props, links);
      updateAnimationMode();
    }

    function updateAnimationMode() {
      const staticScene = window.innerWidth < 768 || reducedMotion.matches || document.hidden;
      if (staticScene) {
        if (frameId) cancelAnimationFrame(frameId);
        frameId = 0;
        renderOnce();
      } else if (!frameId) {
        frameId = requestAnimationFrame(animate);
      }
    }

    function renderOnce() {
      if (disposed) return;
      try {
        renderer.render(scene, camera);
      } catch (_) {
        dispose();
      }
    }

    function animate(timestamp) {
      frameId = 0;
      if (disposed || document.hidden) return;
      const seconds = timestamp * 0.001;
      const halfWidth = halfHeight * Math.max(window.innerWidth / Math.max(window.innerHeight, 1), 0.35);
      camera.position.x += (pointer.targetX * halfWidth * 0.025 - camera.position.x) * 0.025;
      camera.position.y += (pointer.targetY * halfHeight * 0.025 - camera.position.y) * 0.025;

      props.forEach(group => {
        const anchor = group.userData.anchor;
        const phase = group.userData.phase;
        const y = anchor.v * halfHeight;
        group.position.y = y + Math.sin(seconds * 0.34 + phase) * 0.12;
        group.rotation.y = group.userData.baseRotation + Math.sin(seconds * 0.19 + phase) * 0.08;
        group.rotation.x = Math.sin(seconds * 0.16 + phase) * 0.025;
        (group.userData.leds || []).forEach((led, index) => {
          const pulse = 0.55 + 0.45 * Math.sin(seconds * (2.2 + index * 0.25) + phase + index);
          led.material.emissiveIntensity = led.userData.baseIntensity * pulse;
        });
      });

      links.forEach(link => {
        const t = (seconds * link.speed + link.offset) % 1;
        link.packet.position.copy(link.curve.getPoint(t));
      });

      try {
        renderer.render(scene, camera);
      } catch (_) {
        dispose();
        return;
      }
      if (!disposed && !document.hidden) frameId = requestAnimationFrame(animate);
    }

    function onPointerMove(event) {
      pointer.targetX = (event.clientX / Math.max(window.innerWidth, 1)) * 2 - 1;
      pointer.targetY = 1 - (event.clientY / Math.max(window.innerHeight, 1)) * 2;
    }

    function onVisibilityChange() {
      if (document.hidden) {
        if (frameId) cancelAnimationFrame(frameId);
        frameId = 0;
      } else {
        updateAnimationMode();
      }
    }

    applyResponsiveLayout();
    applyTheme();
    observer = new MutationObserver(applyTheme);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme'] });
    listen(window, 'resize', applyResponsiveLayout, { passive: true });
    listen(window, 'pointermove', onPointerMove, { passive: true });
    listen(document, 'visibilitychange', onVisibilityChange);
    listen(reducedMotion, 'change', updateAnimationMode);
    listen(window, 'pagehide', dispose, { once: true });
    updateAnimationMode();
    canvas.dataset.sceneReady = 'true';

    function createMaterials() {
      const physical = (color, opacity) => {
        const material = new THREE.MeshPhysicalMaterial({
          color,
          metalness: 0.08,
          roughness: 0.32,
          clearcoat: 0.28,
          clearcoatRoughness: 0.3,
          transparent: true,
          opacity,
          depthWrite: false,
        });
        sharedMaterials.add(material);
        return material;
      };
      const led = (color, intensity) => {
        const material = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: intensity, roughness: 0.32 });
        sharedMaterials.add(material);
        return material;
      };
      const connection = new THREE.LineBasicMaterial({ color: '#6b89d9', transparent: true, opacity: 0.2 });
      const packet = new THREE.MeshBasicMaterial({ color: '#526ee8', transparent: true, opacity: 0.72 });
      sharedMaterials.add(connection, packet);
      return {
        body: physical('#dce8fb', 0.42),
        slot: physical('#f5f8ff', 0.55),
        database: physical('#dbe6fa', 0.48),
        cloud: physical('#eaf2ff', 0.34),
        ledGreen: led('#43d49b', 0.75),
        ledBlue: led('#4c92ff', 0.9),
        ledOrange: led('#f5a45b', 0.65),
        connection,
        packet,
      };
    }

    function createGeometries() {
      const rounded = (width, height, depth, radius) => {
        const shape = new THREE.Shape();
        const x = width / 2;
        const y = height / 2;
        const r = Math.min(radius, width / 2, height / 2);
        shape.moveTo(-x + r, -y);
        shape.lineTo(x - r, -y);
        shape.quadraticCurveTo(x, -y, x, -y + r);
        shape.lineTo(x, y - r);
        shape.quadraticCurveTo(x, y, x - r, y);
        shape.lineTo(-x + r, y);
        shape.quadraticCurveTo(-x, y, -x, y - r);
        shape.lineTo(-x, -y + r);
        shape.quadraticCurveTo(-x, -y, -x + r, -y);
        const geometry = new THREE.ExtrudeGeometry(shape, {
          depth,
          bevelEnabled: true,
          bevelSegments: 2,
          bevelSize: Math.min(0.035, depth / 5),
          bevelThickness: Math.min(0.035, depth / 5),
          curveSegments: 4,
          steps: 1,
        });
        geometry.translate(0, 0, -depth / 2);
        sharedGeometries.add(geometry);
        return geometry;
      };
      const add = geometry => { sharedGeometries.add(geometry); return geometry; };
      return {
        serverBody: rounded(1.18, 1.95, 0.42, 0.12),
        serverSlot: rounded(0.86, 0.29, 0.035, 0.045),
        cylinder: add(new THREE.CylinderGeometry(0.58, 0.58, 0.23, 12, 1, false)),
        cloudLarge: add(new THREE.IcosahedronGeometry(0.43, 1)),
        cloudSmall: add(new THREE.IcosahedronGeometry(0.32, 1)),
        led: add(new THREE.IcosahedronGeometry(0.045, 1)),
        packet: add(new THREE.IcosahedronGeometry(0.065, 0)),
      };
    }

    function createServer(THREE, geo, mat) {
      const group = new THREE.Group();
      const body = new THREE.Mesh(geo.serverBody, mat.body);
      group.add(body);
      const ledMaterials = [mat.ledGreen, mat.ledBlue, mat.ledOrange];
      [-0.55, 0, 0.55].forEach((y, row) => {
        const slot = new THREE.Mesh(geo.serverSlot, mat.slot);
        slot.position.set(-0.02, y, 0.25);
        group.add(slot);
        const led = new THREE.Mesh(geo.led, ledMaterials[row]);
        led.position.set(0.42, y, 0.3);
        led.userData.baseIntensity = [0.75, 0.9, 0.65][row];
        group.userData.leds = group.userData.leds || [];
        group.userData.leds.push(led);
        group.add(led);
      });
      return group;
    }

    function createDatabase(THREE, geo, mat) {
      const group = new THREE.Group();
      for (let layer = 0; layer < 4; layer += 1) {
        const disc = new THREE.Mesh(geo.cylinder, mat.database);
        disc.position.y = (layer - 1.5) * 0.22;
        group.add(disc);
      }
      return group;
    }

    function createCloud(THREE, geo, mat) {
      const group = new THREE.Group();
      [
        { x: -0.36, y: 0, s: 1 },
        { x: 0, y: 0.2, s: 1.1 },
        { x: 0.37, y: 0, s: 0.95 },
        { x: 0.08, y: -0.15, s: 0.9 },
      ].forEach((part, index) => {
        const puff = new THREE.Mesh(index === 1 ? geo.cloudLarge : geo.cloudSmall, mat.cloud);
        puff.position.set(part.x, part.y, index === 1 ? 0 : -0.04 * index);
        puff.scale.setScalar(part.s);
        group.add(puff);
      });
      return group;
    }

    function createConnections(THREE, scene, objects, geo, mat) {
      [[0, 1], [1, 2], [3, 4], [4, 5]].forEach(([fromIndex, toIndex], index) => {
        const from = objects[fromIndex];
        const to = objects[toIndex];
        const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3());
        const geometry = new THREE.BufferGeometry();
        sharedGeometries.add(geometry);
        const line = new THREE.Line(geometry, mat.connection);
        const packet = new THREE.Mesh(geo.packet, mat.packet);
        scene.add(line, packet);
        links.push({ from, to, curve, line, packet, offset: index * 0.23, speed: 0.055 + index * 0.008 });
      });
      updateConnections(objects, links);
    }
  } catch (_) {
    dispose();
  }

  function updateConnections(objects, connections) {
    connections.forEach(link => {
      const anchorA = link.from.userData.anchor;
      const anchorB = link.to.userData.anchor;
      const mobile = window.innerWidth < 768;
      link.line.visible = !mobile || (link.from.visible && link.to.visible);
      link.packet.visible = link.line.visible;
      const aspect = Math.max(window.innerWidth / Math.max(window.innerHeight, 1), 0.35);
      const halfWidth = 5.1 * aspect;
      const start = new THREE.Vector3(anchorA.u * halfWidth, anchorA.v * 5.1, -0.2);
      const end = new THREE.Vector3(anchorB.u * halfWidth, anchorB.v * 5.1, -0.2);
      const control = new THREE.Vector3((start.x + end.x) / 2, (start.y + end.y) / 2 + 0.35, -0.45);
      link.curve.v0.copy(start);
      link.curve.v1.copy(control);
      link.curve.v2.copy(end);
      link.line.geometry.setFromPoints(link.curve.getPoints(28));
      link.line.geometry.computeBoundingSphere();
      link.packet.position.copy(link.curve.getPoint(link.offset));
    });
  }
})();
