import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { createTriangulation } from './Triangulation'

// ---- Tunable settings -------------------------------------------------------
const GLOBE_RADIUS = 1
const GLOBE_SPIN_SPEED = 0.12 // radians per second
const AXIS_TILT = THREE.MathUtils.degToRad(23.5) // tilt of the spin axis
const LATITUDE_LINES = 12
const LONGITUDE_LINES = 24
const LINE_SEGMENTS = 128 // smoothness of each circle

const PARTICLE_COUNT = 3
const TRAIL_POINTS = 160 // points that make up each tail
const ORBIT_RADIUS_RANGE: [number, number] = [1.25, 2.1] // x globe radius
const ORBIT_SPEED_RANGE: [number, number] = [0.35, 1.1] // radians per second
const HEAD_SIZE = 2 // px; size of the bright dot at the front of each trail (0 = none)

const POINTER_TILT = THREE.MathUtils.degToRad(6) // max rotation toward the cursor
const POINTER_PAN = 0.08 // max shift toward the cursor, in world units
const POINTER_DAMPING = 5 // higher = follows the cursor faster
// -----------------------------------------------------------------------------

const rand = (min: number, max: number) => min + Math.random() * (max - min)

/** Latitude + longitude circles, drawn as white line segments. */
function createWireGlobe(): THREE.LineSegments {
  const positions: number[] = []

  const pushCircle = (point: (t: number) => THREE.Vector3) => {
    for (let i = 0; i < LINE_SEGMENTS; i++) {
      const a = point((i / LINE_SEGMENTS) * Math.PI * 2)
      const b = point(((i + 1) / LINE_SEGMENTS) * Math.PI * 2)
      positions.push(a.x, a.y, a.z, b.x, b.y, b.z)
    }
  }

  // Latitude rings (skip the poles).
  for (let i = 1; i < LATITUDE_LINES; i++) {
    const phi = (i / LATITUDE_LINES) * Math.PI
    const y = Math.cos(phi) * GLOBE_RADIUS
    const r = Math.sin(phi) * GLOBE_RADIUS
    pushCircle((t) => new THREE.Vector3(Math.cos(t) * r, y, Math.sin(t) * r))
  }

  // Longitude rings (each full circle covers two meridians).
  for (let i = 0; i < LONGITUDE_LINES / 2; i++) {
    const theta = (i / LONGITUDE_LINES) * Math.PI * 2
    pushCircle(
      (t) =>
        new THREE.Vector3(
          Math.sin(t) * Math.cos(theta) * GLOBE_RADIUS,
          Math.cos(t) * GLOBE_RADIUS,
          Math.sin(t) * Math.sin(theta) * GLOBE_RADIUS,
        ),
    )
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  const material = new THREE.LineBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.55,
  })
  return new THREE.LineSegments(geometry, material)
}

/** Thin 1px line (same width as the globe lines) that fades along its length. */
function createTrailMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute float aAlpha;
      varying float vAlpha;
      void main() {
        vAlpha = aAlpha;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vAlpha;
      void main() {
        gl_FragColor = vec4(vec3(1.0), vAlpha);
      }
    `,
  })
}

/** Small fixed-size round dot for the head of each trail. */
function createHeadMaterial(pixelRatio: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uSize: { value: HEAD_SIZE * pixelRatio },
    },
    vertexShader: /* glsl */ `
      uniform float uSize;
      void main() {
        gl_PointSize = uSize;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      void main() {
        float d = length(gl_PointCoord - 0.5);
        gl_FragColor = vec4(vec3(1.0), smoothstep(0.5, 0.2, d));
      }
    `,
  })
}

interface Particle {
  line: THREE.Line
  head: THREE.Points
  radius: number
  speed: number
  angle: number
  trailArc: number
  orbit: THREE.Group
}

/** One particle: a bright head followed by a fading tail along its orbit. */
function createParticle(
  trailMaterial: THREE.ShaderMaterial,
  headMaterial: THREE.ShaderMaterial,
): Particle {
  const radius = rand(...ORBIT_RADIUS_RANGE) * GLOBE_RADIUS
  const speed = rand(...ORBIT_SPEED_RANGE)

  const positions = new Float32Array(TRAIL_POINTS * 3)
  const alphas = new Float32Array(TRAIL_POINTS)
  for (let i = 0; i < TRAIL_POINTS; i++) {
    const t = 1 - i / (TRAIL_POINTS - 1) // 1 at the head, 0 at the tail end
    alphas[i] = t * t
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setAttribute('aAlpha', new THREE.BufferAttribute(alphas, 1))
  const line = new THREE.Line(geometry, trailMaterial)
  line.frustumCulled = false

  const headGeometry = new THREE.BufferGeometry()
  headGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3))
  const head = new THREE.Points(headGeometry, headMaterial)
  head.frustumCulled = false
  head.visible = HEAD_SIZE > 0

  // Each orbit gets a small random inclination, but all orbits turn the same
  // way as the globe (counter-clockwise around the tilted axis).
  const orbit = new THREE.Group()
  orbit.rotation.set(rand(-0.35, 0.35), rand(0, Math.PI * 2), rand(-0.35, 0.35), 'YXZ')
  orbit.add(line, head)

  return {
    line,
    head,
    radius,
    speed,
    angle: rand(0, Math.PI * 2),
    trailArc: THREE.MathUtils.clamp(speed * 1.4, 0.6, 1.6), // tail length in radians
    orbit,
  }
}

function updateParticle(p: Particle, delta: number) {
  p.angle += p.speed * delta
  const pos = p.line.geometry.getAttribute('position') as THREE.BufferAttribute
  for (let i = 0; i < TRAIL_POINTS; i++) {
    const a = p.angle - (i / (TRAIL_POINTS - 1)) * p.trailArc
    // Same direction as the globe spin (positive rotation about +Y).
    pos.setXYZ(i, Math.cos(a) * p.radius, 0, -Math.sin(a) * p.radius)
  }
  pos.needsUpdate = true

  const headPos = p.head.geometry.getAttribute('position') as THREE.BufferAttribute
  headPos.setXYZ(0, pos.getX(0), pos.getY(0), pos.getZ(0))
  headPos.needsUpdate = true
}

export default function GlobeScene() {
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false })
    const pixelRatio = Math.min(window.devicePixelRatio, 2)
    renderer.setPixelRatio(pixelRatio)
    renderer.setClearColor(0x000000, 1)
    renderer.autoClear = false
    container.appendChild(renderer.domElement)

    const background = createTriangulation(pixelRatio)

    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100)
    camera.position.set(0, 0.6, 6)
    camera.lookAt(0, 0, 0)

    // Pointer rig: pans and tilts the whole globe slightly toward the cursor.
    const rig = new THREE.Group()
    scene.add(rig)

    // Tilted frame: everything inside spins around the tilted axis.
    const tilted = new THREE.Group()
    tilted.rotation.z = AXIS_TILT
    rig.add(tilted)

    // Cursor position in [-1, 1] on both axes (+y up); eased toward each frame.
    const pointerTarget = new THREE.Vector2()
    const pointer = new THREE.Vector2()
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
    const onPointerMove = (e: PointerEvent) => {
      if (reducedMotion.matches) return
      pointerTarget.set(
        (e.clientX / window.innerWidth) * 2 - 1,
        -((e.clientY / window.innerHeight) * 2 - 1),
      )
    }
    const onPointerLeave = () => pointerTarget.set(0, 0)
    window.addEventListener('pointermove', onPointerMove)
    document.documentElement.addEventListener('pointerleave', onPointerLeave)

    const globe = createWireGlobe()
    tilted.add(globe)

    const trailMaterial = createTrailMaterial()
    const headMaterial = createHeadMaterial(pixelRatio)
    const particles = Array.from({ length: PARTICLE_COUNT }, () =>
      createParticle(trailMaterial, headMaterial),
    )
    particles.forEach((p) => tilted.add(p.orbit))

    const resize = () => {
      const { clientWidth: w, clientHeight: h } = container
      renderer.setSize(w, h)
      camera.aspect = w / h
      // Keep the globe and orbits in view on narrow (portrait) screens.
      camera.position.z = w / h < 1 ? 6 / (w / h) ** 0.8 : 6
      camera.updateProjectionMatrix()
      // Globe radius as a fraction of half the screen height, so the network
      // can fade out around the globe.
      const halfFov = THREE.MathUtils.degToRad(camera.fov / 2)
      background.resize(w, h, GLOBE_RADIUS / (camera.position.length() * Math.tan(halfFov)))
    }
    resize()
    window.addEventListener('resize', resize)

    const timer = new THREE.Timer()
    timer.connect(document) // pause timing while the tab is hidden
    renderer.setAnimationLoop((timestamp) => {
      timer.update(timestamp)
      const delta = Math.min(timer.getDelta(), 0.1)
      globe.rotation.y += GLOBE_SPIN_SPEED * delta

      pointer.x = THREE.MathUtils.damp(pointer.x, pointerTarget.x, POINTER_DAMPING, delta)
      pointer.y = THREE.MathUtils.damp(pointer.y, pointerTarget.y, POINTER_DAMPING, delta)
      rig.rotation.set(-pointer.y * POINTER_TILT, pointer.x * POINTER_TILT, 0)
      rig.position.set(pointer.x * POINTER_PAN, pointer.y * POINTER_PAN, 0)
      particles.forEach((p) => updateParticle(p, delta))
      background.update(delta, timer.getElapsed())
      renderer.clear()
      renderer.render(background.scene, background.camera)
      renderer.render(scene, camera)
    })

    return () => {
      renderer.setAnimationLoop(null)
      timer.dispose()
      window.removeEventListener('resize', resize)
      window.removeEventListener('pointermove', onPointerMove)
      document.documentElement.removeEventListener('pointerleave', onPointerLeave)
      globe.geometry.dispose()
      ;(globe.material as THREE.Material).dispose()
      particles.forEach((p) => {
        p.line.geometry.dispose()
        p.head.geometry.dispose()
      })
      trailMaterial.dispose()
      background.dispose()
      headMaterial.dispose()
      renderer.dispose()
      renderer.domElement.remove()
    }
  }, [])

  return <div ref={containerRef} className="absolute inset-0" aria-hidden="true" />
}
