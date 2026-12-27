import type { MetadataRoute } from "next";
import { PRODUCTION_ORIGIN } from "@/lib/config/site";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/"],
        disallow: [
          "/app",
          "/app/*",
          "/api/*",
          "/auth/*",
          "/dev/*",
          "/login",
          "/signup",
          "/forgot-password",
        ],
      },
    ],
    sitemap: `${PRODUCTION_ORIGIN}/sitemap.xml`,
  };
}
