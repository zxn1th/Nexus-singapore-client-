import type { MetadataRoute } from "next";
import { PRODUCTION_ORIGIN } from "@/lib/config/site";

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    {
      url: PRODUCTION_ORIGIN,
      lastModified: new Date(),
      changeFrequency: "weekly",
      priority: 1.0,
    },
  ];
}
