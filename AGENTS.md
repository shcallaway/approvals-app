# Agent instructions

## UI rules: stock shadcn/ui

This app uses stock shadcn/ui (new-york style, neutral base, default radius and font) with Tailwind v4. Components live in `src/components/ui/` and are added with `bunx shadcn@latest add <name>`; do not restyle them. Build pages from shadcn blocks and examples (dashboard, sidebar, login, tables, forms) and use only the theme variables in `src/index.css`. Light and dark follow the OS.


For this repo, update the exact GUI GitHub Release tarball URL in `package.json` and run `bun install`. The managed block’s GitHub Packages instructions do not apply.
