# Changesets

Add a changeset (`pnpm changeset`) to every pull request that changes the published `agility-bridge` package
(`apps/cli`, including the workspace packages bundled into it). Internal packages are private and not versioned.
See the [Changesets documentation](https://github.com/changesets/changesets).

Runtime dependency updates (Renovate merges them without a changeset) need none either: once the current version is
released, the release workflow opens the version PR for them and lists them in the changelog (P9-40,
[releasing](../docs/dev/releasing.md)). Write one by hand only for a change to a transitive dependency that users should
know about.
