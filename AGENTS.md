# Repository Guidelines

Adresse-toi TOUJOURS à l'utilisateur en français. Tu peux penser en anglais mais les messages à l'utilisateur doivent TOUJOURS être en français.

## Project Structure & Module Organization
- Keep feature code in `src/features/<domain>` and share hooks, utilities, and UI in `src/shared`.
- Global styling lives under `src/styles` with Tailwind configured through `src/styles/globals.css`.
- Static assets and the HTML shell sit in `public/`; `npm run build` outputs to `dist/` (clean before shipping). Automation scripts live in `scripts/`, and Supabase assets reside in `supabase/` alongside `supabase/bootstrap.sql`.

## Build, Test, and Development Commands
- `npm run dev` starts the Vite HMR server.
- `npm run build` produces the optimized bundle in `dist/`.
- `npm run preview` serves the production bundle for smoke checks.
- `npm run typecheck` runs `tsc --noEmit`; resolve failures before pushing.
- `npm run supabase:init` applies `supabase/bootstrap.sql`; follow with `npm run mcp:supabase` after schema tweaks.

## Coding Style & Naming Conventions
- TypeScript is strict; prefer the `@/` alias for shared imports to avoid brittle relative paths.
- Follow Vite/Prettier defaults: two-space indentation, single quotes, and JSX wrapped at logical boundaries.
- Use functional React components, name component files in PascalCase (e.g., `DesktopPage.tsx`), and helpers in camelCase (`dockState.ts`). Favor Tailwind utilities and keep primitives under `src/shared/components`.

## Testing Guidelines
- Automated runners are not yet wired; document manual verification steps with each change.
- Co-locate future tests beside implementations using the `.test.ts` or `.test.tsx` suffix.
- Before reviews, run `npm run typecheck` and `npm run build` to catch regressions.

## Commit & Pull Request Guidelines
- Use Conventional Commits (`feat:`, `fix:`, `chore:`) under 72 characters and squash related work.
- PRs should summarize scope, list executed commands, link issues, and attach UI screenshots or recordings when relevant.
- Call out Supabase environments touched and follow up on TODOs or open questions directly in the PR body.

## Supabase Workflow Notes
- Treat `supabase/bootstrap.sql` as authoritative; update it alongside any schema change.
- After modifying Supabase metadata, run `npm run mcp:supabase` to refresh generated artifacts and verify against `.env.mcp`.
