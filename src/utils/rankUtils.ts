import { Trophy, Compass, Star, Crown, Rocket, type LucideIcon } from "lucide-react"
import { getT } from "@/store/useLocale"

export interface NomadRank {
  name: string // 화면 라벨 (부르는 때의 화면 언어, 저장하지 않음)
  xp: number
  color: string
  icon: LucideIcon
  minXp: number // 이 등급이 시작하는 XP
  nextLevelXp: number
}

export const getNomadRank = (xp: number = 0): NomadRank => {
  const names = getT().system.ranks
  if (xp >= 1000) return { 
    name: names.grandNomad, 
    xp, 
    color: 'text-amber-400', 
    icon: Crown,
    minXp: 1000,
    nextLevelXp: 99999 
  }
  if (xp >= 500) return { 
    name: names.eliteExplorer, 
    xp, 
    color: 'text-purple-400', 
    icon: Rocket,
    minXp: 500,
    nextLevelXp: 1000 
  }
  if (xp >= 200) return { 
    name: names.steadyTraveler, 
    xp, 
    color: 'text-cyan-400', 
    icon: Star,
    minXp: 200,
    nextLevelXp: 500 
  }
  if (xp >= 50) return { 
    name: names.activeVoyager, 
    xp, 
    color: 'text-green-400', 
    icon: Compass,
    minXp: 50,
    nextLevelXp: 200 
  }
  return { 
    name: names.newcomer, 
    xp, 
    color: 'text-white/40', 
    icon: Trophy,
    minXp: 0,
    nextLevelXp: 50 
  }
}

// 다음 등급까지의 진행률(0~100): 0이 아니라 지금 등급이 시작한 XP부터 센다. 최고 등급은 100
export const getRankProgress = (xp: number = 0): number => {
  const { minXp, nextLevelXp } = getNomadRank(xp)
  if (nextLevelXp === 99999) return 100
  return Math.min(100, Math.max(0, ((xp - minXp) / (nextLevelXp - minXp)) * 100))
}
