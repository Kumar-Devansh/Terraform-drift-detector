<div align="center">

# 🔍 driftctl

### Read-only Terraform drift detection for AWS — from a CLI, a REST API, or a web dashboard

Compare what your **Terraform state** says should exist with what is **actually running in AWS** — on demand or on a cron schedule — without ever running `terraform plan` or `terraform apply`.

<br>

[![Go](https://img.shields.io/badge/Go-1.26-00ADD8?style=for-the-badge&logo=go&logoColor=white)](go.mod)
[![AWS](https://img.shields.io/badge/AWS-EC2%20%7C%20VPC%20%7C%20S3-FF9900?style=for-the-badge&logo=amazonwebservices&logoColor=white)](#-drift-detection-reference)
[![Terraform State](https://img.shields.io/badge/Terraform-state%20files-844FBA?style=for-the-badge&logo=terraform&logoColor=white)](#-configuration)
[![SQLite](https://img.shields.io/badge/SQLite-pure%20Go%20driver-003B57?style=for-the-badge&logo=sqlite&logoColor=white)](#-database-architecture)
[![License](https://img.shields.io/badge/License-Apache%202.0-blue?style=for-the-badge)](LICENSE)

<br>

[**Quick Start**](#-installation-and-quick-start) · [**Architecture**](#-system-architecture) · [**Configuration**](#-configuration) · [**CLI**](#-cli-reference) · [**REST API**](#-rest-api) · [**Dashboard**](#-web-dashboard) · [**Troubleshooting**](#-troubleshooting)

</div>

---

## ✨ Highlights

- **No Terraform binary needed.** driftctl parses the Terraform state JSON itself (local file, HTTP(S) URL, or S3 object) and queries AWS through read-only API calls.
- **Four kinds of drift, each with a severity:** resources missing from the cloud, unmanaged resources found only in the cloud, changed attributes, and changed tags.
- **Three ways to use it:** a `driftctl` CLI (table or JSON output, CI-friendly exit codes), a `drift-server` REST API, and a built-in web dashboard.
- **Scheduled monitoring** with per-workspace cron expressions, **Slack** and **SMTP email** notifications, and a **SQLite** history of every scan.
- **Scoped scans:** limit each workspace to specific regions and resource types, and ignore tags or attributes you do not care about.

> **The problem it solves:** infrastructure changes made outside Terraform — a security group edited in the console, a tag removed by hand, an instance deleted — leave your state file describing a world that no longer exists. driftctl tells you exactly where reality and state disagree.

---

## 📖 Table of Contents

- [Overview](#-overview)
- [Problem Statement](#-problem-statement)
- [Why This Project](#-why-this-project)
- [Key Features](#-key-features)
- [How It Works](#-how-it-works)
- [System Architecture](#-system-architecture)
- [Technology Stack](#-technology-stack)
- [Project Structure](#-project-structure)
- [Prerequisites](#-prerequisites)
- [Installation and Quick Start](#-installation-and-quick-start)
- [Configuration](#-configuration)
- [Running driftctl](#-running-driftctl)
- [CLI Reference](#-cli-reference)
- [REST API](#-rest-api)
- [Database Architecture](#-database-architecture)
- [Web Dashboard](#-web-dashboard)
- [Drift Detection Reference](#-drift-detection-reference)
- [Notifications](#-notifications)
- [Example Outputs](#-example-outputs)
- [Use Cases](#-use-cases)
- [Testing](#-testing)
- [Troubleshooting](#-troubleshooting)
- [Known Limitations](#-known-limitations)
- [Future Improvements](#-future-improvements)
- [Extending driftctl](#-extending-driftctl)
- [Contributing](#-contributing)
- [License](#-license)
- [Author](#-author)

---

## 🧭 Overview

**driftctl** is a Go application that detects *infrastructure drift*: the gap between the infrastructure Terraform believes it manages (the **expected** state) and the infrastructure that really exists in your cloud account (the **actual** state).

For every scan it:

1. Reads a Terraform state file from a local path, an HTTP(S) URL, or an S3 bucket.
2. Extracts the managed resources and normalizes them into a single `Resource` model.
3. Fetches the live resources of the same supported types from AWS in the configured regions.
4. Compares the two sets and produces a **drift report** with a summary and a list of findings.
5. Saves the report in SQLite and, if there are findings, sends Slack and/or email notifications.

Because it only calls read-only AWS APIs (`Describe*`, `List*`, `Get*`) and never invokes Terraform, **it cannot change your infrastructure or your state**.

The same scanning engine is exposed three ways:

| Interface | Binary | Best for |
| --- | --- | --- |
| Command line | `driftctl` | Ad-hoc scans, CI/CD gates, viewing saved reports |
| REST API + web dashboard | `drift-server` | Teams, browsing scan history, triggering scans from a browser or other tools |
| Cron scheduler | `drift-server` | Continuous monitoring with notifications |

---

## 🎯 Problem Statement

Terraform is only authoritative while *everything* goes through Terraform. In practice:

- Engineers make "temporary" fixes in the AWS console during incidents.
- Other automation or teammates modify tags, security groups, or instance types.
- Resources get deleted or created outside of any Terraform workflow.

The state file silently becomes wrong, and the next `terraform apply` can either revert someone's intentional change or fail unexpectedly. The usual way to find out is to run `terraform plan`, which needs the full Terraform toolchain, provider initialization, and access to the working directory of every configuration.

---

## 💡 Why This Project?

| Design choice | Benefit |
| --- | --- |
| **Reads the state file directly** | No Terraform CLI, provider plugins, or configuration directory required — just the state (local, HTTP(S), or S3). |
| **Read-only by construction** | Only `Describe*`/`List*`/`Get*` calls are made against AWS; nothing is ever created, modified, or deleted. |
| **Detects unmanaged resources** | The AWS provider enumerates *all* resources of the supported types in scope, so resources that exist in the cloud but not in state are reported as `extra_in_cloud`. |
| **Workspaces** | Each environment is a named workspace with its own state source, regions, resource-type scope, ignore rules, and schedule. |
| **History and alerting** | Scans are persisted, so any past report can be re-opened, and drift can be pushed to Slack or email automatically. |
| **Pluggable provider interface** | Cloud providers implement a small Go interface and register in a registry (AWS is the only implementation today). |

---

## ✨ Key Features

| Capability | Details | Implemented in |
| --- | --- | --- |
| **State sources** | Local file (`local`/`file`), HTTP(S) (`http`/`https`), or S3 (`s3`) | `internal/state/reader.go`, `internal/state/s3.go` |
| **Normalized resource model** | State and cloud data are mapped to one `Resource` shape (`aws/<type>/<id>` identity) before comparison | `internal/state/extractor.go`, `internal/model/resource.go` |
| **Live AWS inventory** | EC2 instances, VPCs, subnets, security groups, and S3 buckets; one goroutine per region | `internal/providers/aws/` |
| **Four drift categories** | `missing_in_cloud`, `extra_in_cloud`, `attribute_changed`, `tags_changed` with `critical`/`warning`/`info` severity | `internal/drift/engine.go` |
| **Scoping and ignore rules** | Per-workspace `regions`, `resource_types`, `compare.ignore_tags`, `compare.ignore_attributes` | `internal/scan/scanner.go`, `internal/drift/engine.go` |
| **CLI** | `scan`, `report`, `workspace list`, `schedule create`; table or JSON output; exit code `1` when drift is found | `cmd/driftctl/main.go` |
| **REST API** | 12 endpoints (including `/health`) with optional API-key authentication | `internal/api/server.go` |
| **Web dashboard** | Run scans, browse history, filter findings, light/dark theme — vanilla HTML/CSS/JS, no build step | `web/` |
| **Scheduling** | Per-workspace cron expressions, persisted in SQLite and registered when the server starts | `internal/scheduler/scheduler.go` |
| **Notifications** | Slack incoming webhook and SMTP email (STARTTLS), sent only when a completed scan has findings | `internal/notify/` |
| **Persistence** | Workspaces, scans, and schedules in SQLite with automatic schema migration | `internal/store/` |

---

## 🔄 How It Works

### Scan pipeline

Every scan — whether started from the CLI, the API, the dashboard, or the scheduler — runs through the same `Scanner.Run` pipeline.

```mermaid
sequenceDiagram
    autonumber
    participant C as Caller (CLI · API · Scheduler)
    participant S as Scanner
    participant DB as SQLite Store
    participant R as State Reader
    participant X as State Extractor
    participant P as AWS Provider
    participant E as Drift Engine
    participant N as Notifiers

    C->>S: Run(options)
    S->>DB: SaveScan (status = running)
    S->>R: Read(state config)
    R-->>S: raw Terraform state JSON
    S->>X: Extract(JSON)
    X-->>S: expected resources
    S->>S: Apply region and resource_types scope
    S->>P: FetchResources(expected, regions, resource_types)
    P-->>S: actual resources (plus partial errors, if any)
    S->>E: Compare(expected, actual)
    E-->>S: findings
    S->>DB: SaveScan (status = completed, summary, findings)
    opt total findings > 0
        S->>N: Send(report) to Slack and/or email
        S->>DB: SaveScan (email_notification_status)
    end
    S-->>C: Drift report
```

**Step by step**

1. **Record the scan.** A scan row with status `running` is saved immediately, so even a crashed scan leaves a trace.
2. **Read the state.** The reader picks the backend from `state.backend` (empty means `local`). If reading or parsing fails, the scan is saved with status `failed` and the error is stored in the report's `errors`.
3. **Extract expected resources.** Only `managed` resources with a resolvable cloud ID are kept. Each becomes a `Resource` with the identity `<provider>/<terraform type>/<cloud id>`, a small set of comparable attributes per resource type, and merged `tags` / `tags_all`.
4. **Apply scope.** If the workspace lists `regions`, state resources from other regions are dropped (this prevents false `missing_in_cloud` findings). If it lists `resource_types`, only those types are kept.
5. **Fetch actual resources.** The provider queries AWS for each region concurrently. Fetch errors do not abort the scan; they are recorded in `errors`.
6. **Compare.** The drift engine matches resources by identity and emits findings.
7. **Persist and notify.** The completed report is saved. If it has at least one finding, every enabled notifier is called, and the email delivery result is stored as `email_notification_status`.

### Process startup

<details>
<summary><b><code>drift-server</code> startup sequence</b></summary>

1. Parse the `-config` flag (default `configs/driftctl.yaml`) and load the YAML file. Missing `database` defaults to `driftctl.db`; missing `api.addr` defaults to `:8080`.
2. Open (and automatically migrate) the SQLite database.
3. Upsert every workspace from the config file into the database, and save its cron schedule if one is configured.
4. Build the scanner and attach the enabled notifiers (Slack, email).
5. Create the cron scheduler, register every schedule stored in the database, and start it.
6. Build the HTTP server (REST API, dashboard, static files) and listen on `api.addr`.
7. On `SIGINT`/`SIGTERM`, shut the HTTP server down gracefully (5-second timeout) and stop the scheduler.

</details>

<details>
<summary><b><code>driftctl</code> CLI startup sequence</b></summary>

1. Cobra parses the command and flags. `--config` is optional.
2. The database path is taken from `--config` if provided (`database` key); otherwise `driftctl.db` in the current directory is used.
3. For `scan` with `--config`, the config's workspaces are upserted into the database and the configured notifiers are attached.
4. The command runs, prints the result, and exits with the code described in [Exit codes](#exit-codes).

</details>

---

## 📐 System Architecture

```mermaid
flowchart TB
    WEB["Web dashboard<br/><i>web/ · vanilla JS</i>"]

    subgraph Entry["Entry points"]
        CLI["driftctl CLI<br/><i>cmd/driftctl · cobra</i>"]
        SRV["drift-server<br/><i>cmd/drift-server</i>"]
    end

    subgraph Server["drift-server process"]
        API["REST API + static files<br/><i>internal/api · net/http</i>"]
        SCH["Cron scheduler<br/><i>internal/scheduler · robfig/cron</i>"]
    end

    CFG["YAML config<br/><i>internal/config</i>"]
    SC["Scanner<br/><i>internal/scan</i>"]
    ST[("SQLite store<br/><i>internal/store</i>")]

    subgraph Expected["Expected state"]
        TF[("Terraform state<br/>local · HTTP(S) · S3")]
        RD["State reader + extractor<br/><i>internal/state</i>"]
    end

    subgraph Actual["Actual state"]
        PR["Provider registry<br/><i>internal/providers</i>"]
        AWS["AWS provider<br/><i>EC2 · VPC · S3 APIs</i>"]
    end

    ENG{{"Drift engine<br/><i>internal/drift</i>"}}
    NOT["Notifiers<br/><i>Slack · SMTP email</i>"]
    OUT["Formatter<br/><i>internal/output · table / JSON</i>"]

    CFG --> CLI
    CFG --> SRV
    SRV --> API
    SRV --> SCH
    WEB -->|REST calls| API
    CLI --> SC
    API --> SC
    SCH --> SC
    TF --> RD
    SC --> RD
    SC --> PR
    PR --> AWS
    RD -->|expected resources| ENG
    AWS -->|actual resources| ENG
    SC --> ENG
    SC <--> ST
    SC --> NOT
    CLI --> OUT
    API --> OUT
```

### Components

| Package | Responsibility |
| --- | --- |
| `cmd/driftctl` | Cobra CLI: `scan`, `report`, `workspace list`, `schedule create`. |
| `cmd/drift-server` | Wires config, store, scanner, scheduler, and HTTP server together; handles graceful shutdown. |
| `internal/config` | Loads the YAML config file and applies defaults. |
| `internal/model` | Shared types: `Resource`, `DriftFinding`, `DriftReport`, `Workspace`, `StateConfig`, `CompareConfig`. |
| `internal/state` | Reads state bytes from local/HTTP(S)/S3 and extracts normalized resources. |
| `internal/providers` | `CloudProvider` interface and registry; `aws/` contains the only implementation. |
| `internal/drift` | Compares expected vs. actual resources and builds the summary. |
| `internal/scan` | Orchestrates the full scan pipeline, persistence, and notifications. |
| `internal/store` | `Store` interface and its SQLite implementation (workspaces, scans, schedules). |
| `internal/scheduler` | Runs workspace scans on cron schedules. |
| `internal/api` | REST handlers, API-key middleware, dashboard and static file serving. |
| `internal/notify` | Slack and SMTP email notifiers. |
| `internal/output` | Renders a report as a table or JSON. |

### Design notes

| Decision | Detail |
| --- | --- |
| **Provider interface** | Providers implement `Name`, `FetchResources`, and `SupportedTypes` and are registered in `providers.DefaultRegistry()`, so the scanner never depends on a concrete cloud. |
| **Normalize, then compare** | State attributes are reduced to a fixed list of comparable keys per resource type, and numeric values are normalized (via a JSON round-trip) so `2` and `2.0` compare equal. |
| **Only compare what the cloud reported** | An attribute is compared only if the provider returned a non-`nil` value for it. Attributes the provider cannot read are never reported as drift. |
| **Concurrent regional fetch** | The AWS provider starts one goroutine per region; within a region, resource types are fetched one after another. |
| **Partial-failure tolerance** | Fetch errors are collected into the report's `errors` field instead of aborting the scan. |
| **Notification isolation** | A notifier failure never fails or loses a scan. Error messages from the email notifier are redacted so credentials do not reach logs. |
| **Single store abstraction** | The CLI, API, and scheduler all talk to the same `store.Store` interface. |

---

## 🧰 Technology Stack

<div align="center">

<img src="https://skillicons.dev/icons?i=go,aws,sqlite,html,css,js" alt="Go, AWS, SQLite, HTML, CSS, JavaScript" />

</div>

| Layer | Technology | Version (from `go.mod`) |
| --- | --- | --- |
| Language | Go | `1.26.0` |
| CLI framework | [`spf13/cobra`](https://github.com/spf13/cobra) | `v1.10.2` |
| AWS access | [`aws-sdk-go-v2`](https://github.com/aws/aws-sdk-go-v2) (`config`, `service/ec2`, `service/s3`) | core `v1.42.0` |
| Scheduling | [`robfig/cron/v3`](https://github.com/robfig/cron) | `v3.0.1` |
| Database | SQLite via [`modernc.org/sqlite`](https://pkg.go.dev/modernc.org/sqlite) — a **pure-Go** driver, so **no C compiler or cgo is required** | `v1.60.1` |
| Configuration | YAML via `gopkg.in/yaml.v3` | `v3.0.1` |
| Identifiers | `google/uuid` | `v1.6.0` |
| HTTP server | Go standard library `net/http` with method-and-path routing (`GET /api/v1/scans/{id}`) | — |
| Dashboard | Vanilla HTML, CSS, and JavaScript — no framework, no build step | — |
| Dashboard extras | Google Fonts and a decorative [Three.js](https://threejs.org/) background, both loaded from public CDNs (see [Web Dashboard](#-web-dashboard)) | Three.js `0.160.0` |

---

## 📁 Project Structure

```text
.
├── cmd/
│   ├── driftctl/
│   │   └── main.go               # CLI: scan, report, workspace list, schedule create
│   └── drift-server/
│       └── main.go               # REST API + dashboard + cron scheduler
├── configs/
│   └── driftctl.yaml             # Configuration file used by `make run-server`
├── internal/
│   ├── api/
│   │   ├── server.go             # Routes, handlers, API-key middleware, dashboard serving
│   │   └── server_test.go
│   ├── config/
│   │   └── config.go             # YAML loading and defaults
│   ├── drift/
│   │   ├── engine.go             # Expected-vs-actual comparison, summary
│   │   └── engine_test.go
│   ├── model/
│   │   └── resource.go           # Resource, DriftFinding, DriftReport, Workspace, ...
│   ├── notify/
│   │   ├── notifier.go           # Notifier interface, FromConfig
│   │   ├── slack.go              # Slack incoming-webhook notifier
│   │   ├── email.go              # SMTP (STARTTLS) notifier
│   │   └── slack_test.go, email_test.go
│   ├── output/
│   │   └── format.go             # Table and JSON renderers, HasDrift
│   ├── providers/
│   │   ├── provider.go           # CloudProvider interface + registry
│   │   └── aws/
│   │       ├── aws.go            # Provider: per-region concurrent fetch
│   │       ├── fetch_ec2.go      # Instances, VPCs, subnets, security groups
│   │       ├── fetch_s3.go       # S3 buckets
│   │       └── fetch_ec2_test.go
│   ├── scan/
│   │   ├── scanner.go            # Scan pipeline orchestration
│   │   └── scanner_test.go
│   ├── scheduler/
│   │   └── scheduler.go          # Cron-based scheduled scans
│   ├── state/
│   │   ├── reader.go             # Local and HTTP(S) readers, backend dispatch
│   │   ├── s3.go                 # S3 reader
│   │   ├── extractor.go          # Terraform state -> normalized resources
│   │   └── extractor_test.go
│   └── store/
│       ├── store.go              # Store interface
│       ├── sqlite.go             # SQLite implementation + migrations
│       └── sqlite_test.go
├── testdata/
│   └── state/
│       └── sample.tfstate        # Sample state: 1 VPC, 1 EC2 instance, 1 S3 bucket
├── web/
│   ├── index.html                # Dashboard page
│   └── static/
│       ├── app.js                # Dashboard logic (talks to /api/v1)
│       ├── style.css
│       ├── stacked-peaks-haikei.svg
│       └── js/background3d.js    # Decorative Three.js background
├── Makefile
├── go.mod
├── go.sum
├── LICENSE
└── NOTICE
```

Files created at build/run time and excluded by `.gitignore`: `bin/` (build output) and `*.db` (the SQLite database, `driftctl.db` by default).

---

## ✅ Prerequisites

| Requirement | Needed for | Notes |
| --- | --- | --- |
| **Go 1.26+** | Building and testing | `go.mod` declares `go 1.26.0`. |
| **Git** | Cloning | — |
| **make** | Optional | The `Makefile` is a convenience; every target has a plain `go` equivalent (shown below). On Windows, `make` is available through Git Bash, WSL, or a package manager. |
| **AWS credentials** | Live scans and reading state from S3 | Resolved by the standard AWS SDK default credential chain (environment variables, shared config/profile, SSO, instance role, …). Not needed for the offline `--skip-cloud` demo. |
| **A Terraform state file** | Real scans | Terraform state format version 4 JSON (`resources[].instances[].attributes`). |
| SMTP server / Slack webhook | Optional | Only if you enable notifications. |
| Internet access in the browser | Optional | Only for the dashboard's web fonts and decorative 3D background. |

> [!NOTE]
> No C toolchain is required. The SQLite driver (`modernc.org/sqlite`) is written in pure Go.

---

## 🚀 Installation and Quick Start

### 1. Clone the repository

```bash
git clone https://github.com/Kumar-Devansh/terraform-drift-detector.git
cd terraform-drift-detector
```

### 2. Build

```bash
make build
```

This creates two binaries in `bin/`: **`bin/driftctl.exe`** (CLI) and **`bin/drift-server.exe`** (API server, dashboard, scheduler).

> [!NOTE]
> The `Makefile` hard-codes the `.exe` suffix (`EXEEXT := .exe`) on every operating system, so the binaries are named `*.exe` even on Linux and macOS — they run fine. The Makefile also uses `mkdir -p` and `rm -rf`, so on Windows run it from Git Bash or WSL.

<details>
<summary><b>Build without <code>make</code></b></summary>

**Bash (Linux, macOS, Git Bash, WSL)**

```bash
mkdir -p bin
go build -o bin/driftctl.exe ./cmd/driftctl
go build -o bin/drift-server.exe ./cmd/drift-server
```

**PowerShell**

```powershell
New-Item -ItemType Directory -Force bin | Out-Null
go build -o bin\driftctl.exe .\cmd\driftctl
go build -o bin\drift-server.exe .\cmd\drift-server
```

Keep the `.exe` names if you want the `make run-*` targets to keep working. You can also skip building entirely and use `go run ./cmd/driftctl <args>` / `go run ./cmd/drift-server -config <file>`.

</details>

### 3. Smoke-test offline with the sample state

```bash
make run-scan
```

which runs:

```bash
./bin/driftctl.exe scan --state testdata/state/sample.tfstate --provider aws --skip-cloud
```

> [!NOTE]
> `--skip-cloud` skips the AWS fetch entirely, so there are no "actual" resources to compare against. All three resources in the sample state are therefore reported as `missing_in_cloud`, and the command exits with code **1**. `make` prints `Error 1` for that reason — this is expected. The run verifies the pipeline without AWS credentials; it is **not** a real drift result. See the [expected output](#-example-outputs).

### 4. Provide AWS credentials (for live scans)

Use any method supported by the AWS SDK default credential chain, for example a named profile:

```bash
# Bash
export AWS_PROFILE=my-profile
```

```powershell
# PowerShell
$env:AWS_PROFILE = "my-profile"
```

You do not need to set `AWS_REGION`: driftctl passes the scan's region to the SDK explicitly.

### 5. Run a live scan

```bash
# State file on disk
./bin/driftctl.exe scan --state /path/to/terraform.tfstate --provider aws --region us-east-2

# State file stored in S3 (both --state-bucket and --state-key are required)
./bin/driftctl.exe scan \
  --state-bucket my-tf-state \
  --state-key prod/terraform.tfstate \
  --state-region us-east-2 \
  --region us-east-2
```

### 6. Start the API server and dashboard

Create a configuration file for your environment (see [Configuration](#-configuration) for a ready-to-copy template), then:

```bash
./bin/drift-server.exe -config configs/driftctl.yaml
# drift-server listening on :8080
```

Open **http://localhost:8080** in a browser.

> [!IMPORTANT]
> Run the server **from the repository root**. The dashboard is served from the relative paths `web/index.html` and `web/static/`, and the default config path is `configs/driftctl.yaml`. Started from another directory, the dashboard returns 404.

`make run-server` builds the binaries and starts the server with `configs/driftctl.yaml`. To use a different file, run the binary directly as shown above.

---

## 🔑 Configuration

driftctl is configured with a single YAML file:

- **`drift-server`** reads it from `-config` (default: `configs/driftctl.yaml`). It is required.
- **`driftctl` (CLI)** reads it from the optional global flag `--config`. Without it, the CLI uses a database named `driftctl.db` in the current directory, does not load workspaces from a file, and sends no notifications.

### Template

Copy this template, adjust it, and keep any file containing real values **out of version control**. Secrets are referenced as `${VARIABLE}` so they live in the environment, not in the file.

```yaml
# SQLite database file (created on first use)
database: driftctl.db

api:
  addr: ":8080"
  # api_key: "set-a-long-random-value"   # see the dashboard caveat in "REST API"

notifications:
  slack:
    enabled: false
    webhook_url: "${SLACK_WEBHOOK_URL}"
  email:
    enabled: false
    smtp_host: smtp.example.com
    smtp_port: 587                 # STARTTLS
    username: "${SMTP_USERNAME}"
    password: "${SMTP_PASSWORD}"
    from: "${EMAIL_FROM}"
    to:
      - "${ALERT_EMAIL_TO}"

workspaces:
  - name: prod
    provider: aws
    state:
      backend: local               # local | file | http | https | s3
      path: testdata/state/sample.tfstate   # replace with your state file
    regions:
      - us-east-2
    resource_types:                # strongly recommended — see the note below
      - aws_instance
      - aws_vpc
      - aws_subnet
      - aws_s3_bucket
    compare:
      ignore_tags:
        - driftctl_scan
      ignore_attributes: []
    schedule:
      cron: "0 */6 * * *"          # every 6 hours
```

### Configuration reference

| Key | Description | Default |
| --- | --- | --- |
| `database` | Path of the SQLite database file | `driftctl.db` |
| `api.addr` | Listen address of `drift-server` | `:8080` |
| `api.api_key` | If set, `/api/v1/*` requests must present it (see [REST API](#-rest-api)) | unset (no authentication) |
| `notifications.slack.enabled` | Send a Slack message when a scan has findings | `false` |
| `notifications.slack.webhook_url` | Slack incoming-webhook URL; `${VAR}` is expanded | — |
| `notifications.email.enabled` | Send an email when a scan has findings | `false` |
| `notifications.email.smtp_host` | SMTP server host; `${VAR}` is expanded | — |
| `notifications.email.smtp_port` | SMTP server port | `587` |
| `notifications.email.username` / `password` | SMTP credentials (both or neither); `${VAR}` is expanded | — |
| `notifications.email.from` | Sender address; `${VAR}` is expanded | — |
| `notifications.email.to` | List of recipient addresses; `${VAR}` is expanded in each | — |
| `workspaces[].name` | Unique workspace name | required |
| `workspaces[].provider` | Cloud provider — only `aws` is implemented | required |
| `workspaces[].state.backend` | `local` (alias `file`), `http`/`https`, or `s3` | `local` |
| `workspaces[].state.path` | File path (`local`) or URL (`http`/`https`) | — |
| `workspaces[].state.bucket` / `key` | S3 bucket and object key (`s3`) — both required | — |
| `workspaces[].state.region` | Region of the S3 state bucket | `us-east-2` |
| `workspaces[].regions` | Regions to scan. An explicit list is the **complete scan scope** | regions found in state; `us-east-2` if none |
| `workspaces[].resource_types` | Terraform resource types to include | empty = no type filter (see note below) |
| `workspaces[].compare.ignore_tags` | Tag keys to ignore (added to the built-in `terraform` and `driftctl_scan`) | — |
| `workspaces[].compare.ignore_attributes` | Attribute keys to ignore | — |
| `workspaces[].schedule.cron` | Standard 5-field cron expression (also `@hourly`, `@every 6h`, …) | no schedule |

> [!WARNING]
> **Set `resource_types` if your state contains anything other than the five supported types.** The scanner keeps *every* managed resource found in the state as "expected", but the AWS provider only fetches the supported types. With `resource_types` empty, a state resource such as `aws_iam_role` is never found in the cloud result and is reported as `missing_in_cloud`. Listing the types you want to track removes the others from both sides of the comparison.

<details>
<summary><b>State backend examples</b></summary>

```yaml
# Local file (use forward slashes on Windows, e.g. "D:/infra/terraform.tfstate")
state:
  backend: local
  path: /path/to/terraform.tfstate
```

```yaml
# S3 object (credentials come from the AWS default chain)
state:
  backend: s3
  bucket: my-tf-state
  key: prod/terraform.tfstate
  region: us-east-2
```

```yaml
# HTTP(S) URL (a plain GET without authentication headers; the URL goes in `path`)
state:
  backend: https
  path: https://example.com/terraform.tfstate
```

</details>

### Environment variables

driftctl does not read application-specific environment variables directly. Environment variables matter in two ways:

| Mechanism | Variables | Purpose |
| --- | --- | --- |
| **AWS SDK default credential chain** | `AWS_PROFILE`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_SESSION_TOKEN`, … | Authenticate live scans and S3 state reads. |
| **`${VAR}` expansion in notification settings** | Any names you choose; the template above uses `SLACK_WEBHOOK_URL`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `EMAIL_FROM`, `ALERT_EMAIL_TO` | Keep secrets out of the YAML file. |

Expansion (`os.ExpandEnv`) is applied only to the Slack `webhook_url` and the email `smtp_host`, `username`, `password`, `from`, and `to` values. It is **not** applied to `api_key`, state paths, or other settings. Because expansion also treats a bare `$` as a variable reference, a password containing `$` should be supplied through an environment variable rather than written literally in the YAML.

```bash
# Bash
export SMTP_USERNAME="alerts@example.com"
export SMTP_PASSWORD="…"
export EMAIL_FROM="alerts@example.com"
export ALERT_EMAIL_TO="oncall@example.com"
```

```powershell
# PowerShell
$env:SMTP_USERNAME = "alerts@example.com"
$env:SMTP_PASSWORD = "…"
$env:EMAIL_FROM    = "alerts@example.com"
$env:ALERT_EMAIL_TO = "oncall@example.com"
```

### AWS permissions

Every call driftctl makes is read-only:

| Purpose | IAM actions |
| --- | --- |
| Read state from S3 | `s3:GetObject` |
| EC2, VPC, subnets, security groups | `ec2:DescribeInstances`, `ec2:DescribeVpcs`, `ec2:DescribeSubnets`, `ec2:DescribeSecurityGroups` |
| S3 bucket discovery and details | `s3:ListAllMyBuckets`, `s3:GetBucketLocation`, `s3:GetBucketTagging`, `s3:GetBucketVersioning` |

<details>
<summary><b>Example IAM policy</b></summary>

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "DriftctlReadInventory",
      "Effect": "Allow",
      "Action": [
        "ec2:DescribeInstances",
        "ec2:DescribeVpcs",
        "ec2:DescribeSubnets",
        "ec2:DescribeSecurityGroups",
        "s3:ListAllMyBuckets",
        "s3:GetBucketLocation",
        "s3:GetBucketTagging",
        "s3:GetBucketVersioning"
      ],
      "Resource": "*"
    },
    {
      "Sid": "DriftctlReadStateObject",
      "Effect": "Allow",
      "Action": "s3:GetObject",
      "Resource": "arn:aws:s3:::my-tf-state/prod/terraform.tfstate"
    }
  ]
}
```

Only include the statements you need (for example, omit the second one if your state is a local file). Replace the bucket and key with your own.

</details>

> [!WARNING]
> Never commit credentials, webhook URLs, SMTP passwords, or a real `api_key`. `.env` and `*.db` are already in `.gitignore`, but a YAML config file is not — keep real values in environment variables.

---

## 🏃 Running driftctl

### Make targets

| Target | What it does |
| --- | --- |
| `make build` | Builds `bin/driftctl.exe` and `bin/drift-server.exe` |
| `make test` | Runs `go test ./...` |
| `make run-server` | Builds, then runs `./bin/drift-server.exe -config configs/driftctl.yaml` |
| `make run-scan` | Builds, then scans `testdata/state/sample.tfstate` with `--skip-cloud` |
| `make clean` | Removes `bin/` |

### Typical workflows

**One-off scan from the terminal**

```bash
./bin/driftctl.exe scan --state terraform.tfstate --region us-east-2
```

**Continuous monitoring with the server**

1. Define workspaces (with `schedule.cron`) and notification settings in your config file.
2. Start `./bin/drift-server.exe -config <your-config>.yaml`.
3. The server stores the workspaces, registers their cron schedules, and runs scans automatically. Open `http://localhost:8080` to browse results, or call the [REST API](#-rest-api).

**Scheduling from the CLI**

```bash
./bin/driftctl.exe schedule create --workspace prod --cron "0 6 * * *" --config <your-config>.yaml
```

This writes the schedule to the database. The scheduler lives inside `drift-server` and loads stored schedules **when it starts**, so restart the server to pick up a schedule created this way. (Schedules set through the REST API are registered immediately.)

---

## 💻 CLI Reference

```text
driftctl [--config <path>] <command>
```

Examples below use `driftctl`; substitute `./bin/driftctl.exe` (the name `make build` produces) or `go run ./cmd/driftctl`.

| Command | Description |
| --- | --- |
| `scan` | Run a drift scan and print the report |
| `report <scan-id>` | Print a saved report |
| `workspace list` | List workspaces as JSON |
| `schedule create` | Create or update a workspace's cron schedule |

### `scan`

| Flag | Description | Default |
| --- | --- | --- |
| `--workspace` | Use a workspace (from the database) by name | — |
| `--state` | Path to a local `terraform.tfstate` | — |
| `--state-bucket`, `--state-key`, `--state-region` | Read state from S3 (bucket and key are both required) | — |
| `--provider` | Cloud provider | `aws` |
| `--region` | Region to scan; repeatable or comma-separated | — |
| `--output` | `table` or `json` | `table` |
| `--skip-cloud` | Skip the cloud fetch (state-only; every resource shows as missing) | `false` |

Rules worth knowing:

- One state source is required: `--workspace`, `--state`, or `--state-bucket`.
- With `--workspace`, the workspace's own regions, resource types, ignore rules, and state settings are used, and `--region` is **ignored**.
- Ad-hoc scans (`--state` / `--state-bucket`) run under the workspace name `adhoc`, and `--region` applies. The CLI offers no flag for `resource_types` or ignore rules — use a workspace for those.
- With `--config`, the config's workspaces are saved to the database first (so `--workspace prod` works) and Slack/email notifiers are enabled.
- `--workspace` looks the workspace up in the database, so it must already exist there (created through `--config`, the server, or the API).

### `report`

```bash
driftctl report <scan-id> [--output table|json]
```

### `workspace list` and `schedule create`

```bash
driftctl workspace list
driftctl schedule create --workspace prod --cron "0 6 * * *"     # both flags required
```

### Examples

```bash
# Scan a workspace defined in a config file
driftctl scan --config configs/driftctl.yaml --workspace prod

# Ad-hoc scan, JSON output
driftctl scan --state terraform.tfstate --provider aws --region us-east-2 --output json

# Re-open a saved report
driftctl report 3f6c1a52-9b7e-4c1d-8a43-0d2e5b7f9a10 --output table

# State from S3
driftctl scan --state-bucket my-tf-state --state-key prod/terraform.tfstate --state-region us-east-2 --region us-east-2
```

### Exit codes

| Code | Meaning |
| :---: | --- |
| `0` | The scan ran and found no drift |
| `1` | The scan completed and found at least one finding |
| `2` | The command itself failed (invalid flags or arguments, config or database could not be opened, unsupported `--output`, …) |

> [!WARNING]
> A scan that *starts* but cannot finish — for example, the state file is missing or unparsable, or the provider is unsupported — is saved with status `failed`. The CLI prints that report but currently exits with **`0`**, because the exit code is derived only from the number of findings. In CI, use `--output json` and also check that `status` is `completed` (and that `errors` is empty).

---

## 🌐 REST API

Served by `drift-server`. All request and response bodies are JSON unless noted. Errors use the shape `{"error": "message"}`.

### Authentication

If `api.api_key` is set in the config, every request except `/health`, `/` (the dashboard page), and `/static/*` must send the key in either header:

```text
X-API-Key: <key>
Authorization: Bearer <key>
```

A missing or wrong key returns `401 {"error":"unauthorized"}`. With no `api_key` configured, the API is open — set one before exposing the server beyond localhost.

> [!WARNING]
> The bundled dashboard does **not** send an API key. With `api.api_key` enabled, the dashboard page loads but its calls to `/api/v1/*` are rejected with `401`. Use the API directly (for example with `curl`) when authentication is enabled, or protect the server at the network/reverse-proxy layer.

### Endpoints

| Method | Endpoint | Description | Success |
| :---: | --- | --- | :---: |
| `GET` | `/health` | Liveness check, returns `{"status":"ok"}` | `200` |
| `GET` | `/api/v1/workspaces` | List workspaces | `200` |
| `POST` | `/api/v1/workspaces` | Create a workspace (`name` and `provider` required) | `201` |
| `GET` | `/api/v1/workspaces/{id}` | Get one workspace | `200` |
| `DELETE` | `/api/v1/workspaces/{id}` | Delete a workspace, its schedule, and its scan history | `204` |
| `POST` | `/api/v1/workspaces/{id}/scans` | Run a scan **synchronously** and return the report | `200` |
| `GET` | `/api/v1/workspaces/{id}/scans` | List a workspace's scans (`?limit=`, default 50) | `200` |
| `GET` | `/api/v1/scans` | List recent scans across workspaces (`?limit=`, default 50) | `200` |
| `GET` | `/api/v1/scans/{id}` | Get a scan (the full report) | `200` |
| `GET` | `/api/v1/scans/{id}/report` | Render a report: `?format=json` (default) or `?format=table` (plain text) | `200` |
| `PUT` | `/api/v1/workspaces/{id}/schedules` | Set the cron schedule: body `{"cron": "0 6 * * *"}` | `200` |
| `DELETE` | `/api/v1/workspaces/{id}/schedules` | Remove the schedule | `204` |

**Status codes:** `400` invalid JSON / missing fields / invalid cron / unsupported report format · `401` bad or missing API key · `404` workspace or scan not found · `500` store or internal error. `POST …/scans` returns **`202`** (with the saved report, `status: "failed"`) when the scan could not complete, for example because the state could not be read.

### Examples

```bash
# Health check
curl -s http://localhost:8080/health

# List workspaces (with an API key configured)
curl -s -H "X-API-Key: $DRIFTCTL_API_KEY" http://localhost:8080/api/v1/workspaces
```

> [!TIP]
> In Windows PowerShell, `curl` is an alias for `Invoke-WebRequest`. Call `curl.exe` instead to get the usual curl behavior.

<details>
<summary><b>Create a workspace</b></summary>

```bash
curl -s -X POST http://localhost:8080/api/v1/workspaces \
  -H "Content-Type: application/json" \
  -d '{
    "name": "staging",
    "provider": "aws",
    "state": {
      "backend": "s3",
      "bucket": "my-tf-state",
      "key": "staging/terraform.tfstate",
      "region": "us-east-2"
    },
    "regions": ["us-east-2"],
    "resource_types": ["aws_instance", "aws_vpc", "aws_subnet", "aws_s3_bucket"],
    "compare": { "ignore_tags": ["owner"], "ignore_attributes": [] },
    "schedule": { "cron": "0 */6 * * *" }
  }'
```

Returns `201` with the workspace, including its generated `id`. Workspace names are unique: posting an existing name updates that workspace in place, but the `id` in that response is not the stored one — look the workspace up with `GET /api/v1/workspaces` before using its ID.

</details>

<details>
<summary><b>Run a scan and fetch its report</b></summary>

```bash
# Run (blocks until the scan finishes)
curl -s -X POST http://localhost:8080/api/v1/workspaces/<workspace-id>/scans

# List recent scans
curl -s "http://localhost:8080/api/v1/scans?limit=5"

# Plain-text table report
curl -s "http://localhost:8080/api/v1/scans/<scan-id>/report?format=table"
```

</details>

<details>
<summary><b>Set and remove a schedule</b></summary>

```bash
curl -s -X PUT http://localhost:8080/api/v1/workspaces/<workspace-id>/schedules \
  -H "Content-Type: application/json" \
  -d '{"cron": "0 6 * * *"}'
# {"cron":"0 6 * * *","workspace_id":"<workspace-id>"}

curl -s -X DELETE http://localhost:8080/api/v1/workspaces/<workspace-id>/schedules
```

</details>

---

## 💾 Database Architecture

driftctl stores everything in a single SQLite file (`database` in the config, default `driftctl.db`). The schema is created automatically on first open, and two columns added in later versions (`workspaces.resource_types_json`, `scans.email_notification_status`) are added to existing databases by an automatic migration.

```mermaid
erDiagram
    WORKSPACES ||--o{ SCANS : "workspace_id (logical)"
    WORKSPACES ||--o| SCHEDULES : "workspace_id (logical)"

    WORKSPACES {
        TEXT id PK
        TEXT name UK
        TEXT provider
        TEXT state_json
        TEXT regions_json
        TEXT resource_types_json
        TEXT compare_json
        TEXT created_at
    }
    SCANS {
        TEXT id PK
        TEXT workspace_id
        TEXT workspace_name
        TEXT status
        TEXT started_at
        TEXT completed_at
        TEXT summary_json
        TEXT findings_json
        TEXT errors_json
        TEXT email_notification_status
    }
    SCHEDULES {
        TEXT workspace_id PK
        TEXT cron
    }
```

<details>
<summary><b>Table notes</b></summary>

| Table | Notes |
| --- | --- |
| `workspaces` | One row per workspace; `name` is unique and saving an existing name updates the row. State source, regions, resource types, and compare rules are stored as JSON text. |
| `scans` | One row per scan, written first with status `running` and updated in place to `completed` or `failed`. Summary, findings, and errors are JSON text. `email_notification_status` is `disabled` (default), `sent`, or `failed`. |
| `schedules` | One cron expression per workspace. |

- Relationships are logical; the schema declares no foreign-key constraints.
- Deleting a workspace removes, in one transaction, its scans (matched by workspace ID or name), its schedule, and the workspace itself.
- Timestamps are stored as RFC 3339 UTC strings.

To inspect the data with the optional `sqlite3` command-line tool:

```bash
sqlite3 driftctl.db "SELECT id, workspace_name, status, started_at FROM scans ORDER BY started_at DESC LIMIT 10;"
```

</details>

---

## 📊 Web Dashboard

Open `http://localhost:8080` while `drift-server` is running. The dashboard is a dependency-free HTML/CSS/JavaScript page (`web/index.html`, `web/static/app.js`) that talks to the [REST API](#-rest-api).

| Area | What you can do |
| --- | --- |
| **Latest scan** | Summary cards for the most recent scan: resources scanned, total findings, critical / warning / info counts, and scan status. |
| **Workspaces** | One card per workspace showing its regions, with a **Run Scan** button and a delete (**×**) button that asks for confirmation. Deleting removes the workspace's configuration, schedule, and scan history — it does not touch any AWS resources. |
| **Recent scans** | A table of the latest scans (workspace, status, findings, time). The two most recent are shown, with **View All Scans** to expand to the last 20. Click a scan ID to open its report. |
| **Drift findings** | The selected report's summary plus a findings table, filterable by severity, resource type, and drift type. |
| **Hide common infrastructure resources** | A toggle (on by default, remembered in the browser) that hides default or unnamed VPCs and subnets, default security groups, and EKS/Kubernetes-named infrastructure, so unmanaged-resource noise does not bury real drift. |
| **Notifications** | Toast messages report scan completion and whether the email notification was sent or failed. |
| **Theme** | Light/dark mode toggle (follows the system preference by default and is remembered in the browser). |

Things to know:

- Workspaces are **created through the config file or the REST API**, not from the dashboard.
- The page loads Google Fonts and, for a purely decorative animated background, Three.js from jsDelivr. If those CDNs are unreachable the dashboard still works; only fonts and the background are affected.
- The dashboard does not send an API key, so it cannot load data when `api.api_key` is set (see [REST API](#authentication)).

<!--
Screenshots are not part of the repository yet. Add images under docs/images/ and reference them here, e.g.:
![Dashboard overview](docs/images/dashboard-overview.png)
![Drift findings](docs/images/dashboard-findings.png)
-->

---

## 🔎 Drift Detection Reference

### How findings are produced

```mermaid
flowchart TD
    A["For each expected resource<br/>(from Terraform state)"] --> B{"Found in cloud<br/>with the same ID?"}
    B -- No --> M["missing_in_cloud<br/>severity: critical"]
    B -- Yes --> C["Compare attributes<br/>(only values the cloud returned)"]
    C --> D{"Value differs?"}
    D -- Yes --> AC["attribute_changed<br/>severity: warning"]
    D -- No --> T
    AC --> T["Compare tags<br/>(minus ignored tags)"]
    T --> TD{"Tag added, removed,<br/>or changed?"}
    TD -- Yes --> TC["tags_changed<br/>severity: info"]
    E["For each cloud resource<br/>with no match in state"] --> X["extra_in_cloud<br/>severity: warning"]
```

Resources are matched by the identity `<provider>/<terraform type>/<cloud id>` — for example `aws/aws_instance/i-0123456789abcdef0`.

| Finding `kind` | Meaning | Severity |
| --- | --- | :---: |
| `missing_in_cloud` | In state, but not found in the cloud result | `critical` |
| `attribute_changed` | A compared attribute differs (`field`, `expected`, and `actual` are recorded) | `warning` |
| `tags_changed` | A tag was added, removed, or changed (`field` is `tags.<key>`) | `info` |
| `extra_in_cloud` | Exists in the cloud (within the scanned regions and types) but is not in state | `warning` |

Comparison rules:

- **Tags** named `terraform` and `driftctl_scan` are always ignored, in addition to `compare.ignore_tags`. State tags come from `tags` merged with `tags_all`.
- **Attributes** listed in `compare.ignore_attributes` are skipped. An attribute is compared only when the cloud returned a value for it; state-only attributes never create findings.
- **Values** are normalized before comparison (numbers, nested lists, and maps), so equal values are not flagged because of type differences.
- **Scope:** only regions listed in `regions` (or found in state, if none are listed) are scanned, and `resource_types` limits which types participate.
- **Terraform-only settings** are not drift: for S3 buckets, `force_destroy` is never compared.

### Supported AWS resource types

| Terraform type | Matched by | Attributes read from state | Attributes the cloud fetch returns (and are therefore compared) |
| --- | --- | --- | --- |
| `aws_instance` | Instance ID | `instance_type`, `ami`, `vpc_security_group_ids`, `subnet_id`, `monitoring` | all five |
| `aws_vpc` | VPC ID | `cidr_block`, `enable_dns_hostnames`, `enable_dns_support`, `instance_tenancy` | `cidr_block`, `instance_tenancy` (the two DNS flags are not read from AWS, so they are skipped) |
| `aws_subnet` | Subnet ID | `cidr_block`, `vpc_id`, `map_public_ip_on_launch`, `availability_zone` | all four |
| `aws_security_group` | Security group ID | `description`, `vpc_id`, `ingress`, `egress` | all four (rules are simplified — see [Known Limitations](#-known-limitations)) |
| `aws_s3_bucket` | Bucket name | `acl`, `versioning` | `versioning` (`acl` is not read from AWS, so it is skipped) |

All five types also have their **tags** compared. The AWS provider lists every resource of these types in each scanned region, which is what powers `extra_in_cloud` discovery. S3 buckets are listed account-wide and included only when the bucket's own region is in scope.

---

## 🔔 Notifications

Notifiers run after a scan **completes with at least one finding**. Scans with no findings send nothing. A notification failure never fails the scan, and the saved report is unaffected.

| Channel | Behavior |
| --- | --- |
| **Slack** | Posts a short summary (workspace, scan ID, counts of critical/warning/info findings, total findings) to the incoming webhook. Failures are logged without printing the webhook URL. |
| **Email (SMTP)** | Sends a plain-text summary with the subject `Terraform Drift Detected - <workspace>`. Uses **STARTTLS** when the server offers it and refuses to send credentials over an unencrypted connection. Implicit-TLS ports (such as 465) are not supported — use a STARTTLS port, typically 587. Credentials are redacted from logged errors. |

The outcome of the email notification is stored on the scan as `email_notification_status` — `disabled` (also the value when a scan had no findings), `sent`, or `failed` — and the dashboard surfaces it in a toast.

---

## 📤 Example Outputs

The examples below come from the sample state with `--skip-cloud`. Scan IDs and timestamps will differ on your machine.

<details open>
<summary><b>Table output</b> — <code>driftctl scan --state testdata/state/sample.tfstate --provider aws --skip-cloud</code></summary>

```text
Scan ID:    3f6c1a52-9b7e-4c1d-8a43-0d2e5b7f9a10
Workspace:  adhoc
Status:     completed
Started:    2026-12-13 12:00:00 UTC
Completed:  2026-12-13 12:00:01 UTC

SUMMARY
Total Resources:    3
Missing in Cloud:   3
Extra in Cloud:     0
Attribute Changes:  0
Tag Changes:        0
Total Findings:     3

FINDINGS
KIND              SEVERITY  RESOURCE                            FIELD  EXPECTED  ACTUAL
missing_in_cloud  critical  vpc-0abc123def456 (aws_vpc)                <nil>     <nil>
missing_in_cloud  critical  i-0123456789abcdef0 (aws_instance)         <nil>     <nil>
missing_in_cloud  critical  my-app-logs-bucket (aws_s3_bucket)         <nil>     <nil>
```

Exit code: `1`.

</details>

<details>
<summary><b>JSON output</b> — add <code>--output json</code></summary>

```json
{
  "scan_id": "3f6c1a52-9b7e-4c1d-8a43-0d2e5b7f9a10",
  "workspace": "adhoc",
  "started_at": "2026-12-13T12:00:00.123456789Z",
  "completed_at": "2026-12-13T12:00:01.234567890Z",
  "status": "completed",
  "email_notification_status": "disabled",
  "summary": {
    "total_resources": 3,
    "missing_in_cloud": 3,
    "extra_in_cloud": 0,
    "attribute_changes": 0,
    "tag_changes": 0,
    "total_findings": 3
  },
  "findings": [
    {
      "kind": "missing_in_cloud",
      "resource_id": "aws/aws_vpc/vpc-0abc123def456",
      "resource_type": "aws_vpc",
      "resource_name": "vpc-0abc123def456",
      "severity": "critical"
    },
    {
      "kind": "missing_in_cloud",
      "resource_id": "aws/aws_instance/i-0123456789abcdef0",
      "resource_type": "aws_instance",
      "resource_name": "i-0123456789abcdef0",
      "severity": "critical"
    },
    {
      "kind": "missing_in_cloud",
      "resource_id": "aws/aws_s3_bucket/my-app-logs-bucket",
      "resource_type": "aws_s3_bucket",
      "resource_name": "my-app-logs-bucket",
      "severity": "critical"
    }
  ]
}
```

`workspace_id` appears for workspace scans, and `errors` appears when fetch or read errors occurred; both are omitted when empty.

</details>

<details>
<summary><b>What the other finding kinds look like</b> (illustrative)</summary>

```json
[
  {
    "kind": "attribute_changed",
    "resource_id": "aws/aws_instance/i-0123456789abcdef0",
    "resource_type": "aws_instance",
    "resource_name": "i-0123456789abcdef0",
    "field": "instance_type",
    "expected": "t3.micro",
    "actual": "t3.small",
    "severity": "warning"
  },
  {
    "kind": "tags_changed",
    "resource_id": "aws/aws_instance/i-0123456789abcdef0",
    "resource_type": "aws_instance",
    "resource_name": "i-0123456789abcdef0",
    "field": "tags.env",
    "expected": "prod",
    "actual": "staging",
    "severity": "info"
  },
  {
    "kind": "extra_in_cloud",
    "resource_id": "aws/aws_instance/i-0fedcba9876543210",
    "resource_type": "aws_instance",
    "resource_name": "unmanaged-instance",
    "severity": "warning"
  }
]
```

</details>

---

## 🧩 Use Cases

| Scenario | How driftctl helps |
| --- | --- |
| **Scheduled drift monitoring** | Define a workspace with a `schedule.cron` and enable Slack or email; get alerted when state and AWS diverge. |
| **CI/CD drift gate** | Run `driftctl scan --output json` in a pipeline and fail the job on exit code `1` (and check `status` — see [Exit codes](#exit-codes)). |
| **Auditing unmanaged resources** | `extra_in_cloud` findings surface EC2 instances, VPCs, subnets, security groups, and S3 buckets that were created outside Terraform. |
| **Post-incident verification** | After emergency console changes, scan to see exactly which attributes and tags diverged from the code-defined state. |
| **Multi-environment oversight** | One workspace per environment, each with its own state source, regions, and ignore rules, all visible in one dashboard. |
| **Compliance evidence** | Every scan report is stored and can be re-opened later with `driftctl report <scan-id>` or the API. |

---

## 🧪 Testing

```bash
make test
# or
go test ./...
```

The repository ships unit tests alongside the code; they do not call real AWS.

| Package | What the tests cover |
| --- | --- |
| `internal/drift` | Missing, extra, attribute, and tag findings; S3 versioning comparison; unavailable and Terraform-only attributes being ignored |
| `internal/scan` | `--skip-cloud` scans of the sample state; resource-type scoping; notification only after a saved report, not when there is no drift; notification failure not losing the scan |
| `internal/state` | Terraform state extraction and S3 versioning normalization |
| `internal/providers/aws` | Partial API failures are returned with the resources already fetched; resource-type scope |
| `internal/notify` | Slack and email delivery, credential/URL non-disclosure on errors, environment-variable expansion, independent enabling of Slack and email |
| `internal/store` | Schema migration for existing databases; workspace deletion only removes that workspace's data |
| `internal/api` | Route registration, dashboard and static file serving, scan API persisting the email notification status |

`testdata/state/sample.tfstate` is the shared fixture (1 VPC, 1 EC2 instance, 1 S3 bucket). There are no integration tests against a real AWS account.

---

## 🩺 Troubleshooting

<details>
<summary><b>Every resource is reported as <code>missing_in_cloud</code></b></summary>

Check, in order:

1. Was `--skip-cloud` used? That mode always reports everything as missing.
2. Does the scan's `regions` match where the resources actually live?
3. Look at the report's `errors` field (`--output json`). Missing or expired credentials, or missing IAM permissions (see [AWS permissions](#aws-permissions)), show up there as `aws fetch partially failed: …`.
4. Does the state contain resource types the provider does not support? See the next item.

</details>

<details>
<summary><b>Resources such as <code>aws_iam_role</code> are reported as <code>missing_in_cloud</code></b></summary>

Only five resource types are fetched from AWS, but with an empty `resource_types` list every managed resource in the state is treated as expected. Set `resource_types` on the workspace to the types you want tracked.

</details>

<details>
<summary><b>Many <code>extra_in_cloud</code> findings for default VPCs, subnets, or security groups</b></summary>

These are real resources that are not in your Terraform state (AWS creates a default VPC, subnets, and security group in each region). Options: leave them, turn on the dashboard's **Hide common infrastructure resources** toggle, or remove `aws_security_group` / other types from `resource_types`.

</details>

<details>
<summary><b>Dashboard returns 404 or an empty page</b></summary>

Start `drift-server` from the repository root so the relative `web/index.html` and `web/static/` paths resolve.

</details>

<details>
<summary><b>Dashboard shows "Could not load workspaces: unauthorized" (HTTP 401)</b></summary>

`api.api_key` is set. The API accepts the key via `X-API-Key` or `Authorization: Bearer`, but the bundled dashboard does not send one. Remove the key for dashboard use, or call the API directly.

</details>

<details>
<summary><b><code>either --workspace, --state, or --state-bucket is required</code> / <code>s3 backend requires bucket and key</code></b></summary>

`scan` needs one state source. For S3, supply both `--state-bucket` and `--state-key`.

</details>

<details>
<summary><b><code>workspace "prod": sql: no rows in result set</code></b></summary>

`--workspace` reads workspaces from the database. Create it first by passing `--config` (so the config's workspaces are saved), by starting `drift-server` with it, or via `POST /api/v1/workspaces`.

</details>

<details>
<summary><b>A scan exits with code 0 but nothing was scanned</b></summary>

The scan probably failed (for example, an unreadable state path) and the CLI exit code only reflects findings. Check `status` and `errors` in the output (`--output json`).

</details>

<details>
<summary><b>Scheduled scans do not run, or a schedule created with the CLI is ignored</b></summary>

Schedules are loaded when `drift-server` starts. Restart the server after `driftctl schedule create`, and make sure the cron expression is a valid 5-field expression. Use the REST API (`PUT …/schedules`) to register a schedule without restarting.

</details>

<details>
<summary><b>Log lines like <code>scheduler: skip workspace &lt;uuid&gt;: sql: no rows in result set</code></b></summary>

Harmless. Each start of `drift-server` with config-defined schedules can leave one stale row in the `schedules` table whose workspace ID no longer matches a workspace; the scheduler skips it and logs this line. The workspace's real schedule still runs. See [Known Limitations](#-known-limitations).

</details>

<details>
<summary><b>Email notifications fail (<code>email_notification_status: failed</code>)</b></summary>

The server log has a line starting `notification provider email failed for scan <id>` with a credential-redacted reason. Common causes: the SMTP server does not offer STARTTLS on that port (implicit-TLS port 465 is unsupported), only one of `username`/`password` is set, an invalid `from`/`to` address, or a `$` inside a literal password being treated as an environment variable (use `${SMTP_PASSWORD}` instead).

</details>

<details>
<summary><b>Windows paths in YAML</b></summary>

Use forward slashes (`D:/infra/terraform.tfstate`) or single quotes. Backslashes inside double-quoted YAML strings are escape characters.

</details>

<details>
<summary><b><code>go: command not found</code>, wrong Go version, or <code>make: command not found</code></b></summary>

`go.mod` requires Go 1.26 — check `go version`. If `make` is unavailable (common on Windows), use the plain `go build` commands from [Installation](#-installation-and-quick-start) or run from Git Bash/WSL.

</details>

---

## 🚧 Known Limitations

Stated plainly, so you know what to expect from the current implementation:

- **AWS only, five resource types.** `aws_instance`, `aws_vpc`, `aws_subnet`, `aws_security_group`, and `aws_s3_bucket`. Other providers are an extension point, not a feature.
- **Unsupported state types need scoping.** Without `resource_types`, state resources of unsupported types are reported as `missing_in_cloud`.
- **Partial attribute coverage.** VPC DNS settings and S3 `acl` are read from state but not from AWS, so they are never compared. Only S3 `versioning` is checked on buckets.
- **Security group rules are compared in simplified form.** The cloud side reports only protocol, ports, and CIDR blocks per rule, while Terraform state carries additional fields, so rule comparisons can produce `attribute_changed` findings that are representation differences rather than real changes. If that is noisy for you, leave `aws_security_group` out of `resource_types`.
- **API scans are synchronous.** `POST /api/v1/workspaces/{id}/scans` returns when the scan finishes.
- **The dashboard cannot authenticate** and cannot create workspaces (use the config file or API).
- **CLI exit code on failed scans.** A scan that fails before comparison exits `0` (see [Exit codes](#exit-codes)).
- **Stale schedule rows.** Restarting `drift-server` with config-defined schedules can add one unused row to the `schedules` table per start. They are skipped at startup and do not affect scheduling.
- **SMTP supports STARTTLS only**, not implicit TLS.
- **Not included in the repository:** a Dockerfile, CI workflow, and dashboard screenshots.

---

## 🔮 Future Improvements

> Ideas only — **none of these are implemented yet.**

- [ ] Additional providers (Azure, GCP) through the existing `CloudProvider` interface
- [ ] More AWS resource types, and fetching currently unread attributes (VPC DNS settings, S3 ACL and encryption)
- [ ] Richer security-group rule normalization to remove representation-only differences
- [ ] Non-zero CLI exit code when a scan fails, and cleanup of stale schedule rows
- [ ] API-key support in the dashboard and a "create workspace" form
- [ ] Asynchronous scan API (start a scan, poll for the result)
- [ ] Implicit-TLS SMTP support
- [ ] Container image and CI workflow
- [ ] Dashboard screenshots and a published docs folder

---

## 🔌 Extending driftctl

**Add a cloud provider** — implement `providers.CloudProvider` in a new package under `internal/providers/` and register it in `providers.DefaultRegistry()`:

```go
type CloudProvider interface {
    Name() string
    FetchResources(ctx context.Context, expected []model.Resource, regions, resourceTypes []string) ([]model.Resource, error)
    SupportedTypes() []string
}
```

Return resources in the normalized `model.Resource` shape, with `ID` set to `<provider>/<type>/<cloud id>` so they can be matched against state.

**Add an AWS resource type**

1. `internal/state/extractor.go` — add the type's comparable keys to `compareKeysForType` (and, if needed, its ID rule to `resolveCloudID`).
2. `internal/providers/aws/` — write a fetcher that returns resources with the same attribute names, and add it to the fetcher list in `FetchResources` in `aws.go` and to `SupportedTypes()`.
3. Add tests next to the code, and document the new type in this README.

**Add a notification channel** — implement `notify.Notifier` (`Name()` and `Send(ctx, report)`) and wire it into `notify.FromConfig`.

---

## 🤝 Contributing

Contributions, bug reports, and ideas are welcome.

1. Fork the repository and create a branch for your change.
2. Keep to the existing layout: application code under `internal/`, entry points under `cmd/`.
3. Add or update tests next to the code you change, and run:
   ```bash
   gofmt -l .
   go vet ./...
   make test
   ```
4. Update this README if you change commands, configuration keys, API routes, or behavior.
5. Open a pull request describing the problem, the change, and how you tested it. There is no CI workflow yet, so please run the checks above locally.

Please never include credentials, tokens, or real state files in issues or pull requests.

---

## 📄 License

Licensed under the **Apache License, Version 2.0**. See [`LICENSE`](LICENSE) and [`NOTICE`](NOTICE) for details.

---

## 👤 Author

**Kumar Devansh**

- GitHub: [@Kumar-Devansh](https://github.com/Kumar-Devansh)

<div align="center">

<br>

If this project helps you catch drift before it bites, consider giving it a ⭐

**[Issues](https://github.com/Kumar-Devansh/terraform-drift-detector/issues)** · **[Pull Requests](https://github.com/Kumar-Devansh/terraform-drift-detector/pulls)**

</div>