import type { SwipeResearchItem } from "../types";

export interface InstagramResearchPostInput {
  captionOrTitle: string;
  reachOrViews: number;
  accountMedianReach: number;
  accountHandle: string;
  format?: string; // REEL, CAROUSEL, STATIC
  url?: string;
  publishedDate?: string;
}

export function rankInstagramResearchByBaseline(posts: InstagramResearchPostInput[]): SwipeResearchItem[] {
  const items: SwipeResearchItem[] = posts.map(p => {
    const baseline = Math.max(1, p.accountMedianReach);
    const multiple = Math.round((p.reachOrViews / baseline) * 100) / 100;

    let coreTakeaway = "In-line with account median.";
    if (multiple >= 6.0) {
      coreTakeaway = `Viral Breakout: Beat creator baseline by ${multiple}x. The hook pattern interrupt achieved non-follower algorithmic distribution.`;
    } else if (multiple >= 2.5) {
      coreTakeaway = `Outlier Performer: Achieved ${multiple}x account baseline. High shares and saves velocity.`;
    } else if (multiple < 0.7) {
      coreTakeaway = `Underperformer: Fell below account average (${multiple}x). Hook took too long or topic didn't resonate.`;
    }

    return {
      title: p.captionOrTitle,
      url: p.url,
      channelOrAccount: p.accountHandle,
      publishedDate: p.publishedDate,
      viewsOrReach: p.reachOrViews,
      accountMedianBaseline: baseline,
      outlierMultiple: multiple,
      coreTakeaway,
    };
  });

  return items.sort((a, b) => b.outlierMultiple - a.outlierMultiple);
}
