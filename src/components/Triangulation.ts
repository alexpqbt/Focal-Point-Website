import * as THREE from 'three'

// ---- Tunable settings -------------------------------------------------------
const NODE_DENSITY = 16 // nodes per unit of screen area (screen height = 2 units)
const MAX_NODES = 240
const LINK_DISTANCE = 0.34 // nodes closer than this get connected (screen units)
const DRIFT_SPEED_RANGE: [number, number] = [0.015, 0.05] // screen units per second
const LINE_OPACITY = 0.2
const NODE_OPACITY = 0.4
const NODE_MARK_SIZE = 7 // px; size of the "+" survey mark on each node
const FILL_OPACITY = 0.07 // peak opacity of a lit-up triangle
const PULSE_SPEED = 0.5 // how fast triangles light up and fade
// -----------------------------------------------------------------------------

const MAX_EDGES = 2000
const MAX_TRIANGLES = 2000

const rand = (min: number, max: number) => min + Math.random() * (max - min)

/** Fades everything out near the centre so the globe stays clean. */
const centerFadeGLSL = /* glsl */ `
  uniform float uClearInner;
  uniform float uClearOuter;
  float centerFade(vec2 p) {
    return smoothstep(uClearInner, uClearOuter, length(p));
  }
`

function makeAlphaMaterial(opacity: number, clear: Record<string, THREE.IUniform>) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: { uOpacity: { value: opacity }, ...clear },
    vertexShader: /* glsl */ `
      ${centerFadeGLSL}
      attribute float aAlpha;
      varying float vAlpha;
      void main() {
        vAlpha = aAlpha * centerFade(position.xy);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uOpacity;
      varying float vAlpha;
      void main() {
        gl_FragColor = vec4(vec3(1.0), vAlpha * uOpacity);
      }
    `,
  })
}

function makeNodeMaterial(pixelRatio: number, clear: Record<string, THREE.IUniform>) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uSize: { value: NODE_MARK_SIZE * pixelRatio },
      uHalfThickness: { value: 0.5 / NODE_MARK_SIZE },
      uOpacity: { value: NODE_OPACITY },
      ...clear,
    },
    vertexShader: /* glsl */ `
      ${centerFadeGLSL}
      uniform float uSize;
      varying float vAlpha;
      void main() {
        vAlpha = centerFade(position.xy);
        gl_PointSize = uSize;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uHalfThickness;
      uniform float uOpacity;
      varying float vAlpha;
      void main() {
        vec2 p = abs(gl_PointCoord - 0.5);
        if (p.x > uHalfThickness && p.y > uHalfThickness) discard; // "+" shape
        gl_FragColor = vec4(vec3(1.0), vAlpha * uOpacity);
      }
    `,
  })
}

/** Stable pseudo-random 0..1 value for a triangle, so each one pulses on its own schedule. */
function triangleSeed(i: number, j: number, k: number) {
  const s = Math.sin(i * 12.9898 + j * 78.233 + k * 37.719) * 43758.5453
  return s - Math.floor(s)
}

export interface Triangulation {
  scene: THREE.Scene
  camera: THREE.OrthographicCamera
  /** globeScreenRadius: globe radius as a fraction of half the screen height. */
  resize: (width: number, height: number, globeScreenRadius: number) => void
  update: (delta: number, elapsed: number) => void
  dispose: () => void
}

/**
 * A drifting network of survey-style nodes. Nearby nodes are linked with thin
 * lines, and triangles formed by those links occasionally light up.
 * Rendered with its own orthographic camera so it always fills the screen.
 */
export function createTriangulation(pixelRatio: number): Triangulation {
  const scene = new THREE.Scene()
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, -1, 1)

  const clear = {
    uClearInner: { value: 0.35 },
    uClearOuter: { value: 0.7 },
  }

  // Node state
  const px = new Float32Array(MAX_NODES)
  const py = new Float32Array(MAX_NODES)
  const vx = new Float32Array(MAX_NODES)
  const vy = new Float32Array(MAX_NODES)
  let count = 0
  let halfW = 1 // half screen width in screen units (= aspect)
  const margin = LINK_DISTANCE // nodes wrap around just outside the visible area

  const placeNode = (i: number) => {
    px[i] = rand(-halfW - margin, halfW + margin)
    py[i] = rand(-1 - margin, 1 + margin)
    const angle = rand(0, Math.PI * 2)
    const speed = rand(...DRIFT_SPEED_RANGE)
    vx[i] = Math.cos(angle) * speed
    vy[i] = Math.sin(angle) * speed
  }

  // Nodes ("+" marks)
  const nodePositions = new Float32Array(MAX_NODES * 3)
  const nodeGeometry = new THREE.BufferGeometry()
  nodeGeometry.setAttribute('position', new THREE.BufferAttribute(nodePositions, 3))
  const nodeMaterial = makeNodeMaterial(pixelRatio, clear)
  const nodes = new THREE.Points(nodeGeometry, nodeMaterial)
  nodes.frustumCulled = false

  // Links
  const edgePositions = new Float32Array(MAX_EDGES * 2 * 3)
  const edgeAlphas = new Float32Array(MAX_EDGES * 2)
  const edgeGeometry = new THREE.BufferGeometry()
  edgeGeometry.setAttribute('position', new THREE.BufferAttribute(edgePositions, 3))
  edgeGeometry.setAttribute('aAlpha', new THREE.BufferAttribute(edgeAlphas, 1))
  const edgeMaterial = makeAlphaMaterial(LINE_OPACITY, clear)
  const edges = new THREE.LineSegments(edgeGeometry, edgeMaterial)
  edges.frustumCulled = false

  // Lit-up triangles
  const triPositions = new Float32Array(MAX_TRIANGLES * 3 * 3)
  const triAlphas = new Float32Array(MAX_TRIANGLES * 3)
  const triGeometry = new THREE.BufferGeometry()
  triGeometry.setAttribute('position', new THREE.BufferAttribute(triPositions, 3))
  triGeometry.setAttribute('aAlpha', new THREE.BufferAttribute(triAlphas, 1))
  const triMaterial = makeAlphaMaterial(FILL_OPACITY, clear)
  const triangles = new THREE.Mesh(triGeometry, triMaterial)
  triangles.frustumCulled = false

  scene.add(triangles, edges, nodes)

  // Reused per frame: which nodes are linked to which.
  const linked: Uint8Array = new Uint8Array(MAX_NODES * MAX_NODES)
  const neighbours: number[][] = Array.from({ length: MAX_NODES }, () => [])

  const resize = (width: number, height: number, globeScreenRadius: number) => {
    const aspect = width / height
    halfW = aspect
    camera.left = -aspect
    camera.right = aspect
    camera.top = 1
    camera.bottom = -1
    camera.updateProjectionMatrix()

    const area = (2 * aspect + 2 * margin) * (2 + 2 * margin)
    const newCount = Math.min(MAX_NODES, Math.round(NODE_DENSITY * area))
    for (let i = 0; i < newCount; i++) {
      const outside = Math.abs(px[i]) > halfW + margin || Math.abs(py[i]) > 1 + margin
      if (i >= count || outside) placeNode(i)
    }
    count = newCount
    nodeGeometry.setDrawRange(0, count)

    clear.uClearInner.value = globeScreenRadius * 0.9
    clear.uClearOuter.value = globeScreenRadius * 1.7
  }

  const update = (delta: number, elapsed: number) => {
    const spanX = 2 * (halfW + margin)
    const spanY = 2 * (1 + margin)

    // Drift and wrap around off-screen.
    for (let i = 0; i < count; i++) {
      px[i] += vx[i] * delta
      py[i] += vy[i] * delta
      if (px[i] < -halfW - margin) px[i] += spanX
      else if (px[i] > halfW + margin) px[i] -= spanX
      if (py[i] < -1 - margin) py[i] += spanY
      else if (py[i] > 1 + margin) py[i] -= spanY
      nodePositions[i * 3] = px[i]
      nodePositions[i * 3 + 1] = py[i]
    }
    nodeGeometry.attributes.position.needsUpdate = true

    // Link nearby nodes.
    let edgeCount = 0
    for (let i = 0; i < count; i++) neighbours[i].length = 0
    for (let i = 0; i < count; i++) {
      for (let j = i + 1; j < count; j++) {
        const dx = px[i] - px[j]
        const dy = py[i] - py[j]
        const d = Math.sqrt(dx * dx + dy * dy)
        const isLinked = d < LINK_DISTANCE && edgeCount < MAX_EDGES
        linked[i * MAX_NODES + j] = isLinked ? 1 : 0
        if (!isLinked) continue
        neighbours[i].push(j)

        const strength = 1 - d / LINK_DISTANCE
        const a = strength * strength
        const o = edgeCount * 6
        edgePositions[o] = px[i]
        edgePositions[o + 1] = py[i]
        edgePositions[o + 3] = px[j]
        edgePositions[o + 4] = py[j]
        edgeAlphas[edgeCount * 2] = a
        edgeAlphas[edgeCount * 2 + 1] = a
        edgeCount++
      }
    }
    edgeGeometry.setDrawRange(0, edgeCount * 2)
    edgeGeometry.attributes.position.needsUpdate = true
    edgeGeometry.attributes.aAlpha.needsUpdate = true

    // Find triangles (three mutually linked nodes) and pulse some of them.
    let triCount = 0
    for (let i = 0; i < count && triCount < MAX_TRIANGLES; i++) {
      const ni = neighbours[i]
      for (let a = 0; a < ni.length; a++) {
        const j = ni[a]
        for (let b = a + 1; b < ni.length; b++) {
          let k = ni[b]
          let jj = j
          if (k < jj) [jj, k] = [k, jj]
          if (!linked[jj * MAX_NODES + k]) continue

          const seed = triangleSeed(i, jj, k)
          const wave = Math.sin(elapsed * PULSE_SPEED + seed * 60)
          const pulse = wave > 0 ? wave ** 16 : 0
          if (pulse < 0.01) continue

          const o = triCount * 9
          triPositions[o] = px[i]
          triPositions[o + 1] = py[i]
          triPositions[o + 3] = px[jj]
          triPositions[o + 4] = py[jj]
          triPositions[o + 6] = px[k]
          triPositions[o + 7] = py[k]
          triAlphas[triCount * 3] = pulse
          triAlphas[triCount * 3 + 1] = pulse
          triAlphas[triCount * 3 + 2] = pulse
          triCount++
          if (triCount >= MAX_TRIANGLES) break
        }
        if (triCount >= MAX_TRIANGLES) break
      }
    }
    triGeometry.setDrawRange(0, triCount * 3)
    triGeometry.attributes.position.needsUpdate = true
    triGeometry.attributes.aAlpha.needsUpdate = true
  }

  const dispose = () => {
    nodeGeometry.dispose()
    edgeGeometry.dispose()
    triGeometry.dispose()
    nodeMaterial.dispose()
    edgeMaterial.dispose()
    triMaterial.dispose()
  }

  return { scene, camera, resize, update, dispose }
}
