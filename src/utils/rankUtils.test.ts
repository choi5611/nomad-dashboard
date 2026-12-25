import { describe, it, expect, afterEach } from "vitest";
import { getNomadRank, getRankProgress } from "./rankUtils";
import { useLocale } from "@/store/useLocale";

describe("getNomadRank", () => {
  it("XP 0이면 Newcomer", () => {
    expect(getNomadRank(0).name).toBe("새내기");
  });

  it("XP 50이면 Active Voyager", () => {
    expect(getNomadRank(50).name).toBe("활발한 항해자");
  });

  it("XP 200이면 Steady Traveler", () => {
    expect(getNomadRank(200).name).toBe("꾸준한 여행자");
  });

  it("XP 500이면 Elite Explorer", () => {
    expect(getNomadRank(500).name).toBe("엘리트 탐험가");
  });

  it("XP 1000이면 Grand Nomad", () => {
    expect(getNomadRank(1000).name).toBe("그랜드 노마드");
  });

  it("XP 49는 아직 Newcomer", () => {
    expect(getNomadRank(49).name).toBe("새내기");
  });

  it("XP 199는 아직 Active Voyager", () => {
    expect(getNomadRank(199).name).toBe("활발한 항해자");
  });

  it("XP 499는 아직 Steady Traveler", () => {
    expect(getNomadRank(499).name).toBe("꾸준한 여행자");
  });

  it("XP 999는 아직 Elite Explorer", () => {
    expect(getNomadRank(999).name).toBe("엘리트 탐험가");
  });

  it("XP 안 넣으면 기본값 0으로 Newcomer", () => {
    expect(getNomadRank().name).toBe("새내기");
  });

  it("Newcomer의 다음 레벨은 50", () => {
    expect(getNomadRank(0).nextLevelXp).toBe(50);
  });

  it("Grand Nomad의 다음 레벨은 99999 (최대)", () => {
    expect(getNomadRank(1000).nextLevelXp).toBe(99999);
  });

  it("넣은 XP 값이 그대로 돌아온다", () => {
    expect(getNomadRank(777).xp).toBe(777);
  });
});

describe("등급 이름은 화면 언어 (D-56, 라벨만이라 저장하지 않음)", () => {
  afterEach(async () => {
    await useLocale.getState().setLocale("ko");
  });

  it("되어야 함: 영어 화면이면 영어 이름, 색·구간은 그대로", async () => {
    const ko = getNomadRank(500);
    await useLocale.getState().setLocale("en");
    expect([0, 50, 200, 500, 1000].map((xp) => getNomadRank(xp).name)).toEqual(["Newcomer", "Active Voyager", "Steady Traveler", "Elite Explorer", "Grand Nomad"]);
    expect({ ...getNomadRank(500), name: ko.name }).toEqual(ko);
  });
});

describe("getRankProgress (다음 등급까지 진행 막대)", () => {
  it("지금 구간 시작부터 센다: 60XP는 50~200 구간의 10/150", () => {
    expect(getRankProgress(60)).toBeCloseTo((10 / 150) * 100);
  });

  it("구간 경계: 등급이 막 오른 순간은 0, 바로 전은 100에 가깝다", () => {
    expect(getRankProgress(0)).toBe(0);
    expect(getRankProgress(49)).toBeCloseTo(98);
    expect(getRankProgress(50)).toBe(0);
    expect(getRankProgress(199)).toBeCloseTo((149 / 150) * 100);
    expect(getRankProgress(200)).toBe(0);
    expect(getRankProgress(500)).toBe(0);
    expect(getRankProgress(999)).toBeCloseTo(99.8);
  });

  it("최고 등급은 99999로 나누지 않고 가득 찬다", () => {
    expect(getRankProgress(1000)).toBe(100);
    expect(getRankProgress(54321)).toBe(100);
  });

  it("XP가 없거나 음수여도 0~100 밖으로 나가지 않는다", () => {
    expect(getRankProgress()).toBe(0);
    expect(getRankProgress(-30)).toBe(0);
  });

  it("등급마다 시작 XP가 이름과 맞다", () => {
    expect([0, 50, 200, 500, 1000].map((xp) => getNomadRank(xp).minXp)).toEqual([0, 50, 200, 500, 1000]);
  });
});
