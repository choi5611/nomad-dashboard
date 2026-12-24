import { Trophy, Compass, Star, Crown, Rocket, type LucideIcon } from "lucide-react"

export interface NomadRank {
  name: string
  xp: number
  color: string
  icon: LucideIcon
  minXp: number // 이 등급이 시작하는 XP
  nextLevelXp: number
}

export const getNomadRank = (xp: number = 0): NomadRank => {
  if (xp >= 1000) return { 
    name: 'Grand Nomad', 
    xp, 
    color: 'text-amber-400', 
    icon: Crown,
    minXp: 1000,
    nextLevelXp: 99999 
  }
  if (xp >= 500) return { 
    name: 'Elite Explorer', 
    xp, 
    color: 'text-purple-400', 
    icon: Rocket,
    minXp: 500,
    nextLevelXp: 1000 
  }
  if (xp >= 200) return { 
    name: 'Steady Traveler', 
    xp, 
    color: 'text-cyan-400', 
    icon: Star,
    minXp: 200,
    nextLevelXp: 500 
  }
  if (xp >= 50) return { 
    name: 'Active Voyager', 
    xp, 
    color: 'text-green-400', 
    icon: Compass,
    minXp: 50,
    nextLevelXp: 200 
  }
  return { 
    name: 'Newcomer', 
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
