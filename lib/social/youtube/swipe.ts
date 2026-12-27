import type { SwipeResearchItem } from "../types";

export interface ResearchVideoInput {
  title: string;
  views: number;
  channelMedianViews: number;
  channelName: string;
  url?: string;
  publishedDate?: string;
}

export function rankResearchByChannelBaseline(videos: ResearchVideoInput[]): SwipeResearchItem[] {
  const items: SwipeResearchItem[] = videos.map(v => {
    const baseline = Math.max(1, v.channelMedianViews);
    const multiple = Math.round((v.views / baseline) * 100) / 100;

    let coreTakeaway = "Normal baseline performance.";
    if (multiple >= 5.0) {
      coreTakeaway = `Mega outlier: Beat channel baseline by ${multiple}x. High format viral appeal regardless of subscriber size.`;
    } else if (multiple >= 2.0) {
      coreTakeaway = `Solid outlier: Performed ${multiple}x above channel average. Strong hook or topic positioning.`;
    } else if (multiple < 0.8) {
      coreTakeaway = `Underperformer: Fell below channel median (${multiple}x). Check for weak packaging or niche mismatch.`;
    }

    return {
      title: v.title,
      url: v.url,
      channelOrAccount: v.channelName,
      publishedDate: v.publishedDate,
      viewsOrReach: v.views,
      accountMedianBaseline: baseline,
      outlierMultiple: multiple,
      coreTakeaway,
    };
  });

  // Sort descending by outlier multiple
  return items.sort((a, b) => b.outlierMultiple - a.outlierMultiple);
}
