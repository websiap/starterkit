# Blog project notes

Read these files before changing the blog:

1. [Handoff](docs/blog/HANDOFF.md)
2. [Specification](docs/blog/SPEC.md)
3. [Implementation plan](docs/blog/PLAN.md)

Keep blog behavior in `src/features/blog/` and the project extension files under `src/project/`. One author writes;
appearance comes from setting presets, never custom templates. Content lives in the starter's SQLite Durable Object; R2
holds media bytes only.
