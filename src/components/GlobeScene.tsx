import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { createParticleTrails } from './ParticleTrails'
import { createPointerTilt } from './PointerTilt'
import { createTriangulation } from './Triangulation'
import { createWireGlobe, GLOBE_RADIUS } from './WireGlobe'

// ---- Tunable settings -------------------------------------------------------
const AXIS_TILT = THREE.MathUtils.degToRad(23.5) // tilt of the spin axis
const CAMERA_DISTANCE = 6
const MAX_DELTA = 0.1 // seconds; caps the step after a stall
// -----------------------------------------------------------------------------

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
    camera.position.set(0, 0.6, CAMERA_DISTANCE)
    camera.lookAt(0, 0, 0)

    // Scene graph: scene > pointer tilt > tilted axis frame > globe + trails.
    const pointerTilt = createPointerTilt()
    const tilted = new THREE.Group()
    tilted.rotation.z = AXIS_TILT
    const globe = createWireGlobe()
    const trails = createParticleTrails(pixelRatio)
    tilted.add(globe.object, trails.object)
    pointerTilt.object.add(tilted)
    scene.add(pointerTilt.object)

    const resize = () => {
      const { clientWidth: w, clientHeight: h } = container
      const aspect = w / h
      renderer.setSize(w, h)
      camera.aspect = aspect
      // Keep the globe and orbits in view on narrow (portrait) screens.
      camera.position.z = aspect < 1 ? CAMERA_DISTANCE / aspect ** 0.8 : CAMERA_DISTANCE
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
      const delta = Math.min(timer.getDelta(), MAX_DELTA)
      pointerTilt.update(delta)
      globe.update(delta)
      trails.update(delta)
      background.update(delta, timer.getElapsed())
      renderer.clear()
      renderer.render(background.scene, background.camera)
      renderer.render(scene, camera)
    })

    return () => {
      renderer.setAnimationLoop(null)
      timer.dispose()
      window.removeEventListener('resize', resize)
      pointerTilt.dispose()
      globe.dispose()
      trails.dispose()
      background.dispose()
      renderer.dispose()
      renderer.domElement.remove()
    }
  }, [])

  return <div ref={containerRef} className="absolute inset-0" aria-hidden="true" />
}
