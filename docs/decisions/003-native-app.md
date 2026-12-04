# Decision record 003: a native app for "approaching a shop" alerts (step 095)

**Status:** proposed — the owner decides. Steps 096–102 wait for this.

## Why it's even a question
A web app can't use location in the background: it only knows where you are while it's open on screen. So
"you're walking up to Continente: 4 items in your basket are cheaper here" needs a **native app** that registers
geofences (iOS allows 20 per app, Android 100) and is woken up by the phone when you enter one.

What already works **without** a native app (built in #61, #93, #94):
- the banner when you open the app inside or near a store;
- a web push 30 minutes before your usual shopping time;
- the weekly and price-drop emails.

## What the native app would cost
| Item | Cost / effort |
|---|---|
| Apple Developer Program | 99 USD / year (needed for TestFlight and the App Store) |
| Google Play developer account | 25 USD once (only for Android users) |
| Build machine | **iOS builds need a Mac with Xcode** (the MacBook Air on the tailnet would do); not possible on the Linux server |
| Code | A thin Capacitor shell around the same web app + a geofencing plugin; one codebase |
| App Store review | Real risk: Apple rejects apps that are "just a website" (guideline 4.2). Geofence alerts are real native value, which helps, but it isn't guaranteed |
| "Always" location permission | Required for geofences. Many people refuse it, so the feature will reach fewer people than it sounds |
| Seller name | An individual account shows **your real name** as the seller on the App Store; a company account (needs a registered company and a D-U-N-S number) avoids that |

## Options
1. **No native app (for now).** Keep the banner, the timed push and the emails. Revisit once Part 2 has real users
   and people ask for it. Steps 096–102 move to "later". **Cost: 0.**
2. **iPhone only, for the household and a few testers via TestFlight**, no public App Store yet. 99 USD/year, needs
   the Mac for builds. Measures whether approach alerts are actually useful before facing App Store review.
3. **Full: iOS App Store + Android Play Store.** 99 USD/year + 25 USD, review risk, ongoing store maintenance.

## Recommendation
**Option 1 now, option 2 later if wanted.** The timed push (#94) and the in-store banner (#61) already cover most of
the value with no cost, no review and no "Always" location prompt. Decide again after a month of real use.

## Decision (owner, 2026-12-04)
- [x] **Option 1: no native app for now.** Steps 096–102 move to "later"; decide again after real use of Part 2.
