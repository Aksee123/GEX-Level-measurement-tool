import type { CanvasRenderingTarget2D } from "fancy-canvas";
import type { ISeriesApi, SeriesAttachedParameter, SeriesType, Time } from "lightweight-charts";
import { describe, expect, it, vi } from "vitest";
import type { StrikeExposure } from "../../types";
import { GexProfilePrimitive } from "./gexProfilePrimitive";

const ladder: StrikeExposure[] = [
  { strike: 100, callGex: 0, putGex: 50, netGex: -50, totalAbsoluteGex: 50, callOpenInterest: 0, putOpenInterest: 0 },
  { strike: 110, callGex: 100, putGex: 0, netGex: 100, totalAbsoluteGex: 100, callOpenInterest: 0, putOpenInterest: 0 },
];

function setup() {
  const primitive = new GexProfilePrimitive();
  const requestUpdate = vi.fn();
  const series = { priceToCoordinate: (p: number) => 200 - p } as unknown as ISeriesApi<SeriesType, Time>;
  primitive.attached({ series, requestUpdate } as unknown as SeriesAttachedParameter<Time>);
  const fills: Array<{ style: string; rect: number[] }> = [];
  const context = {
    fillStyle: "",
    fillRect(x: number, y: number, w: number, h: number) {
      fills.push({ style: this.fillStyle, rect: [x, y, w, h] });
    },
  };
  const target = {
    useMediaCoordinateSpace: (f: (scope: unknown) => void) => f({ context, mediaSize: { width: 1000, height: 300 } }),
  } as unknown as CanvasRenderingTarget2D;
  const draw = () => {
    const renderer = primitive.paneViews()[0]!.renderer()!;
    renderer.draw(target);
    renderer.drawBackground?.(target);
  };
  return { primitive, requestUpdate, fills, draw };
}

describe("GexProfilePrimitive", () => {
  it("draws one rect per strike at the right edge with sign colours, over the grid and behind the candles", () => {
    const { primitive, requestUpdate, fills, draw } = setup();
    primitive.setData({ ladder, basis: 5, positiveFill: "POS", negativeFill: "NEG", visible: true });
    expect(requestUpdate).toHaveBeenCalledTimes(1);
    // "normal" draws over the grid; drawBackground puts the bars under the series (candles).
    expect(primitive.paneViews()[0]!.zOrder!()).toBe("normal");
    draw();
    // strike 100 + 5 -> y 95, 7 px high (70% of 10 px), 110 px wide (50/100 * 22% * 1000).
    expect(fills).toHaveLength(2);
    expect(fills[0]!.style).toBe("NEG");
    const [x, y, w, h] = fills[0]!.rect;
    expect(x).toBeCloseTo(890);
    expect(y).toBeCloseTo(91.5);
    expect(w).toBeCloseTo(110);
    expect(h).toBeCloseTo(7);
    expect(fills[1]!.style).toBe("POS");
    expect(fills[1]!.rect[2]).toBeCloseTo(220);
  });

  it("draws nothing when hidden or detached", () => {
    const { primitive, fills, draw } = setup();
    primitive.setData({ ladder, basis: 5, positiveFill: "POS", negativeFill: "NEG", visible: false });
    draw();
    expect(fills).toHaveLength(0);
    primitive.setData({ ladder, basis: 5, positiveFill: "POS", negativeFill: "NEG", visible: true });
    primitive.detached();
    draw();
    expect(fills).toHaveLength(0);
  });
});
