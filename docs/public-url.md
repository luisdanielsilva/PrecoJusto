# Going public at singleuseapps.com/precojusto (step 069)

The app only uses relative paths, so it runs unchanged under `/precojusto/` (checked automatically, see
`test/subpath.test.js`). The nginx snippet is in `deploy/nginx/precojusto.conf`.

**Before switching it on** (owner):
1. Decide #67 (what may be shown publicly).
2. #70–#76 merged: email accounts, login, rate limits, aliases, login on every write, matcher on the Claude API.
3. Install the snippet (needs sudo; commands at the top of the file), set `APP_URL=https://www.singleuseapps.com/precojusto/` in `.env`.
4. On both iPhones: let the Tailscale app send its queue (badge at 0), then add the new address to the home screen
   and remove the old one. The offline queue, push subscriptions and saved settings belong to an address, so they
   don't move over by themselves.

**Security note:** the snippet blanks `Tailscale-User-Login` and `X-Internal-Token`, so nobody on the internet can
pretend to be a tailnet user or call the internal endpoints. Internal endpoints also refuse any request carrying
`X-Forwarded-For`, which nginx always adds.
