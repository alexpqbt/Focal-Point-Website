import * as THREE from 'three'

// ---- Tunable settings -------------------------------------------------------
export const GLOBE_RADIUS = 1
const SPIN_SPEED = 0.12 // radians per second
const LATITUDE_LINES = 12
const LONGITUDE_LINES = 24
const LINE_SEGMENTS = 128 // smoothness of each circle
const LINE_OPACITY = 0.55
// -----------------------------------------------------------------------------

export interface WireGlobe {
  object: THREE.LineSegments
  update: (delta: number) => void
  dispose: () => void
}

/** Latitude + longitude circles, drawn as white line segments, spinning about +Y. */
export function createWireGlobe(): WireGlobe {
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
    opacity: LINE_OPACITY,
  })
  const object = new THREE.LineSegments(geometry, material)

  const update = (delta: number) => {
    object.rotation.y += SPIN_SPEED * delta
  }

  const dispose = () => {
    geometry.dispose()
    material.dispose()
  }

  return { object, update, dispose }
}
