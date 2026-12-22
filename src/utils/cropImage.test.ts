import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fitWithin, getCroppedImg } from "./cropImage";

describe("fitWithin", () => {
  it("긴 변을 max에 맞추고 비율을 유지", () => {
    expect(fitWithin(2000, 1000, 256)).toEqual({ width: 256, height: 128 });
    expect(fitWithin(1000, 3000, 256)).toEqual({ width: 85, height: 256 });
  });

  it("이미 작으면 키우지 않음", () => {
    expect(fitWithin(120, 80, 256)).toEqual({ width: 120, height: 80 });
  });
});

describe("getCroppedImg", () => {
  // jsdom에는 이미지 디코딩·canvas가 없어서, 사진은 5712×4284(아이폰 2,400만 화소)로 읽히고 toBlob은 encodable 형식만 만든다고 흉내 낸다
  let encodable: string[];
  let canvases: { w: number; h: number }[];
  const requested: string[] = [];
  const drawImage = vi.fn();
  let loadFails = false;

  beforeEach(() => {
    encodable = ["image/webp", "image/png", "image/jpeg"];
    canvases = [];
    requested.length = 0;
    drawImage.mockClear();
    loadFails = false;
    vi.stubGlobal("Image", class {
      width = 5712;
      height = 4284;
      private handlers: Record<string, (e?: unknown) => void> = {};
      addEventListener(type: string, fn: (e?: unknown) => void) { this.handlers[type] = fn; }
      setAttribute() {}
      set src(_: string) { setTimeout(() => (loadFails ? this.handlers.error?.(new Error("decode")) : this.handlers.load?.())); }
    });
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
      const size = () => ({ w: this.width, h: this.height });
      // 그릴 때의 canvas 크기를 적음. 예전 방식(원본 크기 canvas에 그린 뒤 잘라 붙이기)도 끝까지 돌아 크기 검사에서 걸리게
      return {
        drawImage: (...args: unknown[]) => { canvases.push(size()); drawImage(...args); },
        translate: vi.fn(), rotate: vi.fn(), scale: vi.fn(), getImageData: vi.fn(), putImageData: vi.fn(),
      } as never;
    });
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(function (cb, type = "image/png") {
      requested.push(type);
      cb(new Blob(["x"], { type: encodable.includes(type) ? type : "image/png" }));
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("큰 사진도 원본 크기 canvas 없이 자른 영역을 256px canvas에 바로 그림 (iOS canvas 한도)", async () => {
    const out = await getCroppedImg("blob:a", { x: 800, y: 100, width: 4000, height: 4000 });
    expect(canvases).toEqual([{ w: 256, h: 256 }]);
    expect(drawImage).toHaveBeenCalledWith(expect.anything(), 800, 100, 4000, 4000, 0, 0, 256, 256);
    expect(out?.type).toBe("image/webp");
    expect(requested).toEqual(["image/webp"]);
  });

  it("자른 영역이 256px보다 작으면 키우지 않음", async () => {
    await getCroppedImg("blob:a", { x: 0, y: 0, width: 120, height: 120 });
    expect(canvases).toEqual([{ w: 120, h: 120 }]);
    expect(drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 120, 120, 0, 0, 120, 120);
  });

  it("사파리처럼 webp를 못 만들면: JPEG 원본은 JPEG로 (PNG 대신)", async () => {
    encodable = ["image/png", "image/jpeg"];
    const out = await getCroppedImg("blob:a", { x: 0, y: 0, width: 1000, height: 1000 }, "image/jpeg");
    expect(requested).toEqual(["image/webp", "image/jpeg"]);
    expect(out?.type).toBe("image/jpeg");
  });

  it("사파리처럼 webp를 못 만들면: PNG 원본·형식을 모르면 투명도를 지키려고 PNG 그대로", async () => {
    encodable = ["image/png", "image/jpeg"];
    expect((await getCroppedImg("blob:a", { x: 0, y: 0, width: 500, height: 500 }, "image/png"))?.type).toBe("image/png");
    expect((await getCroppedImg("blob:a", { x: 0, y: 0, width: 500, height: 500 }))?.type).toBe("image/png");
    expect(requested).toEqual(["image/webp", "image/webp"]);
  });

  it("canvas를 못 쓰면 null (호출부가 크롭 실패로 안내)", async () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    expect(await getCroppedImg("blob:a", { x: 0, y: 0, width: 500, height: 500 })).toBeNull();
  });

  it("사진을 못 읽으면 실패", async () => {
    loadFails = true;
    await expect(getCroppedImg("blob:a", { x: 0, y: 0, width: 500, height: 500 })).rejects.toBeTruthy();
  });
});
