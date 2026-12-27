import { useRef, useMemo, useEffect, useState } from 'react'
import type { Ref } from 'react'
import { Html } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { getPositionFromLatLon, labelDistanceFactor, labelScaleCorrection } from './math'
import { MapPin } from 'lucide-react'
import * as THREE from 'three'

interface PinProps {
  lat: number
  lng: number
  label: string
  activityCount?: number
  // '동작 줄이기': 글로우를 맥동 없이 가운데 크기로 멈춤
  reducedMotion?: boolean
  // 사용자가 발견한 작은 도시: 이름표·아이콘을 작게 (UX-21)
  small?: boolean
  onSelect?: (pos: THREE.Vector3) => void
  // 이름표 상자(글자 부분). Globe가 이름표끼리 겹치는지 보는 데 씀
  pillRef?: Ref<HTMLDivElement>
}

// 모든 핀이 같이 쓰는 지오메트리 (핀마다 새로 만들지 않음)
const GLOW_GEOMETRY = new THREE.SphereGeometry(0.22, 16, 16)
const HITBOX_GEOMETRY = new THREE.SphereGeometry(0.3, 16, 16)

export default function Pin({ lat, lng, label, activityCount = 0, reducedMotion = false, small = false, onSelect, pillRef }: PinProps) {
  const groupRef = useRef<THREE.Group>(null)
  const glowRef = useRef<THREE.Mesh>(null)
  const labelShownRef = useRef<boolean | null>(null)
  // 라벨(Html)은 보일 때만 그린다: 숨은 라벨도 Html이 매 프레임 화면 위치·크기·z-index를 계산해 DOM에 씀 (PERF-03)
  const [labelShown, setLabelShown] = useState(false)
  const hoveredRef = useRef(false)
  // 라벨 배율 보정(labelScaleCorrection)을 쓰는 div와 마지막으로 쓴 값 (바뀔 때만 DOM에 씀)
  const scaleBoxRef = useRef<HTMLDivElement>(null)
  const scaleRef = useRef(0)
  const canvasHeight = useThree((s) => s.size.height)
  
  // 지표면에서 약간 띄우기
  const position = useMemo(() => getPositionFromLatLon(lat, lng, 5.05), [lat, lng])

  // 성능 최적화: 매 프레임마다 객체를 생성하지 않기 위해 벡터 미리 할당
  const vecA = useMemo(() => new THREE.Vector3(), [])
  const vecB = useMemo(() => new THREE.Vector3(), [])
  const vecC = useMemo(() => new THREE.Vector3(), [])

  // 렌더링 루프 (가시성 및 애니메이션 제어)
  useFrame(({ camera, clock }) => {
    if (!groupRef.current) return

    // 1. 핀의 월드 좌표 가져오기
    groupRef.current.getWorldPosition(vecA)

    // 2. 카메라에서 핀으로 향하는 벡터 계산 (지구 뒤편 숨기기 로직)
    vecB.copy(vecA).sub(camera.position).normalize()
    vecC.copy(vecA).normalize()
    const dot = vecB.dot(vecC)
    
    const isVisible = dot < -0.15
    // 바뀔 때만 상태를 바꿈 (매 프레임 다시 렌더링하지 않음)
    if (labelShownRef.current !== isVisible) {
      labelShownRef.current = isVisible
      setLabelShown(isVisible)
      scaleRef.current = 0 // 다시 보일 때 새로 그린 라벨에도 배율을 씀
      // 가리킨 채로 지구 뒤로 돌아가면 더는 누를 수 없으므로 커서도 되돌림
      if (!isVisible && hoveredRef.current) {
        hoveredRef.current = false
        document.body.style.cursor = 'auto'
      }
    }

    // 라벨이 너무 작거나 커지지 않게 (줌할 때만 값이 바뀜)
    if (scaleBoxRef.current) {
      const fov = camera instanceof THREE.PerspectiveCamera ? camera.fov : 45
      const k = labelScaleCorrection(labelDistanceFactor(canvasHeight), vecA.distanceTo(camera.position), fov)
      if (Math.abs(k - scaleRef.current) > 0.005) {
        scaleRef.current = k
        scaleBoxRef.current.style.transform = `scale(${k})`
      }
    }

    // 3. 활동량에 따른 글로우 맥동 애니메이션 (Glow Pulsing)
    if (glowRef.current && activityCount > 0) {
      const time = reducedMotion ? 0 : clock.getElapsedTime() // sin(0) = 0 → 맥동 없는 기본 크기·투명도
      const pulse = 1 + Math.sin(time * 4) * 0.15
      const intensity = Math.min(activityCount / 8, 1.5)
      // 입체적인 구체 스케일 조절
      glowRef.current.scale.setScalar(pulse * (0.8 + intensity))
      glowRef.current.visible = isVisible
      if (glowRef.current.material instanceof THREE.MeshBasicMaterial) {
        // 투명도도 함께 맥동하여 부드러운 빛 효과 연출
        glowRef.current.material.opacity = (0.25 + Math.sin(time * 4) * 0.1) * (isVisible ? 1 : 0)
      }
    }
  })

  // 가리키던 핀이 줌 단계 전환 등으로 사라지면 onPointerOut이 오지 않아 손가락 커서가 남음
  useEffect(() => () => {
    if (hoveredRef.current) document.body.style.cursor = 'auto'
  }, [])

  // 지구 뒤편(라벨이 숨은) 핀은 지구본에 가려 안 보이지만 레이캐스트에는 걸림 → 커서·클릭을 받지 않음
  const handleClick = () => {
    if (!labelShownRef.current) return
    if (onSelect && groupRef.current) {
      const worldPos = new THREE.Vector3()
      groupRef.current.getWorldPosition(worldPos)
      onSelect(worldPos)
    }
  }
  
  return (
    <group ref={groupRef} position={position} onClick={handleClick}>
      {/* 1. 활동 히트맵 글로우 (구체 형태로 변경하여 지표면 클리핑 방지) */}
      {activityCount > 0 && (
        <mesh ref={glowRef} geometry={GLOW_GEOMETRY}>
          <meshBasicMaterial 
            color="#22d3ee" 
            transparent 
            opacity={0.3} 
            blending={THREE.AdditiveBlending}
            depthWrite={false}
          />
        </mesh>
      )}

      {/* 3. HTML 라벨 & 아이콘 */}
      {/* occlude(핀마다 매 프레임 레이캐스트)는 쓰지 않음 — 위 useFrame의 내적 검사가 지구 뒤편 핀을 이미 숨김 */}
      {/* 다시 보일 때 새로 그리면 Html이 그 자리에서 현재 카메라로 위치를 계산해 넣음 (숨기 전 위치가 남지 않음) */}
      {labelShown && <Html 
        distanceFactor={labelDistanceFactor(canvasHeight)} 
        center 
        style={{ pointerEvents: 'none' }}
      >
        {/* 배율 보정은 따로 감싼 div에 (안쪽 div의 위로 올리기 transform과 겹치지 않게, 기준점은 핀 위치) */}
        <div ref={scaleBoxRef}>
        <div 
          className="flex flex-col items-center select-none -translate-y-[55%]"
        >
          {/* 타이틀 뱃지 디자인 고도화 */}
          {/* backdrop-blur 금지: 라벨이 매 프레임 움직이는 캔버스 위에 있어 블러를 매 프레임 다시 계산 → 프레임 드롭(측정: 50→60fps) */}
          <div ref={pillRef} className={`${small ? 'px-1.5' : 'px-2'} py-0.5 rounded-full border shadow-lg transition-all duration-300 ${
            activityCount > 0 
              ? 'bg-cyan-500/30 border-cyan-400/50 shadow-cyan-500/20 scale-105' 
              : 'bg-slate-900/80 border-white/10'
          }`}>
             <span className={`${small ? 'text-[11px]' : 'text-xs'} font-bold text-white whitespace-nowrap flex items-center gap-1`}>
               {label}
               {activityCount > 5 && <span className="text-xs">🔥</span>}
             </span>
          </div>
          
          {/* 위치 핀 아이콘 (발광 효과 추가) */}
          <div className="mt-0.5 relative flex items-center justify-center">
            {activityCount > 0 && (
              <div className="absolute w-4 h-4 bg-cyan-400 rounded-full blur-md motion-safe:animate-pulse opacity-60" />
            )}
            <MapPin 
              className={`${small ? 'w-2.5 h-2.5' : 'w-3.5 h-3.5'} ${
                activityCount > 0 ? 'text-cyan-300 fill-cyan-300' : 'text-red-500 fill-red-500'
              }`} 
              style={{ filter: activityCount > 0 ? 'drop-shadow(0 0 3px rgba(34, 211, 238, 0.8))' : 'none' }}
            />
          </div>
        </div>
        </div>
      </Html>}

      {/* 클릭 판정용 히트박스 */}
      <mesh 
        visible={false} 
        geometry={HITBOX_GEOMETRY}
        onPointerOver={() => { if (!labelShownRef.current) return; hoveredRef.current = true; document.body.style.cursor = 'pointer' }} 
        onPointerOut={() => { if (!hoveredRef.current) return; hoveredRef.current = false; document.body.style.cursor = 'auto' }}
      />
    </group>
  );
}
