# Use a phone or a second computer

The laptop link from `humanctl start` works only on that computer. You can pair a phone with the same Feed, including its existing questions, files and boards. Keep the computer awake. For a laptop-only setup, skip this page.

## Pair a phone with ngrok

You need your own [ngrok account and CLI](https://ngrok.com/docs/start) and a phone browser. You can also use [your own HTTPS proxy](#use-an-existing-https-proxy). Your agents on this computer keep using the local address.

**Decide what to share first.** The tunnel puts a sign-in page on the public internet. Anyone with an unused pairing link can sign in as you. [ngrok terminates HTTPS](https://ngrok.com/docs/gateway/endpoints/http) and can see traffic through the tunnel, including sign-in credentials, posts, attachments and voice. Local inspection is off in the command below. Its [cloud inspector](https://ngrok.com/docs/obs/traffic-inspection/http-requests) still records metadata including paths, which may contain project or post IDs. Leave Full Capture and log exports off. Use a dedicated domain and a trusted account. Try synthetic work first.

### Set up once

1. Install ngrok and sign in to its dashboard. Follow the [setup steps](https://ngrok.com/docs/start) to add your own authtoken on this computer. Keep the token out of chat, projects and screenshots.
2. Find your assigned [dev domain](https://ngrok.com/docs/gateway/domains) in **Domains**. Use that exact hostname with `https://`. It normally stays the same across restarts on the [free plan](https://ngrok.com/docs/pricing-limits/free-plan-limits). Reserve it for this Feed. A different app on the same hostname can receive your browser cookies.
3. If humanctl is already running, press Ctrl+C in its terminal. Keep the same user account and home directory. For a folder install, run the commands in that folder and replace `humanctl` with `npx --no-install humanctl`.

### Start the Feed and tunnel

**First terminal.** Replace `your-domain.example` with the assigned hostname. Include only the HTTPS origin. Open the private laptop link and leave the server running.

```sh
humanctl start --port 4747 --site https://your-domain.example
```

**Second terminal.** Only after the server starts successfully, point ngrok at its loopback port. If 4747 was busy, choose a free port and change both commands. Avoid Host rewrites.

```sh
ngrok http http://127.0.0.1:4747 --inspect=false
```

Check that the HTTPS forwarding address matches `--site` exactly. If it differs, stop ngrok and check your account and assigned domain. Keep both terminals running when the addresses match.

### Scan the code

1. On the phone, open the plain HTTPS address in your usual browser first. If you see the [ngrok warning](https://ngrok.com/docs/faq/browser-warning), check the domain and choose **Visit**. Expect a page asking you to run `open --phone`. You should see no work before the first pairing.
2. In a third terminal on the computer, run

```sh
humanctl open --phone
```

3. Scan the private QR on the phone and use that same browser. If the camera opens a different browser or the warning appears again, open the plain address there first, then run `humanctl open --phone` again and scan the new code. Never paste a link into chat or an online QR tool.
4. Run `humanctl demo agenda` in the third terminal. On the phone, select **Add condition**, enter **16 minutes for questions**, then tap **Pair up**. The laptop and phone should both show the result. Open **agenda** and check for pair work and questions from minute 29 to minute 45.

### Stop, restart or remove access

- Each link works once within ten minutes. Making a new phone link replaces an unused phone link. The laptop has its own link. Pairing a different browser replaces the previous pairing. A Home Screen app may use a separate cookie store.
- Stop ngrok with Ctrl+C before stopping humanctl. This keeps a future app on that port out of the tunnel. To resume, repeat the two start commands with the same address. The paired browser stays signed in for up to 30 days. If the warning returns, visit the plain address again.
- Run `humanctl unpair` on the computer to revoke the phone and any pending code. Use this before changing domains or repurposing a tunnel. Clear site data on the device when possible. Revocation cannot erase copies already on the device. Starting with a different `--site` retires the previous pairing. Scan a fresh code even if you switch back. A laptop-only restart leaves the pairing dormant.

## Use an existing HTTPS proxy

Use a dedicated hostname, a certificate the phone trusts and a route to the server computer. A private network works. Keep the entire hostname for humanctl.

1. Keep the proxy route disabled until humanctl owns the port. Stop the original humanctl server with Ctrl+C. Use the same home directory to keep your Feed. Replace the example address with your own.

```sh
humanctl start --port 4747 --site https://feed.example.org
```

2. Open the laptop link and confirm you see your Feed. Only then route the entire HTTPS origin to `http://127.0.0.1:4747` on the server computer. Preserve the original Host including any nonstandard port. Set `X-Forwarded-Proto` to `https` yourself, replacing the incoming value. Turn off caching and response buffering. Keep long-lived connections open.
3. In another terminal run `humanctl open --phone`. [Scan the code](#scan-the-code) using your own address. Skip ngrok entirely. Disable the route before stopping humanctl so another program cannot take its place.

### Already on a private network?

If your private network offers an HTTPS proxy for a service on this machine, use it to serve `http://127.0.0.1:4747` to your own devices. Choose a dedicated private hostname. Keep public access off. Use the exact origin it gives you as `--site`, including any nonstandard port. Check the forwarded headers above. On the phone, connect to the same private network before scanning. A private IP by itself doesn't provide HTTPS.

For instance, if both devices are already on a private Tailscale network, you can use [Tailscale Serve](https://tailscale.com/docs/reference/tailscale-cli/serve). Only use a dedicated machine name and a free HTTPS port on a machine where you control who can connect. Check `tailscale serve status` first. HTTPS certificates record the machine and network DNS names in [public certificate logs](https://tailscale.com/docs/how-to/set-up-https-certificates). Check the names before enabling HTTPS.

1. Find this computer's [full MagicDNS name](https://tailscale.com/docs/features/magicdns) under Machines in the admin console. Stop the original humanctl server. Start it as above, replacing `feed.example.org` with that full hostname in `--site`. Confirm you see the Feed on the laptop.
2. In a separate terminal run `tailscale serve --https=443 http://127.0.0.1:4747`. Keep this terminal open. Confirm the HTTPS origin matches `--site` and access is limited to your private network. Keep Funnel off. If the origin differs, stop Serve first and correct `--site`. Run `humanctl open --phone` in a third terminal and scan the code.
3. When finished, run `humanctl unpair` if you want to revoke the phone. Stop Serve with Ctrl+C before stopping humanctl. Confirm the route is gone with `tailscale serve status`.

### Example proxy

These are the relevant directives inside an existing nginx HTTPS server block on the same computer. Configure TLS and restrict access to your network separately. Keep access logs off for this location, including link codes, cookies and headers.

```nginx
location / {
    proxy_pass http://127.0.0.1:4747;
    proxy_http_version 1.1;
    proxy_set_header Host $http_host;
    proxy_set_header X-Forwarded-Proto https;
    proxy_set_header Connection "";
    proxy_buffering off;
    proxy_cache off;
    proxy_read_timeout 1h;
    client_max_body_size 16m;
    access_log off;
}
```

Visit the HTTPS address in a fresh private tab. Before pairing, you should see sign-in instructions and no work. A 421 response means the origin or proxy headers don't match. A certificate warning means the connection isn't ready. Fix the certificate before pairing. Do not forward the bare HTTP port or allow another site to serve scripts at this address.

## Use your own sign-in proxy

For a server with an identity provider, start a **separate data folder**. This route uses the proxy for browser authentication. The pairing command above only belongs to `humanctl start`.

```sh
humanctl-server init --data ./feed-data --owner-email robin@example.org --owner-name Robin
humanctl-server serve --data ./feed-data --port 4747 \
  --allow-host feed.example.org --canonical-host feed.example.org
```

Replace the name, email and hostname. Before `serve` set `HUMANCTL_PROXY_SECRET` on the server and in your proxy's private settings to the same random secret of at least 32 characters. Keep it out of source control and command lines. Keep the server on loopback. The proxy must authenticate the person first, strip incoming identity and secret headers, then set the following headers itself.

| Header | Value |
| --- | --- |
| `X-Humanctl-Email` | Verified owner email, matching the one passed to `init` |
| `X-Humanctl-Proxy-Secret` | Shared secret |
| `X-Humanctl-Name` | Optional verified display name |

Use a separate origin for each owner. The server checks the secret and the account. No proxy secret means no proxy sign-in. Protect the whole site, including streams and files. When a network or identity provider sits in front of this service, its operator can see traffic and may keep logs.

## Tokens

From a second machine, run `humanctl login --server https://feed.example.org --host studio` using your own HTTPS address. The command prints a link and a short code. On a signed-in browser, compare the code and machine name. Tap **Allow** only for a request you recognize. The CLI saves its token privately in `~/.humanctl/public/cli.json`. To keep multiple server configurations separate, set `HUMANCTL_CONFIG` to a different file for each hosted connection.

The pairing proxy above also handles machine requests. If your identity proxy redirects machines to a sign-in page, use a separate protected HTTPS route to the optional token listener (`--ingest-bind 127.0.0.1 --ingest-port 4748`). Forward the Authorization header unchanged. Set the main server's `--canonical-host` to the browser hostname so approval happens there. Keep the token listener private.

Review or revoke a token under **Settings** → **Machines**. Or use `humanctl-server token list` and `humanctl-server token revoke PREFIX` with the same `--data` folder as the server. Each token has scopes. The machine can post, read its own feedback or create boards as allowed. It cannot answer a question or vote for you through the agent API. Programs with your local system account can also reach your files and start browser sessions. Only run trusted code there.

## Voice

Voice replies and Board Talk send audio to your server and can leave saved recordings even when transcription is off. Agents with access can retrieve them. Send a choice or typed answer to settle a question. A voice reply goes to the thread.

For transcription, the server runs the program you set in `HUMANCTL_TRANSCRIBE` with a path to a temporary audio file. A voice reply expects text on stdout. The board talk track uses `HUMANCTL_TRANSCRIBE_FORMAT=segments` and expects JSON segments with `start`, `end` and `text`. Set `HUMANCTL_FFMPEG` to a local ffmpeg path for waveforms. Review how your tools handle audio before enabling them.

## Backups

```sh
humanctl-server backup --data ./feed-data --out ./snapshot
humanctl-server restore --from ./snapshot --data ./restored
```

Use a new output directory. Restore into an empty folder. Keep backups private like the original. For `humanctl start` omit `--data` on backup. To move that entire local installation, stop the server, unpair the phone first and preserve the whole `~/.humanctl/public` folder privately, including `local.json`. A database-only backup lacks the local identity and CLI settings. Never send your data folder, snapshot or private settings with a release.
