# Static site deployment: complete guide

This guide takes you from nothing to a live website, step by step, using the atmez-deploy
platform. Follow it top to bottom. Every value you need says where it comes from.

**Audience:** a developer, tester or manager who wants to deploy a client's static site.
**Time:** about 30 minutes the first time (most of it is one-time setup).

---

## Contents

1. What this does
2. What has been proven
3. Choose your path (SSH or FTP)
4. Checklist: everything you need
5. Part A: one-time platform setup
6. Part B: prepare the hosting
7. Part C: prepare the client repo
8. Part D: onboard the site (the button)
9. Part E: watch the first deploy and confirm the site is live
10. Part F: day to day (updates, rollback, changes)
11. How it works
12. Troubleshooting
13. Known limits
14. Cleanup and security
15. What to send to the developer

---

## 1. What this does

A client has a GitHub repo containing a static site: plain HTML, or a built site such as React,
Vue, Hugo or Jekyll. The platform:

1. Adds two small files to the client repo (`deploy.project.yaml` and `.github/workflows/deploy.yml`).
2. Makes sure the client repo holds the credential needed to upload (an SSH key or an FTP password).
3. From then on, every push to the client repo's `main` branch builds the site and publishes it to
   the hosting account. No manual uploads.

The client repo contains no deployment logic. It calls a shared workflow in the platform repo.

```
Client repo (site code + 2 small files)
      | on every push to main
      v
Shared workflow in atmez-deploy/deployment-platform
      checkout -> build (auto-detected) -> preflight gate -> upload (SSH rsync, or FTPS)
      v
Hosting account -> live site
```

---

## 2. What has been proven

Read this so you know what to trust and what to watch closely.

| Capability | Status |
| --- | --- |
| Built site (React/Vue/Hugo/etc.) to Hostinger over SSH | **Proven live**, including auto-deploy on push |
| Onboarding button (check-only and real run) | **Proven live** |
| Plain HTML site with no build step | Logic and unit tests pass and the command was run locally. **Not yet run live.** |
| FTP (FTPS) upload | Unit tests pass. **Not yet run against a real FTP server.** |
| Skipping the shared key (client brings their own) | Prerequisite logic tested against a simulated GitHub. Not yet run live. |
| cPanel hosting | In the engine only, **not connected to the button**. Not supported yet. |
| Backend / Docker on a VPS | Separate (`docs/backend-lifecycle.md`). Not run on a real server. |

Treat the first run of anything marked "not yet run live" as a test, and report failures.

---

## 3. Choose your path (SSH or FTP)

The platform uploads in one of two ways. Pick based on the hosting plan.

| | SSH (recommended) | FTP (for hosting without SSH) |
| --- | --- | --- |
| Works on | Hostinger Premium and higher, most VPS and many other hosts | Plans with no SSH, for example Hostinger Single and WP-Single |
| Credential | An SSH key pair | An FTP account password |
| Upload tool | rsync over SSH | lftp over explicit TLS (FTPS) |
| After upload | Checks that `index.html` arrived | No check |
| Maturity | Proven live | Not yet proven live |

**How to tell:** in hPanel, open **Advanced > SSH Access**. If the page lets you enable SSH, use SSH.
If SSH is not available on the plan, use FTP.

Everywhere below, steps marked **[SSH]** or **[FTP]** apply to that path only. Unmarked steps apply to both.

---

## 4. Checklist: everything you need

Tick these off before you start. Details for each are in the parts that follow.

**Platform (set up once, reused for every client)**
- [ ] Access to `github.com/atmez-deploy/deployment-platform` (you can open its Actions tab and edit its secrets)
- [ ] `ONBOARD_TOKEN` secret on the platform repo (Part A1)
- [ ] **[SSH]** `CLIENT_DEPLOY_SSH_KEY` secret on the platform repo (Part A2)

**Hosting (per hosting account)**
- [ ] A hosting plan, and the website/domain added to it (Part B1)
- [ ] **[SSH]** SSH enabled, public key added; host, username and port noted (Part B2)
- [ ] **[FTP]** An FTP account created; host, username, password and folder noted (Part B3)
- [ ] The webroot (site folder) worked out (Part B4)
- [ ] For a real domain: DNS pointing at the hosting (Part B5)

**Client repo (per client)**
- [ ] The repo name as `owner/name`
- [ ] Write access for the account that owns `ONBOARD_TOKEN`, **and the invitation accepted** (Part C1)
- [ ] The site's `index.html` is in the repo, at the root or in `public/` (or the site has a build step) (Part C2)
- [ ] **[FTP]** `FTP_PASSWORD` secret added to the client repo (Part C3)
- [ ] **[SSH, own key only]** `DEPLOY_SSH_KEY` secret added to the client repo (Part C3)

**Decisions**
- [ ] Is it a single-page app (React/Vue router) where deep links must work? Then tick `spa` in Part D.
- [ ] Is the target a throwaway site? The deploy deletes everything else in the webroot (see Known limits).

---

## 5. Part A: one-time platform setup

Do this once. Set the secrets on the **platform repo**: `deployment-platform` > **Settings** >
**Secrets and variables** > **Actions** > **New repository secret**.

### A1. `ONBOARD_TOKEN`: permission to set up client repos

What it is: a GitHub key that lets the onboarding button add two files (and a secret) to a client repo.

1. GitHub > your profile picture (top right) > **Settings**.
2. Left menu, at the very bottom > **Developer settings**.
3. **Personal access tokens** > **Tokens (classic)** > **Generate new token (classic)**.
4. Name it (for example `atmez-onboard`) and choose an expiry (for example 90 days).
5. Tick the scopes **repo** (the whole section) and **workflow**.
6. Click **Generate token** and copy it now. It starts with `ghp_` and is shown once.
7. Paste it as the secret value, with the name `ONBOARD_TOKEN`.

The account that created the token is the account clients must invite as a collaborator (Part C1).

### A2. **[SSH]** `CLIENT_DEPLOY_SSH_KEY`: the key that uploads files

What it is: the private half of an SSH key pair. The public half sits on the hosting account.
Think of the public half as a lock on the hosting and the private half as the only key that opens it.

1. Create a key pair in PowerShell:
   ```powershell
   ssh-keygen -t ed25519 -C "atmez-deploy" -f atmez_deploy_key
   ```
   Press Enter twice for no passphrase. This creates two files:
   - `atmez_deploy_key` (private: this becomes the secret)
   - `atmez_deploy_key.pub` (public: this goes on the hosting, Part B2)
2. Copy the private key to the clipboard:
   ```powershell
   Get-Content .\atmez_deploy_key -Raw | Set-Clipboard
   ```
3. Paste it as the secret value, with the name `CLIENT_DEPLOY_SSH_KEY`. Include the
   `-----BEGIN ...` and `-----END ...` lines.

One shared key means every client using it must be on the same hosting account. For clients on
separate hosting accounts, see "own key" in Part C3 and the `install_key` option in Part D.

> Never paste a token, key or password into chat, email or a ticket. Treat them as passwords.

---

## 6. Part B: prepare the hosting

Menu names below are Hostinger hPanel's. They can vary slightly by plan.

### B1. Add the website to the hosting

In hPanel, add the site: **Websites > Add website** (or **Domains**) and follow the prompts. For
testing you can use the temporary `*.hostingersite.com` address Hostinger gives you. Note the
**domain** exactly as shown.

### B2. **[SSH]** Enable SSH and add the public key

1. hPanel > **Advanced > SSH Access**. Enable SSH if it is off.
2. Note the three connection values shown on that page:
   - **IP / Host** (for example `145.223.17.98`)
   - **Username** (for example `u443001285`)
   - **Port** (for example `65002`)
3. On the same page, add an SSH key and paste the contents of `atmez_deploy_key.pub`
   (the public file from A2). Give it a name such as `atmez-deploy`.

If the hosting already has this platform's public key from an earlier client, skip step 3.

### B3. **[FTP]** Create an FTP account

1. hPanel > **Files > FTP Accounts** > create an account.
2. Set the account's **folder** to the site's folder.
3. Choose a strong password and **save it now**. hPanel does not show it again (you can reset it
   on the same page).
4. Note the **FTP host** (shown beside the account, for example `ftp.yourdomain.com` or an IP)
   and the **username**.

### B4. Work out the webroot (the folder the site is served from)

The webroot is the exact folder on the server the website is served from.

- **[SSH]** Usually `domains/<your-domain>/public_html` for an added domain, or `public_html` for the
  main domain. To confirm: hPanel > **Files > File Manager** and open the folder that holds (or will
  hold) the site. If it matches the usual pattern, you can leave `webroot` blank in Part D.
- **[FTP]** The path **as the FTP account sees it**. If the account's folder is the parent of
  `public_html`, use `public_html`. If the account's folder is the site folder itself, use `.`.
  There is no default for FTP. The tool refuses to guess.

### B5. Point the domain at the hosting (real domains only)

A temporary `*.hostingersite.com` address works with no DNS changes. For the client's own domain,
the domain must point at the hosting, either by changing the domain's nameservers to the ones
Hostinger gives you, or by adding an A record that points to the hosting's IP. Do this where the
domain is registered. DNS changes can take from minutes to a few hours.

For HTTPS, check hPanel > **Security > SSL**. Hostinger normally issues a free certificate once the
domain points at the hosting. The platform does not manage certificates.

---

## 7. Part C: prepare the client repo

### C1. Give the platform write access

1. In the client repo on GitHub: **Settings > Collaborators** (for an organization repo, **Collaborators
   and teams > Add people**).
2. Invite the GitHub account that created `ONBOARD_TOKEN` (Part A1) with **Write** access.
3. **The invitation must be accepted.** Log in as that account and accept it (GitHub emails the
   invitation; it is also at `github.com/<owner>/<repo>/invitations`). Until it is accepted, the
   onboarding check says it cannot access the repo.
4. If the repo belongs to an organization that uses SAML single sign-on, authorize the token for that
   organization (GitHub > Settings > Developer settings > the token > **Configure SSO**).

If the client will not grant Write access, tick `via_pr` in Part D. The tool opens a Pull Request
instead and the client merges it. That needs less access, but the token still needs read access.

### C2. Make sure the repo contains a publishable site

You do not tell the platform how to build. It works it out (section 11), but it needs something to publish:

- **Built site:** a `package.json` with a `build` script, or a Hugo or Jekyll project. It is built
  automatically.
- **Plain HTML, no build:** put `index.html` at the **repo root** (whole repo is published) or inside
  one of `public/`, `dist/`, `build/`, `out/`, `_site/`, `www/`, `site/`, `docs/`.

If the repo has neither, the deploy stops with a clear message instead of publishing nothing.

### C3. Add a secret to the client repo by hand (when needed)

The button installs the SSH key for you. You only do this step in two cases:
- **[FTP]** always: the FTP password. The platform never handles FTP passwords.
- **[SSH]** only if the client uses their **own** key (a separate hosting account).

Steps (in the **client** repo):
1. **Settings** (top menu) > **Secrets and variables** > **Actions** > **New repository secret**.
2. **Name:** `FTP_PASSWORD` for FTP, or `DEPLOY_SSH_KEY` for an own SSH key. Exact spelling, case sensitive.
3. **Secret:** the FTP password, or the full private key including the `-----BEGIN` and `-----END` lines.
4. Click **Add secret**.

Use a **repository** secret, not an environment or organization secret.

---

## 8. Part D: onboard the site (the button)

1. Open `github.com/atmez-deploy/deployment-platform` > **Actions**.
2. Left sidebar > **Onboard client site** > **Run workflow**.
3. Fill the form using the table below.
4. **Run it first with `check_only` ticked.** It verifies access, inputs and the credential and
   changes nothing. Open the run and read the log.
5. When it says `prerequisites OK`, run it again with `check_only` **unticked**.

### The form

| Field | **[SSH]** | **[FTP]** |
| --- | --- | --- |
| repo | `owner/name` of the client repo | same |
| domain | The site's domain | same |
| webroot | Blank for `domains/<domain>/public_html`, or the exact folder (B4) | **Required.** As the FTP account sees it (B4) |
| host | SSH IP from B2 | FTP host from B3 |
| username | SSH username from B2 | FTP username from B3 |
| port | SSH port from B2 (blank = 22) | Blank (= 21) |
| auth | `ssh_key` | `ftps` |
| build_command | **Leave blank** (auto-detected) | same |
| output_dir | **Leave blank** (auto-detected) | same |
| spa | Tick only for React/Vue router apps | same |
| install_key | Ticked to install the shared key. **Unticked** if the client added their own `DEPLOY_SSH_KEY` (C3). | not used |
| via_pr | Tick to open a Pull Request instead of writing to `main` | same |
| trigger_first_deploy | Leave ticked | same |
| check_only | Tick for the first run | same |

### What a healthy check-only run prints

```
OK   repo reachable (default branch: main)
OK   can write files (Write access confirmed)
OK   domain: ...
OK   DEPLOY_SSH_KEY will be installed on the repo      (or: FTP_PASSWORD is already set on the repo)
prerequisites OK.
```

### What the real run does

- Writes `deploy.project.yaml` into the client repo.
- Writes `.github/workflows/deploy.yml` into the client repo.
- **[SSH]** installs `DEPLOY_SSH_KEY` (unless `install_key` is unticked).
- Triggers the first deploy.

You may see two deploy runs in the client repo (one from the commit, one from the trigger). They
are serialized, so they never upload at the same time. The second is the same deploy.

---

## 9. Part E: watch the first deploy and confirm the site is live

1. Open the **client repo** > **Actions** > the newest **Deploy** run.
2. All steps should turn green, in this order:
   1. Checkout site repo
   2. Checkout deployment platform
   3. Install engine deps
   4. Install lftp (always runs; only installs for FTP sites)
   5. Build (the log says what build command was detected, or "no build")
   6. Preflight gate (config, inputs and credential check)
   7. Deploy (upload)
3. Open the site's domain in a browser and press **Ctrl + F5** (hard refresh to skip cache).
   You should see the client's site.
4. **Prove auto-deploy:** edit a visible piece of text in the client repo, commit to `main`, watch a
   new Deploy run start by itself, then hard refresh the site and see the change.

If the run is green but the page shows old content, hard refresh again and wait a minute for the
host's cache. If a step is red, go to section 12.

---

## 10. Part F: day to day

| I want to... | Do this |
| --- | --- |
| Publish a change | Commit to `main` in the client repo. It deploys automatically. |
| Redeploy without a change | Client repo > Actions > **Deploy** > **Run workflow** |
| Roll back | Revert the bad commit in the client repo. The revert deploys. (Shared hosting has no instant switch-back.) |
| Change the domain, webroot, host or auth | Edit `deploy.project.yaml` in the client repo, or re-run the onboarding button |
| Rotate the SSH key | Generate a new pair, replace the public key in hPanel, update `CLIENT_DEPLOY_SSH_KEY` and the client repo's `DEPLOY_SSH_KEY` |
| Change the FTP password | Reset it in hPanel, then update the client repo's `FTP_PASSWORD` secret |
| Stop auto-deploys | Disable the workflow: client repo > Actions > **Deploy** > **...** > Disable workflow |

---

## 11. How it works

### How the build is chosen

If the config has no build command, the platform inspects the repo:

| Repo contains | Build command used |
| --- | --- |
| `package.json` with a `build` script | `npm ci && npm run build` (or `pnpm` / `yarn` if that lockfile exists; `npm install` if there is no lockfile) |
| Hugo config (`hugo.toml`, or `config.toml` plus `content/`) | `hugo --minify` |
| `_config.yml` plus `Gemfile` (Jekyll) | `bundle install && bundle exec jekyll build` |
| `package.json` without a build script | no build |
| `index.html`, no tooling | no build |
| Anything else | no build (the platform never invents a build) |

### How the output folder is chosen

1. If the config sets `build.output_dir`, that is used.
2. If a build ran, the platform finds the folder it created or changed (`dist`, `build`, `out`,
   `public`, `_site`, and so on). If it cannot decide, it stops and asks you to set `output_dir`.
3. If **no build** ran, it publishes the site files: `index.html` at the repo root (the repo is
   copied to a staging folder **without** `.git`, `.github`, `node_modules`, `package.json`,
   `deploy.project.yaml`, README, LICENSE and similar), or the first of `public`, `dist`, `build`,
   `out`, `_site`, `www`, `site`, `docs` that contains an `index.html`.

### Safety checks before anything is uploaded

- The output folder must exist, must not be empty and must contain `index.html`. Otherwise the run
  stops, because the upload deletes whatever is not in the folder and would wipe the live site.
- The **Preflight gate** checks that the environment exists, a build folder was provided, the
  credential is set, and the webroot, host and username resolve. If anything fails, the Deploy step
  is skipped and the live site is untouched.
- Deploys for the same site are serialized, so two pushes in a row never upload at once.

### How secrets are handled

The SSH key or FTP password is read from the client repo's secrets when the deploy runs. It is never
written into the config, the logs or the command shown in dry runs. The FTP password is handed to
the upload tool as its own argument rather than inside a script, so special characters in it are not
mangled by a shell. (Not yet confirmed against a real FTP server.)

---

## 12. Troubleshooting

### Onboarding run

| Symptom | Cause and fix |
| --- | --- |
| "ONBOARD_TOKEN secret is not set" | Add it on the platform repo (A1). |
| "cannot access owner/name" | Wrong repo name, or the token's account is not a collaborator, or **the invitation was not accepted** (C1). |
| "READ-only access" | The collaborator has Read, not Write. Raise it to Write, or tick `via_pr`. |
| "DEPLOY_SSH_KEY is not set on owner/name and none was supplied" | You unticked `install_key` but the client repo has no `DEPLOY_SSH_KEY`. Add it (C3) or tick `install_key`. If `CLIENT_DEPLOY_SSH_KEY` is empty on the platform repo, add it (A2). |
| "FTP_PASSWORD is not set on owner/name" | Add the `FTP_PASSWORD` secret to the client repo (C3), then re-run. |
| "FTP needs --webroot" | Enter the webroot as the FTP account sees it (B4). |
| "FTP needs --host" / "--username" | Fill host and username from B3. |
| "WARN could not check whether ... is already set" | The token cannot read repo secrets, so the check was skipped. The run continues; confirm the secret exists. |

### Deploy run (client repo)

| Symptom | Cause and fix |
| --- | --- |
| "Checkout deployment platform" fails | The engine repo is private and the client repo has no `PLATFORM_TOKEN`. Make the engine repo public, or add that secret. |
| Build step fails | The detected build command does not suit the repo. Re-run onboarding with an explicit `build_command`. |
| "no build ran and no index.html was found" | A no-build site needs `index.html` at the repo root or in `public/`, `dist/`, `docs/` etc. (C2). |
| "could not auto-detect the build output folder" | A build ran but the output folder is ambiguous. Set `output_dir`. |
| "output folder ... is missing or empty" / "has no index.html" | The platform refused to publish because the upload would wipe the live site. Fix the build or the folder. |
| Preflight gate fails on a secret | The credential is missing in the client repo. Name must match exactly (C3). |
| **[SSH]** Deploy fails right after a green preflight | SSH rejected the connection. Check host, username, port, and that the matching public key is added in hPanel (B2). |
| **[FTP]** login failed | Wrong FTP username or password, or the account's folder does not contain the webroot you entered. Reset the password in hPanel, update the secret, re-run. |
| **[FTP]** certificate error | The FTP host's certificate does not match the host name entered. Use the host name hPanel shows for that account. If it persists, report it. Certificate checking is deliberately left on. |
| **[FTP]** `lftp: command not found` | The "Install lftp" step did not install it. Confirm `auth: ftps` is in `deploy.project.yaml`. |

### After a green run

| Symptom | Cause and fix |
| --- | --- |
| Site shows old content | Hard refresh (Ctrl + F5), or wait a minute for the host's cache. |
| Site not reachable at all | DNS not pointing at the hosting yet (B5), or the domain was not added to the hosting (B1). |
| No padlock / HTTPS warning | SSL not issued yet. Check hPanel > Security > SSL (B5). |
| Deep links (`/about`) return 404 on a React/Vue app | Re-run onboarding with `spa` ticked so an `.htaccess` is published. |
| Hostinger's default page is gone | Expected. The deploy deletes everything in the webroot that is not in the site. |

---

## 13. Known limits

1. **The deploy deletes everything else in the webroot.** The upload mirrors with delete, so
   Hostinger's placeholder `default.php` and any other file not in the site are removed. Test on a
   throwaway site, never on a live site you want to keep.
2. **FTP is not yet proven live** (section 2). SSH is.
3. **Plain HTML publishing is not yet proven live** (section 2).
4. **No instant rollback on shared hosting.** Revert the commit to roll back.
5. **No post-upload check for FTP.** SSH confirms `index.html` arrived; FTP does not.
6. **The engine repo is currently public** so client repos can pull the shared workflow with no
   token. If it is made private, each client repo needs a `PLATFORM_TOKEN` secret (a token that can
   read the engine repo). The workflow already supports this.
7. **Only SSH and FTPS hosting are connected.** cPanel auto-provisioning exists in the engine but
   is not wired to the button and has not been tested live.
8. **Backend / Docker deployment** is a separate flow and has not been run on a real server.

---

## 14. Cleanup and security

- Never share the token, private key or FTP password in chat, email or tickets. Use a password manager.
- When testing is finished: revoke `ONBOARD_TOKEN` (GitHub > Settings > Developer settings > Tokens),
  remove the public key in hPanel (Advanced > SSH Access), delete the FTP account (Files > FTP
  Accounts) and delete test repos.
- Prefer a short token expiry. For many clients, a GitHub App is a better long-term replacement for a
  personal token.
- Remove the platform's collaborator access from a client repo once it is onboarded, if the client
  prefers. The client repo keeps deploying without it.

---

## 15. What to send to the developer

Send **this one file**. Everything needed is in it.

Also give the developer, through separate channels:
- Access to the `deployment-platform` repo.
- The name of the client repo to test (`owner/name`) and write access to it.
- The hosting details from Part B (host, username, port, webroot, domain; FTP host and folder if using FTP).
- Any tokens, keys and passwords **through a password manager, never with this file**.

For deeper reference, the repo also has:

| File | Purpose |
| --- | --- |
| `docs/where-to-get-everything.md` | Plain-language guide to every secret and form field |
| `docs/manager-onboarding-guide.md` | Operator view: what to ask a client for |
| `docs/how-it-works.md` | Architecture overview |
| `docs/platform-matrix.md` | Which hosting platforms are supported |
