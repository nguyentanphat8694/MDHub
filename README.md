# MDHub

[English](README.md) · [Tiếng Việt](README.vi.md)

**MDHub** is a project-based Markdown documentation hub designed for teams and solo builders who work with AI-generated specs, architecture docs, and knowledge vaults.

## Why MDHub?

When you use AI to generate product specs, ADRs, API contracts, and implementation plans, the output is almost always a folder full of `.md` files. Reading them directly in a code editor or raw Git repo quickly becomes painful:

- Hard to follow cross-references across dozens of files and folders.
- Hard to jump directly to a specific heading or search across the whole spec set.
- Hard to inspect Mermaid diagrams, embedded images, and YAML frontmatter cleanly.
- Hard to share a specific project's docs with teammates or external reviewers without giving repo access.

**MDHub** turns any Markdown folder into a clean, fast, interactive documentation reader.

## Features

- **Organizations & Granular Sharing**
  - Email/password authentication with session cookies and account security settings.
  - Create Organizations with `owner`, `admin`, and `member` roles.
  - Share specific projects with external `viewer`s while keeping unshared projects strictly isolated (`404`).
- **Folder Upload & Atomic Snapshots**
  - Drag-and-drop or select an entire folder (`.md`, `.markdown`, and local `.png`/`.jpg`/`.gif`/`.webp` assets, up to 500 files / 50 MiB).
  - Atomic snapshot replacement ensures readers never see a half-uploaded state.
  - Configurable default entry file per project.
- **Interactive Markdown Reader**
  - **Resizable 3-column layout**: left file tree with instant filter & full-path tooltips, centered reading pane, and right-hand Table of Contents (`h2`–`h4`).
  - **Mobile-friendly**: collapsible file tree & TOC drawers on smaller screens.
  - **GFM, Frontmatter & Wiki-links**: GitHub Flavored Markdown with XSS sanitization, structured YAML frontmatter properties card, and Obsidian-style Wiki-links (`[[target]]`, `[[target|alias]]`, `[[target#heading]]`, `[[#heading]]`, `![[image|width]]`).
  - **Mermaid Diagrams**: Automatic rendering with zoom-at-cursor, drag-to-pan, resizable height, fullscreen mode, source code toggle, and per-block syntax error isolation.
  - **Image Lightbox**: Click any image to open a zoomable/pannable modal preview.
  - **Full-Text Search & Smart Back**: `Cmd+K` / `Ctrl+K` search across the active snapshot, plus a reader Back stack that restores your exact scroll position after diagrams finish rendering.
  - **Personalization**: Built-in **Light / Dark** theme, **Vietnamese / English** UI switcher, and **A- / A+** reader font-size controls.

## Running Locally

### Prerequisites

- Node.js 22+
- PostgreSQL 16+

### Setup

1. Install dependencies:

   ```bash
   npm install
   ```

2. Create `.env` from `.env.example` and configure your PostgreSQL connection:

   ```bash
   cp .env.example .env
   ```

3. Run database migrations:

   ```bash
   npm run db:migrate
   ```

4. Start the backend and frontend dev servers (in two terminals):

   ```bash
   npm run dev:server
   ```

   ```bash
   npm run dev:web
   ```

   Open `http://localhost:5173` (Vite proxies `/api` requests to `http://localhost:3000`).

## Deploying with Docker Compose

The Docker setup separates the frontend, backend API, and database into 3 dedicated containers:

- `app` (`Dockerfile.web` + `nginx.conf`): Nginx serving the SPA on port `3000:80` and proxying `/api/*` internally.
- `server` (`Dockerfile.server`): Node.js API server running migrations and listening on port `3000` inside `mdhub_internal` only (not exposed to the host or external networks).
- `postgres`: PostgreSQL 16 running inside `mdhub_internal` only.

Start the stack:

```bash
docker compose up -d --build
```

Then open `http://localhost:3000`.

## License

This project is licensed under the [MIT License](LICENSE).
