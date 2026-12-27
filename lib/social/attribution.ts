/**
 * Third-Party Licensing and Attribution
 *
 * The deterministic social media scoring algorithms, hook formulas, rubric definitions,
 * and text linting heuristics adapted in this package originate from:
 *
 * 1. YouTube Agent Skill: https://github.com/Jakeschincariol/youtube-agent-skill
 *    Author: Jake Schincariol
 *    License: MIT
 *
 * 2. Instagram Agent Skill: https://github.com/Jakeschincariol/instagram-agent-skill
 *    Author: Jake Schincariol
 *    License: MIT
 *
 * MIT License
 * Copyright (c) 2025 Jake Schincariol
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */

export const SOCIAL_ATTRIBUTION = {
  sources: [
    {
      platform: "YouTube",
      repository: "https://github.com/Jakeschincariol/youtube-agent-skill",
      author: "Jake Schincariol",
      license: "MIT",
      adaptedComponents: [
        "21 YouTube Hook Formulas",
        "Deterministic Hook Scorer with Weakest-Link Weighting",
        "Title & Thumbnail Pairing Linter",
        "Timestamped Transcript Chapter Validator & Generator",
        "Edit Decision List (Dead Air, Filler, Retakes) Analyzer",
        "Studio Audience Retention Leak Analyzer",
        "Baseline Outlier Multiplier Swipe Ranker",
      ],
    },
    {
      platform: "Instagram",
      repository: "https://github.com/Jakeschincariol/instagram-agent-skill",
      author: "Jake Schincariol",
      license: "MIT",
      adaptedComponents: [
        "26 Instagram Reel Hook Formulas",
        "Reel Hook Scorer with Dealbreaker Filter & Concrete Lexicon",
        "Timed Reel Beat Sheet with 165 WPM Speech Model & Rhythm Checks",
        "125-Character Feed Caption Linter with 5-Hashtag Enforcement",
        "3-Pass Humanizer (Invisible Characters, Typography, Slop Lexicon)",
        "5-Check Heuristic AI Detection Panel",
        "12-Part Profile Rubric Audit",
        "Account Outlier Multiple Swipe Ranker",
      ],
    },
  ],
};
