import { Canvas, useFrame, useThree } from "@react-three/fiber"
import { CameraControls, Stars } from "@react-three/drei"
import { Suspense, useRef, useEffect, useState, useSyncExternalStore } from "react"
import Globe from "./Globe"
import { useStore } from "@/store/useStore"
import { getPositionFromLatLon, cityCameraDistance, MAX_CAMERA_DISTANCE } from "./math"
import type { PerspectiveCamera } from "three"
import { useMediaQuery } from "@/hooks/useMediaQuery"

export function SceneContent() {
  const cameraControlsRef = useRef<CameraControls>(null)
  // 크기는 도시를 고를 때만 읽음 (구독하면 휴대폰 주소창이 접힐 때마다 카메라가 다시 날아감)
  const getThree = useThree((s) => s.get)
  const pauseRotation = useStore((state) => state.pauseRotation)
  const isSidebarOpen = useStore((state) => state.isSidebarOpen)
  const isChatOpen = useStore((state) => state.isChatOpen)
  const selectedCity = useStore((state) => state.selectedCity)
  const isMobile = useMediaQuery("(max-width: 767px)")
  // '동작 줄이기'(A11Y-04): 자동 회전·핀 맥동을 끄고 도시로 날아가는 카메라 이동은 바로 옮김
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)")

  // 1. 자동 회전 (카메라가 지구 주위를 공전)
  useFrame((_, delta) => {
    const controls = cameraControlsRef.current
    // 조작 중(currentAction !== NONE)에는 건너뜀: azimuthAngle setter가 드래그 이동량을 덮어씀
    // store를 직접 읽음: 렌더 때 잡은 값은 멈춘 직후 한두 프레임 늦음
    if (!reducedMotion && controls && controls.currentAction === 0 && useStore.getState().isAutoRotating) {
      controls.azimuthAngle += 0.05 * delta
    }
  })

  // 2. 도시 선택 시 카메라 이동 + 뷰 오프셋(사이드바 피하기)
  useEffect(() => {
    if (!cameraControlsRef.current) return

    const { size, camera } = getThree()
    const distance = cityCameraDistance(size.width / size.height, (camera as PerspectiveCamera).fov)
    let targetX = 0
    const targetY = 0
    const targetZ = 0

    if (selectedCity) {
      const pos = getPositionFromLatLon(selectedCity.lat, selectedCity.lng)
      const camPos = pos.clone().normalize().multiplyScalar(distance)
      
      // 데스크탑에서 사이드바가 열려 있으면 타겟을 왼쪽으로 살짝 밀어줌 (View Offset)
      // 384px(사이드바 너비)은 대략 지구본 중심에서 1.5~2.0 유닛 정도 이동하는 것과 비슷함
      if (!isMobile && (isSidebarOpen || isChatOpen)) {
        targetX = -1.2 
      }

      cameraControlsRef.current.setLookAt(
        camPos.x, camPos.y, camPos.z, // 카메라 위치
        targetX, targetY, targetZ,   // 바라보는 지점 (약간 왼쪽)
        !reducedMotion               // 부드러운 전환 (동작 줄이기면 바로)
      )
      // 누적된 자동 회전 각도를 가까운 쪽으로 정리 (setLookAt 뒤에 불러야 효과 있음)
      cameraControlsRef.current.normalizeRotations()

      // 포커싱 후 잠시 멈춤
      pauseRotation()
    }
  }, [selectedCity, isSidebarOpen, isChatOpen, isMobile, pauseRotation, reducedMotion, getThree])

  // 3. 사용자 조작이 끝나면 자동 회전 일시정지 (코드로 움직일 때는 controlend가 안 나옴)
  useEffect(() => {
    const controls = cameraControlsRef.current
    if (!controls) return
    controls.addEventListener('controlend', pauseRotation)
    return () => controls.removeEventListener('controlend', pauseRotation)
  }, [pauseRotation])

  return (
    <>
      <ambientLight intensity={0.5} />
      <pointLight position={[10, 10, 10]} />
      <Stars radius={100} depth={50} count={5000} factor={4} saturation={0} fade speed={1} />
      <Globe reducedMotion={reducedMotion} />
      <CameraControls ref={cameraControlsRef} minDistance={8} maxDistance={MAX_CAMERA_DISTANCE} />
    </>
  )
}

const subscribeVisibility = (onChange: () => void) => {
  document.addEventListener('visibilitychange', onChange)
  return () => document.removeEventListener('visibilitychange', onChange)
}

// 지구본이 안 보이는 동안 그리기를 멈춤: 탭이 숨겨짐, 휴대폰에서 피드·채팅·설정이 전체 화면을 덮음,
// 로그인·설정·창(Dialog: 프로필·사진 보기·방 만들기 등)이 화면 전체를 흐린 배경으로 덮음 (데스크톱 피드·채팅은 옆에 붙어 지구본이 보이므로 계속 그림)
function useGlobePaused(isMobile: boolean) {
  const hidden = useSyncExternalStore(subscribeVisibility, () => document.hidden)
  const covered = useStore((s) =>
    s.isLoginModalOpen || s.isSettingsOpen || s.coveringDialogs > 0 || (isMobile && (s.isSidebarOpen || s.isChatOpen))
  )
  const [settled, setSettled] = useState(false)
  // 덮고 1초 뒤에 멈춤: 패널이 밀려 들어오는 동안과 도시 선택 카메라 이동은 그대로 보이게. 다시 보일 때는 바로 재개
  useEffect(() => {
    if (!covered) return
    const id = setTimeout(() => setSettled(true), 1000)
    return () => {
      clearTimeout(id)
      setSettled(false)
    }
  }, [covered])
  return hidden || (covered && settled)
}

// three(r163~)는 WebGL2만 씀. 없으면 캔버스를 만들다 실패하는데 그 오류는 React 밖(비동기)이라 ErrorBoundary가 못 잡아 검은 화면만 남음
// → 미리 확인해 그릴 때 던짐 (App의 ErrorBoundary가 안내를 보임). 확인용 컨텍스트는 바로 놓음 (동시에 열 수 있는 수가 정해져 있음)
function hasWebGL2() {
  const gl = document.createElement("canvas").getContext("webgl2")
  gl?.getExtension("WEBGL_lose_context")?.loseContext()
  return !!gl
}

export default function Scene() {
  const [webgl2] = useState(hasWebGL2)
  if (!webgl2) throw new Error("WebGL2 unavailable")
  const isMobile = useMediaQuery("(max-width: 767px)")
  const paused = useGlobePaused(isMobile)
  return (
    <div className="absolute inset-0 z-0 bg-black">
      {/* 해상도 상한: 휴대폰 1.5 (R3F 기본 2 → DPR 3 기기에서 그리는 픽셀 44% 감소), 데스크톱은 기본값과 같은 2 */}
      <Canvas
        camera={{ position: [0, 0, 20], fov: 45 }}
        dpr={[1, isMobile ? 1.5 : 2]}
        frameloop={paused ? "never" : "always"}
      >
        <Suspense fallback={null}>
          <SceneContent />
        </Suspense>
      </Canvas>
    </div>
  )
}
