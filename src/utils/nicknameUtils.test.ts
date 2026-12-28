import { describe, expect, it } from "vitest";
import { loungeNickname } from "@/utils/nicknameUtils";
import ko from "@/i18n/ko";
import en from "@/i18n/en";
import migration from "../../supabase/migrations/20261228100000_lounge_server_nicknames.sql?raw";

describe("loungeNickname (서버가 정한 라운지 닉네임 번호 → 화면 언어)", () => {
  it("'형용사.명사'를 화면 언어 낱말로, 겹칠 때 붙는 번호는 +1해서 뒤에", () => {
    expect(loungeNickname("0.0", null, ko)).toBe("용감한 노마드");
    expect(loungeNickname("15.15", null, ko)).toBe("부지런한 순례자");
    expect(loungeNickname("0.1", null, en)).toBe("Brave Traveler");
    expect(loungeNickname("3.5.1", null, ko)).toBe("고독한 항해사 2");
    expect(loungeNickname("3.5.12", null, en)).toBe("Solitary Navigator 13");
  });

  it("엣지: 번호가 없는 옛 메시지·이상한 번호는 저장된 글자, 그것도 없으면 빈 글자", () => {
    expect(loungeNickname(null, "용감한 노마드", en)).toBe("용감한 노마드");
    expect(loungeNickname("16.0", "옛 닉네임", ko)).toBe("옛 닉네임");
    expect(loungeNickname("0.0.x", "옛 닉네임", ko)).toBe("옛 닉네임");
    expect(loungeNickname(undefined, undefined, ko)).toBe("");
  });

  it("회귀: 낱말 순서가 서버(마이그레이션)와 같고, 언어마다 16개씩 겹치지 않음", () => {
    const arrays = [...migration.matchAll(/array\[([^\]]+)\]/g)].slice(0, 2).map((m) => [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]));
    expect(arrays).toEqual([ko.chat.anonAdjectives, ko.chat.anonNouns]);
    for (const d of [ko, en]) {
      for (const words of [d.chat.anonAdjectives, d.chat.anonNouns]) {
        expect(words).toHaveLength(16);
        expect(new Set(words).size).toBe(16);
        words.forEach((w) => expect(w).toMatch(/^\S+$/));
      }
    }
  });
});
