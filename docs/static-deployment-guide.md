# Static site deployment: complete guide (for testing)

This guide walks you through deploying a static website with the atmez-deploy platform, from
zero to a live URL. It is self-contained: follow it top to bottom.

**Audience:** a developer or tester who wants to verify static deployment end to end.
**Time:** about 20 minutes for the first run.

---

## 1. What this does

A client has a GitHub repo containing a static site (plain HTML, or a built site such as
React, Vue, Hugo or Jekyll). The platform:

1. Adds two small files to the client repo (`deploy.project.yaml` and `.github/workflows/deploy.yml`).
2. Stores the deploy key in the client repo as a secret.
3. From then on, every push to the client repo's `main` branch builds the site and publishes it
   to the hosting account over SSH (rsync). No manual uploads.

The client repo holds no deployment logic. It calls a shared workflow in the platform repo.

```
Client repo (code + 2 small files)
      | on every push
      v
Shared workflow in atmez-deploy/deployment-platform
      checkout -> build (auto-detected) -> preflight gate -> deploy (rsync over SSH)
      v
Hostinger shared hosting -> live site
```

---

## 2. What you need before starting

### 2.1 Accounts and access

| Need | Detail |
| --- | --- |
| GitHub access to the platform repo | `github.com/atmez-deploy/deployment-platform` (you must be able to open its Actions tab and edit its secrets) |
| A client repo to deploy | Any repo with a static site. You need **Write access** to it, or the client agrees to merge a Pull Request. |
| A hosting account with SSH | Hostinger Premium or higher (Single and WP-Single plans have no SSH). |

### 2.2 Hosting details (Hostinger hPanel)

| Value | Where to find it |
| --- | --- |
| Host (IP) | hPanel > Advanced > SSH Access |
| Username | hPanel > Advanced > SSH Access |
| Port | hPanel > Advanced > SSH Access |
| Webroot (site folder) | hPanel > Files > File Manager. Usually `domains/<your-domain>/public_html` |
| Domain | The address the site should load at (a temporary `*.hostingersite.com` address works for testing) |

### 2.3 The two platform secrets (set once, reused for every client)

Set these on `deployment-platform` > Settings > Secrets and variables > Actions > New repository secret.

**`ONBOARD_TOKEN`**: lets the onboarding button write into client repos.
1. GitHub > profile picture > Settings > Developer settings.
2. Personal access tokens > Tokens (classic) > Generate new token (classic).
3. Name it (for example `atmez-onboard`), set an expiry.
4. Tick scopes **repo** and **workflow**.
5. Generate, then copy the token (starts with `ghp_`). It is shown once.
6. The token's account must have access to the client repo (collaborator with Write).

**`CLIENT_DEPLOY_SSH_KEY`**: the private half of the SSH key pair used to upload files.
1. Create a key pair in PowerShell:
   ```powershell
   ssh-keygen -t ed25519 -C "atmez-deploy" -f atmez_deploy_key
   ```
   Press Enter twice for no passphrase. This creates `atmez_deploy_key` (private) and
   `atmez_deploy_key.pub` (public).
2. Add the **public** key to the hosting: hPanel > Advanced > SSH Access > add SSH key.
3. Copy the **private** key to the clipboard and paste it as the secret value:
   ```powershell
   Get-Content .\atmez_deploy_key -Raw | Set-Clipboard
   ```
   Include the `-----BEGIN ...` and `-----END ...` lines.

> Never paste either value into chat, email or a ticket. Treat them as passwords.

### 2.4 Adding a secret to a client repo by hand

The onboarding button installs `DEPLOY_SSH_KEY` in the client repo for you. You only need to do
this by hand if you skip the button or the secret goes missing.

1. Open the client repo on GitHub > **Settings** (top menu).
2. Left sidebar > **Secrets and variables** > **Actions**.
3. Click **New repository secret**.
4. **Name:** `DEPLOY_SSH_KEY` for SSH sites, or `FTP_PASSWORD` for FTP sites (exact spelling, case sensitive).
5. **Secret:** for SSH, paste the full private key including the `-----BEGIN` and `-----END` lines. For FTP, paste the FTP account password.
6. Click **Add secret**.

Use a **repository** secret on that repo, not an environment or organization secret.

### 2.5 FTP instead of SSH (hosting without SSH)

Use this when the hosting plan has no SSH (for example Hostinger Single and WP-Single).

> **Status:** FTP is built into the button and the shared workflow, and its command generation
> is unit tested. It has **not yet been run against a real FTP server**, so treat your first FTP
> run as a test and report any failure.

**What you need and where to get it**

| Value | Where to get it |
| --- | --- |
| FTP host | hPanel > Files > FTP Accounts (shown beside each account) |
| FTP username | Same page. Create an account with **Create FTP account** and set its folder to the site's folder. |
| FTP password | Chosen when you create the account. hPanel does not show it again; reset it on the same page if lost. |
| webroot | The folder path **as the FTP account sees it**. Use `public_html` if the account's folder is the parent of `public_html`, or `.` if the account's folder is the site folder itself. There is no default for FTP; the tool refuses to guess. |

**Steps**

1. Create the FTP account in hPanel and note the host, username and password.
2. Add the password to the **client repo** as a secret named exactly `FTP_PASSWORD`, using the steps
   in 2.4. The platform never handles FTP passwords, and the onboarding form does not ask for one.
3. Run **Onboard client site** with `auth` = `ftps`, `host` = the FTP host, `username` = the FTP
   username, `port` blank (21), and `webroot` as above. Tick **check_only** first. The check
   refuses to continue if `FTP_PASSWORD` is not on the client repo.
4. Run it again with **check_only** unticked.

**How an FTP deploy differs:** the workflow installs `lftp`, connects over explicit TLS (FTPS),
and mirrors the build into the webroot, deleting files that are not in the build. The password is
read from the repo secret at run time and is never written to a file or log. There is no
post-upload verification step. Certificate checking is on; if the host presents a certificate that
does not match, the run fails and says so, rather than silently skipping the check.
---

## 3. Step-by-step: onboard and deploy a client site

### Step 1: Dry run (changes nothing)

1. Open `github.com/atmez-deploy/deployment-platform` > **Actions**.
2. In the left sidebar choose **Onboard client site**, then **Run workflow**.
3. Fill the form:

| Field | What to enter |
| --- | --- |
| repo | Client repo as `owner/name` |
| domain | The site's domain |
| webroot | SSH: leave blank for `domains/<domain>/public_html`, or enter the exact folder. FTP: required (see 2.5). |
| host | Hosting IP for SSH, or FTP server name for FTP (required) |
| username | Hosting username for SSH, or FTP account name for FTP (required) |
| port | SSH port, for example `65002` (blank means 22; for FTP blank means 21) |
| auth | `ssh_key` (default), or `ftps` for hosting without SSH (see 2.5) |
| build_command | **Leave blank.** The platform detects the build. |
| output_dir | **Leave blank** for built sites (see section 6 for plain HTML) |
| spa | Tick only for React/Vue router apps where deep links must work on refresh |
| via_pr | Tick to open a Pull Request instead of writing to `main` |
| trigger_first_deploy | Leave ticked |
| **check_only** | **Tick it for this first run** |

4. Run. Open the run and read the log. Expect: `repo reachable`, `can write files`, `prerequisites OK`.
   If it fails, see section 7.

### Step 2: Real onboarding

Run the same form again with **check_only unticked**. The run will:
- write `deploy.project.yaml` into the client repo,
- write `.github/workflows/deploy.yml` into the client repo,
- set the `DEPLOY_SSH_KEY` secret on the client repo,
- trigger the first deploy.

### Step 3: Watch the deploy

1. Open the **client repo** > Actions > the **Deploy** run.
2. Steps run in this order, and all should be green:
   1. Checkout site repo
   2. Checkout deployment platform
   3. Install engine deps
   4. Build (command auto-detected from the repo)
   5. Preflight gate (checks config, inputs and the secret)
   6. Deploy (rsync over SSH, then verifies `index.html` landed)

### Step 4: Confirm the site is live

Open the domain in a browser and press **Ctrl + F5** (hard refresh to skip cache).

### Step 5: Test auto-deploy

Edit any file in the client repo (for example change visible text), commit to `main`, and watch a
new Deploy run start by itself. Reload the site to see the change.

---

## 4. How the build is detected

The platform inspects the checked-out repo when no build command is configured:

| Repo contains | Build command used |
| --- | --- |
| `package.json` with a `build` script | `npm ci && npm run build` (or `pnpm` / `yarn` if that lockfile exists; `npm install` if there is no lockfile) |
| Hugo config (`hugo.toml`, or `config.toml` plus `content/`) | `hugo --minify` |
| `_config.yml` plus `Gemfile` (Jekyll) | `bundle install && bundle exec jekyll build` |
| `package.json` without a build script | no build |
| `index.html`, no tooling | no build |
| Anything else | no build (the platform never invents a build) |

The output folder is found by comparing top-level folders before and after the build
(`dist`, `build`, `out`, `public`, `_site`, and so on). If it cannot decide, the run fails with a
message asking you to set `output_dir`.

---

## 5. The safety gate

Before anything is uploaded, the **Preflight gate** step checks that:
- the environment exists in the config,
- the build output folder exists,
- the `DEPLOY_SSH_KEY` secret is set,
- the webroot, host and username resolve.

If any check fails, the Deploy step is skipped and the live site is left untouched.
Deploys for the same site are also serialized, so two pushes in quick succession never upload at
the same time.

---

## 6. Known limits (read before testing)

1. **Deploy mirrors the folder and deletes everything else in the webroot.** The upload uses
   `rsync --delete`. Hostinger's placeholder `default.php` and any other file in that folder that
   is not in the build output will be removed. Test against a throwaway site, not a live one.
2. **Plain HTML with no build step needs `output_dir`.** Output detection works by noticing what a
   build created, so with no build it finds nothing and the run stops with "could not
   auto-detect the build output folder". Put the site files in a subfolder (for example `public/`)
   and enter that as `output_dir`. This is a gap worth fixing; log it if you hit it.
3. **One shared deploy key.** The button installs the same `CLIENT_DEPLOY_SSH_KEY` into every client
   repo, so all clients must deploy to the same hosting account. Separate hosting accounts per
   client need a per-client key (not built yet).
4. **No atomic rollback on shared hosting.** Hostinger serves the folder directly. To roll back,
   revert the commit in the client repo and let it redeploy.
5. **The engine repo is currently public** so client repos can pull the shared workflow with no
   token. If it is made private, each client repo needs a `PLATFORM_TOKEN` secret (a token that can
   read the engine repo). The workflow already supports it.
6. **FTP has not been verified against a real server.** SSH deploys are proven end to end. FTP is
   built and unit tested but unproven; see 2.5.
7. **Other hosting types are not wired in.** cPanel auto-provisioning exists in the engine but is
   not connected to the button or the shared workflow, and it has the same unexpanded-password
   problem FTP had. Backend/VPS deployment is separate (`docs/backend-lifecycle.md`) and has not
   been run on a real server.

---

## 7. Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| Onboard run: "ONBOARD_TOKEN secret is not set" | Add the secret on the platform repo (section 2.3). |
| Onboard run: "cannot access owner/name" | Repo name is wrong, or the token's account has no access. Ask the client to add that account as a collaborator with Write, or tick `via_pr`. |
| Onboard run: "READ-only access" | Same as above; Write access is required. |
| Client Deploy: "Checkout deployment platform" fails | The engine repo is private and the client repo has no `PLATFORM_TOKEN`. Make the engine public or add the token. |
| Client Deploy: Build step fails | The detected build command does not suit the repo. Re-run onboarding with an explicit `build_command`. |
| Client Deploy: "could not auto-detect the build output folder" | Set `output_dir` (see limit 2). |
| Preflight gate fails on a secret | `DEPLOY_SSH_KEY` is missing in the client repo. Name must match exactly. |
| Deploy step fails right after a green preflight | SSH rejected the connection. Check host, username, port, and that the matching public key is added in hPanel. |
| Onboard run: "FTP_PASSWORD is not set on owner/name" | Add the `FTP_PASSWORD` secret to the client repo (2.4), then re-run. |
| Onboard run: "FTP needs --webroot" | Enter the webroot as the FTP account sees it (2.5). |
| FTP deploy: login failed | Wrong FTP username/password, or the account's folder does not contain the webroot you entered. Reset the password in hPanel, update the secret, re-run. |
| FTP deploy: certificate error | The FTP host's certificate does not match the host name entered. Use the host name shown in hPanel for that account. If it persists, report it so verification options can be reviewed. |
| FTP deploy: `lftp: command not found` | The "Install lftp" step did not run. Confirm `auth: ftps` is in `deploy.project.yaml`. |
| Site shows old content | Hard refresh (Ctrl + F5), or wait a minute for the host cache. |
| Deep links (`/about`) return 404 on a React/Vue app | Re-run onboarding with `spa` ticked so an `.htaccess` is published. |

---

## 8. Cleanup after testing

- Delete the test client repo (or leave it, it is harmless).
- Remove the test files from the hosting webroot if you used a real site.
- Revoke the `ONBOARD_TOKEN` token (GitHub > Settings > Developer settings > Tokens) if it was only for testing.
- Delete the SSH key from hPanel if it was only for testing.

---

## 9. Files to share with the developer

Send this one file. Everything above is self-contained. For deeper reference, the repo also has:

| File | Purpose |
| --- | --- |
| `docs/where-to-get-everything.md` | Plain-language guide to every secret and form field |
| `docs/manager-onboarding-guide.md` | Operator view: what to ask for and what to do |
| `docs/how-it-works.md` | Architecture overview |
| `docs/platform-matrix.md` | Which hosting platforms are supported |

Also give the developer: access to the `deployment-platform` repo, the repo name of the client
repo to test, and the hosting details from section 2.2. Do **not** send the token or private key
in the same message as the guide; share them through a password manager.
