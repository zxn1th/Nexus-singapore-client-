# Winning Product Finder: what the Owner sets up

Test feature, on for the NEXUS Owner only. Branch `claude/product-finder`. Not released.

## What runs by itself, and what never does

| Runs by itself | Always the Owner |
|---|---|
| Daily "Find products" run (his hour, Singapore time) | Publishing any product on Shopee, after he checks a sample |
| Score, pick the best, Shopee Mass Upload file, Ravi's brief, Business Systems | Approving every supplier ORDER (NEXUS drafts it with the amount) |
| Supplier ENQUIRIES from his Gmail: questions only, max 10 a day | Paying any supplier. NEXUS never pays |
| Shiok Gadgets SG videos sent to his TikTok inbox as drafts | Tapping Post in the TikTok app |

The red button **Stop all automatic actions** on the Product Finder page stops the daily run and auto-send at once.
Every automatic enquiry is listed in the morning brief, which also goes to Telegram if that is switched on.

**Before auto-send goes live:** Durga must review it. It sends without a per-email Approve, as the Owner asked
(1 Dec 2026). It still goes through the normal Approvals queue and is approved by his standing setting, so every
send has an audit record.

Supplier emails: NEXUS never guesses a supplier's email address. An enquiry is sent only after the Owner has typed
the supplier's email once on the product page.

## Shopee: the Mass Upload file (works now)

1. In Seller Centre: My Products > Mass Function > Mass Upload > download the **Basic Template**.
2. Save it in `Projects\shiok-gadgets\shopee-templates\`. NEXUS uses the newest file there and never changes it.
3. In Product Finder press **Export for Shopee** (one product) or **Export saved for Shopee** (the saved list).
4. NEXUS writes a new file and a check list to `Projects\shiok-gadgets\shopee-exports\`.
5. Fill the yellow cells (weight, size, stock, photos, delivery channel, category). Read the check list first.
6. Upload it yourself in Seller Centre > My Products > Mass Upload. Shopee keeps the products unpublished.

The shop id is not stored in NEXUS. It is already inside the template he downloads from his own Seller Centre.

## Shopee Open Platform (API): locked for now

Shopee only gives an Open Platform seller profile to **Managed Sellers, Mall Sellers, or shops with 30 or more
orders in the last 30 days**. A new shop with 0 orders is blocked (seen on the form, 1 Dec 2026). NEXUS keeps an
API adapter slot that **unlocks at 30 orders a month**. When the shop qualifies, the Owner:

1. Signs in at open.shopee.com with the Shiok Gadgets SG seller account and completes the seller profile.
2. Creates an app and waits for Shopee to approve it.
3. Tells Kavin the app is approved. Kavin then builds the adapter (draft listings only, never publish).

Steps 1 and 2 are from Shopee's public pages and were NOT VERIFIED with a qualifying shop.

## TikTok for Shiok Gadgets SG (@casper123346)

Shiok Gadgets SG videos post to **TikTok only**. They can never be posted to Instagram (checked when planning, when
approving, and inside the Instagram tool). NEXUS reels stay on Instagram.

What the Owner does (NEXUS never asks for or sees his TikTok password):

1. Create a TikTok for Developers account at developers.tiktok.com.
2. Create an app. Add **Login Kit** and **Content Posting API**.
3. Ask for these scopes: `user.info.basic`, `video.upload`, `video.publish`.
4. Add this redirect address: `http://localhost:3000/api/connectors/oauth/callback/tiktok`
   (or the address NEXUS shows on his PC if the desktop app uses a different port).
5. Put the app's client key and client secret on his PC as `TIKTOK_CLIENT_KEY` and `TIKTOK_CLIENT_SECRET`.
   There is no settings screen for this yet; Kavin sets it up with him. Never in code, never in chat.
6. In NEXUS > Integrations, connect TikTok and sign in to @casper123346 on TikTok's own page.

**Inbox mode (until the audit passes):** NEXUS uploads the video to the TikTok app's inbox. He opens TikTok and
taps Post. Nothing is public until he does.

**App audit:** TikTok must audit the app before it can post publicly. **An app that is not audited can only post
privately** (only the account owner can see the post). After TikTok passes the audit, direct posting can be turned
on for the connection, and every direct post still waits for Approve in NEXUS.

Durga must review the TikTok connector before it goes live. The TikTok sign-in was NOT VERIFIED end to end (no app
keys on this PC yet).

## Fees

Margins use Shopee SG fees from `lib/nexus/product-finder/fees.ts` (commission 14.17%, 0% for the first 120 days,
transaction fee 3.27% of price plus S$1.99 buyer shipping, seller shipping S$2.30 under 1 kg), read on Shopee's
Seller Education Hub on 1 Dec 2026. Live rates in Seller Centre were not checked.
