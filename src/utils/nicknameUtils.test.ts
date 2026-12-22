import { describe, expect, it } from "vitest";
import { generateRandomNickname, stripCountryPrefix } from "@/utils/nicknameUtils";

describe("generateRandomNickname", () => {
  it("'형용사 명사' 두 단어 형식이다", () => {
    expect(generateRandomNickname()).toMatch(/^\S+ \S+$/);
  });

  it("막혀야 함: 나라(국가 코드·'의 ')가 들어가지 않는다", () => {
    for (let i = 0; i < 50; i++) {
      const nick = generateRandomNickname();
      expect(nick).not.toMatch(/[A-Za-z]/);
      expect(nick).not.toContain("의 ");
    }
  });
});

describe("stripCountryPrefix (예전에 저장된 닉네임)", () => {
  it("'US의 용감한 노마드' → '용감한 노마드' (같은 닉네임을 나라 없이 이어 씀)", () => {
    expect(stripCountryPrefix("US의 용감한 노마드")).toBe("용감한 노마드");
    expect(stripCountryPrefix("UN의 빛나는 서퍼")).toBe("빛나는 서퍼");
  });

  it("엣지: 새 형식·'의'가 들어간 형용사·한 단어는 그대로", () => {
    expect(stripCountryPrefix("용감한 노마드")).toBe("용감한 노마드");
    expect(stripCountryPrefix("창의적인 탐험가")).toBe("창의적인 탐험가");
    expect(stripCountryPrefix("여행자")).toBe("여행자");
  });
});
