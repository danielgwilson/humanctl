# Try humanctl @VERSION@

You need Node.js 24 or newer, npm, internet during installation, a browser and two terminals. These steps work on macOS and Linux. You can try the demos without a model subscription or hosted account.

## Before installation

Starting with 0.22, the package counts installations, start requests and completed demos by default. Events include a random installation ID, package version, OS family and Node major version. The service at humanctl.com sees the connection IP and forwards the counts to PostHog in the US. The counts exclude commands, arguments, file paths and Feed contents.

To skip counts for this copy, run the following in the same terminal before installing or upgrading.

```sh
export HUMANCTL_TELEMETRY_DISABLED=1
```

The package also honors `DO_NOT_TRACK=1`. For an existing copy, set either variable in each shell that runs humanctl or in your shell profile. [Telemetry details](https://humanctl.com/docs/faq#telemetry)

## If you already use humanctl

For 0.21 or 0.22, finish sending replies and recordings, stop your server and update the same installation on the computer that runs the Feed. Keep the same account and settings. For a global installation, run `npm install -g ./humanctl-@VERSION@.tgz` in the unpacked folder and restart with `humanctl start`. For a folder installation, copy the enclosed archive to the original install folder and use the commands below there. Reload open browser tabs, including your phone.

For 0.20, [read the upgrade guide](https://github.com/danielgwilson/humanctl/blob/v@VERSION@/docs/upgrading.md) first. Prefix existing file commands with `humanctl files`.

## First terminal

Unpack the ZIP and enter the folder that contains this file. Check the files with `shasum -a 256 -c SHA256SUMS` on macOS or `sha256sum -c SHA256SUMS` on Linux.

```sh
npm install --no-audit --no-fund ./humanctl-@VERSION@.tgz
npx --no-install humanctl start
```

Open the private link **on this computer**. Leave the first terminal running. Your Feed starts empty on first use. Each link works once for ten minutes. To get another, run `npx --no-install humanctl open` in a second terminal and open the new link in a new tab.

## Second terminal

Open another terminal in the same folder and run

```sh
npx --no-install humanctl demo agenda
```

1. Choose **Add condition** in the Feed and type **12 minutes for questions**.
2. Tap **Group discussion** to send both. The arrow sends only the text.
3. Open the agenda in the reply and select the file to see the complete schedule. Questions should run from minute 33 to minute 45.

Run `npx --no-install humanctl demo board` and open **Taste**. On a phone, tap a card to add a comment. Choose **Edit** on the comment itself. Recording uses the microphone, and the server can store the audio. The **Audio only** label means the server has transcription turned off. When enabled, successful transcripts appear in card comments.

## Check for updates

In this folder, run `npx --no-install humanctl update --check` for the latest stable version. Interactive starts check npm at most once a day. Use `NO_UPDATE_NOTIFIER=1` to skip the automatic lookup. Checks never restart your Feed.

## Return later

Stop the server with Ctrl+C. Restart it under the same account and open the new link. The Feed and settings stay in `~/.humanctl/public`. Keep that directory, sign-in links and pairing codes private.

For phone pairing, remote agents and transcription, see [hosting](https://github.com/danielgwilson/humanctl/blob/v@VERSION@/docs/hosting.md). Phone access needs your own HTTPS address. Your proxy provider can see traffic to the Feed. Read `node_modules/humanctl/README.md` for more examples.
