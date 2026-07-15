"use client";

// Three.js host for the parametric viewer. Scene chrome (FOV 38 camera,
// OrbitControls damping 0.08, dot-grid ground, unlit NPR materials, amber
// wire mode) is carried over from the cabinet configurator so the app keeps
// the exact same visual identity.

import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import {
  palette,
  LIT_COLORS,
  edgePalette,
  bakeAxisNPR,
  solidMaterial,
  wireFillMaterial,
  makeEdgeLines,
  clearGroup
} from "../lib/npr";

const TARGET_SIZE = 2.6; // scene units the model's largest dimension maps to

function createDotGrid(size, step, mode = "solid") {
  const positions = [];
  const colors = [];
  const isWire = mode === "wire";
  const bg = new THREE.Color(isWire ? palette.black : palette.bg);
  const dot = new THREE.Color(isWire ? "#3a2a16" : "#cdc8c2");
  const radius = size * 0.5;
  for (let x = -size / 2; x <= size / 2; x += step) {
    for (let z = -size / 2; z <= size / 2; z += step) {
      const dist = Math.sqrt(x * x + z * z);
      if (dist > radius) continue;
      const t = 1 - dist / radius;
      const fade = t * t;
      const c = bg.clone().lerp(dot, fade);
      positions.push(x, -0.035, z);
      colors.push(c.r, c.g, c.b);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  const material = new THREE.PointsMaterial({
    size: 0.025,
    vertexColors: true,
    transparent: true,
    opacity: 0.92
  });
  return new THREE.Points(geometry, material);
}

function createShadowPlane() {
  const geometry = new THREE.PlaneGeometry(40, 40);
  const material = new THREE.ShadowMaterial({
    color: "#000000",
    opacity: 0.42,
    transparent: true
  });
  const plane = new THREE.Mesh(geometry, material);
  plane.rotation.x = -Math.PI / 2;
  plane.position.y = -0.045;
  plane.receiveShadow = true;
  return plane;
}

const AXIS_DIRS = {
  "+x": [1, 0, 0],
  "-x": [-1, 0, 0],
  "+y": [0, 1, 0],
  "-y": [0, -1, 0],
  "+z": [0, 0, 1],
  "-z": [0, 0, -1]
};

const easeInOut = (x) => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2);

/**
 * props:
 *   template  — manifest with .builder(params) → THREE.Group (mm)
 *   params    — current parameter values
 *   renderMode — 'solid' | 'wire'
 *   exploded  — bool
 */
const Viewer = forwardRef(function Viewer({ template, params, renderMode, exploded }, ref) {
  const containerRef = useRef(null);
  const stateRef = useRef(null); // { scene, camera, renderer, controls, wrapper, ... }
  const camTweenRef = useRef(null);
  const explodeRef = useRef({ current: 0, target: 0 });
  const renderModeRef = useRef(renderMode);

  useImperativeHandle(ref, () => ({
    snap(key) {
      const s = stateRef.current;
      if (!s) return;
      const { camera, controls } = s;
      if (key === "reset") {
        camTweenRef.current = {
          fromPos: camera.position.clone(),
          toPos: new THREE.Vector3(4.8, 3.2, 5.2),
          fromTgt: controls.target.clone(),
          toTgt: new THREE.Vector3(0, 1.15, 0),
          t0: performance.now(),
          dur: 700
        };
        return;
      }
      const dir = AXIS_DIRS[key];
      if (!dir) return;
      const dist = camera.position.distanceTo(controls.target);
      const eps = key === "+y" || key === "-y" ? 0.0001 : 0;
      const toPos = controls.target
        .clone()
        .add(new THREE.Vector3(dir[0], dir[1], dir[2] + eps).normalize().multiplyScalar(dist));
      camTweenRef.current = {
        fromPos: camera.position.clone(),
        toPos,
        fromTgt: controls.target.clone(),
        toTgt: controls.target.clone(),
        t0: performance.now(),
        dur: 500
      };
    }
  }));

  // --- one-time scene setup -------------------------------------------------
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    const wrapper = new THREE.Group();

    const groundSolid = createDotGrid(12, 0.32, "solid");
    const groundWire = createDotGrid(12, 0.32, "wire");
    groundWire.visible = false;
    const shadowPlane = createShadowPlane();

    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);

    // Unlit materials — the DirectionalLight exists only for its shadow map.
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.0);
    keyLight.position.set(-4, 7, 5);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.left = -8;
    keyLight.shadow.camera.right = 8;
    keyLight.shadow.camera.top = 8;
    keyLight.shadow.camera.bottom = -8;
    keyLight.shadow.camera.near = 0.5;
    keyLight.shadow.camera.far = 25;
    keyLight.shadow.bias = -0.0005;

    scene.add(keyLight);
    scene.add(wrapper);
    scene.add(shadowPlane);
    scene.add(groundSolid);
    scene.add(groundWire);
    scene.background = new THREE.Color(palette.bg);

    camera.position.set(4.8, 3.2, 5.2);
    camera.lookAt(0, 1.2, 0);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.target.set(0, 1.15, 0);
    controls.minDistance = 1.6;
    controls.maxDistance = 10;
    controls.enablePan = false;

    stateRef.current = { scene, camera, renderer, controls, wrapper, groundSolid, groundWire };

    const resize = () => {
      const { clientWidth, clientHeight } = container;
      renderer.setSize(clientWidth, clientHeight, false);
      camera.aspect = Math.max(clientWidth, 1) / Math.max(clientHeight, 1);
      camera.updateProjectionMatrix();
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(container);
    window.addEventListener("resize", resize);

    let raf;
    const animate = () => {
      raf = requestAnimationFrame(animate);
      const tween = camTweenRef.current;
      if (tween) {
        const t = Math.min((performance.now() - tween.t0) / tween.dur, 1);
        const k = easeInOut(t);
        camera.position.lerpVectors(tween.fromPos, tween.toPos, k);
        controls.target.lerpVectors(tween.fromTgt, tween.toTgt, k);
        if (t >= 1) camTweenRef.current = null;
      }
      // exploded-view easing
      const ex = explodeRef.current;
      if (Math.abs(ex.current - ex.target) > 0.001) {
        ex.current += (ex.target - ex.current) * 0.14;
        wrapper.traverse((child) => {
          if (child.isMesh && child.userData.explodeBase) {
            const [bx, by, bz] = child.userData.explodeBase;
            const [ox, oy, oz] = child.userData.explode || [0, 0, 0];
            const s = child.userData.explodeScale || 1;
            child.position.set(
              bx + ox * s * ex.current,
              by + oy * s * ex.current,
              bz + oz * s * ex.current
            );
          }
        });
      }
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      window.removeEventListener("resize", resize);
      clearGroup(wrapper);
      controls.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      stateRef.current = null;
    };
  }, []);

  // --- rebuild the model on template/params/mode changes ---------------------
  useEffect(() => {
    const s = stateRef.current;
    if (!s || !template) return;
    const { scene, wrapper, groundSolid, groundWire } = s;
    renderModeRef.current = renderMode;
    const isWire = renderMode === "wire";

    clearGroup(wrapper);

    const model = template.builder(params);
    model.updateMatrixWorld(true);

    // fit: largest dimension → TARGET_SIZE scene units, resting on y=0
    const bbox = new THREE.Box3().setFromObject(model);
    const dims = new THREE.Vector3();
    bbox.getSize(dims);
    const maxDim = Math.max(dims.x, dims.y, dims.z, 1);
    const scale = TARGET_SIZE / maxDim;
    const center = new THREE.Vector3();
    bbox.getCenter(center);

    const explodeScale = maxDim * 0.001; // explode offsets are ~mm-scale

    const meshes = [];
    model.traverse((child) => {
      if (child.isMesh) meshes.push(child);
    });
    for (const child of meshes) {
      child.userData.explodeBase = [child.position.x, child.position.y, child.position.z];
      child.userData.explodeScale = explodeScale * 25;
      const base = LIT_COLORS[child.userData.matKey] || LIT_COLORS.gray;
      const shadeScale = child.userData.shadeScale ?? 1;
      if (isWire) {
        child.material = wireFillMaterial();
        child.add(makeEdgeLines(child.geometry, edgePalette.wirePanel));
      } else {
        const baked = bakeAxisNPR(child.geometry, child.matrixWorld, base, shadeScale);
        child.geometry.dispose();
        child.geometry = baked;
        child.material = solidMaterial();
        child.add(
          makeEdgeLines(child.geometry, edgePalette[child.userData.matKey] || "#222222")
        );
      }
    }

    wrapper.add(model);
    wrapper.scale.setScalar(scale);
    wrapper.position.set(-center.x * scale, -bbox.min.y * scale, -center.z * scale);

    scene.background = new THREE.Color(isWire ? palette.black : palette.bg);
    groundSolid.visible = !isWire;
    groundWire.visible = isWire;
  }, [template, params, renderMode]);

  // --- exploded toggle -------------------------------------------------------
  useEffect(() => {
    explodeRef.current.target = exploded ? 1 : 0;
    // nudge so the animate loop picks it up even from rest
    explodeRef.current.current += exploded ? 0.0001 : -0.0001;
  }, [exploded]);

  return <div className="three-stage" ref={containerRef} />;
});

export default Viewer;
