// OWNER: B4. Series primitive that draws net GEX per strike as horizontal bars
// at the right edge of the price pane. Drawn in the series' own price
// coordinates, so the bars stay aligned while zooming and scrolling.

import type { CanvasRenderingTarget2D } from "fancy-canvas";
import type {
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesApi,
  ISeriesPrimitive,
  PrimitivePaneViewZOrder,
  SeriesAttachedParameter,
  SeriesType,
  Time,
} from "lightweight-charts";
import type { StrikeExposure } from "../../types";
import { DEFAULT_PROFILE_GEOMETRY, profileBars } from "./chartModel";

export interface GexProfileData {
  ladder: readonly StrikeExposure[];
  /** Futures minus index; null draws on the index scale. */
  basis: number | null;
  positiveFill: string;
  negativeFill: string;
  visible: boolean;
}

const EMPTY: GexProfileData = { ladder: [], basis: null, positiveFill: "", negativeFill: "", visible: false };

class ProfileRenderer implements IPrimitivePaneRenderer {
  constructor(
    private readonly data: GexProfileData,
    private readonly series: ISeriesApi<SeriesType, Time> | null,
  ) {}

  /** Nothing in the series layer itself: the bars are background (see drawBackground). */
  draw(): void {}

  /**
   * With zOrder "normal" this runs in the series layer before the candles, so the
   * bars sit above the grid lines but under the candles and price lines.
   */
  drawBackground(target: CanvasRenderingTarget2D): void {
    const { data, series } = this;
    if (!data.visible || !series || data.ladder.length === 0) return;
    target.useMediaCoordinateSpace(({ context, mediaSize }) => {
      const bars = profileBars(data.ladder, data.basis, (p) => series.priceToCoordinate(p), {
        ...DEFAULT_PROFILE_GEOMETRY,
        paneWidth: mediaSize.width,
        paneHeight: mediaSize.height,
      });
      for (const bar of bars) {
        context.fillStyle = bar.positive ? data.positiveFill : data.negativeFill;
        context.fillRect(bar.x, bar.y - bar.height / 2, bar.width, bar.height);
      }
    });
  }
}

class ProfilePaneView implements IPrimitivePaneView {
  constructor(private readonly owner: GexProfilePrimitive) {}

  zOrder(): PrimitivePaneViewZOrder {
    // "bottom" let vertical grid lines cut through the bars. "normal" + drawBackground
    // keeps the bars over the grid and under the candles.
    return "normal";
  }

  renderer(): IPrimitivePaneRenderer | null {
    return new ProfileRenderer(this.owner.data, this.owner.series);
  }
}

export class GexProfilePrimitive implements ISeriesPrimitive<Time> {
  data: GexProfileData = EMPTY;
  series: ISeriesApi<SeriesType, Time> | null = null;
  private requestUpdate: (() => void) | null = null;
  private readonly views: readonly IPrimitivePaneView[] = [new ProfilePaneView(this)];

  attached(param: SeriesAttachedParameter<Time>): void {
    this.series = param.series;
    this.requestUpdate = param.requestUpdate;
  }

  detached(): void {
    this.series = null;
    this.requestUpdate = null;
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return this.views;
  }

  setData(data: GexProfileData): void {
    this.data = data;
    this.requestUpdate?.();
  }
}
