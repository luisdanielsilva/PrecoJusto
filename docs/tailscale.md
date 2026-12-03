# Tailscale setup (Part 1)

In Part 1 Preços is reachable only over Tailscale, at
`https://websitehost.<tailnet>.ts.net`. Safari needs HTTPS for the camera
and GPS, and Tailscale provides the certificate.

## Once, in the Tailscale admin console (owner)

1. <https://login.tailscale.com/admin/dns>: **MagicDNS** on, and **HTTPS Certificates** → *Enable HTTPS*.
2. If Tailscale asks to enable **Serve** for the tailnet, accept.

## Once, on the server (needs sudo)

```
sudo tailscale set --operator=deploy        # lets the deploy user run `tailscale serve`
tailscale serve --bg --https=443 http://127.0.0.1:3210
tailscale serve status                      # should show https://websitehost.<tailnet>.ts.net → 127.0.0.1:3210
```

The serve setting survives reboots. The app itself listens on 127.0.0.1 only.

## Second iPhone

Two ways to give the second person access. Write down which one was used,
because step 009 (who is who) depends on it:

- **Invite to the tailnet** (admin console → Users → Invite): she gets her own
  Tailscale login, visible to the app as the `Tailscale-User-Login` header.
- **Share only this machine** (Machines → websitehost → Share): she keeps
  her own tailnet and sees only this server.

On her iPhone: install Tailscale from the App Store, sign in, turn it on.

## Check

- Both iPhones open the address and see "Preços — olá" with the server time.
- With Tailscale turned off on the phone, the page doesn't load.
