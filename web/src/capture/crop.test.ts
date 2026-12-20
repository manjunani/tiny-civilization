import { describe, expect, it } from "vitest";
import { fullFrame, pickMimeType, projectPoint, verticalCrop } from "./crop";

describe("vertical crop", () => {
  it("takes the full height of a wide canvas, centred, scaled to 1080 x 1920", () => {
    const crop = verticalCrop(3200, 1800);
    expect(crop.sh).toBe(1800);
    expect(crop.sw).toBeCloseTo(1800 * (9 / 16), 5);
    expect(crop.sx + crop.sw / 2).toBeCloseTo(1600, 5);
    expect(crop.outWidth).toBe(1080);
    expect(crop.outHeight).toBe(1920);
    expect(crop.scale).toBeCloseTo(1080 / crop.sw, 5);
  });

  it("clamps an off-centre request to the canvas", () => {
    const crop = verticalCrop(3200, 1800, 10, 900);
    expect(crop.sx).toBe(0);
    const right = verticalCrop(3200, 1800, 3190, 900);
    expect(right.sx + right.sw).toBeCloseTo(3200, 5);
  });

  it("fits a tall narrow canvas by width", () => {
    const crop = verticalCrop(600, 2000);
    expect(crop.sw).toBe(600);
    expect(crop.sh).toBeCloseTo(600 * (16 / 9), 5);
    expect(crop.sy + crop.sh / 2).toBeCloseTo(1000, 5);
  });
});

describe("full frame", () => {
  it("keeps the canvas size when small enough, with even sides", () => {
    const crop = fullFrame(1601, 901);
    expect(crop.outWidth % 2).toBe(0);
    expect(crop.outHeight % 2).toBe(0);
    expect(crop.sw).toBe(1601);
  });

  it("caps the width and keeps the aspect", () => {
    const crop = fullFrame(3840, 2160, 1920);
    expect(crop.outWidth).toBe(1920);
    expect(crop.outHeight).toBe(1080);
    expect(crop.scale).toBeCloseTo(0.5, 5);
  });
});

describe("projection", () => {
  it("maps CSS points through the device pixel ratio and the crop", () => {
    const crop = verticalCrop(3200, 1800);
    const centre = projectPoint({ x: 800, y: 450 }, 2, crop);
    expect(centre?.x).toBeCloseTo(540, 3);
    expect(centre?.y).toBeCloseTo(960, 3);
    expect(projectPoint({ x: 0, y: 450 }, 2, crop)).toBeNull();
  });
});

describe("recording format", () => {
  it("prefers vp9, then vp8, then plain webm", () => {
    expect(pickMimeType(() => true)).toBe("video/webm;codecs=vp9");
    expect(pickMimeType((type) => type !== "video/webm;codecs=vp9")).toBe("video/webm;codecs=vp8");
    expect(pickMimeType((type) => type === "video/webm")).toBe("video/webm");
    expect(pickMimeType(() => false)).toBeNull();
  });
});
