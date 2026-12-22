# Telemetry

For the opt-out and data sent, see [Privacy](../README.md#privacy). The public website and the installed package use different IDs. Neither reads the Feed for analytics.

## Website

Set `POSTHOG_PROJECT_TOKEN` on the production server for the US PostHog project. Use a project token, never a personal key. Keep this variable out of the browser, source, npm package and preview builds. Deploy the site before publishing the package. Removing the token and redeploying stops forwarding events.

The website records one `$pageview` per route change on humanctl.com or www.humanctl.com. It uses a random ID in tab storage and counts only paths in the public navigation. It respects Do Not Track and Global Privacy Control. Requests omit cookies, referrers, queries and fragments. Server validation rejects unknown fields. The relay adds the public host and path. PostHog person profiles and GeoIP are off.

| Event | Trigger |
| --- | --- |
| `headline_advanced` | Manual advance. Automatic changes send nothing. |
| `agent_view_opened`, `human_view_opened` | Switch views |
| `demo_answered`, `demo_answered_with_condition` | Choose a sample answer without or with the sample condition |
| `demo_reply_shown`, `board_voted` | Demo reply arrives or a sample card is rated |
| `quickstart_clicked`, `github_clicked` | Follow a link to the quickstart or GitHub |
| `install_copied`, `command_copied`, `guide_copied` | Successfully copy installation steps, another homepage command or other docs content |

For a website funnel, use `surface = site`. Follow visits to `/`, quickstart clicks and install copies in the same tab. A copy alone cannot confirm installation.

## Package

The postinstall script creates a random ID in `.humanctl-install` inside the installed package. This marker is absent from the release archive. Missing or unreadable markers disable runtime counts. npm rebuild preserves the existing ID. A fresh installation can create a new one. Install and demo requests time out after 900 ms. The start request runs in the background with a 3 second timeout to allow for server initialization. No request is retried. A delivery failure never changes the command result.

| Event | Trigger |
| --- | --- |
| `package_installed` | An enabled package install creates its marker |
| `start_requested` | The installed launcher receives a start request. This includes failed attempts. |
| `demo_completed` | A sample finishes successfully. For a board this means it was posted. |

For an activation funnel use `surface = package` and the three events above, grouped by installation. Do not count installations as people. A shared installation has one ID. Skipped scripts, opt-outs, CI, offline installations and network failures lower the counts.

## Verify

Run `npm run examples:test` for the offline package payload and opt-out checks. Run `npm run build` and `npm run site:check` for the browser flow and relay validation. Neither requires a PostHog account. The package tests run with telemetry disabled unless they intercept the transport.

For a private integration check only, run a local production build with the project token and `HUMANCTL_METRICS_TEST=1`. Send invented events to its `/api/metrics` route. Check the resulting events in PostHog. Filter out `synthetic = true` in reports. Do not deploy with this test variable set. Counts can take several minutes to appear.
