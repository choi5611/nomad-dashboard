import { describe, expect, it } from "vitest";
import { CYRILLIC_GREEK, isValidUsername, LATIN, loungeNickname, NAME_CHAR, normalizeUsername, NOT_NAME_CHAR } from "@/utils/nicknameUtils";
import { MENTION_NAME } from "@/utils/mention";
import ko from "@/i18n/ko";
import en from "@/i18n/en";
import migration from "../../supabase/migrations/20261228100000_lounge_server_nicknames.sql?raw";
import unicodeMigration from "../../supabase/migrations/20261228200000_unicode_usernames.sql?raw";
import unicodeDbTest from "../../supabase/tests/20261228200000_unicode_usernames.test.sql?raw";

const codePoints = (s: string) => [...s].map((c) => c.codePointAt(0)!.toString(16).toUpperCase()).join(" ");
// 서버 DB 테스트의 예시 목록 (E'닉네임', true|false) — \uXXXX·\UXXXXXXXX를 글자로 바꿔 같은 목록을 씀
const samples = [...unicodeDbTest.matchAll(/^\s*\(E'([^']*)', (true|false)\)[,;]$/gm)].map(([, raw, ok]) => {
  const name = raw.replace(/\\u([0-9A-Fa-f]{4})|\\U([0-9A-Fa-f]{8})/g, (_, a, b) => String.fromCodePoint(parseInt(a ?? b, 16)));
  return { name, ok: ok === "true", label: `${JSON.stringify(name)} [${codePoints(name)}]` };
});
// 웹 정규식 → 서버(PG) 정규식: \p{Alpha}는 pg_c_utf8의 [:alpha:], \u{1D400}은 \U0001D400
const pg = (s: string) => s.replaceAll("\\p{Alpha}", "[:alpha:]").replace(/\\u\{([0-9A-F]+)\}/g, (_, h) => "\\U" + h.padStart(8, "0"));
const allChars = function* () {
  for (let c = 1; c <= 0x10ffff; c++) if (c < 0xd800 || c > 0xdfff) yield String.fromCodePoint(c);
};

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

describe("isValidUsername (서버 CHECK profiles_username_format과 같은 규칙: 모든 나라 글자)", () => {
  it("예시 목록을 서버 DB 테스트에서 그대로 읽음 (되는 것·안 되는 것 모두 있음)", () => {
    expect(samples.length).toBeGreaterThan(90);
    expect(samples.filter((s) => s.ok).length).toBeGreaterThan(30);
    expect(samples.filter((s) => !s.ok).length).toBeGreaterThan(50);
  });

  it.each(samples)("서버와 같은 답: $label → $ok", ({ name, ok }) => {
    expect(isValidUsername(name)).toBe(ok);
  });

  it("회귀: 글자 목록·멘션 정규식이 서버(마이그레이션)와 한 글자까지 같음", () => {
    expect(unicodeMigration).toContain(`(username collate "pg_c_utf8") ~ '^${pg(NAME_CHAR)}{2,15}$'`);
    expect(unicodeMigration).toContain(`username !~ '${pg(NOT_NAME_CHAR)}'`);
    expect(unicodeMigration).toContain(`not (username ~ '${LATIN.source}' and username ~ '${CYRILLIC_GREEK.source}')`);
    expect(unicodeMigration).toContain(`regexp_matches(new.content collate "pg_c_utf8", '(?<!${pg(NAME_CHAR)})@(${pg(MENTION_NAME)})', 'g')`);
  });

  it("결합 부호: Alphabetic에 없는 부호는 인도계·태국·라오·미얀마·크메르 것만 모두 더함 (안 보이는 크메르 17B4-17B5 제외)", () => {
    const one = new RegExp(`^${NAME_CHAR}$`, "u");
    const base = /^[\p{Alpha}0-9_]$/u;
    const inBlocks = (c: number) => (c >= 0x900 && c <= 0xeff) || (c >= 0x1000 && c <= 0x109f) || (c >= 0x1780 && c <= 0x17ff);
    const wrong: string[] = [];
    for (const ch of allChars()) {
      const c = ch.codePointAt(0)!;
      const expected = base.test(ch) || (inBlocks(c) && /\p{M}/u.test(ch) && c !== 0x17b4 && c !== 0x17b5);
      if (one.test(ch) !== expected) wrong.push(codePoints(ch));
    }
    expect(wrong).toEqual([]);
  });

  it("막혀야 함: 쓸 수 있는 글자 가운데 띄어쓰기·문장부호(_ 빼고)·기호·이모지·제어·안 보이는 글자·이체자 선택자는 하나도 없음", () => {
    const one = new RegExp(`^${NAME_CHAR}$`, "u");
    const not = new RegExp(NOT_NAME_CHAR, "u");
    const bad = /[\p{White_Space}\p{P}\p{S}\p{Cc}\p{Cf}\p{Co}\p{Cn}\p{DI}\p{Extended_Pictographic}\p{Variation_Selector}]/u;
    const leaked: string[] = [];
    for (const ch of allChars()) if (ch !== "_" && one.test(ch) && !not.test(ch) && bad.test(ch)) leaked.push(codePoints(ch));
    expect(leaked).toEqual([]);
  });
});

describe("normalizeUsername (저장 전 정리)", () => {
  it("되어야 함: 전각·반각·표시형 글자(일본어·중국어 입력기, 아랍어 표시형, 합자)는 보통 글자로, 앞뒤 전각 공백도 뺌", () => {
    expect(normalizeUsername("ｔａｒｏ１２")).toBe("taro12");
    expect(normalizeUsername("\uFEE3\uFEA4\uFEE4\uFEAA")).toBe("محمد");
    expect(normalizeUsername("ﬁne")).toBe("fine");
    expect(normalizeUsername("ｶﾞｷﾞｸﾞ")).toBe("ガギグ");
    expect(normalizeUsername("\u3000やまだ\u3000")).toBe("やまだ");
    expect(isValidUsername(normalizeUsername("ｔａｒｏ１２"))).toBe(true);
  });

  it("엣지: 자모·악센트가 분리된(NFD) 글자는 NFC로 붙여서 규칙에 맞게", () => {
    expect(normalizeUsername("Nguyễn".normalize("NFD"))).toBe("Nguyễn".normalize("NFC"));
    expect(isValidUsername(normalizeUsername("José".normalize("NFD")))).toBe(true);
    expect(isValidUsername("José".normalize("NFD"))).toBe(false);
  });

  it("회귀: 전각·반각 밖은 NFKC로 바꾸지 않음 (태국어 ำ가 ํ+า로 쪼개지면 같은 이름으로 멘션이 안 됨)", () => {
    expect(normalizeUsername("น\u0E49\u0E33")).toBe("น\u0E49\u0E33");
    expect(normalizeUsername("Ⅻ")).toBe("Ⅻ");
  });
});
