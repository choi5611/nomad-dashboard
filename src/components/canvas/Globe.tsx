import { useState, useMemo, useRef, Suspense } from "react"
import { useFrame } from "@react-three/fiber"
import { useTexture } from "@react-three/drei"
import * as THREE from "three"
import Pin from "./Pin"
import { GLOBE_RADIUS, hiddenByOverlap } from "./math"
import { useStore } from "@/store/useStore"
import { useVisitedSpots } from "@/hooks/useVisitedSpots"
import { useCityActivity } from "@/hooks/useCityActivity"
import { cityLabel, countryShortName } from "@/utils/cityNames"
import { useNameLocale } from "@/store/useLocale"

// three.js examples(MIT) 텍스처를 WebP로 변환해 직접 서빙 (JPG 1049KB → 259KB)
// 색상은 2048 유지, 입체감·반사용 normal/specular는 1024로 충분
const EARTH_TEXTURES = [
  '/textures/earth_atmos_2048.webp',
  '/textures/earth_normal_1024.webp',
  '/textures/earth_specular_1024.webp'
]
// 지구본 청크가 실행되자마자 요청 시작 (React 렌더·Suspense를 기다리지 않음). index.html preload는 느린 망에서
// JS와 대역폭을 나눠 첫 화면이 1초 늦어져서(측정) 쓰지 않음
useTexture.preload(EARTH_TEXTURES)

const EARTH_SPECULAR = new THREE.Color(0x333333)

function TexturedEarth() {
  const [colorMap, normalMap, specularMap] = useTexture(EARTH_TEXTURES)
  return (
    <mesh>
      <sphereGeometry args={[GLOBE_RADIUS, 64, 64]} />
      <meshPhongMaterial
        map={colorMap}
        normalMap={normalMap}
        specularMap={specularMap}
        specular={EARTH_SPECULAR}
        shininess={5}
      />
    </mesh>
  )
}

function PlainEarth() {
  return (
    <mesh>
      <sphereGeometry args={[GLOBE_RADIUS, 64, 64]} />
      <meshPhongMaterial color="#0b2340" specular={EARTH_SPECULAR} shininess={5} />
    </mesh>
  )
}

export default function Globe({ reducedMotion = false }: { reducedMotion?: boolean }) {
  const setSelectedCity = useStore((state) => state.setSelectedCity)
  const cities = useStore((state) => state.cities)
  useNameLocale() // 화면 언어를 바꾸면 이름표를 다시 그림 (cityLabel이 고른 언어를 먼저 봄)
  const activities = useCityActivity()
  // 카메라 거리가 25를 넘는지 (시작 거리 20). 핀 목록·라벨은 이것만 보므로 이 경계를 지날 때만 다시 렌더링
  const [isFar, setIsFar] = useState(false)

  const visitedSpots = useVisitedSpots()

  // 현재 줌 레벨에 따라 보여줄 핀 필터링
  const visibleCities = useMemo(() => {
    if (isFar) {
      return cities.filter(c => (c.priority || 3) === 1)
    }
    // 가까이서는 주요 도시(priority 2)까지 + 사용자가 발견한 도시(priority 3) 중 방문 기록이 있는 것만 작게 (UX-21).
    // 나머지 작은 도시는 너무 많아지지 않게 검색으로만 들어감
    return cities.filter(c => (c.priority || 3) <= 2 || visitedSpots.has(c.name))
  }, [isFar, cities, visitedSpots])

  // 이름표끼리 겹치면 앞 순서(priority 높은 것 → 활동 많은 것)만 남기고 뒤는 흐리게 숨김 (핀 아이콘은 남음).
  // 이름표가 화면에서 일정 크기 밑으로 안 작아져(labelScaleCorrection) 멀리서는 가까운 나라끼리 겹침 (예: 말레이시아·싱가포르)
  const pills = useMemo(() => new Map<string, HTMLElement>(), [])
  // 도시마다 같은 ref 함수를 줌 (매 렌더마다 새 함수면 React가 다시 붙이며 이름표가 깜빡임)
  const pillRefs = useMemo(() => new Map(cities.map((c) => [c.name, (el: HTMLElement | null) => {
    if (!el) {
      pills.delete(c.name)
      return
    }
    el.style.opacity = '0' // 다음 겹침 계산에서 보일지 정해짐 (새로 나타나는 이름표는 서서히 보임)
    pills.set(c.name, el)
  }])), [cities, pills])
  const labelOrder = useMemo(() => {
    const act = (name: string) => activities[name.toLowerCase()] || 0
    return [...visibleCities].sort((a, b) => (a.priority || 3) - (b.priority || 3) || act(b.name) - act(a.name)).map((c) => c.name)
  }, [visibleCities, activities])
  const frame = useRef(0)

  useFrame(({ camera }) => {
    // 자동 회전은 이제 Scene.tsx의 CameraControls가 담당합니다.
    // 여기서는 LOD(거리별 핀 표시)만 계산합니다.

    const far = camera.position.length() > 25
    if (far !== isFar) setIsFar(far)

    // 겹침 계산은 12프레임(60fps에서 0.2초)마다, 실제 화면에 그려진 크기로
    if (++frame.current % 12) return
    const els = labelOrder.flatMap((name) => pills.get(name) ?? [])
    const hidden = hiddenByOverlap(els.map((el) => el.getBoundingClientRect()))
    els.forEach((el, i) => { el.style.opacity = hidden.has(i) ? '0' : '1' })
  })

  return (
    <group>
      {/* 1. 지구본 본체 */}
      {/* 텍스처를 받는 동안 단색 구를 먼저 그려 별·핀·그리드가 바로 보이게 (예전엔 텍스처가 올 때까지 화면 전체가 검정) */}
      <Suspense fallback={<PlainEarth />}>
        <TexturedEarth />
      </Suspense>

      {/* 2. 디지털 그리드 */}
      <mesh>
        <sphereGeometry args={[GLOBE_RADIUS + 0.02, 64, 64]} />
        <meshStandardMaterial 
          color="#38bdf8" 
          emissive="#0ea5e9"
          emissiveIntensity={0.2}
          wireframe={true} 
          transparent 
          opacity={0.15} 
        />
      </mesh>
      
      {/* 3. 대기 효과 */}
      <mesh>
         <sphereGeometry args={[GLOBE_RADIUS + 0.2, 64, 64]} />
         <meshBasicMaterial 
            color="#3b82f6" 
            transparent 
            opacity={0.05} 
            side={THREE.BackSide} 
            blending={THREE.AdditiveBlending}
         />
      </mesh>

      {/* 위치 핀들 */}
      {visibleCities.map((city) => (
        <Pin 
          key={city.name}
          lat={city.lat} 
          lng={city.lng} 
          label={isFar ? (countryShortName(city.countryCode)?.toUpperCase() || cityLabel(city)) : cityLabel(city)} 
          activityCount={activities[city.name.toLowerCase()] || 0}
          reducedMotion={reducedMotion}
          small={(city.priority || 3) === 3}
          onSelect={() => setSelectedCity(city)} 
          pillRef={pillRefs.get(city.name)}
        />
      ))}


    </group>
  )
}
