---
name: deploy
description: Deploy and manage UjianQ production server via SSH (disdik) with Docker Compose
argumentHint: "Describe what you need, e.g. 'deploy backend changes', 'restart nginx', 'check server status', 'rollback', 'view app logs'"
triggers:
  - "when user mentions deploy"
  - "when user mentions production"
  - "when user mentions server"
  - "when user mentions ssh"
  - "when user mentions docker"
  - "when user mentions restart"
  - "when user mentions logs"
  - "when user mentions upload to server"
  - "when user mentions push to server"
userInvocable: true
disableModelInvocation: false
allowedTools:
  - bash
  - read
  - glob
  - grep
  - question
---

# Deploy & Production Operations — UjianQ

## Mandatory Execution Mode (CRITICAL)

All deployment commands **must be executed strictly sequentially**.

### Non-negotiable rules

1. Run **one command at a time**.
2. Wait for output and verify success before the next command.
3. If a command fails, **stop immediately**. Do not continue.
4. Do **not** run commands in parallel.
5. Do **not** batch unrelated commands in a single execution.
6. Prefer short, explicit, auditable steps.

> Safety priority: deterministic rollout over speed.

---

## Server Information

| Item | Value |
|------|-------|
| SSH Alias | `disdik` |
| Remote Path | `/opt/stacks/ujianq` |
| Git Remote | `git@github-ujianq:asd412id/ujianq.git` |
| Deploy Key (server) | `~/.ssh/ujianq_deploy_key` |
| Git SSH Host Alias | `github-ujianq` |
| Orchestration | Docker Compose (`compose.yaml`) |

---

## Standard Safe Deploy Flow (Sequential)

### 1) Pre-check (required)

Run each command one by one:

```bash
ssh disdik 'echo "Connected OK" && hostname && uptime'
ssh disdik 'cd /opt/stacks/ujianq && docker compose ps'
ssh disdik 'df -h /opt'
```

If unhealthy state is detected, stop and troubleshoot first.

### 2) Ensure local branch is ready

```bash
git status
git log origin/master..HEAD --oneline
git push origin master
```

Proceed only when local changes are pushed.

### 3) Pull latest code on server

```bash
ssh disdik 'cd /opt/stacks/ujianq && git log --oneline -1'
ssh disdik 'cd /opt/stacks/ujianq && git pull origin master'
ssh disdik 'cd /opt/stacks/ujianq && git diff --name-only HEAD~1'
```

### 4) Restart only impacted services

Choose based on changed files.

#### Backend changes (`be/**`)
```bash
ssh disdik 'cd /opt/stacks/ujianq && docker compose restart app'
```

If backend dependencies changed (`be/package.json`):
```bash
ssh disdik 'cd /opt/stacks/ujianq && docker compose up -d --force-recreate app'
```

#### Frontend changes (`fe/**`)
```bash
ssh disdik 'cd /opt/stacks/ujianq && docker compose run --rm fe_build sh -c "rm -f build/.build_done && npm run build && touch build/.build_done"'
ssh disdik 'cd /opt/stacks/ujianq && docker compose restart nginx'
```

If frontend dependencies changed (`fe/package.json`):
```bash
ssh disdik 'cd /opt/stacks/ujianq && docker compose run --rm fe_build sh -c "rm -rf node_modules build/.build_done && npm install && npm run build && touch build/.build_done"'
ssh disdik 'cd /opt/stacks/ujianq && docker compose restart nginx'
```

#### Nginx config changed (`nginx.conf`)
```bash
ssh disdik 'cd /opt/stacks/ujianq && docker compose exec nginx nginx -t'
ssh disdik 'cd /opt/stacks/ujianq && docker compose exec nginx nginx -s reload'
```

#### Compose/config changed (`compose.yaml`, `mariadb.conf.d/*`)
```bash
ssh disdik 'cd /opt/stacks/ujianq && cp compose.yaml compose.yaml.bak'
ssh disdik 'cd /opt/stacks/ujianq && docker compose up -d'
```

### 5) Post-deploy verification (required)

```bash
ssh disdik 'cd /opt/stacks/ujianq && docker compose ps'
ssh disdik 'cd /opt/stacks/ujianq && docker compose logs --tail=50 app'
ssh disdik 'cd /opt/stacks/ujianq && docker compose logs --tail=50 nginx'
ssh disdik 'curl -sf http://localhost:8811/ > /dev/null && echo "Frontend OK" || echo "Frontend FAIL"'
ssh disdik 'curl -sf http://localhost:8811/api/v1/ > /dev/null && echo "Backend OK" || echo "Backend FAIL"'
ssh disdik 'cd /opt/stacks/ujianq && git log --oneline -3'
```

---

## Rollback (Sequential)

```bash
ssh disdik 'cd /opt/stacks/ujianq && git log --oneline -10'
ssh disdik 'cd /opt/stacks/ujianq && git reset --hard <commit-hash>'
ssh disdik 'cd /opt/stacks/ujianq && docker compose restart app'
ssh disdik 'cd /opt/stacks/ujianq && docker compose restart nginx'
ssh disdik 'cd /opt/stacks/ujianq && docker compose ps'
```

---

## Hard Safety Rules

1. Never overwrite `.env` automatically.
2. Never run destructive commands without explicit confirmation.
3. Always capture logs after restart.
4. If any health check fails, stop rollout and diagnose.
5. Keep deployment steps small and reversible.

---

## Decision Table

| Changed Area | Required Action |
|---|---|
| `be/**` | Restart `app` |
| `be/package.json` | Force recreate `app` |
| `fe/src/**`, `fe/public/**` | Rebuild `fe_build`, then restart `nginx` |
| `fe/package.json` | Reinstall FE deps + rebuild + restart `nginx` |
| `nginx.conf` | `nginx -t`, then reload |
| `compose.yaml` | `docker compose up -d` |
| `mariadb.conf.d/*` | Restart `db` carefully |

---

## Operator Reminder

Use this skill in strict sequence mode every time.
No parallel execution. No command fan-out. No skipping verification.